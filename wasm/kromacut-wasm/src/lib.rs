//! WebAssembly exports for Kromacut. The kernels live in plain Rust modules so they can be
//! tested natively; this file only adapts them for JavaScript.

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
