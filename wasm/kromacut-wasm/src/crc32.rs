//! The CRC-32 of ZIP files.

/// The CRC of each byte with 0 to 7 zeros after it.
static TABLES: [[u32; 256]; 8] = {
    let mut tables = [[0; 256]; 8];
    let mut byte = 0;
    while byte < 256 {
        let mut crc = byte as u32;
        let mut bit = 0;
        while bit < 8 {
            crc = halve(crc);
            bit += 1;
        }
        tables[0][byte] = crc;
        byte += 1;
    }
    let mut zeros = 1;
    while zeros < 8 {
        let mut byte = 0;
        while byte < 256 {
            let crc = tables[zeros - 1][byte];
            tables[zeros][byte] = tables[0][(crc & 0xff) as usize] ^ (crc >> 8);
            byte += 1;
        }
        zeros += 1;
    }
    tables
};

/// Runs of the input worked on side by side: a step for one waits for the step before it, but not
/// for the other runs.
const RUNS: usize = 3;
/// Shorter input is not worth joining runs for.
const SHORTEST: usize = 1024;

/// Continues a CRC-32 over `bytes`; start from 0.
pub fn crc32(bytes: &[u8], crc: u32) -> u32 {
    if bytes.len() < SHORTEST {
        return !one_run(bytes, !crc);
    }
    let words = bytes.len() / 8 / RUNS;
    let runs: [&[[u8; 8]]; RUNS] =
        std::array::from_fn(|run| &bytes.as_chunks::<8>().0[run * words..(run + 1) * words]);
    let mut crcs = [0; RUNS];
    crcs[0] = !crc;
    for i in 0..words {
        for (crc, run) in crcs.iter_mut().zip(runs) {
            *crc = add_word(*crc, run[i]);
        }
    }
    let zeros = power_of_x(64 * words);
    let joined = crcs
        .into_iter()
        .fold(0, |all, run| multiply(all, zeros) ^ run);
    !one_run(&bytes[8 * RUNS * words..], joined)
}

fn one_run(bytes: &[u8], crc: u32) -> u32 {
    let (words, rest) = bytes.as_chunks::<8>();
    let crc = words.iter().fold(crc, |crc, &word| add_word(crc, word));
    rest.iter().fold(crc, |crc, &byte| {
        TABLES[0][((crc ^ u32::from(byte)) & 0xff) as usize] ^ (crc >> 8)
    })
}

#[inline(always)]
fn add_word(crc: u32, word: [u8; 8]) -> u32 {
    let word = u64::from_le_bytes(word) ^ u64::from(crc);
    let byte = |at: u32| TABLES[7 - at as usize][(word >> (8 * at) & 0xff) as usize];
    byte(0) ^ byte(1) ^ byte(2) ^ byte(3) ^ byte(4) ^ byte(5) ^ byte(6) ^ byte(7)
}

/// A CRC is a polynomial over two elements, modulo the CRC's own, with the highest bit for 1. This
/// multiplies one by x.
const fn halve(value: u32) -> u32 {
    if value & 1 != 0 {
        0xedb8_8320 ^ (value >> 1)
    } else {
        value >> 1
    }
}

fn multiply(a: u32, mut b: u32) -> u32 {
    let mut product = 0;
    for bit in (0..32).rev() {
        if a >> bit & 1 != 0 {
            product ^= b;
        }
        b = halve(b);
    }
    product
}

/// x to a power: multiplying a CRC by it adds that many zero bits.
fn power_of_x(mut power: usize) -> u32 {
    let mut product = 1 << 31;
    let mut square = 1 << 30;
    while power > 0 {
        if power & 1 != 0 {
            product = multiply(product, square);
        }
        square = multiply(square, square);
        power >>= 1;
    }
    product
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn matches_the_check_value_across_splits() {
        let bytes = b"123456789";
        assert_eq!(crc32(bytes, 0), 0xcbf4_3926);
        for split in 0..=bytes.len() {
            let (a, b) = bytes.split_at(split);
            assert_eq!(crc32(b, crc32(a, 0)), 0xcbf4_3926);
        }
    }

    #[test]
    fn every_length_gives_the_same_as_a_bit_at_a_time() {
        let bytes: Vec<u8> = (0..4000u32)
            .map(|i| (i.wrapping_mul(0x9e37_79b9) >> 24) as u8)
            .collect();
        for start in [0, 0x1234_5678] {
            let mut crc = !start;
            for (length, &byte) in bytes.iter().enumerate() {
                assert_eq!(crc32(&bytes[..length], start), !crc, "{length} bytes");
                crc = (0..8).fold(crc ^ u32::from(byte), |crc, _| halve(crc));
            }
        }
    }
}
