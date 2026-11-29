//! Dedithering, a port of `src/lib/dedither.ts` that must match it byte for byte.
//!
//! Each pixel whose exact RGBA too few neighbors share takes its most frequent different
//! neighbor color. Ties are broken by a hash of the pixel position and pass. The image is
//! rewritten in place a few rows at a time; two saved rows stand in for rows already overwritten.

/// Fixed seed for the tie-break hash. Must equal `DEDITHER_TIE_SEED` in TypeScript.
pub const TIE_SEED: u32 = 0x4b52_4d43;

/// A 32-bit hash of a pixel position and pass, mixed with the lowbias32 finalizer.
pub fn tie_hash(x: u32, y: u32, pass: u32) -> u32 {
    let mut h = x.wrapping_mul(0x9e37_79b1)
        ^ y.wrapping_mul(0x85eb_ca77)
        ^ pass.wrapping_mul(0xc2b2_ae3d)
        ^ TIE_SEED;
    h ^= h >> 16;
    h = h.wrapping_mul(0x7feb_352d);
    h ^= h >> 15;
    h = h.wrapping_mul(0x846c_a68b);
    h ^= h >> 16;
    h
}

/// Which of `tie_count` equally frequent candidates wins; equals TypeScript's
/// `floor(hash / 2^32 * count)`, which is exact in a double.
pub fn tie_index(x: u32, y: u32, pass: u32, tie_count: u32) -> usize {
    ((u64::from(tie_hash(x, y, pass)) * u64::from(tie_count)) >> 32) as usize
}

pub struct DeditherRun {
    /// Packed RGBA pixels, rewritten in place.
    pub pixels: Vec<u32>,
    width: usize,
    height: usize,
    weight: f64,
    passes: u32,
    pass: u32,
    row: usize,
    prev: Vec<u32>,
    cur: Vec<u32>,
}

impl DeditherRun {
    /// A run over zeroed pixels; the caller fills `pixels` before the first step.
    /// `passes` is already floored and non-negative, as in TypeScript.
    pub fn new(width: usize, height: usize, weight: f64, passes: u32) -> Self {
        let passes = if width > 0 && height > 0 { passes } else { 0 };
        Self {
            pixels: vec![0; width * height],
            width,
            height,
            weight,
            passes,
            pass: 0,
            row: 0,
            prev: vec![0; width],
            cur: vec![0; width],
        }
    }

    pub fn total_rows(&self) -> u32 {
        self.passes * self.height as u32
    }

    pub fn processed_rows(&self) -> u32 {
        (self.pass * self.height as u32 + self.row as u32).min(self.total_rows())
    }

    pub fn pass(&self) -> u32 {
        self.pass
    }

    pub fn row(&self) -> u32 {
        self.row as u32
    }

    /// Process up to `max_rows` rows (at least one); returns true once every pass is done.
    pub fn step(&mut self, max_rows: u32) -> bool {
        let mut budget = max_rows.max(1);
        while self.pass < self.passes && budget > 0 {
            self.process_row(self.row);
            self.row += 1;
            budget -= 1;
            if self.row == self.height {
                self.row = 0;
                self.pass += 1;
            }
        }
        self.pass >= self.passes
    }

    fn process_row(&mut self, y: usize) {
        let w = self.width;
        let base = y * w;
        let down = base + w;
        let has_up = y > 0;
        let has_down = y + 1 < self.height;
        self.cur.copy_from_slice(&self.pixels[base..base + w]);
        let mut neighbors = [0u32; 8];
        let mut keys = [0u32; 8];
        let mut counts = [0u8; 8];
        let mut tied = [0u32; 8];
        for x in 0..w {
            let color = self.cur[x];
            let has_left = x > 0;
            let has_right = x + 1 < w;
            // Same scan order as TypeScript: top row, left, right, bottom row.
            let mut m = 0;
            if has_up {
                if has_left {
                    neighbors[m] = self.prev[x - 1];
                    m += 1;
                }
                neighbors[m] = self.prev[x];
                m += 1;
                if has_right {
                    neighbors[m] = self.prev[x + 1];
                    m += 1;
                }
            }
            if has_left {
                neighbors[m] = self.cur[x - 1];
                m += 1;
            }
            if has_right {
                neighbors[m] = self.cur[x + 1];
                m += 1;
            }
            if has_down {
                if has_left {
                    neighbors[m] = self.pixels[down + x - 1];
                    m += 1;
                }
                neighbors[m] = self.pixels[down + x];
                m += 1;
                if has_right {
                    neighbors[m] = self.pixels[down + x + 1];
                    m += 1;
                }
            }

            let mut same = 0u32;
            let mut distinct = 0usize;
            for &value in &neighbors[..m] {
                if value == color {
                    same += 1;
                    continue;
                }
                let mut j = 0;
                while j < distinct && keys[j] != value {
                    j += 1;
                }
                if j == distinct {
                    keys[distinct] = value;
                    counts[distinct] = 1;
                    distinct += 1;
                } else {
                    counts[j] += 1;
                }
            }
            if f64::from(same) >= self.weight || distinct == 0 {
                continue;
            }

            // Most frequent different colors, in first-seen order.
            let mut max = 0u8;
            let mut tie_count = 0usize;
            for j in 0..distinct {
                let count = counts[j];
                if count > max {
                    max = count;
                    tie_count = 0;
                    tied[tie_count] = keys[j];
                    tie_count += 1;
                } else if count == max {
                    tied[tie_count] = keys[j];
                    tie_count += 1;
                }
            }
            self.pixels[base + x] = if tie_count == 1 {
                tied[0]
            } else {
                tied[tie_index(x as u32, y as u32, self.pass, tie_count as u32)]
            };
        }
        std::mem::swap(&mut self.prev, &mut self.cur);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn run(pixels: &[u32], width: usize, height: usize, weight: f64, passes: u32) -> Vec<u32> {
        let mut run = DeditherRun::new(width, height, weight, passes);
        run.pixels.copy_from_slice(pixels);
        while !run.step(u32::MAX) {}
        run.pixels
    }

    #[test]
    fn tie_hash_matches_the_pinned_typescript_vectors() {
        assert_eq!(
            [
                tie_hash(0, 0, 0),
                tie_hash(1, 0, 0),
                tie_hash(0, 1, 0),
                tie_hash(0, 0, 1),
                tie_hash(16383, 16383, 9),
            ],
            [641118416, 1999563142, 1698499208, 3725475654, 2900642036]
        );
    }

    #[test]
    fn tie_index_stays_in_range() {
        for count in 2..=8 {
            for x in 0..500 {
                assert!(tie_index(x, x * 7, x % 3, count) < count as usize);
            }
        }
    }

    #[test]
    fn isolated_pixel_takes_its_neighbors_color() {
        let (a, b) = (0xff00_00ff, 0xffff_ffff);
        let input = [a, a, a, a, b, a, a, a, a];
        // Corners have only three neighbors, so at weight 4 they take the center's color.
        assert_eq!(run(&input, 3, 3, 4.0, 1), vec![b, a, b, a, a, a, b, a, b]);
    }

    #[test]
    fn enough_matching_neighbors_keep_a_pixel() {
        // The center has three matching neighbors: kept at weight 3, replaced at weight 4.
        let (a, b) = (1, 2);
        let input = [a, a, a, b, a, b, b, b, b];
        assert_eq!(run(&input, 3, 3, 3.0, 1)[4], a);
        assert_eq!(run(&input, 3, 3, 4.0, 1)[4], b);
    }

    #[test]
    fn steps_report_rows_and_passes() {
        let mut run = DeditherRun::new(5, 4, 4.0, 2);
        assert_eq!(run.total_rows(), 8);
        assert!(!run.step(3));
        assert_eq!((run.pass(), run.row(), run.processed_rows()), (0, 3, 3));
        assert!(!run.step(3));
        assert_eq!((run.pass(), run.row(), run.processed_rows()), (1, 2, 6));
        assert!(run.step(3));
        assert_eq!((run.pass(), run.processed_rows()), (2, 8));
    }

    #[test]
    fn empty_images_and_zero_passes_are_no_ops() {
        assert!(DeditherRun::new(0, 0, 4.0, 3).step(1));
        assert_eq!(run(&[1, 2, 3, 4], 2, 2, 9.0, 0), vec![1, 2, 3, 4]);
    }
}
