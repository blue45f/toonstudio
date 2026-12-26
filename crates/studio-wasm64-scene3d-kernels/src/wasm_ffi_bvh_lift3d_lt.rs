//! BVH 빌드 · Lift3D 리샘플/마스크/사각형 격자 · 6패스 LT 합성 C-ABI 선형 메모리 FFI 경계.
//!
//! `wasm_ffi_extended.rs`의 800줄 예산 보호를 위해 분리 유지한다.
//! 모든 포인터는 `reg_r`·`reg_w`·`check_alias`로 검증한 뒤에만 슬라이스로 변환한다.

use studio_wasm_ffi_core::count_to_i32;

use crate::lift3d_depth_and_symmetry::{
    count_lift3d_card_depth_gaps, normalize_lift3d_positions_f64,
};
use crate::lift3d_mask_and_grid::{
    refine_lift3d_mask_and_quads, resample_lift3d_box_grid, LIFT3D_MASK_FLAG_BUILD_QUADS,
};
use crate::lt_six_pass_compositor::assemble_six_pass_lt_layers;
use crate::pathtrace_sah_bvh::build_pathtrace_sah_bvh;
use crate::wasm_ffi::{
    check_regions, cmul, cmul_const, cmul_u32, cmul_u32_x4, opt_rw, reg_r, reg_w, ro, run_ffi, rw,
    FfiCountExt,
};
use crate::{map_kernel_error, FFI_ERR_INVALID_DIMENSIONS, FFI_ERR_INVALID_PARAMETER};

/// 결정적 12-bin Binned-SAH BVH 빌드 FFI (`out_summary_u32_ptr`: `[node_count, max_depth]`).
///
/// # Safety
/// 모든 비-null 포인터는 지정 길이·정렬·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_scene3d_build_pathtrace_sah_bvh(
    positions_ptr: *const f32,
    vertex_count: u32,
    indices_ptr: *const u32,
    index_count: u32,
    out_node_bounds_ptr: *mut f32,
    out_node_meta_ptr: *mut u32,
    out_tri_index_ptr: *mut u32,
    out_summary_u32_ptr: *mut u32,
) -> i32 {
    run_ffi(|| {
        let pos_len = cmul_u32(vertex_count, 3)?;
        let idx_len = index_count as usize;
        let tri_u32 = index_count / 3;
        let tri_count = tri_u32 as usize;
        let max_nodes = if tri_count == 0 {
            1
        } else {
            cmul_u32(tri_u32, 2)?
        };
        let nb_len = cmul_const(max_nodes, 6)?;
        let nm_len = cmul_const(max_nodes, 2)?;
        check_regions(&[
            reg_r(positions_ptr, pos_len),
            reg_r(indices_ptr, idx_len),
            reg_w(out_node_bounds_ptr, nb_len),
            reg_w(out_node_meta_ptr, nm_len),
            reg_w(out_tri_index_ptr, tri_count),
            reg_w(out_summary_u32_ptr, 2),
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (positions, indices, nb, nm, ti, summary) = unsafe {
            (
                ro(positions_ptr, pos_len),
                ro(indices_ptr, idx_len),
                rw(out_node_bounds_ptr, nb_len),
                rw(out_node_meta_ptr, nm_len),
                rw(out_tri_index_ptr, tri_count),
                rw(out_summary_u32_ptr, 2),
            )
        };
        let (node_count, max_depth) =
            build_pathtrace_sah_bvh(positions, indices, nb, nm, ti).map_err(map_kernel_error)?;
        summary[0] = node_count as u32;
        summary[1] = max_depth;
        Ok(count_to_i32(node_count))
    })
}

/// Lift3D 알파 가중 박스 리샘플링 FFI.
///
/// # Safety
/// 모든 포인터는 지정 길이·정렬·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_scene3d_lift3d_resample_box_grid(
    src_rgba_ptr: *const u8,
    src_w: u32,
    src_h: u32,
    dst_w: u32,
    dst_h: u32,
    out_color_ptr: *mut f64,
    out_alpha_ptr: *mut f64,
    out_luminance_ptr: *mut f64,
) -> i32 {
    run_ffi(|| {
        let src_bytes = cmul_u32_x4(src_w, src_h)?;
        let dst_px = cmul_u32(dst_w, dst_h)?;
        let color_len = cmul_const(dst_px, 3)?;
        check_regions(&[
            reg_r(src_rgba_ptr, src_bytes),
            reg_w(out_color_ptr, color_len),
            reg_w(out_alpha_ptr, dst_px),
            reg_w(out_luminance_ptr, dst_px),
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (src, oc, oa, ol) = unsafe {
            (
                ro(src_rgba_ptr, src_bytes),
                rw(out_color_ptr, color_len),
                rw(out_alpha_ptr, dst_px),
                rw(out_luminance_ptr, dst_px),
            )
        };
        resample_lift3d_box_grid(
            src,
            src_w as usize,
            src_h as usize,
            dst_w as usize,
            dst_h as usize,
            oc,
            oa,
            ol,
        )
        .ffi_count()
    })
}

/// Lift3D 마스크 정제(플러드 필·despeckle·최대 성분)·바운즈·핀치 제거 사각형 격자 FFI.
///
/// # Safety
/// 모든 비-null 포인터는 지정 길이·정렬·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_scene3d_lift3d_refine_mask_and_quads(
    cells_in_ptr: *const u8,
    width: u32,
    height: u32,
    flags: u32,
    out_cells_ptr: *mut u8,
    out_bounds_u32_ptr: *mut u32,
    out_quads_ptr: *mut u8,
) -> i32 {
    run_ffi(|| {
        let w = width as usize;
        let h = height as usize;
        let px = cmul_u32(width, height)?;
        let bounds_len = if out_bounds_u32_ptr.is_null() { 0 } else { 6 };
        let build_quads = (flags & LIFT3D_MASK_FLAG_BUILD_QUADS) != 0;
        let quads_len = if build_quads && !out_quads_ptr.is_null() {
            cmul_u32(width.saturating_sub(1), height.saturating_sub(1))?
        } else {
            0
        };
        check_regions(&[
            reg_r(cells_in_ptr, px),
            reg_w(out_cells_ptr, px),
            reg_w(out_bounds_u32_ptr, bounds_len),
            reg_w(out_quads_ptr, quads_len),
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (cells_in, out_cells, out_bounds, out_quads) = unsafe {
            (
                ro(cells_in_ptr, px),
                rw(out_cells_ptr, px),
                opt_rw(out_bounds_u32_ptr, bounds_len),
                opt_rw(out_quads_ptr, quads_len),
            )
        };
        refine_lift3d_mask_and_quads(cells_in, w, h, flags, out_cells, out_bounds, out_quads)
            .ffi_count()
    })
}

/// 웹툰 6패스 LT 밑색·그림자·공기원근 단일 패스 합성 FFI.
///
/// # Safety
/// 모든 포인터는 지정 길이·정렬·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_scene3d_assemble_six_pass_lt_layers(
    pixel_count: u32,
    flat_color_rgba_ptr: *const u8,
    shadow_rgba_ptr: *const u8,
    linear_depth_ptr: *const f32,
    near: f64,
    far: f64,
    fog_near: f64,
    fog_far: f64,
    tint_rgb_u32: u32,
    out_color_rgba_ptr: *mut u8,
    out_shadow_rgba_ptr: *mut u8,
    out_depth_rgba_ptr: *mut u8,
) -> i32 {
    run_ffi(|| {
        let px = pixel_count as usize;
        let rgba_len = cmul_u32(pixel_count, 4)?;
        check_regions(&[
            reg_r(flat_color_rgba_ptr, rgba_len),
            reg_r(shadow_rgba_ptr, rgba_len),
            reg_r(linear_depth_ptr, px),
            reg_w(out_color_rgba_ptr, rgba_len),
            reg_w(out_shadow_rgba_ptr, rgba_len),
            reg_w(out_depth_rgba_ptr, rgba_len),
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (flat, shadow, depth, out_c, out_s, out_d) = unsafe {
            (
                ro(flat_color_rgba_ptr, rgba_len),
                ro(shadow_rgba_ptr, rgba_len),
                ro(linear_depth_ptr, px),
                rw(out_color_rgba_ptr, rgba_len),
                rw(out_shadow_rgba_ptr, rgba_len),
                rw(out_depth_rgba_ptr, rgba_len),
            )
        };
        assemble_six_pass_lt_layers(
            flat,
            shadow,
            depth,
            near,
            far,
            fog_near,
            fog_far,
            tint_rgb_u32,
            out_c,
            out_s,
            out_d,
        )
        .ffi_count()
    })
}

/// Lift3D 시차 카드 깊이 틈 집계 FFI (`out_summary_u32_ptr`: `[crossings, gaps, max_gap]`).
///
/// # Safety
/// `out_summary_u32_ptr` 및 (`card_count > 0`일 때) `cards_u8_ptr`은 유효·정렬·비중첩 선형 메모리여야 한다.
#[no_mangle]
pub unsafe extern "C" fn wasm_scene3d_lift3d_count_card_depth_gaps(
    cards_u8_ptr: *const u8,
    card_count: u32,
    width: u32,
    height: u32,
    out_summary_u32_ptr: *mut u32,
) -> i32 {
    run_ffi(|| {
        if width == 0 || height == 0 || card_count > i32::MAX as u32 {
            return Err(FFI_ERR_INVALID_DIMENSIONS);
        }
        let w = width as usize;
        let h = height as usize;
        let c = card_count as usize;
        let face_count = cmul_u32(width, height)?;
        let total_len = cmul(c, face_count)?;
        check_regions(&[
            reg_r(cards_u8_ptr, total_len),
            reg_w(out_summary_u32_ptr, 3),
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료(`card_count == 0`이면 `total_len == 0`으로 빈 슬라이스).
        let (cards, summary) = unsafe { (ro(cards_u8_ptr, total_len), rw(out_summary_u32_ptr, 3)) };
        let out = count_lift3d_card_depth_gaps(cards, c, w, h).map_err(map_kernel_error)?;
        crate::scalar_clamp_sort::copy_slice_prefix(summary, &out);
        Ok(count_to_i32(out[1] as usize))
    })
}

/// Lift3D 인터리브 `f64` 정점 정규화·접지 FFI (`out_bounds_f64_ptr`: `[minX, 0, minZ, maxX, extentY*scale, maxZ]`).
///
/// # Safety
/// 모든 포인터는 지정 길이·정렬·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
pub unsafe extern "C" fn wasm_scene3d_lift3d_normalize_positions_f64(
    in_positions_ptr: *const f64,
    vertex_count: u32,
    target_height: f64,
    out_positions_ptr: *mut f64,
    out_bounds_f64_ptr: *mut f64,
) -> i32 {
    run_ffi(|| {
        if vertex_count == 0 {
            return Err(FFI_ERR_INVALID_DIMENSIONS);
        }
        if !target_height.is_finite() || target_height <= 0.0 {
            return Err(FFI_ERR_INVALID_PARAMETER);
        }
        let coord_len = cmul_u32(vertex_count, 3)?;
        check_regions(&[
            reg_r(in_positions_ptr, coord_len),
            reg_w(out_positions_ptr, coord_len),
            reg_w(out_bounds_f64_ptr, 6),
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (in_pos, out_pos, out_bounds) = unsafe {
            (
                ro(in_positions_ptr, coord_len),
                rw(out_positions_ptr, coord_len),
                rw(out_bounds_f64_ptr, 6),
            )
        };
        normalize_lift3d_positions_f64(in_pos, target_height, out_pos, out_bounds).ffi_count()
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::FFI_ERR_NULL_OR_ALIAS;

    #[test]
    fn ffi_lift3d_card_depth_gaps_validates_null_alias_and_counts() {
        let mut summary = [99u32; 3];
        // card_count == 0 + null cards_u8_ptr 허용
        let rc0 = unsafe {
            wasm_scene3d_lift3d_count_card_depth_gaps(
                core::ptr::null(),
                0,
                4,
                3,
                summary.as_mut_ptr(),
            )
        };
        assert_eq!(rc0, 0);
        assert_eq!(summary, [0, 0, 0]);

        let cards = [1u8, 0, 0, 0, 0, 1];
        let rc = unsafe {
            wasm_scene3d_lift3d_count_card_depth_gaps(cards.as_ptr(), 3, 2, 1, summary.as_mut_ptr())
        };
        assert_eq!(rc, 1);
        assert_eq!(summary, [1, 1, 2]);

        // 오류 경로 (0-mutation 검증)
        let saved = summary;
        assert_eq!(
            unsafe {
                wasm_scene3d_lift3d_count_card_depth_gaps(
                    cards.as_ptr(),
                    3,
                    0,
                    1,
                    summary.as_mut_ptr(),
                )
            },
            FFI_ERR_INVALID_DIMENSIONS
        );
        assert_eq!(
            unsafe {
                wasm_scene3d_lift3d_count_card_depth_gaps(
                    cards.as_ptr(),
                    (i32::MAX as u32) + 1,
                    1,
                    1,
                    summary.as_mut_ptr(),
                )
            },
            FFI_ERR_INVALID_DIMENSIONS
        );
        assert_eq!(
            unsafe {
                wasm_scene3d_lift3d_count_card_depth_gaps(
                    core::ptr::null(),
                    1,
                    2,
                    1,
                    summary.as_mut_ptr(),
                )
            },
            FFI_ERR_NULL_OR_ALIAS
        );
        assert_eq!(
            unsafe {
                wasm_scene3d_lift3d_count_card_depth_gaps(
                    cards.as_ptr(),
                    3,
                    2,
                    1,
                    core::ptr::null_mut(),
                )
            },
            FFI_ERR_NULL_OR_ALIAS
        );
        assert_eq!(
            unsafe {
                wasm_scene3d_lift3d_count_card_depth_gaps(
                    summary.as_ptr().cast::<u8>(),
                    1,
                    2,
                    1,
                    summary.as_mut_ptr(),
                )
            },
            FFI_ERR_NULL_OR_ALIAS
        );
        assert_eq!(summary, saved);
    }

    #[test]
    fn ffi_lift3d_normalize_positions_enforces_zero_mutation_and_errors() {
        let inp = [10.0f64, 4.0, 0.0, 14.0, 8.0, 2.0];
        let mut out = [7.0f64; 6];
        let mut bnd = [7.0f64; 6];
        let rc = unsafe {
            wasm_scene3d_lift3d_normalize_positions_f64(
                inp.as_ptr(),
                2,
                2.0,
                out.as_mut_ptr(),
                bnd.as_mut_ptr(),
            )
        };
        assert_eq!(rc, 2);
        assert_eq!(out, [-1.0, 0.0, -0.5, 1.0, 2.0, 0.5]);
        assert_eq!(bnd, [-1.0, 0.0, -0.5, 1.0, 2.0, 0.5]);

        let mut alias_buf = inp;
        let sentinel_out = [55.0f64; 6];
        let sentinel_bnd = [66.0f64; 6];
        out = sentinel_out;
        bnd = sentinel_bnd;
        assert_eq!(
            unsafe {
                wasm_scene3d_lift3d_normalize_positions_f64(
                    alias_buf.as_ptr(),
                    2,
                    2.0,
                    alias_buf.as_mut_ptr(),
                    bnd.as_mut_ptr(),
                )
            },
            FFI_ERR_NULL_OR_ALIAS
        );
        assert_eq!(
            unsafe {
                wasm_scene3d_lift3d_normalize_positions_f64(
                    inp.as_ptr(),
                    0,
                    2.0,
                    out.as_mut_ptr(),
                    bnd.as_mut_ptr(),
                )
            },
            FFI_ERR_INVALID_DIMENSIONS
        );
        assert_eq!(
            unsafe {
                wasm_scene3d_lift3d_normalize_positions_f64(
                    inp.as_ptr(),
                    2,
                    -1.0,
                    out.as_mut_ptr(),
                    bnd.as_mut_ptr(),
                )
            },
            FFI_ERR_INVALID_PARAMETER
        );
        let nan_in = [10.0f64, f64::NAN, 0.0, 14.0, 8.0, 2.0];
        assert_eq!(
            unsafe {
                wasm_scene3d_lift3d_normalize_positions_f64(
                    nan_in.as_ptr(),
                    2,
                    2.0,
                    out.as_mut_ptr(),
                    bnd.as_mut_ptr(),
                )
            },
            FFI_ERR_INVALID_PARAMETER
        );
        assert_eq!(out, sentinel_out);
        assert_eq!(bnd, sentinel_bnd);
    }
}
