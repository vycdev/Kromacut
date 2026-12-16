//! The full-image color passes of the quantize steps in `src/lib/algorithms.ts`: counting each
//! distinct color, and replacing colors through a lookup. The quantizers themselves stay in
//! TypeScript; these passes over every pixel are where most of their time goes on large images.
//!
//! Colors are packed as `r << 16 | g << 8 | b`. Both passes take RGBA bytes a chunk at a time, so
//! the caller can copy pixels in, yield to the browser, and copy results out between chunks.
//!
//! WebAssembly memory never shrinks, so the tables are bounded: a histogram stops once it has seen
//! `MAX_COLORS` colors and hands what it counted to JavaScript, which counts the rest of the image.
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

/// Pixel counts of the distinct colors of every pixel that is not fully transparent, in order of
/// first appearance: the order of a JavaScript `Map` filled while scanning the image.
///
/// It holds the first `MAX_COLORS` colors. Once it is full, it goes on counting those, and hands
/// every pixel of any other color to the caller instead, in pixel order. Every such color appears
/// for the first time after all the colors held here, so a JavaScript `Map` that counts the
/// handed-over pixels continues the same first-appearance order.
pub struct Histogram {
    index: ColorMap,
    pub keys: Vec<u32>,
    pub counts: Vec<u32>,
    last_key: u32,
    /// The index of `last_key`, or `MISS` for a color past the first `MAX_COLORS`.
    last_index: usize,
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
            keys: Vec::new(),
            counts: Vec::new(),
            last_key: EMPTY,
            last_index: 0,
        }
    }

    /// Counts the pixels of `rgba`, which continues the pixels added so far. A pixel whose color
    /// is not among the first `MAX_COLORS` colors is not counted but pushed to `misses` (packed
    /// RGB), for the caller to count.
    pub fn add(&mut self, rgba: &[u8], misses: &mut Vec<u32>) {
        let pixels = rgba.as_chunks::<4>().0;
        let rest = if self.last_index == MISS || self.keys.len() == MAX_COLORS {
            pixels
        } else {
            match self.add_until_full(pixels) {
                Some(p) => &pixels[p..],
                None => return,
            }
        };
        self.add_when_full(rest, misses);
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

    /// Counts pixels of the colors held, and hands over the others.
    fn add_when_full(&mut self, pixels: &[[u8; 4]], misses: &mut Vec<u32>) {
        for px in pixels {
            if px[3] == 0 {
                continue;
            }
            let key = pack(px);
            if key != self.last_key {
                self.last_index = match self.index.get(key) {
                    Some(i) => i as usize,
                    None => MISS,
                };
                self.last_key = key;
            }
            if self.last_index == MISS {
                misses.push(key);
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
}

impl CompactMap {
    /// An empty map for up to `len` keys.
    fn with_len(len: usize) -> Self {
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
        }
    }

    /// Maps `keys[i]` to `values[i]`, after the keys inserted so far; false, with the map left
    /// unusable, once there are more than 256 distinct values.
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
            self.set(key, last.1);
        }
        true
    }

    #[inline]
    fn slot(&self, key: u32) -> usize {
        (key.wrapping_mul(0x9e37_79b1) >> self.shift) as usize
    }

    fn set(&mut self, key: u32, index: u8) {
        if key == 0xff_ffff {
            self.white = Some(index);
            return;
        }
        let mask = self.slots.len() - 1;
        let entry = key | (u32::from(index) << 24);
        let mut i = self.slot(key);
        loop {
            let slot = &mut self.slots[i & mask];
            if *slot == EMPTY || *slot & 0xff_ffff == key {
                *slot = entry;
                return;
            }
            i += 1;
        }
    }

    #[inline(always)]
    fn get(&self, key: u32) -> Option<u32> {
        if key == 0xff_ffff {
            return self.white.map(|i| self.palette[usize::from(i)]);
        }
        let mask = self.slots.len() - 1;
        let mut i = self.slot(key);
        loop {
            let slot = self.slots[i & mask];
            if slot == EMPTY {
                return None;
            }
            if slot & 0xff_ffff == key {
                return Some(self.palette[(slot >> 24) as usize]);
            }
            i += 1;
        }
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
    /// a part at a time, so the caller never needs every key and value in memory at once.
    pub fn with_len(len: usize) -> Self {
        assert!(len <= MAX_COMPACT_COLORS, "at most MAX_COMPACT_COLORS keys");
        Self {
            map: CompactMap::with_len(len),
        }
    }

    /// Adds `keys[i]` → `values[i]` after the keys added so far (a later duplicate key wins);
    /// false, with the lookup left unusable, once `values` has more than 256 distinct colors.
    pub fn insert(&mut self, keys: &[u32], values: &[u32]) -> bool {
        self.map.insert(keys, values)
    }

    /// The whole lookup at once; None when `values` has more than 256 distinct colors.
    pub fn new(keys: &[u32], values: &[u32]) -> Option<Self> {
        let mut lookup = Self::with_len(keys.len());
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
        let mut misses = Vec::new();
        h.add(&[1, 2, 3, 255, 9, 9, 9, 0, 4, 5, 6, 10], &mut misses);
        h.add(&[1, 2, 3, 1, 4, 5, 6, 255, 1, 2, 3, 255], &mut misses);
        assert!(misses.is_empty());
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
            h.add(&rgba, &mut Vec::new());
            rgba.clear();
            assert_eq!(h.keys.len(), 5000);
            assert!(h.counts.iter().all(|&c| c == round + 1));
        }
        assert_eq!(h.keys[..3], [0, 3301, 6602]);
    }

    #[test]
    fn histogram_hands_over_colors_past_max_colors() {
        let mut h = Histogram::new();
        let mut misses = Vec::new();
        let mut rgba = Vec::with_capacity(MAX_COLORS * 4);
        for k in 0..MAX_COLORS as u32 {
            rgba.extend_from_slice(&[(k >> 16) as u8, (k >> 8) as u8, k as u8, 255]);
        }
        h.add(&rgba, &mut misses);
        assert_eq!(h.keys.len(), MAX_COLORS);
        assert!(misses.is_empty());
        // Held colors still count; every pixel of another color is handed over, transparent
        // pixels are skipped, and a repeated color is handed over each time.
        h.add(
            &[
                1, 0, 0, 255, 0, 0, 0, 0, 0xff, 0xff, 0xff, 255, 0xff, 0xff, 0xff, 9, 0, 0, 0, 255,
                0xfe, 0xff, 0xff, 255, 0xff, 0xff, 0xff, 255,
            ],
            &mut misses,
        );
        assert_eq!(misses, vec![0xff_ffff, 0xff_ffff, 0xfe_ffff, 0xff_ffff]);
        assert_eq!(h.keys.len(), MAX_COLORS);
        assert_eq!(h.counts[0], 2);
        assert_eq!(h.counts[0x010000], 2);
        assert_eq!(h.counts[1], 1);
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
        let mut parts = CompactLookup::with_len(keys.len());
        for (k, v) in keys.chunks(777).zip(values.chunks(777)) {
            assert!(parts.insert(k, v));
        }
        let mut a = every_pixel(&keys);
        let mut b = a.clone();
        whole.apply(&mut a, KEEP);
        parts.apply(&mut b, KEEP);
        assert_eq!(a, b);
        // The 257th distinct value, in a later part, is refused.
        let mut over = CompactLookup::with_len(300);
        let ks: Vec<u32> = (0..300).collect();
        assert!(over.insert(&ks[..200], &ks[..200]));
        assert!(!over.insert(&ks[200..], &ks[200..]));
    }
}
