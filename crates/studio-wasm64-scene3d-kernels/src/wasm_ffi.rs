//! C-ABI 선형 메모리 FFI 경계 (`wasm64` `i64` 포인터 및 `wasm32` `i32` 포인터 공용).
//!
//! 모든 포인터는 `studio_wasm_ffi_core`의 `FfiRegion`·`regions_alias_free`로
//! null·정렬·길이 오버플로·선형 메모리 경계·쓰기 비중첩을 검증한 뒤에만 슬라이스로 변환한다.

use studio_wasm_ffi_core::{
    alloc_linear_buffer, count_to_i32, ffi_range_valid, free_linear_buffer, ranges_overlap,
    ExclusiveCell, FrameSlabArena,
};

use crate::bvh_cull_indirect::{
    build_and_raycast_flat_bvh_3d, build_flat_bvh_3d, cull_frustum_cutaway_and_pack_indirect,
    raycast_flat_bvh_3d, FrustumCutawayParams, BVH_NODE_BOUNDS_STRIDE, BVH_NODE_META_STRIDE,
    CULL_BOUNDS_NORMAL_STRIDE, CULL_ROLE_GROUP_STRIDE, GROUP_SPAN_U32_STRIDE,
    INDIRECT_DRAW_U32_STRIDE,
};
use crate::live_ink_lt::{
    decode_three_rgba_depth_and_luma, extract_gbuffer_live_ink_u8, render_cel_and_screentone_rgba,
    LiveInkGbufferConfig, LtScreentonePattern, LtToneMode, LtToneRenderConfig,
};
use crate::mesh_sculpt_and_skp::{
    recompute_area_weighted_normals_f32, sculpt_deform_symmetric_f32, skp_dedup_oriented_triangles,
    weld_quantized_vertices_f32, SculptDeformMode, SculptDeformParams,
};
use crate::tile_vram_budget::{plan_vram_residency_actions, stitch_halo_tile_rgba};
use crate::vrm_springbone_morph::{
    accumulate_sparse_morph_targets_simd, settle_vrm_springbone_chains_f32,
    SpringBoneSettleConfig, SPRING_CHAIN_META_STRIDE, SPRING_CHAIN_ROOT_STRIDE,
    SPRING_COLLIDER_STRIDE, SPRING_JOINT_PARAM_STRIDE, SPRING_JOINT_STATE_STRIDE,
};
use crate::{
    map_kernel_error, FFI_ERR_INVALID_DIMENSIONS, FFI_ERR_INVALID_PARAMETER, FFI_ERR_NULL_OR_ALIAS,
    FFI_ERR_OUT_OF_BOUNDS, SCENE3D_KERNELS_ABI_VERSION, SCENE3D_KERNELS_CAPABILITIES,
};

const SLAB_INITIAL_BYTES: usize = 2 * 1024 * 1024;
const SLAB_MAX_BYTES: usize = 32 * 1024 * 1024;

static SLAB: ExclusiveCell<FrameSlabArena> =
    ExclusiveCell::new(FrameSlabArena::new(SLAB_INITIAL_BYTES, SLAB_MAX_BYTES));

const MAX_FFI_REGIONS: usize = 24;

/// 모노모피즘 sret 프레임을 제거하는 초경량 POD FFI 버퍼 기술자.
#[derive(Clone, Copy)]
pub(crate) struct RawReg {
    pub(crate) ptr: usize,
    pub(crate) len: usize,
    pub(crate) shift: u8,
    pub(crate) writable: bool,
}

#[inline]
pub(crate) fn run_ffi(f: impl FnOnce() -> Result<i32, i32>) -> i32 {
    match f() { Ok(v) | Err(v) => v }
}

#[inline(always)]
const fn shift_of<T>() -> u8 {
    assert!(
        core::mem::size_of::<T>() == core::mem::align_of::<T>()
            && core::mem::align_of::<T>().is_power_of_two()
            && core::mem::align_of::<T>() <= 8
    );
    core::mem::align_of::<T>().trailing_zeros() as u8
}

#[inline(always)]
pub(crate) fn reg_r<T>(ptr: *const T, len: usize) -> RawReg {
    RawReg { ptr: ptr as usize, len, shift: shift_of::<T>(), writable: false }
}

#[inline(always)]
pub(crate) fn reg_w<T>(ptr: *mut T, len: usize) -> RawReg {
    RawReg { ptr: ptr as usize, len, shift: shift_of::<T>(), writable: true }
}

/// 모든 FFI 영역의 null·정렬·길이 오버플로·선형 메모리 경계·쓰기 비중첩을 단일 비인라인 함수로 검증한다.
#[inline(never)]
pub(crate) fn check_regions(regs: &[RawReg]) -> Result<(), i32> {
    if regs.len() > MAX_FFI_REGIONS { return Err(FFI_ERR_INVALID_PARAMETER); }
    let mut checked = [(0usize, 0usize, false); MAX_FFI_REGIONS];
    let mut n = 0usize;
    for r in regs {
        if r.len == 0 { continue; }
        let shift = usize::from(r.shift);
        if r.ptr == 0 || (r.ptr & ((1usize << shift) - 1)) != 0 {
            return Err(FFI_ERR_NULL_OR_ALIAS);
        }
        if r.len > ((isize::MAX as usize) >> shift) { return Err(FFI_ERR_OUT_OF_BOUNDS); }
        let bytes = r.len << shift;
        if !ffi_range_valid(r.ptr, bytes) { return Err(FFI_ERR_OUT_OF_BOUNDS); }
        checked[n] = (r.ptr, bytes, r.writable);
        n += 1;
    }
    for i in 0..n {
        let (a_addr, a_bytes, a_w) = checked[i];
        for &(b_addr, b_bytes, b_w) in &checked[i + 1..n] {
            if (a_w || b_w) && ranges_overlap(a_addr, a_bytes, b_addr, b_bytes) {
                return Err(FFI_ERR_NULL_OR_ALIAS);
            }
        }
    }
    Ok(())
}

/// `u32 × u32` 곱셈(`wasm64` 무실패·`u128` 오버플로 프레임 제거, `wasm32` 32비트 범위 검사).
#[inline]
pub(crate) fn cmul_u32(a: u32, b: u32) -> Result<usize, i32> {
    let prod = u64::from(a) * u64::from(b);
    #[cfg(target_pointer_width = "64")]
    { Ok(prod as usize) }
    #[cfg(not(target_pointer_width = "64"))]
    { usize::try_from(prod).map_err(|_| FFI_ERR_INVALID_DIMENSIONS) }
}

/// 작은 양의 컴파일타임 상수 배수 곱셈(`usize::MAX / k` 단일 비교로 `u128` 곱셈 회피).
#[inline]
pub(crate) fn cmul_const(a: usize, k: usize) -> Result<usize, i32> {
    if a > usize::MAX / k { Err(FFI_ERR_INVALID_DIMENSIONS) } else { Ok(a * k) }
}

/// 범용 `usize × usize` 오버플로 검사 곱셈(단일 비인라인 본문 공유).
#[inline(never)]
pub(crate) fn cmul(a: usize, b: usize) -> Result<usize, i32> {
    a.checked_mul(b).ok_or(FFI_ERR_INVALID_DIMENSIONS)
}

#[inline]
pub(crate) unsafe fn ro<'a, T>(ptr: *const T, len: usize) -> &'a [T] {
    if len == 0 { &[] } else { unsafe { core::slice::from_raw_parts(ptr, len) } }
}

#[inline]
pub(crate) unsafe fn rw<'a, T>(ptr: *mut T, len: usize) -> &'a mut [T] {
    if len == 0 { &mut [] } else { unsafe { core::slice::from_raw_parts_mut(ptr, len) } }
}

#[inline]
pub(crate) unsafe fn opt_ro<'a, T>(ptr: *const T, len: usize) -> Option<&'a [T]> {
    if ptr.is_null() || len == 0 { None } else { Some(unsafe { core::slice::from_raw_parts(ptr, len) }) }
}

#[inline]
pub(crate) unsafe fn opt_rw<'a, T>(ptr: *mut T, len: usize) -> Option<&'a mut [T]> {
    if ptr.is_null() || len == 0 { None } else { Some(unsafe { core::slice::from_raw_parts_mut(ptr, len) }) }
}

/// 3D 커널 ABI 버전(`1`)을 반환한다.
#[no_mangle]
pub extern "C" fn wasm_scene3d_kernels_abi_version() -> u32 {
    SCENE3D_KERNELS_ABI_VERSION
}

/// 5대 3D 커널 기능 비트마스크(`0x1F`)를 반환한다.
#[no_mangle]
pub extern "C" fn wasm_scene3d_kernels_capabilities() -> u32 {
    SCENE3D_KERNELS_CAPABILITIES
}

/// 선형 메모리 포인터 비트폭(`wasm64` = 64, `wasm32` = 32)을 반환한다.
#[no_mangle]
pub extern "C" fn wasm_pointer_width_bits() -> u32 {
    usize::BITS
}

/// `bytes` 크기, `align` 정렬(최소 16바이트, 2의 거듭제곱)의 선형 메모리 버퍼를 할당한다.
#[no_mangle]
pub extern "C" fn wasm_alloc(bytes: usize, align: usize) -> *mut u8 {
    alloc_linear_buffer(bytes, align, false)
}

/// `wasm_alloc`으로 할당한 선형 메모리 버퍼를 해제한다.
///
/// # Safety
/// `ptr`은 동일 `(bytes, align)`으로 `wasm_alloc`이 반환한 포인터이거나 null이어야 한다.
#[no_mangle]
pub unsafe extern "C" fn wasm_free(ptr: *mut u8, bytes: usize, align: usize) {
    // SAFETY: 호출자가 동일 `(bytes, align)` 할당 포인터를 전달했다.
    unsafe { free_linear_buffer(ptr, bytes, align) };
}

/// 영속 프레임 슬랩 아레나(초기 2MiB, 최대 32MiB)에서 `align` 정렬 `byte_len` 바이트를 할당한다.
///
/// # Safety
/// null 확인 후 사용하며 `wasm_reset_slab_arena` 이후에는 역참조하지 않는다.
#[no_mangle]
pub unsafe extern "C" fn wasm_alloc_slab(byte_len: u32, align: u32) -> *mut u8 {
    SLAB.lock().alloc(byte_len as usize, align as usize)
}

/// 프레임 슬랩 아레나를 O(1) 리셋하고 누적 리셋 횟수를 반환한다.
#[no_mangle]
pub extern "C" fn wasm_reset_slab_arena() -> u32 {
    SLAB.lock().reset()
}

/// 현재 프레임 슬랩 아레나 사용 바이트 수를 반환한다.
#[no_mangle]
pub extern "C" fn wasm_slab_arena_used_bytes() -> u32 {
    SLAB.lock().used_bytes().min(u32::MAX as usize) as u32
}

/// SKP 동일 방향 중복 삼각형 제거 FFI (`out_meta_ptr`: `[kept_index_count, removed_triangles, skipped]`).
///
/// # Safety
/// 모든 포인터는 지정 길이·정렬·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_scene3d_skp_dedup_oriented_triangles(
    positions_ptr: *const f32, normals_ptr: *const f32, uvs_ptr: *const f32,
    vertex_count: u32, indices_ptr: *const u32, index_count: u32,
    max_triangles: u32, out_indices_ptr: *mut u32, out_meta_ptr: *mut u32,
) -> i32 {
    run_ffi(|| {
        let pos_len = cmul_u32(vertex_count, 3)?;
        let uv_len = cmul_u32(vertex_count, 2)?;
        let i_cnt = index_count as usize;
        let meta_len = if out_meta_ptr.is_null() { 0 } else { 3 };
        check_regions(&[
            reg_r(positions_ptr, pos_len), reg_r(normals_ptr, pos_len),
            reg_r(uvs_ptr, uv_len), reg_r(indices_ptr, i_cnt),
            reg_w(out_indices_ptr, i_cnt), reg_w(out_meta_ptr, meta_len),
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (positions, normals, uvs, indices, out_indices, out_meta) = unsafe {
            (ro(positions_ptr, pos_len), ro(normals_ptr, pos_len), ro(uvs_ptr, uv_len),
             ro(indices_ptr, i_cnt), rw(out_indices_ptr, i_cnt), rw(out_meta_ptr, meta_len))
        };
        let s = skp_dedup_oriented_triangles(
            positions, normals, uvs, indices, max_triangles as usize, out_indices,
        ).map_err(map_kernel_error)?;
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
    positions_ptr: *mut f32, normals_ptr: *const f32, vertex_count: u32,
    csr_offsets_ptr: *const u32, csr_neighbors_ptr: *const u32, csr_neighbor_count: u32,
    mode: u32, symmetry_mask: u32, params_ptr: *const f32,
) -> i32 {
    run_ffi(|| {
        let sculpt_mode = SculptDeformMode::from_u32(mode).ok_or(FFI_ERR_INVALID_PARAMETER)?;
        let v_cnt = vertex_count as usize;
        let pos_len = cmul_u32(vertex_count, 3)?;
        let norm_len = if normals_ptr.is_null() { 0 } else { pos_len };
        let off_len = if csr_offsets_ptr.is_null() { 0 } else { v_cnt.saturating_add(1) };
        let nbr_len = if csr_neighbors_ptr.is_null() { 0 } else { csr_neighbor_count as usize };
        check_regions(&[
            reg_w(positions_ptr, pos_len), reg_r(normals_ptr, norm_len),
            reg_r(csr_offsets_ptr, off_len), reg_r(csr_neighbors_ptr, nbr_len),
            reg_r(params_ptr, 11),
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (positions, normals, offsets, neighbors, p) = unsafe {
            (rw(positions_ptr, pos_len), opt_ro(normals_ptr, norm_len),
             opt_ro(csr_offsets_ptr, off_len), opt_ro(csr_neighbors_ptr, nbr_len),
             ro(params_ptr, 11))
        };
        let cfg = SculptDeformParams {
            mode: sculpt_mode, symmetry_mask,
            center: [p[0], p[1], p[2]], delta: [p[3], p[4], p[5]],
            brush_normal: [p[6], p[7], p[8]], radius: p[9], strength: p[10],
        };
        sculpt_deform_symmetric_f32(positions, normals, offsets, neighbors, &cfg)
            .map(count_to_i32).map_err(map_kernel_error)
    })
}

/// 면적 가중 정점 법선 재계산 FFI.
///
/// # Safety
/// 모든 포인터는 지정 길이·정렬·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
pub unsafe extern "C" fn wasm_scene3d_recompute_area_weighted_normals_f32(
    positions_ptr: *const f32, vertex_count: u32,
    indices_ptr: *const u32, index_count: u32, out_normals_ptr: *mut f32,
) -> i32 {
    run_ffi(|| {
        let pos_len = cmul_u32(vertex_count, 3)?;
        let i_cnt = index_count as usize;
        check_regions(&[
            reg_r(positions_ptr, pos_len), reg_r(indices_ptr, i_cnt),
            reg_w(out_normals_ptr, pos_len),
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (positions, indices, out_normals) = unsafe {
            (ro(positions_ptr, pos_len), ro(indices_ptr, i_cnt), rw(out_normals_ptr, pos_len))
        };
        recompute_area_weighted_normals_f32(positions, indices, out_normals)
            .map(count_to_i32).map_err(map_kernel_error)
    })
}

/// 양자화 격자 정점 용접 FFI.
///
/// # Safety
/// 모든 포인터는 지정 길이·정렬·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_scene3d_weld_quantized_vertices_f32(
    positions_ptr: *const f32, vertex_count: u32, indices_ptr: *const u32, index_count: u32,
    epsilon: f32, out_positions_ptr: *mut f32, out_indices_ptr: *mut u32, out_remap_ptr: *mut u32,
) -> i32 {
    run_ffi(|| {
        let v_cnt = vertex_count as usize;
        let i_cnt = index_count as usize;
        let pos_len = cmul_u32(vertex_count, 3)?;
        let remap_len = if out_remap_ptr.is_null() { 0 } else { v_cnt };
        check_regions(&[
            reg_r(positions_ptr, pos_len), reg_r(indices_ptr, i_cnt),
            reg_w(out_positions_ptr, pos_len), reg_w(out_indices_ptr, i_cnt),
            reg_w(out_remap_ptr, remap_len),
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (positions, indices, out_pos, out_idx, out_remap) = unsafe {
            (ro(positions_ptr, pos_len), ro(indices_ptr, i_cnt),
             rw(out_positions_ptr, pos_len), rw(out_indices_ptr, i_cnt),
             opt_rw(out_remap_ptr, remap_len))
        };
        weld_quantized_vertices_f32(positions, indices, epsilon, out_pos, out_idx, out_remap)
            .map(count_to_i32).map_err(map_kernel_error)
    })
}

/// Three `RGBADepthPacking` + Rec.709 휘도 단일 패스 디코드 FFI.
///
/// # Safety
/// 모든 비-null 포인터는 지정 크기·정렬·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_scene3d_decode_three_rgba_depth_and_luma(
    width: u32, height: u32, depth_rgba_ptr: *const u8, color_rgba_ptr: *const u8,
    flip_flags: u32, out_depth_ptr: *mut f32, out_luma_ptr: *mut f32,
) -> i32 {
    run_ffi(|| {
        let pixels = cmul_u32(width, height)?;
        let rgba_bytes = cmul_const(pixels, 4)?;
        let d_in = if depth_rgba_ptr.is_null() { 0 } else { rgba_bytes };
        let c_in = if color_rgba_ptr.is_null() { 0 } else { rgba_bytes };
        let d_out = if out_depth_ptr.is_null() { 0 } else { pixels };
        let l_out = if out_luma_ptr.is_null() { 0 } else { pixels };
        check_regions(&[
            reg_r(depth_rgba_ptr, d_in), reg_r(color_rgba_ptr, c_in),
            reg_w(out_depth_ptr, d_out), reg_w(out_luma_ptr, l_out),
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (depth_rgba, color_rgba, out_depth, out_luma) = unsafe {
            (opt_ro(depth_rgba_ptr, d_in), opt_ro(color_rgba_ptr, c_in),
             opt_rw(out_depth_ptr, d_out), opt_rw(out_luma_ptr, l_out))
        };
        decode_three_rgba_depth_and_luma(
            width as usize, height as usize, depth_rgba, color_rgba, flip_flags, out_depth, out_luma,
        ).map(count_to_i32).map_err(map_kernel_error)
    })
}

/// G-Buffer Live Ink 선화 응답(`u8`) 추출 FFI (`params_ptr`: 7×f32).
///
/// # Safety
/// 모든 포인터는 지정 길이·정렬·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_scene3d_extract_gbuffer_live_ink_u8(
    width: u32, height: u32, depth_ptr: *const f32, normal_rgba_ptr: *const u8,
    luma_ptr: *const f32, params_ptr: *const f32, flags: u32, out_ink_ptr: *mut u8,
) -> i32 {
    run_ffi(|| {
        let pixels = cmul_u32(width, height)?;
        let rgba_bytes = cmul_const(pixels, 4)?;
        let luma_len = if luma_ptr.is_null() { 0 } else { pixels };
        check_regions(&[
            reg_r(depth_ptr, pixels), reg_r(normal_rgba_ptr, rgba_bytes),
            reg_r(luma_ptr, luma_len), reg_r(params_ptr, 7), reg_w(out_ink_ptr, pixels),
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (depth, normal_rgba, luma, p, out_ink) = unsafe {
            (ro(depth_ptr, pixels), ro(normal_rgba_ptr, rgba_bytes),
             opt_ro(luma_ptr, luma_len), ro(params_ptr, 7), rw(out_ink_ptr, pixels))
        };
        let cfg = LiveInkGbufferConfig {
            depth_threshold: p[0], depth_softness: p[1], crease_cos: p[2],
            line_strength: p[3], near_width_px: p[4], far_width_px: p[5],
            luma_weight: p[6], hidden_line_removal: (flags & 1) != 0,
        };
        extract_gbuffer_live_ink_u8(width as usize, height as usize, depth, normal_rgba, luma, &cfg, out_ink)
            .map(count_to_i32).map_err(map_kernel_error)
    })
}

/// 채도 보존 셀 양자화 및 안티에일리어싱 회전 망점 RGBA 렌더 FFI (`params_ptr`: 5×f32).
///
/// # Safety
/// 모든 포인터는 지정 길이·정렬·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_scene3d_render_cel_and_screentone_rgba(
    width: u32, height: u32, color_rgba_ptr: *const u8, luma_ptr: *const f32,
    mode: u32, pattern: u32, levels: u32, window_x: u32, window_y: u32,
    params_ptr: *const f32, out_rgba_ptr: *mut u8,
) -> i32 {
    run_ffi(|| {
        let tone_mode = LtToneMode::from_u32(mode).ok_or(FFI_ERR_INVALID_PARAMETER)?;
        let pat = LtScreentonePattern::from_u32(pattern).ok_or(FFI_ERR_INVALID_PARAMETER)?;
        let pixels = cmul_u32(width, height)?;
        let rgba_bytes = cmul_const(pixels, 4)?;
        check_regions(&[
            reg_r(color_rgba_ptr, rgba_bytes), reg_r(luma_ptr, pixels),
            reg_r(params_ptr, 5), reg_w(out_rgba_ptr, rgba_bytes),
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (color_rgba, luma, p, out_rgba) = unsafe {
            (ro(color_rgba_ptr, rgba_bytes), ro(luma_ptr, pixels),
             ro(params_ptr, 5), rw(out_rgba_ptr, rgba_bytes))
        };
        let cfg = LtToneRenderConfig {
            mode: tone_mode, pattern: pat, levels, opacity: p[0], frequency: p[1],
            angle_degrees: p[2], wave_amount: p[3], ink_strength: p[4], window_x, window_y,
        };
        render_cel_and_screentone_rgba(width as usize, height as usize, color_rgba, luma, &cfg, out_rgba)
            .map(count_to_i32).map_err(map_kernel_error)
    })
}

/// 6평면 절두체 컬링 + 시선 가림 Cutaway + 4단 LOD + WebGPU `DrawIndexedIndirect` 패킹 FFI.
///
/// # Safety
/// 모든 포인터는 지정 길이·정렬·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_scene3d_cull_frustum_cutaway_and_pack_indirect(
    view_proj_ptr: *const f32, cam_lod_ptr: *const f32, flags: u32, object_count: u32,
    bounds_and_normals_ptr: *const f32, roles_and_groups_ptr: *const u32, draw_templates_ptr: *const u32,
    out_visibility_ptr: *mut u8, out_opacity_ptr: *mut f32, out_lod_ptr: *mut u8,
    out_indirect_ptr: *mut u32, out_group_spans_ptr: *mut u32, max_group_spans: u32,
    out_stats_ptr: *mut u32,
) -> i32 {
    run_ffi(|| {
        let n = object_count as usize;
        let bn_len = cmul_u32(object_count, CULL_BOUNDS_NORMAL_STRIDE as u32)?;
        let rg_len = cmul_u32(object_count, CULL_ROLE_GROUP_STRIDE as u32)?;
        let ind_len = cmul_u32(object_count, INDIRECT_DRAW_U32_STRIDE as u32)?;
        let spans_len = if out_group_spans_ptr.is_null() {
            0
        } else {
            cmul_u32(max_group_spans, GROUP_SPAN_U32_STRIDE as u32)?
        };
        let stats_len = if out_stats_ptr.is_null() { 0 } else { 3 };
        check_regions(&[
            reg_r(view_proj_ptr, 16), reg_r(cam_lod_ptr, 10),
            reg_r(bounds_and_normals_ptr, bn_len), reg_r(roles_and_groups_ptr, rg_len),
            reg_r(draw_templates_ptr, ind_len), reg_w(out_visibility_ptr, n),
            reg_w(out_opacity_ptr, n), reg_w(out_lod_ptr, n),
            reg_w(out_indirect_ptr, ind_len), reg_w(out_group_spans_ptr, spans_len),
            reg_w(out_stats_ptr, stats_len),
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (vp_s, cl_s, bn_s, rg_s, dt_s, vis_s, op_s, lod_s, ind_s, sp_s, st_s) = unsafe {
            (ro(view_proj_ptr, 16), ro(cam_lod_ptr, 10), ro(bounds_and_normals_ptr, bn_len),
             ro(roles_and_groups_ptr, rg_len), ro(draw_templates_ptr, ind_len),
             rw(out_visibility_ptr, n), rw(out_opacity_ptr, n), rw(out_lod_ptr, n),
             rw(out_indirect_ptr, ind_len), opt_rw(out_group_spans_ptr, spans_len),
             rw(out_stats_ptr, stats_len))
        };
        let mut vp = [0.0f32; 16];
        vp.copy_from_slice(vp_s);
        let cfg = FrustumCutawayParams {
            camera_pos: [cl_s[0], cl_s[1], cl_s[2]], target_pos: [cl_s[3], cl_s[4], cl_s[5]],
            lod_distances_m: [cl_s[6], cl_s[7], cl_s[8]], cutaway_opacity: cl_s[9], flags,
        };
        let s = cull_frustum_cutaway_and_pack_indirect(
            &vp, &cfg, bn_s, rg_s, dt_s, vis_s, op_s, lod_s, ind_s, sp_s,
        ).map_err(map_kernel_error)?;
        if st_s.len() == 3 {
            st_s[0] = s.visible_draw_count as u32;
            st_s[1] = s.cutaway_count as u32;
            st_s[2] = s.group_count as u32;
        }
        Ok(count_to_i32(s.visible_draw_count))
    })
}

/// 3D AABB Binned-SAH Flat-BVH 단독 구축 FFI.
///
/// # Safety
/// 모든 포인터는 지정 길이·정렬·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
pub unsafe extern "C" fn wasm_scene3d_build_flat_bvh_3d(
    prim_aabbs_ptr: *const f32, prim_count: u32,
    out_nodes_bounds_ptr: *mut f32, out_nodes_meta_ptr: *mut u32, out_prim_indices_ptr: *mut u32,
) -> i32 {
    run_ffi(|| {
        let p_cnt = prim_count as usize;
        if p_cnt == 0 { return Ok(0); }
        let aabb_len = cmul_u32(prim_count, 6)?;
        let max_nodes = cmul_u32(prim_count, 2)?.checked_sub(1).ok_or(FFI_ERR_INVALID_DIMENSIONS)?;
        let nb_len = cmul_const(max_nodes, BVH_NODE_BOUNDS_STRIDE)?;
        let nm_len = cmul_const(max_nodes, BVH_NODE_META_STRIDE)?;
        check_regions(&[
            reg_r(prim_aabbs_ptr, aabb_len), reg_w(out_nodes_bounds_ptr, nb_len),
            reg_w(out_nodes_meta_ptr, nm_len), reg_w(out_prim_indices_ptr, p_cnt),
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (aabbs, nb, nm, pi) = unsafe {
            (ro(prim_aabbs_ptr, aabb_len), rw(out_nodes_bounds_ptr, nb_len),
             rw(out_nodes_meta_ptr, nm_len), rw(out_prim_indices_ptr, p_cnt))
        };
        build_flat_bvh_3d(aabbs, nb, nm, pi).map(count_to_i32).map_err(map_kernel_error)
    })
}

/// 구축된 Flat-BVH 레이캐스트 FFI (`ray_params_ptr`: 8×f32).
///
/// # Safety
/// 모든 포인터는 지정 길이·정렬·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_scene3d_raycast_flat_bvh_3d(
    nodes_bounds_ptr: *const f32, nodes_meta_ptr: *const u32, node_count: u32,
    prim_indices_ptr: *const u32, prim_count: u32, ray_params_ptr: *const f32,
    out_hit_prims_ptr: *mut u32, max_hits: u32,
) -> i32 {
    run_ffi(|| {
        let n_cnt = node_count as usize;
        let nb_len = cmul_u32(node_count, BVH_NODE_BOUNDS_STRIDE as u32)?;
        let nm_len = cmul_u32(node_count, BVH_NODE_META_STRIDE as u32)?;
        let p_cnt = prim_count as usize;
        let h_cap = max_hits as usize;
        check_regions(&[
            reg_r(nodes_bounds_ptr, nb_len), reg_r(nodes_meta_ptr, nm_len),
            reg_r(prim_indices_ptr, p_cnt), reg_r(ray_params_ptr, 8),
            reg_w(out_hit_prims_ptr, h_cap),
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (nb, nm, pi, ray, hits) = unsafe {
            (ro(nodes_bounds_ptr, nb_len), ro(nodes_meta_ptr, nm_len),
             ro(prim_indices_ptr, p_cnt), ro(ray_params_ptr, 8), rw(out_hit_prims_ptr, h_cap))
        };
        raycast_flat_bvh_3d(
            nb, nm, n_cnt, pi, [ray[0], ray[1], ray[2]], [ray[3], ray[4], ray[5]],
            ray[6], ray[7], hits,
        ).map(count_to_i32).map_err(map_kernel_error)
    })
}

/// 3D AABB Binned-SAH Flat-BVH 원샷 구축+레이캐스트 FFI.
///
/// # Safety
/// 모든 포인터는 지정 길이·정렬·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_scene3d_build_and_raycast_flat_bvh_3d(
    prim_aabbs_ptr: *const f32, prim_count: u32, ray_params_ptr: *const f32,
    out_nodes_bounds_ptr: *mut f32, out_nodes_meta_ptr: *mut u32, out_prim_indices_ptr: *mut u32,
    out_hit_prims_ptr: *mut u32, max_hits: u32, out_node_count_ptr: *mut u32,
) -> i32 {
    run_ffi(|| {
        let p_cnt = prim_count as usize;
        if p_cnt == 0 { return Ok(0); }
        let aabb_len = cmul_u32(prim_count, 6)?;
        let max_nodes = cmul_u32(prim_count, 2)?.checked_sub(1).ok_or(FFI_ERR_INVALID_DIMENSIONS)?;
        let nb_len = cmul_const(max_nodes, BVH_NODE_BOUNDS_STRIDE)?;
        let nm_len = cmul_const(max_nodes, BVH_NODE_META_STRIDE)?;
        let h_cap = max_hits as usize;
        let nc_len = if out_node_count_ptr.is_null() { 0 } else { 1 };
        check_regions(&[
            reg_r(prim_aabbs_ptr, aabb_len), reg_r(ray_params_ptr, 8),
            reg_w(out_nodes_bounds_ptr, nb_len), reg_w(out_nodes_meta_ptr, nm_len),
            reg_w(out_prim_indices_ptr, p_cnt), reg_w(out_hit_prims_ptr, h_cap),
            reg_w(out_node_count_ptr, nc_len),
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (aabbs, ray, nb, nm, pi, hits, nc) = unsafe {
            (ro(prim_aabbs_ptr, aabb_len), ro(ray_params_ptr, 8),
             rw(out_nodes_bounds_ptr, nb_len), rw(out_nodes_meta_ptr, nm_len),
             rw(out_prim_indices_ptr, p_cnt), rw(out_hit_prims_ptr, h_cap),
             rw(out_node_count_ptr, nc_len))
        };
        let (nodes, hit_cnt) = build_and_raycast_flat_bvh_3d(
            aabbs, [ray[0], ray[1], ray[2]], [ray[3], ray[4], ray[5]],
            ray[6], ray[7], nb, nm, pi, hits,
        ).map_err(map_kernel_error)?;
        if nc.len() == 1 { nc[0] = nodes as u32; }
        Ok(count_to_i32(hit_cnt))
    })
}

/// VRM 스프링본 다중 스텝 일괄 정착 FFI (`sim_params_ptr`: 9×f32).
///
/// # Safety
/// 모든 포인터는 지정 길이·정렬·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_scene3d_settle_vrm_springbone_chains_f32(
    chain_meta_ptr: *const u32, chain_roots_ptr: *const f32, chain_count: u32,
    joint_params_ptr: *const f32, joint_state_ptr: *mut f32, joint_count: u32,
    colliders_ptr: *const f32, collider_count: u32, sim_params_ptr: *const f32,
    max_steps: u32, start_step_index: u32, collision_iterations: u32, wind_seed: i32,
    out_world_quats_ptr: *mut f32, out_summary_ptr: *mut f32,
) -> i32 {
    run_ffi(|| {
        let cm_len = cmul_u32(chain_count, SPRING_CHAIN_META_STRIDE as u32)?;
        let cr_len = cmul_u32(chain_count, SPRING_CHAIN_ROOT_STRIDE as u32)?;
        let jp_len = cmul_u32(joint_count, SPRING_JOINT_PARAM_STRIDE as u32)?;
        let js_len = cmul_u32(joint_count, SPRING_JOINT_STATE_STRIDE as u32)?;
        let col_len = cmul_u32(collider_count, SPRING_COLLIDER_STRIDE as u32)?;
        let q_len = if out_world_quats_ptr.is_null() { 0 } else { cmul_u32(joint_count, 4)? };
        let sum_len = if out_summary_ptr.is_null() { 0 } else { 2 };
        check_regions(&[
            reg_r(chain_meta_ptr, cm_len), reg_r(chain_roots_ptr, cr_len),
            reg_r(joint_params_ptr, jp_len), reg_w(joint_state_ptr, js_len),
            reg_r(colliders_ptr, col_len), reg_r(sim_params_ptr, 9),
            reg_w(out_world_quats_ptr, q_len), reg_w(out_summary_ptr, sum_len),
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (cm, cr, jp, js, cols, sp, quats, summary_out) = unsafe {
            (ro(chain_meta_ptr, cm_len), ro(chain_roots_ptr, cr_len),
             ro(joint_params_ptr, jp_len), rw(joint_state_ptr, js_len),
             ro(colliders_ptr, col_len), ro(sim_params_ptr, 9),
             opt_rw(out_world_quats_ptr, q_len), rw(out_summary_ptr, sum_len))
        };
        let cfg = SpringBoneSettleConfig {
            dt: f64::from(sp[0]), settle_eps: f64::from(sp[1]),
            max_steps, start_step_index, collision_iterations,
            wind_dir: [f64::from(sp[2]), f64::from(sp[3]), f64::from(sp[4])],
            wind_strength: f64::from(sp[5]), wind_turbulence: f64::from(sp[6]),
            wind_seed, wind_phase: f64::from(sp[7]), wind_phase_step: f64::from(sp[8]),
        };
        let res = settle_vrm_springbone_chains_f32(cm, cr, jp, js, cols, &cfg, quats)
            .map_err(map_kernel_error)?;
        if summary_out.len() == 2 {
            summary_out[0] = res.max_delta;
            summary_out[1] = if res.settled { 1.0 } else { 0.0 };
        }
        Ok(count_to_i32(res.steps_executed as usize))
    })
}

/// 활성 가중치 희소 모프 타깃 델타 SIMD128 누적 FFI.
///
/// # Safety
/// 모든 포인터는 지정 길이·정렬·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_scene3d_accumulate_sparse_morph_targets_simd(
    base_positions_ptr: *const f32, coord_count: u32, target_deltas_ptr: *const f32,
    weights_ptr: *const f32, target_count: u32, weight_eps: f32, out_positions_ptr: *mut f32,
) -> i32 {
    run_ffi(|| {
        let c_cnt = coord_count as usize;
        let t_cnt = target_count as usize;
        let delta_len = cmul_u32(coord_count, target_count)?;
        check_regions(&[
            reg_r(base_positions_ptr, c_cnt), reg_r(target_deltas_ptr, delta_len),
            reg_r(weights_ptr, t_cnt), reg_w(out_positions_ptr, c_cnt),
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (base, deltas, weights, out) = unsafe {
            (ro(base_positions_ptr, c_cnt), ro(target_deltas_ptr, delta_len),
             ro(weights_ptr, t_cnt), rw(out_positions_ptr, c_cnt))
        };
        accumulate_sparse_morph_targets_simd(base, deltas, weights, weight_eps, out)
            .map(count_to_i32).map_err(map_kernel_error)
    })
}

/// 텍스처 VRAM 레지던시 액션 플래너 FFI (`out_totals_ptr`: 3×u64).
///
/// # Safety
/// 모든 포인터는 지정 길이·정렬·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_scene3d_plan_vram_residency_actions(
    tex_bytes_ptr: *const u32, distances_m_ptr: *const f32, visible_flags_ptr: *const u8,
    last_used_ticks_ptr: *const u32, pinned_flags_ptr: *const u8, texture_count: u32,
    current_tick: u32, budget_bytes: u64,
    out_actions_ptr: *mut u8, out_saved_bytes_ptr: *mut u32, out_totals_ptr: *mut u64,
) -> i32 {
    run_ffi(|| {
        let n = texture_count as usize;
        let totals_len = if out_totals_ptr.is_null() { 0 } else { 3 };
        check_regions(&[
            reg_r(tex_bytes_ptr, n), reg_r(distances_m_ptr, n),
            reg_r(visible_flags_ptr, n), reg_r(last_used_ticks_ptr, n),
            reg_r(pinned_flags_ptr, n), reg_w(out_actions_ptr, n),
            reg_w(out_saved_bytes_ptr, n), reg_w(out_totals_ptr, totals_len),
        ])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (tb, dist, vis, ticks, pin, acts, saved, totals) = unsafe {
            (ro(tex_bytes_ptr, n), ro(distances_m_ptr, n), ro(visible_flags_ptr, n),
             ro(last_used_ticks_ptr, n), ro(pinned_flags_ptr, n),
             rw(out_actions_ptr, n), rw(out_saved_bytes_ptr, n), rw(out_totals_ptr, totals_len))
        };
        let res = plan_vram_residency_actions(
            tb, dist, vis, ticks, pin, current_tick, budget_bytes, acts, saved,
        ).map_err(map_kernel_error)?;
        if totals.len() == 3 {
            totals[0] = res.initial_bytes;
            totals[1] = res.final_resident_bytes;
            totals[2] = res.total_saved_bytes;
        }
        let downgraded = (res.action_counts[1] + res.action_counts[2] + res.action_counts[3]) as usize;
        Ok(count_to_i32(downgraded))
    })
}

/// 오버랩 헤일로 타일 RGBA 무이음새 크롭·스티칭 FFI.
///
/// # Safety
/// 입출력 포인터는 지정 크기·비중첩 유효 선형 메모리여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_scene3d_stitch_halo_tile_rgba(
    tile_rgba_ptr: *const u8, tile_w: u32, tile_h: u32, crop_x: u32, crop_y: u32,
    copy_w: u32, copy_h: u32, dst_rgba_ptr: *mut u8, full_w: u32, full_h: u32,
    dst_x: u32, dst_y: u32,
) -> i32 {
    run_ffi(|| {
        let tile_bytes = cmul_const(cmul_u32(tile_w, tile_h)?, 4)?;
        let full_bytes = cmul_const(cmul_u32(full_w, full_h)?, 4)?;
        check_regions(&[reg_r(tile_rgba_ptr, tile_bytes), reg_w(dst_rgba_ptr, full_bytes)])?;
        // SAFETY: 전 영역 검증 및 비중첩 확인 완료.
        let (tile, dst) = unsafe { (ro(tile_rgba_ptr, tile_bytes), rw(dst_rgba_ptr, full_bytes)) };
        stitch_halo_tile_rgba(
            tile, tile_w as usize, tile_h as usize, crop_x as usize, crop_y as usize,
            copy_w as usize, copy_h as usize, dst, full_w as usize, full_h as usize,
            dst_x as usize, dst_y as usize,
        ).map(count_to_i32).map_err(map_kernel_error)
    })
}
