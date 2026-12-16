//! The Median Cut color choice of `medianCutLookup` in `src/lib/algorithms.ts`: split the box with
//! the widest channel range at the pixel-count median of that channel until there are `weight`
//! boxes, then give each color its box's rounded, count-weighted mean. It must give the same
//! colors as the TypeScript, so it splits the same boxes in the same order:
//!
//! - The box to split is the first of the widest boxes (in box order) with more than one color.
//! - Its colors are sorted stably by the chosen channel, as `Array.prototype.sort` does. A
//!   counting sort by that channel is stable and gives the same order in linear time.
//! - The two halves replace the box in place, the lower one first.
//!
//! JavaScript copies each half into a new array; here every box is a range of one array, which
//! holds the same colors in the same order. Pixel counts are summed in `u64`, and the sums are
//! whole numbers well below 2^53, so the means divide the same `f64` values as JavaScript.
//!
//! Colors are packed as `r << 16 | g << 8 | b`.

/// The most colors a run takes; must equal `MEDIAN_CUT_MAX_COLORS` in TypeScript. WebAssembly
/// memory never shrinks, so a run never needs more than a K-means run of `MAX_COLORS` colors: 16
/// bytes per color up to `FAST_SORT_MAX_COLORS`, 12 above (24 MiB at this limit).
pub const MAX_COLORS: usize = 1 << 21;
/// The most colors a run sorts with a second scratch array (16 bytes per color), which moves keys
/// and counts in one pass, about a fifth faster. Measured after a full quantize step, WebAssembly
/// memory then stays at most 26.5 MiB, below the 28.2 MiB a K-means run near `MAX_COLORS` colors
/// reaches; larger runs sort through one scratch array, at 12 bytes per color, and stay below it
/// too.
pub const FAST_SORT_MAX_COLORS: usize = 3 << 19;
/// The most boxes; must equal the 256-color cap of the TypeScript quantizers.
pub const MAX_BOXES: usize = 256;

/// `Math.round` for the finite, non-negative values a mean takes.
fn js_round(x: f64) -> f64 {
    let floor = x.floor();
    if x - floor >= 0.5 {
        floor + 1.0
    } else {
        floor
    }
}

#[inline]
fn channel(key: u32, shift: u32) -> usize {
    (key >> shift & 0xff) as usize
}

/// A range of `MedianCutRun::keys` with its channel bounds and pixel count, as `makeBox` makes it.
#[derive(Clone, Copy)]
struct ColorBox {
    start: usize,
    end: usize,
    min: [i32; 3],
    max: [i32; 3],
}

impl ColorBox {
    fn new(keys: &[u32], start: usize, end: usize) -> Self {
        let mut min = [255; 3];
        let mut max = [0; 3];
        for &key in &keys[start..end] {
            for (c, shift) in [16, 8, 0].into_iter().enumerate() {
                let v = channel(key, shift) as i32;
                min[c] = min[c].min(v);
                max[c] = max[c].max(v);
            }
        }
        ColorBox {
            start,
            end,
            min,
            max,
        }
    }

    fn len(&self) -> usize {
        self.end - self.start
    }

    fn range(&self, c: usize) -> i32 {
        self.max[c] - self.min[c]
    }
}

/// A Median Cut run over a histogram. The caller writes the colors and their pixel counts at
/// `keys` and `counts`, calls `step` until it returns true, then reads `keys` and `values`: every
/// color with the packed RGB of its box's mean, in the order the TypeScript fills its lookup.
pub struct MedianCutRun {
    pub keys: Vec<u32>,
    pub counts: Vec<u32>,
    /// After the run, the packed mean of each color of `keys`; before, the sort's scratch space.
    pub values: Vec<u32>,
    /// The counts' scratch space when the run sorts keys and counts in one pass; else empty.
    scratch_counts: Vec<u32>,
    boxes: Vec<ColorBox>,
    weight: usize,
    started: bool,
    done: bool,
    /// Colors sorted so far, for progress.
    work: u64,
}

impl MedianCutRun {
    /// At most `MAX_COLORS` colors and 1 to 256 boxes.
    pub fn new(len: usize, weight: usize) -> Self {
        Self::with_sort(len, weight, len <= FAST_SORT_MAX_COLORS)
    }

    /// `new`, choosing whether to sort in one pass; both sorts give the same order.
    fn with_sort(len: usize, weight: usize, one_pass: bool) -> Self {
        assert!(len <= MAX_COLORS, "at most MAX_COLORS colors");
        assert!((1..=MAX_BOXES).contains(&weight), "1 to 256 boxes");
        MedianCutRun {
            keys: vec![0; len],
            counts: vec![0; len],
            values: vec![0; len],
            scratch_counts: if one_pass { vec![0; len] } else { Vec::new() },
            boxes: Vec::with_capacity(weight),
            weight,
            started: false,
            done: false,
            work: 0,
        }
    }

    /// How far the run is, from 0 to 1: each split sorts one box, and the splits of each round
    /// of halving together sort about every color once.
    pub fn progress(&self) -> f64 {
        if self.done {
            return 1.0;
        }
        // Sorted colors, against about every color once per round of halving; and boxes made, so
        // progress keeps moving when a heavy color makes most splits sort nearly every color.
        let len = self.keys.len().max(1) as f64;
        let rounds = (self.weight as f64).log2().ceil().max(1.0);
        let sorted = self.work as f64 / (len * rounds);
        let boxes = self.boxes.len() as f64 / self.weight as f64;
        sorted.max(boxes).min(0.99)
    }

    /// Splits boxes until about `budget` colors were sorted (at least one box); true once done.
    pub fn step(&mut self, budget: u64) -> bool {
        if self.done {
            return true;
        }
        if !self.started {
            self.started = true;
            self.boxes
                .push(ColorBox::new(&self.keys, 0, self.keys.len()));
        }
        let mut sorted = 0u64;
        while self.boxes.len() < self.weight {
            if sorted >= budget {
                return false;
            }
            let Some(index) = self.widest() else {
                break;
            };
            let len = self.boxes[index].len() as u64;
            self.split(index);
            sorted += len;
            self.work += len;
        }
        self.finish();
        true
    }

    /// The first of the boxes with the widest channel range that has more than one color.
    fn widest(&self) -> Option<usize> {
        let mut index = None;
        let mut widest = -1;
        for (i, b) in self.boxes.iter().enumerate() {
            let span = b.range(0).max(b.range(1)).max(b.range(2));
            if span > widest && b.len() > 1 {
                widest = span;
                index = Some(i);
            }
        }
        index
    }

    fn split(&mut self, index: usize) {
        let b = self.boxes[index];
        let (r, g, bl) = (b.range(0), b.range(1), b.range(2));
        let shift = if g >= r && g >= bl {
            8
        } else if bl >= r && bl >= g {
            0
        } else {
            16
        };
        self.sort(b.start, b.end, shift);

        let counts = &self.counts[b.start..b.end];
        let total: u64 = counts.iter().map(|&c| u64::from(c)).sum();
        // The first color at which the running count reaches half the total.
        let mut at = 0;
        let mut acc = 0u64;
        for (i, &c) in counts.iter().enumerate() {
            acc += u64::from(c);
            if 2 * acc >= total {
                at = i;
                break;
            }
        }
        let at = at.clamp(1, b.len() - 1);
        let lower = ColorBox::new(&self.keys, b.start, b.start + at);
        let upper = ColorBox::new(&self.keys, b.start + at, b.end);
        self.boxes[index] = lower;
        self.boxes.insert(index + 1, upper);
    }

    /// A stable counting sort of `keys[start..end]` (and their counts) by one channel.
    fn sort(&mut self, start: usize, end: usize, shift: u32) {
        let mut first = [0usize; 257];
        for &key in &self.keys[start..end] {
            first[channel(key, shift) + 1] += 1;
        }
        for v in 1..257 {
            first[v] += first[v - 1];
        }
        if self.scratch_counts.is_empty() {
            self.sort_through_one(start, end, shift, first);
        } else {
            self.sort_in_one_pass(start, end, shift, first);
        }
    }

    /// Moves keys and counts together, through two scratch arrays.
    fn sort_in_one_pass(&mut self, start: usize, end: usize, shift: u32, first: [usize; 257]) {
        let keys = &mut self.values[..end - start];
        let counts = &mut self.scratch_counts[..end - start];
        let mut slots = first;
        for i in start..end {
            let key = self.keys[i];
            let slot = &mut slots[channel(key, shift)];
            keys[*slot] = key;
            counts[*slot] = self.counts[i];
            *slot += 1;
        }
        self.keys[start..end].copy_from_slice(keys);
        self.counts[start..end].copy_from_slice(counts);
    }

    /// Moves the counts first and then the keys through one scratch array: each pass finds every
    /// color's place from the keys, which the first pass leaves alone.
    fn sort_through_one(&mut self, start: usize, end: usize, shift: u32, first: [usize; 257]) {
        let scratch = &mut self.values[..end - start];
        let mut slots = first;
        for i in start..end {
            let slot = &mut slots[channel(self.keys[i], shift)];
            scratch[*slot] = self.counts[i];
            *slot += 1;
        }
        self.counts[start..end].copy_from_slice(scratch);
        let mut slots = first;
        for i in start..end {
            let key = self.keys[i];
            let slot = &mut slots[channel(key, shift)];
            scratch[*slot] = key;
            *slot += 1;
        }
        self.keys[start..end].copy_from_slice(scratch);
    }

    fn finish(&mut self) {
        for b in &self.boxes {
            let mut sums = [0u64; 3];
            let mut total = 0u64;
            for i in b.start..b.end {
                let (key, count) = (self.keys[i], u64::from(self.counts[i]));
                for (c, shift) in [16, 8, 0].into_iter().enumerate() {
                    sums[c] += channel(key, shift) as u64 * count;
                }
                total += count;
            }
            let mean = |sum: u64| {
                if total == 0 {
                    0
                } else {
                    js_round(sum as f64 / total as f64) as u32
                }
            };
            let value = mean(sums[0]) << 16 | mean(sums[1]) << 8 | mean(sums[2]);
            self.values[b.start..b.end].fill(value);
        }
        self.scratch_counts = Vec::new();
        self.done = true;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The TypeScript `medianCutLookup`, transcribed with arrays copied as JavaScript copies
    /// them: the reference for the tests. Returns the lookup in insertion order.
    fn reference(keys: &[u32], counts: &[u32], weight: usize) -> Vec<(u32, u32)> {
        let rgb = |k: u32| {
            [
                channel(k, 16) as i32,
                channel(k, 8) as i32,
                channel(k, 0) as i32,
            ]
        };
        type Item = (u32, u32);
        let make = |items: Vec<Item>| {
            let mut min = [255; 3];
            let mut max = [0; 3];
            for &(k, _) in &items {
                let v = rgb(k);
                for c in 0..3 {
                    min[c] = min[c].min(v[c]);
                    max[c] = max[c].max(v[c]);
                }
            }
            let count: f64 = items.iter().map(|&(_, c)| f64::from(c)).sum();
            (items, min, max, count)
        };
        let mut boxes = vec![make(
            keys.iter().copied().zip(counts.iter().copied()).collect(),
        )];
        while boxes.len() < weight {
            let mut idx = None;
            let mut max_range = -1;
            for (i, (items, min, max, _)) in boxes.iter().enumerate() {
                let span = (max[0] - min[0]).max(max[1] - min[1]).max(max[2] - min[2]);
                if span > max_range && items.len() > 1 {
                    max_range = span;
                    idx = Some(i);
                }
            }
            let Some(idx) = idx else { break };
            let (mut items, min, max, total) = boxes[idx].clone();
            let (r, g, b) = (max[0] - min[0], max[1] - min[1], max[2] - min[2]);
            let c = if g >= r && g >= b {
                1
            } else if b >= r && b >= g {
                2
            } else {
                0
            };
            items.sort_by_key(|&(k, _)| rgb(k)[c]);
            let mut acc = 0.0;
            let mut split = 0;
            for (i, &(_, count)) in items.iter().enumerate() {
                acc += f64::from(count);
                if acc >= total / 2.0 {
                    split = i;
                    break;
                }
            }
            if split == 0 {
                split = 1;
            }
            if split >= items.len() {
                split = items.len() - 1;
            }
            let upper = items.split_off(split);
            boxes.splice(idx..=idx, [make(items), make(upper)]);
        }
        let mut lookup = Vec::new();
        for (items, ..) in &boxes {
            let mut sums = [0.0f64; 3];
            let mut cnt = 0.0;
            for &(k, count) in items {
                let v = rgb(k);
                for c in 0..3 {
                    sums[c] += f64::from(v[c]) * f64::from(count);
                }
                cnt += f64::from(count);
            }
            let m = |s: f64| {
                if cnt != 0.0 {
                    js_round(s / cnt) as u32
                } else {
                    0
                }
            };
            let value = m(sums[0]) << 16 | m(sums[1]) << 8 | m(sums[2]);
            lookup.extend(items.iter().map(|&(k, _)| (k, value)));
        }
        lookup
    }

    fn run(keys: &[u32], counts: &[u32], weight: usize, budget: u64) -> Vec<(u32, u32)> {
        let one_pass = run_with(keys, counts, weight, budget, true);
        assert_eq!(
            run_with(keys, counts, weight, budget, false),
            one_pass,
            "both sorts give the same result"
        );
        one_pass
    }

    fn run_with(
        keys: &[u32],
        counts: &[u32],
        weight: usize,
        budget: u64,
        one_pass: bool,
    ) -> Vec<(u32, u32)> {
        let mut mc = MedianCutRun::with_sort(keys.len(), weight, one_pass);
        mc.keys.copy_from_slice(keys);
        mc.counts.copy_from_slice(counts);
        let mut last = 0.0;
        while !mc.step(budget) {
            assert!(mc.progress() >= last, "progress never goes back");
            last = mc.progress();
        }
        assert_eq!(mc.progress(), 1.0);
        mc.keys
            .iter()
            .copied()
            .zip(mc.values.iter().copied())
            .collect()
    }

    /// Distinct pseudo-random colors with pseudo-random counts.
    fn histogram(len: usize, seed: u32, spread: u32) -> (Vec<u32>, Vec<u32>) {
        let mut state = seed;
        let mut next = || {
            state ^= state << 13;
            state ^= state >> 17;
            state ^= state << 5;
            state
        };
        let mut seen = std::collections::HashSet::new();
        let (mut keys, mut counts) = (Vec::new(), Vec::new());
        while keys.len() < len {
            let k = next() & 0xff_ffff & spread;
            if seen.insert(k) {
                keys.push(k);
                counts.push(1 + next() % 50);
            }
        }
        (keys, counts)
    }

    #[test]
    fn matches_the_reference() {
        for (len, weight, seed, spread) in [
            (2, 2, 1, 0xff_ffff),
            (3, 2, 2, 0xff_ffff),
            (10, 4, 3, 0x0f_0f0f),
            (300, 16, 4, 0xff_ffff),
            (300, 256, 5, 0x3f_3f3f),
            (5000, 64, 6, 0xff_ffff),
            (5000, 256, 7, 0x07_ffff),
            (20000, 128, 8, 0xff_ffff),
            // Few distinct values per channel: many equal keys within a sort.
            (500, 200, 9, 0x03_0303 | 0x30_3030),
        ] {
            let (keys, counts) = histogram(len, seed, spread);
            assert_eq!(
                run(&keys, &counts, weight, u64::MAX),
                reference(&keys, &counts, weight),
                "{len} colors, weight {weight}"
            );
        }
    }

    #[test]
    fn the_budget_does_not_change_the_result() {
        let (keys, counts) = histogram(3000, 11, 0xff_ffff);
        let whole = run(&keys, &counts, 100, u64::MAX);
        for budget in [1, 7, 1000, 65_536] {
            assert_eq!(run(&keys, &counts, 100, budget), whole, "budget {budget}");
        }
    }

    #[test]
    fn stops_when_no_box_can_split() {
        // Three colors cannot make more than three boxes.
        let keys = [0x000000, 0x808080, 0xffffff];
        let counts = [1, 1, 1];
        let out = run(&keys, &counts, 8, u64::MAX);
        assert_eq!(out, reference(&keys, &counts, 8));
        let mut values: Vec<u32> = out.iter().map(|&(_, v)| v).collect();
        values.sort();
        assert_eq!(values, vec![0x000000, 0x808080, 0xffffff]);
    }

    #[test]
    fn heavy_and_zero_counts() {
        let keys = [0x010203, 0x0a0b0c, 0xf0f0f0, 0x00ff00, 0x123456];
        for counts in [
            [u32::MAX, 1, 1, 1, 1],
            [0, 0, 0, 0, 0],
            [0, 5, 0, 7, 0],
            [1 << 28, 1 << 28, 3, 1 << 27, 9],
        ] {
            for weight in 1..=6 {
                assert_eq!(
                    run(&keys, &counts, weight, 1),
                    reference(&keys, &counts, weight),
                    "{counts:?} weight {weight}"
                );
            }
        }
    }

    #[test]
    fn rounds_halves_up() {
        // The boxes split after the second color; their means of 0.5 and 254.5 round up, as
        // Math.round does.
        let keys = [0x000000, 0x010101, 0xfefefe, 0xffffff];
        let counts = [1, 1, 2, 2];
        let out = run(&keys, &counts, 2, u64::MAX);
        assert_eq!(out, reference(&keys, &counts, 2));
        assert!(out.iter().any(|&(_, v)| v == 0x010101));
        assert!(out.iter().any(|&(_, v)| v == 0xffffff));
    }

    #[test]
    fn progress_follows_the_boxes_made() {
        // With one split per step, progress is at least the share of boxes made, so it keeps
        // moving even when every split sorts nearly every color.
        let (keys, counts) = histogram(4000, 12, 0xff_ffff);
        let mut mc = MedianCutRun::new(keys.len(), 64);
        mc.keys.copy_from_slice(&keys);
        mc.counts.copy_from_slice(&counts);
        let mut last = 0.0;
        while !mc.step(1) {
            let p = mc.progress();
            assert!(p >= last && p < 1.0);
            assert!(p >= mc.boxes.len() as f64 / 64.0 || p == 0.99);
            last = p;
        }
        assert_eq!(mc.progress(), 1.0);
    }
}
