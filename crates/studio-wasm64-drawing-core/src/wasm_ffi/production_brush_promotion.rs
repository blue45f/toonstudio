//! Brush-Lab → 프로덕션 서비스 승격 브러시·KM38·소프트 폴오프 C-ABI FFI 진입점.

use std::mem;
use std::slice;

use crate::production_brush_promotion_kernel::{
    mix_pigments_km38, mix_pigments_km38_batch, promoted_sumi_bin_dabs,
    promoted_sumi_raster_tile_16x16, rasterize_soft_falloff_mask_rgba, PROMOTED_DAB_STRIDE_F32,
    PROMOTED_STROKE_TILE_F32_LEN, PROMOTED_WET_TILE_F32_LEN,
};

use super::{
    count_to_i32, error_to_ffi_code, ranges_overlap, FFI_ERR_INVALID_DIMENSIONS,
    FFI_ERR_NULL_OR_ALIAS, FFI_ERR_OVERFLOW, MAX_WASM_SINGLE_ALLOC_BYTES,
};

/// Wave-5 프로덕션 드로잉 확장 기능 비트마스크 (`22`종 커널 패밀리 활성 = `0x003F_FFFF`).
pub const WASM_PRODUCTION_WAVE5_CAPABILITIES: u32 = 0x003F_FFFF;

#[no_mangle]
#[must_use]
pub extern "C" fn wasm_production_wave5_capabilities() -> u32 {
    WASM_PRODUCTION_WAVE5_CAPABILITIES
}

/// 패킹된 RGBA8 두 색상을 38파장(380~750nm) Kubelka-Munk 분광 모델로 혼색한다.
#[no_mangle]
#[must_use]
pub extern "C" fn wasm_mix_pigments_km38_packed(
    rgba_a: u32,
    rgba_b: u32,
    ratio: f32,
    tint_a: f32,
    tint_b: f32,
) -> u32 {
    u32::from_le_bytes(mix_pigments_km38(
        rgba_a.to_le_bytes(),
        rgba_b.to_le_bytes(),
        ratio,
        tint_a,
        tint_b,
    ))
}

/// 38파장 Kubelka-Munk 다중 픽셀 배치 혼색.
///
/// # Safety
/// `src_a_ptr`, `src_b_ptr`, `out_ptr`은 `count * 4`바이트, `ratios_ptr`은 4바이트 정렬 `count`개의 `f32` 유효 메모리여야 한다.
#[no_mangle]
pub unsafe extern "C" fn wasm_mix_pigments_km38_batch(
    src_a_ptr: *const u8,
    src_b_ptr: *const u8,
    ratios_ptr: *const f32,
    count: u32,
    tint_a: f32,
    tint_b: f32,
    out_ptr: *mut u8,
) -> i32 {
    if count == 0 {
        return 0;
    }
    if src_a_ptr.is_null() || src_b_ptr.is_null() || ratios_ptr.is_null() || out_ptr.is_null() {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    if !(ratios_ptr as usize).is_multiple_of(mem::align_of::<f32>()) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let n = count as usize;
    let Some(rgba_bytes) = n.checked_mul(4) else {
        return FFI_ERR_OVERFLOW;
    };
    if rgba_bytes > MAX_WASM_SINGLE_ALLOC_BYTES
        || rgba_bytes > isize::MAX as usize
        || ranges_overlap(src_a_ptr as usize, rgba_bytes, out_ptr as usize, rgba_bytes)
        || ranges_overlap(src_b_ptr as usize, rgba_bytes, out_ptr as usize, rgba_bytes)
        || ranges_overlap(
            ratios_ptr as usize,
            rgba_bytes,
            out_ptr as usize,
            rgba_bytes,
        )
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    // SAFETY: null·정렬·오버플로·출력 비중첩 검증을 통과했다.
    let (sa, sb, ratios, out) = unsafe {
        (
            slice::from_raw_parts(src_a_ptr, rgba_bytes),
            slice::from_raw_parts(src_b_ptr, rgba_bytes),
            slice::from_raw_parts(ratios_ptr, n),
            slice::from_raw_parts_mut(out_ptr, rgba_bytes),
        )
    };
    match mix_pigments_km38_batch(sa, sb, ratios, tint_a, tint_b, out) {
        Ok(done) => count_to_i32(done),
        Err(ref e) => error_to_ffi_code(e),
    }
}

/// Brush-Lab에서 승격된 CSR 공간 타일 비닝 진입점 (`out_stats_ptr`: `[total_refs, dirty_count, overflow]`).
///
/// # Safety
/// 모든 포인터는 4바이트 정렬된 유효 선형 메모리이며 출력 슬라이스끼리 겹치지 않아야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_promoted_brush_bin_dabs(
    dabs_ptr: *const f32,
    dab_count: u32,
    tiles_x: u32,
    tiles_y: u32,
    counts_ptr: *mut u32,
    offsets_ptr: *mut u32,
    refs_ptr: *mut u32,
    refs_cap: u32,
    dirty_ptr: *mut u32,
    out_stats_ptr: *mut u32,
) -> i32 {
    if tiles_x == 0 || tiles_y == 0 {
        return FFI_ERR_INVALID_DIMENSIONS;
    }
    if counts_ptr.is_null()
        || offsets_ptr.is_null()
        || dirty_ptr.is_null()
        || out_stats_ptr.is_null()
        || (dab_count > 0 && dabs_ptr.is_null())
        || (refs_cap > 0 && refs_ptr.is_null())
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let align = mem::align_of::<u32>();
    for addr in [
        dabs_ptr as usize,
        counts_ptr as usize,
        offsets_ptr as usize,
        refs_ptr as usize,
        dirty_ptr as usize,
        out_stats_ptr as usize,
    ] {
        if addr != 0 && !addr.is_multiple_of(align) {
            return FFI_ERR_NULL_OR_ALIAS;
        }
    }
    let Some(tile_total) = (tiles_x as usize).checked_mul(tiles_y as usize) else {
        return FFI_ERR_OVERFLOW;
    };
    if tile_total > (1 << 20) || (dab_count as usize) > (1 << 20) {
        return FFI_ERR_OVERFLOW;
    }
    let Some(dab_floats) = (dab_count as usize).checked_mul(PROMOTED_DAB_STRIDE_F32) else {
        return FFI_ERR_OVERFLOW;
    };
    let Some(offsets_len) = tile_total.checked_add(1) else {
        return FFI_ERR_OVERFLOW;
    };
    let refs_len = refs_cap as usize;
    let Some(refs_bytes) = refs_len.checked_mul(4) else {
        return FFI_ERR_OVERFLOW;
    };
    if refs_bytes > MAX_WASM_SINGLE_ALLOC_BYTES || refs_bytes > isize::MAX as usize {
        return FFI_ERR_OVERFLOW;
    }

    let out_ranges = [
        (counts_ptr as usize, tile_total * 4),
        (offsets_ptr as usize, offsets_len * 4),
        (refs_ptr as usize, refs_bytes),
        (dirty_ptr as usize, tile_total * 4),
        (out_stats_ptr as usize, 12usize),
    ];
    for i in 0..out_ranges.len() {
        for j in (i + 1)..out_ranges.len() {
            if ranges_overlap(
                out_ranges[i].0,
                out_ranges[i].1,
                out_ranges[j].0,
                out_ranges[j].1,
            ) {
                return FFI_ERR_NULL_OR_ALIAS;
            }
        }
        if dab_floats > 0
            && ranges_overlap(
                dabs_ptr as usize,
                dab_floats.saturating_mul(4),
                out_ranges[i].0,
                out_ranges[i].1,
            )
        {
            return FFI_ERR_NULL_OR_ALIAS;
        }
    }

    // SAFETY: null·정렬·오버플로·모든 가변/불변 버퍼 간 상호 비중첩 검증 완료.
    let (dabs, counts, offsets, refs, dirty, stats_out) = unsafe {
        let dabs_s = if dab_floats == 0 {
            &[][..]
        } else {
            slice::from_raw_parts(dabs_ptr, dab_floats)
        };
        let refs_s = if refs_len == 0 {
            &mut [][..]
        } else {
            slice::from_raw_parts_mut(refs_ptr, refs_len)
        };
        (
            dabs_s,
            slice::from_raw_parts_mut(counts_ptr, tile_total),
            slice::from_raw_parts_mut(offsets_ptr, offsets_len),
            refs_s,
            slice::from_raw_parts_mut(dirty_ptr, tile_total),
            slice::from_raw_parts_mut(out_stats_ptr, 3),
        )
    };
    match promoted_sumi_bin_dabs(
        dabs,
        dab_count as usize,
        tiles_x,
        tiles_y,
        counts,
        offsets,
        refs,
        dirty,
    ) {
        Ok(res) => {
            stats_out.copy_from_slice(&res);
            count_to_i32(res[1] as usize)
        }
        Err(ref e) => error_to_ffi_code(e),
    }
}

/// Brush-Lab에서 승격된 16×16 타일 래스터라이저 FFI 진입점.
///
/// # Safety
/// `dabs_ptr`, `refs_ptr`, `stroke_ptr`(`1024 f32`), `wet_ptr`(`3072 f32`)은 4바이트 정렬된 비중첩 유효 버퍼여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_promoted_brush_raster_tile(
    tile_x: u32,
    tile_y: u32,
    dabs_ptr: *const f32,
    dab_count: u32,
    refs_ptr: *const u32,
    refs_len: u32,
    start: u32,
    end: u32,
    stroke_ptr: *mut f32,
    wet_ptr: *mut f32,
) -> i32 {
    if stroke_ptr.is_null()
        || wet_ptr.is_null()
        || (dab_count > 0 && dabs_ptr.is_null())
        || (refs_len > 0 && refs_ptr.is_null())
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let align = mem::align_of::<f32>();
    for addr in [
        dabs_ptr as usize,
        refs_ptr as usize,
        stroke_ptr as usize,
        wet_ptr as usize,
    ] {
        if addr != 0 && !addr.is_multiple_of(align) {
            return FFI_ERR_NULL_OR_ALIAS;
        }
    }
    if (dab_count as usize) > (1 << 20) {
        return FFI_ERR_OVERFLOW;
    }
    let Some(dab_floats) = (dab_count as usize).checked_mul(PROMOTED_DAB_STRIDE_F32) else {
        return FFI_ERR_OVERFLOW;
    };
    let Some(refs_bytes) = (refs_len as usize).checked_mul(4) else {
        return FFI_ERR_OVERFLOW;
    };
    if refs_bytes > MAX_WASM_SINGLE_ALLOC_BYTES || refs_bytes > isize::MAX as usize {
        return FFI_ERR_OVERFLOW;
    }
    let stroke_bytes = PROMOTED_STROKE_TILE_F32_LEN * 4;
    let wet_bytes = PROMOTED_WET_TILE_F32_LEN * 4;
    if ranges_overlap(
        stroke_ptr as usize,
        stroke_bytes,
        wet_ptr as usize,
        wet_bytes,
    ) || (dab_floats > 0
        && (ranges_overlap(
            dabs_ptr as usize,
            dab_floats * 4,
            stroke_ptr as usize,
            stroke_bytes,
        ) || ranges_overlap(
            dabs_ptr as usize,
            dab_floats * 4,
            wet_ptr as usize,
            wet_bytes,
        )))
        || (refs_bytes > 0
            && (ranges_overlap(
                refs_ptr as usize,
                refs_bytes,
                stroke_ptr as usize,
                stroke_bytes,
            ) || ranges_overlap(refs_ptr as usize, refs_bytes, wet_ptr as usize, wet_bytes)))
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }

    // SAFETY: null·정렬·오버플로·출력 비중첩 검증 완료.
    let (dabs, refs, stroke, wet) = unsafe {
        let ds = if dab_floats == 0 {
            &[][..]
        } else {
            slice::from_raw_parts(dabs_ptr, dab_floats)
        };
        let rs = if refs_len == 0 {
            &[][..]
        } else {
            slice::from_raw_parts(refs_ptr, refs_len as usize)
        };
        (
            ds,
            rs,
            slice::from_raw_parts_mut(stroke_ptr, PROMOTED_STROKE_TILE_F32_LEN),
            slice::from_raw_parts_mut(wet_ptr, PROMOTED_WET_TILE_F32_LEN),
        )
    };
    match promoted_sumi_raster_tile_16x16(tile_x, tile_y, dabs, refs, start, end, stroke, wet) {
        Ok(touched) => count_to_i32(touched as usize),
        Err(ref e) => error_to_ffi_code(e),
    }
}

/// 해석적 소프트 폴오프 브러시 스탬프 생성 FFI 진입점.
///
/// # Safety
/// `out_ptr`은 `out_len`바이트 유효 선형 메모리여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_rasterize_soft_falloff_stamp_rgba(
    exponent: f32,
    resolution: u32,
    gutter_px: u32,
    linear_tone: u32,
    tint_packed: u32,
    use_tint: u32,
    out_ptr: *mut u8,
    out_len: u32,
) -> i32 {
    if out_ptr.is_null() || out_len == 0 {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    if (out_len as usize) > MAX_WASM_SINGLE_ALLOC_BYTES || (out_len as usize) > isize::MAX as usize
    {
        return FFI_ERR_OVERFLOW;
    }
    // SAFETY: null 및 양수 길이 검증 완료.
    let out = unsafe { slice::from_raw_parts_mut(out_ptr, out_len as usize) };
    let tint = if use_tint != 0 {
        Some(tint_packed.to_le_bytes())
    } else {
        None
    };
    match rasterize_soft_falloff_mask_rgba(
        exponent,
        resolution,
        gutter_px,
        linear_tone != 0,
        tint,
        out,
    ) {
        Ok(px) => count_to_i32(px),
        Err(ref e) => error_to_ffi_code(e),
    }
}
