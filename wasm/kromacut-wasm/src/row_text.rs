//! Writes the vertex and triangle rows of a 3MF model as text, a port of `meshRowsXml` in
//! `src/lib/meshRows.ts` that must match it byte for byte.

/// Coordinates are in hundred-thousandths. Must equal `COORD_SCALE` in TypeScript.
const COORD_DIGITS: usize = 5;
/// From here on, JavaScript's shortest form of a coordinate may differ from its exact decimals.
const MAX_UNITS: f64 = 1e15;

/// The most characters of a number: a sign, ten digits, a point and five decimals.
pub const MAX_NUMBER: usize = 17;
/// More than any row takes: three numbers and up to 34 characters around them.
const ROW_SPACE: usize = 96;
const ROW_END: &[u8; 5] = b"\" />\n";

/// The text of a run of rows, and where each number stands in it.
#[derive(Default)]
pub struct RowText {
    /// The text, and room after it.
    bytes: Vec<u8>,
    len: usize,
    /// The start and end of each number, in order.
    pub numbers: Vec<(u32, u32)>,
}

impl RowText {
    pub fn text(&self) -> &[u8] {
        &self.bytes[..self.len]
    }

    /// The text and at least `ROW_SPACE` zeros after it, to read a few bytes at a time.
    pub fn with_room(&self) -> &[u8] {
        &self.bytes
    }

    /// Writes a row per vertex, `xyz` in coordinate units; false, with nothing written, if a
    /// coordinate is not a whole number in the range this writes exactly.
    pub fn vertices(&mut self, xyz: &[f64]) -> bool {
        if !xyz.iter().all(|u| u.abs() < MAX_UNITS && u.fract() == 0.0) {
            return false;
        }
        self.rows(
            xyz,
            b"   <vertex x=\"",
            [b"\" y=\"", b"\" z=\""],
            put_coordinate,
        );
        true
    }

    /// Writes a row per triangle of three vertex indices.
    pub fn triangles(&mut self, indices: &[u32]) {
        self.rows(
            indices,
            b"   <triangle v1=\"",
            [b"\" v2=\"", b"\" v3=\""],
            put_integer,
        );
    }

    #[inline(always)]
    fn rows<T: Copy, const FIRST: usize, const NEXT: usize>(
        &mut self,
        values: &[T],
        first: &[u8; FIRST],
        next: [&[u8; NEXT]; 2],
        put: impl Fn(&mut [u8], T) -> usize,
    ) {
        let rows = values.as_chunks::<3>().0;
        // One row's room for the zeros of `with_room`.
        let space = (rows.len() + 1) * ROW_SPACE;
        if self.bytes.len() < space {
            self.bytes.resize(space, 0);
        }
        self.numbers.clear();
        self.numbers.reserve(rows.len() * 3);
        let mut from = 0;
        for &[a, b, c] in rows {
            let row = &mut self.bytes[from..from + ROW_SPACE];
            let mut at = 0;
            let mut number = |row: &mut [u8], at: usize, value: T| {
                let end = at + put(&mut row[at..], value);
                self.numbers.push(((from + at) as u32, (from + end) as u32));
                end
            };
            at = push(row, at, first);
            at = number(row, at, a);
            at = push(row, at, next[0]);
            at = number(row, at, b);
            at = push(row, at, next[1]);
            at = number(row, at, c);
            from += push(row, at, ROW_END);
        }
        self.bytes[from..from + ROW_SPACE].fill(0);
        self.len = from;
    }
}

/// Copies `bytes` to `at`; returns where they end.
#[inline(always)]
fn push<const N: usize>(row: &mut [u8], at: usize, bytes: &[u8; N]) -> usize {
    row[at..at + N].copy_from_slice(bytes);
    at + N
}

/// The two digits of 0 to 99.
const PAIRS: [[u8; 2]; 100] = {
    let mut pairs = [[0; 2]; 100];
    let mut n = 0;
    while n < 100 {
        pairs[n] = [b'0' + (n / 10) as u8, b'0' + (n % 10) as u8];
        n += 1;
    }
    pairs
};

/// Writes `value` at the start of `text`; returns how many characters it took.
#[inline(always)]
fn put_integer(text: &mut [u8], value: u32) -> usize {
    let digits = match value {
        0..10 => 1,
        10..100 => 2,
        100..1_000 => 3,
        1_000..10_000 => 4,
        10_000..100_000 => 5,
        100_000..1_000_000 => 6,
        1_000_000..10_000_000 => 7,
        10_000_000..100_000_000 => 8,
        100_000_000..1_000_000_000 => 9,
        _ => 10,
    };
    put_digits(&mut text[..digits], value);
    digits
}

/// Fills `text` with the last digits of `value`, zeros first.
#[inline(always)]
fn put_digits(text: &mut [u8], mut value: u32) {
    let (pairs, first) = {
        let odd = text.len() % 2;
        let (first, pairs) = text.split_at_mut(odd);
        (pairs, first)
    };
    for pair in pairs.as_chunks_mut::<2>().0.iter_mut().rev() {
        *pair = PAIRS[(value % 100) as usize];
        value /= 100;
    }
    if let [digit] = first {
        *digit = b'0' + (value % 10) as u8;
    }
}

/// Writes a coordinate of whole units below `MAX_UNITS` as `(units / 100000).toString()` would.
#[inline(always)]
fn put_coordinate(text: &mut [u8], units: f64) -> usize {
    const SCALE: u32 = 10u32.pow(COORD_DIGITS as u32);
    let mut at = 0;
    if units < 0.0 {
        text[0] = b'-';
        at = 1;
    }
    let magnitude = units.abs();
    let fraction = if magnitude <= f64::from(u32::MAX) {
        let magnitude = magnitude as u32;
        at += put_integer(&mut text[at..], magnitude / SCALE);
        magnitude % SCALE
    } else {
        let magnitude = magnitude as u64;
        // At most ten digits, one more than always fits in 32 bits.
        let whole = magnitude / u64::from(SCALE);
        at += put_integer(&mut text[at..], (whole / 10) as u32);
        text[at] = b'0' + (whole % 10) as u8;
        at += 1;
        (magnitude % u64::from(SCALE)) as u32
    };
    if fraction == 0 {
        return at;
    }
    text[at] = b'.';
    at += 1 + COORD_DIGITS;
    put_digits(&mut text[at - COORD_DIGITS..at], fraction);
    while text[at - 1] == b'0' {
        at -= 1;
    }
    at
}

#[cfg(test)]
mod tests {
    use super::*;

    fn coordinate(units: f64) -> String {
        let mut text = [b'~'; MAX_NUMBER];
        let length = put_coordinate(&mut text, units);
        assert!(text[length..].iter().all(|&b| b == b'~' || b == b'0'));
        String::from_utf8(text[..length].to_vec()).unwrap()
    }

    #[test]
    fn coordinates_read_as_javascript_writes_them() {
        for (units, expected) in [
            (0.0, "0"),
            (-0.0, "0"),
            (1.0, "0.00001"),
            (-1.0, "-0.00001"),
            (100_000.0, "1"),
            (-150_000.0, "-1.5"),
            (12_345_678.0, "123.45678"),
            (1_200_300.0, "12.003"),
            (10_000_010.0, "100.0001"),
            (4_294_967_295.0, "42949.67295"),
            (4_294_967_296.0, "42949.67296"),
            (-4_295_000_000.0, "-42950"),
            (999_999_999_999_999.0, "9999999999.99999"),
            (-999_999_999_999_999.0, "-9999999999.99999"),
        ] {
            assert_eq!(coordinate(units), expected);
        }
    }

    #[test]
    fn numbers_of_every_length_match_the_standard_library() {
        let around = |edge: u64| (edge.saturating_sub(12)..edge + 12).chain([edge / 3, edge * 7]);
        for edge in (0..=15).map(|digits| 10u64.pow(digits)) {
            for value in around(edge) {
                if let Ok(index) = u32::try_from(value) {
                    let mut text = [0; MAX_NUMBER];
                    let length = put_integer(&mut text, index);
                    assert_eq!(text[..length], *index.to_string().as_bytes());
                }
                if (value as f64) < MAX_UNITS {
                    let decimals = format!("{}.{:05}", value / 100_000, value % 100_000);
                    let expected = decimals.trim_end_matches('0').trim_end_matches('.');
                    assert_eq!(coordinate(value as f64), expected);
                }
            }
        }
    }

    #[test]
    fn rows_say_where_their_numbers_stand() {
        let mut rows = RowText::default();
        rows.triangles(&[0, 1, 4_294_967_295, 7, 8, 9]);
        let expected = "   <triangle v1=\"0\" v2=\"1\" v3=\"4294967295\" />\n   <triangle v1=\"7\" v2=\"8\" v3=\"9\" />\n";
        assert_eq!(rows.text(), expected.as_bytes());
        assert!(rows.vertices(&[0.0, 150_000.0, -20.0]));
        assert_eq!(
            rows.text(),
            b"   <vertex x=\"0\" y=\"1.5\" z=\"-0.0002\" />\n"
        );
        let numbers: Vec<_> = rows
            .numbers
            .iter()
            .map(|&(start, end)| &rows.text()[start as usize..end as usize])
            .collect();
        assert_eq!(numbers, [&b"0"[..], b"1.5", b"-0.0002"]);
    }

    #[test]
    fn the_longest_rows_fit() {
        let mut rows = RowText::default();
        assert!(rows.vertices(&[-999_999_999_999_999.0; 9]));
        assert!(rows.text().len() / 3 <= ROW_SPACE);
        rows.triangles(&[u32::MAX; 9]);
        assert!(rows.text().len() / 3 <= ROW_SPACE);
    }

    #[test]
    fn odd_coordinates_are_left_to_javascript() {
        for bad in [f64::NAN, f64::INFINITY, 0.5, 1e15, -1e300] {
            assert!(!RowText::default().vertices(&[0.0, 1.0, bad]));
        }
    }
}
