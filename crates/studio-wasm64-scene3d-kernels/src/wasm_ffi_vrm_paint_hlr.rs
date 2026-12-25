//! VRM 스킨 가중치 전이(Export #55) · 텍스처 페인트 래스터 배치(Export #56) ·
//! 3D 벡터 선화 HLR 은선 제거(Export #57) C-ABI 선형 메모리 FFI 경계.
//!
//! 모든 포인터는 `RawReg` + `check_regions`로 null·정렬·길이 오버플로·선형 메모리 경계·쓰기 비중첩을
//! 검증한 뒤에만 슬라이스로 변환한다.

use crate::hlr_occlusion::{
    hlr_extract_visible_segments_f64, HLR_CAM_PARAMS_LEN, HLR_OUT_SEGMENT_STRIDE,
};
use crate::vrm_skin_transfer::{vrm_transfer_skin_weights_f64, VRM_SKIN_TRANSFER_INFLUENCES};
use crate::vrm_texture_paint::{vrm_apply_texture_paint_ops_rgba, VRM_PAINT_OP_F64_STRIDE};
use crate::wasm_ffi::{
    check_regions, cmul_const, cmul_u32, opt_ro, reg_r, reg_w, ro, run_ffi, rw, FfiCountExt,
};
use crate::FFI_ERR_INVALID_PARAMETER;

/// Export #55: VRM 체형 살갗 스킨 가중치 전이(`f64x2` SIMD128) FFI.
///
/// # Safety
/// 모든 비-null 포인터는 지정 길이·정렬·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_scene3d_vrm_transfer_skin_weights_f64(
    body_pos_ptr: *const f64,
    body_joints_ptr: *const u16,
    body_weights_ptr: *const f32,
    body_count: u32,
    target_pts_ptr: *const f64,
    target_count: u32,
    band: f64,
    reach_full: f64,
    reach_zero: f64,
    has_reach: u32,
    out_joints_ptr: *mut u16,
    out_weights_ptr: *mut f32,
) -> i32 {
    run_ffi(|| {
        if has_reach > 1 {
            return Err(FFI_ERR_INVALID_PARAMETER);
        }
        let body_pos_len = cmul_u32(body_count, 3)?;
        let body_slot_len = cmul_u32(body_count, 4)?;
        let target_pos_len = cmul_u32(target_count, 3)?;
        let out_slot_len = cmul_u32(target_count, VRM_SKIN_TRANSFER_INFLUENCES as u32)?;
        check_regions(&[
            reg_r(body_pos_ptr, body_pos_len),
            reg_r(body_joints_ptr, body_slot_len),
            reg_r(body_weights_ptr, body_slot_len),
            reg_r(target_pts_ptr, target_pos_len),
            reg_w(out_joints_ptr, out_slot_len),
            reg_w(out_weights_ptr, out_slot_len),
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (b_pos, b_joints, b_weights, t_pts, o_joints, o_weights) = unsafe {
            (
                ro(body_pos_ptr, body_pos_len),
                ro(body_joints_ptr, body_slot_len),
                ro(body_weights_ptr, body_slot_len),
                ro(target_pts_ptr, target_pos_len),
                rw(out_joints_ptr, out_slot_len),
                rw(out_weights_ptr, out_slot_len),
            )
        };
        vrm_transfer_skin_weights_f64(
            b_pos,
            b_joints,
            b_weights,
            t_pts,
            band,
            reach_full,
            reach_zero,
            has_reach != 0,
            o_joints,
            o_weights,
        )
        .ffi_count()
    })
}

/// Export #56: VRM 텍스처 페인트 RGBA8 배치 래스터 합성(`f64x2` SIMD128) FFI.
///
/// # Safety
/// 모든 비-null 포인터는 지정 길이·정렬·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_scene3d_vrm_apply_texture_paint_ops_rgba(
    target_rgba_ptr: *mut u8,
    original_rgba_ptr: *const u8,
    width: u32,
    height: u32,
    wrap_u: u32,
    wrap_v: u32,
    ops_f64_ptr: *const f64,
    ops_blend_ptr: *const u8,
    op_count: u32,
) -> i32 {
    run_ffi(|| {
        let pixels = cmul_u32(width, height)?;
        let rgba_bytes = cmul_const(pixels, 4)?;
        let orig_bytes = if original_rgba_ptr.is_null() {
            0
        } else {
            rgba_bytes
        };
        let op_f64_len = cmul_u32(op_count, VRM_PAINT_OP_F64_STRIDE as u32)?;
        let op_cnt = op_count as usize;
        check_regions(&[
            reg_w(target_rgba_ptr, rgba_bytes),
            reg_r(original_rgba_ptr, orig_bytes),
            reg_r(ops_f64_ptr, op_f64_len),
            reg_r(ops_blend_ptr, op_cnt),
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (target, orig, ops_f64, ops_blend) = unsafe {
            (
                rw(target_rgba_ptr, rgba_bytes),
                opt_ro(original_rgba_ptr, orig_bytes),
                ro(ops_f64_ptr, op_f64_len),
                ro(ops_blend_ptr, op_cnt),
            )
        };
        vrm_apply_texture_paint_ops_rgba(
            target,
            orig,
            width as usize,
            height as usize,
            wrap_u,
            wrap_v,
            ops_f64,
            ops_blend,
        )
        .ffi_count()
    })
}

/// Export #57: 3D 벡터 선화 2D `32×32` CSR 그리드 + `f32x4` SIMD128 HLR 은선 제거 FFI.
///
/// # Safety
/// 모든 비-null 포인터는 지정 길이·정렬·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_scene3d_hlr_extract_visible_segments_f64(
    tri_verts_ptr: *const f64,
    tri_screen_aabb_ptr: *const f64,
    tri_can_occlude_ptr: *const u8,
    tri_count: u32,
    edges_ptr: *const f64,
    edge_owners_ptr: *const u32,
    edge_owner_offsets_ptr: *const u32,
    edge_count: u32,
    cam_params_ptr: *const f64,
    out_segments_ptr: *mut f64,
    out_edge_indices_ptr: *mut u32,
    max_segments: u32,
    out_stats_ptr: *mut u32,
) -> i32 {
    run_ffi(|| {
        let t_cnt = tri_count as usize;
        let e_cnt = edge_count as usize;
        let m_seg = max_segments as usize;
        let off_len = e_cnt.checked_add(1).ok_or(FFI_ERR_INVALID_PARAMETER)?;
        let off_reg = reg_r(edge_owner_offsets_ptr, off_len);
        check_regions(&[off_reg])?;
        // SAFETY: `check_regions(&[off_reg])`로 비-null·정렬·선형 메모리 경계를 검증했다.
        let owner_count = unsafe { ro(edge_owner_offsets_ptr, off_len) }[e_cnt] as usize;

        let tri_v_len = cmul_u32(tri_count, 9)?;
        let tri_aabb_len = cmul_u32(tri_count, 4)?;
        let edges_len = cmul_u32(edge_count, 6)?;
        let out_seg_len = cmul_u32(max_segments, HLR_OUT_SEGMENT_STRIDE as u32)?;

        check_regions(&[
            reg_r(tri_verts_ptr, tri_v_len),
            reg_r(tri_screen_aabb_ptr, tri_aabb_len),
            reg_r(tri_can_occlude_ptr, t_cnt),
            reg_r(edges_ptr, edges_len),
            reg_r(edge_owners_ptr, owner_count),
            off_reg,
            reg_r(cam_params_ptr, HLR_CAM_PARAMS_LEN),
            reg_w(out_segments_ptr, out_seg_len),
            reg_w(out_edge_indices_ptr, m_seg),
            reg_w(out_stats_ptr, 2),
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (tv, ta, to, ed, eo, eoff, cam, oseg, oidx, ostat) = unsafe {
            (
                ro(tri_verts_ptr, tri_v_len),
                ro(tri_screen_aabb_ptr, tri_aabb_len),
                ro(tri_can_occlude_ptr, t_cnt),
                ro(edges_ptr, edges_len),
                ro(edge_owners_ptr, owner_count),
                ro(edge_owner_offsets_ptr, off_len),
                ro(cam_params_ptr, HLR_CAM_PARAMS_LEN),
                rw(out_segments_ptr, out_seg_len),
                rw(out_edge_indices_ptr, m_seg),
                rw(out_stats_ptr, 2),
            )
        };
        hlr_extract_visible_segments_f64(tv, ta, to, ed, eo, eoff, cam, oseg, oidx, ostat)
            .ffi_count()
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{FFI_ERR_BUDGET_EXCEEDED, FFI_ERR_INVALID_DIMENSIONS, FFI_ERR_NULL_OR_ALIAS};

    #[test]
    fn ffi_exports_55_56_57_validate_null_alias_nan_and_happy_paths() {
        // Export #55
        let b_pos = [0.0_f64, 0.0, 0.0];
        let b_j = [4u16, 0, 0, 0];
        let b_w = [1.0_f32, 0.0, 0.0, 0.0];
        let t_pts = [0.0_f64, 0.0, 0.0];
        let mut o_j = [88u16; 8];
        let mut o_w = [88.0_f32; 8];
        unsafe {
            assert_eq!(
                wasm_scene3d_vrm_transfer_skin_weights_f64(
                    b_pos.as_ptr(),
                    b_j.as_ptr(),
                    b_w.as_ptr(),
                    1,
                    t_pts.as_ptr(),
                    1,
                    0.05,
                    0.0,
                    1.0,
                    2,
                    o_j.as_mut_ptr(),
                    o_w.as_mut_ptr(),
                ),
                FFI_ERR_INVALID_PARAMETER,
            );
            assert_eq!(
                wasm_scene3d_vrm_transfer_skin_weights_f64(
                    b_pos.as_ptr(),
                    b_j.as_ptr(),
                    b_w.as_ptr(),
                    1,
                    core::ptr::null(),
                    1,
                    0.05,
                    0.0,
                    1.0,
                    0,
                    o_j.as_mut_ptr(),
                    o_w.as_mut_ptr(),
                ),
                FFI_ERR_NULL_OR_ALIAS,
            );
            assert_eq!(o_j[0], 88);
            assert_eq!(
                wasm_scene3d_vrm_transfer_skin_weights_f64(
                    b_pos.as_ptr(),
                    b_j.as_ptr(),
                    b_w.as_ptr(),
                    1,
                    t_pts.as_ptr(),
                    1,
                    0.05,
                    0.0,
                    1.0,
                    0,
                    o_j.as_mut_ptr(),
                    o_w.as_mut_ptr(),
                ),
                1,
            );
            assert_eq!(o_j[0], 4);
            assert_eq!(o_w[0], 1.0);

            // Export #56
            let mut rgba = [0u8; 16 * 16 * 4];
            let op = [8.0_f64, 8.0, 2.0, 1.0, 1.0, 1.0, 0.0, 0.0];
            let blend = [0u8];
            assert_eq!(
                wasm_scene3d_vrm_apply_texture_paint_ops_rgba(
                    rgba.as_mut_ptr(),
                    rgba.as_ptr(),
                    16,
                    16,
                    0,
                    0,
                    op.as_ptr(),
                    blend.as_ptr(),
                    1,
                ),
                FFI_ERR_NULL_OR_ALIAS,
            );
            assert_eq!(
                wasm_scene3d_vrm_apply_texture_paint_ops_rgba(
                    rgba.as_mut_ptr(),
                    core::ptr::null(),
                    0,
                    16,
                    0,
                    0,
                    op.as_ptr(),
                    blend.as_ptr(),
                    1,
                ),
                FFI_ERR_INVALID_DIMENSIONS,
            );
            assert!(
                wasm_scene3d_vrm_apply_texture_paint_ops_rgba(
                    rgba.as_mut_ptr(),
                    core::ptr::null(),
                    16,
                    16,
                    0,
                    0,
                    op.as_ptr(),
                    blend.as_ptr(),
                    1,
                ) > 0
            );

            // Export #57
            let mut cam = [0.0_f64; HLR_CAM_PARAMS_LEN];
            cam[0] = 1.0;
            cam[5] = 1.0;
            cam[10] = -1.0;
            cam[15] = 1.0;
            cam[16] = 1.0;
            cam[21] = 1.0;
            cam[26] = 1.0;
            cam[31] = 1.0;
            cam[34] = 5.0;
            cam[37] = -1.0;
            cam[38] = 1.0;
            cam[40] = 100.0;
            cam[41] = 100.0;
            cam[42] = 0.0;
            cam[43] = 4.0;
            cam[44] = 1e-3;
            cam[45] = 1.0;
            let edges = [-0.5_f64, 0.0, 0.0, 0.5, 0.0, 0.0];
            let offs = [0u32, 0];
            let mut oseg = [0.0_f64; 12];
            let mut oidx = [0u32; 1];
            let mut ostat = [0u32; 2];
            assert_eq!(
                wasm_scene3d_hlr_extract_visible_segments_f64(
                    core::ptr::null(),
                    core::ptr::null(),
                    core::ptr::null(),
                    0,
                    edges.as_ptr(),
                    core::ptr::null(),
                    core::ptr::null(),
                    1,
                    cam.as_ptr(),
                    oseg.as_mut_ptr(),
                    oidx.as_mut_ptr(),
                    1,
                    ostat.as_mut_ptr(),
                ),
                FFI_ERR_NULL_OR_ALIAS,
            );
            assert_eq!(
                wasm_scene3d_hlr_extract_visible_segments_f64(
                    core::ptr::null(),
                    core::ptr::null(),
                    core::ptr::null(),
                    0,
                    edges.as_ptr(),
                    core::ptr::null(),
                    offs.as_ptr(),
                    1,
                    cam.as_ptr(),
                    core::ptr::null_mut(),
                    core::ptr::null_mut(),
                    0,
                    ostat.as_mut_ptr(),
                ),
                FFI_ERR_BUDGET_EXCEEDED,
            );
            assert_eq!(
                wasm_scene3d_hlr_extract_visible_segments_f64(
                    core::ptr::null(),
                    core::ptr::null(),
                    core::ptr::null(),
                    0,
                    edges.as_ptr(),
                    core::ptr::null(),
                    offs.as_ptr(),
                    1,
                    cam.as_ptr(),
                    oseg.as_mut_ptr(),
                    oidx.as_mut_ptr(),
                    1,
                    ostat.as_mut_ptr(),
                ),
                1,
            );
            assert_eq!(ostat, [1, 0]);
        }
    }
}
