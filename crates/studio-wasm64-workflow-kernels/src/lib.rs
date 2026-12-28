//! ToonStudio 순수 `#![no_std] + alloc` 워크플로우·브러시 가속 커널 (`wasm64` memory64 + `wasm32`).
//!
//! - 외부 크레이트 의존성 0개 (`[dependencies]` 비어 있음).
//! - 핵심 알고리즘 모듈(`auto_color_regions`, `panel_projection`, `geometry_and_crc`, `brush_hotpath_kernels`)은
//!   `#![forbid(unsafe_code)]`로 유지하고, C-ABI 선형 메모리 포인터 경계만 `wasm_ffi` / `brush_hotpath_ffi`에 격리한다.

#![cfg_attr(target_family = "wasm", no_std)]
#![cfg_attr(target_arch = "wasm64", feature(simd_wasm64))]
#![deny(unsafe_code)]

extern crate alloc;

#[cfg(target_family = "wasm")]
mod allocator;

#[cfg(any(target_family = "wasm", test))]
mod free_list_validation;

pub mod auto_color_regions;
pub mod brush_hlc_codec;
pub mod brush_hotpath_ffi;
pub mod brush_hotpath_kernels;
pub mod geometry_and_crc;
pub mod panel_projection;
pub mod physics_particle_ffi;
pub mod physics_particle_kernel;
mod physics_particle_math;
mod scratch_pool;
mod simd_ops;
mod slab_arena;

pub use auto_color_regions::{
    is_boundary_ink_pixel, label_auto_color_regions, WorkflowKernelError, BOUNDARY_LABEL,
    COMPONENT_SUMMARY_STRIDE,
};
pub use brush_hotpath_ffi::{
    wasm_workflow_decode_hlc_stroke_leb128, wasm_workflow_encode_hlc_stroke_leb128,
    wasm_workflow_filter_1euro_catmull_rom, HLC_DECODE_META_U64_LEN, ONE_EURO_FFI_PARAM_LEN,
};
pub use brush_hotpath_kernels::{
    decode_hlc_stroke_zigzag_leb128, encode_hlc_stroke_zigzag_leb128,
    filter_1euro_catmull_rom_subdivide, DecodedHlcStrokeHeader, OneEuroSplineConfig,
    BRUSH_SAMPLE_XYTP_STRIDE, HLC_STROKE_CRC_BYTES, HLC_STROKE_HEADER_BYTES,
};
pub use geometry_and_crc::{aabb_overlap_sweep, crc32_ieee_slice, eval_catmull_rom_batch};
pub use panel_projection::{panel_ink_projection, PANEL_TRANSPARENT_ALPHA};
pub use physics_particle_ffi::{
    wasm_workflow_physics_particle_step_batch, PHYSICS_CONFIG_F64_LEN, PHYSICS_CONFIG_U32_LEN,
    PHYSICS_GLOBAL_CHAOS_OUT_LEN,
};
pub use physics_particle_kernel::{
    deterministic_signed, deterministic_unit, mix32, sample_flow_height, sample_flow_vector,
    simulate_physics_particle_batch, spring_edge_count, spring_edge_endpoints,
    PhysicsExpressionConfig, PhysicsExpressionSource, PhysicsFlowField, PhysicsParticleConfig,
    PhysicsParticleMode, PhysicsSpringTopology, MAX_PHYSICS_FLOW_CELLS, MAX_PHYSICS_PARTICLES,
    PHYSICS_CONNECTOR_F32_STRIDE, PHYSICS_FLAG_INIT_SPAWN_STATE, PHYSICS_FLAG_USE_FLOW_FIELD,
    PHYSICS_POINT_OUTPUT_F32_STRIDE, PHYSICS_STATE_LANE_COUNT, PHYSICS_STATION_STRIDE,
};

/// FFI ABI 버전 번호.
pub const WORKFLOW_KERNELS_ABI_VERSION: u32 = 1;

/// 최소 선형 메모리 할당 정렬(16바이트).
pub(crate) const WASM_ALLOC_MIN_ALIGN: usize = 16;

/// FFI 오류 코드 규약 (음수는 오류, 0 이상은 정상 결과 수).
pub const FFI_ERR_NULL_OR_ALIAS: i32 = -1;
pub const FFI_ERR_INVALID_DIMENSIONS: i32 = -2;
pub const FFI_ERR_INVALID_PARAMETER: i32 = -3;
pub const FFI_ERR_BUFFER_LENGTH: i32 = -4;
pub const FFI_ERR_OUT_OF_BOUNDS: i32 = -5;
pub const FFI_ERR_COMPONENT_BUDGET_EXCEEDED: i32 = -6;
pub const FFI_ERR_ALLOC_FAILED: i32 = -7;

pub(crate) fn map_kernel_error(err: WorkflowKernelError) -> i32 {
    match err {
        WorkflowKernelError::InvalidDimensions => FFI_ERR_INVALID_DIMENSIONS,
        WorkflowKernelError::InvalidParameter => FFI_ERR_INVALID_PARAMETER,
        WorkflowKernelError::BufferLengthMismatch => FFI_ERR_BUFFER_LENGTH,
        WorkflowKernelError::ComponentBudgetExceeded => FFI_ERR_COMPONENT_BUDGET_EXCEEDED,
        WorkflowKernelError::AllocationFailed => FFI_ERR_ALLOC_FAILED,
    }
}

#[inline]
pub(crate) fn ranges_overlap(a_start: usize, a_len: usize, b_start: usize, b_len: usize) -> bool {
    if a_len == 0 || b_len == 0 {
        return false;
    }
    let Some(a_end) = a_start.checked_add(a_len) else {
        return true;
    };
    let Some(b_end) = b_start.checked_add(b_len) else {
        return true;
    };
    a_start < b_end && b_start < a_end
}

/// FFI 슬라이스 생성 전 `isize::MAX` 상한, 주소 덧셈 오버플로 및 WASM 선형 메모리 경계를 검증한다.
#[inline]
pub(crate) fn ffi_range_valid(ptr_addr: usize, bytes: usize) -> bool {
    if bytes > isize::MAX as usize {
        return false;
    }
    let Some(end) = ptr_addr.checked_add(bytes) else {
        return false;
    };
    #[cfg(target_family = "wasm")]
    {
        #[cfg(target_arch = "wasm64")]
        let pages = core::arch::wasm64::memory_size::<0>() as u64;
        #[cfg(target_arch = "wasm32")]
        let pages = core::arch::wasm32::memory_size::<0>() as u64;
        let mem_bytes_u64 = pages.saturating_mul(65_536);
        if (end as u64) > mem_bytes_u64 {
            return false;
        }
    }
    #[cfg(not(target_family = "wasm"))]
    {
        let _ = end;
    }
    true
}

#[inline]
pub(crate) fn count_to_i32(count: usize) -> i32 {
    i32::try_from(count).unwrap_or(i32::MAX)
}

/// FFI 경계 모듈 (선형 메모리 포인터 검증·슬라이스 변환 전용 최소 `unsafe` 격리).
#[allow(unsafe_code)]
pub mod wasm_ffi {
    use alloc::alloc::{alloc as raw_alloc, dealloc as raw_dealloc, Layout};
    use core::mem;
    use core::ptr;
    use core::slice;

    use crate::slab_arena::{slab_alloc_locked, slab_reset_locked, slab_used_bytes_locked};
    use crate::{
        aabb_overlap_sweep, count_to_i32, crc32_ieee_slice, eval_catmull_rom_batch,
        ffi_range_valid, label_auto_color_regions, map_kernel_error, panel_ink_projection,
        ranges_overlap, COMPONENT_SUMMARY_STRIDE, FFI_ERR_INVALID_DIMENSIONS,
        FFI_ERR_INVALID_PARAMETER, FFI_ERR_NULL_OR_ALIAS, FFI_ERR_OUT_OF_BOUNDS,
        WASM_ALLOC_MIN_ALIGN, WORKFLOW_KERNELS_ABI_VERSION,
    };

    /// 워크플로우 커널 ABI 버전(`1`)을 반환한다.
    #[no_mangle]
    pub extern "C" fn wasm_workflow_kernels_abi_version() -> u32 {
        WORKFLOW_KERNELS_ABI_VERSION
    }

    /// 선형 메모리 포인터 비트폭(`wasm64` = 64, `wasm32` = 32)을 반환한다.
    #[no_mangle]
    pub extern "C" fn wasm_pointer_width_bits() -> u32 {
        usize::BITS
    }

    /// `bytes` 크기, `align` 정렬(최소 16바이트, 2의 거듭제곱)의 선형 메모리 버퍼를 할당한다.
    #[no_mangle]
    pub extern "C" fn wasm_alloc(bytes: usize, align: usize) -> *mut u8 {
        if bytes == 0
            || bytes > isize::MAX as usize
            || align == 0
            || !align.is_power_of_two()
            || align > 4096
        {
            return ptr::null_mut();
        }
        let Ok(layout) = Layout::from_size_align(bytes, align.max(WASM_ALLOC_MIN_ALIGN)) else {
            return ptr::null_mut();
        };
        // SAFETY: `bytes > 0`이고 `align`이 2의 거듭제곱이며 `Layout::from_size_align`이 유효성을 검증했다.
        unsafe { raw_alloc(layout) }
    }

    /// `wasm_alloc`으로 할당한 선형 메모리 버퍼를 해제한다.
    ///
    /// # Safety
    /// `ptr`은 동일한 `(bytes, align)`으로 `wasm_alloc`이 반환한 주소이거나 null이어야 한다.
    #[no_mangle]
    pub unsafe extern "C" fn wasm_free(ptr: *mut u8, bytes: usize, align: usize) {
        if ptr.is_null()
            || bytes == 0
            || bytes > isize::MAX as usize
            || align == 0
            || !align.is_power_of_two()
            || align > 4096
        {
            return;
        }
        let Ok(layout) = Layout::from_size_align(bytes, align.max(WASM_ALLOC_MIN_ALIGN)) else {
            return;
        };
        // SAFETY: 호출자가 `wasm_alloc`과 동일한 `(bytes, align)` 레이아웃을 전달했다.
        unsafe { raw_dealloc(ptr, layout) };
    }

    /// 영속 범프/프레임 슬랩 아레나에서 `align` 정렬된 `byte_len` 바이트를 할당한다.
    ///
    /// # Safety
    /// 반환 포인터가 null인지 확인해야 하며 `wasm_reset_slab_arena` 이후에는 역참조하지 않아야 한다.
    #[no_mangle]
    pub unsafe extern "C" fn wasm_alloc_slab(byte_len: u32, align: u32) -> *mut u8 {
        // SAFETY: 내부 스핀락으로 슬랩 상태를 단독 보호한다.
        unsafe { slab_alloc_locked(byte_len, align) }
    }

    /// 영속 프레임 슬랩 아레나를 O(1) 리셋하고 누적 리셋 횟수를 반환한다.
    #[no_mangle]
    pub extern "C" fn wasm_reset_slab_arena() -> u32 {
        slab_reset_locked()
    }

    /// 현재 프레임 슬랩 아레나의 사용 바이트 수를 반환한다.
    #[no_mangle]
    pub extern "C" fn wasm_slab_arena_used_bytes() -> u32 {
        slab_used_bytes_locked()
    }

    /// 자동 채색 힌트 연결 요소 라벨(`0xFFFF_FFFF`=경계, `1..=N`=영역)과 9-필드 요약을 계산한다.
    ///
    /// # Safety
    /// 모든 입출력 포인터는 지정 크기·4바이트 정렬·비중첩 선형 메모리여야 한다.
    #[no_mangle]
    #[allow(clippy::too_many_arguments)]
    pub unsafe extern "C" fn wasm_workflow_label_auto_color_regions(
        rgba_ptr: *const u8,
        width: u32,
        height: u32,
        boundary_ink_threshold: u32,
        transparent_alpha_threshold: u32,
        connectivity: u32,
        max_components: u32,
        out_labels_ptr: *mut u32,
        out_summaries_ptr: *mut u32,
        out_boundary_count_ptr: *mut u32,
    ) -> i32 {
        if width == 0 || height == 0 {
            return FFI_ERR_INVALID_DIMENSIONS;
        }
        if !(1..=255).contains(&boundary_ink_threshold)
            || transparent_alpha_threshold > 255
            || (connectivity != 4 && connectivity != 8)
            || max_components == 0
        {
            return FFI_ERR_INVALID_PARAMETER;
        }
        if rgba_ptr.is_null() || out_labels_ptr.is_null() || out_summaries_ptr.is_null() {
            return FFI_ERR_NULL_OR_ALIAS;
        }
        if !(out_labels_ptr as usize).is_multiple_of(mem::align_of::<u32>())
            || !(out_summaries_ptr as usize).is_multiple_of(mem::align_of::<u32>())
            || (!out_boundary_count_ptr.is_null()
                && !(out_boundary_count_ptr as usize).is_multiple_of(mem::align_of::<u32>()))
        {
            return FFI_ERR_NULL_OR_ALIAS;
        }
        let Some(pixels) = (width as usize)
            .checked_mul(height as usize)
            .filter(|&n| n <= u32::MAX as usize)
        else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };
        let Some(rgba_bytes) = pixels.checked_mul(4) else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };
        let Some(summary_u32_len) = (max_components as usize)
            .min(pixels)
            .checked_mul(COMPONENT_SUMMARY_STRIDE)
        else {
            return FFI_ERR_OUT_OF_BOUNDS;
        };
        let Some(summary_bytes) = summary_u32_len.checked_mul(4) else {
            return FFI_ERR_OUT_OF_BOUNDS;
        };

        if !ffi_range_valid(rgba_ptr as usize, rgba_bytes)
            || !ffi_range_valid(out_labels_ptr as usize, rgba_bytes)
            || !ffi_range_valid(out_summaries_ptr as usize, summary_bytes)
            || (!out_boundary_count_ptr.is_null()
                && !ffi_range_valid(out_boundary_count_ptr as usize, 4))
        {
            return FFI_ERR_OUT_OF_BOUNDS;
        }

        let r_addr = rgba_ptr as usize;
        let l_addr = out_labels_ptr as usize;
        let s_addr = out_summaries_ptr as usize;
        if ranges_overlap(r_addr, rgba_bytes, l_addr, rgba_bytes)
            || ranges_overlap(r_addr, rgba_bytes, s_addr, summary_bytes)
            || ranges_overlap(l_addr, rgba_bytes, s_addr, summary_bytes)
        {
            return FFI_ERR_NULL_OR_ALIAS;
        }
        if !out_boundary_count_ptr.is_null() {
            let b_addr = out_boundary_count_ptr as usize;
            if ranges_overlap(r_addr, rgba_bytes, b_addr, 4)
                || ranges_overlap(l_addr, rgba_bytes, b_addr, 4)
                || ranges_overlap(s_addr, summary_bytes, b_addr, 4)
            {
                return FFI_ERR_NULL_OR_ALIAS;
            }
        }

        // SAFETY: null·정렬·오버플로·선형 메모리 경계·비중첩을 모두 검증했다.
        let (rgba, out_labels, out_summaries) = unsafe {
            (
                slice::from_raw_parts(rgba_ptr, rgba_bytes),
                slice::from_raw_parts_mut(out_labels_ptr, pixels),
                slice::from_raw_parts_mut(out_summaries_ptr, summary_u32_len),
            )
        };
        match label_auto_color_regions(
            rgba,
            width,
            height,
            boundary_ink_threshold,
            transparent_alpha_threshold,
            connectivity,
            max_components,
            out_labels,
            out_summaries,
        ) {
            Ok((component_count, boundary_count)) => {
                if !out_boundary_count_ptr.is_null() {
                    // SAFETY: 비중첩·4바이트 정렬·선형 메모리 경계를 위에서 검증했다.
                    unsafe { *out_boundary_count_ptr = boundary_count };
                }
                count_to_i32(component_count)
            }
            Err(err) => map_kernel_error(err),
        }
    }

    /// 컷 감지용 다운샘플 잉크 마스크와 행/열 투영 카운트를 단일 패스로 계산한다.
    ///
    /// # Safety
    /// 모든 입출력 포인터는 지정 크기·정렬·비중첩 선형 메모리여야 한다.
    #[no_mangle]
    #[allow(clippy::too_many_arguments)]
    pub unsafe extern "C" fn wasm_workflow_panel_ink_projection(
        rgba_ptr: *const u8,
        width: u32,
        height: u32,
        step: u32,
        gutter_mode: u32,
        gutter_r: u32,
        gutter_g: u32,
        gutter_b: u32,
        tolerance: u32,
        out_mask_ptr: *mut u8,
        out_row_counts_ptr: *mut u32,
        out_col_counts_ptr: *mut u32,
    ) -> i32 {
        if width == 0 || height == 0 || step == 0 {
            return FFI_ERR_INVALID_DIMENSIONS;
        }
        if gutter_mode > 1 || gutter_r > 255 || gutter_g > 255 || gutter_b > 255 || tolerance > 255
        {
            return FFI_ERR_INVALID_PARAMETER;
        }
        if rgba_ptr.is_null() || out_mask_ptr.is_null() {
            return FFI_ERR_NULL_OR_ALIAS;
        }
        if (!out_row_counts_ptr.is_null()
            && !(out_row_counts_ptr as usize).is_multiple_of(mem::align_of::<u32>()))
            || (!out_col_counts_ptr.is_null()
                && !(out_col_counts_ptr as usize).is_multiple_of(mem::align_of::<u32>()))
        {
            return FFI_ERR_NULL_OR_ALIAS;
        }

        let w = width as usize;
        let h = height as usize;
        let s = step as usize;
        let Some(rgba_bytes) = w.checked_mul(h).and_then(|p| p.checked_mul(4)) else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };
        let aw = w.div_ceil(s);
        let ah = h.div_ceil(s);
        let Some(mask_bytes) = aw.checked_mul(ah) else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };
        let Some(row_bytes) = ah.checked_mul(4) else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };
        let Some(col_bytes) = aw.checked_mul(4) else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };

        if !ffi_range_valid(rgba_ptr as usize, rgba_bytes)
            || !ffi_range_valid(out_mask_ptr as usize, mask_bytes)
            || (!out_row_counts_ptr.is_null()
                && !ffi_range_valid(out_row_counts_ptr as usize, row_bytes))
            || (!out_col_counts_ptr.is_null()
                && !ffi_range_valid(out_col_counts_ptr as usize, col_bytes))
        {
            return FFI_ERR_OUT_OF_BOUNDS;
        }

        let r_addr = rgba_ptr as usize;
        let m_addr = out_mask_ptr as usize;
        let rc_addr = out_row_counts_ptr as usize;
        let cc_addr = out_col_counts_ptr as usize;
        if ranges_overlap(r_addr, rgba_bytes, m_addr, mask_bytes)
            || (!out_row_counts_ptr.is_null()
                && (ranges_overlap(r_addr, rgba_bytes, rc_addr, row_bytes)
                    || ranges_overlap(m_addr, mask_bytes, rc_addr, row_bytes)))
            || (!out_col_counts_ptr.is_null()
                && (ranges_overlap(r_addr, rgba_bytes, cc_addr, col_bytes)
                    || ranges_overlap(m_addr, mask_bytes, cc_addr, col_bytes)))
            || (!out_row_counts_ptr.is_null()
                && !out_col_counts_ptr.is_null()
                && ranges_overlap(rc_addr, row_bytes, cc_addr, col_bytes))
        {
            return FFI_ERR_NULL_OR_ALIAS;
        }

        // SAFETY: null·정렬·선형 메모리 경계·비중첩을 모두 검증했다.
        let (rgba, out_mask, out_rows, out_cols) = unsafe {
            (
                slice::from_raw_parts(rgba_ptr, rgba_bytes),
                slice::from_raw_parts_mut(out_mask_ptr, mask_bytes),
                if out_row_counts_ptr.is_null() {
                    None
                } else {
                    Some(slice::from_raw_parts_mut(out_row_counts_ptr, ah))
                },
                if out_col_counts_ptr.is_null() {
                    None
                } else {
                    Some(slice::from_raw_parts_mut(out_col_counts_ptr, aw))
                },
            )
        };
        match panel_ink_projection(
            rgba,
            width,
            height,
            step,
            gutter_mode,
            gutter_r,
            gutter_g,
            gutter_b,
            tolerance,
            out_mask,
            out_rows,
            out_cols,
        ) {
            Ok(total_ink) => count_to_i32(total_ink),
            Err(err) => map_kernel_error(err),
        }
    }

    /// 후보 사각형(`rects`: `[x, y, w, h, ...]`)과 보호 사각형(`protected`) 간 AABB 겹침 수·면적을 계산한다.
    ///
    /// # Safety
    /// 모든 입출력 포인터는 지정 크기·4바이트 정렬·비중첩 선형 메모리여야 한다.
    #[no_mangle]
    #[allow(clippy::too_many_arguments)]
    pub unsafe extern "C" fn wasm_workflow_aabb_overlap_sweep(
        rects_ptr: *const f32,
        rect_count: u32,
        protected_ptr: *const f32,
        protected_count: u32,
        padding: f32,
        flags: u32,
        out_overlap_counts_ptr: *mut u32,
        out_overlap_areas_ptr: *mut f32,
    ) -> i32 {
        if !padding.is_finite() || padding < 0.0 || flags > 1 {
            return FFI_ERR_INVALID_PARAMETER;
        }
        let r_cnt = rect_count as usize;
        let p_cnt = protected_count as usize;
        let Some(r_floats) = r_cnt.checked_mul(4) else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };
        let Some(r_bytes) = r_floats.checked_mul(4) else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };
        let Some(p_floats) = p_cnt.checked_mul(4) else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };
        let Some(p_bytes) = p_floats.checked_mul(4) else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };
        let Some(out_bytes) = r_cnt.checked_mul(4) else {
            return FFI_ERR_INVALID_DIMENSIONS;
        };

        if (r_cnt > 0 && rects_ptr.is_null()) || (p_cnt > 0 && protected_ptr.is_null()) {
            return FFI_ERR_NULL_OR_ALIAS;
        }
        if (r_cnt > 0 && !(rects_ptr as usize).is_multiple_of(4))
            || (p_cnt > 0 && !(protected_ptr as usize).is_multiple_of(4))
            || (!out_overlap_counts_ptr.is_null()
                && !(out_overlap_counts_ptr as usize).is_multiple_of(4))
            || (!out_overlap_areas_ptr.is_null()
                && !(out_overlap_areas_ptr as usize).is_multiple_of(4))
        {
            return FFI_ERR_NULL_OR_ALIAS;
        }
        if (r_cnt > 0 && !ffi_range_valid(rects_ptr as usize, r_bytes))
            || (p_cnt > 0 && !ffi_range_valid(protected_ptr as usize, p_bytes))
            || (!out_overlap_counts_ptr.is_null()
                && !ffi_range_valid(out_overlap_counts_ptr as usize, out_bytes))
            || (!out_overlap_areas_ptr.is_null()
                && !ffi_range_valid(out_overlap_areas_ptr as usize, out_bytes))
        {
            return FFI_ERR_OUT_OF_BOUNDS;
        }

        let r_addr = rects_ptr as usize;
        let p_addr = protected_ptr as usize;
        let c_addr = out_overlap_counts_ptr as usize;
        let a_addr = out_overlap_areas_ptr as usize;
        if (!out_overlap_counts_ptr.is_null()
            && (ranges_overlap(r_addr, r_bytes, c_addr, out_bytes)
                || ranges_overlap(p_addr, p_bytes, c_addr, out_bytes)))
            || (!out_overlap_areas_ptr.is_null()
                && (ranges_overlap(r_addr, r_bytes, a_addr, out_bytes)
                    || ranges_overlap(p_addr, p_bytes, a_addr, out_bytes)))
            || (!out_overlap_counts_ptr.is_null()
                && !out_overlap_areas_ptr.is_null()
                && ranges_overlap(c_addr, out_bytes, a_addr, out_bytes))
        {
            return FFI_ERR_NULL_OR_ALIAS;
        }

        // SAFETY: null·정렬·경계·비중첩을 모두 검증했다.
        let (rects, protected, out_counts, out_areas) = unsafe {
            (
                if r_cnt == 0 {
                    &[]
                } else {
                    slice::from_raw_parts(rects_ptr, r_floats)
                },
                if p_cnt == 0 {
                    &[]
                } else {
                    slice::from_raw_parts(protected_ptr, p_floats)
                },
                if out_overlap_counts_ptr.is_null() || r_cnt == 0 {
                    None
                } else {
                    Some(slice::from_raw_parts_mut(out_overlap_counts_ptr, r_cnt))
                },
                if out_overlap_areas_ptr.is_null() || r_cnt == 0 {
                    None
                } else {
                    Some(slice::from_raw_parts_mut(out_overlap_areas_ptr, r_cnt))
                },
            )
        };
        match aabb_overlap_sweep(rects, protected, padding, flags, out_counts, out_areas) {
            Ok(total) => count_to_i32(total),
            Err(err) => map_kernel_error(err),
        }
    }

    /// 4-포인트 세그먼트 배치에 대해 Barry-Goldman Centripetal Catmull-Rom 좌표를 보간한다.
    ///
    /// # Safety
    /// 입출력 포인터는 4바이트 정렬·비중첩 유효 메모리여야 한다.
    #[no_mangle]
    pub unsafe extern "C" fn wasm_workflow_eval_catmull_rom_batch(
        segments_ptr: *const f32,
        segment_count: u32,
        steps_per_segment: u32,
        include_endpoint: u32,
        out_xy_ptr: *mut f32,
    ) -> i32 {
        if segment_count == 0 || steps_per_segment == 0 {
            return FFI_ERR_INVALID_DIMENSIONS;
        }
        if include_endpoint > 1 {
            return FFI_ERR_INVALID_PARAMETER;
        }
        if segments_ptr.is_null() || out_xy_ptr.is_null() {
            return FFI_ERR_NULL_OR_ALIAS;
        }
        if !(segments_ptr as usize).is_multiple_of(4) || !(out_xy_ptr as usize).is_multiple_of(4) {
            return FFI_ERR_NULL_OR_ALIAS;
        }

        let seg_cnt = segment_count as usize;
        let Some(pts_per_seg) =
            (steps_per_segment as usize).checked_add(usize::from(include_endpoint != 0))
        else {
            return FFI_ERR_OUT_OF_BOUNDS;
        };
        let Some(in_floats) = seg_cnt.checked_mul(8) else {
            return FFI_ERR_OUT_OF_BOUNDS;
        };
        let Some(in_bytes) = in_floats.checked_mul(4) else {
            return FFI_ERR_OUT_OF_BOUNDS;
        };
        let Some(out_floats) = seg_cnt
            .checked_mul(pts_per_seg)
            .and_then(|p| p.checked_mul(2))
        else {
            return FFI_ERR_OUT_OF_BOUNDS;
        };
        let Some(out_bytes) = out_floats.checked_mul(4) else {
            return FFI_ERR_OUT_OF_BOUNDS;
        };
        if !ffi_range_valid(segments_ptr as usize, in_bytes)
            || !ffi_range_valid(out_xy_ptr as usize, out_bytes)
        {
            return FFI_ERR_OUT_OF_BOUNDS;
        }
        if ranges_overlap(
            segments_ptr as usize,
            in_bytes,
            out_xy_ptr as usize,
            out_bytes,
        ) {
            return FFI_ERR_NULL_OR_ALIAS;
        }

        // SAFETY: null·정렬·오버플로·선형 메모리 경계·비중첩을 검증했다.
        let (segments, out_xy) = unsafe {
            (
                slice::from_raw_parts(segments_ptr, in_floats),
                slice::from_raw_parts_mut(out_xy_ptr, out_floats),
            )
        };
        match eval_catmull_rom_batch(
            segments,
            segment_count,
            steps_per_segment,
            include_endpoint,
            out_xy,
        ) {
            Ok(written_pts) => count_to_i32(written_pts),
            Err(err) => map_kernel_error(err),
        }
    }

    /// 8x-unrolled Slice-by-8 IEEE 802.3 CRC-32 업데이트를 수행한다.
    ///
    /// # Safety
    /// `byte_len > 0`일 때 `data_ptr`은 `byte_len` 바이트 이상의 유효 읽기 선형 메모리여야 한다.
    #[no_mangle]
    pub unsafe extern "C" fn wasm_workflow_crc32_ieee_slice(
        data_ptr: *const u8,
        byte_len: usize,
        seed_crc: u32,
    ) -> u32 {
        if byte_len == 0 || data_ptr.is_null() || !ffi_range_valid(data_ptr as usize, byte_len) {
            return seed_crc;
        }
        // SAFETY: `byte_len > 0`, null 아님, `ffi_range_valid` 경계 검증을 통과했다.
        let data = unsafe { slice::from_raw_parts(data_ptr, byte_len) };
        crc32_ieee_slice(data, seed_crc)
    }
}

#[cfg(test)]
mod physics_particle_tests;
#[cfg(test)]
mod tests;
