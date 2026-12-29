//! Writes the numbers of a 3MF model's vertex and triangle rows, which together with the text around
//! them must match `meshRowsXml` in `src/lib/meshRows.ts` byte for byte.
//!
//! Digits are worked out eight at a time and stored eight bytes at a time, so a write may leave
//! others after the number, within `MAX_NUMBER + 8` of its start. The next write covers them.

/// Coordinates are in hundred-thousandths. Must equal `COORD_SCALE` in TypeScript.
const UNITS: u32 = 100_000;
/// From here on, JavaScript's shortest form of a coordinate may differ from its exact decimals.
const MAX_UNITS: f64 = 1e15;
/// The most characters of a number: a sign, ten digits, a point and five decimals.
pub const MAX_NUMBER: usize = 17;

const ZEROS: u64 = 0x3030_3030_3030_3030;

/// A number that was written.
#[derive(Clone, Copy)]
pub struct Written {
    /// Its first 8 characters, the first in the lowest byte. A shorter one has the quote that
    /// follows it and then zeros.
    pub first: u64,
    /// How many characters it took.
    pub size: usize,
}

impl Written {
    /// `first` may hold anything after the number.
    #[inline(always)]
    fn new(first: u64, size: usize) -> Self {
        let first = if size < 8 {
            first & ((1 << (8 * size)) - 1) | u64::from(b'"') << (8 * size)
        } else {
            first
        };
        Self { first, size }
    }
}

#[inline(always)]
pub fn load(text: &[u8], at: usize) -> u64 {
    u64::from_le_bytes(*text[at..].first_chunk().expect("room after the text"))
}

#[inline(always)]
pub fn store(text: &mut [u8], at: usize, bytes: u64) {
    text[at..at + 8].copy_from_slice(&bytes.to_le_bytes());
}

/// The eight digits of a value below 100,000,000 as bytes of 0 to 9, the first in the lowest.
#[inline(always)]
fn digits(value: u32) -> u64 {
    // Splits every part in two: into fours, then pairs, then digits. Multiplying and shifting
    // divides by 100 and by 10, exactly for parts this small.
    let fours = u64::from(value / 10_000) | u64::from(value % 10_000) << 32;
    let high = (fours * 10_486) >> 20 & 0x7f_0000_007f;
    let pairs = high | (fours - high * 100) << 16;
    let high = (pairs * 103) >> 10 & 0x000f_000f_000f_000f;
    high | (pairs - high * 10) << 8
}

/// Writes a value below 100,000,000 at `at`; returns its characters and how many.
#[inline(always)]
fn put_small(text: &mut [u8], at: usize, value: u32) -> (u64, usize) {
    let digits = digits(value);
    // Zeros before the first other digit go, but the last digit stays.
    let skipped = (digits | 1 << 56).trailing_zeros() as usize / 8;
    let characters = (digits + ZEROS) >> (8 * skipped);
    store(text, at, characters);
    (characters, 8 - skipped)
}

/// Writes a value of up to ten digits at `at`; returns its first 8 characters and its size.
fn put_large(text: &mut [u8], at: usize, value: u64) -> (u64, usize) {
    let (_, size) = put_small(text, at, (value / 100_000_000) as u32);
    store(
        text,
        at + size,
        digits((value % 100_000_000) as u32) + ZEROS,
    );
    (load(text, at), size + 8)
}

/// Writes a vertex index at `at`.
#[inline(always)]
pub fn put_index(text: &mut [u8], at: usize, index: u32) -> Written {
    let (first, size) = if index < 100_000_000 {
        put_small(text, at, index)
    } else {
        put_large(text, at, index.into())
    };
    Written::new(first, size)
}

/// Whether this writes these coordinates, in units, exactly as JavaScript does.
pub fn are_plain(coordinates: &[f64]) -> bool {
    coordinates
        .iter()
        .all(|units| units.abs() < MAX_UNITS && units.fract() == 0.0)
}

/// Writes a coordinate of plain units at `at` as `(units / 100000).toString()` would.
#[inline(always)]
pub fn put_coordinate(text: &mut [u8], at: usize, units: f64) -> Written {
    // Not for -0, which JavaScript writes as 0.
    let sign = usize::from(units < 0.0);
    text[at] = b'-';
    let magnitude = units.abs();
    let ((first, whole), decimals) = if magnitude <= f64::from(u32::MAX) {
        let magnitude = magnitude as u32;
        (
            put_small(text, at + sign, magnitude / UNITS),
            magnitude % UNITS,
        )
    } else {
        let magnitude = magnitude as u64;
        let units = u64::from(UNITS);
        let whole = magnitude / units;
        let written = if whole < 100_000_000 {
            put_small(text, at + sign, whole as u32)
        } else {
            put_large(text, at + sign, whole)
        };
        (written, (magnitude % units) as u32)
    };
    let (first, whole) = if sign == 1 {
        (first << 8 | u64::from(b'-'), whole + 1)
    } else {
        (first, whole)
    };
    if decimals == 0 {
        return Written::new(first, whole);
    }
    // The last five of eight digits, without the zeros at the end.
    let decimals = digits(decimals) >> 24;
    let kept = 8 - decimals.leading_zeros() as usize / 8;
    let end = u64::from(b'.') | (decimals + (ZEROS >> 24)) << 8;
    store(text, at + whole, end);
    let first = if whole < 8 {
        first & ((1 << (8 * whole)) - 1) | end << (8 * whole)
    } else {
        first
    };
    Written::new(first, whole + 1 + kept)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The text of a number, once `Written` agrees with it.
    fn text_of(put: impl Fn(&mut [u8], usize) -> Written) -> String {
        let mut text = [b'~'; 1 + MAX_NUMBER + 8];
        let Written { first, size } = put(&mut text, 1);
        assert_eq!(text[0], b'~');
        text[1 + size] = b'"';
        let mut expected = [0; 8];
        let shown = 8.min(size + 1);
        expected[..shown].copy_from_slice(&text[1..1 + shown]);
        assert_eq!(first, u64::from_le_bytes(expected));
        String::from_utf8(text[1..1 + size].to_vec()).unwrap()
    }

    fn coordinate(units: f64) -> String {
        text_of(|text, at| put_coordinate(text, at, units))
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
        let mut state = 1u64;
        let random = (0..200_000).map(move |i| {
            state = state
                .wrapping_mul(6_364_136_223_846_793_005)
                .wrapping_add(1);
            (state >> 13) % 10u64.pow(1 + i % 15)
        });
        let edges = (0..=15).flat_map(|digits| around(10u64.pow(digits)));
        for value in edges.chain(around(1 << 32)).chain(random) {
            if let Ok(index) = u32::try_from(value) {
                let text = text_of(|text, at| put_index(text, at, index));
                assert_eq!(text, index.to_string());
            }
            if (value as f64) < MAX_UNITS {
                let decimals = format!("{}.{:05}", value / 100_000, value % 100_000);
                let expected = decimals.trim_end_matches('0').trim_end_matches('.');
                assert_eq!(coordinate(value as f64), expected);
                if value > 0 {
                    assert_eq!(coordinate(-(value as f64)), format!("-{expected}"));
                }
            }
        }
    }

    #[test]
    fn odd_coordinates_are_not_plain() {
        assert!(are_plain(&[0.0, -0.0, 7.0, 1e15 - 1.0]));
        for bad in [f64::NAN, f64::INFINITY, 0.5, 1e15, -1e300] {
            assert!(!are_plain(&[0.0, 1.0, bad]));
        }
    }
}
