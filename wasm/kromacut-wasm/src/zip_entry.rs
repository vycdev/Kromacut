//! Compresses one ZIP entry of a 3MF: the vertex and triangle rows of its meshes with a compressor
//! made for them (`row_deflate`), and the text around them with a general one.
//!
//! Every call ends its output on a byte boundary with a deflate sync flush. The archive so far is
//! then valid up to that point, so if a call fails, JavaScript can compress the rest of the entry
//! from there.

use miniz_oxide::deflate::core::{compress_to_output, CompressorOxide, TDEFLFlush, TDEFLStatus};

use crate::crc32::crc32;
use crate::row_deflate::{Row, RowDeflater, TriangleRow, VertexRow};
use crate::row_text::are_plain;

/// The crate's probe setting at 4, a short search, with lazy matching, as raw deflate: no zlib
/// header, no checksum.
const FLAGS: u32 = 4;

pub struct ZipEntry {
    compressor: Box<CompressorOxide>,
    /// Whether rows were written since `compressor` last ran.
    behind: bool,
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
        let plain = are_plain(xyz);
        if plain {
            self.write_rows::<VertexRow>(xyz);
        }
        plain
    }

    pub fn triangles(&mut self, indices: &[u32]) {
        self.write_rows::<TriangleRow>(indices);
    }

    /// Ends the entry.
    pub fn finish(&mut self) {
        self.written = 0;
        self.deflate(&[], TDEFLFlush::Finish);
    }

    fn write_rows<R: Row>(&mut self, values: &[R::Value]) {
        self.output.clear();
        self.row_deflater.deflate::<R>(values, &mut self.output);
        let text = self.row_deflater.text();
        self.crc = crc32(text, self.crc);
        self.written = text.len();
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
