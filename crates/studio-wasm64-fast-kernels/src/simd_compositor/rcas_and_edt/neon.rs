//! RGBA 네 채널 또는 EDT 네 열을 한 번에 처리한다. 경계 픽셀은 호출자가 담당한다.
use core::arch::aarch64::*;

#[inline(always)]
pub(super) fn sharpen(pixels: [[u8; 4]; 5], lobe: f32, norm: f32) -> [u8; 4] {
    // SAFETY: 고정 길이 배열만 로드/저장한다. f32 연산 순서는 스칼라와 동일하다.
    unsafe {
        let [c, n, s, w, e] = pixels.map(|px| vld1q_f32(px.map(f32::from).as_ptr()));
        let lo = vminq_f32(c, vminq_f32(vminq_f32(n, s), vminq_f32(w, e)));
        let hi = vmaxq_f32(c, vmaxq_f32(vmaxq_f32(n, s), vmaxq_f32(w, e)));
        let sum = vaddq_f32(vaddq_f32(n, s), vaddq_f32(w, e));
        let value = vmulq_n_f32(vaddq_f32(c, vmulq_n_f32(sum, lobe)), norm);
        let clamped = vminq_f32(hi, vmaxq_f32(lo, value));
        let mut out = [0u32; 4];
        vst1q_u32(
            out.as_mut_ptr(),
            vcvtq_u32_f32(vaddq_f32(clamped, vdupq_n_f32(0.5))),
        );
        out.map(|ch| ch as u8)
    }
}

pub(super) fn down(mask: &[u8], prev: &[i32], current: &mut [i32], limit: i32) -> usize {
    let rows = current.as_chunks_mut::<4>().0;
    let mut done = 0;
    for ((dst, src), m) in rows
        .iter_mut()
        .zip(prev.as_chunks::<4>().0)
        .zip(mask.as_chunks::<4>().0)
    {
        // SAFETY: as_chunks가 정확히 네 열의 유효 범위와 비중첩 쓰기 권한을 보장한다.
        unsafe {
            let free = vceqzq_u32(vld1q_u32(m.map(u32::from).as_ptr()));
            let step = vqaddq_s32(vld1q_s32(src.as_ptr()), vdupq_n_s32(1));
            vst1q_s32(
                dst.as_mut_ptr(),
                vbslq_s32(free, vminq_s32(step, vdupq_n_s32(limit)), vdupq_n_s32(0)),
            );
        }
        done += 4;
    }
    done
}

pub(super) fn up(current: &mut [i32], next: &[i32]) -> usize {
    let mut done = 0;
    for (dst, src) in current
        .as_chunks_mut::<4>()
        .0
        .iter_mut()
        .zip(next.as_chunks::<4>().0)
    {
        // SAFETY: 양쪽 슬라이스에서 4개씩 확보된 i32만 접근한다.
        unsafe {
            let step = vqaddq_s32(vld1q_s32(src.as_ptr()), vdupq_n_s32(1));
            let result = vminq_s32(vld1q_s32(dst.as_ptr()), step);
            vst1q_s32(dst.as_mut_ptr(), result);
        }
        done += 4;
    }
    done
}

#[test]
fn neon_channels_and_saturated_columns_match_scalar() {
    let mut seed = 0x735e2341u32;
    for i in 0..512 {
        let p: [[u8; 4]; 5] = core::array::from_fn(|_| {
            seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
            seed.to_le_bytes()
        });
        let lobe = -0.22 * i as f32 / 512.;
        let norm = 1. / (1. + 4. * lobe);
        let scalar = core::array::from_fn(|ch| {
            let channels = p.map(|px| px[ch] as f32);
            let [c, n, s, w, e] = channels;
            let lo = channels.into_iter().fold(255., f32::min);
            let hi = channels.into_iter().fold(0., f32::max);
            (((c + lobe * (n + s + w + e)) * norm).clamp(lo, hi) + 0.5) as u8
        });
        assert_eq!(sharpen(p, lobe, norm), scalar);
    }
    let mut dst = [99; 4];
    assert_eq!(down(&[1, 0, 0, 0], &[11, 2, i32::MAX, 15], &mut dst, 10), 4);
    assert_eq!(dst, [0, 3, 10, 10]);
    assert_eq!(up(&mut dst, &[10, 2, 4, i32::MAX]), 4);
    assert_eq!(dst, [0, 3, 5, 10]);
}
