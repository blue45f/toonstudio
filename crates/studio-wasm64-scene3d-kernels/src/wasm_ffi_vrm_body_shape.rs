//! VRM 살갗 바닥 투영(Export #58) · 체형 둘레 12키 모프(Export #59) ·
//! 휴머노이드 용접 스무스 법선(Export #60) C-ABI 선형 메모리 FFI 경계.
//!
//! 모든 포인터는 `RawReg` + `check_regions`로 null·정렬·길이 오버플로·선형 메모리 경계·쓰기 비중첩을
//! 검증한 뒤에만 슬라이스로 변환한다.

use crate::vrm_body_shape_morphs::{
    vrm_body_shape_morphs_f64, VRM_BODY_SHAPE_LAYOUT_F64_LEN, VRM_BODY_SHAPE_LAYOUT_META_LEN,
    VRM_BODY_SHAPE_MAX_KEYS,
};
use crate::vrm_skin_floor::vrm_skin_floor_project_f64;
use crate::vrm_welded_normals::vrm_welded_smooth_normals_f64;
use crate::wasm_ffi::{
    check_regions, cmul_const, cmul_u32, opt_ro, opt_rw, reg_r, reg_w, ro, run_ffi, rw, FfiCountExt,
};
use crate::FFI_ERR_INVALID_PARAMETER;

/// Export #58: VRM 체형 살갗 바닥 최근접 삼각형 투영(`f64x2` SIMD128) FFI.
///
/// # Safety
/// 모든 비-null 포인터는 지정 길이·정렬·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_scene3d_vrm_skin_floor_project_f64(
    body_pos_ptr: *const f64,
    body_nrm_ptr: *const f64,
    body_disp_ptr: *const f64,
    body_vertex_count: u32,
    body_indices_ptr: *const u32,
    tri_count: u32,
    query_pts_ptr: *const f64,
    query_moves_ptr: *const f64,
    query_count: u32,
    radius: f64,
    out_extras_ptr: *mut f64,
) -> i32 {
    run_ffi(|| {
        let body_len = cmul_u32(body_vertex_count, 3)?;
        let idx_len = cmul_u32(tri_count, 3)?;
        let q_len = cmul_u32(query_count, 3)?;
        check_regions(&[
            reg_r(body_pos_ptr, body_len),
            reg_r(body_nrm_ptr, body_len),
            reg_r(body_disp_ptr, body_len),
            reg_r(body_indices_ptr, idx_len),
            reg_r(query_pts_ptr, q_len),
            reg_r(query_moves_ptr, q_len),
            reg_w(out_extras_ptr, q_len),
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (b_pos, b_nrm, b_disp, b_idx, q_pts, q_mov, out_ex) = unsafe {
            (
                ro(body_pos_ptr, body_len),
                ro(body_nrm_ptr, body_len),
                ro(body_disp_ptr, body_len),
                ro(body_indices_ptr, idx_len),
                ro(query_pts_ptr, q_len),
                ro(query_moves_ptr, q_len),
                rw(out_extras_ptr, q_len),
            )
        };
        vrm_skin_floor_project_f64(b_pos, b_nrm, b_disp, b_idx, q_pts, q_mov, radius, out_ex)
            .ffi_count()
    })
}

/// Export #59: VRM 체형 둘레 12키 모프 델타 및 법선 보정(`f64x2` SIMD128) FFI.
///
/// # Safety
/// 모든 비-null 포인터는 지정 길이·정렬·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_scene3d_vrm_body_shape_morphs_f64(
    positions_ptr: *const f64,
    normals_ptr: *const f64,
    vertex_count: u32,
    skin_indices_ptr: *const u32,
    skin_weights_ptr: *const f64,
    stride: u32,
    joint_regions_ptr: *const u8,
    joint_count: u32,
    layout_f64_ptr: *const f64,
    layout_meta_ptr: *const u8,
    wanted_keys_ptr: *const u8,
    wanted_count: u32,
    out_pos_deltas_ptr: *mut f32,
    out_nrm_deltas_ptr: *mut f32,
    out_touched_ptr: *mut u8,
) -> i32 {
    run_ffi(|| {
        if stride < 1 || wanted_count < 1 || (wanted_count as usize) > VRM_BODY_SHAPE_MAX_KEYS {
            return Err(FFI_ERR_INVALID_PARAMETER);
        }
        if normals_ptr.is_null() != out_nrm_deltas_ptr.is_null() {
            return Err(FFI_ERR_INVALID_PARAMETER);
        }
        let pos_len = cmul_u32(vertex_count, 3)?;
        let nrm_len = if normals_ptr.is_null() { 0 } else { pos_len };
        let skin_len = cmul_u32(vertex_count, stride)?;
        let w_cnt = wanted_count as usize;
        let out_pos_len = cmul_const(pos_len, w_cnt)?;
        let out_nrm_len = if out_nrm_deltas_ptr.is_null() {
            0
        } else {
            out_pos_len
        };
        check_regions(&[
            reg_r(positions_ptr, pos_len),
            reg_r(normals_ptr, nrm_len),
            reg_r(skin_indices_ptr, skin_len),
            reg_r(skin_weights_ptr, skin_len),
            reg_r(joint_regions_ptr, joint_count as usize),
            reg_r(layout_f64_ptr, VRM_BODY_SHAPE_LAYOUT_F64_LEN),
            reg_r(layout_meta_ptr, VRM_BODY_SHAPE_LAYOUT_META_LEN),
            reg_r(wanted_keys_ptr, w_cnt),
            reg_w(out_pos_deltas_ptr, out_pos_len),
            reg_w(out_nrm_deltas_ptr, out_nrm_len),
            reg_w(out_touched_ptr, w_cnt),
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (pos, nrm, s_idx, s_w, j_reg, l_f64, l_meta, w_keys, o_pos, o_nrm, o_touch) = unsafe {
            (
                ro(positions_ptr, pos_len),
                opt_ro(normals_ptr, nrm_len),
                ro(skin_indices_ptr, skin_len),
                ro(skin_weights_ptr, skin_len),
                ro(joint_regions_ptr, joint_count as usize),
                ro(layout_f64_ptr, VRM_BODY_SHAPE_LAYOUT_F64_LEN),
                ro(layout_meta_ptr, VRM_BODY_SHAPE_LAYOUT_META_LEN),
                ro(wanted_keys_ptr, w_cnt),
                rw(out_pos_deltas_ptr, out_pos_len),
                opt_rw(out_nrm_deltas_ptr, out_nrm_len),
                rw(out_touched_ptr, w_cnt),
            )
        };
        vrm_body_shape_morphs_f64(
            pos,
            nrm,
            s_idx,
            s_w,
            stride as usize,
            j_reg,
            l_f64,
            l_meta,
            w_keys,
            o_pos,
            o_nrm,
            o_touch,
        )
        .ffi_count()
    })
}

/// Export #60: VRM 휴머노이드 위치-용접 면적 가중 스무스 법선(`f64x2` SIMD128) FFI.
///
/// # Safety
/// 모든 비-null 포인터는 지정 길이·정렬·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
pub unsafe extern "C" fn wasm_scene3d_vrm_welded_smooth_normals_f64(
    positions_ptr: *const f64,
    vertex_count: u32,
    indices_ptr: *const u32,
    index_count: u32,
    quantize_scale: f64,
    min_length: f64,
    out_normals_ptr: *mut f64,
) -> i32 {
    run_ffi(|| {
        let pos_len = cmul_u32(vertex_count, 3)?;
        let idx_len = index_count as usize;
        check_regions(&[
            reg_r(positions_ptr, pos_len),
            reg_r(indices_ptr, idx_len),
            reg_w(out_normals_ptr, pos_len),
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (pos, idx, out_n) = unsafe {
            (
                ro(positions_ptr, pos_len),
                ro(indices_ptr, idx_len),
                rw(out_normals_ptr, pos_len),
            )
        };
        vrm_welded_smooth_normals_f64(pos, idx, quantize_scale, min_length, out_n).ffi_count()
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{FFI_ERR_BUDGET_EXCEEDED, FFI_ERR_NULL_OR_ALIAS, FFI_ERR_OUT_OF_BOUNDS};

    #[test]
    fn ffi_exports_58_59_60_validate_null_alias_nan_oob_budget_and_happy_paths() {
        // Export #58
        let b_pos = [0.0_f64, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0];
        let b_nrm = [0.0_f64, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0];
        let b_disp = [0.0_f64, 0.0, 0.04, 0.0, 0.0, 0.04, 0.0, 0.0, 0.04];
        let b_idx = [0u32, 1, 2];
        let q_pts = [0.25_f64, 0.25, 0.01];
        let mut q_mov = [0.0_f64, 0.0, 0.01];
        let mut out_ex = [99.0_f64; 3];
        unsafe {
            assert_eq!(
                wasm_scene3d_vrm_skin_floor_project_f64(
                    b_pos.as_ptr(),
                    b_nrm.as_ptr(),
                    b_disp.as_ptr(),
                    3,
                    b_idx.as_ptr(),
                    1,
                    q_pts.as_ptr(),
                    q_mov.as_ptr(),
                    1,
                    0.05,
                    q_mov.as_mut_ptr(),
                ),
                FFI_ERR_NULL_OR_ALIAS,
            );
            assert_eq!(
                wasm_scene3d_vrm_skin_floor_project_f64(
                    b_pos.as_ptr(),
                    b_nrm.as_ptr(),
                    b_disp.as_ptr(),
                    3,
                    b_idx.as_ptr(),
                    1,
                    q_pts.as_ptr(),
                    q_mov.as_ptr(),
                    1,
                    1e-6,
                    out_ex.as_mut_ptr(),
                ),
                FFI_ERR_BUDGET_EXCEEDED,
            );
            assert_eq!(out_ex, [99.0; 3]);
            assert_eq!(
                wasm_scene3d_vrm_skin_floor_project_f64(
                    b_pos.as_ptr(),
                    b_nrm.as_ptr(),
                    b_disp.as_ptr(),
                    3,
                    b_idx.as_ptr(),
                    1,
                    q_pts.as_ptr(),
                    q_mov.as_ptr(),
                    1,
                    0.05,
                    out_ex.as_mut_ptr(),
                ),
                1,
            );
            assert!((out_ex[2] - 0.03).abs() < 1e-15);

            // Export #59
            let mut l_f64 = [0.0_f64; VRM_BODY_SHAPE_LAYOUT_F64_LEN];
            let mut l_meta = [0u8; VRM_BODY_SHAPE_LAYOUT_META_LEN];
            l_f64[3] = 1.0;
            l_f64[7] = 1.0;
            l_f64[11] = 1.0;
            l_f64[12] = 0.4;
            l_f64[13] = 0.05;
            l_f64[14] = 0.1;
            l_f64[15] = 0.2;
            l_meta[1] = 0x1f;
            let pos = [0.1_f64, 0.0, 0.0];
            let nrm = [1.0_f64, 0.0, 0.0];
            let s_idx = [0u32];
            let s_w = [1.0_f64];
            let j_reg = [1u8];
            let keys = [4u8];
            let mut op = [8.0_f32; 3];
            let mut on = [9.0_f32; 3];
            let mut ot = [7u8; 1];
            assert_eq!(
                wasm_scene3d_vrm_body_shape_morphs_f64(
                    pos.as_ptr(),
                    nrm.as_ptr(),
                    1,
                    s_idx.as_ptr(),
                    s_w.as_ptr(),
                    1,
                    j_reg.as_ptr(),
                    1,
                    l_f64.as_ptr(),
                    l_meta.as_ptr(),
                    keys.as_ptr(),
                    1,
                    op.as_mut_ptr(),
                    core::ptr::null_mut(),
                    ot.as_mut_ptr(),
                ),
                FFI_ERR_INVALID_PARAMETER,
            );
            assert_eq!(op, [8.0; 3]);
            assert_eq!(
                wasm_scene3d_vrm_body_shape_morphs_f64(
                    pos.as_ptr(),
                    nrm.as_ptr(),
                    1,
                    s_idx.as_ptr(),
                    s_w.as_ptr(),
                    1,
                    j_reg.as_ptr(),
                    1,
                    l_f64.as_ptr(),
                    l_meta.as_ptr(),
                    keys.as_ptr(),
                    1,
                    op.as_mut_ptr(),
                    on.as_mut_ptr(),
                    ot.as_mut_ptr(),
                ),
                1,
            );
            assert!((op[0] - 0.1).abs() < 1e-6 && ot[0] == 1);

            // Export #60
            let w_pos = [0.0_f64, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0];
            let w_idx = [0u32, 1, 2];
            let bad_idx = [0u32, 1, 9];
            let mut w_out = [5.0_f64; 9];
            assert_eq!(
                wasm_scene3d_vrm_welded_smooth_normals_f64(
                    w_pos.as_ptr(),
                    3,
                    bad_idx.as_ptr(),
                    3,
                    100_000.0,
                    1e-12,
                    w_out.as_mut_ptr(),
                ),
                FFI_ERR_OUT_OF_BOUNDS,
            );
            assert!(w_out.iter().all(|&v| v == 5.0));
            assert_eq!(
                wasm_scene3d_vrm_welded_smooth_normals_f64(
                    w_pos.as_ptr(),
                    3,
                    w_idx.as_ptr(),
                    3,
                    100_000.0,
                    1e-12,
                    w_out.as_mut_ptr(),
                ),
                3,
            );
            assert_eq!(&w_out[0..3], &[0.0, 0.0, 1.0]);
        }
    }
}
