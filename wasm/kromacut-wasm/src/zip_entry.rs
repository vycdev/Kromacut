//! Compresses one ZIP entry of a 3MF: the vertex and triangle rows of its meshes with a compressor
//! made for them (`row_deflate`), and the text around them with a general one.
//!
//! Every call ends its output on a byte boundary with a deflate sync flush. The archive so far is
//! then valid up to that point, so if a call fails, JavaScript can compress the rest of the entry
//! from there.

use miniz_oxide::deflate::core::{compress_to_output, CompressorOxide, TDEFLFlush, TDEFLStatus};

use crate::row_deflate::RowDeflater;
use crate::row_text::RowText;

/// The crate's probe setting at 4, a short search, with lazy matching, as raw deflate: no zlib
/// header, no checksum.
const FLAGS: u32 = 4;

static CRC_TABLES: [[u32; 256]; 16] = crc_tables();

const fn crc_tables() -> [[u32; 256]; 16] {
    let mut tables = [[0; 256]; 16];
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
    while table < 16 {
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
    let (blocks, rest) = bytes.as_chunks::<16>();
    for b in blocks {
        c ^= u32::from_le_bytes([b[0], b[1], b[2], b[3]]);
        c = t[15][(c & 0xff) as usize]
            ^ t[14][(c >> 8 & 0xff) as usize]
            ^ t[13][(c >> 16 & 0xff) as usize]
            ^ t[12][(c >> 24) as usize]
            ^ t[11][b[4] as usize]
            ^ t[10][b[5] as usize]
            ^ t[9][b[6] as usize]
            ^ t[8][b[7] as usize]
            ^ t[7][b[8] as usize]
            ^ t[6][b[9] as usize]
            ^ t[5][b[10] as usize]
            ^ t[4][b[11] as usize]
            ^ t[3][b[12] as usize]
            ^ t[2][b[13] as usize]
            ^ t[1][b[14] as usize]
            ^ t[0][b[15] as usize];
    }
    for &b in rest {
        c = t[0][((c ^ u32::from(b)) & 0xff) as usize] ^ (c >> 8);
    }
    !c
}

pub struct ZipEntry {
    compressor: Box<CompressorOxide>,
    /// Whether rows were written since `compressor` last ran.
    behind: bool,
    rows: RowText,
    row_deflater: RowDeflater,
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
            behind: false,
            rows: RowText::default(),
            row_deflater: RowDeflater::default(),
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
        let written = self.rows.vertices(xyz);
        if written {
            self.write_rows();
        }
        written
    }

    pub fn triangles(&mut self, indices: &[u32]) {
        self.rows.triangles(indices);
        self.write_rows();
    }

    /// Ends the entry.
    pub fn finish(&mut self) {
        self.written = 0;
        self.deflate(&[], TDEFLFlush::Finish);
    }

    fn write_rows(&mut self) {
        let text = self.rows.text();
        self.crc = crc32(text, self.crc);
        self.written = text.len();
        self.output.clear();
        self.row_deflater.deflate(&self.rows, &mut self.output);
        self.behind = true;
    }

    fn deflate(&mut self, input: &[u8], flush: TDEFLFlush) {
        if std::mem::take(&mut self.behind) {
            // It has not seen the rows, so what it could copy is not where it thinks.
            self.compressor.reset();
        }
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

    #[test]
    fn crc_matches_the_check_value_across_splits() {
        let bytes = b"123456789";
        assert_eq!(crc32(bytes, 0), 0xcbf4_3926);
        for split in 0..=bytes.len() {
            let (a, b) = bytes.split_at(split);
            assert_eq!(crc32(b, crc32(a, 0)), 0xcbf4_3926);
        }
        // Whole blocks give the same as one byte at a time.
        let long: Vec<u8> = (0..1000u32).map(|i| (i * i % 251) as u8).collect();
        let by_byte = long.iter().fold(0, |crc, &b| crc32(&[b], crc));
        assert_eq!(crc32(&long, 0), by_byte);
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
