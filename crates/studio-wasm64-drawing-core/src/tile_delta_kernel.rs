//! 고속 타일 XOR 델타 인코딩·복원 및 FNV-1a 32비트 체크섬 커널.
//!
//! 256×256(256 KiB) 또는 512×512(1 MiB) 캔버스 타일의 비동기 증분 히스토리 스냅샷과
//! 무결성 검증 핫패스를 명시적 SIMD(`wasm32`/`wasm64` `simd128`, `aarch64` NEON,
//! `x86_64` 런타임 디스패치 AVX2) + 분기 없는 SWAR 8바이트 폴백으로 가속한다.

use crate::DrawingCoreError;

const FNV1A_OFFSET_BASIS_32: u32 = 0x811c_9dc5;
const FNV1A_PRIME_32: u32 = 16_777_619;

/// 64비트 워드 내 비영(non-zero) 바이트 개수를 분기 없이 SWAR 비트 폴딩으로 계산한다.
#[cfg(not(all(target_family = "wasm", not(target_feature = "simd128"))))]
#[allow(dead_code)]
#[inline(always)]
fn count_nonzero_bytes_u64(word: u64) -> usize {
    let t = (word | (word >> 4)) & 0x0F0F_0F0F_0F0F_0F0F;
    let t = (t | (t >> 2)) & 0x0303_0303_0303_0303;
    let lsb = (t | (t >> 1)) & 0x0101_0101_0101_0101;
    lsb.count_ones() as usize
}

/// 스칼라 기준 구현 (비-SIMD WASM32는 48 KiB 예산 준수용 콤팩트 루프, 그 외는 SWAR 8바이트 루프).
#[allow(dead_code)]
#[inline]
pub(crate) fn xor_tile_delta_scalar(prev: &[u8], next: &[u8], out_delta: &mut [u8]) -> usize {
    #[cfg(all(target_family = "wasm", not(target_feature = "simd128")))]
    {
        let mut changed = 0usize;
        for ((&p, &n), out) in prev.iter().zip(next.iter()).zip(out_delta.iter_mut()) {
            let diff = p ^ n;
            *out = diff;
            changed += usize::from(diff != 0);
        }
        changed
    }
    #[cfg(not(all(target_family = "wasm", not(target_feature = "simd128"))))]
    {
        let mut changed = 0usize;
        let (prev_chunks, prev_rem) = prev.as_chunks::<8>();
        let (next_chunks, next_rem) = next.as_chunks::<8>();
        let (out_chunks, out_rem) = out_delta.as_chunks_mut::<8>();
        for ((&p, &n), out) in prev_chunks
            .iter()
            .zip(next_chunks.iter())
            .zip(out_chunks.iter_mut())
        {
            let diff_u64 = u64::from_ne_bytes(p) ^ u64::from_ne_bytes(n);
            *out = diff_u64.to_ne_bytes();
            if diff_u64 != 0 {
                changed += count_nonzero_bytes_u64(diff_u64);
            }
        }
        for ((&p, &n), out) in prev_rem.iter().zip(next_rem.iter()).zip(out_rem.iter_mut()) {
            let diff = p ^ n;
            *out = diff;
            changed += usize::from(diff != 0);
        }
        changed
    }
}

/// 스칼라 제자리 XOR 적용 기준 구현.
#[allow(dead_code)]
#[inline]
pub(crate) fn apply_xor_tile_delta_scalar(base: &mut [u8], delta: &[u8]) -> usize {
    #[cfg(all(target_family = "wasm", not(target_feature = "simd128")))]
    {
        let mut changed = 0usize;
        for (slot, &d) in base.iter_mut().zip(delta.iter()) {
            *slot ^= d;
            changed += usize::from(d != 0);
        }
        changed
    }
    #[cfg(not(all(target_family = "wasm", not(target_feature = "simd128"))))]
    {
        let mut changed = 0usize;
        let (base_chunks, base_rem) = base.as_chunks_mut::<8>();
        let (delta_chunks, delta_rem) = delta.as_chunks::<8>();
        for (b, &d) in base_chunks.iter_mut().zip(delta_chunks.iter()) {
            let d_u64 = u64::from_ne_bytes(d);
            if d_u64 != 0 {
                let b_u64 = u64::from_ne_bytes(*b) ^ d_u64;
                *b = b_u64.to_ne_bytes();
                changed += count_nonzero_bytes_u64(d_u64);
            }
        }
        for (slot, &d) in base_rem.iter_mut().zip(delta_rem.iter()) {
            *slot ^= d;
            changed += usize::from(d != 0);
        }
        changed
    }
}

#[cfg(all(
    any(target_arch = "wasm32", target_arch = "wasm64"),
    target_feature = "simd128"
))]
#[allow(unsafe_code)]
mod simd_impl {
    #[cfg(target_arch = "wasm32")]
    use core::arch::wasm32::*;
    #[cfg(target_arch = "wasm64")]
    use core::arch::wasm64::*;

    pub(crate) fn xor_tile_delta(prev: &[u8], next: &[u8], out: &mut [u8]) -> usize {
        let len = prev.len();
        let vec_len = len & !15usize;
        let zero = u8x16_splat(0);
        let mut changed = 0usize;
        let mut i = 0usize;
        while i < vec_len {
            // SAFETY: `i + 16 <= vec_len <= prev.len() == next.len() == out.len()`이며
            // `v128_load`/`v128_store`는 비정렬 선형 메모리 접근을 지원한다.
            unsafe {
                let p = v128_load(prev.as_ptr().add(i).cast::<v128>());
                let n = v128_load(next.as_ptr().add(i).cast::<v128>());
                let d = v128_xor(p, n);
                v128_store(out.as_mut_ptr().add(i).cast::<v128>(), d);
                let eq_zero_mask = u8x16_bitmask(u8x16_eq(d, zero));
                changed += 16 - (eq_zero_mask.count_ones() as usize);
            }
            i += 16;
        }
        for ((&p, &n), o) in prev[vec_len..]
            .iter()
            .zip(next[vec_len..].iter())
            .zip(out[vec_len..].iter_mut())
        {
            let diff = p ^ n;
            *o = diff;
            changed += usize::from(diff != 0);
        }
        changed
    }

    pub(crate) fn apply_xor_tile_delta(base: &mut [u8], delta: &[u8]) -> usize {
        let len = base.len();
        let vec_len = len & !15usize;
        let zero = u8x16_splat(0);
        let mut changed = 0usize;
        let mut i = 0usize;
        while i < vec_len {
            // SAFETY: `i + 16 <= vec_len <= base.len() == delta.len()`이며
            // `v128_load`/`v128_store`는 비정렬 선형 메모리 접근을 지원한다.
            unsafe {
                let b = v128_load(base.as_ptr().add(i).cast::<v128>());
                let d = v128_load(delta.as_ptr().add(i).cast::<v128>());
                v128_store(base.as_mut_ptr().add(i).cast::<v128>(), v128_xor(b, d));
                let eq_zero_mask = u8x16_bitmask(u8x16_eq(d, zero));
                changed += 16 - (eq_zero_mask.count_ones() as usize);
            }
            i += 16;
        }
        for (slot, &d) in base[vec_len..].iter_mut().zip(delta[vec_len..].iter()) {
            *slot ^= d;
            changed += usize::from(d != 0);
        }
        changed
    }
}

#[cfg(target_arch = "aarch64")]
#[allow(unsafe_code)]
mod simd_impl {
    use core::arch::aarch64::*;

    use super::{apply_xor_tile_delta_scalar, xor_tile_delta_scalar};

    pub(crate) fn xor_tile_delta(prev: &[u8], next: &[u8], out: &mut [u8]) -> usize {
        let len = prev.len();
        let vec_len = len & !63usize;
        let mut changed = 0usize;
        let mut i = 0usize;
        // SAFETY: `aarch64` 타깃에서 NEON은 아키텍처 필수(mandatory) 기능이며,
        // `i + 64 <= vec_len <= prev.len() == next.len() == out.len()` 경계를 보장한다.
        unsafe {
            let ones = vdupq_n_u8(1);
            // 64바이트 블록당 최대 4씩 누적하므로 60회(240 <= 255)마다 수평 합산해 u8 오버플로를 차단한다.
            while i < vec_len {
                let mut acc = vdupq_n_u8(0);
                let block_end = (i + 60 * 64).min(vec_len);
                while i < block_end {
                    let p0 = vld1q_u8(prev.as_ptr().add(i));
                    let n0 = vld1q_u8(next.as_ptr().add(i));
                    let d0 = veorq_u8(p0, n0);
                    vst1q_u8(out.as_mut_ptr().add(i), d0);

                    let p1 = vld1q_u8(prev.as_ptr().add(i + 16));
                    let n1 = vld1q_u8(next.as_ptr().add(i + 16));
                    let d1 = veorq_u8(p1, n1);
                    vst1q_u8(out.as_mut_ptr().add(i + 16), d1);

                    let p2 = vld1q_u8(prev.as_ptr().add(i + 32));
                    let n2 = vld1q_u8(next.as_ptr().add(i + 32));
                    let d2 = veorq_u8(p2, n2);
                    vst1q_u8(out.as_mut_ptr().add(i + 32), d2);

                    let p3 = vld1q_u8(prev.as_ptr().add(i + 48));
                    let n3 = vld1q_u8(next.as_ptr().add(i + 48));
                    let d3 = veorq_u8(p3, n3);
                    vst1q_u8(out.as_mut_ptr().add(i + 48), d3);

                    let c01 = vaddq_u8(vminq_u8(d0, ones), vminq_u8(d1, ones));
                    let c23 = vaddq_u8(vminq_u8(d2, ones), vminq_u8(d3, ones));
                    acc = vaddq_u8(acc, vaddq_u8(c01, c23));
                    i += 64;
                }
                let wide = vpaddlq_u8(acc);
                changed += vaddlvq_u16(wide) as usize;
            }
        }
        if vec_len < len {
            changed +=
                xor_tile_delta_scalar(&prev[vec_len..], &next[vec_len..], &mut out[vec_len..]);
        }
        changed
    }

    pub(crate) fn apply_xor_tile_delta(base: &mut [u8], delta: &[u8]) -> usize {
        let len = base.len();
        let vec_len = len & !63usize;
        let mut changed = 0usize;
        let mut i = 0usize;
        // SAFETY: `aarch64` NEON 필수 지원 및 `i + 64 <= vec_len <= base.len() == delta.len()` 보장.
        unsafe {
            let ones = vdupq_n_u8(1);
            while i < vec_len {
                let mut acc = vdupq_n_u8(0);
                let block_end = (i + 60 * 64).min(vec_len);
                while i < block_end {
                    let b0 = vld1q_u8(base.as_ptr().add(i));
                    let d0 = vld1q_u8(delta.as_ptr().add(i));
                    vst1q_u8(base.as_mut_ptr().add(i), veorq_u8(b0, d0));

                    let b1 = vld1q_u8(base.as_ptr().add(i + 16));
                    let d1 = vld1q_u8(delta.as_ptr().add(i + 16));
                    vst1q_u8(base.as_mut_ptr().add(i + 16), veorq_u8(b1, d1));

                    let b2 = vld1q_u8(base.as_ptr().add(i + 32));
                    let d2 = vld1q_u8(delta.as_ptr().add(i + 32));
                    vst1q_u8(base.as_mut_ptr().add(i + 32), veorq_u8(b2, d2));

                    let b3 = vld1q_u8(base.as_ptr().add(i + 48));
                    let d3 = vld1q_u8(delta.as_ptr().add(i + 48));
                    vst1q_u8(base.as_mut_ptr().add(i + 48), veorq_u8(b3, d3));

                    let c01 = vaddq_u8(vminq_u8(d0, ones), vminq_u8(d1, ones));
                    let c23 = vaddq_u8(vminq_u8(d2, ones), vminq_u8(d3, ones));
                    acc = vaddq_u8(acc, vaddq_u8(c01, c23));
                    i += 64;
                }
                let wide = vpaddlq_u8(acc);
                changed += vaddlvq_u16(wide) as usize;
            }
        }
        if vec_len < len {
            changed += apply_xor_tile_delta_scalar(&mut base[vec_len..], &delta[vec_len..]);
        }
        changed
    }
}

#[cfg(target_arch = "x86_64")]
#[allow(unsafe_code)]
mod simd_impl {
    use core::arch::x86_64::*;

    use super::{apply_xor_tile_delta_scalar, xor_tile_delta_scalar};

    #[target_feature(enable = "avx2")]
    unsafe fn xor_tile_delta_avx2(prev: &[u8], next: &[u8], out: &mut [u8]) -> usize {
        let len = prev.len();
        let vec_len = len & !31usize;
        let zero = _mm256_setzero_si256();
        let mut changed = 0usize;
        let mut i = 0usize;
        while i < vec_len {
            let p = _mm256_loadu_si256(prev.as_ptr().add(i).cast::<__m256i>());
            let n = _mm256_loadu_si256(next.as_ptr().add(i).cast::<__m256i>());
            let d = _mm256_xor_si256(p, n);
            _mm256_storeu_si256(out.as_mut_ptr().add(i).cast::<__m256i>(), d);
            let eq_zero = _mm256_movemask_epi8(_mm256_cmpeq_epi8(d, zero)) as u32;
            changed += 32 - (eq_zero.count_ones() as usize);
            i += 32;
        }
        if vec_len < len {
            changed +=
                xor_tile_delta_scalar(&prev[vec_len..], &next[vec_len..], &mut out[vec_len..]);
        }
        changed
    }

    #[target_feature(enable = "avx2")]
    unsafe fn apply_xor_tile_delta_avx2(base: &mut [u8], delta: &[u8]) -> usize {
        let len = base.len();
        let vec_len = len & !31usize;
        let zero = _mm256_setzero_si256();
        let mut changed = 0usize;
        let mut i = 0usize;
        while i < vec_len {
            let b = _mm256_loadu_si256(base.as_ptr().add(i).cast::<__m256i>());
            let d = _mm256_loadu_si256(delta.as_ptr().add(i).cast::<__m256i>());
            _mm256_storeu_si256(
                base.as_mut_ptr().add(i).cast::<__m256i>(),
                _mm256_xor_si256(b, d),
            );
            let eq_zero = _mm256_movemask_epi8(_mm256_cmpeq_epi8(d, zero)) as u32;
            changed += 32 - (eq_zero.count_ones() as usize);
            i += 32;
        }
        if vec_len < len {
            changed += apply_xor_tile_delta_scalar(&mut base[vec_len..], &delta[vec_len..]);
        }
        changed
    }

    pub(crate) fn xor_tile_delta(prev: &[u8], next: &[u8], out: &mut [u8]) -> usize {
        if std::is_x86_feature_detected!("avx2") {
            // SAFETY: 런타임 `is_x86_feature_detected!("avx2")`로 AVX2 지원을 확인했다.
            unsafe { xor_tile_delta_avx2(prev, next, out) }
        } else {
            xor_tile_delta_scalar(prev, next, out)
        }
    }

    pub(crate) fn apply_xor_tile_delta(base: &mut [u8], delta: &[u8]) -> usize {
        if std::is_x86_feature_detected!("avx2") {
            // SAFETY: 런타임 `is_x86_feature_detected!("avx2")`로 AVX2 지원을 확인했다.
            unsafe { apply_xor_tile_delta_avx2(base, delta) }
        } else {
            apply_xor_tile_delta_scalar(base, delta)
        }
    }
}

#[cfg(not(any(
    all(
        any(target_arch = "wasm32", target_arch = "wasm64"),
        target_feature = "simd128"
    ),
    target_arch = "aarch64",
    target_arch = "x86_64"
)))]
mod simd_impl {
    use super::{apply_xor_tile_delta_scalar, xor_tile_delta_scalar};

    pub(crate) fn xor_tile_delta(prev: &[u8], next: &[u8], out: &mut [u8]) -> usize {
        xor_tile_delta_scalar(prev, next, out)
    }

    pub(crate) fn apply_xor_tile_delta(base: &mut [u8], delta: &[u8]) -> usize {
        apply_xor_tile_delta_scalar(base, delta)
    }
}

/// 이전 타일과 다음 타일 바이트열의 XOR 델타를 `out_delta`에 기록하고 변경된 바이트 수를 반환한다.
pub fn xor_tile_delta_bytes(
    prev: &[u8],
    next: &[u8],
    out_delta: &mut [u8],
) -> Result<usize, DrawingCoreError> {
    if prev.len() != next.len() {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: prev.len(),
            actual: next.len(),
        });
    }
    if out_delta.len() != prev.len() {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: prev.len(),
            actual: out_delta.len(),
        });
    }
    Ok(simd_impl::xor_tile_delta(prev, next, out_delta))
}

/// XOR 델타를 기존 타일 버퍼에 제자리 적용해 이전/다음 상태를 무손실 복원한다.
pub fn apply_xor_tile_delta_in_place(
    base: &mut [u8],
    delta: &[u8],
) -> Result<usize, DrawingCoreError> {
    if base.len() != delta.len() {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: base.len(),
            actual: delta.len(),
        });
    }
    Ok(simd_impl::apply_xor_tile_delta(base, delta))
}

/// 32비트 FNV-1a 체크섬을 계산한다 (`wasm64-drawing-binary.ts`와 비트 단위 동일).
#[must_use]
pub fn fnv1a_checksum_32(bytes: &[u8]) -> u32 {
    let mut hash = FNV1A_OFFSET_BASIS_32;
    for &b in bytes {
        hash ^= u32::from(b);
        hash = hash.wrapping_mul(FNV1A_PRIME_32);
    }
    hash
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn xor_tile_delta_roundtrips_losslessly_and_counts_changed_bytes() {
        let prev = vec![10u8, 20, 30, 255, 40, 50, 60, 255];
        let next = vec![10u8, 25, 30, 255, 44, 50, 99, 255];
        let mut delta = vec![0u8; prev.len()];

        let changed = xor_tile_delta_bytes(&prev, &next, &mut delta).expect("xor delta ok");
        assert_eq!(changed, 3);
        assert_eq!(delta[0], 0);
        assert_eq!(delta[1], 20 ^ 25);

        let mut restored = prev.clone();
        let applied = apply_xor_tile_delta_in_place(&mut restored, &delta).expect("apply ok");
        assert_eq!(applied, 3);
        assert_eq!(restored, next);

        // 한 번 더 적용하면 원본으로 무손실 복귀
        let reverted = apply_xor_tile_delta_in_place(&mut restored, &delta).expect("revert ok");
        assert_eq!(reverted, 3);
        assert_eq!(restored, prev);
    }

    #[test]
    fn xor_tile_delta_simd_matches_scalar_bit_for_bit_across_unaligned_and_large_tiles() {
        for len in [0usize, 1, 7, 15, 16, 31, 63, 64, 65, 255, 4097, 262_144] {
            let mut prev = vec![0u8; len];
            let mut next = vec![0u8; len];
            let mut st = 0xCAFE_BABEu32;
            for i in 0..len {
                st = st.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                prev[i] = (st & 0xFF) as u8;
                next[i] = if (i % 5) == 0 {
                    prev[i] ^ 0xA5
                } else {
                    prev[i]
                };
            }

            let mut out_simd = vec![0u8; len];
            let mut out_scalar = vec![0u8; len];
            let c_simd = xor_tile_delta_bytes(&prev, &next, &mut out_simd).expect("simd xor");
            let c_scalar = xor_tile_delta_scalar(&prev, &next, &mut out_scalar);
            assert_eq!(c_simd, c_scalar, "len={len} changed count mismatch");
            assert_eq!(out_simd, out_scalar, "len={len} delta bytes mismatch");

            let mut base_simd = prev.clone();
            let mut base_scalar = prev.clone();
            let a_simd =
                apply_xor_tile_delta_in_place(&mut base_simd, &out_simd).expect("simd apply");
            let a_scalar = apply_xor_tile_delta_scalar(&mut base_scalar, &out_scalar);
            assert_eq!(a_simd, a_scalar);
            assert_eq!(base_simd, next);
            assert_eq!(base_simd, base_scalar);
        }
    }

    #[test]
    fn xor_tile_delta_rejects_mismatched_lengths() {
        let mut out = [0u8; 4];
        assert_eq!(
            xor_tile_delta_bytes(&[1, 2, 3, 4], &[1, 2, 3], &mut out),
            Err(DrawingCoreError::BufferLengthMismatch {
                expected: 4,
                actual: 3
            })
        );
        let mut short_out = [0u8; 2];
        assert_eq!(
            xor_tile_delta_bytes(&[1, 2, 3, 4], &[1, 2, 3, 4], &mut short_out),
            Err(DrawingCoreError::BufferLengthMismatch {
                expected: 4,
                actual: 2
            })
        );
    }

    #[test]
    fn fnv1a_checksum_matches_standard_vectors() {
        assert_eq!(fnv1a_checksum_32(b""), 0x811c_9dc5);
        assert_eq!(fnv1a_checksum_32(b"foobar"), 0xbf9c_f968);
    }
}
