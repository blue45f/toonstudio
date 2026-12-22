//! BVH 빌드 · Lift3D 리샘플/마스크/사각형 격자 · 6패스 LT 합성 C-ABI 선형 메모리 FFI 경계.
//!
//! `wasm_ffi_extended.rs`의 800줄 예산 보호를 위해 분리 유지한다.
//! 모든 포인터는 `reg_r`·`reg_w`·`check_alias`로 검증한 뒤에만 슬라이스로 변환한다.

use studio_wasm_ffi_core::count_to_i32;

use crate::lift3d_mask_and_grid::{
    refine_lift3d_mask_and_quads, resample_lift3d_box_grid, LIFT3D_MASK_FLAG_BUILD_QUADS,
};
use crate::lt_six_pass_compositor::assemble_six_pass_lt_layers;
use crate::pathtrace_sah_bvh::build_pathtrace_sah_bvh;
use crate::wasm_ffi::{check_alias, cmul, opt_rw, reg_r, reg_w, ro, run_ffi, rw};
use crate::map_kernel_error;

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
        let pos_len = cmul(vertex_count as usize, 3)?;
        let idx_len = index_count as usize;
        let tri_count = idx_len / 3;
        let max_nodes = if tri_count == 0 { 1 } else { cmul(tri_count, 2)? };
        let nb_len = cmul(max_nodes, 6)?;
        let nm_len = cmul(max_nodes, 2)?;
        check_alias(&[
            reg_r(positions_ptr, pos_len)?,
            reg_r(indices_ptr, idx_len)?,
            reg_w(out_node_bounds_ptr, nb_len)?,
            reg_w(out_node_meta_ptr, nm_len)?,
            reg_w(out_tri_index_ptr, tri_count)?,
            reg_w(out_summary_u32_ptr, 2)?,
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
        let (node_count, max_depth) = build_pathtrace_sah_bvh(positions, indices, nb, nm, ti)
            .map_err(map_kernel_error)?;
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
        let src_bytes = cmul(cmul(src_w as usize, src_h as usize)?, 4)?;
        let dst_px = cmul(dst_w as usize, dst_h as usize)?;
        let color_len = cmul(dst_px, 3)?;
        check_alias(&[
            reg_r(src_rgba_ptr, src_bytes)?,
            reg_w(out_color_ptr, color_len)?,
            reg_w(out_alpha_ptr, dst_px)?,
            reg_w(out_luminance_ptr, dst_px)?,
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
            src, src_w as usize, src_h as usize, dst_w as usize, dst_h as usize, oc, oa, ol,
        )
        .map(count_to_i32)
        .map_err(map_kernel_error)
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
        let px = cmul(w, h)?;
        let bounds_len = if out_bounds_u32_ptr.is_null() { 0 } else { 6 };
        let build_quads = (flags & LIFT3D_MASK_FLAG_BUILD_QUADS) != 0;
        let quads_len = if build_quads && !out_quads_ptr.is_null() {
            cmul(w.saturating_sub(1), h.saturating_sub(1))?
        } else {
            0
        };
        check_alias(&[
            reg_r(cells_in_ptr, px)?,
            reg_w(out_cells_ptr, px)?,
            reg_w(out_bounds_u32_ptr, bounds_len)?,
            reg_w(out_quads_ptr, quads_len)?,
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
            .map(count_to_i32)
            .map_err(map_kernel_error)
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
        let rgba_len = cmul(px, 4)?;
        check_alias(&[
            reg_r(flat_color_rgba_ptr, rgba_len)?,
            reg_r(shadow_rgba_ptr, rgba_len)?,
            reg_r(linear_depth_ptr, px)?,
            reg_w(out_color_rgba_ptr, rgba_len)?,
            reg_w(out_shadow_rgba_ptr, rgba_len)?,
            reg_w(out_depth_rgba_ptr, rgba_len)?,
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
            flat, shadow, depth, near, far, fog_near, fog_far, tint_rgb_u32, out_c, out_s, out_d,
        )
        .map(count_to_i32)
        .map_err(map_kernel_error)
    })
}
