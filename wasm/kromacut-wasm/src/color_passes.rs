//! The full-image color passes of the quantize steps in `src/lib/algorithms.ts`: counting each
//! distinct color, and replacing colors through a lookup. The quantizers themselves stay in
//! TypeScript; these passes over every pixel are where most of their time goes on large images.
//!
//! Colors are packed as `r << 16 | g << 8 | b`. Both passes take RGBA bytes a chunk at a time, so
//! the caller can copy pixels in, yield to the browser, and copy results out between chunks.
//!
//! WebAssembly memory never shrinks, so the tables are bounded: a histogram holds `MAX_COLORS`
//! colors and hands the pixels of any others to JavaScript, counted per chunk, to count after them.
//! A lookup holds up to `MAX_COLORS` colors, or up to `MAX_COMPACT_COLORS` when it replaces them
//! with at most 256 distinct colors (as every quantizer's lookup does), in a table half the size.

/// The most colors a histogram or lookup holds; must equal `COLOR_PASS_MAX_COLORS` in TypeScript.
/// At most half full, its table then takes 8 MiB.
pub const MAX_COLORS: usize = 1 << 19;
/// The most colors a compact lookup holds; must equal `COLOR_LOOKUP_MAX_COLORS` in TypeScript. At
/// most half full, its table takes 16 MiB, less than a K-means run of as many colors; it is filled
/// a part at a time, so the keys and values never sit beside it whole.
pub const MAX_COMPACT_COLORS: usize = 1 << 21;
/// The most distinct replacement colors of a compact lookup.
const MAX_COMPACT_VALUES: usize = 256;

/// Past this many probes for one key, the tables JavaScript fills from image colors give up on
/// it: a compact lookup is not built (JavaScript recolors instead), and a handed-over color goes
/// over one pixel at a time. They hash with a random multiplier, so no image is likely to come
/// near it; it bounds the work of one that does.
const MAX_PROBES: usize = 64;

/// The odd multiplier of a table hashed with a random `seed`: multiply-shift hashing, whose
/// collisions an image cannot be made for without knowing the seed.
fn multiplier(seed: u32) -> u32 {
    (seed ^ 0x9e37_79b1) | 1
}

/// Marks an unused slot or a run with no color yet; no packed color has its top byte set.
const EMPTY: u32 = u32::MAX;
const EMPTY_SLOT: u64 = u64::MAX;

#[inline]
fn pack(px: &[u8; 4]) -> u32 {
    (u32::from(px[0]) << 16) | (u32::from(px[1]) << 8) | u32::from(px[2])
}

/// Open-addressing map from a packed color to a `u32`. Each slot holds the key in its low half
/// and the value in its high half, so a probe reads one word.
struct ColorMap {
    slots: Vec<u64>,
    shift: u32,
    len: usize,
}

impl ColorMap {
    fn new() -> Self {
        Self::with_bits(10)
    }

    /// A map that holds `len` keys without growing.
    fn for_len(len: usize) -> Self {
        let mut bits = 10;
        while (len * 2) > (1 << bits) {
            bits += 1;
        }
        Self::with_bits(bits)
    }

    /// A map with no table, for one no longer used; it must not be read or written.
    fn freed() -> Self {
        Self {
            slots: Vec::new(),
            shift: 32,
            len: 0,
        }
    }

    fn with_bits(bits: u32) -> Self {
        Self {
            slots: vec![EMPTY_SLOT; 1 << bits],
            shift: 32 - bits,
            len: 0,
        }
    }

    #[inline]
    fn slot(&self, key: u32) -> usize {
        (key.wrapping_mul(0x9e37_79b1) >> self.shift) as usize
    }

    #[inline]
    fn get(&self, key: u32) -> Option<u32> {
        let mask = self.slots.len() - 1;
        let mut i = self.slot(key);
        loop {
            let slot = self.slots[i & mask];
            if slot as u32 == key {
                return Some((slot >> 32) as u32);
            }
            if slot == EMPTY_SLOT {
                return None;
            }
            i += 1;
        }
    }

    /// Sets `key` to `value`, replacing any earlier value.
    fn set(&mut self, key: u32, value: u32) {
        // At most half full, so probes stay short.
        if (self.len + 1) * 2 > self.slots.len() {
            self.grow();
        }
        let mask = self.slots.len() - 1;
        let entry = u64::from(key) | (u64::from(value) << 32);
        let mut i = self.slot(key);
        loop {
            let slot = &mut self.slots[i & mask];
            if *slot as u32 == key {
                *slot = entry;
                return;
            }
            if *slot == EMPTY_SLOT {
                *slot = entry;
                self.len += 1;
                return;
            }
            i += 1;
        }
    }

    fn grow(&mut self) {
        let bits = 32 - self.shift + 1;
        let old = std::mem::replace(self, Self::with_bits(bits));
        for slot in old.slots {
            if slot != EMPTY_SLOT {
                self.set(slot as u32, (slot >> 32) as u32);
            }
        }
    }
}

/// The most distinct colors `Handed` counts in one chunk: every color of a chunk of
/// `COLOR_PASS_CHUNK_PIXELS` pixels in TypeScript.
pub const HANDED_COLORS: usize = 1 << 18;
/// Its table, at most half full: 4 MiB, allocated once a histogram is full.
const HANDED_SLOTS: usize = HANDED_COLORS * 2;

/// The pixels a full `Histogram` hands over from one chunk, counted by color: `keys[..counts.len()]`
/// are distinct colors in order of first appearance in the chunk, with their pixel counts. Once
/// `HANDED_COLORS` colors are counted, each pixel of any further color follows in `keys` on its
/// own, counting once. Adding these to a JavaScript `Map` in that order adds each color where its
/// first pixel would have.
pub struct Handed {
    pub keys: Vec<u32>,
    pub counts: Vec<u32>,
    /// Each slot holds a key in its low 24 bits, the chunk's `generation` in the next 8, and the
    /// key's index in `counts` in the top 32. A slot from another generation is empty.
    slots: Vec<u64>,
    generation: u64,
    mul: u32,
}

impl Default for Handed {
    fn default() -> Self {
        Self::new()
    }
}

impl Handed {
    pub fn new() -> Self {
        Self::with_seed(0)
    }

    /// Hashing with a random `seed` (see `multiplier`).
    pub fn with_seed(seed: u32) -> Self {
        Self {
            keys: Vec::new(),
            counts: Vec::new(),
            slots: Vec::new(),
            // Never 0, the generation of a zeroed slot.
            generation: 1,
            mul: multiplier(seed),
        }
    }

    /// Starts a new chunk.
    pub fn clear(&mut self) {
        self.keys.clear();
        self.counts.clear();
        self.generation += 1;
        if self.generation == 256 {
            self.slots.fill(0);
            self.generation = 1;
        }
    }

    #[inline]
    fn push(&mut self, key: u32) {
        if self.slots.is_empty() {
            self.slots = vec![0; HANDED_SLOTS];
        }
        let mask = HANDED_SLOTS - 1;
        let mut i = (key.wrapping_mul(self.mul) >> (32 - HANDED_SLOTS.trailing_zeros())) as usize;
        for _ in 0..MAX_PROBES {
            let slot = self.slots[i];
            if (slot >> 24) & 0xff != self.generation {
                // Once one color has gone over on its own, every later new color does too, so
                // the counted colors stay first.
                let counted = self.counts.len();
                if counted == self.keys.len() && counted < HANDED_COLORS {
                    self.slots[i] =
                        u64::from(key) | (self.generation << 24) | ((counted as u64) << 32);
                    self.counts.push(1);
                }
                self.keys.push(key);
                return;
            }
            if slot as u32 & 0xff_ffff == key {
                self.counts[(slot >> 32) as usize] += 1;
                return;
            }
            i = (i + 1) & mask;
        }
        // Counted colors sit within MAX_PROBES of their slot, so this one is not counted: it
        // goes over on its own, and stops further counting this chunk.
        self.keys.push(key);
    }
}

/// Pixel counts of the distinct colors of every pixel that is not fully transparent, in order of
/// first appearance: the order of a JavaScript `Map` filled while scanning the image.
///
/// It holds the first `MAX_COLORS` colors. Once it is full, it goes on counting those, and hands
/// the pixels of any other color to the caller instead, counted per chunk (see `Handed`). Every
/// such color appears for the first time after all the colors held here, so a JavaScript `Map`
/// that counts the handed-over pixels continues the same first-appearance order.
///
/// Once full, it finds a held color by its rank among the held colors instead of through `index`:
/// a bit for each of the 2^24 colors (2 MiB) and the number of held colors before each word of
/// bits (1 MiB) replace the 8 MiB of `index`, and a color that is not held costs one bit test.
pub struct Histogram {
    index: ColorMap,
    /// Once full, the bit of each color held.
    held: Vec<u64>,
    /// Once full, how many colors are held before each word of `held`.
    ranks: Vec<u32>,
    pub keys: Vec<u32>,
    /// The pixel count of `keys[i]` at `i`; once full until `finish`, of the held color of rank
    /// `r` at `r`.
    pub counts: Vec<u32>,
    last_key: u32,
    /// The index in `counts` of `last_key`, or `MISS` for a color past the first `MAX_COLORS`.
    last_index: usize,
    /// Stop at the first color past the first `MAX_COLORS` instead of going on: `add` hands over
    /// that one pixel and counts nothing more, for a caller that has no use for the rest.
    pub stop_when_full: bool,
}

const MISS: usize = usize::MAX;

impl Default for Histogram {
    fn default() -> Self {
        Self::new()
    }
}

impl Histogram {
    pub fn new() -> Self {
        Self {
            index: ColorMap::new(),
            held: Vec::new(),
            ranks: Vec::new(),
            keys: Vec::new(),
            counts: Vec::new(),
            last_key: EMPTY,
            last_index: 0,
            stop_when_full: false,
        }
    }

    /// Counts the pixels of `rgba`, which continues the pixels added so far. A pixel whose color
    /// is not among the first `MAX_COLORS` colors is not counted but added to `handed`, for the
    /// caller to count.
    pub fn add(&mut self, rgba: &[u8], handed: &mut Handed) {
        let pixels = rgba.as_chunks::<4>().0;
        // Full only once a color past the first `MAX_COLORS` shows up.
        let rest = if !self.held.is_empty() {
            pixels
        } else {
            match self.add_until_full(pixels) {
                Some(p) if self.stop_when_full => {
                    handed.keys.push(pack(&pixels[p]));
                    return;
                }
                Some(p) => &pixels[p..],
                None => return,
            }
        };
        self.add_when_full(rest, handed);
    }

    /// Counts pixels until one has a color past the first `MAX_COLORS`; returns its position.
    /// The common case, so it has no hand-over check per pixel.
    fn add_until_full(&mut self, pixels: &[[u8; 4]]) -> Option<usize> {
        for px in pixels {
            if px[3] == 0 {
                continue;
            }
            let key = pack(px);
            // Neighboring pixels often share a color.
            if key != self.last_key {
                self.last_index = match self.index.get(key) {
                    Some(i) => i as usize,
                    None => {
                        let i = self.keys.len();
                        if i == MAX_COLORS {
                            // Its position, without counting positions in the loop.
                            let offset = px.as_ptr() as usize - pixels.as_ptr() as usize;
                            return Some(offset / 4);
                        }
                        self.keys.push(key);
                        self.counts.push(0);
                        self.index.set(key, i as u32);
                        i
                    }
                };
                self.last_key = key;
            }
            self.counts[self.last_index] += 1;
        }
        None
    }

    /// The rank of a held color among the colors held.
    #[inline]
    fn rank(&self, key: u32) -> usize {
        let word = (key >> 6) as usize;
        let below = self.held[word] & ((1u64 << (key & 63)) - 1);
        self.ranks[word] as usize + below.count_ones() as usize
    }

    /// Swaps `index` for the bits and ranks of the colors held, and orders `counts` by rank.
    fn become_full(&mut self) {
        // Freed first, so the rest can take its memory.
        self.index = ColorMap::freed();
        let mut held = vec![0u64; 1 << 18];
        for &key in &self.keys {
            held[(key >> 6) as usize] |= 1 << (key & 63);
        }
        let mut ranks = vec![0u32; 1 << 18];
        let mut total = 0;
        for (rank, bits) in ranks.iter_mut().zip(&held) {
            *rank = total;
            total += bits.count_ones();
        }
        self.held = held;
        self.ranks = ranks;
        let mut by_rank = vec![0u32; self.keys.len()];
        for (&key, &count) in self.keys.iter().zip(&self.counts) {
            by_rank[self.rank(key)] = count;
        }
        self.counts = by_rank;
        self.last_key = EMPTY;
    }

    /// Puts `counts` back in the order of `keys`, once every pixel is added.
    pub fn finish(&mut self) {
        if self.held.is_empty() {
            return;
        }
        let by_rank = std::mem::take(&mut self.counts);
        self.counts = self
            .keys
            .iter()
            .map(|&key| by_rank[self.rank(key)])
            .collect();
        self.held = Vec::new();
        self.ranks = Vec::new();
    }

    /// Counts pixels of the colors held, and hands over the others.
    fn add_when_full(&mut self, pixels: &[[u8; 4]], handed: &mut Handed) {
        if self.held.is_empty() {
            self.become_full();
        }
        for px in pixels {
            if px[3] == 0 {
                continue;
            }
            let key = pack(px);
            if key != self.last_key {
                self.last_index = if self.held[(key >> 6) as usize] & (1 << (key & 63)) == 0 {
                    MISS
                } else {
                    self.rank(key)
                };
                self.last_key = key;
            }
            if self.last_index == MISS {
                handed.push(key);
            } else {
                self.counts[self.last_index] += 1;
            }
        }
    }
}

/// Which pixels a lookup changes.
#[derive(Clone, Copy)]
pub struct ApplyMode {
    /// Also recolor fully transparent pixels whose RGB is in the lookup (the Auto step does).
    pub include_transparent: bool,
    /// Make every partially transparent pixel opaque.
    pub opaque_partial: bool,
}

/// Open-addressing map from a packed color to one of at most 256 colors: each slot holds the key
/// in its low 24 bits and the color's index in `palette` in its top byte, so the table takes half
/// the memory of a `ColorMap`. A slot of all ones is empty, so white with index 255, the one entry
/// that would look the same, is kept in `white` instead.
struct CompactMap {
    slots: Vec<u32>,
    shift: u32,
    palette: Vec<u32>,
    white: Option<u8>,
    /// Palette index of each value, while the map is filled.
    indices: ColorMap,
    /// Keys the table is sized for; it holds no more.
    capacity: usize,
    len: usize,
    mul: u32,
}

impl CompactMap {
    /// An empty map for up to `len` keys, hashing with a random `seed` (see `multiplier`).
    fn with_len(len: usize, seed: u32) -> Self {
        let mut bits = 10;
        while (len * 2) > (1 << bits) {
            bits += 1;
        }
        Self {
            slots: vec![EMPTY; 1 << bits],
            shift: 32 - bits,
            palette: Vec::new(),
            white: None,
            indices: ColorMap::new(),
            capacity: len,
            len: 0,
            mul: multiplier(seed),
        }
    }

    /// Maps `keys[i]` to `values[i]`, after the keys inserted so far; false, with the map left
    /// unusable, once there are more than 256 distinct values, or a key needs more than
    /// `MAX_PROBES` probes.
    fn insert(&mut self, keys: &[u32], values: &[u32]) -> bool {
        assert_eq!(keys.len(), values.len(), "a value for every key");
        self.len += keys.len();
        assert!(
            self.len <= self.capacity,
            "no more keys than the map is sized for"
        );
        let mut last = (EMPTY, 0u8);
        for (&key, &value) in keys.iter().zip(values) {
            assert!(key <= 0xff_ffff, "packed RGB key");
            let value = value & 0xff_ffff;
            if value != last.0 {
                let index = match self.indices.get(value) {
                    Some(i) => i as u8,
                    None => {
                        if self.palette.len() == MAX_COMPACT_VALUES {
                            return false;
                        }
                        let i = self.palette.len();
                        self.palette.push(value);
                        self.indices.set(value, i as u32);
                        i as u8
                    }
                };
                last = (value, index);
            }
            if !self.set(key, last.1) {
                return false;
            }
        }
        true
    }

    #[inline]
    fn slot(&self, key: u32) -> usize {
        (key.wrapping_mul(self.mul) >> self.shift) as usize
    }

    /// False when `key` would need more than `MAX_PROBES` probes.
    fn set(&mut self, key: u32, index: u8) -> bool {
        if key == 0xff_ffff {
            self.white = Some(index);
            return true;
        }
        let mask = self.slots.len() - 1;
        let entry = key | (u32::from(index) << 24);
        for i in (self.slot(key)..).take(MAX_PROBES) {
            let slot = &mut self.slots[i & mask];
            if *slot == EMPTY || *slot & 0xff_ffff == key {
                *slot = entry;
                return true;
            }
        }
        false
    }

    #[inline(always)]
    fn get(&self, key: u32) -> Option<u32> {
        if key == 0xff_ffff {
            return self.white.map(|i| self.palette[usize::from(i)]);
        }
        let mask = self.slots.len() - 1;
        // Every key sits within MAX_PROBES of its slot.
        for i in (self.slot(key)..).take(MAX_PROBES) {
            let slot = self.slots[i & mask];
            if slot == EMPTY {
                return None;
            }
            if slot & 0xff_ffff == key {
                return Some(self.palette[(slot >> 24) as usize]);
            }
        }
        None
    }
}

/// Replaces each color in `keys` with the packed RGB at the same position in `values`; a later
/// duplicate key wins, as with `Map.set`.
pub struct Lookup {
    map: ColorMap,
}

impl Lookup {
    /// Any lookup of at most `MAX_COLORS` keys.
    pub fn new(keys: &[u32], values: &[u32]) -> Self {
        assert_eq!(keys.len(), values.len(), "a value for every key");
        assert!(keys.len() <= MAX_COLORS, "at most MAX_COLORS keys");
        let mut map = ColorMap::for_len(keys.len());
        for (&k, &v) in keys.iter().zip(values) {
            assert!(k <= 0xff_ffff, "packed RGB key");
            map.set(k, v & 0xff_ffff);
        }
        Self { map }
    }

    /// Applies the lookup to `rgba` in place. Alpha is never changed except by `opaque_partial`.
    pub fn apply(&self, rgba: &mut [u8], mode: ApplyMode) {
        let mut last_key = EMPTY;
        let mut last_value = None;
        for px in rgba.as_chunks_mut::<4>().0 {
            let a = px[3];
            if a == 0 && !mode.include_transparent {
                continue;
            }
            let key = pack(px);
            if key != last_key {
                last_key = key;
                last_value = self.map.get(key);
            }
            if let Some(v) = last_value {
                px[0] = (v >> 16) as u8;
                px[1] = (v >> 8) as u8;
                px[2] = v as u8;
            }
            if mode.opaque_partial && a > 0 && a < 255 {
                px[3] = 255;
            }
        }
    }
}

/// `Lookup` for larger lookups onto at most 256 distinct colors: up to `MAX_COMPACT_COLORS` keys
/// in a table of 4-byte slots. A separate type, so the `Lookup` loop stays exactly as fast.
pub struct CompactLookup {
    map: CompactMap,
}

impl CompactLookup {
    /// An empty lookup for up to `len` keys (at most `MAX_COMPACT_COLORS`), filled with `insert`
    /// a part at a time, so the caller never needs every key and value in memory at once. It
    /// hashes with a random `seed` (see `multiplier`).
    pub fn with_len(len: usize, seed: u32) -> Self {
        assert!(len <= MAX_COMPACT_COLORS, "at most MAX_COMPACT_COLORS keys");
        Self {
            map: CompactMap::with_len(len, seed),
        }
    }

    /// Adds `keys[i]` → `values[i]` after the keys added so far (a later duplicate key wins);
    /// false, with the lookup left unusable, once `values` has more than 256 distinct colors, or
    /// a key needs more than `MAX_PROBES` probes.
    pub fn insert(&mut self, keys: &[u32], values: &[u32]) -> bool {
        self.map.insert(keys, values)
    }

    /// The whole lookup at once; None when `values` has more than 256 distinct colors.
    pub fn new(keys: &[u32], values: &[u32]) -> Option<Self> {
        let mut lookup = Self::with_len(keys.len(), 0);
        lookup.insert(keys, values).then_some(lookup)
    }

    /// As `Lookup::apply`.
    pub fn apply(&self, rgba: &mut [u8], mode: ApplyMode) {
        let mut last_key = EMPTY;
        let mut last_value = None;
        for px in rgba.as_chunks_mut::<4>().0 {
            let a = px[3];
            if a == 0 && !mode.include_transparent {
                continue;
            }
            let key = pack(px);
            if key != last_key {
                last_key = key;
                last_value = self.map.get(key);
            }
            if let Some(v) = last_value {
                px[0] = (v >> 16) as u8;
                px[1] = (v >> 8) as u8;
                px[2] = v as u8;
            }
            if mode.opaque_partial && a > 0 && a < 255 {
                px[3] = 255;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const KEEP: ApplyMode = ApplyMode {
        include_transparent: false,
        opaque_partial: false,
    };

    #[test]
    fn histogram_counts_in_first_appearance_order_and_skips_transparent() {
        let mut h = Histogram::new();
        let mut handed = Handed::new();
        h.add(&[1, 2, 3, 255, 9, 9, 9, 0, 4, 5, 6, 10], &mut handed);
        h.add(&[1, 2, 3, 1, 4, 5, 6, 255, 1, 2, 3, 255], &mut handed);
        assert!(handed.keys.is_empty());
        assert_eq!(h.keys, vec![0x010203, 0x040506]);
        assert_eq!(h.counts, vec![3, 2]);
    }

    #[test]
    fn histogram_survives_growth() {
        let mut h = Histogram::new();
        let mut rgba = Vec::new();
        for round in 0..3u32 {
            for i in 0..5000u32 {
                let k = i * 3301 % 0x100_0000;
                rgba.extend_from_slice(&[(k >> 16) as u8, (k >> 8) as u8, k as u8, 255]);
            }
            h.add(&rgba, &mut Handed::new());
            rgba.clear();
            assert_eq!(h.keys.len(), 5000);
            assert!(h.counts.iter().all(|&c| c == round + 1));
        }
        assert_eq!(h.keys[..3], [0, 3301, 6602]);
    }

    #[test]
    fn histogram_hands_over_colors_past_max_colors() {
        let mut h = Histogram::new();
        let mut handed = Handed::new();
        let mut rgba = Vec::with_capacity(MAX_COLORS * 4);
        for k in 0..MAX_COLORS as u32 {
            rgba.extend_from_slice(&[(k >> 16) as u8, (k >> 8) as u8, k as u8, 255]);
        }
        h.add(&rgba, &mut handed);
        assert_eq!(h.keys.len(), MAX_COLORS);
        assert!(handed.keys.is_empty());
        // Held colors still count; the pixels of other colors are handed over, counted by color
        // in order of first appearance, and transparent pixels are skipped.
        handed.clear();
        h.add(
            &[
                1, 0, 0, 255, 0, 0, 0, 0, 0xff, 0xff, 0xff, 255, 0xff, 0xff, 0xff, 9, 0, 0, 0, 255,
                0xfe, 0xff, 0xff, 255, 0xff, 0xff, 0xff, 255,
            ],
            &mut handed,
        );
        assert_eq!(handed.keys, vec![0xff_ffff, 0xfe_ffff]);
        assert_eq!(handed.counts, vec![3, 1]);
        h.finish();
        assert_eq!(h.keys.len(), MAX_COLORS);
        assert_eq!(h.counts[0], 2);
        assert_eq!(h.counts[0x010000], 2);
        assert_eq!(h.counts[1], 1);
    }

    /// The colors and counts of `handed` in the order a JavaScript `Map` would hold them.
    fn handed_map(handed: &Handed) -> Vec<(u32, u32)> {
        let mut map: Vec<(u32, u32)> = Vec::new();
        let mut index: std::collections::HashMap<u32, usize> = std::collections::HashMap::new();
        for (i, &key) in handed.keys.iter().enumerate() {
            let count = handed.counts.get(i).copied().unwrap_or(1);
            match index.get(&key) {
                Some(&at) => map[at].1 += count,
                None => {
                    index.insert(key, map.len());
                    map.push((key, count));
                }
            }
        }
        map
    }

    /// Counts `keys` in order of first appearance, as a JavaScript `Map` would.
    fn counted(keys: &[u32]) -> Vec<(u32, u32)> {
        let mut map: Vec<(u32, u32)> = Vec::new();
        let mut index: std::collections::HashMap<u32, usize> = std::collections::HashMap::new();
        for &key in keys {
            match index.get(&key) {
                Some(&at) => map[at].1 += 1,
                None => {
                    index.insert(key, map.len());
                    map.push((key, 1));
                }
            }
        }
        map
    }

    /// A full histogram of the colors below `MAX_COLORS`, in a scrambled order, so their ranks
    /// differ from their order of first appearance.
    fn full_histogram() -> Histogram {
        let mut h = Histogram::new();
        let mut rgba = Vec::with_capacity(MAX_COLORS * 4);
        for i in 0..MAX_COLORS as u32 {
            let k = i.wrapping_mul(7919) % MAX_COLORS as u32;
            rgba.extend_from_slice(&[(k >> 16) as u8, (k >> 8) as u8, k as u8, 255]);
        }
        h.add(&rgba, &mut Handed::new());
        h
    }

    fn rgba_of(keys: &[u32]) -> Vec<u8> {
        keys.iter()
            .flat_map(|&k| [(k >> 16) as u8, (k >> 8) as u8, k as u8, 255])
            .collect()
    }

    /// Keys that a table of `bits` hashed with `seed` puts in its first few slots.
    fn colliding(seed: u32, bits: u32, count: usize) -> Vec<u32> {
        let mul = multiplier(seed);
        (0..0x100_0000u32)
            .filter(|k| k.wrapping_mul(mul) >> (32 - bits) < 8)
            .take(count)
            .collect()
    }

    #[test]
    fn colliding_handed_colors_stop_being_counted_after_max_probes() {
        let keys: Vec<u32> = colliding(0, HANDED_SLOTS.trailing_zeros(), 200)
            .into_iter()
            .filter(|&k| k >= MAX_COLORS as u32)
            .take(150)
            .collect();
        let mut pixels = keys.clone();
        pixels.extend(&keys);
        let mut h = full_histogram();
        let mut handed = Handed::new();
        handed.clear();
        h.add(&rgba_of(&pixels), &mut handed);
        // Some colors went over on their own, but every pixel is counted once, in order.
        assert!(handed.counts.len() < keys.len());
        assert_eq!(handed_map(&handed), counted(&pixels));
        // Another seed spreads them out and counts them all.
        let mut seeded = Handed::with_seed(0x1234_5679);
        seeded.clear();
        h.add(&rgba_of(&pixels), &mut seeded);
        assert_eq!(seeded.counts.len(), keys.len());
        assert_eq!(handed_map(&seeded), counted(&pixels));
    }

    #[test]
    fn a_compact_lookup_refuses_colliding_keys_past_max_probes() {
        let keys = colliding(0, 10, 100);
        let values: Vec<u32> = keys.iter().map(|&k| k & 0xff).collect();
        assert!(CompactLookup::new(&keys, &values).is_none());
        let mut seeded = CompactLookup::with_len(keys.len(), 0x1234_5679);
        assert!(seeded.insert(&keys, &values));
        let mut px = every_pixel(&keys);
        seeded.apply(&mut px, KEEP);
        let mut wide = every_pixel(&keys);
        Lookup::new(&keys, &values).apply(&mut wide, KEEP);
        assert_eq!(px, wide);
    }

    #[test]
    fn a_histogram_with_exactly_max_colors_stays_in_its_first_mode() {
        let mut h = full_histogram();
        let mut handed = Handed::new();
        h.add(
            &[0, 0, 0, 0, 0, 0, 1, 255, 0xff, 0xff, 0xff, 0],
            &mut handed,
        );
        assert!(h.held.is_empty());
        assert!(handed.keys.is_empty());
        // The first color past them changes that.
        h.add(&[0x80, 0, 0, 255], &mut handed);
        assert!(!h.held.is_empty());
        assert_eq!(handed.keys, vec![0x80_0000]);
    }

    #[test]
    fn a_histogram_told_to_stop_when_full_hands_over_one_pixel() {
        let mut h = full_histogram();
        h.stop_when_full = true;
        let mut handed = Handed::new();
        h.add(
            &[0, 0, 0, 255, 0x80, 0, 0, 255, 0x80, 0, 1, 255],
            &mut handed,
        );
        assert_eq!(handed.keys, vec![0x80_0000]);
        assert!(handed.counts.is_empty());
        assert!(h.held.is_empty());
    }

    #[test]
    fn a_new_handed_table_holds_no_colors() {
        // Black, whose slot would read as a zeroed one, without a `clear` first.
        let mut h = full_histogram();
        let mut handed = Handed::new();
        h.add(&rgba_of(&[0x80_0000, 0x80_0000]), &mut handed);
        let mut zero = Handed::new();
        zero.push(0);
        zero.push(0);
        assert_eq!((zero.keys, zero.counts), (vec![0], vec![2]));
        assert_eq!((handed.keys, handed.counts), (vec![0x80_0000], vec![2]));
    }

    #[test]
    fn handed_colors_past_the_table_follow_one_pixel_at_a_time() {
        let mut h = full_histogram();
        let mut handed = Handed::new();
        // More colors than the table holds, each repeated, with held colors in between.
        let mut keys = Vec::new();
        for i in 0..(HANDED_COLORS as u32 + 500) {
            let key = 0x80_0000 + (i * 7919) % 0x7f_ffff;
            keys.extend([key, (i * 31) % MAX_COLORS as u32, key]);
        }
        keys.extend([0x80_0000, 0xff_fffe, 0xff_fffe]);
        let misses: Vec<u32> = keys
            .iter()
            .copied()
            .filter(|&k| k >= MAX_COLORS as u32)
            .collect();
        handed.clear();
        h.add(&rgba_of(&keys), &mut handed);
        assert_eq!(handed.counts.len(), HANDED_COLORS);
        assert!(handed.keys.len() > HANDED_COLORS);
        assert_eq!(handed_map(&handed), counted(&misses));
    }

    #[test]
    fn handed_colors_are_counted_per_chunk_across_many_chunks() {
        let mut h = full_histogram();
        let mut handed = Handed::new();
        let mut held = vec![1u32; MAX_COLORS];
        let mut state = 0x2545_f491u32;
        // More chunks than the table's generations, so it is reset on the way.
        for chunk in 0..600u32 {
            let keys: Vec<u32> = (0..64)
                .map(|_| {
                    state ^= state << 13;
                    state ^= state >> 17;
                    state ^= state << 5;
                    if state.is_multiple_of(3) {
                        state % MAX_COLORS as u32
                    } else {
                        0x80_0000 + state.wrapping_add(chunk) % 40
                    }
                })
                .collect();
            let misses: Vec<u32> = keys
                .iter()
                .copied()
                .filter(|&k| k >= MAX_COLORS as u32)
                .collect();
            for &k in keys.iter().filter(|&&k| k < MAX_COLORS as u32) {
                held[k as usize] += 1;
            }
            handed.clear();
            h.add(&rgba_of(&keys), &mut handed);
            assert_eq!(handed.keys.len(), handed.counts.len());
            assert_eq!(handed_map(&handed), counted(&misses), "chunk {chunk}");
        }
        // The held colors keep their order of first appearance, with every pixel counted.
        h.finish();
        assert_eq!(h.keys.len(), MAX_COLORS);
        for (i, (&key, &count)) in h.keys.iter().zip(&h.counts).enumerate() {
            assert_eq!(key, (i as u32).wrapping_mul(7919) % MAX_COLORS as u32);
            assert_eq!(count, held[key as usize], "color {key:#x}");
        }
    }

    #[test]
    fn lookup_modes() {
        let lookup = Lookup::new(&[0x010203, 0x040506], &[0xaabbcc, 0x112233]);
        let input = [1, 2, 3, 255, 1, 2, 3, 0, 4, 5, 6, 128, 7, 7, 7, 128];

        let mut px = input;
        lookup.apply(&mut px, KEEP);
        assert_eq!(
            px,
            [0xaa, 0xbb, 0xcc, 255, 1, 2, 3, 0, 0x11, 0x22, 0x33, 128, 7, 7, 7, 128]
        );

        let mut px = input;
        let opaque = ApplyMode {
            include_transparent: false,
            opaque_partial: true,
        };
        lookup.apply(&mut px, opaque);
        assert_eq!(
            px,
            [0xaa, 0xbb, 0xcc, 255, 1, 2, 3, 0, 0x11, 0x22, 0x33, 255, 7, 7, 7, 255]
        );

        let mut px = input;
        let all = ApplyMode {
            include_transparent: true,
            opaque_partial: true,
        };
        lookup.apply(&mut px, all);
        assert_eq!(
            px,
            [0xaa, 0xbb, 0xcc, 255, 0xaa, 0xbb, 0xcc, 0, 0x11, 0x22, 0x33, 255, 7, 7, 7, 255]
        );
    }

    #[test]
    fn lookup_later_duplicate_wins() {
        let lookup = Lookup::new(&[5, 5], &[1, 2]);
        let mut px = [0, 0, 5, 255];
        lookup.apply(&mut px, KEEP);
        assert_eq!(px, [0, 0, 2, 255]);
    }

    /// Every color of the cube corner the keys come from, as RGBA, plus transparent copies.
    fn every_pixel(keys: &[u32]) -> Vec<u8> {
        let mut rgba = Vec::new();
        for &k in keys {
            for a in [255, 0, 7] {
                rgba.extend_from_slice(&[(k >> 16) as u8, (k >> 8) as u8, k as u8, a]);
            }
        }
        rgba
    }

    #[test]
    fn compact_lookup_matches_the_wide_one() {
        let mut state = 0x1234_5678u32;
        let mut next = || {
            state ^= state << 13;
            state ^= state >> 17;
            state ^= state << 5;
            state
        };
        for (len, distinct) in [(1, 1), (300, 2), (5000, 255), (40_000, 256)] {
            let palette: Vec<u32> = (0..distinct).map(|_| next() & 0xff_ffff).collect();
            let mut keys: Vec<u32> = (0..len).map(|_| next() & 0xff_ffff).collect();
            // White, black and a duplicate key with a different value.
            keys.extend([0xff_ffff, 0, keys[0]]);
            let values: Vec<u32> = (0..keys.len())
                .map(|i| palette[(next() as usize + i) % palette.len()] | 0xab00_0000)
                .collect();
            let wide = Lookup::new(&keys, &values);
            let compact = CompactLookup::new(&keys, &values).expect("at most 256 values");
            let mut misses: Vec<u32> = (0..1000).map(|_| next() & 0xff_ffff).collect();
            misses.push(0xff_ffff);
            for mode in [
                KEEP,
                ApplyMode {
                    include_transparent: true,
                    opaque_partial: true,
                },
            ] {
                let mut a = every_pixel(&keys);
                a.extend(every_pixel(&misses));
                let mut b = a.clone();
                wide.apply(&mut a, mode);
                compact.apply(&mut b, mode);
                assert_eq!(a, b, "{len} keys onto {distinct} colors");
            }
        }
    }

    #[test]
    fn compact_lookup_keeps_white_at_the_last_index() {
        // The 256th distinct value goes to white, whose slot would read as empty.
        let keys: Vec<u32> = (0..256)
            .map(|i| if i == 255 { 0xff_ffff } else { i * 7 })
            .collect();
        let values: Vec<u32> = (0..256).map(|i| i * 0x10101 % 0x100_0000 + 1).collect();
        let lookup = CompactLookup::new(&keys, &values).unwrap();
        let mut px = [0xff, 0xff, 0xff, 255, 0, 0, 7, 255, 0xfe, 0xff, 0xff, 255];
        lookup.apply(&mut px, KEEP);
        let white = values[255];
        let seven = values[1];
        assert_eq!(
            px,
            [
                (white >> 16) as u8,
                (white >> 8) as u8,
                white as u8,
                255,
                (seven >> 16) as u8,
                (seven >> 8) as u8,
                seven as u8,
                255,
                0xfe,
                0xff,
                0xff,
                255
            ]
        );
    }

    #[test]
    fn compact_lookup_takes_at_most_256_values() {
        let keys: Vec<u32> = (0..257).collect();
        assert!(CompactLookup::new(&keys[..256], &keys[..256]).is_some());
        assert!(CompactLookup::new(&keys, &keys).is_none());
        // Values are compared as packed RGB, as the wide lookup stores them.
        let values: Vec<u32> = (0..257).map(|i| (i % 256) | (i << 24)).collect();
        assert!(CompactLookup::new(&keys, &values).is_some());
    }

    #[test]
    fn compact_lookup_later_duplicate_wins() {
        let lookup = CompactLookup::new(&[5, 5, 0xff_ffff, 0xff_ffff], &[1, 2, 3, 4]).unwrap();
        let mut px = [0, 0, 5, 255, 255, 255, 255, 255];
        lookup.apply(&mut px, KEEP);
        assert_eq!(px, [0, 0, 2, 255, 0, 0, 4, 255]);
    }

    #[test]
    fn compact_lookup_filled_in_parts_matches_one_filled_at_once() {
        let keys: Vec<u32> = (0..5000u32).map(|i| i * 2654 % 0x100_0000).collect();
        let values: Vec<u32> = (0..5000u32).map(|i| (i % 200) * 0x10101).collect();
        let whole = CompactLookup::new(&keys, &values).unwrap();
        // Another seed hashes differently and maps the same.
        let mut parts = CompactLookup::with_len(keys.len(), 0xdead_beef);
        for (k, v) in keys.chunks(777).zip(values.chunks(777)) {
            assert!(parts.insert(k, v));
        }
        let mut a = every_pixel(&keys);
        let mut b = a.clone();
        whole.apply(&mut a, KEEP);
        parts.apply(&mut b, KEEP);
        assert_eq!(a, b);
        // The 257th distinct value, in a later part, is refused.
        let mut over = CompactLookup::with_len(300, 7);
        let ks: Vec<u32> = (0..300).collect();
        assert!(over.insert(&ks[..200], &ks[..200]));
        assert!(!over.insert(&ks[200..], &ks[200..]));
    }
}
