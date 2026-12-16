use super::*;

/// 확장 3D 커널 기능 비트마스크 (`bit0`: VRM 4-본 스키닝, `bit1`: Morton 코드, `bit2`: G-Buffer LT 선화).
pub const WASM_EXTENDED_3D_CAPABILITIES: u32 = if cfg!(feature = "virtual-3d-physics") {
    0x3F
} else {
    0x07
};

/// `wasm_extract_lt_lineart_from_gbuffer`의 `params_ptr` 배열 길이(`f32` 6개).
pub const LT_LINEART_FFI_PARAM_COUNT: usize = 6;

/// `extended-3d` 피처 활성 시 확장 3D 커널 기능 비트마스크를 반환한다.
#[no_mangle]
#[must_use]
pub extern "C" fn wasm_extended_3d_capabilities() -> u32 {
    WASM_EXTENDED_3D_CAPABILITIES
}

/// 2D 16비트 좌표를 32비트 Morton Z-Order 코드로 인코딩하는 C-ABI 진입점.
#[no_mangle]
#[must_use]
pub extern "C" fn wasm_encode_morton_2d_u32(x: u32, y: u32) -> u32 {
    crate::simd_bvh_skinning_kernel::encode_morton_2d_u32(
        x.min(u32::from(u16::MAX)) as u16,
        y.min(u32::from(u16::MAX)) as u16,
    )
}

/// 3D 10비트 좌표를 30비트 유효 Morton Z-Order 코드로 인코딩하는 C-ABI 진입점.
#[no_mangle]
#[must_use]
pub extern "C" fn wasm_encode_morton_3d_u32(x: u32, y: u32, z: u32) -> u32 {
    crate::simd_bvh_skinning_kernel::encode_morton_3d_u32(
        x.min(u32::from(u16::MAX)) as u16,
        y.min(u32::from(u16::MAX)) as u16,
        z.min(u32::from(u16::MAX)) as u16,
    )
}

#[inline]
pub(super) fn checked_byte_len(count: usize, elem_size: usize) -> Result<usize, i32> {
    let bytes = count.checked_mul(elem_size).ok_or(FFI_ERR_OVERFLOW)?;
    if bytes > isize::MAX as usize {
        return Err(FFI_ERR_OVERFLOW);
    }
    Ok(bytes)
}

/// 선형 메모리 제로카피 SoA 4-본 VRM 스키닝 C-ABI 진입점 (`extended-3d` 피처 전용).
///
/// # Safety
/// 각 포인터는 명시된 길이·정렬 조건을 만족하는 유효 선형 메모리여야 하며, 출력 버퍼는 서로 및 모든 입력과 겹치지 않아야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_skin_vrm_mesh_4bone_soa(
    in_pos_xyz_ptr: *const f32,
    in_norm_xyz_ptr: *const f32,
    joints_ptr: *const u16,
    weights_ptr: *const f32,
    bone_matrices_ptr: *const f32,
    out_pos_xyz_ptr: *mut f32,
    out_norm_xyz_ptr: *mut f32,
    vertex_count: u32,
    bone_count: u32,
) -> i32 {
    if bone_count == 0 {
        return FFI_ERR_INVALID_PARAMETER;
    }
    let n = vertex_count as usize;
    if n == 0 {
        return 0;
    }
    let f32_ptrs = [
        in_pos_xyz_ptr as usize,
        in_norm_xyz_ptr as usize,
        weights_ptr as usize,
        bone_matrices_ptr as usize,
        out_pos_xyz_ptr as usize,
        out_norm_xyz_ptr as usize,
    ];
    let f32_align = mem::align_of::<f32>();
    if f32_ptrs
        .iter()
        .any(|&p| p == 0 || !p.is_multiple_of(f32_align))
        || joints_ptr.is_null()
        || !(joints_ptr as usize).is_multiple_of(mem::align_of::<u16>())
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let (Some(xyz_len), Some(w4_len)) = (n.checked_mul(3), n.checked_mul(4)) else {
        return FFI_ERR_OVERFLOW;
    };
    let (xyz_bytes, j4_bytes, w4_bytes, bone_bytes) = match (
        checked_byte_len(xyz_len, mem::size_of::<f32>()),
        checked_byte_len(w4_len, mem::size_of::<u16>()),
        checked_byte_len(w4_len, mem::size_of::<f32>()),
        checked_byte_len(bone_count as usize, mem::size_of::<[f32; 16]>()),
    ) {
        (Ok(a), Ok(b), Ok(c), Ok(d)) => (a, b, c, d),
        _ => return FFI_ERR_OVERFLOW,
    };
    let (out_pos, out_norm) = (out_pos_xyz_ptr as usize, out_norm_xyz_ptr as usize);
    let inputs = [
        (in_pos_xyz_ptr as usize, xyz_bytes),
        (in_norm_xyz_ptr as usize, xyz_bytes),
        (joints_ptr as usize, j4_bytes),
        (weights_ptr as usize, w4_bytes),
        (bone_matrices_ptr as usize, bone_bytes),
    ];
    if ranges_overlap(out_pos, xyz_bytes, out_norm, xyz_bytes)
        || inputs.iter().any(|&(a, l)| {
            ranges_overlap(out_pos, xyz_bytes, a, l) || ranges_overlap(out_norm, xyz_bytes, a, l)
        })
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }

    // SAFETY: null·정렬·오버플로·비중첩 검증 완료, 호출자가 유효 선형 메모리 범위를 보장한다.
    let (in_pos, in_norm, joints, weights, bones, out_pos_s, out_norm_s) = unsafe {
        (
            slice::from_raw_parts(in_pos_xyz_ptr, xyz_len),
            slice::from_raw_parts(in_norm_xyz_ptr, xyz_len),
            slice::from_raw_parts(joints_ptr, w4_len),
            slice::from_raw_parts(weights_ptr, w4_len),
            slice::from_raw_parts(bone_matrices_ptr.cast::<[f32; 16]>(), bone_count as usize),
            slice::from_raw_parts_mut(out_pos_xyz_ptr, xyz_len),
            slice::from_raw_parts_mut(out_norm_xyz_ptr, xyz_len),
        )
    };
    let (opx, op_rest) = out_pos_s.split_at_mut(n);
    let (opy, opz) = op_rest.split_at_mut(n);
    let (onx, on_rest) = out_norm_s.split_at_mut(n);
    let (ony, onz) = on_rest.split_at_mut(n);
    let input = crate::simd_bvh_skinning_kernel::VrmMeshSoaInput {
        pos_x: &in_pos[0..n],
        pos_y: &in_pos[n..2 * n],
        pos_z: &in_pos[2 * n..3 * n],
        norm_x: &in_norm[0..n],
        norm_y: &in_norm[n..2 * n],
        norm_z: &in_norm[2 * n..3 * n],
        joints: [
            &joints[0..n],
            &joints[n..2 * n],
            &joints[2 * n..3 * n],
            &joints[3 * n..4 * n],
        ],
        weights: [
            &weights[0..n],
            &weights[n..2 * n],
            &weights[2 * n..3 * n],
            &weights[3 * n..4 * n],
        ],
    };
    let mut output = crate::simd_bvh_skinning_kernel::VrmMeshSoaOutput {
        pos_x: opx,
        pos_y: opy,
        pos_z: opz,
        norm_x: onx,
        norm_y: ony,
        norm_z: onz,
    };
    match crate::simd_bvh_skinning_kernel::skin_vrm_mesh_4bone_soa(&input, bones, &mut output) {
        Ok(stats) => count_to_i32(stats.skinned_vertices),
        Err(ref err) => error_to_ffi_code(err),
    }
}

/// 선형 메모리 제로카피 3D G-Buffer → 웹툰 LT 잉크 선화 추출 C-ABI 진입점 (`extended-3d` 피처 전용).
///
/// # Safety
/// 각 포인터는 명시된 길이·정렬 조건을 만족하는 유효 선형 메모리여야 하며, `out_alpha_ptr`은 입력 버퍼들과 겹치지 않아야 한다.
#[no_mangle]
pub unsafe extern "C" fn wasm_extract_lt_lineart_from_gbuffer(
    normal_xyz_ptr: *const f32,
    depth_ptr: *const f32,
    out_alpha_ptr: *mut u8,
    width: u32,
    height: u32,
    params_ptr: *const f32,
) -> i32 {
    let f32_align = mem::align_of::<f32>();
    if normal_xyz_ptr.is_null()
        || depth_ptr.is_null()
        || out_alpha_ptr.is_null()
        || !(normal_xyz_ptr as usize).is_multiple_of(f32_align)
        || !(depth_ptr as usize).is_multiple_of(f32_align)
        || (!params_ptr.is_null() && !(params_ptr as usize).is_multiple_of(f32_align))
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let pixel_count = match checked_pixel_count(width, height) {
        Ok(p) => p,
        Err(ref err) => return error_to_ffi_code(err),
    };
    let Some(norm_len) = pixel_count.checked_mul(3) else {
        return FFI_ERR_OVERFLOW;
    };
    let (norm_bytes, depth_bytes) = match (
        checked_byte_len(norm_len, mem::size_of::<f32>()),
        checked_byte_len(pixel_count, mem::size_of::<f32>()),
    ) {
        (Ok(a), Ok(b)) => (a, b),
        _ => return FFI_ERR_OVERFLOW,
    };
    let out_addr = out_alpha_ptr as usize;
    let params_bytes = LT_LINEART_FFI_PARAM_COUNT * mem::size_of::<f32>();
    if ranges_overlap(out_addr, pixel_count, normal_xyz_ptr as usize, norm_bytes)
        || ranges_overlap(out_addr, pixel_count, depth_ptr as usize, depth_bytes)
        || (!params_ptr.is_null()
            && ranges_overlap(out_addr, pixel_count, params_ptr as usize, params_bytes))
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }

    // SAFETY: null·정렬·오버플로·비중첩 검증 완료, 호출자가 유효 선형 메모리 범위를 보장한다.
    let (norm, depth, out_alpha, cfg) = unsafe {
        let cfg = if params_ptr.is_null() {
            crate::simd_bvh_skinning_kernel::LtLineArtConfig::default()
        } else {
            let p = *params_ptr.cast::<[f32; LT_LINEART_FFI_PARAM_COUNT]>();
            crate::simd_bvh_skinning_kernel::LtLineArtConfig {
                depth_threshold: p[0],
                normal_edge_threshold: p[1],
                depth_weight: p[2],
                normal_weight: p[3],
                edge_softness: p[4],
                min_ink_alpha: if p[5].is_finite() {
                    p[5].clamp(0.0, 255.0).round() as u8
                } else {
                    0
                },
            }
        };
        (
            slice::from_raw_parts(normal_xyz_ptr, norm_len),
            slice::from_raw_parts(depth_ptr, pixel_count),
            slice::from_raw_parts_mut(out_alpha_ptr, pixel_count),
            cfg,
        )
    };
    match crate::simd_bvh_skinning_kernel::extract_lt_lineart_from_gbuffer(
        &norm[0..pixel_count],
        &norm[pixel_count..2 * pixel_count],
        &norm[2 * pixel_count..3 * pixel_count],
        depth,
        width,
        height,
        &cfg,
        out_alpha,
    ) {
        Ok(stats) => count_to_i32(stats.ink_pixels),
        Err(ref err) => error_to_ffi_code(err),
    }
}

/// `wasm_solve_crowd_avatars_batch_3d`의 `crowd_step_params_ptr` 배열 길이(`[cell_size, iterations, relaxation]`).
pub const CROWD_STEP_PARAM_FFI_LEN: usize = 3;

/// `wasm_solve_crowd_avatars_batch_3d`의 `out_summary_ptr` 배열 길이 (`[floor_clamped_limbs, converged_spines, total_ccd_iters, overlap_pairs_resolved]`).
pub const CROWD_BATCH_SUMMARY_FFI_LEN: usize = 4;

#[inline(never)]
fn push_checked_region(
    regions: &mut [(usize, usize, bool); 8],
    count: &mut usize,
    addr: usize,
    elems: usize,
    elem_size: usize,
    is_mut: bool,
) -> Result<usize, i32> {
    if addr != 0 && !addr.is_multiple_of(elem_size) {
        return Err(FFI_ERR_NULL_OR_ALIAS);
    }
    if addr == 0 || elems == 0 {
        return Ok(0);
    }
    let bytes = checked_byte_len(elems, elem_size)?;
    if bytes > MAX_WASM_SINGLE_ALLOC_BYTES {
        return Err(FFI_ERR_OVERFLOW);
    }
    regions[*count] = (addr, bytes, is_mut);
    *count += 1;
    Ok(elems)
}

/// 50~500체+ 다수 아바타 군중(구체 침투 해소 + 2-Bone 사지 IK + 감쇠 척추 CCD IK) 단일 C-ABI 제로할당 일괄 솔버 (`extended-3d` 피처 전용).
///
/// 각 단계 버퍼(`crowd_spheres_ptr`, `two_bone_params_ptr`/`two_bone_out_ptr`, `spine_joints_xyz_ptr`/`spine_targets_xyz_ptr`)는
/// `null` 전달 시 해당 단계를 생략하며, 쌍으로 묶인 입력/출력 버퍼는 반드시 함께 `null`이거나 함께 비-null이어야 한다.
/// 반환값: 0 이상은 처리된 `avatar_count`, 음수는 `FFI_ERR_*` 오류 코드.
///
/// # Safety
/// 모든 비-null 포인터는 타입 정렬과 명시 길이를 만족하는 유효 선형 메모리여야 하며,
/// 가변 버퍼(`crowd_spheres_ptr`, `two_bone_out_ptr`, `spine_joints_xyz_ptr`, `out_summary_ptr`)는
/// 서로 및 모든 읽기 입력 버퍼와 겹치지 않아야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_solve_crowd_avatars_batch_3d(
    avatar_count: u32,
    crowd_spheres_ptr: *mut f32,
    crowd_step_params_ptr: *const f32,
    two_bone_params_ptr: *const f32,
    two_bone_out_ptr: *mut f32,
    spine_joints_xyz_ptr: *mut f32,
    spine_joint_count: u32,
    spine_targets_xyz_ptr: *const f32,
    spine_max_iterations: u32,
    spine_params_ptr: *const f32,
    flags: u32,
    out_summary_ptr: *mut u32,
) -> i32 {
    use crate::atelier_stage_3d_kernel::{
        resolve_raw_sphere_overlaps_reused, DEFAULT_SPATIAL_CELL_SIZE, MAX_STAGE_OBJECTS,
    };
    use crate::humanoid_body_ik_kernel::{
        solve_ccd_chain_batch_flat, solve_two_bone_ik_batch_flat, CcdChainConfig,
        MAX_CCD_CHAIN_JOINTS, MAX_CCD_ITERATIONS, MIN_CCD_CHAIN_JOINTS,
    };

    if flags > 1 {
        return FFI_ERR_INVALID_PARAMETER;
    }
    if two_bone_params_ptr.is_null() != two_bone_out_ptr.is_null()
        || spine_joints_xyz_ptr.is_null() != spine_targets_xyz_ptr.is_null()
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }

    let n = avatar_count as usize;
    if n > MAX_STAGE_OBJECTS {
        return FFI_ERR_INVALID_PARAMETER;
    }

    let jc = spine_joint_count as usize;
    let has_spine = !spine_joints_xyz_ptr.is_null();
    if has_spine
        && (!(MIN_CCD_CHAIN_JOINTS..=MAX_CCD_CHAIN_JOINTS).contains(&jc)
            || spine_max_iterations == 0
            || spine_max_iterations > MAX_CCD_ITERATIONS)
    {
        return FFI_ERR_INVALID_PARAMETER;
    }

    let (Some(tb_in_elems), Some(tb_out_elems)) = (
        n.checked_mul(TWO_BONE_IK_FFI_PARAM_LEN),
        n.checked_mul(TWO_BONE_IK_FFI_OUT_LEN),
    ) else {
        return FFI_ERR_OVERFLOW;
    };
    let (Some(spine_j_elems), Some(spine_t_elems)) = (
        if has_spine {
            n.checked_mul(jc).and_then(|v| v.checked_mul(3))
        } else {
            Some(0)
        },
        if has_spine { n.checked_mul(3) } else { Some(0) },
    ) else {
        return FFI_ERR_OVERFLOW;
    };
    let specs: [(usize, usize, usize, bool); 8] = [
        (
            crowd_spheres_ptr as usize,
            n.saturating_mul(STAGE_SPHERE_BODY_STRIDE),
            4,
            true,
        ),
        (
            crowd_step_params_ptr as usize,
            CROWD_STEP_PARAM_FFI_LEN,
            4,
            false,
        ),
        (two_bone_params_ptr as usize, tb_in_elems, 4, false),
        (two_bone_out_ptr as usize, tb_out_elems, 4, true),
        (spine_joints_xyz_ptr as usize, spine_j_elems, 4, true),
        (spine_targets_xyz_ptr as usize, spine_t_elems, 4, false),
        (
            spine_params_ptr as usize,
            CCD_SPINE_IK_FFI_PARAM_LEN,
            4,
            false,
        ),
        (
            out_summary_ptr as usize,
            CROWD_BATCH_SUMMARY_FFI_LEN,
            4,
            true,
        ),
    ];
    let mut regions: [(usize, usize, bool); 8] = [(0, 0, false); 8];
    let mut region_count = 0usize;
    let mut active_elems = [0usize; 8];
    for (idx, &(addr, elems, elem_size, is_mut)) in specs.iter().enumerate() {
        match push_checked_region(
            &mut regions,
            &mut region_count,
            addr,
            elems,
            elem_size,
            is_mut,
        ) {
            Ok(v) => active_elems[idx] = v,
            Err(code) => return code,
        }
    }
    let [spheres_len, step_param_len, tb_in_len, tb_out_len, spine_j_len, spine_t_len, spine_p_len, summary_len] =
        active_elems;

    for i in 0..region_count {
        let (addr_a, bytes_a, mut_a) = regions[i];
        for &(addr_b, bytes_b, mut_b) in &regions[(i + 1)..region_count] {
            if (mut_a || mut_b) && ranges_overlap(addr_a, bytes_a, addr_b, bytes_b) {
                return FFI_ERR_NULL_OR_ALIAS;
            }
        }
    }

    // 파라미터 사전 검증: 가변 버퍼를 건드리기 전에 스텝·IK 설정 유효성을 확인한다.
    let (cell_size, sphere_iterations, relaxation) = if step_param_len == 0 {
        (2.0_f32, 2_u32, 0.8_f32)
    } else {
        // SAFETY: null·정렬·비중첩 검증 완료된 `CROWD_STEP_PARAM_FFI_LEN` 길이 읽기 슬라이스다.
        let p = unsafe { slice::from_raw_parts(crowd_step_params_ptr, step_param_len) };
        if !p[0].is_finite()
            || !p[1].is_finite()
            || !p[2].is_finite()
            || p[0] < 0.0
            || p[1] < 1.0
            || p[1] > 32.0
            || p[1].fract() != 0.0
        {
            return FFI_ERR_INVALID_PARAMETER;
        }
        let eff_cell = if p[0] == 0.0 {
            DEFAULT_SPATIAL_CELL_SIZE
        } else {
            p[0]
        };
        (eff_cell, p[1] as u32, p[2])
    };

    let ccd_cfg = if spine_p_len == 0 {
        CcdChainConfig {
            max_iterations: spine_max_iterations,
            floor_y: if (flags & 1) != 0 { Some(0.0) } else { None },
            ..CcdChainConfig::default()
        }
    } else {
        // SAFETY: null·정렬·비중첩 검증 완료된 `CCD_SPINE_IK_FFI_PARAM_LEN` 길이 읽기 슬라이스다.
        let p = unsafe { slice::from_raw_parts(spine_params_ptr, spine_p_len) };
        CcdChainConfig {
            max_iterations: spine_max_iterations,
            tolerance: p[0],
            max_step_angle_rad: p[1],
            damping: p[2],
            max_joint_bend_rad: p[3],
            floor_y: if (flags & 1) != 0 { Some(p[4]) } else { None },
            floor_clearance: p[5],
        }
    };

    if n == 0 {
        if summary_len == CROWD_BATCH_SUMMARY_FFI_LEN {
            // SAFETY: null·정렬·비중첩 검증 완료된 `u32[4]` 출력 슬라이스다.
            unsafe {
                slice::from_raw_parts_mut(out_summary_ptr, summary_len).fill(0);
            }
        }
        return 0;
    }

    let mut overlap_pairs_resolved = 0usize;
    if spheres_len > 0 {
        // SAFETY: null·정렬·길이·비중첩 검증 완료된 군중 구체 가변 슬라이스다.
        let raw_spheres = unsafe { slice::from_raw_parts_mut(crowd_spheres_ptr, spheres_len) };
        let (sphere_chunks, _) = raw_spheres.as_chunks_mut::<STAGE_SPHERE_BODY_STRIDE>();
        match resolve_raw_sphere_overlaps_reused(
            sphere_chunks,
            cell_size,
            sphere_iterations,
            relaxation,
        ) {
            Ok(stats) => overlap_pairs_resolved = stats.resolved_pairs,
            Err(ref err) => return error_to_ffi_code(err),
        }
    }

    let mut floor_clamped_limbs = 0usize;
    if tb_in_len > 0 {
        // SAFETY: null·정렬·길이·비중첩 검증 완료된 2-Bone IK 입력/출력 슬라이스다.
        let (tb_in, tb_out) = unsafe {
            (
                slice::from_raw_parts(two_bone_params_ptr, tb_in_len),
                slice::from_raw_parts_mut(two_bone_out_ptr, tb_out_len),
            )
        };
        let (in_chunks, _) = tb_in.as_chunks::<TWO_BONE_IK_FFI_PARAM_LEN>();
        let (out_chunks, _) = tb_out.as_chunks_mut::<TWO_BONE_IK_FFI_OUT_LEN>();
        match solve_two_bone_ik_batch_flat(in_chunks, (flags & 1) != 0, out_chunks) {
            Ok((_, clamped)) => floor_clamped_limbs = clamped,
            Err(ref err) => return wave2_native_code_from_err(err),
        }
    }

    let mut converged_spines = 0usize;
    let mut total_ccd_iters = 0usize;
    if spine_j_len > 0 {
        // SAFETY: null·정렬·길이·비중첩 검증 완료된 CCD 척추 관절/목표 슬라이스다.
        let (joints_raw, targets_raw) = unsafe {
            (
                slice::from_raw_parts_mut(spine_joints_xyz_ptr, spine_j_len),
                slice::from_raw_parts(spine_targets_xyz_ptr, spine_t_len),
            )
        };
        let (target_chunks, _) = targets_raw.as_chunks::<3>();
        match solve_ccd_chain_batch_flat(joints_raw, jc, target_chunks, &ccd_cfg) {
            Ok((_, conv, iters)) => {
                converged_spines = conv;
                total_ccd_iters = iters;
            }
            Err(ref err) => return wave2_native_code_from_err(err),
        }
    }

    if summary_len == CROWD_BATCH_SUMMARY_FFI_LEN {
        // SAFETY: null·정렬·비중첩 검증 완료된 `u32[4]` 요약 출력 슬라이스다.
        let summary = unsafe { slice::from_raw_parts_mut(out_summary_ptr, summary_len) };
        summary[0] = u32::try_from(floor_clamped_limbs).unwrap_or(u32::MAX);
        summary[1] = u32::try_from(converged_spines).unwrap_or(u32::MAX);
        summary[2] = u32::try_from(total_ccd_iters).unwrap_or(u32::MAX);
        summary[3] = u32::try_from(overlap_pairs_resolved).unwrap_or(u32::MAX);
    }

    count_to_i32(n)
}

#[inline]
fn wave2_native_code_from_err(err: &DrawingCoreError) -> i32 {
    match err {
        DrawingCoreError::InvalidDimensions { .. } => FFI_ERR_INVALID_DIMENSIONS,
        DrawingCoreError::InvalidParameter { .. } => FFI_ERR_INVALID_PARAMETER,
        DrawingCoreError::BufferLengthMismatch { .. } => FFI_ERR_BUFFER_LENGTH,
        _ => FFI_ERR_OVERFLOW,
    }
}
