#![forbid(unsafe_code)]
//! 순수 안전 Rust 64비트 림 기반 큰 무부호 정수(`BigUint`) 및 CIOS Montgomery 모듈러 거듭제곱.

use std::cmp::Ordering;

/// 리틀엔디안 64비트 림 기반 무부호 큰 정수(순수 안전 산술).
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct BigUint {
    limbs: Vec<u64>,
}

impl BigUint {
    pub(crate) fn zero() -> Self {
        Self { limbs: Vec::new() }
    }

    pub(crate) fn one() -> Self {
        Self { limbs: vec![1] }
    }

    pub(crate) fn from_u64(v: u64) -> Self {
        if v == 0 {
            Self::zero()
        } else {
            Self { limbs: vec![v] }
        }
    }

    fn from_limbs(mut limbs: Vec<u64>) -> Self {
        while limbs.last() == Some(&0) {
            limbs.pop();
        }
        Self { limbs }
    }

    pub(crate) fn from_be_bytes(bytes: &[u8]) -> Self {
        let first_nz = bytes.iter().position(|&b| b != 0).unwrap_or(bytes.len());
        let trimmed = &bytes[first_nz..];
        if trimmed.is_empty() {
            return Self::zero();
        }
        let mut limbs = Vec::with_capacity(trimmed.len().div_ceil(8));
        let mut end = trimmed.len();
        while end > 0 {
            let start = end.saturating_sub(8);
            let mut buf = [0_u8; 8];
            let chunk_len = end - start;
            buf[8 - chunk_len..].copy_from_slice(&trimmed[start..end]);
            limbs.push(u64::from_be_bytes(buf));
            end = start;
        }
        Self::from_limbs(limbs)
    }

    pub(crate) fn to_be_bytes_min(&self) -> Vec<u8> {
        if self.limbs.is_empty() {
            return vec![0];
        }
        let mut out = Vec::with_capacity(self.limbs.len() * 8);
        let top = self.limbs[self.limbs.len() - 1].to_be_bytes();
        let top_nz = top.iter().position(|&b| b != 0).unwrap_or(7);
        out.extend_from_slice(&top[top_nz..]);
        for &limb in self.limbs[..self.limbs.len() - 1].iter().rev() {
            out.extend_from_slice(&limb.to_be_bytes());
        }
        out
    }

    pub(crate) fn to_be_bytes_padded(&self, len: usize) -> Result<Vec<u8>, String> {
        if self.is_zero() {
            return Ok(vec![0_u8; len]);
        }
        let min = self.to_be_bytes_min();
        if min.len() > len {
            return Err("RSA 정수 크기가 모듈러스 길이를 초과했어요.".into());
        }
        let mut out = vec![0_u8; len - min.len()];
        out.extend_from_slice(&min);
        Ok(out)
    }

    pub(crate) fn is_zero(&self) -> bool {
        self.limbs.is_empty()
    }

    pub(crate) fn is_odd(&self) -> bool {
        self.limbs.first().is_some_and(|&w| (w & 1) == 1)
    }

    pub(crate) fn bit_len(&self) -> usize {
        let Some(&top) = self.limbs.last() else {
            return 0;
        };
        (self.limbs.len() - 1) * 64 + (64 - top.leading_zeros() as usize)
    }

    fn bit(&self, idx: usize) -> bool {
        let word = idx / 64;
        let offset = idx % 64;
        self.limbs
            .get(word)
            .is_some_and(|&w| ((w >> offset) & 1) == 1)
    }

    pub(crate) fn add(&self, rhs: &Self) -> Self {
        let n = self.limbs.len().max(rhs.limbs.len());
        let mut out = Vec::with_capacity(n + 1);
        let mut carry = 0_u128;
        for i in 0..n {
            let a = *self.limbs.get(i).unwrap_or(&0) as u128;
            let b = *rhs.limbs.get(i).unwrap_or(&0) as u128;
            let sum = a + b + carry;
            out.push(sum as u64);
            carry = sum >> 64;
        }
        if carry != 0 {
            out.push(carry as u64);
        }
        Self::from_limbs(out)
    }

    pub(crate) fn sub(&self, rhs: &Self) -> Self {
        let mut out = self.clone();
        out.sub_assign(rhs);
        out
    }

    fn sub_assign(&mut self, rhs: &Self) {
        let mut borrow = 0_u128;
        for i in 0..self.limbs.len() {
            let a = self.limbs[i] as u128;
            let b = (*rhs.limbs.get(i).unwrap_or(&0) as u128) + borrow;
            if a >= b {
                self.limbs[i] = (a - b) as u64;
                borrow = 0;
            } else {
                self.limbs[i] = ((1_u128 << 64) + a - b) as u64;
                borrow = 1;
            }
        }
        while self.limbs.last() == Some(&0) {
            self.limbs.pop();
        }
    }

    fn shl(&self, shift: usize) -> Self {
        if self.is_zero() || shift == 0 {
            return self.clone();
        }
        let word_shift = shift / 64;
        let bit_shift = shift % 64;
        let mut out = vec![0_u64; word_shift + self.limbs.len() + 1];
        if bit_shift == 0 {
            out[word_shift..word_shift + self.limbs.len()].copy_from_slice(&self.limbs);
        } else {
            let mut carry = 0_u64;
            for (i, &w) in self.limbs.iter().enumerate() {
                out[word_shift + i] = (w << bit_shift) | carry;
                carry = w >> (64 - bit_shift);
            }
            out[word_shift + self.limbs.len()] = carry;
        }
        Self::from_limbs(out)
    }

    pub(crate) fn mul(&self, rhs: &Self) -> Self {
        if self.is_zero() || rhs.is_zero() {
            return Self::zero();
        }
        let mut out = vec![0_u64; self.limbs.len() + rhs.limbs.len()];
        for (i, &a) in self.limbs.iter().enumerate() {
            let a128 = a as u128;
            let mut carry = 0_u128;
            for (j, &b) in rhs.limbs.iter().enumerate() {
                let prod = (out[i + j] as u128) + a128 * (b as u128) + carry;
                out[i + j] = prod as u64;
                carry = prod >> 64;
            }
            out[i + rhs.limbs.len()] = carry as u64;
        }
        Self::from_limbs(out)
    }

    pub(crate) fn div_rem(&self, divisor: &Self) -> (Self, Self) {
        assert!(!divisor.is_zero(), "division by zero");
        if self < divisor {
            return (Self::zero(), self.clone());
        }
        let mut r = self.clone();
        let d_bits = divisor.bit_len();
        let q_words = (self.bit_len() - d_bits) / 64 + 1;
        let mut q = vec![0_u64; q_words];
        while r >= *divisor {
            let r_bits = r.bit_len();
            let mut shift = r_bits - d_bits;
            let mut shifted = divisor.shl(shift);
            if r < shifted {
                shift -= 1;
                shifted = divisor.shl(shift);
            }
            r.sub_assign(&shifted);
            q[shift / 64] |= 1_u64 << (shift % 64);
        }
        (Self::from_limbs(q), r)
    }

    pub(crate) fn rem(&self, modulus: &Self) -> Self {
        self.div_rem(modulus).1
    }

    /// 홀수 모듈러스에 대한 CIOS Montgomery 모듈러 거듭제곱(`base^exp mod modulus`).
    pub(crate) fn pow_mod(&self, exp: &Self, modulus: &Self) -> Self {
        assert!(modulus.is_odd() && modulus.bit_len() >= 2);
        if exp.is_zero() {
            return Self::one();
        }
        let k = modulus.limbs.len();
        let n = &modulus.limbs;
        let n0_inv = mont_n0_inv(n[0]);
        let r2 = mont_r2_mod(n, modulus.bit_len());

        let base_red = self.rem(modulus);
        let mut base_pad = vec![0_u64; k];
        base_pad[..base_red.limbs.len()].copy_from_slice(&base_red.limbs);
        let mut one_pad = vec![0_u64; k];
        one_pad[0] = 1;

        let mut scratch = vec![0_u64; k + 2];
        let mut base_m = vec![0_u64; k];
        let mut one_m = vec![0_u64; k];
        mont_mul_into(&base_pad, &r2, n, n0_inv, &mut scratch, &mut base_m);
        mont_mul_into(&one_pad, &r2, n, n0_inv, &mut scratch, &mut one_m);

        let mut acc = one_m.clone();
        let mut next = vec![0_u64; k];

        if exp.bit_len() <= 32 {
            for bit_idx in (0..exp.bit_len()).rev() {
                mont_mul_into(&acc, &acc, n, n0_inv, &mut scratch, &mut next);
                std::mem::swap(&mut acc, &mut next);
                if exp.bit(bit_idx) {
                    mont_mul_into(&acc, &base_m, n, n0_inv, &mut scratch, &mut next);
                    std::mem::swap(&mut acc, &mut next);
                }
            }
        } else {
            let mut table = Vec::with_capacity(16);
            table.push(one_m);
            table.push(base_m.clone());
            for i in 2..16 {
                let mut entry = vec![0_u64; k];
                mont_mul_into(&table[i - 1], &base_m, n, n0_inv, &mut scratch, &mut entry);
                table.push(entry);
            }
            let mut started = false;
            for &limb in exp.limbs.iter().rev() {
                for nib in (0..16).rev() {
                    let w = ((limb >> (nib * 4)) & 0xf) as usize;
                    if !started {
                        if w == 0 {
                            continue;
                        }
                        acc.copy_from_slice(&table[w]);
                        started = true;
                    } else {
                        for _ in 0..4 {
                            mont_mul_into(&acc, &acc, n, n0_inv, &mut scratch, &mut next);
                            std::mem::swap(&mut acc, &mut next);
                        }
                        if w != 0 {
                            mont_mul_into(&acc, &table[w], n, n0_inv, &mut scratch, &mut next);
                            std::mem::swap(&mut acc, &mut next);
                        }
                    }
                }
            }
        }

        let mut out = vec![0_u64; k];
        mont_mul_into(&acc, &one_pad, n, n0_inv, &mut scratch, &mut out);
        Self::from_limbs(out)
    }

    #[cfg(test)]
    pub(crate) fn mod_inv(&self, modulus: &Self) -> Self {
        let mut r0 = modulus.clone();
        let mut r1 = self.rem(modulus);
        let mut t0 = Self::zero();
        let mut t1 = Self::one();
        while !r1.is_zero() {
            let (q, r2) = r0.div_rem(&r1);
            let qt1 = q.mul(&t1).rem(modulus);
            let t2 = if t0 >= qt1 {
                t0.sub(&qt1)
            } else {
                t0.add(modulus).sub(&qt1)
            };
            r0 = r1;
            r1 = r2;
            t0 = t1;
            t1 = t2;
        }
        assert_eq!(r0, Self::one(), "mod_inv requires gcd == 1");
        t0
    }
}

impl Ord for BigUint {
    fn cmp(&self, other: &Self) -> Ordering {
        self.limbs
            .len()
            .cmp(&other.limbs.len())
            .then_with(|| cmp_slices(&self.limbs, &other.limbs))
    }
}

impl PartialOrd for BigUint {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

fn cmp_slices(a: &[u64], b: &[u64]) -> Ordering {
    for (&x, &y) in a.iter().rev().zip(b.iter().rev()) {
        match x.cmp(&y) {
            Ordering::Equal => continue,
            non_eq => return non_eq,
        }
    }
    Ordering::Equal
}

fn sub_slice_in_place(a: &mut [u64], b: &[u64]) {
    let mut borrow = 0_u128;
    for i in 0..a.len() {
        let av = a[i] as u128;
        let bv = (b[i] as u128) + borrow;
        if av >= bv {
            a[i] = (av - bv) as u64;
            borrow = 0;
        } else {
            a[i] = ((1_u128 << 64) + av - bv) as u64;
            borrow = 1;
        }
    }
}

/// `-n0^{-1} mod 2^64` (Newton-Raphson 6회 반복).
fn mont_n0_inv(n0: u64) -> u64 {
    let mut inv = 1_u64;
    for _ in 0..6 {
        inv = inv.wrapping_mul(2_u64.wrapping_sub(n0.wrapping_mul(inv)));
    }
    inv.wrapping_neg()
}

/// `R^2 mod n` (`R = 2^{64*k}`)을 모듈러 배증으로 계산한다.
fn mont_r2_mod(n: &[u64], n_bits: usize) -> Vec<u64> {
    let k = n.len();
    let mut r = vec![0_u64; k];
    let start_bit = n_bits - 1;
    r[start_bit / 64] = 1_u64 << (start_bit % 64);
    let doublings = 128 * k - start_bit;
    for _ in 0..doublings {
        let mut carry = 0_u64;
        for limb in &mut r {
            let next_carry = *limb >> 63;
            *limb = (*limb << 1) | carry;
            carry = next_carry;
        }
        if carry != 0 || cmp_slices(&r, n) != Ordering::Less {
            sub_slice_in_place(&mut r, n);
        }
    }
    r
}

/// CIOS Montgomery 곱셈: `out = a * b * R^{-1} mod n` (`a, b < n`).
fn mont_mul_into(
    a: &[u64],
    b: &[u64],
    n: &[u64],
    n0_inv: u64,
    t: &mut [u64],
    out: &mut [u64],
) {
    let k = n.len();
    t[..k + 2].fill(0);
    for &ai_raw in a.iter().take(k) {
        let ai = ai_raw as u128;
        let mut carry = 0_u128;
        for j in 0..k {
            let prod = (t[j] as u128) + ai * (b[j] as u128) + carry;
            t[j] = prod as u64;
            carry = prod >> 64;
        }
        let sum = (t[k] as u128) + carry;
        t[k] = sum as u64;
        t[k + 1] = (sum >> 64) as u64;

        let m = t[0].wrapping_mul(n0_inv) as u128;
        let mut carry2 = ((t[0] as u128) + m * (n[0] as u128)) >> 64;
        for j in 1..k {
            let prod = (t[j] as u128) + m * (n[j] as u128) + carry2;
            t[j - 1] = prod as u64;
            carry2 = prod >> 64;
        }
        let sum2 = (t[k] as u128) + carry2;
        t[k - 1] = sum2 as u64;
        t[k] = t[k + 1] + ((sum2 >> 64) as u64);
        t[k + 1] = 0;
    }
    if t[k] != 0 || cmp_slices(&t[..k], n) != Ordering::Less {
        sub_slice_in_place(&mut t[..k], n);
    }
    out[..k].copy_from_slice(&t[..k]);
}
