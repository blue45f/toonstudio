//! 확장 3D 커널 C-ABI 선형 메모리 FFI 경계 (`wasm64` `i64` 및 `wasm32` `i32` 공용).
//!
//! - 정본 LT 5종 + WebGPU 리드백 정규화
//! - OpenSKP 토폴로지 분석 + 프리미티브 병합
//! - Hybrid 8브러시 스컬프트 + CSR 인접 구축
//! - 배치 Two-Bone IK + 반각 Slerp 트위스트·4분절 시선 분배
//!
//! 모든 포인터는 `reg_r`·`reg_w`·`check_alias`로 검증한 뒤에만 슬라이스로 변환한다.

use studio_wasm_ffi_core::count_to_i32;

use crate::lift3d_depth_and_symmetry::{
    apply_lift3d_symmetry_heights_f64, build_lift3d_depth_field_f64,
    find_lift3d_symmetry_axis_and_apply_f64, Lift3dDepthConfig, Lift3dDepthProfile,
    LIFT3D_DEFAULT_CONFIDENT_SCORE, LIFT3D_FLAG_INVERT_RELIEF, LIFT3D_FLAG_PIN_RIM,
    LIFT3D_FLAG_REQUIRE_CONFIDENT, LIFT3D_FLAG_RUN_APPLY_SYMMETRY, LIFT3D_FLAG_RUN_DEPTH,
    LIFT3D_FLAG_RUN_FIND_SYMMETRY, LIFT3D_PARAMS_LEN, LIFT3D_SUMMARY_LEN,
};
use crate::lt_canonical_stages::{
    build_lt_outline_proximity, extract_lt_depth_edge_channels, extract_lt_normal_edges,
    normalize_webgpu_rgba_readback, stroke_lt_line_response, LT_DEPTH_FLAG_INCLUDE_CREASES,
    LT_DEPTH_FLAG_ORTHO_OFFSET, LT_STROKE_FLAG_DIAGONAL_MIDPOINTS, READBACK_FLAG_FLIP_Y,
    READBACK_FLAG_ZERO_TRANSPARENT_RGB,
};
use crate::lt_fused_pipeline::{
    render_lt_fused_line_responses, LtFusedLineConfig, LT_FUSED_PARAMS_LEN,
};
use crate::pose_ik_kinematics::{
    distribute_quat_twist_and_gaze_f32, solve_batch_two_bone_ik_f32, GAZE_IN_STRIDE,
    GAZE_OUT_STRIDE, IK_LIMB_IN_STRIDE, IK_LIMB_OUT_STRIDE, TWIST_IN_STRIDE, TWIST_OUT_STRIDE,
};
use crate::skp_topology_and_hybrid_sculpt::{
    analyze_skp_mesh_topology, build_sculpt_csr_adjacency, hybrid_sculpt_deform_f32,
    merge_skp_indexed_primitives, HybridSculptBrushKind, HybridSculptParams,
    HYBRID_SCULPT_FLAG_HAS_DIRECTION, SCULPT_CSR_FLAG_DEDUP_SORTED,
};
use crate::wasm_ffi::{check_alias, cmul, opt_ro, opt_rw, reg_r, reg_w, ro, run_ffi, rw};
use crate::{
    map_kernel_error, FFI_ERR_INVALID_PARAMETER, SCENE3D_KERNELS_EXT_CAPABILITIES,
};

/// 확장 3D 커널 기능 비트마스크(`0x1F`)를 반환한다.
#[no_mangle]
pub extern "C" fn wasm_scene3d_kernels_ext_capabilities() -> u32 {
    SCENE3D_KERNELS_EXT_CAPABILITIES
}

/// 정본 LT 깊이 윤곽/굴곡/차폐 3채널 추출 FFI.
///
/// # Safety
/// 모든 비-null 포인터는 지정 길이·정렬·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_scene3d_extract_lt_depth_edge_channels(
    width: u32,
    height: u32,
    depth_ptr: *const f32,
    ortho_offset: f32,
    flags: u32,
    out_contour_ptr: *mut u8,
    out_crease_ptr: *mut u8,
    out_occluded_ptr: *mut u8,
) -> i32 {
    run_ffi(|| {
        let px = cmul(width as usize, height as usize)?;
        let cr_len = if out_crease_ptr.is_null() { 0 } else { px };
        let occ_len = if out_occluded_ptr.is_null() { 0 } else { px };
        check_alias(&[
            reg_r(depth_ptr, px)?,
            reg_w(out_contour_ptr, px)?,
            reg_w(out_crease_ptr, cr_len)?,
            reg_w(out_occluded_ptr, occ_len)?,
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (depth, out_c, out_cr, out_occ) = unsafe {
            (
                ro(depth_ptr, px),
                rw(out_contour_ptr, px),
                opt_rw(out_crease_ptr, cr_len),
                opt_rw(out_occluded_ptr, occ_len),
            )
        };
        let ortho = if (flags & LT_DEPTH_FLAG_ORTHO_OFFSET) != 0 {
            Some(f64::from(ortho_offset))
        } else {
            None
        };
        let include_creases = (flags & LT_DEPTH_FLAG_INCLUDE_CREASES) != 0;
        extract_lt_depth_edge_channels(
            width as usize,
            height as usize,
            depth,
            ortho,
            include_creases,
            out_c,
            out_cr,
            out_occ,
        )
        .map(count_to_i32)
        .map_err(map_kernel_error)
    })
}

/// 정본 LT 법선 크리즈 추출 FFI.
///
/// # Safety
/// 모든 포인터는 지정 길이·정렬·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_scene3d_extract_lt_normal_edges(
    width: u32,
    height: u32,
    normal_rgba_ptr: *const u8,
    depth_ptr: *const f32,
    ortho_offset: f32,
    flags: u32,
    crease_angle_degrees: f32,
    out_edges_ptr: *mut u8,
) -> i32 {
    run_ffi(|| {
        let px = cmul(width as usize, height as usize)?;
        let rgba_len = cmul(px, 4)?;
        check_alias(&[
            reg_r(normal_rgba_ptr, rgba_len)?,
            reg_r(depth_ptr, px)?,
            reg_w(out_edges_ptr, px)?,
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (normal_rgba, depth, out_edges) = unsafe {
            (
                ro(normal_rgba_ptr, rgba_len),
                ro(depth_ptr, px),
                rw(out_edges_ptr, px),
            )
        };
        let ortho = if (flags & LT_DEPTH_FLAG_ORTHO_OFFSET) != 0 {
            Some(f64::from(ortho_offset))
        } else {
            None
        };
        extract_lt_normal_edges(
            width as usize,
            height as usize,
            normal_rgba,
            depth,
            ortho,
            f64::from(crease_angle_degrees),
            out_edges,
        )
        .map(count_to_i32)
        .map_err(map_kernel_error)
    })
}

/// 정본 LT 내부선 억제용 윤곽 근접도 확산 FFI.
///
/// # Safety
/// 입출력 포인터는 지정 길이·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
pub unsafe extern "C" fn wasm_scene3d_build_lt_outline_proximity(
    evidence_ptr: *const u8,
    width: u32,
    height: u32,
    out_proximity_ptr: *mut u8,
) -> i32 {
    run_ffi(|| {
        let px = cmul(width as usize, height as usize)?;
        check_alias(&[reg_r(evidence_ptr, px)?, reg_w(out_proximity_ptr, px)?])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (evidence, out_prox) = unsafe { (ro(evidence_ptr, px), rw(out_proximity_ptr, px)) };
        build_lt_outline_proximity(evidence, width as usize, height as usize, out_prox)
            .map(count_to_i32)
            .map_err(map_kernel_error)
    })
}

/// 정본 LT 연속/가변 선폭 스탬프 FFI (`variable_widths_ptr`가 null이면 고정 `width_px`).
///
/// # Safety
/// 모든 비-null 포인터는 지정 길이·정렬·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_scene3d_stroke_lt_line_response(
    response_ptr: *const u8,
    width: u32,
    height: u32,
    width_px: f32,
    variable_widths_ptr: *const f32,
    flags: u32,
    out_stroked_ptr: *mut u8,
) -> i32 {
    run_ffi(|| {
        let px = cmul(width as usize, height as usize)?;
        let vw_len = if variable_widths_ptr.is_null() { 0 } else { px };
        check_alias(&[
            reg_r(response_ptr, px)?,
            reg_r(variable_widths_ptr, vw_len)?,
            reg_w(out_stroked_ptr, px)?,
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (response, var_widths, out_stroked) = unsafe {
            (
                ro(response_ptr, px),
                opt_ro(variable_widths_ptr, vw_len),
                rw(out_stroked_ptr, px),
            )
        };
        let midpoints = (flags & LT_STROKE_FLAG_DIAGONAL_MIDPOINTS) != 0;
        stroke_lt_line_response(
            response,
            width as usize,
            height as usize,
            f64::from(width_px),
            var_widths,
            midpoints,
            out_stroked,
        )
        .map(count_to_i32)
        .map_err(map_kernel_error)
    })
}

/// WebGPU 256B 행 정렬 RGBA 리드백 정규화 FFI.
///
/// # Safety
/// 입출력 포인터는 지정 크기·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_scene3d_normalize_webgpu_rgba_readback(
    width: u32,
    height: u32,
    src_rgba_ptr: *const u8,
    src_byte_len: u32,
    row_stride_bytes: u32,
    flags: u32,
    out_rgba_ptr: *mut u8,
) -> i32 {
    run_ffi(|| {
        let px = cmul(width as usize, height as usize)?;
        let out_bytes = cmul(px, 4)?;
        let src_len = src_byte_len as usize;
        check_alias(&[
            reg_r(src_rgba_ptr, src_len)?,
            reg_w(out_rgba_ptr, out_bytes)?,
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (src, dst) = unsafe { (ro(src_rgba_ptr, src_len), rw(out_rgba_ptr, out_bytes)) };
        let flip_y = (flags & READBACK_FLAG_FLIP_Y) != 0;
        let zero_rgb = (flags & READBACK_FLAG_ZERO_TRANSPARENT_RGB) != 0;
        normalize_webgpu_rgba_readback(
            width as usize,
            height as usize,
            src,
            row_stride_bytes as usize,
            flip_y,
            zero_rgb,
            dst,
        )
        .map(count_to_i32)
        .map_err(map_kernel_error)
    })
}

/// OpenSKP 메시 토폴로지·무결성 분석 FFI (`out_counts_ptr`: 9×u32, `out_bounds_ptr`: 6×f32).
///
/// # Safety
/// 모든 포인터는 지정 길이·정렬·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_scene3d_analyze_skp_mesh_topology(
    positions_ptr: *const f32,
    vertex_count: u32,
    indices_ptr: *const u32,
    index_count: u32,
    orientation_triangle_budget: u32,
    out_counts_ptr: *mut u32,
    out_bounds_ptr: *mut f32,
) -> i32 {
    run_ffi(|| {
        let pos_len = cmul(vertex_count as usize, 3)?;
        let idx_len = index_count as usize;
        check_alias(&[
            reg_r(positions_ptr, pos_len)?,
            reg_r(indices_ptr, idx_len)?,
            reg_w(out_counts_ptr, 9)?,
            reg_w(out_bounds_ptr, 6)?,
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (positions, indices, out_counts, out_bounds) = unsafe {
            (
                ro(positions_ptr, pos_len),
                ro(indices_ptr, idx_len),
                rw(out_counts_ptr, 9),
                rw(out_bounds_ptr, 6),
            )
        };
        let s = analyze_skp_mesh_topology(
            positions,
            indices,
            orientation_triangle_budget as usize,
        )
        .map_err(map_kernel_error)?;
        out_counts[0] = s.vertex_count;
        out_counts[1] = s.triangle_count;
        out_counts[2] = s.degenerate_triangles;
        out_counts[3] = s.shared_edges;
        out_counts[4] = s.conflicting_edges;
        out_counts[5] = s.non_manifold_edges;
        out_counts[6] = s.coplanar_z_fighting_pairs;
        out_counts[7] = u32::from(s.orientation_checked);
        out_counts[8] = u32::from(s.has_non_finite);
        out_bounds[0] = s.bounds_min[0];
        out_bounds[1] = s.bounds_min[1];
        out_bounds[2] = s.bounds_min[2];
        out_bounds[3] = s.bounds_max[0];
        out_bounds[4] = s.bounds_max[1];
        out_bounds[5] = s.bounds_max[2];
        Ok(count_to_i32(s.triangle_count as usize))
    })
}

/// 다중 OpenSKP 인덱스 프리미티브 단일 패스 병합 FFI (`out_meta_ptr`: 2×u32).
///
/// # Safety
/// 모든 포인터는 지정 길이·정렬·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_scene3d_merge_skp_indexed_primitives(
    prim_vertex_counts_ptr: *const u32,
    prim_index_counts_ptr: *const u32,
    prim_count: u32,
    in_positions_ptr: *const f32,
    in_normals_ptr: *const f32,
    in_uvs_ptr: *const f32,
    total_vertices: u32,
    in_indices_ptr: *const u32,
    total_indices: u32,
    out_positions_ptr: *mut f32,
    out_normals_ptr: *mut f32,
    out_uvs_ptr: *mut f32,
    out_indices_ptr: *mut u32,
    out_meta_ptr: *mut u32,
) -> i32 {
    run_ffi(|| {
        let p_cnt = prim_count as usize;
        let pos_len = cmul(total_vertices as usize, 3)?;
        let uv_len = cmul(total_vertices as usize, 2)?;
        let idx_len = total_indices as usize;
        let meta_len = if out_meta_ptr.is_null() { 0 } else { 2 };
        check_alias(&[
            reg_r(prim_vertex_counts_ptr, p_cnt)?,
            reg_r(prim_index_counts_ptr, p_cnt)?,
            reg_r(in_positions_ptr, pos_len)?,
            reg_r(in_normals_ptr, pos_len)?,
            reg_r(in_uvs_ptr, uv_len)?,
            reg_r(in_indices_ptr, idx_len)?,
            reg_w(out_positions_ptr, pos_len)?,
            reg_w(out_normals_ptr, pos_len)?,
            reg_w(out_uvs_ptr, uv_len)?,
            reg_w(out_indices_ptr, idx_len)?,
            reg_w(out_meta_ptr, meta_len)?,
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (pvc, pic, ip, inrm, iuv, ii, op, onrm, ouv, oi, meta) = unsafe {
            (
                ro(prim_vertex_counts_ptr, p_cnt),
                ro(prim_index_counts_ptr, p_cnt),
                ro(in_positions_ptr, pos_len),
                ro(in_normals_ptr, pos_len),
                ro(in_uvs_ptr, uv_len),
                ro(in_indices_ptr, idx_len),
                rw(out_positions_ptr, pos_len),
                rw(out_normals_ptr, pos_len),
                rw(out_uvs_ptr, uv_len),
                rw(out_indices_ptr, idx_len),
                rw(out_meta_ptr, meta_len),
            )
        };
        let (verts, idxs) = merge_skp_indexed_primitives(
            pvc, pic, ip, inrm, iuv, ii, op, onrm, ouv, oi,
        )
        .map_err(map_kernel_error)?;
        if meta.len() == 2 {
            meta[0] = verts as u32;
            meta[1] = idxs as u32;
        }
        Ok(count_to_i32(idxs))
    })
}

/// 스컬프트 정점 인접 CSR 구축 FFI.
///
/// # Safety
/// 모든 포인터는 지정 길이·정렬·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
pub unsafe extern "C" fn wasm_scene3d_build_sculpt_csr_adjacency(
    indices_ptr: *const u32,
    index_count: u32,
    vertex_count: u32,
    flags: u32,
    out_offsets_ptr: *mut u32,
    out_neighbors_ptr: *mut u32,
    max_neighbors: u32,
) -> i32 {
    run_ffi(|| {
        let i_cnt = index_count as usize;
        let v_cnt = vertex_count as usize;
        let off_len = v_cnt.checked_add(1).ok_or(FFI_ERR_INVALID_PARAMETER)?;
        let max_nbr = max_neighbors as usize;
        check_alias(&[
            reg_r(indices_ptr, i_cnt)?,
            reg_w(out_offsets_ptr, off_len)?,
            reg_w(out_neighbors_ptr, max_nbr)?,
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (indices, out_off, out_nbr) = unsafe {
            (
                ro(indices_ptr, i_cnt),
                rw(out_offsets_ptr, off_len),
                rw(out_neighbors_ptr, max_nbr),
            )
        };
        let dedup_sorted = (flags & SCULPT_CSR_FLAG_DEDUP_SORTED) != 0;
        build_sculpt_csr_adjacency(indices, v_cnt, dedup_sorted, out_off, out_nbr)
            .map(count_to_i32)
            .map_err(map_kernel_error)
    })
}

/// Hybrid DCC 8브러시 스컬프트 제자리 변형 FFI (`params_ptr`: 8×f32).
///
/// # Safety
/// 모든 비-null 포인터는 지정 길이·정렬·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_scene3d_hybrid_sculpt_deform_f32(
    positions_ptr: *mut f32,
    vertex_count: u32,
    indices_ptr: *const u32,
    index_count: u32,
    normals_ptr: *const f32,
    mask_ptr: *const f32,
    csr_offsets_ptr: *const u32,
    csr_neighbors_ptr: *const u32,
    csr_neighbor_count: u32,
    brush_kind: u32,
    symmetry_mask: u32,
    flags: u32,
    params_ptr: *const f32,
) -> i32 {
    run_ffi(|| {
        let brush =
            HybridSculptBrushKind::from_u32(brush_kind).ok_or(FFI_ERR_INVALID_PARAMETER)?;
        let v_cnt = vertex_count as usize;
        let pos_len = cmul(v_cnt, 3)?;
        let idx_len = if indices_ptr.is_null() { 0 } else { index_count as usize };
        let nrm_len = if normals_ptr.is_null() { 0 } else { pos_len };
        let msk_len = if mask_ptr.is_null() { 0 } else { v_cnt };
        let off_len = if csr_offsets_ptr.is_null() { 0 } else { v_cnt.saturating_add(1) };
        let nbr_len = if csr_neighbors_ptr.is_null() { 0 } else { csr_neighbor_count as usize };
        check_alias(&[
            reg_w(positions_ptr, pos_len)?,
            reg_r(indices_ptr, idx_len)?,
            reg_r(normals_ptr, nrm_len)?,
            reg_r(mask_ptr, msk_len)?,
            reg_r(csr_offsets_ptr, off_len)?,
            reg_r(csr_neighbors_ptr, nbr_len)?,
            reg_r(params_ptr, 8)?,
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (pos, idx, nrm, msk, off, nbr, p) = unsafe {
            (
                rw(positions_ptr, pos_len),
                opt_ro(indices_ptr, idx_len),
                opt_ro(normals_ptr, nrm_len),
                opt_ro(mask_ptr, msk_len),
                opt_ro(csr_offsets_ptr, off_len),
                opt_ro(csr_neighbors_ptr, nbr_len),
                ro(params_ptr, 8),
            )
        };
        let direction = if (flags & HYBRID_SCULPT_FLAG_HAS_DIRECTION) != 0 {
            Some([p[3], p[4], p[5]])
        } else {
            None
        };
        let cfg = HybridSculptParams {
            brush,
            symmetry_mask,
            center: [p[0], p[1], p[2]],
            direction,
            radius: p[6],
            strength: p[7],
        };
        hybrid_sculpt_deform_f32(pos, idx, nrm, msk, off, nbr, &cfg)
            .map(count_to_i32)
            .map_err(map_kernel_error)
    })
}

/// 배치 Two-Bone 해석적 IK FFI (`limbs_in_ptr`: 16×N f32, `limbs_out_ptr`: 18×N f32).
///
/// # Safety
/// 입출력 포인터는 지정 길이·정렬·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
pub unsafe extern "C" fn wasm_scene3d_solve_batch_two_bone_ik_f32(
    limbs_in_ptr: *const f32,
    limb_count: u32,
    limbs_out_ptr: *mut f32,
) -> i32 {
    run_ffi(|| {
        let n = limb_count as usize;
        let in_len = cmul(n, IK_LIMB_IN_STRIDE)?;
        let out_len = cmul(n, IK_LIMB_OUT_STRIDE)?;
        check_alias(&[reg_r(limbs_in_ptr, in_len)?, reg_w(limbs_out_ptr, out_len)?])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (inp, out) = unsafe { (ro(limbs_in_ptr, in_len), rw(limbs_out_ptr, out_len)) };
        solve_batch_two_bone_ik_f32(inp, out)
            .map(count_to_i32)
            .map_err(map_kernel_error)
    })
}

/// 배치 반각 Slerp 트위스트 및 4분절 시선(LookAt) 분배 FFI.
///
/// # Safety
/// 모든 비-null 포인터는 지정 길이·정렬·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
pub unsafe extern "C" fn wasm_scene3d_distribute_quat_twist_and_gaze_f32(
    twist_in_ptr: *const f32,
    twist_count: u32,
    out_twist_ptr: *mut f32,
    gaze_in_ptr: *const f32,
    gaze_count: u32,
    out_gaze_ptr: *mut f32,
) -> i32 {
    run_ffi(|| {
        let t_in_len = if twist_in_ptr.is_null() {
            0
        } else {
            cmul(twist_count as usize, TWIST_IN_STRIDE)?
        };
        let t_out_len = if out_twist_ptr.is_null() {
            0
        } else {
            cmul(twist_count as usize, TWIST_OUT_STRIDE)?
        };
        let g_in_len = if gaze_in_ptr.is_null() {
            0
        } else {
            cmul(gaze_count as usize, GAZE_IN_STRIDE)?
        };
        let g_out_len = if out_gaze_ptr.is_null() {
            0
        } else {
            cmul(gaze_count as usize, GAZE_OUT_STRIDE)?
        };
        check_alias(&[
            reg_r(twist_in_ptr, t_in_len)?,
            reg_w(out_twist_ptr, t_out_len)?,
            reg_r(gaze_in_ptr, g_in_len)?,
            reg_w(out_gaze_ptr, g_out_len)?,
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (t_in, t_out, g_in, g_out) = unsafe {
            (
                opt_ro(twist_in_ptr, t_in_len),
                opt_rw(out_twist_ptr, t_out_len),
                opt_ro(gaze_in_ptr, g_in_len),
                opt_rw(out_gaze_ptr, g_out_len),
            )
        };
        distribute_quat_twist_and_gaze_f32(t_in, t_out, g_in, g_out)
            .map(count_to_i32)
            .map_err(map_kernel_error)
    })
}

/// 단일 호출 Zero-Copy 융합 정본 LT 선 반응(주선 + 선택적 재질선) FFI (`params_f64_ptr`: 15×f64).
///
/// # Safety
/// 모든 비-null 포인터는 지정 길이·정렬·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn studio_scene3d_lt_fused_line_responses(
    width: u32,
    height: u32,
    full_width: u32,
    full_height: u32,
    rgba_ptr: *const u8,
    luminance_ptr: *const f32,
    depth_ptr: *const f32,
    normal_rgba_ptr: *const u8,
    outline_widths_ptr: *const f32,
    params_f64_ptr: *const f64,
    flags: u32,
    out_main_ptr: *mut u8,
    out_texture_ptr: *mut u8,
) -> i32 {
    run_ffi(|| {
        let px = cmul(width as usize, height as usize)?;
        let rgba_len = cmul(px, 4)?;
        let depth_len = if depth_ptr.is_null() { 0 } else { px };
        let normal_len = if normal_rgba_ptr.is_null() { 0 } else { rgba_len };
        let ow_len = if outline_widths_ptr.is_null() { 0 } else { px };
        let tex_len = if out_texture_ptr.is_null() { 0 } else { px };
        check_alias(&[
            reg_r(rgba_ptr, rgba_len)?,
            reg_r(luminance_ptr, px)?,
            reg_r(depth_ptr, depth_len)?,
            reg_r(normal_rgba_ptr, normal_len)?,
            reg_r(outline_widths_ptr, ow_len)?,
            reg_r(params_f64_ptr, LT_FUSED_PARAMS_LEN)?,
            reg_w(out_main_ptr, px)?,
            reg_w(out_texture_ptr, tex_len)?,
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (rgba, lum, depth, normal_rgba, outline_widths, params, out_main, out_tex) = unsafe {
            (
                ro(rgba_ptr, rgba_len),
                ro(luminance_ptr, px),
                opt_ro(depth_ptr, depth_len),
                opt_ro(normal_rgba_ptr, normal_len),
                opt_ro(outline_widths_ptr, ow_len),
                ro(params_f64_ptr, LT_FUSED_PARAMS_LEN),
                rw(out_main_ptr, px),
                opt_rw(out_texture_ptr, tex_len),
            )
        };
        let cfg = LtFusedLineConfig::from_ffi_params(
            full_width as usize,
            full_height as usize,
            params,
            flags,
        )
        .map_err(map_kernel_error)?;
        render_lt_fused_line_responses(
            width as usize,
            height as usize,
            rgba,
            lum,
            depth,
            normal_rgba,
            outline_widths,
            &cfg,
            out_main,
            out_tex,
        )
        .map(count_to_i32)
        .map_err(map_kernel_error)
    })
}

/// Lift3D 단일 호출 Zero-Copy 깊이장·챔퍼·평활화·대칭 FFI (`params`: 5×f64, `out_summary`: 6×f64).
///
/// # Safety
/// 모든 비-null 포인터는 지정 길이·정렬·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_scene3d_lift3d_build_depth_and_symmetry(
    width: u32,
    height: u32,
    cells_ptr: *const u8,
    luminance_ptr: *const f64,
    in_heights_ptr: *const f64,
    profile_code: u32,
    smoothing: u32,
    flags: u32,
    params_f64_ptr: *const f64,
    out_heights_ptr: *mut f64,
    out_summary_ptr: *mut f64,
) -> i32 {
    run_ffi(|| {
        let run_depth = (flags & LIFT3D_FLAG_RUN_DEPTH) != 0;
        let run_find = (flags & LIFT3D_FLAG_RUN_FIND_SYMMETRY) != 0;
        let run_apply = (flags & LIFT3D_FLAG_RUN_APPLY_SYMMETRY) != 0;
        if !run_depth && !run_find && !run_apply {
            return Err(FFI_ERR_INVALID_PARAMETER);
        }
        let profile = Lift3dDepthProfile::from_u32(profile_code).ok_or(FFI_ERR_INVALID_PARAMETER)?;
        let px = cmul(width as usize, height as usize)?;
        let lum_len = if luminance_ptr.is_null() { 0 } else { px };
        let in_h_len = if in_heights_ptr.is_null() { 0 } else { px };
        let out_h_len = if run_depth || run_apply { px } else { 0 };
        check_alias(&[
            reg_r(cells_ptr, px)?, reg_r(luminance_ptr, lum_len)?, reg_r(in_heights_ptr, in_h_len)?,
            reg_r(params_f64_ptr, LIFT3D_PARAMS_LEN)?, reg_w(out_heights_ptr, out_h_len)?,
            reg_w(out_summary_ptr, LIFT3D_SUMMARY_LEN)?,
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (cells, lum, in_h, params, mut out_h, out_sum) = unsafe {
            (
                ro(cells_ptr, px), opt_ro(luminance_ptr, lum_len), opt_ro(in_heights_ptr, in_h_len),
                ro(params_f64_ptr, LIFT3D_PARAMS_LEN), opt_rw(out_heights_ptr, out_h_len),
                rw(out_summary_ptr, LIFT3D_SUMMARY_LEN),
            )
        };
        out_sum.fill(0.0);
        let (w, h) = (width as usize, height as usize);
        if run_depth {
            let cfg = Lift3dDepthConfig {
                profile, relief_gamma: params[0], invert_relief: (flags & LIFT3D_FLAG_INVERT_RELIEF) != 0,
                edge_taper: params[1], smoothing, pin_rim: (flags & LIFT3D_FLAG_PIN_RIM) != 0,
            };
            let dst = out_h.as_deref_mut().ok_or(FFI_ERR_INVALID_PARAMETER)?;
            out_sum[0] = build_lift3d_depth_field_f64(cells, lum, w, h, &cfg, dst).map_err(map_kernel_error)?;
        }
        let thresh = if params[4] > 0.0 && params[4].is_finite() { params[4] } else { LIFT3D_DEFAULT_CONFIDENT_SCORE };
        let src = if run_depth { None } else { in_h };
        if run_find {
            let dst = if run_apply { out_h.as_deref_mut() } else { None };
            let sym = find_lift3d_symmetry_axis_and_apply_f64(
                cells, w, h, src, dst, params[2], thresh, (flags & LIFT3D_FLAG_REQUIRE_CONFIDENT) != 0,
            ).map_err(map_kernel_error)?;
            out_sum[1] = sym.axis_x; out_sum[2] = sym.score;
            out_sum[3] = f64::from(u8::from(sym.confident));
            out_sum[4] = f64::from(u8::from(sym.found));
            out_sum[5] = f64::from(u8::from(sym.applied));
        } else if run_apply {
            let dst = out_h.ok_or(FFI_ERR_INVALID_PARAMETER)?;
            let applied = apply_lift3d_symmetry_heights_f64(cells, w, h, src, dst, params[3], params[2])
                .map_err(map_kernel_error)?;
            out_sum[1] = params[3];
            out_sum[5] = f64::from(u8::from(applied));
        }
        Ok(count_to_i32(px))
    })
}
