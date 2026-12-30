//! Writes the vertex and triangle rows of a 3MF model straight into deflate, without searching them
//! for repeats.
//!
//! Every row is the same text around three numbers, so where it repeats is known: the text before a
//! number repeats the row above, and mostly so do the number's first digits. For each number this
//! compares the same column of a few rows above, writes one copy from the best of them and then the
//! digits left over. If many are, a small table says where the whole number last stood, farther up.
//! The work per row is bounded, whatever the numbers are.
//!
//! Each run of rows becomes a chunk of deflate blocks that ends on a byte boundary and copies from
//! nothing before it, so a chunk depends on its own rows only, not on what else is in the file.

use crate::row_text::{load, put_coordinate, put_index, store, Written};

/// Rows looked back for each number.
const ROWS_BACK: usize = 6;
/// The last rows kept to look at, a power of two above `ROWS_BACK`.
const ROWS_KEPT: usize = 8;
/// More than any row takes: three numbers and up to 34 characters around them.
const ROW_SPACE: usize = 96;
/// Room after the text for what is written or read eight bytes at a time.
const SPARE: usize = 64;
/// Steps per deflate block, each block with its own codes.
const BLOCK_STEPS: usize = 12_000;

/// The farthest back, the shortest and the longest that deflate can copy.
const WINDOW: usize = 1 << 15;
const MIN_COPY: usize = 3;
const MAX_COPY: usize = 258;
/// More than the farthest copy from the rows looked back and the one being written. Copies from
/// farther are rare, and their codes are worked out one at a time.
const DISTANCES: usize = 1024;
const _: () = assert!((ROWS_BACK + 1) * ROW_SPACE <= DISTANCES);
/// Slots of the table of numbers seen, a power of two.
const SEEN_BITS: u32 = 12;
/// How many codes there are for literals, the end of a block and copy lengths, for copy distances,
/// and for the lengths of the other codes.
const LITERAL_CODES: usize = 286;
const DISTANCE_CODES: usize = 30;
const LENGTH_CODES: usize = 19;
const END_OF_BLOCK: usize = 256;
/// The longest codes used for literals and lengths, and for distances: short enough that a whole
/// step mostly fits in 64 bits.
const LITERAL_LIMIT: usize = 12;
const DISTANCE_LIMIT: usize = 10;

/// The text around the numbers of a kind of row.
pub trait Row {
    type Value: Copy;
    /// The end of a row and the start of the next, eight bytes at a time, and its length.
    const TURN: ([u64; 3], usize);
    /// The same between two numbers.
    const BETWEEN: ([u64; 2], usize);
    fn put(text: &mut [u8], at: usize, value: Self::Value) -> Written;
}

const ROW_END: &[u8] = b"\" />\n";

/// Eight bytes from `at` on, with zeros after the end.
const fn word(bytes: &[u8], at: usize) -> u64 {
    let mut word = 0;
    let mut i = 0;
    while i < 8 && at + i < bytes.len() {
        word |= (bytes[at + i] as u64) << (8 * i);
        i += 1;
    }
    word
}

const fn turn(text: &[u8]) -> ([u64; 3], usize) {
    assert!(text.len() <= 24);
    ([word(text, 0), word(text, 8), word(text, 16)], text.len())
}

pub struct VertexRow;

impl Row for VertexRow {
    /// In units; see `row_text`.
    type Value = f64;
    const TURN: ([u64; 3], usize) = turn(b"\" />\n   <vertex x=\"");
    const BETWEEN: ([u64; 2], usize) = ([word(b"\" y=\"", 0), word(b"\" z=\"", 0)], 5);

    #[inline(always)]
    fn put(text: &mut [u8], at: usize, value: f64) -> Written {
        put_coordinate(text, at, value)
    }
}

pub struct TriangleRow;

impl Row for TriangleRow {
    type Value = u32;
    const TURN: ([u64; 3], usize) = turn(b"\" />\n   <triangle v1=\"");
    const BETWEEN: ([u64; 2], usize) = ([word(b"\" v2=\"", 0), word(b"\" v3=\"", 0)], 6);

    #[inline(always)]
    fn put(text: &mut [u8], at: usize, value: u32) -> Written {
        put_index(text, at, value)
    }
}

/// Bytes as they are and then a copy, which only the last step of a chunk does without.
#[derive(Clone, Copy, Default)]
struct Step {
    /// How many bytes. Once `block` has counted them, their index in `Tails`, or `LONG` and how many.
    literals: u16,
    length: u16,
    /// The copy's distance less one.
    past: u16,
}

/// Marks a number of bytes too many for `Tails`.
const LONG: u16 = 1 << 15;

/// Writes runs of rows; keeps its buffers between them.
pub struct RowDeflater {
    /// The text of the last rows, and room after it.
    text: Vec<u8>,
    len: usize,
    steps: Vec<Step>,
    tails: Tails,
    /// Where numbers stood that no row near them helped with, by a hash of their characters.
    seen: Box<[u32; 1 << SEEN_BITS]>,
}

impl Default for RowDeflater {
    fn default() -> Self {
        Self {
            text: Vec::new(),
            len: 0,
            steps: Vec::new(),
            tails: Tails::default(),
            seen: Box::new([0; 1 << SEEN_BITS]),
        }
    }
}

impl RowDeflater {
    /// The text of the last rows.
    pub fn text(&self) -> &[u8] {
        &self.text[..self.len]
    }

    /// Appends a row for every three `values` to `out`, as a chunk that is not the end of its
    /// stream.
    pub fn deflate<R: Row>(&mut self, values: &[R::Value], out: &mut Vec<u8>) {
        let rows = values.as_chunks::<3>().0;
        let room = (rows.len() + 1) * ROW_SPACE + SPARE;
        if self.text.len() < room {
            self.text.resize(room, 0);
        }
        let most = 3 * rows.len() + 1;
        if self.steps.len() < most {
            self.steps.resize(most, Step::default());
        }
        let (len, steps) = self.write::<R>(rows);
        self.len = len;
        let mut bits = Bits::default();
        let mut at = 0;
        for steps in self.steps[..steps].chunks_mut(BLOCK_STEPS) {
            at = block(steps, &self.text, at, &mut self.tails, &mut bits, out);
        }
        bits.flush(out);
    }

    /// Writes the text of the rows and the steps that make it; returns the length of each.
    fn write<R: Row>(&mut self, rows: &[[R::Value; 3]]) -> (usize, usize) {
        let Some((first_row, others)) = rows.split_first() else {
            return (0, 0);
        };
        let text = &mut self.text[..];
        let steps = &mut self.steps[..];
        let seen = &mut self.seen;
        seen.fill(0);
        let mut count = 0;
        // The first characters of each column's last numbers, and where they stand, by the row.
        let mut kept = [[(0u64, 0u32); ROWS_KEPT]; 3];

        // The first row, which has nothing to copy. The rows before the second one read as it.
        let (turn, turn_size) = R::TURN;
        let mut at = turn_size - ROW_END.len();
        for (i, part) in turn.into_iter().enumerate() {
            let next = turn.get(i + 1).map_or(0, |next| next << 24);
            store(text, 8 * i, part >> (8 * ROW_END.len()) | next);
        }
        for (column, &value) in first_row.iter().enumerate() {
            let Written { first, size } = R::put(text, at, value);
            kept[column] = [(first, at as u32); ROWS_KEPT];
            at += size;
            if column < 2 {
                store(text, at, R::BETWEEN.0[column]);
                at += R::BETWEEN.1;
            }
        }

        // How many rows up the last copy came from, and how far.
        let (mut usual, mut last_distance) = (1, 0);
        // Whether that copy came from the table, not from a row near it.
        let mut went_far = false;
        // Bytes after the last copy.
        let mut literals = at;
        for (row, values) in (ROWS_KEPT..).zip(others) {
            for (column, &value) in values.iter().enumerate() {
                let end = at;
                if column == 0 {
                    for (i, part) in turn.into_iter().enumerate() {
                        store(text, at + 8 * i, part);
                    }
                    at += turn_size;
                } else {
                    store(text, at, R::BETWEEN.0[column - 1]);
                    at += R::BETWEEN.1;
                }
                let Written { first, size } = R::put(text, at, value);

                let kept = &mut kept[column];
                let mut distance = last_distance;
                let mut same = size;
                // A far copy goes on while it can. It is one of rows that repeat after more than
                // `ROWS_BACK`, and costs nothing more.
                went_far =
                    went_far && literals == 0 && repeats(text, end, at + size, last_distance);
                if !went_far {
                    // The row with the most characters in common, of the first 8; of those the
                    // usual one, whose distance has a short code, or else the nearest.
                    let mut best = 0;
                    for up in 1..=ROWS_BACK {
                        let differences = first ^ kept[(row - up) % ROWS_KEPT].0;
                        // The top bit of each byte before the first that differs, or of all 8. The
                        // characters have none themselves.
                        let same = (differences ^ differences.wrapping_sub(1)) & TOP_BITS;
                        let rank = u64::from(up == usual) << 6 | ((7 - up) << 3 | up) as u64;
                        best = best.max(same | rank);
                    }
                    usual = best as usize & 7;
                    let other = kept[(row - usual) % ROWS_KEPT].1 as usize;
                    distance = at - other;
                    same = 8 - (best & TOP_BITS).leading_zeros() as usize / 8;
                    if same == 8 {
                        while same < size && text[at + same] == text[other + same] {
                            same += 1;
                        }
                    }
                    same = same.min(size);

                    // Or the last place the whole number stood.
                    if same + MIN_COPY <= size {
                        let slot = &mut seen[seen_slot(first, column)];
                        let far = at - std::mem::replace(slot, at as u32) as usize;
                        if far_pays(text, end, at, size, same, far) {
                            went_far = true;
                            distance = far;
                            same = size;
                        }
                    }
                }
                kept[row % ROWS_KEPT] = (first, at as u32);

                // The text before the number is the same too, but the first row has less of it.
                let mut from = end.max(distance);
                literals += from - end;
                // So may be the last digits left over from the number before it.
                if from >= distance + 8 {
                    let differences = load(text, from - 8) ^ load(text, from - 8 - distance);
                    let back = literals.min(differences.leading_zeros() as usize / 8);
                    from -= back;
                    literals -= back;
                }
                let length = at + same - from;
                // With no bytes in between and room for more, the last copy goes on.
                if literals == 0
                    && distance == last_distance
                    && steps[count - 1].length as usize + length <= MAX_COPY
                {
                    steps[count - 1].length += length as u16;
                } else {
                    steps[count] = Step {
                        literals: literals as u16,
                        length: length as u16,
                        past: (distance - 1) as u16,
                    };
                    count += 1;
                }
                last_distance = distance;
                literals = size - same;
                at += size;
            }
        }
        store(text, at, word(ROW_END, 0));
        at += ROW_END.len();
        steps[count] = Step {
            literals: (literals + ROW_END.len()) as u16,
            ..Step::default()
        };
        (at, count + 1)
    }
}

/// The slot of a number that starts with these characters.
#[inline(always)]
fn seen_slot(first: u64, column: usize) -> usize {
    let mixed = (first ^ column as u64).wrapping_mul(0x9e37_79b9_7f4a_7c15);
    (mixed >> (64 - SEEN_BITS)) as usize
}

/// Whether a number of `size` characters at `at` also stands `far` before it, with the text from
/// `end` on, and copying it saves enough over `same` characters from a near row to pay for the
/// longer code.
#[inline(never)]
fn far_pays(text: &[u8], end: usize, at: usize, size: usize, same: usize, far: usize) -> bool {
    let cost = MIN_COPY + usize::from(far > 512) + usize::from(far > 4096);
    far <= WINDOW && same + cost <= size && repeats(text, end.max(far), at + size, far)
}

/// Whether the text between `from` and `to` is also what stands `distance` before it.
#[inline(always)]
fn repeats(text: &[u8], mut from: usize, to: usize, distance: usize) -> bool {
    while from < to {
        let differences = load(text, from) ^ load(text, from - distance);
        if differences != 0 {
            return from + differences.trailing_zeros() as usize / 8 >= to;
        }
        from += 8;
    }
    true
}

const TOP_BITS: u64 = 0x8080_8080_8080_8080;

/// The characters numbers are made of. Their low four bits differ.
const CHARACTERS: &[u8] = b"0123456789.-";
/// Most characters of a tail, and the size of tables by a tail's index.
const TAIL: usize = 3;
const TAIL_INDICES: usize = 2 << (4 * TAIL);

/// Tables by the up to three characters of a number that follow a copy, so they can be counted and
/// written as one. The index is the low four bits of each, the first in the lowest, and a 1 above.
struct Tails {
    counts: Box<[u32; TAIL_INDICES]>,
    codes: Box<[Code; TAIL_INDICES]>,
    /// Every tail there is, with its index.
    all: Vec<(usize, Vec<u8>)>,
}

impl Default for Tails {
    fn default() -> Self {
        let mut all = vec![(1, Vec::new())];
        let mut next = 0;
        while all[next].1.len() < TAIL {
            let (index, tail) = all[next].clone();
            let above = 1 << (4 * tail.len());
            for &character in CHARACTERS {
                let digit = usize::from(character & 0xf) + 0x10;
                let longer = [&tail[..], &[character]].concat();
                all.push((index - above + above * digit, longer));
            }
            next += 1;
        }
        Self {
            counts: Box::new([0; TAIL_INDICES]),
            codes: Box::new([Code::default(); TAIL_INDICES]),
            all,
        }
    }
}

/// The index of the `count` characters at `at`.
#[inline(always)]
fn tail_index(text: &[u8], at: usize, count: usize) -> usize {
    let characters = load(text, at) as usize;
    let digits = characters & 0xf | characters >> 4 & 0xf0 | characters >> 8 & 0xf00;
    let above = 1 << (4 * count);
    above | digits & (above - 1)
}

/// Appends the text from `start` on that `steps` make as a block with its own codes; returns where
/// it ends.
fn block(
    steps: &mut [Step],
    text: &[u8],
    start: usize,
    tails: &mut Tails,
    bits: &mut Bits,
    out: &mut Vec<u8>,
) -> usize {
    let mut literal_counts = [0u32; LITERAL_CODES];
    let mut length_counts = [0u32; DISTANCES];
    let mut past_counts = [0u32; DISTANCES];
    let mut distance_counts = [0u32; DISTANCE_CODES];
    let mut at = start;
    let mut long = 0;
    for step in steps.iter_mut() {
        let count = step.literals as usize;
        if count <= TAIL {
            let index = tail_index(text, at, count);
            tails.counts[index] += 1;
            step.literals = index as u16;
        } else {
            for &byte in &text[at..at + count] {
                literal_counts[byte as usize] += 1;
            }
            long += count;
            step.literals = LONG | count as u16;
        }
        at += count + step.length as usize;
        length_counts[step.length as usize % DISTANCES] += 1;
        match past_counts.get_mut(step.past as usize) {
            Some(count) => *count += u32::from(step.length > 0),
            None => distance_counts[distance_code(step.past.into()).0] += 1,
        }
    }
    let end = at;

    literal_counts[END_OF_BLOCK] = 1;
    for (index, tail) in &tails.all {
        let count = std::mem::take(&mut tails.counts[*index]);
        for &byte in tail {
            literal_counts[byte as usize] += count;
        }
    }
    for length in MIN_COPY..=MAX_COPY {
        literal_counts[COPY_LENGTHS[length].0 as usize] += length_counts[length];
    }
    for (past, &count) in past_counts.iter().enumerate() {
        distance_counts[distance_code(past as u32).0] += count;
    }
    let literal_lengths = code_lengths(&literal_counts, LITERAL_LIMIT);
    let distance_lengths = code_lengths(&distance_counts, DISTANCE_LIMIT);
    write_code_lengths(bits, out, &literal_lengths, &distance_lengths);

    let literals = codes(&literal_lengths);
    let distances = codes(&distance_lengths);
    // Each length's and near distance's code with its extra bits, and the longest in use.
    let mut lengths = [Code::default(); DISTANCES];
    let mut pasts = [Code::default(); DISTANCES];
    let (mut longest, mut farthest) = (0, 0);
    for length in MIN_COPY..=MAX_COPY {
        let (symbol, extra) = COPY_LENGTHS[length];
        lengths[length] = literals[symbol as usize].then(extra);
        if length_counts[length] > 0 {
            longest = longest.max(lengths[length].count());
        }
    }
    for (past, code) in pasts.iter_mut().enumerate() {
        let (symbol, extra) = distance_code(past as u32);
        *code = distances[symbol].then(extra);
        if past_counts[past] > 0 {
            farthest = farthest.max(code.count());
        }
    }
    // What a tail may take so that with a whole step and the up to 7 bits before it, fewer than 64
    // bits wait. The code of a longer one is empty.
    let most = 56 - longest - farthest;
    for (index, tail) in &tails.all {
        let code = tail
            .iter()
            .fold(Code::default(), |code, &c| code.then(literals[c as usize]));
        let fits = code.count() <= most;
        tails.codes[*index] = if fits { code } else { Code::default() };
    }

    // A step takes at most 10 bytes, and the literals of long ones at most 2 each.
    let mut to = out.len();
    out.resize(to + 10 * steps.len() + 2 * long + 8, 0);
    let mut at = start;
    let mut waiting = std::mem::take(bits);
    for step in steps.iter() {
        let index = step.literals as usize;
        let count = if step.literals & LONG != 0 {
            index & !(LONG as usize)
        } else {
            index.ilog2() as usize / 4
        };
        let tail = tails.codes[index % TAIL_INDICES];
        if step.literals & LONG != 0 || (tail.count() == 0 && count > 0) {
            for &byte in &text[at..at + count] {
                waiting.add(literals[byte as usize]);
                to = waiting.store(out, to);
            }
        } else {
            waiting.add(tail);
        }
        at += count + step.length as usize;
        waiting.add(lengths[step.length as usize % DISTANCES]);
        if step.length > 0 {
            match pasts.get(step.past as usize) {
                Some(&code) => waiting.add(code),
                None => {
                    // `most` leaves no room for these.
                    to = waiting.store(out, to);
                    let (symbol, extra) = distance_code(step.past.into());
                    waiting.add(distances[symbol].then(extra));
                }
            }
        }
        to = waiting.store(out, to);
    }
    out.truncate(to);
    *bits = waiting;
    bits.put(out, literals[END_OF_BLOCK]);
    end
}

/// The symbol and extra bits for each copy length.
static COPY_LENGTHS: [(u16, Code); MAX_COPY + 1] = {
    let mut table = [(0, Code::new(0, 0)); MAX_COPY + 1];
    let mut symbol = 257;
    let mut length = MIN_COPY;
    while symbol < 285 {
        // Eight symbols without extra bits, then four each with 1 to 5 bits.
        let count = if symbol < 265 { 0 } else { (symbol - 261) / 4 };
        let mut bits = 0;
        while bits < 1 << count && length < MAX_COPY {
            table[length] = (symbol, Code::new(bits, count as u32));
            length += 1;
            bits += 1;
        }
        symbol += 1;
    }
    table[MAX_COPY] = (285, Code::new(0, 0));
    table
};

/// The symbol and extra bits of a copy's distance less one.
fn distance_code(past: u32) -> (usize, Code) {
    if past < 4 {
        return (past as usize, Code::default());
    }
    let count = 30 - past.leading_zeros();
    let high = past >> count;
    let bits = u64::from(past & ((1 << count) - 1));
    ((2 * count + high) as usize, Code::new(bits, count))
}

/// Up to 57 bits to write, the first in the lowest, and above `COUNT_AT` how many.
#[derive(Clone, Copy, Default)]
struct Code(u64);

const COUNT_AT: u32 = 58;

impl Code {
    const fn new(bits: u64, count: u32) -> Code {
        Code(bits | (count as u64) << COUNT_AT)
    }

    #[inline(always)]
    fn bits(self) -> u64 {
        self.0 & ((1 << COUNT_AT) - 1)
    }

    #[inline(always)]
    fn count(self) -> u32 {
        (self.0 >> COUNT_AT) as u32
    }

    fn then(self, next: Code) -> Code {
        Code::new(
            self.bits() | next.bits() << self.count(),
            self.count() + next.count(),
        )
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
        self.waiting |= code.bits() << self.count;
        self.count += code.count();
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
        self.put(out, Code::new(0, 3));
        self.put(out, Code::new(0, (8 - self.count) % 8));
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
        let bits = code.reverse_bits() >> (32 - u32::from(length));
        Code::new(bits.into(), length.into())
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
            runs.push((symbol, Code::new((repeats - fewest) as u64, count)));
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

    let mut put = |value: usize, count| bits.put(out, Code::new(value as u64, count));
    // Not the last block, with codes of its own.
    put(0b100, 3);
    put(literal_count - 257, 5);
    put(distance_count - 1, 5);
    put(length_count - 4, 4);
    for &symbol in &ORDER[..length_count] {
        put(length_lengths[symbol].into(), 3);
    }
    for (symbol, extra) in runs {
        bits.put(out, length_codes[symbol].then(extra));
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

    fn triangle_text(values: &[u32]) -> String {
        let row = |v: &[u32]| {
            let [a, b, c] = v.try_into().unwrap();
            format!("   <triangle v1=\"{a}\" v2=\"{b}\" v3=\"{c}\" />\n")
        };
        values.chunks(3).map(row).collect()
    }

    /// `units` in whole numbers.
    fn vertex_text(units: &[i64]) -> String {
        let number = |units: i64| {
            let sign = if units < 0 { "-" } else { "" };
            let units = units.abs();
            let text = format!("{sign}{}.{:05}", units / 100_000, units % 100_000);
            text.trim_end_matches('0').trim_end_matches('.').to_string()
        };
        let row = |v: &[i64]| {
            let (x, y, z) = (number(v[0]), number(v[1]), number(v[2]));
            format!("   <vertex x=\"{x}\" y=\"{y}\" z=\"{z}\" />\n")
        };
        units.chunks(3).map(row).collect()
    }

    fn check(deflater: &mut RowDeflater, values: &[i64], case: &str) {
        let coordinates: Vec<f64> = values.iter().map(|&v| v as f64).collect();
        let mut chunk = Vec::new();
        deflater.deflate::<VertexRow>(&coordinates, &mut chunk);
        assert!(deflater.text() == vertex_text(values).as_bytes(), "{case}");
        assert!(inflate(&chunk) == deflater.text(), "{case}");

        let indices: Vec<u32> = values.iter().map(|&v| v as u32).collect();
        let mut chunk = Vec::new();
        deflater.deflate::<TriangleRow>(&indices, &mut chunk);
        assert!(
            deflater.text() == triangle_text(&indices).as_bytes(),
            "{case}"
        );
        assert!(inflate(&chunk) == deflater.text(), "{case}");
    }

    #[test]
    fn chunks_inflate_to_their_rows() {
        let mut state = 1;
        let mut deflater = RowDeflater::default();
        // Few and many different numbers, near and far repeats, and rows past a block's steps.
        for count in [0, 1, 2, 3, 4, 5, 6, 100, 5000, 20_000] {
            for range in [1, 4, 100, 1000, 3000, 1 << 28] {
                // Rows that repeat, or numbers of a few hundred that stand in any column.
                for period in [0, 1, 2, 3, 4, 5, 7, 9, 16, 100, 700] {
                    let scale = 10i64.pow(random(&mut state) % 7);
                    let mut values: Vec<i64> = (0..count * 3)
                        .map(|_| i64::from(random(&mut state) % range) - i64::from(range / 3))
                        .map(|v| v * scale)
                        .collect();
                    let first = if period == 0 { 200 } else { period };
                    for i in 3 * first..values.len() {
                        values[i] = match period {
                            0 => values[random(&mut state) as usize % 600],
                            _ => values[i - 3 * period],
                        };
                    }
                    let case = format!("{count} {range} {period}");
                    check(&mut deflater, &values, &case);
                }
            }
        }
    }

    #[test]
    fn rows_of_any_mix_of_numbers_inflate_to_their_text() {
        // Digits used so unevenly that codes reach their limit, changes in any place of a number,
        // and lengths from one to all characters.
        let mut state = 4;
        let mut deflater = RowDeflater::default();
        for case in 0..400 {
            let steep = 1 + random(&mut state) % 12;
            let changes = 1 + random(&mut state) % 9;
            let mut values = vec![0i64; 3 * (1 + random(&mut state) as usize % 3000)];
            for i in 0..values.len() {
                let above = if i < 3 { 0 } else { values[i - 3] };
                values[i] = if random(&mut state) % 10 < changes {
                    let digit = i64::from((1 + random(&mut state) % 1023).ilog2() * steep / 9 % 10);
                    let place = 10i64.pow(random(&mut state) % 14);
                    (above / place * place + digit * place) % 999_999_999_999_999
                } else {
                    above
                };
                if random(&mut state).is_multiple_of(40) {
                    values[i] = -values[i];
                }
            }
            check(&mut deflater, &values, &format!("case {case}"));
        }
    }

    #[test]
    fn the_longest_rows_fit() {
        let mut deflater = RowDeflater::default();
        for count in [1, 2, 3, 2000] {
            let long: Vec<i64> = (0..3 * count)
                .map(|i| -999_999_999_999_999 + i as i64 % 2)
                .collect();
            check(&mut deflater, &long, "longest");
            assert!(vertex_text(&long).len() / count <= ROW_SPACE);
        }
        deflater.deflate::<TriangleRow>(&[u32::MAX; 9], &mut Vec::new());
        assert_eq!(deflater.text(), triangle_text(&[u32::MAX; 9]).as_bytes());
    }

    #[test]
    fn rows_that_repeat_far_back_are_copied_whole() {
        // Rows with nothing in common that repeat after more than are looked back.
        let mut state = 7;
        let mut deflater = RowDeflater::default();
        for period in [7, 20, 500] {
            let own: Vec<u32> = (0..3 * period).map(|_| random(&mut state)).collect();
            let size_of = |deflater: &mut RowDeflater, rows: usize| {
                let mut chunk = Vec::new();
                let values: Vec<u32> = own.iter().copied().cycle().take(3 * rows).collect();
                deflater.deflate::<TriangleRow>(&values, &mut chunk);
                assert!(inflate(&chunk) == triangle_text(&values).as_bytes());
                chunk.len()
            };
            let once = size_of(&mut deflater, period);
            let often = size_of(&mut deflater, period + 5000);
            // A copy of the most characters there can be takes two codes, and a row about 60.
            assert!(often - once < 5000, "{period}: {once} and {often} bytes");
        }
    }

    #[test]
    fn a_chunk_depends_on_its_own_rows_only() {
        let mut state = 5;
        let mut deflater = RowDeflater::default();
        let values: Vec<u32> = (0..9000).map(|_| random(&mut state) % 5000).collect();
        let mut first = Vec::new();
        deflater.deflate::<TriangleRow>(&values, &mut first);
        deflater.deflate::<TriangleRow>(&[u32::MAX; 90_000], &mut Vec::new());
        let mut again = b"before".to_vec();
        deflater.deflate::<TriangleRow>(&values, &mut again);
        assert!(again == [b"before", &first[..]].concat());
    }

    #[test]
    fn every_copy_length_and_distance_and_tail_is_written_right() {
        let mut state = 9;
        let mut text: Vec<u8> = Vec::new();
        let mut steps = Vec::new();
        let mut character = || CHARACTERS[random(&mut state) as usize % CHARACTERS.len()];
        text.extend((0..WINDOW - 1).map(|_| character()));
        for i in 0..4 * DISTANCES {
            let literals = if i == 0 { WINDOW - 1 } else { i % 6 };
            if i > 0 {
                text.extend((0..literals).map(|_| character()));
            }
            // All the near ones, and some far ones up to the farthest.
            let distance = match i % 5 {
                4 if i > 5 => WINDOW - i * 31 % (WINDOW - DISTANCES),
                _ => 1 + i % DISTANCES,
            };
            let length = MIN_COPY + i % (MAX_COPY - MIN_COPY + 1);
            for _ in 0..length {
                text.push(text[text.len() - distance]);
            }
            steps.push(Step {
                literals: literals as u16,
                length: length as u16,
                past: (distance - 1) as u16,
            });
        }
        text.extend(b"\" />\n");
        steps.push(Step {
            literals: 5,
            ..Step::default()
        });
        let plain = text.clone();
        text.resize(plain.len() + SPARE, 0);
        let (mut bits, mut chunk, mut tails) = Default::default();
        let mut at = 0;
        for steps in steps.chunks_mut(500) {
            at = block(steps, &text, at, &mut tails, &mut bits, &mut chunk);
        }
        bits.flush(&mut chunk);
        assert_eq!(at, plain.len());
        assert!(inflate(&chunk) == plain);
    }

    #[test]
    fn steps_of_any_size_in_bits_are_written_right() {
        // Each character, length and distance half as often as the one before gives the rare ones
        // long codes. A few steps then join those, for sizes around the 64 bits that can wait.
        let mut state = 12;
        let mut tails = Tails::default();
        // With the longest codes for near distances, and for far ones only.
        let distances = [
            [1, 2, 3, 4, 5, 6, 7, 9, 13, 200, 300, 500],
            [1, 2, 3, 4, 5, 6, 7, 9, 13, 9000, 20_000, WINDOW],
        ];
        for case in 0..60 {
            let mut text = b"0".repeat(WINDOW - 1 + MIN_COPY);
            let mut steps = vec![Step {
                literals: (WINDOW - 1) as u16,
                length: MIN_COPY as u16,
                past: 0,
            }];
            for i in 0..8000 {
                let rare = i % 1000 == 999;
                let mut pick = |most: u32, rare: bool| {
                    let halvings = (random(&mut state) | 1 << 20).trailing_zeros();
                    let rarest = random(&mut state) % 3;
                    (if rare {
                        most - rarest
                    } else {
                        halvings.min(most)
                    }) as usize
                };
                let literals = if rare { TAIL } else { 1 };
                for nth in 0..literals {
                    // Every other time one common character, so that the tail still fits.
                    text.push(CHARACTERS[pick(11, rare && (nth > 0 || i % 2000 == 999))]);
                }
                let length = [3, 4, 5, 6, 7, 8, 9, 10, 12, 140, 180, 250][pick(11, rare)];
                let distance = distances[case % 2][pick(11, rare)];
                for _ in 0..length {
                    text.push(text[text.len() - distance]);
                }
                steps.push(Step {
                    literals: literals as u16,
                    length,
                    past: (distance - 1) as u16,
                });
            }
            let len = text.len();
            text.resize(len + SPARE, 0);
            let (mut bits, mut chunk) = Default::default();
            let end = block(&mut steps, &text, 0, &mut tails, &mut bits, &mut chunk);
            bits.flush(&mut chunk);
            assert_eq!(end, len);
            assert!(inflate(&chunk) == text[..len], "case {case}");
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
