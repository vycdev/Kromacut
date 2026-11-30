//! The full-image color passes of the quantize steps in `src/lib/algorithms.ts`: counting each
//! distinct color, and replacing colors through a lookup. The quantizers themselves stay in
//! TypeScript; these passes over every pixel are where most of their time goes on large images.
//!
//! Colors are packed as `r << 16 | g << 8 | b`. Both passes take RGBA bytes a chunk at a time, so
//! the caller can copy pixels in, yield to the browser, and copy results out between chunks.
//!
//! WebAssembly memory never shrinks, so the tables are bounded: a histogram stops once it has seen
//! `MAX_COLORS` colors, and the caller uses JavaScript for such images and for larger lookups.

/// The most colors a histogram or lookup holds; must equal `COLOR_PASS_MAX_COLORS` in TypeScript.
/// At most half full, its table then takes 8 MiB.
pub const MAX_COLORS: usize = 1 << 19;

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
pub struct Histogram {
    index: ColorMap,
    pub keys: Vec<u32>,
    pub counts: Vec<u32>,
    last_key: u32,
    last_index: usize,
    overflowed: bool,
}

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
            overflowed: false,
        }
    }

    /// Counts the pixels of `rgba`, which continues the pixels added so far. Returns false, and
    /// counts nothing more, once the image has more than `MAX_COLORS` colors.
    pub fn add(&mut self, rgba: &[u8]) -> bool {
        if self.overflowed {
            return false;
        }
        for px in rgba.as_chunks::<4>().0 {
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
                            self.overflowed = true;
                            self.keys = Vec::new();
                            self.counts = Vec::new();
                            self.index = ColorMap::new();
                            return false;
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
        true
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

/// Replaces each color in `keys` with the packed RGB at the same position in `values`; a later
/// duplicate key wins, as with `Map.set`.
pub struct Lookup {
    map: ColorMap,
}

impl Lookup {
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
        h.add(&[1, 2, 3, 255, 9, 9, 9, 0, 4, 5, 6, 10]);
        h.add(&[1, 2, 3, 1, 4, 5, 6, 255, 1, 2, 3, 255]);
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
            h.add(&rgba);
            rgba.clear();
            assert_eq!(h.keys.len(), 5000);
            assert!(h.counts.iter().all(|&c| c == round + 1));
        }
        assert_eq!(h.keys[..3], [0, 3301, 6602]);
    }

    #[test]
    fn histogram_stops_past_max_colors() {
        let mut h = Histogram::new();
        let mut rgba = Vec::with_capacity(MAX_COLORS * 4);
        for k in 0..MAX_COLORS as u32 {
            rgba.extend_from_slice(&[(k >> 16) as u8, (k >> 8) as u8, k as u8, 255]);
        }
        assert!(h.add(&rgba));
        assert_eq!(h.keys.len(), MAX_COLORS);
        // Seen colors still count; one more color overflows.
        assert!(h.add(&[0, 0, 0, 255]));
        assert!(!h.add(&[0xff, 0xff, 0xff, 255]));
        assert!(h.keys.is_empty());
        assert!(!h.add(&[0, 0, 0, 255]));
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
}
