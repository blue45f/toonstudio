//! `workflow-kernels` SIMD128 가속 디스패치 (`wasm32` / `wasm64` `+simd128` 및 스칼라 0-diff 폴백).

#![allow(unsafe_code)]

use crate::auto_color_regions::{is_boundary_ink_pixel, BOUNDARY_LABEL};
use crate::panel_projection::PANEL_TRANSPARENT_ALPHA;

#[cfg(all(
    any(target_arch = "wasm32", target_arch = "wasm64"),
    target_feature = "simd128"
))]
mod backend {
    #[cfg(target_arch = "wasm32")]
    use core::arch::wasm32::*;
    #[cfg(target_arch = "wasm64")]
    use core::arch::wasm64::*;

    use super::{is_boundary_ink_pixel, BOUNDARY_LABEL, PANEL_TRANSPARENT_ALPHA};

    #[inline]
    pub(super) fn label_boundary_pixels(
        rgba: &[u8],
        pixel_count: usize,
        threshold: u32,
        out_labels: &mut [u32],
    ) -> u32 {
        let vec_len = pixel_count & !3usize;
        let v_mask_ff = u32x4_splat(0xFF);
        let v54 = i32x4_splat(54);
        let v183 = i32x4_splat(183);
        let v19 = i32x4_splat(19);
        let v128 = i32x4_splat(128);
        let v255 = i32x4_splat(255);
        let v_thresh = i32x4_splat(threshold as i32);

        let rgba_ptr = rgba.as_ptr();
        let out_ptr = out_labels.as_mut_ptr();
        let mut boundary_count = 0u32;
        let mut i = 0usize;

        while i < vec_len {
            // SAFETY: `i + 4 <= vec_len <= pixel_count`이며 `rgba`는 `pixel_count * 4`, `out_labels`는 `pixel_count` 길이 이상이다.
            unsafe {
                let px = v128_load(rgba_ptr.add(i * 4).cast::<v128>());
                let r = v128_and(px, v_mask_ff);
                let g = v128_and(u32x4_shr(px, 8), v_mask_ff);
                let b = v128_and(u32x4_shr(px, 16), v_mask_ff);
                let a = u32x4_shr(px, 24);

                let lum_sum = i32x4_add(
                    i32x4_add(i32x4_mul(r, v54), i32x4_mul(g, v183)),
                    i32x4_add(i32x4_mul(b, v19), v128),
                );
                let lum = u32x4_shr(lum_sum, 8);
                let x = i32x4_mul(i32x4_sub(v255, lum), a);
                let t = i32x4_add(x, v128);
                let ink = u32x4_shr(i32x4_add(t, u32x4_shr(t, 8)), 8);
                let is_bnd = i32x4_ge(ink, v_thresh);
                v128_store(out_ptr.add(i).cast::<v128>(), is_bnd);
                boundary_count += (i32x4_bitmask(is_bnd) as u8).count_ones();
            }
            i += 4;
        }

        while i < pixel_count {
            let off = i * 4;
            if is_boundary_ink_pixel(
                rgba[off],
                rgba[off + 1],
                rgba[off + 2],
                rgba[off + 3],
                threshold,
            ) {
                out_labels[i] = BOUNDARY_LABEL;
                boundary_count += 1;
            } else {
                out_labels[i] = 0;
            }
            i += 1;
        }
        boundary_count
    }

    #[inline]
    pub(super) fn panel_ink_s1_transparent_row(
        row_rgba: &[u8],
        width: usize,
        out_mask_row: &mut [u8],
        mut out_col_counts: Option<&mut [u32]>,
    ) -> u32 {
        let vec_len = width & !3usize;
        let v_alpha_thr = i32x4_splat(i32::from(PANEL_TRANSPARENT_ALPHA));
        let v_one = i32x4_splat(1);
        let rgba_ptr = row_rgba.as_ptr();
        let mask_ptr = out_mask_row.as_mut_ptr();
        let mut row_ink = 0u32;
        let mut x = 0usize;

        while x < vec_len {
            // SAFETY: `x + 4 <= vec_len <= width`이며 `row_rgba`는 `width * 4`바이트, `out_mask_row`는 `width`바이트다.
            unsafe {
                let px = v128_load(rgba_ptr.add(x * 4).cast::<v128>());
                let a = u32x4_shr(px, 24);
                let is_ink = i32x4_gt(a, v_alpha_thr);
                let ones = v128_and(is_ink, v_one);
                let packed16 = i16x8_narrow_i32x4(ones, ones);
                let packed8 = u8x16_narrow_i16x8(packed16, packed16);
                v128_store32_lane::<0>(packed8, mask_ptr.add(x).cast::<u32>());
                if let Some(cols) = out_col_counts.as_deref_mut() {
                    let col_ptr = cols.as_mut_ptr().add(x).cast::<v128>();
                    let cur = v128_load(col_ptr);
                    v128_store(col_ptr, i32x4_add(cur, ones));
                }
                row_ink += (i32x4_bitmask(is_ink) as u8).count_ones();
            }
            x += 4;
        }

        while x < width {
            let is_ink = row_rgba[x * 4 + 3] > PANEL_TRANSPARENT_ALPHA;
            if is_ink {
                out_mask_row[x] = 1;
                row_ink += 1;
                if let Some(cols) = out_col_counts.as_deref_mut() {
                    cols[x] += 1;
                }
            } else {
                out_mask_row[x] = 0;
            }
            x += 1;
        }
        row_ink
    }

    #[inline(always)]
    fn lerp_xy_vec(a: v128, b: v128, ta: f64, tb: f64, t: f64) -> v128 {
        let denom = (tb - ta).max(1e-5);
        let w = f64x2_splat((t - ta) / denom);
        f64x2_add(a, f64x2_mul(f64x2_sub(b, a), w))
    }

    #[inline]
    #[allow(clippy::too_many_arguments)]
    pub(super) fn eval_catmull_rom_sample(
        p0: [f64; 2],
        p1: [f64; 2],
        p2: [f64; 2],
        p3: [f64; 2],
        t0: f64,
        t1: f64,
        t2: f64,
        t3: f64,
        t: f64,
    ) -> [f32; 2] {
        let v0 = f64x2(p0[0], p0[1]);
        let v1 = f64x2(p1[0], p1[1]);
        let v2 = f64x2(p2[0], p2[1]);
        let v3 = f64x2(p3[0], p3[1]);
        let a1 = lerp_xy_vec(v0, v1, t0, t1, t);
        let a2 = lerp_xy_vec(v1, v2, t1, t2, t);
        let a3 = lerp_xy_vec(v2, v3, t2, t3, t);
        let b1 = lerp_xy_vec(a1, a2, t0, t2, t);
        let b2 = lerp_xy_vec(a2, a3, t1, t3, t);
        let c = lerp_xy_vec(b1, b2, t1, t2, t);
        [
            f64x2_extract_lane::<0>(c) as f32,
            f64x2_extract_lane::<1>(c) as f32,
        ]
    }

    #[inline(always)]
    pub(super) fn integrate_particle_xy(
        x: f64,
        y: f64,
        vx: f64,
        vy: f64,
        ax: f64,
        ay: f64,
        dt: f64,
        damping_factor: f64,
    ) -> (f64, f64, f64, f64) {
        let v_dt = f64x2_splat(dt);
        let v_damp = f64x2_splat(damping_factor);
        let pos = f64x2(x, y);
        let vel = f64x2(vx, vy);
        let acc = f64x2(ax, ay);
        let next_vel = f64x2_mul(f64x2_add(vel, f64x2_mul(acc, v_dt)), v_damp);
        let next_pos = f64x2_add(pos, f64x2_mul(next_vel, v_dt));
        (
            f64x2_extract_lane::<0>(next_pos),
            f64x2_extract_lane::<1>(next_pos),
            f64x2_extract_lane::<0>(next_vel),
            f64x2_extract_lane::<1>(next_vel),
        )
    }

    #[inline(always)]
    pub(super) fn fill_f32_splat(slice: &mut [f32], value: f32) {
        let v = f32x4_splat(value);
        let len = slice.len();
        let vec_len = len & !3usize;
        let ptr = slice.as_mut_ptr();
        let mut i = 0usize;
        while i < vec_len {
            // SAFETY: `i + 4 <= vec_len <= len`이므로 `ptr.add(i)`에서 4개 `f32`(16B) 쓰기가 유효하다.
            unsafe { v128_store(ptr.add(i).cast::<v128>(), v) };
            i += 4;
        }
        while i < len {
            slice[i] = value;
            i += 1;
        }
    }
}

#[cfg(not(all(
    any(target_arch = "wasm32", target_arch = "wasm64"),
    target_feature = "simd128"
)))]
mod backend {
    use super::{is_boundary_ink_pixel, BOUNDARY_LABEL, PANEL_TRANSPARENT_ALPHA};

    #[inline]
    pub(super) fn label_boundary_pixels(
        rgba: &[u8],
        pixel_count: usize,
        threshold: u32,
        out_labels: &mut [u32],
    ) -> u32 {
        let mut boundary_count = 0u32;
        for (pos, label_slot) in out_labels.iter_mut().enumerate().take(pixel_count) {
            let off = pos * 4;
            if is_boundary_ink_pixel(
                rgba[off],
                rgba[off + 1],
                rgba[off + 2],
                rgba[off + 3],
                threshold,
            ) {
                *label_slot = BOUNDARY_LABEL;
                boundary_count += 1;
            } else {
                *label_slot = 0;
            }
        }
        boundary_count
    }

    #[inline]
    pub(super) fn panel_ink_s1_transparent_row(
        row_rgba: &[u8],
        width: usize,
        out_mask_row: &mut [u8],
        mut out_col_counts: Option<&mut [u32]>,
    ) -> u32 {
        let mut row_ink = 0u32;
        for x in 0..width {
            if row_rgba[x * 4 + 3] > PANEL_TRANSPARENT_ALPHA {
                out_mask_row[x] = 1;
                row_ink += 1;
                if let Some(cols) = out_col_counts.as_deref_mut() {
                    cols[x] += 1;
                }
            } else {
                out_mask_row[x] = 0;
            }
        }
        row_ink
    }

    #[inline(always)]
    fn lerp_xy(ax: f64, ay: f64, bx: f64, by: f64, ta: f64, tb: f64, t: f64) -> (f64, f64) {
        let denom = (tb - ta).max(1e-5);
        let w = (t - ta) / denom;
        (ax + (bx - ax) * w, ay + (by - ay) * w)
    }

    #[inline]
    #[allow(clippy::too_many_arguments)]
    pub(super) fn eval_catmull_rom_sample(
        p0: [f64; 2],
        p1: [f64; 2],
        p2: [f64; 2],
        p3: [f64; 2],
        t0: f64,
        t1: f64,
        t2: f64,
        t3: f64,
        t: f64,
    ) -> [f32; 2] {
        let (a1x, a1y) = lerp_xy(p0[0], p0[1], p1[0], p1[1], t0, t1, t);
        let (a2x, a2y) = lerp_xy(p1[0], p1[1], p2[0], p2[1], t1, t2, t);
        let (a3x, a3y) = lerp_xy(p2[0], p2[1], p3[0], p3[1], t2, t3, t);
        let (b1x, b1y) = lerp_xy(a1x, a1y, a2x, a2y, t0, t2, t);
        let (b2x, b2y) = lerp_xy(a2x, a2y, a3x, a3y, t1, t3, t);
        let (cx, cy) = lerp_xy(b1x, b1y, b2x, b2y, t1, t2, t);
        [cx as f32, cy as f32]
    }

    #[inline(always)]
    #[allow(clippy::too_many_arguments)]
    pub(super) fn integrate_particle_xy(
        x: f64,
        y: f64,
        vx: f64,
        vy: f64,
        ax: f64,
        ay: f64,
        dt: f64,
        damping_factor: f64,
    ) -> (f64, f64, f64, f64) {
        let nvx = (vx + ax * dt) * damping_factor;
        let nvy = (vy + ay * dt) * damping_factor;
        (x + nvx * dt, y + nvy * dt, nvx, nvy)
    }

    #[inline(always)]
    pub(super) fn fill_f32_splat(slice: &mut [f32], value: f32) {
        slice.fill(value);
    }
}

#[inline]
pub(crate) fn label_boundary_pixels_dispatch(
    rgba: &[u8],
    pixel_count: usize,
    threshold: u32,
    out_labels: &mut [u32],
) -> u32 {
    backend::label_boundary_pixels(rgba, pixel_count, threshold, out_labels)
}

#[inline]
pub(crate) fn panel_ink_s1_transparent_row_dispatch(
    row_rgba: &[u8],
    width: usize,
    out_mask_row: &mut [u8],
    out_col_counts: Option<&mut [u32]>,
) -> u32 {
    backend::panel_ink_s1_transparent_row(row_rgba, width, out_mask_row, out_col_counts)
}

#[inline]
#[allow(clippy::too_many_arguments)]
pub(crate) fn eval_catmull_rom_sample_dispatch(
    p0: [f64; 2],
    p1: [f64; 2],
    p2: [f64; 2],
    p3: [f64; 2],
    t0: f64,
    t1: f64,
    t2: f64,
    t3: f64,
    t: f64,
) -> [f32; 2] {
    backend::eval_catmull_rom_sample(p0, p1, p2, p3, t0, t1, t2, t3, t)
}

#[inline(always)]
#[allow(clippy::too_many_arguments)]
pub(crate) fn integrate_particle_xy_dispatch(
    x: f64,
    y: f64,
    vx: f64,
    vy: f64,
    ax: f64,
    ay: f64,
    dt: f64,
    damping_factor: f64,
) -> (f64, f64, f64, f64) {
    backend::integrate_particle_xy(x, y, vx, vy, ax, ay, dt, damping_factor)
}

#[inline(always)]
pub(crate) fn fill_f32_splat_dispatch(slice: &mut [f32], value: f32) {
    backend::fill_f32_splat(slice, value);
}
