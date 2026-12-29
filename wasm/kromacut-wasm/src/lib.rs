//! WebAssembly exports for Kromacut. The kernels live in plain Rust modules so they can be
//! tested natively; this file only adapts them for JavaScript.

pub mod color_passes;
pub mod crc32;
pub mod dedither;
pub mod edge_clean;
pub mod kmeans;
pub mod median_cut;
pub mod row_deflate;
pub mod row_text;
pub mod zip_entry;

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
/// `counts()` (first appearance order) once each and calls `free()`. It holds `MAX_COLORS`
/// colors and hands the pixels of any others over, counted per chunk: `add` returns how many
/// packed RGB colors are at `missesPtr()` until the next `add`; the first `handedColors` of them
/// are distinct, with pixel counts at `handedCountsPtr()`, and each one after counts once.
/// JavaScript counts them in that order, after these colors.
#[wasm_bindgen]
pub struct ColorHistogram {
    histogram: color_passes::Histogram,
    chunk: Chunk,
    handed: color_passes::Handed,
}

#[wasm_bindgen]
impl ColorHistogram {
    /// `seed` picks the hashing of the colors it hands over; any value counts the same. With
    /// `stop_when_full`, `add` stops at the first color past its own and hands over just that.
    #[wasm_bindgen(constructor)]
    pub fn new(max_pixels: u32, seed: u32, stop_when_full: bool) -> ColorHistogram {
        let mut histogram = color_passes::Histogram::new();
        histogram.stop_when_full = stop_when_full;
        ColorHistogram {
            histogram,
            chunk: Chunk::new(max_pixels),
            handed: color_passes::Handed::with_seed(seed),
        }
    }

    /// Byte offset of the chunk in WebAssembly memory. Valid until memory grows.
    #[wasm_bindgen(js_name = chunkPtr)]
    pub fn chunk_ptr(&mut self) -> *mut u8 {
        self.chunk.0.as_mut_ptr()
    }

    /// Byte offset of the packed colors `add` handed over. Valid until memory grows.
    #[wasm_bindgen(js_name = missesPtr)]
    pub fn misses_ptr(&mut self) -> *mut u32 {
        self.handed.keys.as_mut_ptr()
    }

    /// Byte offset of the pixel counts of the first `handedColors` handed-over colors. Valid
    /// until memory grows.
    #[wasm_bindgen(js_name = handedCountsPtr)]
    pub fn handed_counts_ptr(&mut self) -> *mut u32 {
        self.handed.counts.as_mut_ptr()
    }

    /// How many of the handed-over colors have a count at `handedCountsPtr()`.
    #[wasm_bindgen(getter, js_name = handedColors)]
    pub fn handed_colors(&self) -> u32 {
        self.handed.counts.len() as u32
    }

    /// Counts the first `pixels` pixels of the chunk; returns how many colors it handed over.
    pub fn add(&mut self, pixels: u32) -> u32 {
        self.handed.clear();
        let rgba = self.chunk.pixels(pixels);
        self.histogram.add(rgba, &mut self.handed);
        self.handed.keys.len() as u32
    }

    /// Takes the distinct colors, packed RGB, in order of first appearance.
    pub fn keys(&mut self) -> Vec<u32> {
        self.histogram.finish();
        std::mem::take(&mut self.histogram.keys)
    }

    /// Takes the pixel count of each color in `keys()`.
    pub fn counts(&mut self) -> Vec<u32> {
        self.histogram.finish();
        std::mem::take(&mut self.histogram.counts)
    }
}

/// Replaces colors through a lookup: JavaScript writes up to `maxPixels` RGBA pixels at
/// `chunkPtr()`, calls `apply(pixels, …)`, and reads them back from the same place.
#[wasm_bindgen]
pub struct ColorLookup {
    lookup: LookupTable,
    chunk: Chunk,
}

enum LookupTable {
    Wide(color_passes::Lookup),
    Compact(color_passes::CompactLookup),
}

#[wasm_bindgen]
impl ColorLookup {
    /// `values[i]` (packed RGB) replaces the color `keys[i]`; at most `MAX_COLORS` keys.
    #[wasm_bindgen(constructor)]
    pub fn new(keys: &[u32], values: &[u32], max_pixels: u32) -> ColorLookup {
        ColorLookup {
            lookup: LookupTable::Wide(color_passes::Lookup::new(keys, values)),
            chunk: Chunk::new(max_pixels),
        }
    }

    /// An empty lookup for up to `len` keys (at most `MAX_COMPACT_COLORS`) onto at most 256
    /// distinct colors, in a smaller table. JavaScript fills it with `insert` a part at a time;
    /// `seed` picks its hashing, and any value gives the same result.
    #[wasm_bindgen(js_name = compactFor)]
    pub fn compact_for(len: u32, max_pixels: u32, seed: u32) -> ColorLookup {
        ColorLookup {
            lookup: LookupTable::Compact(color_passes::CompactLookup::with_len(len as usize, seed)),
            chunk: Chunk::new(max_pixels),
        }
    }

    /// Adds `values[i]` (packed RGB) for the color `keys[i]` to a lookup from `compactFor`; false,
    /// with the lookup left unusable, once the values have more than 256 distinct colors.
    pub fn insert(&mut self, keys: &[u32], values: &[u32]) -> bool {
        match &mut self.lookup {
            LookupTable::Compact(lookup) => lookup.insert(keys, values),
            LookupTable::Wide(_) => panic!("insert is for a lookup from compactFor"),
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
        match &self.lookup {
            LookupTable::Wide(lookup) => lookup.apply(rgba, mode),
            LookupTable::Compact(lookup) => lookup.apply(rgba, mode),
        }
    }
}

/// A K-means color choice over a histogram: JavaScript writes `len` packed RGB colors at
/// `keysPtr()` and their pixel counts at `countsPtr()` (in `memory.buffer`), calls `step()` until
/// it returns true, takes `values()` (each color's packed centroid, in key order) and calls
/// `free()`. The pointers stay valid until memory grows, so the caller fills both before stepping.
#[wasm_bindgen]
pub struct KMeans(kmeans::KMeansRun);

#[wasm_bindgen]
impl KMeans {
    /// At most `kmeans::MAX_COLORS` colors and 1 to 256 centroids; `seed` as `createSeededRandom`
    /// takes it.
    #[wasm_bindgen(constructor)]
    pub fn new(len: u32, weight: u32, seed: u32) -> KMeans {
        KMeans(kmeans::KMeansRun::new(len as usize, weight as usize, seed))
    }

    /// Byte offset of the packed colors in WebAssembly memory. Valid until memory grows.
    #[wasm_bindgen(js_name = keysPtr)]
    pub fn keys_ptr(&mut self) -> *mut u32 {
        self.0.keys.as_mut_ptr()
    }

    /// Byte offset of the pixel counts in WebAssembly memory. Valid until memory grows.
    #[wasm_bindgen(js_name = countsPtr)]
    pub fn counts_ptr(&mut self) -> *mut u32 {
        self.0.counts.as_mut_ptr()
    }

    /// Does about `budget` color–centroid comparisons; returns true once the run is done.
    pub fn step(&mut self, budget: f64) -> bool {
        // A float, so the budget is not limited to 32 bits; saturates on overflow or NaN.
        self.0.step(budget.max(1.0) as u64)
    }

    /// How far the run is, from 0 to 1.
    #[wasm_bindgen(getter)]
    pub fn progress(&self) -> f64 {
        self.0.progress()
    }

    /// Takes the packed centroid color of each key, once the run is done.
    pub fn values(&mut self) -> Vec<u32> {
        std::mem::take(&mut self.0.values)
    }
}

/// A Median Cut color choice over a histogram: JavaScript writes `len` packed RGB colors at
/// `keysPtr()` and their pixel counts at `countsPtr()` (in `memory.buffer`), calls `step()` until
/// it returns true, then reads `len` colors at `keysPtr()` and their packed box colors at
/// `valuesPtr()`, in the order the TypeScript fills its lookup, and calls `free()`. The pointers
/// stay valid until memory grows; the run allocates everything up front.
#[wasm_bindgen]
pub struct MedianCut(median_cut::MedianCutRun);

#[wasm_bindgen]
impl MedianCut {
    /// At most `median_cut::MAX_COLORS` colors and 1 to 256 boxes.
    #[wasm_bindgen(constructor)]
    pub fn new(len: u32, weight: u32) -> MedianCut {
        MedianCut(median_cut::MedianCutRun::new(len as usize, weight as usize))
    }

    /// Byte offset of the packed colors in WebAssembly memory. Valid until memory grows.
    #[wasm_bindgen(js_name = keysPtr)]
    pub fn keys_ptr(&mut self) -> *mut u32 {
        self.0.keys.as_mut_ptr()
    }

    /// Byte offset of the pixel counts in WebAssembly memory. Valid until memory grows.
    #[wasm_bindgen(js_name = countsPtr)]
    pub fn counts_ptr(&mut self) -> *mut u32 {
        self.0.counts.as_mut_ptr()
    }

    /// Byte offset of each color's packed box color, once the run is done.
    #[wasm_bindgen(js_name = valuesPtr)]
    pub fn values_ptr(&mut self) -> *mut u32 {
        self.0.values.as_mut_ptr()
    }

    /// Sorts about `budget` colors; returns true once the run is done.
    pub fn step(&mut self, budget: f64) -> bool {
        // A float, so the budget is not limited to 32 bits; saturates on overflow or NaN.
        self.0.step(budget.max(1.0) as u64)
    }

    /// How far the run is, from 0 to 1.
    #[wasm_bindgen(getter)]
    pub fn progress(&self) -> f64 {
        self.0.progress()
    }
}

#[wasm_bindgen]
extern "C" {
    #[wasm_bindgen(js_namespace = Math, js_name = hypot)]
    fn hypot2(x: f64, y: f64) -> f64;
    #[wasm_bindgen(js_namespace = Math, js_name = hypot)]
    fn hypot3(x: f64, y: f64, z: f64) -> f64;
}

/// The Clean edges analysis of a reduced image: JavaScript writes up to `maxPixels` RGBA pixels at
/// `chunkPtr()`, calls `add(pixels)`, and repeats for the rest of the image. It then passes the
/// tables it makes from `palette()` to `analyze` and calls `step()` until it returns true. The
/// results are the getters and, at `indicesPtr()`, a palette index per pixel.
#[wasm_bindgen]
pub struct EdgeClean {
    run: edge_clean::EdgeCleanRun,
    chunk: Chunk,
}

#[wasm_bindgen]
impl EdgeClean {
    #[wasm_bindgen(constructor)]
    pub fn new(width: u32, height: u32, max_pixels: u32) -> EdgeClean {
        let hypot = edge_clean::Hypot {
            two: hypot2,
            three: hypot3,
        };
        EdgeClean {
            run: edge_clean::EdgeCleanRun::new(width as usize, height as usize, hypot),
            chunk: Chunk::new(max_pixels),
        }
    }

    /// Byte offset of the chunk in WebAssembly memory. Valid until memory grows.
    #[wasm_bindgen(js_name = chunkPtr)]
    pub fn chunk_ptr(&mut self) -> *mut u8 {
        self.chunk.0.as_mut_ptr()
    }

    /// Indexes the first `pixels` pixels of the chunk; false, leaving the run unusable, once the
    /// image has more than `MAX_COLORS` fully opaque colors.
    pub fn add(&mut self, pixels: u32) -> bool {
        self.run.add(self.chunk.pixels(pixels))
    }

    /// The fully opaque colors, packed RGB, in order of first appearance.
    pub fn palette(&self) -> Vec<u32> {
        self.run.palette.clone()
    }

    /// The pixel count of each color in `palette()`.
    pub fn counts(&self) -> Vec<u32> {
        self.run.counts.clone()
    }

    /// Starts the analysis: each color's Lab triplet, the ΔE between every two colors, and the
    /// color each one folds into. Without `resolve`, only `lineCounts()` is worked out.
    pub fn analyze(&mut self, lab: &[f64], delta_e: &[f64], folded_into: &[u16], resolve: bool) {
        self.run.analyze(lab, delta_e, folded_into, resolve);
    }

    /// Processes up to `max_rows` rows of the current pass; returns true once the run is done.
    pub fn step(&mut self, max_rows: u32) -> bool {
        self.run.step(max_rows)
    }

    /// How far the analysis is, from 0 to 1.
    #[wasm_bindgen(getter)]
    pub fn progress(&self) -> f64 {
        self.run.progress()
    }

    /// Byte offset of a 16-bit palette index per pixel, 0xffff where the pixel is not fully
    /// opaque. A resolved run leaves the new index of each changed pixel, and 0xffff elsewhere.
    #[wasm_bindgen(js_name = indicesPtr)]
    pub fn indices_ptr(&mut self) -> *mut u16 {
        self.run.indices.as_mut_ptr()
    }

    /// Pixels resolved as part of a line, per folded color.
    #[wasm_bindgen(js_name = lineCounts)]
    pub fn line_counts(&self) -> Vec<u32> {
        self.run.line_counts().to_vec()
    }

    #[wasm_bindgen(getter, js_name = regionColors)]
    pub fn region_colors(&self) -> u32 {
        self.run.region_colors()
    }

    #[wasm_bindgen(getter, js_name = lineColors)]
    pub fn line_colors(&self) -> u32 {
        self.run.line_colors()
    }

    #[wasm_bindgen(getter, js_name = changedPixels)]
    pub fn changed_pixels(&self) -> u32 {
        self.run.changed_pixels
    }

    /// Fully opaque colors left once the run is resolved.
    #[wasm_bindgen(getter, js_name = colorsAfter)]
    pub fn colors_after(&self) -> u32 {
        self.run.used.iter().filter(|&&used| used).count() as u32
    }
}

/// One compressed ZIP entry of a 3MF export: JavaScript writes text bytes, vertex coordinates or
/// triangle indices at `inputPtr()` (in `memory.buffer`) and calls the matching method, which
/// returns how many compressed bytes are at `outputPtr()`. After each call, `crc` and `written`
/// describe the entry's text, and the output so far ends on a byte boundary.
#[wasm_bindgen]
pub struct ZipEntry {
    entry: zip_entry::ZipEntry,
    /// Of 64-bit values, so every kind of input is aligned.
    input: Vec<f64>,
}

#[wasm_bindgen]
impl ZipEntry {
    /// Takes up to `max_bytes` of input per call.
    #[wasm_bindgen(constructor)]
    pub fn new(max_bytes: u32) -> ZipEntry {
        ZipEntry {
            entry: zip_entry::ZipEntry::new(),
            input: vec![0.0; max_bytes.div_ceil(8) as usize],
        }
    }

    /// Byte offset of the input in WebAssembly memory. Valid until memory grows.
    #[wasm_bindgen(js_name = inputPtr)]
    pub fn input_ptr(&mut self) -> *mut f64 {
        self.input.as_mut_ptr()
    }

    /// Byte offset of the last call's compressed bytes. Valid until the next call.
    #[wasm_bindgen(js_name = outputPtr)]
    pub fn output_ptr(&self) -> *const u8 {
        self.entry.output.as_ptr()
    }

    /// The CRC-32 of the entry's text so far.
    #[wasm_bindgen(getter)]
    pub fn crc(&self) -> u32 {
        self.entry.crc
    }

    /// The bytes of text the last call wrote.
    #[wasm_bindgen(getter)]
    pub fn written(&self) -> u32 {
        self.entry.written as u32
    }

    /// Compresses the first `length` input bytes.
    pub fn write(&mut self, length: u32) -> u32 {
        // SAFETY: the slice covers exactly the Vec's initialized f64 values, which are valid to read
        // as bytes. A `length` past it panics below.
        let bytes = unsafe {
            std::slice::from_raw_parts(self.input.as_ptr().cast::<u8>(), self.input.len() * 8)
        };
        self.entry.write(&bytes[..length as usize]);
        self.entry.output.len() as u32
    }

    /// Writes a vertex row per three 64-bit coordinates; -1, with nothing written, if JavaScript
    /// must write them.
    pub fn vertices(&mut self, count: u32) -> i32 {
        if self.entry.vertices(&self.input[..count as usize * 3]) {
            self.entry.output.len() as i32
        } else {
            -1
        }
    }

    /// Writes a triangle row per three 32-bit indices.
    pub fn triangles(&mut self, count: u32) -> u32 {
        // SAFETY: as in `write`, with half the size and a weaker alignment than f64.
        let indices = unsafe {
            std::slice::from_raw_parts(self.input.as_ptr().cast::<u32>(), self.input.len() * 2)
        };
        self.entry.triangles(&indices[..count as usize * 3]);
        self.entry.output.len() as u32
    }

    /// Ends the entry.
    pub fn finish(&mut self) -> u32 {
        self.entry.finish();
        self.entry.output.len() as u32
    }
}
