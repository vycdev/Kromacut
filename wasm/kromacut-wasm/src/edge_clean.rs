//! The per-pixel part of Clean edges and Merge small colors, a port of `analyzeEdges` in
//! `src/lib/edgeClean.ts` that must match it exactly.
//!
//! JavaScript keeps the palette work: it converts the colors to Lab, measures ΔE between them and
//! folds near-duplicates, so the kernel gets those tables. Lengths in Lab come from JavaScript's
//! `Math.hypot`, whose last bits differ between engines: the kernel compares squared lengths, and
//! asks `Math.hypot` only when a comparison is too close to call.

/// The most colors an image may have. Must equal `COLOR_CLEANUP_MAX_COLORS` in TypeScript.
pub const MAX_COLORS: usize = 256;

/// A pixel that is not fully opaque, or, in `indices` after a finished clean, an unchanged one.
pub const NONE: u16 = 0xffff;

// `EDGE_CLEAN_DEFAULTS` in TypeScript.
const RADIUS: usize = 4;
const CORE_INTERIOR_RATIO: f64 = 0.12;
const CORE_MIN_INTERIOR: u32 = 9;
const LINE_MIN_SHARE: f64 = 0.0004;
const MIN_LINE_CONTRAST: f64 = 8.0;
const LINE_MERGE_DELTA_E: f64 = 12.0;
const LINE_FIT_MAX_CHROMA: f64 = 12.0;
const LINE_FIT_MAX_CHROMA_EXCESS: f64 = 7.0;

/// JavaScript's `Math.hypot`. The two-argument form is separate: engines sum with compensation,
/// so a zero third argument could change the last bit.
#[derive(Clone, Copy)]
pub struct Hypot {
    pub two: fn(f64, f64) -> f64,
    pub three: fn(f64, f64, f64) -> f64,
}

// A cell of the padded grid: a folded color, its flags, or NONE.
const COLOR: u16 = 0xff;
const INTERIOR: u16 = 0x100;
const SOLID: u16 = 0x200;
const PAD: usize = RADIUS;

// What pass 2a decided for a pixel, in the top byte of `decided`; the colors are below it.
const KEEP: u32 = 0;
/// No cross-section: resolved from its neighborhood.
const LONE: u32 = 1;
/// Snaps to the color in the low byte.
const SNAP: u32 = 2;
/// Part of a line: flanks and most distinct color.
const LINE: u32 = 3;

#[derive(Clone, Copy, PartialEq)]
enum Phase {
    Interior,
    Solid,
    Sections,
    Resolve,
    Done,
}

/// Counts and flags per color after folding, by palette index.
struct Colors {
    folded: Vec<u32>,
    interior: Vec<u32>,
    core: Vec<bool>,
    extreme_hits: Vec<u32>,
    line: Vec<u32>,
    candidate: Vec<bool>,
    candidates: Vec<u8>,
}

pub struct EdgeCleanRun {
    width: usize,
    height: usize,
    hypot: Hypot,
    /// Distinct opaque colors, packed RGB, in order of first appearance.
    pub palette: Vec<u32>,
    /// Pixels per color.
    pub counts: Vec<u32>,
    /// Each pixel's palette index, or NONE. A finished clean leaves the new index of each changed
    /// pixel instead, and NONE for the others.
    pub indices: Vec<u16>,
    filled: usize,
    lookup: Vec<u32>,
    last: (u32, u16),
    cells: Vec<u16>,
    decided: Vec<u32>,
    lab: Vec<[f64; 3]>,
    delta_e: Vec<f64>,
    colors: Colors,
    line_rows: Vec<u32>,
    line_colors: Vec<u16>,
    phase: Phase,
    resolve: bool,
    row: usize,
    pub changed_pixels: u32,
    pub used: Vec<bool>,
}

/// Slots of the color table: at most `MAX_COLORS` + 1 colors ever go in.
const LOOKUP_BITS: u32 = 11;

impl EdgeCleanRun {
    pub fn new(width: usize, height: usize, hypot: Hypot) -> Self {
        Self {
            width,
            height,
            hypot,
            palette: Vec::new(),
            counts: Vec::new(),
            indices: vec![NONE; width * height],
            filled: 0,
            lookup: vec![0; 1 << LOOKUP_BITS],
            last: (u32::MAX, NONE),
            cells: Vec::new(),
            decided: Vec::new(),
            lab: Vec::new(),
            delta_e: Vec::new(),
            colors: Colors {
                folded: Vec::new(),
                interior: Vec::new(),
                core: Vec::new(),
                extreme_hits: Vec::new(),
                line: Vec::new(),
                candidate: Vec::new(),
                candidates: Vec::new(),
            },
            line_rows: Vec::new(),
            line_colors: Vec::new(),
            phase: Phase::Interior,
            resolve: false,
            row: 0,
            changed_pixels: 0,
            used: Vec::new(),
        }
    }

    /// Indexes the next pixels (RGBA bytes); false, leaving the run unusable, at the first color
    /// past `MAX_COLORS`.
    pub fn add(&mut self, rgba: &[u8]) -> bool {
        let (pixels, _) = rgba.as_chunks::<4>();
        let out = &mut self.indices[self.filled..self.filled + pixels.len()];
        for (slot, &[r, g, b, a]) in out.iter_mut().zip(pixels) {
            if a != 255 {
                continue;
            }
            let key = u32::from(r) << 16 | u32::from(g) << 8 | u32::from(b);
            if key != self.last.0 {
                // A slot holds the color's palette index plus one. The table is mostly empty, so
                // probing ends however the colors hash.
                let mask = (1usize << LOOKUP_BITS) - 1;
                let mut at = (key.wrapping_mul(0x9e37_79b1) >> (32 - LOOKUP_BITS)) as usize;
                let index = loop {
                    match self.lookup[at] {
                        0 => {
                            if self.palette.len() == MAX_COLORS {
                                return false;
                            }
                            self.palette.push(key);
                            self.counts.push(0);
                            self.lookup[at] = self.palette.len() as u32;
                            break self.palette.len() - 1;
                        }
                        held if self.palette[held as usize - 1] == key => break held as usize - 1,
                        _ => at = (at + 1) & mask,
                    }
                };
                self.last = (key, index as u16);
            }
            *slot = self.last.1;
            self.counts[self.last.1 as usize] += 1;
        }
        self.filled += pixels.len();
        true
    }

    /// Starts the analysis once every pixel is indexed. `lab` holds each color's L, a and b,
    /// `delta_e` the distance between every two colors, and `folded_into` the color each one folds
    /// into. With `resolve`, the run also resolves every pixel; without, it stops at `line_counts`.
    pub fn analyze(&mut self, lab: &[f64], delta_e: &[f64], folded_into: &[u16], resolve: bool) {
        let colors = self.palette.len();
        assert!(lab.len() == colors * 3 && delta_e.len() == colors * colors);
        assert!(folded_into.len() == colors && self.filled == self.indices.len());
        assert!(folded_into.iter().all(|&c| usize::from(c) < colors));
        self.lab = lab.as_chunks::<3>().0.to_vec();
        self.delta_e = delta_e.to_vec();
        self.resolve = resolve;
        self.colors = Colors {
            folded: vec![0; colors],
            interior: vec![0; colors],
            core: vec![false; colors],
            extreme_hits: vec![0; colors],
            line: vec![0; colors],
            candidate: vec![false; colors],
            candidates: Vec::new(),
        };
        self.used = vec![false; colors];
        let stride = self.width + 2 * PAD;
        self.cells = vec![NONE; stride * (self.height + 2 * PAD)];
        self.decided = vec![0; if resolve { self.indices.len() } else { 0 }];
        for y in 0..self.height {
            let row = &self.indices[y * self.width..(y + 1) * self.width];
            let at = (y + PAD) * stride + PAD;
            for (cell, &index) in self.cells[at..at + self.width].iter_mut().zip(row) {
                if index != NONE {
                    let c = folded_into[usize::from(index)];
                    *cell = c;
                    self.colors.folded[usize::from(c)] += 1;
                }
            }
        }
        if self.indices.is_empty() {
            self.phase = Phase::Done;
        }
    }

    /// Pixels per folded color that resolved as part of a line.
    pub fn line_counts(&self) -> &[u32] {
        &self.colors.line
    }

    pub fn region_colors(&self) -> u32 {
        self.colors.core.iter().filter(|&&core| core).count() as u32
    }

    pub fn line_colors(&self) -> u32 {
        self.colors.candidates.len() as u32 - self.region_colors()
    }

    /// Roughly how much of the work is done, from 0 to 1.
    pub fn progress(&self) -> f64 {
        let (start, share) = match self.phase {
            Phase::Interior => (0.0, 0.1),
            Phase::Solid => (0.1, 0.1),
            Phase::Sections => (0.2, 0.7),
            Phase::Resolve => (0.9, 0.1),
            Phase::Done => return 1.0,
        };
        start + share * self.row as f64 / self.height as f64
    }

    /// Processes up to `max_rows` rows of the current phase; true once the run is done.
    pub fn step(&mut self, max_rows: u32) -> bool {
        if self.phase == Phase::Done {
            return true;
        }
        let end = self.height.min(self.row + max_rows.max(1) as usize);
        for y in self.row..end {
            match self.phase {
                Phase::Interior => self.interior_row(y),
                Phase::Solid => self.solid_row(y),
                Phase::Sections => self.section_row(y),
                _ => self.resolve_row(y),
            }
        }
        self.row = end;
        if end == self.height {
            self.row = 0;
            self.phase = match self.phase {
                Phase::Interior => {
                    for c in 0..self.colors.core.len() {
                        let interior = self.colors.interior[c];
                        self.colors.core[c] = interior >= CORE_MIN_INTERIOR
                            && f64::from(interior)
                                >= CORE_INTERIOR_RATIO * f64::from(self.colors.folded[c]);
                    }
                    Phase::Solid
                }
                Phase::Solid => Phase::Sections,
                Phase::Sections if self.resolve => {
                    self.choose_candidates();
                    Phase::Resolve
                }
                _ => Phase::Done,
            };
        }
        self.phase == Phase::Done
    }

    /// The padded grid's stride and the first pixel of row `y` in it.
    fn window(&self, y: usize) -> (usize, usize) {
        let stride = self.width + 2 * PAD;
        (stride, (y + PAD) * stride + PAD)
    }

    /// Interior pixels: all eight neighbors share the color.
    fn interior_row(&mut self, y: usize) {
        let (stride, at) = self.window(y);
        let width = self.width;
        let (before, rest) = self.cells.split_at_mut(at - 1);
        let above = &before[before.len() - stride..][..width + 2];
        let (row, below) = rest.split_at_mut(stride);
        let row = &mut row[..width + 2];
        let below = &below[..width + 2];
        for x in 1..=width {
            let c = row[x];
            // The pixels above and to the left may carry the flag already.
            let same = |cell: u16| cell & !INTERIOR == c;
            if c != NONE
                && same(row[x - 1])
                && same(row[x + 1])
                && same(above[x])
                && same(below[x])
                && same(above[x - 1])
                && same(above[x + 1])
                && same(below[x - 1])
                && same(below[x + 1])
            {
                row[x] = c | INTERIOR;
                self.colors.interior[usize::from(c)] += 1;
            }
        }
    }

    /// Solid pixels: a core color's interior pixels and the ones touching them.
    fn solid_row(&mut self, y: usize) {
        let (stride, at) = self.window(y);
        for p in at..at + self.width {
            let cell = self.cells[p];
            if cell == NONE || !self.colors.core[usize::from(cell & COLOR)] {
                continue;
            }
            let wanted = cell & COLOR | INTERIOR;
            let interior = |q: usize| self.cells[q] & !SOLID == wanted;
            if cell & INTERIOR != 0
                || interior(p - 1)
                || interior(p + 1)
                || interior(p - stride)
                || interior(p + stride)
                || interior(p - stride - 1)
                || interior(p - stride + 1)
                || interior(p + stride - 1)
                || interior(p + stride + 1)
            {
                self.cells[p] = cell | SOLID;
            }
        }
    }

    /// The offset of `c` from the A–B blend segment in Lab, whether it is nearer to A, and the
    /// squared distance. With A equal to B the segment is a point.
    fn offset(&self, c: usize, a: usize, b: usize) -> ([f64; 3], bool, f64) {
        let [a0, a1, a2] = self.lab[a];
        let [b0, b1, b2] = self.lab[b];
        let [c0, c1, c2] = self.lab[c];
        let (ab0, ab1, ab2) = (b0 - a0, b1 - a1, b2 - a2);
        let (c0, c1, c2) = (c0 - a0, c1 - a1, c2 - a2);
        let l2 = ab0 * ab0 + ab1 * ab1 + ab2 * ab2;
        let t = if l2 != 0.0 {
            (c0 * ab0 + c1 * ab1 + c2 * ab2) / l2
        } else {
            0.0
        };
        let t = t.clamp(0.0, 1.0);
        let d = [c0 - t * ab0, c1 - t * ab1, c2 - t * ab2];
        (d, t < 0.5, d[0] * d[0] + d[1] * d[1] + d[2] * d[2])
    }

    fn length(&self, [x, y, z]: [f64; 3]) -> f64 {
        (self.hypot.three)(x, y, z)
    }

    /// Finds each unsolid pixel's narrowest cross-section and what it makes of the pixel.
    fn section_row(&mut self, y: usize) {
        // Whether two squared lengths are too close for their rounding not to matter.
        fn close(a: f64, b: f64) -> bool {
            (a - b).abs() <= 1e-9 * (a + b)
        }
        const CONTRAST_2: f64 = MIN_LINE_CONTRAST * MIN_LINE_CONTRAST;
        let (stride, at) = self.window(y);
        let steps = [1, stride, stride + 1, stride.wrapping_neg().wrapping_add(1)];
        for x in 0..self.width {
            let p = at + x;
            let cell = self.cells[p];
            // NONE has the bit too.
            if cell & SOLID != 0 {
                continue;
            }
            let c = usize::from(cell & COLOR);
            let mut best = f64::INFINITY;
            let mut section = (0, 0, 0, 0, 0);
            for (k, &step) in steps.iter().enumerate() {
                // The first solid pixel within the radius, unless something transparent or the
                // border comes first; the padding reads as transparent.
                let walk = |step: usize| {
                    let mut q = p;
                    for s in 1..=RADIUS {
                        q = q.wrapping_add(step);
                        let cell = self.cells[q];
                        if cell & SOLID != 0 {
                            return (cell != NONE).then_some((s, usize::from(cell & COLOR)));
                        }
                    }
                    None
                };
                let Some((da, a)) = walk(step.wrapping_neg()) else {
                    continue;
                };
                let Some((db, b)) = walk(step) else {
                    continue;
                };
                let length = if k < 2 { 1.0 } else { std::f64::consts::SQRT_2 };
                let span = (da + db) as f64 * length;
                if span < best {
                    best = span;
                    section = (step, da, db, a, b);
                    // Nothing is narrower than one pixel across.
                    if span == 2.0 {
                        break;
                    }
                }
            }
            if best == f64::INFINITY {
                if self.resolve {
                    self.decided[y * self.width + x] = LONE << 24;
                }
                continue;
            }
            let (step, da, db, a, b) = section;
            let (own, near_a, own2) = self.offset(c, a, b);
            // The most distinct pixel of the cross-section.
            let (mut e, mut extreme, mut extreme2) = (c, own, own2);
            let mut q = p.wrapping_sub(step.wrapping_mul(da));
            for _ in 1..da + db {
                q = q.wrapping_add(step);
                let other = usize::from(self.cells[q] & COLOR);
                if other == e {
                    continue;
                }
                let (d, _, d2) = self.offset(other, a, b);
                let farther = if close(d2, extreme2) {
                    d2 > 0.0 && self.length(d) > self.length(extreme)
                } else {
                    d2 > extreme2
                };
                if farther {
                    (e, extreme, extreme2) = (other, d, d2);
                }
            }
            let contrast = if close(extreme2, CONTRAST_2) {
                self.length(extreme) >= MIN_LINE_CONTRAST
            } else {
                extreme2 >= CONTRAST_2
            };
            if contrast && e == c {
                self.colors.extreme_hits[e] += 1;
            }
            let half2 = 0.25 * extreme2;
            let line = contrast
                && (e == c
                    || if close(own2, half2) {
                        self.length(own) >= 0.5 * self.length(extreme)
                    } else {
                        own2 >= half2
                    });
            if line {
                self.colors.line[c] += 1;
            }
            if self.resolve {
                self.decided[y * self.width + x] = if line {
                    LINE << 24 | (a << 16 | b << 8 | e) as u32
                } else {
                    SNAP << 24 | if near_a { a } else { b } as u32
                };
            }
        }
    }

    fn delta_e(&self, a: usize, b: usize) -> f64 {
        self.delta_e[a * self.lab.len() + b]
    }

    /// Keeps the core colors, then line colors from most to least used, dropping one close to a
    /// line color already kept.
    fn choose_candidates(&mut self) {
        let count = self.lab.len();
        let share = LINE_MIN_SHARE * (self.width * self.height) as f64;
        let hits = &self.colors.extreme_hits;
        let mut lines: Vec<usize> = (0..count)
            .filter(|&c| !self.colors.core[c] && f64::from(hits[c]) >= share)
            .collect();
        let mut kept: Vec<u8> = (0..count)
            .filter(|&c| self.colors.core[c])
            .map(|c| c as u8)
            .collect();
        // Most used first, then by color order: few enough to pick one at a time.
        while !lines.is_empty() {
            let mut next = 0;
            for i in 1..lines.len() {
                if hits[lines[i]] > hits[lines[next]] {
                    next = i;
                }
            }
            let c = lines.remove(next);
            let close = kept.iter().any(|&k| {
                !self.colors.core[usize::from(k)]
                    && self.delta_e(c, usize::from(k)) < LINE_MERGE_DELTA_E
            });
            if !close {
                kept.push(c as u8);
            }
        }
        for &c in &kept {
            self.colors.candidate[usize::from(c)] = true;
        }
        self.colors.candidates = kept;
        self.line_rows = vec![0; count * count];
    }

    /// Which kept color best explains `e` as that color diluted over one of the flanks, or NONE.
    fn line_color(&mut self, fa: usize, fb: usize, e: usize) -> u16 {
        const UNSET: u16 = 0xfffe;
        if self.colors.candidate[e] && e != fa && e != fb {
            return e as u16;
        }
        // A row of answers per pair of flanks, made when the pair first shows up.
        let count = self.lab.len();
        let pair = fa * count + fb;
        if self.line_rows[pair] == 0 {
            self.line_colors
                .resize(self.line_colors.len() + count, UNSET);
            self.line_rows[pair] = (self.line_colors.len() / count) as u32;
        }
        let at = (self.line_rows[pair] as usize - 1) * count + e;
        if self.line_colors[at] == UNSET {
            self.line_colors[at] = self.fit_line_color(fa, fb, e);
        }
        self.line_colors[at]
    }

    fn fit_line_color(&self, fa: usize, fb: usize, e: usize) -> u16 {
        let lab = &self.lab;
        let mut best = None;
        let mut best_r = f64::INFINITY;
        let mut best_f = 0;
        let mut best_t = 0.0;
        let mut nearest = NONE;
        let mut nearest_d = f64::INFINITY;
        let [e0, e1, e2] = lab[e];
        let flanks = [fa, fb];
        let flanks = &flanks[..if fa == fb { 1 } else { 2 }];
        for &candidate in &self.colors.candidates {
            let b = usize::from(candidate);
            if b == fa || b == fb {
                continue;
            }
            let [b0, b1, b2] = lab[b];
            for &f in flanks {
                let [f0, f1, f2] = lab[f];
                let (ab0, ab1, ab2) = (b0 - f0, b1 - f1, b2 - f2);
                let mut l2 = ab0 * ab0 + ab1 * ab1 + ab2 * ab2;
                if l2 == 0.0 {
                    l2 = 1.0;
                }
                let (ae0, ae1, ae2) = (e0 - f0, e1 - f1, e2 - f2);
                let t = (ae0 * ab0 + ae1 * ab1 + ae2 * ab2) / l2;
                if !(0.45..=1.35).contains(&t) {
                    continue;
                }
                let r = self.length([ae0 - t * ab0, ae1 - t * ab1, ae2 - t * ab2]);
                if r < best_r {
                    best_r = r;
                    best = Some(b);
                    best_f = f;
                    best_t = t;
                }
            }
            let d = self.delta_e(e, b);
            if d < nearest_d {
                nearest_d = d;
                nearest = b as u16;
            }
        }
        let Some(best) = best.filter(|_| best_r < 14.0) else {
            return nearest;
        };
        if self.colors.core[best] {
            let [_, b1, b2] = lab[best];
            let chroma = (self.hypot.two)(e1 - b1, e2 - b2);
            let span = (self.hypot.two)(b1 - lab[best_f][1], b2 - lab[best_f][2]);
            // `Math.max(0, …)`.
            let short = 1.0 - best_t;
            let diluted = if short > 0.0 { short } else { 0.0 } * span;
            if chroma > LINE_FIT_MAX_CHROMA && chroma - diluted > LINE_FIT_MAX_CHROMA_EXCESS {
                return nearest;
            }
        }
        best as u16
    }

    /// The kept color nearest to a pixel without a cross-section: in its 5×5 neighborhood, or
    /// else overall.
    fn lone_color(&self, p: usize, stride: usize, c: usize) -> usize {
        let mut best = None;
        let mut best_d = f64::INFINITY;
        for dy in 0..5 {
            let row = p + dy * stride - 2 * stride - 2;
            for &cell in &self.cells[row..row + 5] {
                let q = usize::from(cell & COLOR);
                if cell == NONE || !self.colors.candidate[q] {
                    continue;
                }
                let d = self.delta_e(c, q);
                if d < best_d {
                    best_d = d;
                    best = Some(q);
                }
            }
        }
        if best.is_none() {
            for &q in &self.colors.candidates {
                let d = self.delta_e(c, usize::from(q));
                if d < best_d {
                    best_d = d;
                    best = Some(usize::from(q));
                }
            }
        }
        best.unwrap_or(c)
    }

    fn resolve_row(&mut self, y: usize) {
        let (stride, at) = self.window(y);
        for x in 0..self.width {
            let i = y * self.width + x;
            let before = self.indices[i];
            if before == NONE {
                continue;
            }
            let c = usize::from(self.cells[at + x] & COLOR);
            let decided = self.decided[i];
            let color = (decided & 0xff) as usize;
            let after = match decided >> 24 {
                KEEP => c,
                SNAP => color,
                LONE if self.colors.candidate[c] => c,
                LONE => self.lone_color(at + x, stride, c),
                _ => {
                    let (fa, fb) = (
                        (decided >> 16 & 0xff) as usize,
                        (decided >> 8 & 0xff) as usize,
                    );
                    match self.line_color(fa, fb, color) {
                        NONE => c,
                        found => usize::from(found),
                    }
                }
            };
            self.used[after] = true;
            self.indices[i] = if after == usize::from(before) {
                NONE
            } else {
                self.changed_pixels += 1;
                after as u16
            };
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const HYPOT: Hypot = Hypot {
        two: |x, y| (x * x + y * y).sqrt(),
        three: |x, y, z| (x * x + y * y + z * z).sqrt(),
    };

    /// Runs the analysis on packed RGBA rows with grey colors: a color's Lab is its red channel.
    fn run(rows: &[&[[u8; 4]]], rows_per_step: u32, resolve: bool) -> EdgeCleanRun {
        let width = rows[0].len();
        let mut run = EdgeCleanRun::new(width, rows.len(), HYPOT);
        for row in rows {
            assert!(run.add(row.as_flattened()));
        }
        let level = |c: usize| f64::from(run.palette[c] >> 16) / 2.55;
        let count = run.palette.len();
        let lab: Vec<f64> = (0..count).flat_map(|c| [level(c), 0.0, 0.0]).collect();
        let delta_e: Vec<f64> = (0..count * count)
            .map(|i| (level(i / count) - level(i % count)).abs())
            .collect();
        let own: Vec<u16> = (0..count as u16).collect();
        run.analyze(&lab, &delta_e, &own, resolve);
        let mut last = 0.0;
        while !run.step(rows_per_step) {
            let progress = run.progress();
            assert!((last..1.0).contains(&progress));
            last = progress;
        }
        assert_eq!(run.progress(), 1.0);
        run
    }

    const DARK: [u8; 4] = [20, 0, 0, 255];
    const BLEND: [u8; 4] = [90, 0, 0, 255];
    const LIGHT: [u8; 4] = [240, 0, 0, 255];
    const CLEAR: [u8; 4] = [90, 0, 0, 0];

    fn scene() -> Vec<Vec<[u8; 4]>> {
        // Two regions with a blended edge, a dark line in the light one, and a transparent corner.
        (0..40)
            .map(|y| {
                (0..40)
                    .map(|x| match (x, y) {
                        (0..2, 0..2) => CLEAR,
                        (0..12, _) => DARK,
                        (12, _) => BLEND,
                        (28, _) => DARK,
                        _ => LIGHT,
                    })
                    .collect()
            })
            .collect()
    }

    fn rows(scene: &[Vec<[u8; 4]>]) -> Vec<&[[u8; 4]]> {
        scene.iter().map(Vec::as_slice).collect()
    }

    #[test]
    fn a_blended_edge_snaps_and_a_line_stays() {
        let scene = scene();
        let run = run(&rows(&scene), u32::MAX, true);
        assert_eq!(run.palette, vec![20 << 16, 90 << 16, 240 << 16]);
        assert_eq!(run.counts, vec![516, 40, 1040]);
        assert_eq!((run.region_colors(), run.line_colors()), (2, 0));
        // The blend is nearer to the dark side; only the dark line resolves as a line.
        assert_eq!(run.changed_pixels, 40);
        assert_eq!(run.used, vec![true, false, true]);
        assert_eq!(run.line_counts(), [40, 0, 0]);
        for (i, &index) in run.indices.iter().enumerate() {
            assert_eq!(index, if i % 40 == 12 { 0 } else { NONE }, "pixel {i}");
        }
    }

    #[test]
    fn step_sizes_do_not_change_the_result() {
        let mut scene = scene();
        let mut state = 7u32;
        for pixel in scene.iter_mut().flatten() {
            state = state.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            if state >> 28 == 0 {
                *pixel = [(state >> 20) as u8 & 0xe0, 0, 0, 255];
            }
        }
        let whole = run(&rows(&scene), u32::MAX, true);
        assert!(whole.changed_pixels > 40);
        for rows_per_step in [1, 7, 39, 40] {
            let stepped = run(&rows(&scene), rows_per_step, true);
            assert_eq!(stepped.indices, whole.indices);
            assert_eq!(stepped.line_counts(), whole.line_counts());
        }
        // Without resolving, the counts are the same and the indices stay the image's own.
        let counted = run(&rows(&scene), 7, false);
        assert_eq!(counted.line_counts(), whole.line_counts());
        let opaque = counted.indices.iter().filter(|&&index| index != NONE);
        assert_eq!(opaque.count() as u32, counted.counts.iter().sum::<u32>());
    }

    #[test]
    fn close_lengths_are_compared_with_hypot() {
        // The pixel is exactly 8 ΔE from the flanks around it by `hypot`, though not by its square.
        fn eight(x: f64, y: f64, z: f64) -> f64 {
            let length = (x * x + y * y + z * z).sqrt();
            if (length - 8.0).abs() < 1e-6 {
                8.0
            } else {
                length
            }
        }
        for (three, hits) in [(HYPOT.three, 0), (eight as fn(f64, f64, f64) -> f64, 9)] {
            let mut run = EdgeCleanRun::new(9, 9, Hypot { three, ..HYPOT });
            for i in 0..81u8 {
                assert!(run.add(&[u8::from(i % 9 == 4), 0, 0, 255]));
            }
            let delta_e = [0.0, 8.0, 8.0, 0.0];
            run.analyze(
                &[0.0, 0.0, 0.0, 8.0 - 1e-10, 0.0, 0.0],
                &delta_e,
                &[0, 1],
                true,
            );
            while !run.step(2) {}
            assert_eq!(run.colors.extreme_hits, vec![0, hits]);
        }
    }

    #[test]
    fn more_colors_than_the_limit_are_refused() {
        let mut run = EdgeCleanRun::new(257, 1, HYPOT);
        let pixels: Vec<u8> = (0..256u32).flat_map(|c| [c as u8, 1, 2, 255]).collect();
        assert!(run.add(&pixels));
        assert_eq!(run.palette.len(), MAX_COLORS);
        assert!(!run.add(&[0, 0, 0, 255]));
        // Known and transparent colors still go in.
        let mut again = EdgeCleanRun::new(258, 1, HYPOT);
        assert!(again.add(&pixels) && again.add(&[9, 1, 2, 255, 0, 0, 0, 254]));
        assert_eq!(again.counts[9], 2);
        assert_eq!(again.indices[257], NONE);
    }

    #[test]
    fn empty_and_transparent_images_finish() {
        let mut empty = EdgeCleanRun::new(0, 0, HYPOT);
        empty.analyze(&[], &[], &[], true);
        assert!(empty.step(1));
        let clear = vec![CLEAR; 5];
        let run = run(&[&clear, &clear], 1, true);
        assert_eq!((run.changed_pixels, run.palette.len()), (0, 0));
    }
}
