//! 브러시 핫패스(1-Euro + 구심 Catmull-Rom 세분화 & HLC ZigZag-LEB128 코덱) C-ABI 진입점.

#![allow(unsafe_code)]

use core::mem;
use core::slice;

use crate::brush_hotpath_kernels::{
    decode_hlc_stroke_zigzag_leb128, encode_hlc_stroke_zigzag_leb128,
    filter_1euro_catmull_rom_subdivide, OneEuroSplineConfig, BRUSH_SAMPLE_XYTP_STRIDE,
};
use crate::{
    count_to_i32, ffi_range_valid, map_kernel_error, ranges_overlap, FFI_ERR_INVALID_DIMENSIONS,
    FFI_ERR_NULL_OR_ALIAS, FFI_ERR_OUT_OF_BOUNDS,
};

/// `wasm_workflow_filter_1euro_catmull_rom`의 선택 파라미터 `f64` 배열 길이.
/// `[strength, min_cutoff_hz, beta, corner_cos_threshold, max_chord_error_px]`
pub const ONE_EURO_FFI_PARAM_LEN: usize = 5;
/// `wasm_workflow_decode_hlc_stroke_leb128`의 헤더 출력 `u64` 배열 길이 (`[hlc_packed, actor_id, flags]`).
pub const HLC_DECODE_META_U64_LEN: usize = 3;

/// 240Hz 스타일러스 등방성 1-Euro 필터 + 매크로 잉크 코너 클램핑 + 구심 Catmull-Rom(`alpha = 0.5`) 세분화 FFI.
///
/// - `params_f64_ptr`가 null이면 `OneEuroSplineConfig::from_strength(0.55)` 기본값을 사용한다.
/// - 반환값: `0` 이상은 `out_xytp_ptr`에 기록된 출력 샘플 개수(`out_samples`), 음수는 `FFI_ERR_*`.
///
/// # Safety
/// - `in_xytp_ptr`는 8바이트 정렬된 `sample_count * 4`개의 `f64` 읽기 메모리여야 한다.
/// - `params_f64_ptr`는 null이거나 8바이트 정렬된 `5`개의 `f64` 읽기 메모리여야 한다.
/// - `out_xytp_ptr`는 8바이트 정렬된 `max_out_samples * 4`개의 `f64` 비중첩 쓰기 메모리여야 한다.
#[no_mangle]
pub unsafe extern "C" fn wasm_workflow_filter_1euro_catmull_rom(
    in_xytp_ptr: *const f64,
    sample_count: u32,
    params_f64_ptr: *const f64,
    out_xytp_ptr: *mut f64,
    max_out_samples: u32,
) -> i32 {
    let n = sample_count as usize;
    let out_cap = max_out_samples as usize;
    if n == 0 {
        return 0;
    }
    if out_cap < n {
        return FFI_ERR_INVALID_DIMENSIONS;
    }
    if in_xytp_ptr.is_null() || out_xytp_ptr.is_null() {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let align8 = mem::align_of::<f64>();
    if !(in_xytp_ptr as usize).is_multiple_of(align8)
        || !(out_xytp_ptr as usize).is_multiple_of(align8)
        || (!params_f64_ptr.is_null() && !(params_f64_ptr as usize).is_multiple_of(align8))
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }

    let Some(in_f64_len) = n.checked_mul(BRUSH_SAMPLE_XYTP_STRIDE) else {
        return FFI_ERR_OUT_OF_BOUNDS;
    };
    let Some(in_bytes) = in_f64_len.checked_mul(8) else {
        return FFI_ERR_OUT_OF_BOUNDS;
    };
    let Some(out_f64_len) = out_cap.checked_mul(BRUSH_SAMPLE_XYTP_STRIDE) else {
        return FFI_ERR_OUT_OF_BOUNDS;
    };
    let Some(out_bytes) = out_f64_len.checked_mul(8) else {
        return FFI_ERR_OUT_OF_BOUNDS;
    };
    let param_bytes = ONE_EURO_FFI_PARAM_LEN * 8;

    if !ffi_range_valid(in_xytp_ptr as usize, in_bytes)
        || !ffi_range_valid(out_xytp_ptr as usize, out_bytes)
        || (!params_f64_ptr.is_null() && !ffi_range_valid(params_f64_ptr as usize, param_bytes))
    {
        return FFI_ERR_OUT_OF_BOUNDS;
    }
    if ranges_overlap(
        in_xytp_ptr as usize,
        in_bytes,
        out_xytp_ptr as usize,
        out_bytes,
    ) || (!params_f64_ptr.is_null()
        && ranges_overlap(
            params_f64_ptr as usize,
            param_bytes,
            out_xytp_ptr as usize,
            out_bytes,
        ))
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }

    // SAFETY: null·8바이트 정렬·경계·비중첩 검증 완료.
    let (in_xytp, cfg, out_xytp) = unsafe {
        let cfg = if params_f64_ptr.is_null() {
            OneEuroSplineConfig::from_strength(0.55)
        } else {
            let p = slice::from_raw_parts(params_f64_ptr, ONE_EURO_FFI_PARAM_LEN);
            OneEuroSplineConfig {
                strength: p[0],
                min_cutoff_hz: p[1],
                beta: p[2],
                corner_cos_threshold: p[3],
                max_chord_error_px: p[4],
            }
        };
        (
            slice::from_raw_parts(in_xytp_ptr, in_f64_len),
            cfg,
            slice::from_raw_parts_mut(out_xytp_ptr, out_f64_len),
        )
    };

    match filter_1euro_catmull_rom_subdivide(in_xytp, &cfg, out_xytp) {
        Ok(written_samples) => count_to_i32(written_samples),
        Err(err) => map_kernel_error(err),
    }
}

/// 64-bit HLC 2차 평면 `ZigZag-LEB128` 스트로크 청크 인코딩 FFI.
///
/// 반환값: `0` 이상은 `out_bytes_ptr`에 기록된 총 바이트 수, 음수는 `FFI_ERR_*`.
///
/// # Safety
/// - `in_xytp_ptr`는 `sample_count > 0`일 때 8바이트 정렬된 `sample_count * 4`개 `f64` 읽기 메모리여야 한다.
/// - `out_bytes_ptr`는 `out_byte_cap` 바이트의 비중첩 쓰기 메모리여야 한다.
#[no_mangle]
pub unsafe extern "C" fn wasm_workflow_encode_hlc_stroke_leb128(
    hlc_packed: u64,
    actor_id: u32,
    flags: u32,
    in_xytp_ptr: *const f64,
    sample_count: u32,
    out_bytes_ptr: *mut u8,
    out_byte_cap: u32,
) -> i32 {
    if flags > u32::from(u16::MAX) {
        return crate::FFI_ERR_INVALID_PARAMETER;
    }
    let n = sample_count as usize;
    let cap = out_byte_cap as usize;
    if out_bytes_ptr.is_null() || (n > 0 && in_xytp_ptr.is_null()) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    if n > 0 && !(in_xytp_ptr as usize).is_multiple_of(mem::align_of::<f64>()) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let Some(in_f64_len) = n.checked_mul(BRUSH_SAMPLE_XYTP_STRIDE) else {
        return FFI_ERR_OUT_OF_BOUNDS;
    };
    let Some(in_bytes) = in_f64_len.checked_mul(8) else {
        return FFI_ERR_OUT_OF_BOUNDS;
    };
    if (n > 0 && !ffi_range_valid(in_xytp_ptr as usize, in_bytes))
        || !ffi_range_valid(out_bytes_ptr as usize, cap)
    {
        return FFI_ERR_OUT_OF_BOUNDS;
    }
    if n > 0 && ranges_overlap(in_xytp_ptr as usize, in_bytes, out_bytes_ptr as usize, cap) {
        return FFI_ERR_NULL_OR_ALIAS;
    }

    // SAFETY: null·정렬·경계·비중첩 검증 완료.
    let (in_xytp, out_bytes) = unsafe {
        (
            if n == 0 {
                &[][..]
            } else {
                slice::from_raw_parts(in_xytp_ptr, in_f64_len)
            },
            slice::from_raw_parts_mut(out_bytes_ptr, cap),
        )
    };
    match encode_hlc_stroke_zigzag_leb128(hlc_packed, actor_id, flags as u16, in_xytp, out_bytes) {
        Ok(written_bytes) => count_to_i32(written_bytes),
        Err(err) => map_kernel_error(err),
    }
}

/// 64-bit HLC 2차 평면 `ZigZag-LEB128` 스트로크 청크 디코딩 FFI.
///
/// 반환값: `0` 이상은 복원된 샘플 개수(`point_count`), 음수는 `FFI_ERR_*`.
/// `out_meta_u64_ptr`가 비-null이면 `[hlc_packed, u64::from(actor_id), u64::from(flags)]`를 기록한다.
///
/// # Safety
/// - `in_bytes_ptr`는 `in_byte_len` 바이트 유효 읽기 메모리여야 한다.
/// - `out_xytp_ptr`는 `max_out_samples > 0`일 때 8바이트 정렬된 `max_out_samples * 4`개 `f64` 비중첩 쓰기 메모리여야 한다.
/// - `out_meta_u64_ptr`는 null이거나 8바이트 정렬된 `3`개 `u64` 비중첩 쓰기 메모리여야 한다.
#[no_mangle]
pub unsafe extern "C" fn wasm_workflow_decode_hlc_stroke_leb128(
    in_bytes_ptr: *const u8,
    in_byte_len: u32,
    out_xytp_ptr: *mut f64,
    max_out_samples: u32,
    out_meta_u64_ptr: *mut u64,
) -> i32 {
    let byte_len = in_byte_len as usize;
    let out_cap = max_out_samples as usize;
    if in_bytes_ptr.is_null() || (out_cap > 0 && out_xytp_ptr.is_null()) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let align8 = mem::align_of::<f64>();
    if (out_cap > 0 && !(out_xytp_ptr as usize).is_multiple_of(align8))
        || (!out_meta_u64_ptr.is_null() && !(out_meta_u64_ptr as usize).is_multiple_of(align8))
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let Some(out_f64_len) = out_cap.checked_mul(BRUSH_SAMPLE_XYTP_STRIDE) else {
        return FFI_ERR_OUT_OF_BOUNDS;
    };
    let Some(out_bytes) = out_f64_len.checked_mul(8) else {
        return FFI_ERR_OUT_OF_BOUNDS;
    };
    let meta_bytes = HLC_DECODE_META_U64_LEN * 8;

    if !ffi_range_valid(in_bytes_ptr as usize, byte_len)
        || (out_cap > 0 && !ffi_range_valid(out_xytp_ptr as usize, out_bytes))
        || (!out_meta_u64_ptr.is_null() && !ffi_range_valid(out_meta_u64_ptr as usize, meta_bytes))
    {
        return FFI_ERR_OUT_OF_BOUNDS;
    }
    if (out_cap > 0
        && ranges_overlap(
            in_bytes_ptr as usize,
            byte_len,
            out_xytp_ptr as usize,
            out_bytes,
        ))
        || (!out_meta_u64_ptr.is_null()
            && (ranges_overlap(
                in_bytes_ptr as usize,
                byte_len,
                out_meta_u64_ptr as usize,
                meta_bytes,
            ) || (out_cap > 0
                && ranges_overlap(
                    out_xytp_ptr as usize,
                    out_bytes,
                    out_meta_u64_ptr as usize,
                    meta_bytes,
                ))))
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }

    // SAFETY: null·8바이트 정렬·경계·비중첩 검증 완료.
    let (in_bytes, out_xytp) = unsafe {
        (
            slice::from_raw_parts(in_bytes_ptr, byte_len),
            if out_cap == 0 {
                &mut [][..]
            } else {
                slice::from_raw_parts_mut(out_xytp_ptr, out_f64_len)
            },
        )
    };
    match decode_hlc_stroke_zigzag_leb128(in_bytes, out_xytp) {
        Ok(hdr) => {
            if !out_meta_u64_ptr.is_null() {
                // SAFETY: `out_meta_u64_ptr`는 비중첩 8바이트 정렬 `u64[3]` 메모리다.
                let meta =
                    unsafe { slice::from_raw_parts_mut(out_meta_u64_ptr, HLC_DECODE_META_U64_LEN) };
                meta[0] = hdr.hlc_packed;
                meta[1] = u64::from(hdr.actor_id);
                meta[2] = u64::from(hdr.flags);
            }
            count_to_i32(hdr.point_count)
        }
        Err(err) => map_kernel_error(err),
    }
}
