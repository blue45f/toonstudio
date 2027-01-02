//! 순수 안전 Rust 4-bit Shoup 테이블 기반 `GF(2^128)` GHASH 승산기 (`#![forbid(unsafe_code)]`).

pub(super) const GHASH_R: u128 = 0xe100_0000_0000_0000_0000_0000_0000_0000;

const fn build_ghash_red4() -> [u16; 16] {
    let mut table = [0_u16; 16];
    let mut i = 0_usize;
    while i < 16 {
        let mut v = i as u16;
        let mut r = 0_u16;
        let mut bit = 0;
        while bit < 4 {
            let lsb = v & 1;
            v >>= 1;
            r >>= 1;
            if lsb != 0 {
                r ^= 0xe100;
            }
            bit += 1;
        }
        table[i] = r;
        i += 1;
    }
    table
}

const GHASH_RED4: [u16; 16] = build_ghash_red4();

#[derive(Clone, Copy)]
pub(super) struct GhashTable {
    m: [u128; 16],
}

impl GhashTable {
    pub(super) fn new(h: u128) -> Self {
        let mut m = [0_u128; 16];
        m[8] = h;
        let mut i = 4_usize;
        while i > 0 {
            let prev = m[i * 2];
            let mask = (prev & 1).wrapping_neg();
            m[i] = (prev >> 1) ^ (mask & GHASH_R);
            i /= 2;
        }
        let mut step = 2_usize;
        while step < 16 {
            let mut j = 1_usize;
            while j < step {
                m[step + j] = m[step] ^ m[j];
                j += 1;
            }
            step *= 2;
        }
        Self { m }
    }

    #[inline]
    pub(super) fn mul(&self, x: u128) -> u128 {
        let mut z = 0_u128;
        let bytes = x.to_be_bytes();
        for &byte in bytes.iter().rev() {
            let lo = (byte & 0x0f) as usize;
            let hi = (byte >> 4) as usize;
            let rem_lo = (z & 0x0f) as usize;
            z = (z >> 4) ^ (u128::from(GHASH_RED4[rem_lo]) << 112) ^ self.m[lo];
            let rem_hi = (z & 0x0f) as usize;
            z = (z >> 4) ^ (u128::from(GHASH_RED4[rem_hi]) << 112) ^ self.m[hi];
        }
        z
    }
}

pub(super) fn ghash_with_table(tbl: &GhashTable, aad: &[u8], cipher: &[u8]) -> [u8; 16] {
    let mut y = 0_u128;
    for chunk in aad.chunks(16) {
        let mut block = [0_u8; 16];
        block[..chunk.len()].copy_from_slice(chunk);
        y = tbl.mul(y ^ u128::from_be_bytes(block));
    }
    for chunk in cipher.chunks(16) {
        let mut block = [0_u8; 16];
        block[..chunk.len()].copy_from_slice(chunk);
        y = tbl.mul(y ^ u128::from_be_bytes(block));
    }
    let mut len_block = [0_u8; 16];
    len_block[..8].copy_from_slice(&((aad.len() as u64) * 8).to_be_bytes());
    len_block[8..].copy_from_slice(&((cipher.len() as u64) * 8).to_be_bytes());
    y = tbl.mul(y ^ u128::from_be_bytes(len_block));
    y.to_be_bytes()
}

pub(super) fn ghash(h: u128, aad: &[u8], cipher: &[u8]) -> [u8; 16] {
    ghash_with_table(&GhashTable::new(h), aad, cipher)
}

#[cfg(test)]
pub(super) fn gf_mul_ref(x: u128, y: u128) -> u128 {
    let mut z = 0_u128;
    let mut v = y;
    for i in 0..128 {
        if ((x >> (127 - i)) & 1) == 1 {
            z ^= v;
        }
        let lsb = v & 1;
        v >>= 1;
        if lsb == 1 {
            v ^= GHASH_R;
        }
    }
    z
}
