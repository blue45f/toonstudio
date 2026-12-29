//! Persistent linear-memory InkWash fluid session C-ABI FFI 경계.
//!
//! Generational handle 테이블로 수명을 관리하여 중복 `destroy`가 다른 세션을 해치지 못하게 하고,
//! `out_7_f32_ptr` / `out_rgba_ptr` 출력 슬라이스의 null·정렬·경계를 검증한다.

use alloc::vec::Vec;
use core::{mem, slice};
use studio_wasm_ffi_core::ExclusiveCell;

use crate::inkwash_fluid_kernel::{
    InkwashDisplayParams, InkwashFluidSession, InkwashStepParams, INKWASH_STEP_FLAG_FIXING,
    INKWASH_STEP_FLAG_HAS_REGION, INKWASH_STEP_FLAG_TRANSPORT,
};
use crate::{
    count_to_i32, ffi_range_valid, map_kernel_error, ranges_overlap, FFI_ERR_INVALID_DIMENSIONS,
    FFI_ERR_INVALID_PARAMETER, FFI_ERR_NULL_OR_ALIAS, FFI_ERR_OUT_OF_BOUNDS,
};

const MAX_SESSIONS: usize = 4_096;
const SLOT_MASK: u32 = 0x0FFF;
const GEN_SHIFT: u32 = 12;

struct SessionSlot {
    generation: u32,
    session: Option<InkwashFluidSession>,
}

struct InkwashSessionStore {
    slots: Vec<SessionSlot>,
}

impl InkwashSessionStore {
    const fn new() -> Self {
        Self { slots: Vec::new() }
    }

    fn insert(&mut self, session: InkwashFluidSession) -> u32 {
        for (idx, slot) in self.slots.iter_mut().enumerate() {
            if slot.session.is_none() {
                slot.generation = slot.generation.wrapping_add(1) & 0x000F_FFFF;
                if slot.generation == 0 {
                    slot.generation = 1;
                }
                slot.session = Some(session);
                return (slot.generation << GEN_SHIFT) | ((idx as u32) + 1);
            }
        }
        if self.slots.len() >= MAX_SESSIONS - 1 {
            return 0;
        }
        let idx = self.slots.len();
        if self.slots.try_reserve(1).is_err() {
            return 0;
        }
        self.slots.push(SessionSlot {
            generation: 1,
            session: Some(session),
        });
        (1 << GEN_SHIFT) | ((idx as u32) + 1)
    }

    fn get_mut(&mut self, handle: u32) -> Option<&mut InkwashFluidSession> {
        let idx_1 = handle & SLOT_MASK;
        let gen = handle >> GEN_SHIFT;
        if idx_1 == 0 || gen == 0 {
            return None;
        }
        let slot = self.slots.get_mut((idx_1 - 1) as usize)?;
        if slot.generation != gen {
            return None;
        }
        slot.session.as_mut()
    }

    fn get(&self, handle: u32) -> Option<&InkwashFluidSession> {
        let idx_1 = handle & SLOT_MASK;
        let gen = handle >> GEN_SHIFT;
        if idx_1 == 0 || gen == 0 {
            return None;
        }
        let slot = self.slots.get((idx_1 - 1) as usize)?;
        if slot.generation != gen {
            return None;
        }
        slot.session.as_ref()
    }

    fn remove(&mut self, handle: u32) -> bool {
        let idx_1 = handle & SLOT_MASK;
        let gen = handle >> GEN_SHIFT;
        if idx_1 == 0 || gen == 0 {
            return false;
        }
        let Some(slot) = self.slots.get_mut((idx_1 - 1) as usize) else {
            return false;
        };
        if slot.generation != gen || slot.session.is_none() {
            return false;
        }
        slot.session = None;
        true
    }

    fn stats(&self) -> (u32, usize) {
        let mut count = 0u32;
        let mut bytes = 0usize;
        for slot in &self.slots {
            if let Some(session) = slot.session.as_ref() {
                count += 1;
                bytes = bytes.saturating_add(session.retained_bytes());
            }
        }
        (count, bytes)
    }
}

static INKWASH_SESSIONS: ExclusiveCell<InkwashSessionStore> =
    ExclusiveCell::new(InkwashSessionStore::new());

/// Persistent InkWash 세션을 생성하고 비-0 generational 핸들을 반환한다 (실패 시 `0`).
#[no_mangle]
pub extern "C" fn wasm_inkwash_session_create(width: u32, height: u32) -> u32 {
    let Ok(session) = InkwashFluidSession::try_new(width as usize, height as usize) else {
        return 0;
    };
    INKWASH_SESSIONS.lock().insert(session)
}

/// 세션을 해제하고 선형 메모리를 즉시 반환한다 (1=해제됨, 0=이미 해제/잘못된 핸들).
#[no_mangle]
pub extern "C" fn wasm_inkwash_session_destroy(handle: u32) -> i32 {
    i32::from(INKWASH_SESSIONS.lock().remove(handle))
}

/// 현재 살아 있는 InkWash 세션 수를 반환한다 (누수 검증용).
#[no_mangle]
pub extern "C" fn wasm_inkwash_session_live_count() -> u32 {
    INKWASH_SESSIONS.lock().stats().0
}

/// 현재 살아 있는 InkWash 세션들의 총 선형 메모리 보유 바이트를 반환한다.
#[no_mangle]
pub extern "C" fn wasm_inkwash_session_allocated_bytes() -> f64 {
    INKWASH_SESSIONS.lock().stats().1 as f64
}

/// 세션 격자를 재할당·이동 복사한다 (JS 왕복 복사 0회).
#[no_mangle]
pub extern "C" fn wasm_inkwash_session_resize(
    handle: u32,
    new_width: u32,
    new_height: u32,
    offset_x: i32,
    offset_y: i32,
) -> i32 {
    let mut store = INKWASH_SESSIONS.lock();
    let Some(session) = store.get_mut(handle) else {
        return FFI_ERR_INVALID_PARAMETER;
    };
    match session.resize(new_width as usize, new_height as usize, offset_x, offset_y) {
        Ok(()) => 0,
        Err(err) => map_kernel_error(err),
    }
}

/// 상주 필드 버퍼(`0=wet, 1=wet_scratch, 2=pigment, 3=pigment_scratch, 4=fixed`) 포인터를 반환한다.
#[no_mangle]
pub extern "C" fn wasm_inkwash_session_field_ptr(handle: u32, field_id: u32) -> *mut f32 {
    let mut store = INKWASH_SESSIONS.lock();
    let Some(session) = store.get_mut(handle) else {
        return core::ptr::null_mut();
    };
    session.field_mut_ptr(field_id)
}

/// 가우시안 잉크/수분 스탬프를 세션 내부 버퍼에 직접 침착한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub extern "C" fn wasm_inkwash_session_deposit_stamp(
    handle: u32,
    x: f64,
    y: f64,
    radius: f64,
    p0: f64,
    p1: f64,
    p2: f64,
    wetness: f64,
) -> i32 {
    let mut store = INKWASH_SESSIONS.lock();
    let Some(session) = store.get_mut(handle) else {
        return FFI_ERR_INVALID_PARAMETER;
    };
    count_to_i32(session.deposit_stamp(x, y, radius, p0, p1, p2, wetness))
}

/// 0-속도 InkWash 유체 스텝을 세션 상주 메모리에서 직접 `steps`회 실행한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub extern "C" fn wasm_inkwash_session_step_zero_velocity(
    handle: u32,
    steps: u32,
    dt: f64,
    bleed: f64,
    dry_rate: f64,
    chromatic_separation: f64,
    capillary_creep: f64,
    flags: u32,
    x0: i32,
    y0: i32,
    x1: i32,
    y1: i32,
) -> i32 {
    let mut store = INKWASH_SESSIONS.lock();
    let Some(session) = store.get_mut(handle) else {
        return FFI_ERR_INVALID_PARAMETER;
    };
    let params = InkwashStepParams {
        dt,
        bleed,
        dry_rate,
        chromatic_separation,
        capillary_creep,
        fixing: (flags & INKWASH_STEP_FLAG_FIXING) != 0,
        transport: (flags & INKWASH_STEP_FLAG_TRANSPORT) != 0,
        region: if (flags & INKWASH_STEP_FLAG_HAS_REGION) != 0 {
            Some((x0, y0, x1, y1))
        } else {
            None
        },
    };
    match session.step_zero_velocity(steps, params) {
        Ok(mobile) => count_to_i32(mobile),
        Err(err) => map_kernel_error(err),
    }
}

/// 이동 안료를 정착 층으로 옮기고 수분을 즉시 건조시킨다.
#[no_mangle]
pub extern "C" fn wasm_inkwash_session_fix(handle: u32) -> i32 {
    let mut store = INKWASH_SESSIONS.lock();
    let Some(session) = store.get_mut(handle) else {
        return FFI_ERR_INVALID_PARAMETER;
    };
    session.fix();
    0
}

/// 단일 셀 `[wet, mob0, mob1, mob2, fix0, fix1, fix2]`를 기록한다.
///
/// # Safety
/// `out_7_f32_ptr`는 4바이트 정렬된 최소 7개 `f32` 쓰기 가능 선형 메모리여야 한다.
#[no_mangle]
pub unsafe extern "C" fn wasm_inkwash_session_read_cell(
    handle: u32,
    x: i32,
    y: i32,
    out_7_f32_ptr: *mut f32,
) -> i32 {
    if out_7_f32_ptr.is_null()
        || !(out_7_f32_ptr as usize).is_multiple_of(mem::align_of::<f32>())
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let bytes = 7 * mem::size_of::<f32>();
    if !ffi_range_valid(out_7_f32_ptr as usize, bytes) {
        return FFI_ERR_OUT_OF_BOUNDS;
    }
    let store = INKWASH_SESSIONS.lock();
    let Some(session) = store.get(handle) else {
        return FFI_ERR_INVALID_PARAMETER;
    };
    let mut tmp = [0f32; 7];
    if !session.read_cell(x, y, &mut tmp) {
        return 0;
    }
    // SAFETY: 위에서 null·정렬·선형 메모리 경계를 검증했다.
    let out = unsafe { slice::from_raw_parts_mut(out_7_f32_ptr, 7) };
    out.copy_from_slice(&tmp);
    1
}

/// JS `studioInkwashFluidDigest`와 동일한 FNV-1a 해시를 세션 메모리에서 직접 계산한다.
#[no_mangle]
pub extern "C" fn wasm_inkwash_session_digest(
    handle: u32,
    simulation_step: u32,
    revision: u32,
) -> u32 {
    let store = INKWASH_SESSIONS.lock();
    let Some(session) = store.get(handle) else {
        return 0;
    };
    session.digest(simulation_step, revision)
}

/// 지정된 더티 타일 영역(`[x0, y0, out_w, out_h)`)만 Beer–Lambert `EXP_LUT`로 래스터화해 반환한다.
///
/// # Safety
/// `out_rgba_ptr`는 최소 `out_w * out_h * 4`바이트의 쓰기 가능 유효 선형 메모리여야 한다.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wasm_inkwash_session_read_dirty_rgba(
    handle: u32,
    x0: i32,
    y0: i32,
    out_w: u32,
    out_h: u32,
    paper_r: f64,
    paper_g: f64,
    paper_b: f64,
    strength: f64,
    sheen_r: f64,
    sheen_g: f64,
    sheen_b: f64,
    lo: f64,
    hi: f64,
    out_rgba_ptr: *mut u8,
) -> i32 {
    if out_w == 0 || out_h == 0 {
        return 0;
    }
    let Some(byte_len) = (out_w as usize)
        .checked_mul(out_h as usize)
        .and_then(|p| p.checked_mul(4))
    else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    if out_rgba_ptr.is_null() {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    if !ffi_range_valid(out_rgba_ptr as usize, byte_len) {
        return FFI_ERR_OUT_OF_BOUNDS;
    }
    let store = INKWASH_SESSIONS.lock();
    let Some(session) = store.get(handle) else {
        return FFI_ERR_INVALID_PARAMETER;
    };
    let out_addr = out_rgba_ptr as usize;
    let f32_sz = mem::size_of::<f32>();
    if ranges_overlap(out_addr, byte_len, session.wet.as_ptr() as usize, session.wet.len() * f32_sz)
        || ranges_overlap(out_addr, byte_len, session.pigment.as_ptr() as usize, session.pigment.len() * f32_sz)
        || ranges_overlap(out_addr, byte_len, session.fixed.as_ptr() as usize, session.fixed.len() * f32_sz)
    {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    // SAFETY: 위에서 null·오버플로·선형 메모리 경계·필드 비중첩을 검증했다.
    let out_rgba = unsafe { slice::from_raw_parts_mut(out_rgba_ptr, byte_len) };
    match session.read_dirty_rgba(
        x0,
        y0,
        out_w as usize,
        out_h as usize,
        InkwashDisplayParams {
            paper: [paper_r, paper_g, paper_b],
            strength,
            sheen: [sheen_r, sheen_g, sheen_b],
            lo,
            hi,
        },
        out_rgba,
    ) {
        Ok(shaded) => count_to_i32(shaded),
        Err(err) => map_kernel_error(err),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn generational_handle_prevents_stale_destroy_and_frees_bytes() {
        let h1 = wasm_inkwash_session_create(16, 16);
        assert_ne!(h1, 0);
        assert!(wasm_inkwash_session_allocated_bytes() > 0.0);
        assert_eq!(wasm_inkwash_session_destroy(h1), 1);
        assert_eq!(wasm_inkwash_session_destroy(h1), 0);
        let h2 = wasm_inkwash_session_create(16, 16);
        assert_ne!(h2, h1);
        assert_eq!(wasm_inkwash_session_destroy(h1), 0);
        assert_eq!(wasm_inkwash_session_destroy(h2), 1);
        assert_eq!(wasm_inkwash_session_live_count(), 0);
    }

    #[test]
    fn read_dirty_rgba_rejects_overlap_with_resident_fields_and_step_sanitizes_nan() {
        let h = wasm_inkwash_session_create(8, 8);
        assert_ne!(h, 0);
        let wet_ptr = wasm_inkwash_session_field_ptr(h, 0).cast::<u8>();
        assert!(!wet_ptr.is_null());
        unsafe {
            assert_eq!(
                wasm_inkwash_session_read_dirty_rgba(
                    h, 0, 0, 2, 2, 0.96, 0.95, 0.93, 1.9, 0.16, 0.15, 0.11, 0.02, 0.6, wet_ptr,
                ),
                FFI_ERR_NULL_OR_ALIAS,
            );
        }
        assert!(wasm_inkwash_session_deposit_stamp(h, 4.0, 4.0, 2.0, 0.5, 0.4, 0.3, 0.8) > 0);
        assert!(
            wasm_inkwash_session_step_zero_velocity(
                h, 1, f64::NAN, f64::INFINITY, f64::NAN, f64::NAN, f64::NAN, 2, 0, 0, 8, 8,
            ) >= 0
        );
        let mut cell = [0f32; 7];
        unsafe {
            assert_eq!(wasm_inkwash_session_read_cell(h, 4, 4, cell.as_mut_ptr()), 1);
        }
        assert!(cell.iter().all(|v| v.is_finite()));
        assert_eq!(wasm_inkwash_session_destroy(h), 1);
    }
}
