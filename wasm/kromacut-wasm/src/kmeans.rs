//! The K-means color choice of `kmeansLookup` in `src/lib/algorithms.ts`: weighted k-means++
//! seeding with the seeded `createSeededRandom` stream, up to eight Lloyd iterations, then each
//! color's nearest centroid. It must give the same centroids as the TypeScript, so every floating
//! point step (the random draws and the weighted picks) runs in the same order with `f64`.
//!
//! Distances are squared RGB distances of whole numbers, so they are exact in `u32`. The run is
//! split into steps of bounded work, so the caller can report progress and yield between them.
//!
//! Colors are packed as `r << 16 | g << 8 | b`.

/// The most colors a run takes; must equal `KMEANS_MAX_COLORS` in TypeScript. A run keeps 13 bytes
/// per color, and WebAssembly memory never shrinks, so this keeps it to about 28 MiB of instance
/// memory.
pub const MAX_COLORS: usize = 1 << 21;
/// The most centroids; must equal the 256-color cap of the TypeScript quantizers.
pub const MAX_CENTROIDS: usize = 256;
/// Lloyd iterations, as in TypeScript.
const MAX_ITERATIONS: u32 = 8;

/// `createSeededRandom` (mulberry32) in `src/lib/algorithms.ts`.
pub struct SeededRandom(u32);

impl SeededRandom {
    pub fn new(seed: u32) -> Self {
        SeededRandom(seed)
    }

    /// The next value in [0, 1). `Math.imul` and the `| 0` / `>>> 0` conversions keep the low 32
    /// bits, which is wrapping `u32` arithmetic.
    pub fn draw(&mut self) -> f64 {
        self.0 = self.0.wrapping_add(0x6d2b_79f5);
        let s = self.0;
        let mut t = (s ^ (s >> 15)).wrapping_mul(1 | s);
        t = t.wrapping_add((t ^ (t >> 7)).wrapping_mul(61 | t)) ^ t;
        f64::from(t ^ (t >> 14)) / 4_294_967_296.0
    }
}

/// `Math.round` for the finite, non-negative values a centroid mean takes.
fn js_round(x: f64) -> f64 {
    let floor = x.floor();
    if x - floor >= 0.5 {
        floor + 1.0
    } else {
        floor
    }
}

#[inline]
fn rgb(key: u32) -> [i32; 3] {
    [
        (key >> 16 & 0xff) as i32,
        (key >> 8 & 0xff) as i32,
        (key & 0xff) as i32,
    ]
}

#[inline]
fn dist2(a: [i32; 3], b: [i32; 3]) -> u32 {
    let dr = a[0] - b[0];
    let dg = a[1] - b[1];
    let db = a[2] - b[2];
    (dr * dr + dg * dg + db * db) as u32
}

/// The first centroid with the smallest distance, as the TypeScript loops choose it, by scanning
/// every centroid. The reference for `CentroidIndex` in the tests.
#[cfg(test)]
fn nearest_centroid(color: [i32; 3], centroids: &[[i32; 3]]) -> usize {
    let mut best = 0;
    let mut best_dist = dist2(color, centroids[0]);
    for (c, &centroid) in centroids.iter().enumerate().skip(1) {
        let d = dist2(color, centroid);
        if d < best_dist {
            best_dist = d;
            best = c;
        }
    }
    best
}

/// The centroids sorted by red, to find a color's nearest centroid without comparing it with
/// every one: a centroid whose red alone differs by more than the best distance so far cannot be
/// nearer, and neither can any centroid past it in that direction.
///
/// The answer is the same as scanning every centroid in order: the first (lowest index) of the
/// centroids at the smallest distance. Every centroid the search skips is strictly farther than
/// the one it returns, so it can be neither nearer nor a tie.
struct CentroidIndex {
    /// Centroid colors sorted by red, then by index.
    colors: Vec<[i32; 3]>,
    /// The centroid index of each entry of `colors`.
    index: Vec<u8>,
    /// For each red value, the first position in `colors` with at least that red.
    first: [u16; 257],
}

impl CentroidIndex {
    fn new(centroids: &[[i32; 3]]) -> Self {
        // An insertion sort: at most 256 centroids, and much smaller code than the std sorts.
        let mut order: Vec<u8> = Vec::with_capacity(centroids.len());
        for c in 0..centroids.len() {
            let red = centroids[c][0];
            let at = order.partition_point(|&o| centroids[usize::from(o)][0] <= red);
            order.insert(at, c as u8);
        }
        let colors: Vec<[i32; 3]> = order.iter().map(|&c| centroids[usize::from(c)]).collect();
        let mut first = [0u16; 257];
        let mut pos = 0;
        for (red, slot) in first.iter_mut().enumerate() {
            while pos < colors.len() && (colors[pos][0] as usize) < red {
                pos += 1;
            }
            *slot = pos as u16;
        }
        CentroidIndex {
            colors,
            index: order,
            first,
        }
    }

    /// The nearest centroid of `color`. `hint`, a centroid likely to be near (such as the one
    /// the color had in the previous iteration), only makes the search shorter.
    /// Returns the centroid and how many centroids it compared.
    #[inline]
    fn nearest(&self, color: [i32; 3], hint: Option<(usize, [i32; 3])>) -> (usize, u64) {
        let (mut best, mut best_dist) = match hint {
            Some((c, centroid)) => (c, dist2(color, centroid)),
            None => (usize::MAX, u32::MAX),
        };
        let mut visits = 1;
        let visit = |pos: usize, best: &mut usize, best_dist: &mut u32| {
            let d = dist2(color, self.colors[pos]);
            let c = usize::from(self.index[pos]);
            if d < *best_dist || (d == *best_dist && c < *best) {
                *best_dist = d;
                *best = c;
            }
        };
        let start = usize::from(self.first[color[0] as usize]);
        for pos in start..self.colors.len() {
            let dr = (self.colors[pos][0] - color[0]) as u32;
            if dr * dr > best_dist {
                break;
            }
            visit(pos, &mut best, &mut best_dist);
            visits += 1;
        }
        for pos in (0..start).rev() {
            let dr = (color[0] - self.colors[pos][0]) as u32;
            if dr * dr > best_dist {
                break;
            }
            visit(pos, &mut best, &mut best_dist);
            visits += 1;
        }
        (best, visits)
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Phase {
    /// Pick the first centroid; nothing is done yet.
    Start,
    /// Fold the newest centroid into each color's nearest distance, from color `next`.
    Seed,
    /// Assign colors to centroids in iteration `iteration`, from color `next`.
    Assign,
    /// Map each color to its nearest final centroid, from color `next`.
    Lookup,
    Done,
}

/// One k-means run over a color histogram. Fill `keys` and `counts`, then call `step` until it
/// returns true and read `values`: the packed centroid color of each key.
pub struct KMeansRun {
    pub keys: Vec<u32>,
    pub counts: Vec<u32>,
    /// Each color's packed centroid once the run is done.
    pub values: Vec<u32>,
    /// While seeding: each color's squared distance to its nearest centroid so far.
    nearest: Vec<u32>,
    /// While iterating: each color's centroid.
    assignment: Vec<u8>,
    centroids: Vec<[i32; 3]>,
    /// While iterating and in the lookup: the centroids, indexed for nearest searches.
    centroid_index: Option<CentroidIndex>,
    weight: usize,
    random: SeededRandom,
    phase: Phase,
    next: usize,
    /// While seeding: Σ nearest · count over the colors done so far.
    sum: f64,
    iteration: u32,
    changed: bool,
}

impl KMeansRun {
    /// A run for `len` colors (at most `MAX_COLORS`) and up to `weight` centroids (1 to
    /// `MAX_CENTROIDS`), seeded like `createSeededRandom(seed)`.
    pub fn new(len: usize, weight: usize, seed: u32) -> Self {
        assert!(len <= MAX_COLORS, "too many colors for a k-means run");
        assert!((1..=MAX_CENTROIDS).contains(&weight), "1 to 256 centroids");
        KMeansRun {
            keys: vec![0; len],
            counts: vec![0; len],
            values: Vec::new(),
            nearest: Vec::new(),
            assignment: Vec::new(),
            centroids: Vec::with_capacity(weight),
            centroid_index: None,
            weight,
            random: SeededRandom::new(seed),
            phase: Phase::Start,
            next: 0,
            sum: 0.0,
            iteration: 0,
            changed: false,
        }
    }

    fn len(&self) -> usize {
        self.keys.len()
    }

    /// How far the run is, from 0 to 1: seeding takes the first half, the iterations the next
    /// third, and the lookup the rest.
    pub fn progress(&self) -> f64 {
        let n = self.len().max(1) as f64;
        let within = self.next as f64 / n;
        match self.phase {
            Phase::Start => 0.0,
            Phase::Seed => 0.5 * (self.centroids.len() as f64 - 1.0 + within) / self.weight as f64,
            Phase::Assign => {
                0.5 + (f64::from(self.iteration) + within) / f64::from(MAX_ITERATIONS) / 3.0
            }
            Phase::Lookup => 5.0 / 6.0 + within / 6.0,
            Phase::Done => 1.0,
        }
    }

    /// Does about `budget` color–centroid comparisons (at least one color); true once done.
    pub fn step(&mut self, budget: u64) -> bool {
        let mut work = 0u64;
        loop {
            if self.phase == Phase::Done {
                return true;
            }
            if work >= budget {
                return false;
            }
            work += match self.phase {
                Phase::Start => self.start(),
                Phase::Seed => self.seed(budget - work),
                Phase::Assign => self.assign(budget - work),
                Phase::Lookup => self.lookup(budget - work),
                Phase::Done => 0,
            };
        }
    }

    /// The first centroid: a color drawn by pixel count.
    fn start(&mut self) -> u64 {
        let n = self.len();
        if n == 0 {
            self.phase = Phase::Done;
            return 0;
        }
        let mut total = 0.0;
        for &count in &self.counts {
            total += f64::from(count);
        }
        let mut r = self.random.draw() * total;
        let mut first = None;
        for (i, &count) in self.counts.iter().enumerate() {
            r -= f64::from(count);
            if r <= 0.0 {
                first = Some(i);
                break;
            }
        }
        self.centroids.push(rgb(self.keys[first.unwrap_or(0)]));
        if self.centroids.len() < self.weight {
            self.nearest = vec![u32::MAX; n];
            self.begin(Phase::Seed);
        } else {
            self.begin_iterations();
        }
        n as u64
    }

    fn begin(&mut self, phase: Phase) {
        self.phase = phase;
        self.next = 0;
        self.sum = 0.0;
        self.changed = false;
    }

    /// Colors to visit this call for `budget` comparisons of one each.
    fn span(&self, budget: u64) -> usize {
        (self.len() - self.next).min(usize::try_from(budget.max(1)).unwrap_or(usize::MAX))
    }

    fn seed(&mut self, budget: u64) -> u64 {
        let newest = *self
            .centroids
            .last()
            .expect("seeding starts with a centroid");
        let start = self.next;
        let end = start + self.span(budget);
        for i in start..end {
            let d = dist2(rgb(self.keys[i]), newest);
            if d < self.nearest[i] {
                self.nearest[i] = d;
            }
            self.sum += f64::from(self.nearest[i]) * f64::from(self.counts[i]);
        }
        self.next = end;
        if end == self.len() {
            self.pick();
        }
        (end - start) as u64
    }

    /// After a seeding round: add a centroid drawn by distance × count, or start iterating.
    fn pick(&mut self) {
        let n = self.len();
        if self.sum == 0.0 {
            self.begin_iterations();
            return;
        }
        let mut pick = self.random.draw() * self.sum;
        let mut idx = 0;
        while idx < n {
            pick -= f64::from(self.nearest[idx]) * f64::from(self.counts[idx]);
            if pick <= 0.0 {
                break;
            }
            idx += 1;
        }
        if idx >= n {
            idx = n - 1;
        }
        self.centroids.push(rgb(self.keys[idx]));
        if self.centroids.len() < self.weight {
            self.begin(Phase::Seed);
        } else {
            self.begin_iterations();
        }
    }

    fn begin_iterations(&mut self) {
        self.nearest = Vec::new();
        self.assignment = vec![0; self.len()];
        self.iteration = 0;
        self.centroid_index = Some(CentroidIndex::new(&self.centroids));
        self.begin(Phase::Assign);
    }

    fn assign(&mut self, budget: u64) -> u64 {
        let index = self
            .centroid_index
            .as_ref()
            .expect("iterations index the centroids");
        let mut work = 0;
        let mut i = self.next;
        while i < self.len() && work < budget {
            // From the second iteration on, the previous centroid is a close first guess.
            let previous = usize::from(self.assignment[i]);
            let hint = (self.iteration > 0).then(|| (previous, self.centroids[previous]));
            let (best, visits) = index.nearest(rgb(self.keys[i]), hint);
            work += visits;
            // Every color starts unassigned, so the first iteration always changes.
            if self.iteration == 0 || previous != best {
                self.assignment[i] = best as u8;
                self.changed = true;
            }
            i += 1;
        }
        self.next = i;
        if i == self.len() {
            self.recompute();
        }
        work
    }

    /// Moves each centroid to the count-weighted mean of its colors, then ends the iteration.
    fn recompute(&mut self) {
        let k = self.centroids.len();
        let mut sums = vec![[0.0f64; 4]; k];
        for i in 0..self.len() {
            let [r, g, b] = rgb(self.keys[i]);
            let count = f64::from(self.counts[i]);
            let sum = &mut sums[usize::from(self.assignment[i])];
            sum[0] += f64::from(r) * count;
            sum[1] += f64::from(g) * count;
            sum[2] += f64::from(b) * count;
            sum[3] += count;
        }
        for (c, sum) in sums.iter().enumerate() {
            if sum[3] == 0.0 {
                // Re-seed an empty centroid with a random color.
                let pick = (self.random.draw() * self.len() as f64).floor() as usize;
                self.centroids[c] = rgb(self.keys[pick]);
            } else {
                self.centroids[c] = [
                    js_round(sum[0] / sum[3]) as i32,
                    js_round(sum[1] / sum[3]) as i32,
                    js_round(sum[2] / sum[3]) as i32,
                ];
            }
        }
        self.iteration += 1;
        self.centroid_index = Some(CentroidIndex::new(&self.centroids));
        if !self.changed || self.iteration >= MAX_ITERATIONS {
            self.values = vec![0; self.len()];
            self.begin(Phase::Lookup);
        } else {
            self.begin(Phase::Assign);
        }
    }

    fn lookup(&mut self, budget: u64) -> u64 {
        let index = self
            .centroid_index
            .as_ref()
            .expect("the lookup indexes the centroids");
        let mut work = 0;
        let mut i = self.next;
        while i < self.len() && work < budget {
            // The color's centroid in the last iteration is a close first guess.
            let previous = usize::from(self.assignment[i]);
            let (best, visits) = index.nearest(
                rgb(self.keys[i]),
                Some((previous, self.centroids[previous])),
            );
            work += visits;
            let [r, g, b] = self.centroids[best];
            self.values[i] = (r as u32) << 16 | (g as u32) << 8 | b as u32;
            i += 1;
        }
        self.next = i;
        if i == self.len() {
            self.assignment = Vec::new();
            self.centroid_index = None;
            self.phase = Phase::Done;
        }
        work
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn run(keys: &[u32], counts: &[u32], weight: usize, seed: u32, budget: u64) -> Vec<u32> {
        let mut km = KMeansRun::new(keys.len(), weight, seed);
        km.keys.copy_from_slice(keys);
        km.counts.copy_from_slice(counts);
        let mut last = 0.0;
        while !km.step(budget) {
            let p = km.progress();
            assert!((last..=1.0).contains(&p), "progress {last} -> {p}");
            last = p;
        }
        assert_eq!(km.progress(), 1.0);
        km.values
    }

    /// Values of `createSeededRandom(0x4b4d4541)` from Node.
    #[test]
    fn seeded_random_matches_javascript() {
        let mut random = SeededRandom::new(0x4b4d_4541);
        let expected = [
            0.7718113216105849,
            0.4199452460743487,
            0.3943072210531682,
            0.68192651681602,
        ];
        for e in expected {
            assert_eq!(random.draw(), e);
        }
    }

    #[test]
    fn js_round_rounds_half_up() {
        assert_eq!(js_round(2.5), 3.0);
        assert_eq!(js_round(2.4999999999999996), 2.0);
        assert_eq!(js_round(0.49999999999999994), 0.0);
        assert_eq!(js_round(254.5), 255.0);
        assert_eq!(js_round(7.0), 7.0);
    }

    #[test]
    fn two_clusters_map_to_their_means() {
        // Two tight groups; each color takes its group's weighted mean.
        let keys = [0x000000, 0x020202, 0xfefefe, 0xfcfcfc];
        let counts = [3, 1, 1, 1];
        let values = run(&keys, &counts, 2, 0x4b4d_4541, 1 << 20);
        assert_eq!(values[0], values[1]);
        assert_eq!(values[2], values[3]);
        assert_eq!(values[0], 0x010101); // (0·3 + 2) / 4 = 0.5 rounds up
        assert_eq!(values[2], 0xfdfdfd);
    }

    #[test]
    fn step_size_does_not_change_the_result() {
        let mut state = 7u32;
        let mut next = || {
            state = state.wrapping_mul(1_103_515_245).wrapping_add(12345);
            state >> 8
        };
        let mut keys = Vec::new();
        let mut seen = std::collections::HashSet::new();
        while keys.len() < 3000 {
            let k = next() & 0xff_ffff;
            if seen.insert(k) {
                keys.push(k);
            }
        }
        let counts: Vec<u32> = (0..keys.len()).map(|_| 1 + next() % 50).collect();
        let whole = run(&keys, &counts, 37, 99, u64::MAX);
        for budget in [1, 7, 1000, 65_536] {
            assert_eq!(
                run(&keys, &counts, 37, 99, budget),
                whole,
                "budget {budget}"
            );
        }
        let distinct: std::collections::HashSet<_> = whole.iter().collect();
        assert!(distinct.len() <= 37 && distinct.len() > 20);
    }

    #[test]
    fn seeding_stops_once_every_color_is_a_centroid() {
        // Two colors and up to eight centroids: once both are centroids every distance is zero,
        // so seeding stops and each color keeps its own value.
        let values = run(&[0x102030, 0x405060], &[5, 1], 8, 1, 1 << 20);
        assert_eq!(values, vec![0x102030, 0x405060]);
    }

    #[test]
    fn indexed_search_matches_a_full_scan() {
        let mut state = 0x1234_5678u32;
        let mut next = |n: u32| {
            state = state.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            (state >> 8) % n
        };
        for k in [1u32, 2, 5, 64, 256] {
            for spread in [4, 40, 256] {
                // Few distinct values, so duplicates and ties are common.
                let centroids: Vec<[i32; 3]> = (0..k)
                    .map(|_| [0; 3].map(|_| (next(spread) * (256 / spread)) as i32))
                    .collect();
                let index = CentroidIndex::new(&centroids);
                for _ in 0..2000 {
                    let color = [0; 3].map(|_| next(256) as i32);
                    let expected = nearest_centroid(color, &centroids);
                    assert_eq!(index.nearest(color, None).0, expected, "{color:?}");
                    let h = next(k) as usize;
                    let hinted = index.nearest(color, Some((h, centroids[h]))).0;
                    assert_eq!(hinted, expected, "{color:?} hint {h}");
                }
            }
        }
    }

    #[test]
    fn empty_run_is_done() {
        let mut km = KMeansRun::new(0, 4, 1);
        assert!(km.step(1));
        assert!(km.values.is_empty());
    }
}
