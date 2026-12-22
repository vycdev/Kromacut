//! Compresses one ZIP entry, and writes the vertex and triangle rows of a 3MF model as text on the
//! way, a port of `meshRowsXml` in `src/lib/meshRows.ts` that must match it byte for byte.
//!
//! Every call ends its output on a byte boundary with a deflate sync flush. The archive so far is
//! then valid up to that point, so if a call fails, JavaScript can compress the rest of the entry
//! from there.

use miniz_oxide::deflate::core::{compress_to_output, CompressorOxide, TDEFLFlush, TDEFLStatus};

/// The crate's probe setting at 4, a short search, with lazy matching, as raw deflate: no zlib header, no
/// checksum. Model text repeats so regularly that this beats the crate's level 2 on size and its
/// level 4 on speed.
const FLAGS: u32 = 4;

/// Coordinates are in hundred-thousandths. Must equal `COORD_SCALE` in TypeScript.
const COORD_DIGITS: usize = 5;
/// From here on, JavaScript's shortest form of a coordinate may differ from its exact decimals.
const MAX_UNITS: f64 = 1e15;

const CRC_TABLES: [[u32; 256]; 8] = crc_tables();

const fn crc_tables() -> [[u32; 256]; 8] {
    let mut tables = [[0; 256]; 8];
    let mut n = 0;
    while n < 256 {
        let mut c = n as u32;
        let mut k = 0;
        while k < 8 {
            c = if c & 1 != 0 {
                0xedb8_8320 ^ (c >> 1)
            } else {
                c >> 1
            };
            k += 1;
        }
        tables[0][n] = c;
        n += 1;
    }
    let mut table = 1;
    while table < 8 {
        let mut n = 0;
        while n < 256 {
            let c = tables[table - 1][n];
            tables[table][n] = tables[0][(c & 0xff) as usize] ^ (c >> 8);
            n += 1;
        }
        table += 1;
    }
    tables
}

/// Continues a CRC-32 over `bytes`; start from 0.
pub fn crc32(bytes: &[u8], crc: u32) -> u32 {
    let t = &CRC_TABLES;
    let mut c = !crc;
    let (blocks, rest) = bytes.as_chunks::<8>();
    for b in blocks {
        c ^= u32::from_le_bytes([b[0], b[1], b[2], b[3]]);
        c = t[7][(c & 0xff) as usize]
            ^ t[6][(c >> 8 & 0xff) as usize]
            ^ t[5][(c >> 16 & 0xff) as usize]
            ^ t[4][(c >> 24) as usize]
            ^ t[3][b[4] as usize]
            ^ t[2][b[5] as usize]
            ^ t[1][b[6] as usize]
            ^ t[0][b[7] as usize];
    }
    for &b in rest {
        c = t[0][((c ^ u32::from(b)) & 0xff) as usize] ^ (c >> 8);
    }
    !c
}

/// Appends `value` in decimal, with at least `digits` digits.
fn push_integer(text: &mut Vec<u8>, mut value: u64, digits: usize) {
    let mut buffer = [b'0'; 20];
    let mut at = buffer.len();
    while value > 0 || at > buffer.len() - digits {
        at -= 1;
        buffer[at] = b'0' + (value % 10) as u8;
        value /= 10;
    }
    text.extend_from_slice(&buffer[at..]);
}

/// Appends a coordinate as `(units / 100000).toString()` would write it.
fn push_coordinate(text: &mut Vec<u8>, units: f64) {
    const SCALE: u64 = 10u64.pow(COORD_DIGITS as u32);
    let magnitude = units.abs() as u64;
    if units < 0.0 && magnitude > 0 {
        text.push(b'-');
    }
    push_integer(text, magnitude / SCALE, 1);
    let mut fraction = magnitude % SCALE;
    if fraction == 0 {
        return;
    }
    let mut digits = COORD_DIGITS;
    while fraction.is_multiple_of(10) {
        fraction /= 10;
        digits -= 1;
    }
    text.push(b'.');
    push_integer(text, fraction, digits);
}

/// Appends a row per vertex, `xyz` in coordinate units; false, having appended nothing, if a
/// coordinate is not a whole number in the range this writes exactly.
fn push_vertices(text: &mut Vec<u8>, xyz: &[f64]) -> bool {
    if !xyz.iter().all(|u| u.abs() < MAX_UNITS && u.fract() == 0.0) {
        return false;
    }
    for &[x, y, z] in xyz.as_chunks::<3>().0 {
        text.extend_from_slice(b"   <vertex x=\"");
        push_coordinate(text, x);
        text.extend_from_slice(b"\" y=\"");
        push_coordinate(text, y);
        text.extend_from_slice(b"\" z=\"");
        push_coordinate(text, z);
        text.extend_from_slice(b"\" />\n");
    }
    true
}

/// Appends a row per triangle of three vertex indices.
fn push_triangles(text: &mut Vec<u8>, indices: &[u32]) {
    for &[a, b, c] in indices.as_chunks::<3>().0 {
        text.extend_from_slice(b"   <triangle v1=\"");
        push_integer(text, a.into(), 1);
        text.extend_from_slice(b"\" v2=\"");
        push_integer(text, b.into(), 1);
        text.extend_from_slice(b"\" v3=\"");
        push_integer(text, c.into(), 1);
        text.extend_from_slice(b"\" />\n");
    }
}

pub struct ZipEntry {
    compressor: Box<CompressorOxide>,
    text: Vec<u8>,
    /// The compressed bytes of the last call.
    pub output: Vec<u8>,
    /// The CRC-32 of everything written.
    pub crc: u32,
    /// Bytes the last call wrote, before compression.
    pub written: usize,
}

impl Default for ZipEntry {
    fn default() -> Self {
        Self::new()
    }
}

impl ZipEntry {
    pub fn new() -> Self {
        Self {
            compressor: Box::new(CompressorOxide::new(FLAGS)),
            text: Vec::new(),
            output: Vec::new(),
            crc: 0,
            written: 0,
        }
    }

    pub fn write(&mut self, bytes: &[u8]) {
        self.crc = crc32(bytes, self.crc);
        self.written = bytes.len();
        self.deflate(bytes, TDEFLFlush::Sync);
    }

    /// Writes vertex rows; false, with nothing written, if JavaScript must write them.
    pub fn vertices(&mut self, xyz: &[f64]) -> bool {
        self.rows(|text| push_vertices(text, xyz))
    }

    pub fn triangles(&mut self, indices: &[u32]) {
        self.rows(|text| {
            push_triangles(text, indices);
            true
        });
    }

    /// Ends the entry.
    pub fn finish(&mut self) {
        self.written = 0;
        self.deflate(&[], TDEFLFlush::Finish);
    }

    fn rows(&mut self, push: impl FnOnce(&mut Vec<u8>) -> bool) -> bool {
        let mut text = std::mem::take(&mut self.text);
        text.clear();
        let pushed = push(&mut text);
        if pushed {
            self.write(&text);
        }
        self.text = text;
        pushed
    }

    fn deflate(&mut self, input: &[u8], flush: TDEFLFlush) {
        let output = &mut self.output;
        output.clear();
        // Taking the output as it comes finishes the flush before this returns. `compress` can stop
        // with the flush still owed when its output buffer fills, which looks like success.
        let (status, read) = compress_to_output(&mut self.compressor, input, flush, |bytes| {
            output.extend_from_slice(bytes);
            true
        });
        let expected = if flush == TDEFLFlush::Finish {
            TDEFLStatus::Done
        } else {
            TDEFLStatus::Okay
        };
        assert!(status == expected && read == input.len(), "deflate failed");
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use miniz_oxide::inflate::decompress_to_vec;

    fn coordinate(units: f64) -> String {
        let mut text = Vec::new();
        push_coordinate(&mut text, units);
        String::from_utf8(text).unwrap()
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
            (999_999_999_999_999.0, "9999999999.99999"),
        ] {
            assert_eq!(coordinate(units), expected);
        }
    }

    #[test]
    fn crc_matches_the_check_value_across_splits() {
        let bytes = b"123456789";
        assert_eq!(crc32(bytes, 0), 0xcbf4_3926);
        for split in 0..=bytes.len() {
            let (a, b) = bytes.split_at(split);
            assert_eq!(crc32(b, crc32(a, 0)), 0xcbf4_3926);
        }
    }

    #[test]
    fn calls_join_into_one_deflate_stream() {
        let mut entry = ZipEntry::new();
        let mut packed = Vec::new();
        let mut plain = Vec::new();
        let mut take = |entry: &ZipEntry, text: &[u8]| {
            packed.extend_from_slice(&entry.output);
            plain.extend_from_slice(text);
            assert_eq!(entry.written, text.len());
            assert_eq!(entry.crc, crc32(&plain, 0));
        };
        entry.write(b"<mesh>\n");
        take(&entry, b"<mesh>\n");
        assert!(entry.vertices(&[0.0, 150_000.0, -20.0]));
        take(&entry, b"   <vertex x=\"0\" y=\"1.5\" z=\"-0.0002\" />\n");
        entry.triangles(&[0, 1, 4_294_967_295]);
        take(
            &entry,
            b"   <triangle v1=\"0\" v2=\"1\" v3=\"4294967295\" />\n",
        );
        // Data that does not compress fills the output buffer more than once.
        let mut state = 1u32;
        let noise: Vec<u8> = (0..1_000_000)
            .map(|_| {
                state = state.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                (state >> 24) as u8
            })
            .collect();
        entry.write(&noise);
        take(&entry, &noise);
        entry.write(b"");
        take(&entry, b"");
        entry.finish();
        take(&entry, b"");
        assert_eq!(decompress_to_vec(&packed).unwrap(), plain);
    }

    #[test]
    fn every_call_ends_on_a_flushed_boundary() {
        // Sizes around the compressor's own block and output limits, compressible or not. Closing
        // the stream after any call with an empty final block must give everything written so far.
        for noise in [false, true] {
            for size in [1, 1000, 32_768, 65_535, 85_196, 95_335, 131_072, 300_000] {
                let mut state = size as u32;
                let bytes: Vec<u8> = (0..size)
                    .map(|i| {
                        state = state.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                        if noise {
                            (state >> 24) as u8
                        } else {
                            b"<v x=0/>"[i % 8]
                        }
                    })
                    .collect();
                let mut entry = ZipEntry::new();
                let mut packed = Vec::new();
                for call in 1..=3 {
                    entry.write(&bytes);
                    packed.extend_from_slice(&entry.output);
                    let closed = [&packed[..], &[0x03, 0x00]].concat();
                    let plain = decompress_to_vec(&closed).expect("a complete stream");
                    assert!(plain == bytes.repeat(call), "{size} bytes, call {call}");
                }
            }
        }
    }

    #[test]
    fn odd_coordinates_are_left_to_javascript() {
        for bad in [f64::NAN, f64::INFINITY, 0.5, 1e15, -1e300] {
            let mut entry = ZipEntry::new();
            assert!(!entry.vertices(&[0.0, 1.0, bad]));
            assert_eq!((entry.crc, entry.output.len()), (0, 0));
        }
    }
}
