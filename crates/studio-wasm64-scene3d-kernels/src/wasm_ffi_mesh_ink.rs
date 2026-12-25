//! SKP·스컬프트·Live Ink C-ABI 진입점.

use crate::wasm_ffi::{
    check_regions, cmul_const, cmul_u32, opt_ro, opt_rw, reg_r, reg_w, ro, run_ffi, rw, FfiCountExt,
};
use crate::{map_kernel_error, FFI_ERR_INVALID_PARAMETER};
use studio_wasm_ffi_core::count_to_i32;

use crate::live_ink_lt::{
    decode_three_rgba_depth_and_luma, extract_gbuffer_live_ink_u8, render_cel_and_screentone_rgba,
    LiveInkGbufferConfig, LtScreentonePattern, LtToneMode, LtToneRenderConfig,
};
use crate::mesh_sculpt_and_skp::{
    recompute_area_weighted_normals_f32, sculpt_deform_symmetric_f32, skp_dedup_oriented_triangles,
    weld_quantized_vertices_f32, SculptDeformMode, SculptDeformParams,
};

/// SKP 동일 방향 중복 삼각형 제거 FFI (`out_meta_ptr`: `[kept_index_count, removed_triangles, skipped]`).
///
/// # Safety
/// 모든 포인터는 지정 길이·정렬·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_scene3d_skp_dedup_oriented_triangles(
    positions_ptr: *const f32,
    normals_ptr: *const f32,
    uvs_ptr: *const f32,
    vertex_count: u32,
    indices_ptr: *const u32,
    index_count: u32,
    max_triangles: u32,
    out_indices_ptr: *mut u32,
    out_meta_ptr: *mut u32,
) -> i32 {
    run_ffi(|| {
        let pos_len = cmul_u32(vertex_count, 3)?;
        let uv_len = cmul_u32(vertex_count, 2)?;
        let i_cnt = index_count as usize;
        let meta_len = if out_meta_ptr.is_null() { 0 } else { 3 };
        check_regions(&[
            reg_r(positions_ptr, pos_len),
            reg_r(normals_ptr, pos_len),
            reg_r(uvs_ptr, uv_len),
            reg_r(indices_ptr, i_cnt),
            reg_w(out_indices_ptr, i_cnt),
            reg_w(out_meta_ptr, meta_len),
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (positions, normals, uvs, indices, out_indices, out_meta) = unsafe {
            (
                ro(positions_ptr, pos_len),
                ro(normals_ptr, pos_len),
                ro(uvs_ptr, uv_len),
                ro(indices_ptr, i_cnt),
                rw(out_indices_ptr, i_cnt),
                rw(out_meta_ptr, meta_len),
            )
        };
        let s = skp_dedup_oriented_triangles(
            positions,
            normals,
            uvs,
            indices,
            max_triangles as usize,
            out_indices,
        )
        .map_err(map_kernel_error)?;
        if out_meta.len() == 3 {
            out_meta[0] = s.kept_index_count as u32;
            out_meta[1] = s.removed_triangles as u32;
            out_meta[2] = u32::from(s.skipped);
        }
        Ok(count_to_i32(s.kept_index_count))
    })
}

/// 5모드 대칭 조형 브러시 정점 제자리 변형 FFI (`params_ptr`: 11×f32).
///
/// # Safety
/// 모든 포인터는 지정 길이·정렬·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_scene3d_sculpt_deform_symmetric_f32(
    positions_ptr: *mut f32,
    normals_ptr: *const f32,
    vertex_count: u32,
    csr_offsets_ptr: *const u32,
    csr_neighbors_ptr: *const u32,
    csr_neighbor_count: u32,
    mode: u32,
    symmetry_mask: u32,
    params_ptr: *const f32,
) -> i32 {
    run_ffi(|| {
        let sculpt_mode = SculptDeformMode::from_u32(mode).ok_or(FFI_ERR_INVALID_PARAMETER)?;
        let v_cnt = vertex_count as usize;
        let pos_len = cmul_u32(vertex_count, 3)?;
        let norm_len = if normals_ptr.is_null() { 0 } else { pos_len };
        let off_len = if csr_offsets_ptr.is_null() {
            0
        } else {
            v_cnt.saturating_add(1)
        };
        let nbr_len = if csr_neighbors_ptr.is_null() {
            0
        } else {
            csr_neighbor_count as usize
        };
        check_regions(&[
            reg_w(positions_ptr, pos_len),
            reg_r(normals_ptr, norm_len),
            reg_r(csr_offsets_ptr, off_len),
            reg_r(csr_neighbors_ptr, nbr_len),
            reg_r(params_ptr, 11),
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (positions, normals, offsets, neighbors, p) = unsafe {
            (
                rw(positions_ptr, pos_len),
                opt_ro(normals_ptr, norm_len),
                opt_ro(csr_offsets_ptr, off_len),
                opt_ro(csr_neighbors_ptr, nbr_len),
                ro(params_ptr, 11),
            )
        };
        let cfg = SculptDeformParams {
            mode: sculpt_mode,
            symmetry_mask,
            center: [p[0], p[1], p[2]],
            delta: [p[3], p[4], p[5]],
            brush_normal: [p[6], p[7], p[8]],
            radius: p[9],
            strength: p[10],
        };
        sculpt_deform_symmetric_f32(positions, normals, offsets, neighbors, &cfg).ffi_count()
    })
}

/// 면적 가중 정점 법선 재계산 FFI.
///
/// # Safety
/// 모든 포인터는 지정 길이·정렬·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
pub unsafe extern "C" fn wasm_scene3d_recompute_area_weighted_normals_f32(
    positions_ptr: *const f32,
    vertex_count: u32,
    indices_ptr: *const u32,
    index_count: u32,
    out_normals_ptr: *mut f32,
) -> i32 {
    run_ffi(|| {
        let pos_len = cmul_u32(vertex_count, 3)?;
        let i_cnt = index_count as usize;
        check_regions(&[
            reg_r(positions_ptr, pos_len),
            reg_r(indices_ptr, i_cnt),
            reg_w(out_normals_ptr, pos_len),
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (positions, indices, out_normals) = unsafe {
            (
                ro(positions_ptr, pos_len),
                ro(indices_ptr, i_cnt),
                rw(out_normals_ptr, pos_len),
            )
        };
        recompute_area_weighted_normals_f32(positions, indices, out_normals).ffi_count()
    })
}

/// 양자화 격자 정점 용접 FFI.
///
/// # Safety
/// 모든 포인터는 지정 길이·정렬·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_scene3d_weld_quantized_vertices_f32(
    positions_ptr: *const f32,
    vertex_count: u32,
    indices_ptr: *const u32,
    index_count: u32,
    epsilon: f32,
    out_positions_ptr: *mut f32,
    out_indices_ptr: *mut u32,
    out_remap_ptr: *mut u32,
) -> i32 {
    run_ffi(|| {
        let v_cnt = vertex_count as usize;
        let i_cnt = index_count as usize;
        let pos_len = cmul_u32(vertex_count, 3)?;
        let remap_len = if out_remap_ptr.is_null() { 0 } else { v_cnt };
        check_regions(&[
            reg_r(positions_ptr, pos_len),
            reg_r(indices_ptr, i_cnt),
            reg_w(out_positions_ptr, pos_len),
            reg_w(out_indices_ptr, i_cnt),
            reg_w(out_remap_ptr, remap_len),
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (positions, indices, out_pos, out_idx, out_remap) = unsafe {
            (
                ro(positions_ptr, pos_len),
                ro(indices_ptr, i_cnt),
                rw(out_positions_ptr, pos_len),
                rw(out_indices_ptr, i_cnt),
                opt_rw(out_remap_ptr, remap_len),
            )
        };
        weld_quantized_vertices_f32(positions, indices, epsilon, out_pos, out_idx, out_remap)
            .ffi_count()
    })
}

/// Three `RGBADepthPacking` + Rec.709 휘도 단일 패스 디코드 FFI.
///
/// # Safety
/// 모든 비-null 포인터는 지정 크기·정렬·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_scene3d_decode_three_rgba_depth_and_luma(
    width: u32,
    height: u32,
    depth_rgba_ptr: *const u8,
    color_rgba_ptr: *const u8,
    flip_flags: u32,
    out_depth_ptr: *mut f32,
    out_luma_ptr: *mut f32,
) -> i32 {
    run_ffi(|| {
        let pixels = cmul_u32(width, height)?;
        let rgba_bytes = cmul_const(pixels, 4)?;
        let d_in = if depth_rgba_ptr.is_null() {
            0
        } else {
            rgba_bytes
        };
        let c_in = if color_rgba_ptr.is_null() {
            0
        } else {
            rgba_bytes
        };
        let d_out = if out_depth_ptr.is_null() { 0 } else { pixels };
        let l_out = if out_luma_ptr.is_null() { 0 } else { pixels };
        check_regions(&[
            reg_r(depth_rgba_ptr, d_in),
            reg_r(color_rgba_ptr, c_in),
            reg_w(out_depth_ptr, d_out),
            reg_w(out_luma_ptr, l_out),
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (depth_rgba, color_rgba, out_depth, out_luma) = unsafe {
            (
                opt_ro(depth_rgba_ptr, d_in),
                opt_ro(color_rgba_ptr, c_in),
                opt_rw(out_depth_ptr, d_out),
                opt_rw(out_luma_ptr, l_out),
            )
        };
        decode_three_rgba_depth_and_luma(
            width as usize,
            height as usize,
            depth_rgba,
            color_rgba,
            flip_flags,
            out_depth,
            out_luma,
        )
        .ffi_count()
    })
}

/// G-Buffer Live Ink 선화 응답(`u8`) 추출 FFI (`params_ptr`: 7×f32).
///
/// # Safety
/// 모든 포인터는 지정 길이·정렬·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_scene3d_extract_gbuffer_live_ink_u8(
    width: u32,
    height: u32,
    depth_ptr: *const f32,
    normal_rgba_ptr: *const u8,
    luma_ptr: *const f32,
    params_ptr: *const f32,
    flags: u32,
    out_ink_ptr: *mut u8,
) -> i32 {
    run_ffi(|| {
        let pixels = cmul_u32(width, height)?;
        let rgba_bytes = cmul_const(pixels, 4)?;
        let luma_len = if luma_ptr.is_null() { 0 } else { pixels };
        check_regions(&[
            reg_r(depth_ptr, pixels),
            reg_r(normal_rgba_ptr, rgba_bytes),
            reg_r(luma_ptr, luma_len),
            reg_r(params_ptr, 7),
            reg_w(out_ink_ptr, pixels),
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (depth, normal_rgba, luma, p, out_ink) = unsafe {
            (
                ro(depth_ptr, pixels),
                ro(normal_rgba_ptr, rgba_bytes),
                opt_ro(luma_ptr, luma_len),
                ro(params_ptr, 7),
                rw(out_ink_ptr, pixels),
            )
        };
        let cfg = LiveInkGbufferConfig {
            depth_threshold: p[0],
            depth_softness: p[1],
            crease_cos: p[2],
            line_strength: p[3],
            near_width_px: p[4],
            far_width_px: p[5],
            luma_weight: p[6],
            hidden_line_removal: (flags & 1) != 0,
        };
        extract_gbuffer_live_ink_u8(
            width as usize,
            height as usize,
            depth,
            normal_rgba,
            luma,
            &cfg,
            out_ink,
        )
        .ffi_count()
    })
}

/// 채도 보존 셀 양자화 및 안티에일리어싱 회전 망점 RGBA 렌더 FFI (`params_ptr`: 5×f32).
///
/// # Safety
/// 모든 포인터는 지정 길이·정렬·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_scene3d_render_cel_and_screentone_rgba(
    width: u32,
    height: u32,
    color_rgba_ptr: *const u8,
    luma_ptr: *const f32,
    mode: u32,
    pattern: u32,
    levels: u32,
    window_x: u32,
    window_y: u32,
    params_ptr: *const f32,
    out_rgba_ptr: *mut u8,
) -> i32 {
    run_ffi(|| {
        let tone_mode = LtToneMode::from_u32(mode).ok_or(FFI_ERR_INVALID_PARAMETER)?;
        let pat = LtScreentonePattern::from_u32(pattern).ok_or(FFI_ERR_INVALID_PARAMETER)?;
        let pixels = cmul_u32(width, height)?;
        let rgba_bytes = cmul_const(pixels, 4)?;
        check_regions(&[
            reg_r(color_rgba_ptr, rgba_bytes),
            reg_r(luma_ptr, pixels),
            reg_r(params_ptr, 5),
            reg_w(out_rgba_ptr, rgba_bytes),
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (color_rgba, luma, p, out_rgba) = unsafe {
            (
                ro(color_rgba_ptr, rgba_bytes),
                ro(luma_ptr, pixels),
                ro(params_ptr, 5),
                rw(out_rgba_ptr, rgba_bytes),
            )
        };
        let cfg = LtToneRenderConfig {
            mode: tone_mode,
            pattern: pat,
            levels,
            opacity: p[0],
            frequency: p[1],
            angle_degrees: p[2],
            wave_amount: p[3],
            ink_strength: p[4],
            window_x,
            window_y,
        };
        render_cel_and_screentone_rgba(
            width as usize,
            height as usize,
            color_rgba,
            luma,
            &cfg,
            out_rgba,
        )
        .ffi_count()
    })
}
