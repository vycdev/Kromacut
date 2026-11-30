//! WebAssembly exports for Kromacut. The kernels live in plain Rust modules so they can be
//! tested natively; this file only adapts them for JavaScript.

pub mod color_passes;
pub mod dedither;

use wasm_bindgen::prelude::*;

/// A dedither run over pixels held in WebAssembly memory.
///
/// JavaScript writes the RGBA bytes at `pixelsPtr()` (in `memory.buffer`), calls `step()` in row
/// chunks, reads the result back from the same place, and calls `free()`.
#[wasm_bindgen]
pub struct Dedither(dedither::DeditherRun);

#[wasm_bindgen]
impl Dedither {
    #[wasm_bindgen(constructor)]
    pub fn new(width: u32, height: u32, weight: f64, passes: u32) -> Dedither {
        Dedither(dedither::DeditherRun::new(
            width as usize,
            height as usize,
            weight,
            passes,
        ))
    }

    /// Byte offset of the pixels in WebAssembly memory. Valid until memory grows.
    #[wasm_bindgen(js_name = pixelsPtr)]
    pub fn pixels_ptr(&mut self) -> *mut u32 {
        self.0.pixels.as_mut_ptr()
    }

    /// Process up to `max_rows` rows; returns true once every pass is done.
    pub fn step(&mut self, max_rows: u32) -> bool {
        self.0.step(max_rows)
    }

    #[wasm_bindgen(getter, js_name = totalRows)]
    pub fn total_rows(&self) -> u32 {
        self.0.total_rows()
    }

    #[wasm_bindgen(getter, js_name = processedRows)]
    pub fn processed_rows(&self) -> u32 {
        self.0.processed_rows()
    }

    #[wasm_bindgen(getter)]
    pub fn pass(&self) -> u32 {
        self.0.pass()
    }

    #[wasm_bindgen(getter)]
    pub fn row(&self) -> u32 {
        self.0.row()
    }
}

/// RGBA bytes in WebAssembly memory that JavaScript fills, or reads back, one chunk at a time.
struct Chunk(Vec<u8>);

impl Chunk {
    fn new(max_pixels: u32) -> Chunk {
        Chunk(vec![0; max_pixels as usize * 4])
    }

    fn pixels(&mut self, pixels: u32) -> &mut [u8] {
        let len = pixels as usize * 4;
        assert!(len <= self.0.len(), "chunk holds at most its max_pixels");
        &mut self.0[..len]
    }
}

/// Counts the distinct colors of an image: JavaScript writes up to `maxPixels` RGBA pixels at
/// `chunkPtr()`, calls `add(pixels)`, repeats for the rest of the image, then takes `keys()` and
/// `counts()` (first appearance order) once each and calls `free()`. `add` returns false once the
/// image has more than `MAX_COLORS` colors; the caller then counts in JavaScript.
#[wasm_bindgen]
pub struct ColorHistogram {
    histogram: color_passes::Histogram,
    chunk: Chunk,
}

#[wasm_bindgen]
impl ColorHistogram {
    #[wasm_bindgen(constructor)]
    pub fn new(max_pixels: u32) -> ColorHistogram {
        ColorHistogram {
            histogram: color_passes::Histogram::new(),
            chunk: Chunk::new(max_pixels),
        }
    }

    /// Byte offset of the chunk in WebAssembly memory. Valid until memory grows.
    #[wasm_bindgen(js_name = chunkPtr)]
    pub fn chunk_ptr(&mut self) -> *mut u8 {
        self.chunk.0.as_mut_ptr()
    }

    /// Counts the first `pixels` pixels of the chunk; false once there are too many colors.
    pub fn add(&mut self, pixels: u32) -> bool {
        let rgba = self.chunk.pixels(pixels);
        self.histogram.add(rgba)
    }

    /// Takes the distinct colors, packed RGB, in order of first appearance.
    pub fn keys(&mut self) -> Vec<u32> {
        std::mem::take(&mut self.histogram.keys)
    }

    /// Takes the pixel count of each color in `keys()`.
    pub fn counts(&mut self) -> Vec<u32> {
        std::mem::take(&mut self.histogram.counts)
    }
}

/// Replaces colors through a lookup: JavaScript writes up to `maxPixels` RGBA pixels at
/// `chunkPtr()`, calls `apply(pixels, …)`, and reads them back from the same place.
#[wasm_bindgen]
pub struct ColorLookup {
    lookup: color_passes::Lookup,
    chunk: Chunk,
}

#[wasm_bindgen]
impl ColorLookup {
    /// `values[i]` (packed RGB) replaces the color `keys[i]`; at most `MAX_COLORS` keys.
    #[wasm_bindgen(constructor)]
    pub fn new(keys: &[u32], values: &[u32], max_pixels: u32) -> ColorLookup {
        ColorLookup {
            lookup: color_passes::Lookup::new(keys, values),
            chunk: Chunk::new(max_pixels),
        }
    }

    /// Byte offset of the chunk in WebAssembly memory. Valid until memory grows.
    #[wasm_bindgen(js_name = chunkPtr)]
    pub fn chunk_ptr(&mut self) -> *mut u8 {
        self.chunk.0.as_mut_ptr()
    }

    /// Applies the lookup to the first `pixels` pixels of the chunk. With `include_transparent`,
    /// fully transparent pixels are recolored too; with `opaque_partial`, partially transparent
    /// pixels become opaque.
    pub fn apply(&mut self, pixels: u32, include_transparent: bool, opaque_partial: bool) {
        let mode = color_passes::ApplyMode {
            include_transparent,
            opaque_partial,
        };
        let rgba = self.chunk.pixels(pixels);
        self.lookup.apply(rgba, mode);
    }
}
