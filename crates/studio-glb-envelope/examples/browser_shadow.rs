//! 브라우저 및 서버 인프로세스 WebAssembly(wasm32/wasm64) 환경에서 GLB 컨테이너 엔벨로프를 검증하는 FFI 어댑터입니다.
//!
//! 기존 16KiB 정적 버퍼 기반 `studio_glb_shadow_*` 심볼의 하위 호환성을 유지하면서,
//! 최대 256MiB 선형 메모리를 직접 할당·해제하여 무복사 슬라이스 뷰로 검증하는
//! `studio_glb_wasm_alloc`, `studio_glb_wasm_free`, `studio_glb_inspect_linear`, `studio_glb_linear_range`를 노출합니다.

#![allow(unsafe_code, clippy::missing_safety_doc)]

use std::alloc::{alloc, dealloc, Layout};
use std::sync::Mutex;
use studio_glb_envelope::{inspect_glb_envelope, EnvelopeError, GlbEnvelope, MAX_JSON_BYTES};

/// 하위 호환용 정적 섀도 버퍼 최대 크기(16KiB)입니다.
pub const SHADOW_BUFFER_BYTES: usize = 16 * 1024;

/// 선형 메모리 동적 할당 시 허용되는 단일 버퍼 최대 크기(256MiB)입니다.
pub const MAX_LINEAR_ALLOC_BYTES: usize = 256 * 1024 * 1024;

/// 선형 메모리 할당 시 보장하는 바이트 정렬 경계(16바이트)입니다.
pub const LINEAR_ALLOC_ALIGN: usize = 16;

/// 결과 슬롯 개수(`[json_start, json_end, bin_start_or_neg1, bin_end_or_neg1]`)입니다.
const RANGE_SLOT_COUNT: usize = 4;

/// 유효하지 않은 인자 또는 용량 초과 시 반환하는 상태 코드입니다.
const STATUS_INVALID_ARGUMENT: i32 = -1;

/// 정상 GLB 엔벨로프 검증 통과 시 반환하는 상태 코드입니다.
const STATUS_OK: i32 = 0;

struct ShadowState {
    buffer: [u8; SHADOW_BUFFER_BYTES],
    length: usize,
    overflowed: bool,
    ranges: [i32; RANGE_SLOT_COUNT],
}

impl ShadowState {
    const fn new() -> Self {
        Self {
            buffer: [0u8; SHADOW_BUFFER_BYTES],
            length: 0,
            overflowed: false,
            ranges: [-1; RANGE_SLOT_COUNT],
        }
    }

    fn reset(&mut self) {
        self.length = 0;
        self.overflowed = false;
        self.ranges = [-1; RANGE_SLOT_COUNT];
    }
}

static SHADOW_STATE: Mutex<ShadowState> = Mutex::new(ShadowState::new());
static LINEAR_RANGES: Mutex<[i64; RANGE_SLOT_COUNT]> = Mutex::new([-1; RANGE_SLOT_COUNT]);

/// `EnvelopeError` 열거형을 FFI 정수 상태 코드(`1..=11`)로 변환합니다.
pub const fn map_envelope_error_to_code(error: EnvelopeError) -> i32 {
    match error {
        EnvelopeError::TruncatedHeader => 1,
        EnvelopeError::InvalidMagic => 2,
        EnvelopeError::UnsupportedVersion => 3,
        EnvelopeError::DeclaredLengthMismatch => 4,
        EnvelopeError::InvalidChunkAlignment => 5,
        EnvelopeError::InvalidChunkBounds => 6,
        EnvelopeError::MissingJsonChunk => 7,
        EnvelopeError::DuplicateJsonChunk => 8,
        EnvelopeError::DuplicateBinChunk => 9,
        EnvelopeError::JsonChunkTooLarge => 10,
        EnvelopeError::UnsupportedChunkType => 11,
    }
}

fn encode_envelope_ranges_i64(envelope: &GlbEnvelope) -> Option<[i64; RANGE_SLOT_COUNT]> {
    let json_start = i64::try_from(envelope.json.start).ok()?;
    let json_end = i64::try_from(envelope.json.end).ok()?;
    let (bin_start, bin_end) = match envelope.bin.as_ref() {
        Some(bin_range) => (
            i64::try_from(bin_range.start).ok()?,
            i64::try_from(bin_range.end).ok()?,
        ),
        None => (-1_i64, -1_i64),
    };
    Some([json_start, json_end, bin_start, bin_end])
}

/// 현재 타깃 아키텍처의 포인터 비트 폭(`wasm64`는 64, `wasm32`는 32)을 반환합니다.
#[no_mangle]
pub extern "C" fn studio_glb_pointer_width_bits() -> u32 {
    usize::BITS
}

/// 하위 호환용 16KiB 정적 섀도 버퍼 세션을 초기화합니다.
#[no_mangle]
pub extern "C" fn studio_glb_shadow_begin() {
    let mut state = SHADOW_STATE
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    state.reset();
}

/// 하위 호환용 16KiB 정적 섀도 버퍼에 단일 바이트를 추가하고 누적 길이를 반환합니다.
#[no_mangle]
pub extern "C" fn studio_glb_shadow_push(byte: u8) -> i32 {
    let mut state = SHADOW_STATE
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    if state.overflowed || state.length >= SHADOW_BUFFER_BYTES {
        state.overflowed = true;
        return STATUS_INVALID_ARGUMENT;
    }
    let write_index = state.length;
    state.buffer[write_index] = byte;
    state.length = write_index + 1;
    state.length as i32
}

/// 하위 호환용 16KiB 정적 섀도 버퍼에 적재된 GLB 바이트를 검증합니다.
#[no_mangle]
pub extern "C" fn studio_glb_shadow_finish(max_json_bytes: u32) -> i32 {
    let mut state = SHADOW_STATE
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    state.ranges = [-1; RANGE_SLOT_COUNT];
    if state.overflowed || state.length == 0 {
        return STATUS_INVALID_ARGUMENT;
    }

    let effective_max_json = if max_json_bytes == 0 {
        MAX_JSON_BYTES
    } else {
        max_json_bytes as usize
    };

    match inspect_glb_envelope(&state.buffer[..state.length], effective_max_json) {
        Ok(envelope) => {
            let Some(ranges_i64) = encode_envelope_ranges_i64(&envelope) else {
                return STATUS_INVALID_ARGUMENT;
            };
            let mut converted = [-1_i32; RANGE_SLOT_COUNT];
            let mut slot_index = 0;
            while slot_index < RANGE_SLOT_COUNT {
                let Ok(value_i32) = i32::try_from(ranges_i64[slot_index]) else {
                    return STATUS_INVALID_ARGUMENT;
                };
                converted[slot_index] = value_i32;
                slot_index += 1;
            }
            state.ranges = converted;
            STATUS_OK
        }
        Err(error) => map_envelope_error_to_code(error),
    }
}

/// 하위 호환용 16KiB 정적 섀도 검증 결과의 청크 오프셋 슬롯(`0..=3`)을 조회합니다.
#[no_mangle]
pub extern "C" fn studio_glb_shadow_range(index: u32) -> i32 {
    let slot = index as usize;
    if slot >= RANGE_SLOT_COUNT {
        return -1;
    }
    let state = SHADOW_STATE
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    state.ranges[slot]
}

/// WebAssembly 선형 메모리 내에 16바이트 정렬된 버퍼를 할당합니다 (`wasm64`는 64-bit 포인터/길이).
#[no_mangle]
pub extern "C" fn studio_glb_wasm_alloc(byte_len: usize) -> *mut u8 {
    if byte_len == 0 || byte_len > MAX_LINEAR_ALLOC_BYTES {
        return core::ptr::null_mut();
    }
    let Ok(layout) = Layout::from_size_align(byte_len, LINEAR_ALLOC_ALIGN) else {
        return core::ptr::null_mut();
    };
    // SAFETY: `byte_len > 0` 및 16바이트 정렬(`LINEAR_ALLOC_ALIGN`)이 검증된 `Layout`으로만 전역 할당기를 호출합니다.
    unsafe { alloc(layout) }
}

/// `studio_glb_wasm_alloc`으로 할당된 WebAssembly 선형 메모리 버퍼를 해제합니다.
#[no_mangle]
pub unsafe extern "C" fn studio_glb_wasm_free(ptr: *mut u8, byte_len: usize) {
    if ptr.is_null() || byte_len == 0 || byte_len > MAX_LINEAR_ALLOC_BYTES {
        return;
    }
    if !(ptr as usize).is_multiple_of(LINEAR_ALLOC_ALIGN) {
        return;
    }
    let Ok(layout) = Layout::from_size_align(byte_len, LINEAR_ALLOC_ALIGN) else {
        return;
    };
    // SAFETY: 호출자가 `studio_glb_wasm_alloc`에서 동일한 `(byte_len, 16)` 레이아웃으로 할당한 정렬 포인터를 전달합니다.
    unsafe {
        dealloc(ptr, layout);
    }
}

/// WebAssembly 선형 메모리에 적재된 GLB 바이트 슬라이스를 복사 없이 즉시 검증합니다.
///
/// - `0`: 유효한 GLB 엔벨로프(`studio_glb_linear_range(0..=3)`에 64비트 청크 범위 기록)
/// - `1..=11`: `EnvelopeError` 열거형 순서와 1:1 대응하는 구조 오류 코드
/// - `-1`: 널 포인터, 용량 초과, 주소 오버플로 등 잘못된 인자
#[no_mangle]
pub unsafe extern "C" fn studio_glb_inspect_linear(
    ptr: *const u8,
    byte_len: usize,
    max_json_bytes: u32,
) -> i32 {
    {
        let mut slots = LINEAR_RANGES
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        *slots = [-1; RANGE_SLOT_COUNT];
    }

    if ptr.is_null()
        || byte_len == 0
        || byte_len > MAX_LINEAR_ALLOC_BYTES
        || byte_len > (isize::MAX as usize)
        || (ptr as usize).checked_add(byte_len).is_none()
    {
        return STATUS_INVALID_ARGUMENT;
    }

    let effective_max_json = if max_json_bytes == 0 {
        MAX_JSON_BYTES
    } else {
        max_json_bytes as usize
    };

    // SAFETY: 널 여부, `256MiB` 및 `isize::MAX` 이하 길이, 주소 오버플로 부재를 검증했으며 단일 호출 동안 불변 참조합니다.
    let glb_bytes = unsafe { core::slice::from_raw_parts(ptr, byte_len) };

    match inspect_glb_envelope(glb_bytes, effective_max_json) {
        Ok(envelope) => {
            let Some(encoded_ranges) = encode_envelope_ranges_i64(&envelope) else {
                return STATUS_INVALID_ARGUMENT;
            };
            let mut slots = LINEAR_RANGES
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            *slots = encoded_ranges;
            STATUS_OK
        }
        Err(error) => map_envelope_error_to_code(error),
    }
}

/// 최근 `studio_glb_inspect_linear` 성공 결과의 64비트 오프셋 슬롯(`0..=3`)을 조회합니다.
#[no_mangle]
pub extern "C" fn studio_glb_linear_range(index: u32) -> i64 {
    let slot = index as usize;
    if slot >= RANGE_SLOT_COUNT {
        return -1;
    }
    let slots = LINEAR_RANGES
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    slots[slot]
}

#[cfg(not(any(target_arch = "wasm32", target_arch = "wasm64")))]
#[allow(dead_code)]
fn main() {}
