//! Compresses the vertex and triangle rows of a 3MF model without searching them for repeats.
//!
//! Every row is the same text around three numbers, so where it repeats is known: the text before a
//! number repeats the row above, and mostly so do the number's first digits. For each number this
//! compares the few places its text most likely stood before, writes one copy from the best of them
//! and the digits left over. The work per row is bounded, whatever the numbers are.
//!
//! Each run of rows becomes a chunk of deflate blocks that ends on a byte boundary and copies from
//! nothing before it, so a chunk depends on its own rows only, not on what else is in the file.

use crate::row_text::RowText;

/// Rows looked back for each number.
const ROWS_BACK: usize = 6;
/// Copies and literals per deflate block, each block with its own codes.
const BLOCK_TOKENS: usize = 1 << 15;
/// Slots of the table of numbers seen, a power of two.
const SEEN_BITS: u32 = 12;

/// The farthest back, the shortest and the longest that deflate can copy.
const WINDOW: usize = 1 << 15;
const MIN_COPY: usize = 3;
const MAX_COPY: usize = 258;
/// How many codes there are for literals, the end of a block and copy lengths, for copy distances,
/// and for the lengths of the other codes.
const LITERAL_CODES: usize = 286;
const DISTANCE_CODES: usize = 30;
const LENGTH_CODES: usize = 19;
const END_OF_BLOCK: usize = 256;

/// Marks a token that is a copy: `COPY | length << 15 | distance - 1`. Any other is the byte it
/// writes.
const COPY: u32 = 1 << 31;

/// Compresses runs of rows; keeps its buffers between them.
pub struct RowDeflater {
    tokens: Vec<u32>,
    /// One more than which number it was that last had a text and column, by a hash of them.
    seen: Vec<u32>,
}

impl Default for RowDeflater {
    fn default() -> Self {
        Self {
            tokens: Vec::new(),
            seen: vec![0; 1 << SEEN_BITS],
        }
    }
}

impl RowDeflater {
    /// Appends `rows` to `out` as a chunk that is not the end of its stream.
    pub fn deflate(&mut self, rows: &RowText, out: &mut Vec<u8>) {
        let mut bits = Bits::default();
        let text = rows.with_room();
        let numbers = &rows.numbers[..];
        self.seen.fill(0);
        // Everything before `at` is in tokens.
        let mut at = 0;
        // How many rows up the last copy came from.
        let mut usual = 1;
        for (i, &(start, end)) in numbers.iter().enumerate() {
            if self.tokens.len() >= BLOCK_TOKENS {
                self.block(&mut bits, out);
            }
            let (start, end) = (start as usize, end as usize);
            let size = end - start;
            let first = load(text, start);
            let slot = &mut self.seen[seen_slot(first, size, i % 3)];
            let seen = std::mem::replace(slot, i as u32 + 1) as usize;

            // Best is the last copy going on, which costs nothing.
            if let Some(&last) = self.tokens.last().filter(|&&last| last & COPY != 0) {
                let distance = copy_distance(last);
                if common_length(text, at, at - distance, end - at) == end - at {
                    self.copy(end - at, distance);
                    at = end;
                    continue;
                }
            }

            // Then the same column of the row with the most characters in common from here on, of
            // the 16 that reach into the next number. The usual row counts one more, as its
            // distance has a short code; of the best, the nearest.
            let mut best = 0;
            for up in 1..=ROWS_BACK.min(i / 3) {
                let other = numbers[i - 3 * up].0 as usize;
                let differences = first ^ load(text, other);
                let same = if differences != 0 {
                    differences.trailing_zeros() as usize / 8
                } else {
                    8 + (load(text, start + 8) ^ load(text, other + 8)).trailing_zeros() as usize
                        / 8
                };
                let score = same + usize::from(up == usual);
                best = best.max(score << 8 | (ROWS_BACK - up) << 4 | up);
            }
            if best == 0 {
                // The first row.
                self.literals(&text[at..end]);
                at = end;
                continue;
            }
            usual = best & 0xf;
            let mut other = numbers[i - 3 * usual].0 as usize;
            let mut same = common_length(text, start, other, size);

            // Or the last place the whole number stood, if that saves enough characters to pay for
            // the longer code of a far copy.
            if seen != 0 && (seen - 1) % 3 == i % 3 && same + MIN_COPY <= size {
                let far = numbers[seen - 1].0 as usize;
                let distance = start - far;
                let cost = MIN_COPY + usize::from(distance > 512) + usize::from(distance > 4096);
                if distance <= WINDOW
                    && same + cost <= size
                    && common_length(text, start, far, size) == size
                {
                    same = size;
                    other = far;
                }
            }

            // The text before the number mostly stands before the other one too, as do digits left
            // over from the number before. The first row has nothing before it.
            let distance = start - other;
            let mut from = at.max(distance);
            self.literals(&text[at..from]);
            while from > distance
                && text[from - 1] == text[from - 1 - distance]
                && self.tokens.last().is_some_and(|&last| last & COPY == 0)
            {
                self.tokens.pop();
                from -= 1;
            }
            // Copies only what is the same, whatever led here.
            let length = common_length(text, from, from - distance, start + same - from);
            let mut to = from;
            if length >= MIN_COPY {
                self.copy(length, distance);
                to += length;
            }
            self.literals(&text[to..end]);
            at = end;
        }
        self.literals(&rows.text()[at..]);
        self.block(&mut bits, out);
        bits.flush(out);
    }

    #[inline(always)]
    fn literals(&mut self, bytes: &[u8]) {
        for &byte in bytes {
            self.tokens.push(byte.into());
        }
    }

    #[inline(always)]
    fn copy(&mut self, mut length: usize, distance: usize) {
        let token = |length: usize| COPY | (length << 15 | (distance - 1)) as u32;
        if let Some(last) = self.tokens.last_mut() {
            if *last & COPY != 0 && copy_distance(*last) == distance {
                // The last copy going on.
                let joined = copy_length(*last) + length;
                if joined <= MAX_COPY {
                    *last = token(joined);
                    return;
                }
                if joined >= MAX_COPY + MIN_COPY {
                    *last = token(MAX_COPY);
                    length = joined - MAX_COPY;
                }
            }
        }
        self.tokens.push(token(length));
    }

    /// Writes the tokens so far as a block with its own codes.
    fn block(&mut self, bits: &mut Bits, out: &mut Vec<u8>) {
        if self.tokens.is_empty() {
            return;
        }
        let mut literal_counts = [0u32; LITERAL_CODES];
        let mut distance_counts = [0u32; DISTANCE_CODES];
        literal_counts[END_OF_BLOCK] = 1;
        for &token in &self.tokens {
            if token & COPY == 0 {
                literal_counts[token as usize] += 1;
            } else {
                literal_counts[COPY_LENGTHS[copy_length(token)].0 as usize] += 1;
                distance_counts[distance_code(token).0] += 1;
            }
        }
        let literal_lengths = code_lengths(&literal_counts, 15);
        let distance_lengths = code_lengths(&distance_counts, 15);
        write_code_lengths(bits, out, &literal_lengths, &distance_lengths);

        let literals = codes(&literal_lengths);
        let distances = codes(&distance_lengths);
        // Each length's code with its extra bits.
        let mut lengths = [Code::default(); MAX_COPY + 1];
        for (length, &(symbol, extra_bits, base)) in COPY_LENGTHS.iter().enumerate().skip(MIN_COPY)
        {
            lengths[length] =
                literals[symbol as usize].then((length - base as usize) as u32, extra_bits.into());
        }
        // A token takes at most 48 bits: 15 and 5 for a length, 15 and 13 for a distance.
        let mut at = out.len();
        out.resize(at + 6 * self.tokens.len() + 8, 0);
        for &token in &self.tokens {
            if token & COPY == 0 {
                bits.add(literals[token as usize]);
            } else {
                bits.add(lengths[copy_length(token)]);
                let (symbol, extra, extra_bits) = distance_code(token);
                bits.add(distances[symbol].then(extra, extra_bits));
            }
            at = bits.store(out, at);
        }
        out.truncate(at);
        bits.put(out, literals[END_OF_BLOCK]);
        self.tokens.clear();
    }
}

/// How many bytes are the same from `a` and from `b` on, up to `most`.
#[inline(always)]
fn common_length(text: &[u8], a: usize, b: usize, most: usize) -> usize {
    let mut length = 0;
    while length < most {
        let differences = load(text, a + length) ^ load(text, b + length);
        if differences != 0 {
            return most.min(length + differences.trailing_zeros() as usize / 8);
        }
        length += 8;
    }
    most
}

#[inline(always)]
fn load(text: &[u8], at: usize) -> u64 {
    u64::from_le_bytes(*text[at..].first_chunk().expect("zeros after the text"))
}

/// The slot of a number of `size` characters, by the first 8 of them.
#[inline(always)]
fn seen_slot(first: u64, size: usize, column: usize) -> usize {
    let own = if size < 8 {
        first << (64 - 8 * size)
    } else {
        first
    };
    let mixed = (own ^ column as u64).wrapping_mul(0x9e37_79b9_7f4a_7c15);
    (mixed >> (64 - SEEN_BITS)) as usize
}

#[inline(always)]
fn copy_distance(token: u32) -> usize {
    (token & 0x7fff) as usize + 1
}

#[inline(always)]
fn copy_length(token: u32) -> usize {
    (token >> 15 & 0x1ff) as usize
}

/// The symbol, extra bits and first length of the symbol for each copy length.
static COPY_LENGTHS: [(u16, u8, u16); MAX_COPY + 1] = {
    let mut table = [(0, 0, 0); MAX_COPY + 1];
    let mut symbol = 257;
    let mut length = MIN_COPY;
    while symbol < 285 {
        // Eight symbols without extra bits, then four each with 1 to 5 bits.
        let extra_bits = if symbol < 265 { 0 } else { (symbol - 261) / 4 };
        let base = length;
        while length < base + (1 << extra_bits) && length < MAX_COPY {
            table[length] = (symbol, extra_bits as u8, base as u16);
            length += 1;
        }
        symbol += 1;
    }
    table[MAX_COPY] = (285, 0, MAX_COPY as u16);
    table
};

/// The symbol, extra value and number of extra bits of a copy's distance.
#[inline(always)]
fn distance_code(token: u32) -> (usize, u32, u32) {
    let past = copy_distance(token) as u32 - 1;
    if past < 4 {
        return (past as usize, 0, 0);
    }
    let extra_bits = 30 - past.leading_zeros();
    let high = past >> extra_bits;
    (
        (2 * extra_bits + high) as usize,
        past & ((1 << extra_bits) - 1),
        extra_bits,
    )
}

/// Up to 32 bits to write, the first in the lowest.
#[derive(Clone, Copy, Default)]
struct Code {
    bits: u32,
    count: u32,
}

impl Code {
    #[inline(always)]
    fn then(self, extra: u32, count: u32) -> Code {
        Code {
            bits: self.bits | extra << self.count,
            count: self.count + count,
        }
    }
}

/// Bits on their way to the output, the first in the lowest.
#[derive(Default)]
struct Bits {
    waiting: u64,
    count: u32,
}

impl Bits {
    #[inline(always)]
    fn add(&mut self, code: Code) {
        self.waiting |= u64::from(code.bits) << self.count;
        self.count += code.count;
    }

    /// Writes the whole bytes at `at`, which has room for 8; returns where they end. Fewer than 56
    /// bits may be waiting.
    #[inline(always)]
    fn store(&mut self, out: &mut [u8], at: usize) -> usize {
        out[at..at + 8].copy_from_slice(&self.waiting.to_le_bytes());
        let bytes = self.count / 8;
        self.waiting >>= 8 * bytes;
        self.count %= 8;
        at + bytes as usize
    }

    fn put(&mut self, out: &mut Vec<u8>, code: Code) {
        self.add(code);
        while self.count >= 8 {
            out.push(self.waiting as u8);
            self.waiting >>= 8;
            self.count -= 8;
        }
    }

    /// Ends on a byte boundary with an empty stored block, as a deflate sync flush does.
    fn flush(&mut self, out: &mut Vec<u8>) {
        self.put(out, Code { bits: 0, count: 3 });
        self.put(
            out,
            Code {
                bits: 0,
                count: (8 - self.count) % 8,
            },
        );
        out.extend_from_slice(&[0, 0, 0xff, 0xff]);
    }
}

/// Huffman code lengths of at most `limit` bits for symbols used this often, 0 for unused ones. At
/// least two symbols get a code, as some readers want.
fn code_lengths<const N: usize>(counts: &[u32; N], limit: usize) -> [u8; N] {
    let mut used: Vec<(u32, usize)> = (0..N)
        .filter(|&s| counts[s] > 0)
        .map(|s| (counts[s], s))
        .collect();
    while used.len() < 2 {
        let unused = usize::from(used.first().is_some_and(|&(_, symbol)| symbol == 0));
        used.push((1, unused));
    }
    used.sort_unstable();
    // The two lightest nodes join until one is left. Joined nodes come out in order of weight, so
    // the lightest is always the first left of the symbols or of the joined nodes.
    let leaves = used.len();
    let mut weights: Vec<u32> = used.iter().map(|&(count, _)| count).collect();
    let mut parents = vec![0; 2 * leaves - 1];
    let (mut leaf, mut joined) = (0, leaves);
    for node in leaves..2 * leaves - 1 {
        let mut weight = 0;
        for _ in 0..2 {
            let lightest = if leaf < leaves && (joined == node || weights[leaf] <= weights[joined])
            {
                leaf += 1;
                leaf - 1
            } else {
                joined += 1;
                joined - 1
            };
            parents[lightest] = node;
            weight += weights[lightest];
        }
        weights.push(weight);
    }
    let mut depths = vec![0; 2 * leaves - 1];
    let mut per_length = [0usize; 16];
    for node in (0..2 * leaves - 2).rev() {
        depths[node] = depths[parents[node]] + 1;
        if node < leaves {
            per_length[limit.min(depths[node])] += 1;
        }
    }
    // Codes cut to the limit take more room than there is: lengthen shorter codes to make it.
    let mut room: usize = (1..=limit)
        .map(|length| per_length[length] << (limit - length))
        .sum();
    while room > 1 << limit {
        let shorter = (1..limit)
            .rev()
            .find(|&length| per_length[length] > 0)
            .expect("a shorter code");
        per_length[shorter] -= 1;
        per_length[shorter + 1] += 2;
        per_length[limit] -= 1;
        room -= 1;
    }
    // The rarest symbols get the longest codes.
    let mut lengths = [0; N];
    let mut symbols = used.iter().map(|&(_, symbol)| symbol);
    for length in (1..=limit).rev() {
        for symbol in symbols.by_ref().take(per_length[length]) {
            lengths[symbol] = length as u8;
        }
    }
    lengths
}

/// The codes deflate gives symbols with codes of these lengths.
fn codes<const N: usize>(lengths: &[u8; N]) -> [Code; N] {
    let mut next = [0u32; 17];
    for &length in lengths.iter().filter(|&&length| length > 0) {
        next[length as usize + 1] += 1;
    }
    for length in 1..next.len() {
        next[length] = (next[length] + next[length - 1]) << 1;
    }
    lengths.map(|length| {
        if length == 0 {
            return Code::default();
        }
        let code = next[length as usize];
        next[length as usize] += 1;
        Code {
            bits: code.reverse_bits() >> (32 - u32::from(length)),
            count: length.into(),
        }
    })
}

/// Writes the header of a block that is not the last, with the lengths of its codes.
fn write_code_lengths(
    bits: &mut Bits,
    out: &mut Vec<u8>,
    literals: &[u8; LITERAL_CODES],
    distances: &[u8; DISTANCE_CODES],
) {
    // The order the lengths of the code length codes are written in.
    const ORDER: [usize; LENGTH_CODES] = [
        16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15,
    ];
    let used = |lengths: &[u8]| {
        lengths
            .iter()
            .rposition(|&length| length > 0)
            .map_or(0, |last| last + 1)
    };
    let literal_count = used(literals).max(257);
    let distance_count = used(distances).max(1);
    let lengths = [&literals[..literal_count], &distances[..distance_count]].concat();
    // Symbols with their extra bits; 16 repeats the last length 3 to 6 times, 17 and 18 a zero 3
    // to 10 and 11 to 138 times.
    let mut runs: Vec<(usize, Code)> = Vec::new();
    for run in lengths.chunk_by(|a, b| a == b) {
        let length = run[0];
        let mut left = run.len();
        if length > 0 {
            runs.push((length.into(), Code::default()));
            left -= 1;
        }
        while left >= 3 {
            let (symbol, fewest, most, count) = match (length, left) {
                (0, 11..) => (18, 11, 138, 7),
                (0, _) => (17, 3, 10, 3),
                _ => (16, 3, 6, 2),
            };
            let repeats = left.min(most);
            runs.push((
                symbol,
                Code {
                    bits: (repeats - fewest) as u32,
                    count,
                },
            ));
            left -= repeats;
        }
        runs.extend(std::iter::repeat_n((length.into(), Code::default()), left));
    }
    let mut counts = [0; LENGTH_CODES];
    for &(symbol, _) in &runs {
        counts[symbol] += 1;
    }
    let length_lengths = code_lengths(&counts, 7);
    let length_codes = codes(&length_lengths);
    let length_count = ORDER
        .iter()
        .rposition(|&s| length_lengths[s] > 0)
        .map_or(4, |last| (last + 1).max(4));

    let mut put = |value: usize, count| {
        bits.put(
            out,
            Code {
                bits: value as u32,
                count,
            },
        )
    };
    // Not the last block, with codes of its own.
    put(0b100, 3);
    put(literal_count - 257, 5);
    put(distance_count - 1, 5);
    put(length_count - 4, 4);
    for &symbol in &ORDER[..length_count] {
        put(length_lengths[symbol].into(), 3);
    }
    for (symbol, extra) in runs {
        bits.put(out, length_codes[symbol].then(extra.bits, extra.count));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use miniz_oxide::inflate::decompress_to_vec;

    /// What a chunk holds, once an empty last block ends the stream.
    fn inflate(chunk: &[u8]) -> Vec<u8> {
        assert!(chunk.ends_with(&[0, 0, 0xff, 0xff]), "ends flushed");
        decompress_to_vec(&[chunk, &[0x03, 0x00]].concat()).expect("a complete stream")
    }

    fn random(state: &mut u32) -> u32 {
        *state = state.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        *state >> 4
    }

    #[test]
    fn chunks_inflate_to_their_rows() {
        let mut state = 1;
        let mut deflater = RowDeflater::default();
        let mut rows = RowText::default();
        // Few and many different numbers, near and far repeats, and rows past a block's tokens.
        for count in [0, 1, 2, 3, 5, 100, 5000, 20_000] {
            for range in [1, 4, 100, 1000, 3000, 1 << 28] {
                // Rows that repeat, numbers of a few hundred that stand in any column, or neither.
                for period in [0, 1, 7, 150, 700, usize::MAX] {
                    let mut values: Vec<u32> =
                        (0..count * 3).map(|_| random(&mut state) % range).collect();
                    for i in 3 * (if period == 0 { 200 } else { period.min(count) })..values.len() {
                        values[i] = match period {
                            0 => values[random(&mut state) as usize % 600],
                            _ => values[i - 3 * period],
                        };
                    }
                    let mut chunk = Vec::new();
                    rows.triangles(&values);
                    deflater.deflate(&rows, &mut chunk);
                    assert!(inflate(&chunk) == rows.text(), "{count} {range} {period}");

                    let mut chunk = Vec::new();
                    let scale = 10f64.powi((random(&mut state) % 7) as i32);
                    let xyz: Vec<f64> = values
                        .iter()
                        .map(|&v| (f64::from(v) - f64::from(range / 3)) * scale)
                        .collect();
                    let whole = rows.vertices(&xyz);
                    assert!(whole);
                    deflater.deflate(&rows, &mut chunk);
                    assert!(inflate(&chunk) == rows.text(), "{count} {range} {period}");
                }
            }
        }
    }

    #[test]
    fn a_chunk_depends_on_its_own_rows_only() {
        let mut state = 5;
        let mut rows = RowText::default();
        let mut deflater = RowDeflater::default();
        let values: Vec<u32> = (0..9000).map(|_| random(&mut state) % 5000).collect();
        rows.triangles(&values);
        let mut first = Vec::new();
        deflater.deflate(&rows, &mut first);
        rows.triangles(&[u32::MAX; 9000]);
        deflater.deflate(&rows, &mut Vec::new());
        rows.triangles(&values);
        let mut again = b"before".to_vec();
        deflater.deflate(&rows, &mut again);
        assert!(again == [b"before", &first[..]].concat());
    }

    #[test]
    fn every_copy_length_and_distance_is_written_right() {
        let mut state = 9;
        let mut deflater = RowDeflater::default();
        let mut bits = Bits::default();
        let mut chunk = Vec::new();
        let mut plain = Vec::new();
        for _ in 0..WINDOW {
            let byte = random(&mut state) as u8;
            deflater.literals(&[byte]);
            plain.push(byte);
        }
        deflater.block(&mut bits, &mut chunk);
        for distance in 1..=WINDOW {
            let length = MIN_COPY + distance % (MAX_COPY - MIN_COPY + 1);
            deflater.copy(length, distance);
            for _ in 0..length {
                plain.push(plain[plain.len() - distance]);
            }
        }
        deflater.block(&mut bits, &mut chunk);
        bits.flush(&mut chunk);
        assert!(inflate(&chunk) == plain);
    }

    #[test]
    fn a_copy_that_goes_on_joins_up_to_the_longest() {
        for first in MIN_COPY..=MAX_COPY {
            for second in MIN_COPY..=40 {
                let mut deflater = RowDeflater::default();
                deflater.copy(first, 7);
                deflater.copy(second, 7);
                let lengths: Vec<_> = deflater.tokens.iter().map(|&t| copy_length(t)).collect();
                assert_eq!(lengths.iter().sum::<usize>(), first + second);
                assert!(lengths.iter().all(|l| (MIN_COPY..=MAX_COPY).contains(l)));
                assert_eq!(lengths.len(), 1 + usize::from(first + second > MAX_COPY));
            }
        }
    }

    #[test]
    fn code_lengths_fill_the_limit_exactly() {
        let check = |counts: [u32; LENGTH_CODES], limit: usize| {
            let lengths = code_lengths(&counts, limit);
            let coded: Vec<_> = lengths.iter().filter(|&&length| length > 0).collect();
            assert!(coded.len() >= 2 && coded.iter().all(|&&length| length as usize <= limit));
            let room: usize = coded
                .iter()
                .map(|&&length| 1 << (limit - length as usize))
                .sum();
            assert_eq!(room, 1 << limit, "a complete code for {counts:?}");
            for (a, &count) in counts.iter().enumerate() {
                assert!(count == 0 || lengths[a] > 0);
                for b in 0..counts.len() {
                    assert!(count <= counts[b] || counts[b] == 0 || lengths[a] <= lengths[b]);
                }
            }
        };
        check([0; LENGTH_CODES], 7);
        for symbol in [0, 1, 18] {
            let mut counts = [0; LENGTH_CODES];
            counts[symbol] = 5;
            check(counts, 7);
        }
        // Each count the sum of the two before: the deepest codes there are.
        let mut counts = [1; LENGTH_CODES];
        for i in 2..LENGTH_CODES {
            counts[i] = counts[i - 1] + counts[i - 2];
        }
        for limit in [5, 7, 15] {
            check(counts, limit);
        }
        let mut state = 3;
        for _ in 0..2000 {
            let steep = random(&mut state) % 20;
            check(
                [(); LENGTH_CODES]
                    .map(|()| random(&mut state) >> (random(&mut state) % (steep + 8)) & 0xffff),
                7,
            );
        }
    }
}
