//! Persistent `OilWetMixSession` C-ABI FFI 경계.
//!
//! - Generational handle 테이블(`MAX_SESSIONS = 4_096`, `SLOT_MASK = 0x0FFF`, `GEN_SHIFT = 12`).
//! - `params_f32_ptr` / `params_u32_ptr` 분리 전달로 `jitter_seed`·`mix_model` 정밀도 손실 차단.

#![allow(unsafe_code)]

use alloc::boxed::Box;
use alloc::vec::Vec;
use core::slice;
use studio_wasm_ffi_core::{
    alloc_linear_buffer, count_to_i32, free_linear_buffer, regions_alias_free, ExclusiveCell,
    FfiRegion,
};

use crate::dab::WeaveTables;
use crate::km7::{Km7Options, MixModel, Srgb8Lut};
use crate::session::{OilWetMixSession, SessionMode, WetMixParams};
use crate::{
    map_error, FFI_ERR_BUFFER_LENGTH, FFI_ERR_INVALID_DIMENSIONS, FFI_ERR_INVALID_HANDLE,
    FFI_ERR_INVALID_PARAMETER, FFI_ERR_NULL_OR_ALIAS, FFI_ERR_OUT_OF_BOUNDS, WET_MIX_ABI_VERSION,
};

const MAX_SESSIONS: usize = 4_096;
const SLOT_MASK: u32 = 0x0FFF;
const GEN_SHIFT: u32 = 12;
pub const PARAMS_F32_MIN_LEN: u32 = 20;
pub const PARAMS_U32_MIN_LEN: u32 = 4;
const DAB_STRIDE_F32: usize = 4;
const MAX_DABS_PER_CALL: u32 = 65_536;

struct SessionSlot {
    generation: u32,
    session: Option<OilWetMixSession>,
}

const MAX_SPARE_ROI_BYTES: usize = 4 * 1024 * 1024;

struct WetMixSessionStore {
    slots: Vec<SessionSlot>,
    km7_lut: Option<Box<Srgb8Lut>>,
    weave_tables: Option<Box<WeaveTables>>,
    spare_roi: Vec<u8>,
}

impl WetMixSessionStore {
    const fn new() -> Self {
        Self {
            slots: Vec::new(),
            km7_lut: None,
            weave_tables: None,
            spare_roi: Vec::new(),
        }
    }

    fn ensure_km7_lut(&mut self) -> &Srgb8Lut {
        self.km7_lut.get_or_insert_with(|| Box::new(Srgb8Lut::new()))
    }

    fn ensure_weave_tables(&mut self) -> Option<&WeaveTables> {
        if self.weave_tables.is_none() {
            self.weave_tables = WeaveTables::try_new().map(Box::new);
        }
        self.weave_tables.as_deref()
    }

    fn insert(&mut self, session: OilWetMixSession) -> u32 {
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
        if self.slots.len() >= MAX_SESSIONS - 1 || self.slots.try_reserve(1).is_err() {
            return 0;
        }
        let idx = self.slots.len();
        self.slots.push(SessionSlot {
            generation: 1,
            session: Some(session),
        });
        (1 << GEN_SHIFT) | ((idx as u32) + 1)
    }

    fn get_mut(&mut self, handle: u32) -> Option<&mut OilWetMixSession> {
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

    fn get(&self, handle: u32) -> Option<&OilWetMixSession> {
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
        let Some(old) = slot.session.take() else {
            return false;
        };
        let buf = old.into_spare_roi();
        if buf.capacity() > 0 && buf.capacity() <= MAX_SPARE_ROI_BYTES && buf.capacity() >= self.spare_roi.capacity() {
            self.spare_roi = buf;
        }
        true
    }

    fn stats(&self) -> (u32, u32, usize) {
        let mut live = 0u32;
        let mut tiles = 0u32;
        let mut bytes = 0usize;
        for slot in &self.slots {
            if let Some(session) = slot.session.as_ref() {
                live += 1;
                tiles = tiles.saturating_add(session.loaded_tile_count());
                bytes = bytes.saturating_add(session.retained_bytes());
            }
        }
        (live, tiles, bytes)
    }
}

static WET_MIX_SESSIONS: ExclusiveCell<WetMixSessionStore> =
    ExclusiveCell::new(WetMixSessionStore::new());

fn guard_err(err: studio_wasm_ffi_core::FfiGuardError) -> i32 {
    match err {
        studio_wasm_ffi_core::FfiGuardError::NullPointer
        | studio_wasm_ffi_core::FfiGuardError::Misaligned
        | studio_wasm_ffi_core::FfiGuardError::Overlap => FFI_ERR_NULL_OR_ALIAS,
        studio_wasm_ffi_core::FfiGuardError::LengthOverflow
        | studio_wasm_ffi_core::FfiGuardError::OutOfLinearMemory => FFI_ERR_OUT_OF_BOUNDS,
    }
}

#[no_mangle]
pub extern "C" fn wasm_wet_mix_abi_version() -> u32 {
    WET_MIX_ABI_VERSION
}

#[no_mangle]
pub extern "C" fn wasm_pointer_width_bits() -> u32 {
    usize::BITS
}

#[no_mangle]
pub extern "C" fn wasm_alloc(bytes: usize, align: usize) -> *mut u8 {
    alloc_linear_buffer(bytes, align, false)
}

/// # Safety
/// `ptr`은 동일한 `(bytes, align)`으로 `wasm_alloc`이 반환한 미해제 포인터이거나 null이어야 한다.
#[no_mangle]
pub unsafe extern "C" fn wasm_free(ptr: *mut u8, bytes: usize, align: usize) {
    // SAFETY: 호출자가 동일 레이아웃 미해제 포인터 계약을 보장하며 내부에서 정렬·크기를 재검사한다.
    unsafe { free_linear_buffer(ptr, bytes, align) };
}

#[no_mangle]
pub extern "C" fn wasm_wet_mix_session_create(width: u32, height: u32, mode: u32, tile_size: u32) -> u32 {
    let Some(parsed_mode) = SessionMode::from_u32(mode) else {
        return 0;
    };
    let mut store = WET_MIX_SESSIONS.lock();
    let Ok(session) = OilWetMixSession::try_new_with_spare(width, height, parsed_mode, tile_size, &mut store.spare_roi) else {
        return 0;
    };
    store.insert(session)
}

#[no_mangle]
pub extern "C" fn wasm_wet_mix_session_destroy(handle: u32) -> i32 {
    i32::from(WET_MIX_SESSIONS.lock().remove(handle))
}

/// # Safety
/// `rgba_ptr`은 `rgba_len`바이트 읽기 가능한 선형 메모리여야 한다.
#[no_mangle]
pub unsafe extern "C" fn wasm_wet_mix_session_upload_tile(
    handle: u32,
    tile_x: u32,
    tile_y: u32,
    tile_w: u32,
    tile_h: u32,
    rgba_ptr: *const u8,
    rgba_len: usize,
) -> i32 {
    let Some(expected) = (tile_w as usize)
        .checked_mul(tile_h as usize)
        .and_then(|p| p.checked_mul(4))
    else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    if tile_w == 0 || tile_h == 0 || rgba_len != expected {
        return FFI_ERR_BUFFER_LENGTH;
    }
    if let Err(err) = FfiRegion::readable(rgba_ptr, rgba_len) {
        return guard_err(err);
    }
    let mut store = WET_MIX_SESSIONS.lock();
    let Some(session) = store.get_mut(handle) else {
        return FFI_ERR_INVALID_HANDLE;
    };
    // SAFETY: `FfiRegion::readable`이 null·오버플로·선형 메모리 경계를 검증했다.
    let rgba = unsafe { slice::from_raw_parts(rgba_ptr, rgba_len) };
    match session.upload_tile(tile_x, tile_y, tile_w, tile_h, rgba) {
        Ok(()) => 0,
        Err(err) => map_error(err),
    }
}

/// # Safety
/// 모든 포인터 인자는 지정 길이·4바이트 정렬의 유효한 선형 메모리여야 한다.
#[no_mangle]
pub unsafe extern "C" fn wasm_wet_mix_session_stamp_dabs(
    handle: u32,
    dabs_f32_ptr: *const f32,
    dab_count: u32,
    params_f32_ptr: *const f32,
    params_f32_len: u32,
    params_u32_ptr: *const u32,
    params_u32_len: u32,
) -> i32 {
    if dab_count > MAX_DABS_PER_CALL || params_f32_len < PARAMS_F32_MIN_LEN || params_u32_len < PARAMS_U32_MIN_LEN {
        return FFI_ERR_INVALID_PARAMETER;
    }
    let Some(dab_floats) = (dab_count as usize).checked_mul(DAB_STRIDE_F32) else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    if let Err(err) = FfiRegion::readable(params_f32_ptr, params_f32_len as usize) {
        return guard_err(err);
    }
    if let Err(err) = FfiRegion::readable(params_u32_ptr, params_u32_len as usize) {
        return guard_err(err);
    }
    if dab_count > 0 {
        if let Err(err) = FfiRegion::readable(dabs_f32_ptr, dab_floats) {
            return guard_err(err);
        }
    }

    // SAFETY: 세 읽기 영역 모두 null·정렬·오버플로·선형 메모리 경계를 검증했다.
    let pf = unsafe { slice::from_raw_parts(params_f32_ptr, params_f32_len as usize) };
    let pu = unsafe { slice::from_raw_parts(params_u32_ptr, params_u32_len as usize) };
    let Some(mix_model) = MixModel::from_u32(pu[0]) else {
        return FFI_ERR_INVALID_PARAMETER;
    };
    let params = WetMixParams {
        radius_px: pf[0],
        hardness: pf[1],
        strength: pf[2],
        wetness: pf[3],
        pickup: pf[4],
        paint_r: pf[5],
        paint_g: pf[6],
        paint_b: pf[7],
        load_depletion: pf[8],
        bristle_streak: pf[9],
        paper_grain_depth: pf[10],
        solvent_dilution: pf[11],
        blur: pf[12],
        blur_jitter: pf[13],
        wetness_jitter: pf[14],
        km7: Km7Options {
            tinting_strength_a: pf[15],
            tinting_strength_b: pf[16],
            concentration_gamma: pf[17],
            chroma_preserve: pf[18],
        },
        initial_load: pf[19],
        mix_model,
        jitter_seed: pu[1],
        dab_index_base: pu[2],
        flags: pu[3],
        has_trailing_lookahead: (pu[3] & crate::session::FLAG_HAS_TRAILING_LOOKAHEAD) != 0,
    };

    let raw_dabs: &[f32] = if dab_count > 0 {
        // SAFETY: `dab_floats` 경계와 4바이트 정렬 검증 완료.
        unsafe { slice::from_raw_parts(dabs_f32_ptr, dab_floats) }
    } else {
        &[]
    };

    let mut store = WET_MIX_SESSIONS.lock();
    if params.mix_model == MixModel::Km7 {
        let _ = store.ensure_km7_lut();
    }
    if params.paper_grain_depth > 0.0 {
        if store.ensure_weave_tables().is_none() {
            return crate::FFI_ERR_ALLOC_FAILED;
        }
    }
    let WetMixSessionStore { slots, km7_lut, weave_tables, .. } = &mut *store;
    let idx_1 = handle & SLOT_MASK;
    let gen = handle >> GEN_SHIFT;
    let Some(slot) = (idx_1 != 0 && gen != 0).then_some(()).and_then(|()| slots.get_mut((idx_1 - 1) as usize)) else {
        return FFI_ERR_INVALID_HANDLE;
    };
    let Some(session) = (slot.generation == gen).then_some(()).and_then(|()| slot.session.as_mut()) else {
        return FFI_ERR_INVALID_HANDLE;
    };
    match session.stamp_dabs_packed_cached(raw_dabs, &params, km7_lut.as_deref(), weave_tables.as_deref()) {
        Ok(n) => count_to_i32(n),
        Err(err) => map_error(err),
    }
}

/// # Safety
/// `out_rect_u32_ptr`은 4바이트 정렬된 `u32` 4개, `out_rgba_ptr`은 `out_rgba_cap`바이트 쓰기 가능 영역이어야 한다.
#[no_mangle]
pub unsafe extern "C" fn wasm_wet_mix_session_read_dirty_rgba(
    handle: u32,
    out_rgba_ptr: *mut u8,
    out_rgba_cap: usize,
    out_rect_u32_ptr: *mut u32,
) -> i32 {
    let rect_region = match FfiRegion::writable(out_rect_u32_ptr, 4) {
        Ok(r) => r,
        Err(err) => return guard_err(err),
    };
    let mut store = WET_MIX_SESSIONS.lock();
    let Some(session) = store.get_mut(handle) else {
        return FFI_ERR_INVALID_HANDLE;
    };
    let rect = session.dirty_rect();
    if rect[2] == 0 || rect[3] == 0 {
        // SAFETY: `rect_region`이 null·4바이트 정렬·경계를 검증했으며 `out_rgba_ptr`은 건드리지 않는다.
        let out_rect = unsafe { slice::from_raw_parts_mut(out_rect_u32_ptr, 4) };
        out_rect.copy_from_slice(&[0, 0, 0, 0]);
        return 0;
    }
    let Some(needed) = (rect[2] as usize)
        .checked_mul(rect[3] as usize)
        .and_then(|p| p.checked_mul(4))
    else {
        return FFI_ERR_INVALID_DIMENSIONS;
    };
    if out_rgba_cap < needed {
        return FFI_ERR_BUFFER_LENGTH;
    }
    let rgba_region = match FfiRegion::writable(out_rgba_ptr, needed) {
        Ok(r) => r,
        Err(err) => return guard_err(err),
    };
    if !regions_alias_free(&[rect_region, rgba_region]) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    // SAFETY: 두 쓰기 영역의 null·정렬·경계·비중첩 검증을 모두 마친 뒤 기록한다.
    let out_rect = unsafe { slice::from_raw_parts_mut(out_rect_u32_ptr, 4) };
    let out_rgba = unsafe { slice::from_raw_parts_mut(out_rgba_ptr, needed) };
    out_rect.copy_from_slice(&rect);
    match session.read_dirty_rgba(out_rgba) {
        Ok(r) => count_to_i32((r[2] as usize).saturating_mul(r[3] as usize)),
        Err(err) => map_error(err),
    }
}

/// # Safety
/// `out_f32_ptr`은 `f32` 4개, `out_u32_ptr`은 `u32` 6개 쓰기 가능한 4바이트 정렬 영역이어야 한다.
#[no_mangle]
pub unsafe extern "C" fn wasm_wet_mix_session_read_state(
    handle: u32,
    out_f32_ptr: *mut f32,
    out_u32_ptr: *mut u32,
) -> i32 {
    let rf = match FfiRegion::writable(out_f32_ptr, 4) {
        Ok(r) => r,
        Err(err) => return guard_err(err),
    };
    let ru = match FfiRegion::writable(out_u32_ptr, 6) {
        Ok(r) => r,
        Err(err) => return guard_err(err),
    };
    if !regions_alias_free(&[rf, ru]) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let store = WET_MIX_SESSIONS.lock();
    let Some(session) = store.get(handle) else {
        return FFI_ERR_INVALID_HANDLE;
    };
    let snap = session.state_snapshot();
    // SAFETY: 두 출력 영역 검증 및 비중첩 확인 완료.
    let out_f = unsafe { slice::from_raw_parts_mut(out_f32_ptr, 4) };
    let out_u = unsafe { slice::from_raw_parts_mut(out_u32_ptr, 6) };
    out_f.copy_from_slice(&[snap.well_r, snap.well_g, snap.well_b, snap.load]);
    out_u.copy_from_slice(&[
        u32::from(snap.has_well),
        snap.dirty_rect[0],
        snap.dirty_rect[1],
        snap.dirty_rect[2],
        snap.dirty_rect[3],
        snap.total_dabs_stamped,
    ]);
    0
}

/// # Safety
/// `out_u32_ptr`은 `u32` 2개(4바이트 정렬), `out_bytes_f64_ptr`은 `f64` 1개(8바이트 정렬) 영역이어야 한다.
#[no_mangle]
pub unsafe extern "C" fn wasm_wet_mix_session_stats(
    out_u32_ptr: *mut u32,
    out_bytes_f64_ptr: *mut f64,
) -> i32 {
    let ru = match FfiRegion::writable(out_u32_ptr, 2) {
        Ok(r) => r,
        Err(err) => return guard_err(err),
    };
    let rb = match FfiRegion::writable(out_bytes_f64_ptr, 1) {
        Ok(r) => r,
        Err(err) => return guard_err(err),
    };
    if !regions_alias_free(&[ru, rb]) {
        return FFI_ERR_NULL_OR_ALIAS;
    }
    let (live, tiles, bytes) = WET_MIX_SESSIONS.lock().stats();
    // SAFETY: 두 출력 영역 검증 및 비중첩 확인 완료.
    let out_u = unsafe { slice::from_raw_parts_mut(out_u32_ptr, 2) };
    let out_b = unsafe { slice::from_raw_parts_mut(out_bytes_f64_ptr, 1) };
    out_u[0] = live;
    out_u[1] = tiles;
    out_b[0] = bytes as f64;
    0
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::session::{FLAG_FAMILY_OIL, FLAG_RESET_WELL_AND_LOAD, FLAG_USE_SPEED_LOAD};

    #[test]
    fn generational_handle_and_dirty_rect_skip_work() {
        let h1 = wasm_wet_mix_session_create(64, 64, 0, 0);
        assert_ne!(h1, 0);
        let mut rect = [99u32; 4];
        let mut px = [0u8; 64 * 64 * 4];
        unsafe {
            assert_eq!(wasm_wet_mix_session_read_dirty_rgba(h1, px.as_mut_ptr(), px.len(), rect.as_mut_ptr()), 0);
        }
        assert_eq!(rect, [0, 0, 0, 0]);

        let bg = [120u8; 64 * 64 * 4];
        unsafe {
            assert_eq!(wasm_wet_mix_session_upload_tile(h1, 0, 0, 64, 64, bg.as_ptr(), bg.len()), 0);
        }
        let dabs = [32.0f32, 32.0, 1.0, 1.0, 38.0, 32.0, 1.0, 1.0];
        let pf = [
            12.0, 0.5, 0.7, 0.6, 0.5, 220.0, 40.0, 30.0, 0.06, 0.1, 0.1, 0.0, 0.25, 0.1, 0.1,
            1.0, 1.0, 1.65, 0.35, 1.0,
        ];
        let pu = [1u32, 12345u32, 0u32, FLAG_RESET_WELL_AND_LOAD | FLAG_USE_SPEED_LOAD | FLAG_FAMILY_OIL];
        unsafe {
            assert_eq!(
                wasm_wet_mix_session_stamp_dabs(h1, dabs.as_ptr(), 2, pf.as_ptr(), 20, pu.as_ptr(), 4),
                2
            );
            assert!(wasm_wet_mix_session_read_dirty_rgba(h1, px.as_mut_ptr(), px.len(), rect.as_mut_ptr()) > 0);
        }
        assert!(rect[2] > 0 && rect[3] > 0);
        // Second read with no new dabs skips readback cleanly.
        unsafe {
            assert_eq!(wasm_wet_mix_session_read_dirty_rgba(h1, px.as_mut_ptr(), px.len(), rect.as_mut_ptr()), 0);
        }
        assert_eq!(rect, [0, 0, 0, 0]);
        assert_eq!(wasm_wet_mix_session_destroy(h1), 1);
        assert_eq!(wasm_wet_mix_session_destroy(h1), 0);
        let h2 = wasm_wet_mix_session_create(512, 512, 1, 256);
        assert_ne!(h2, h1);
        assert_eq!(wasm_wet_mix_session_destroy(h1), 0);
        assert_eq!(wasm_wet_mix_session_destroy(h2), 1);
    }

    #[test]
    fn sparse_tile_mode_tracks_bitmap_and_reads_dirty_across_boundary() {
        let h = wasm_wet_mix_session_create(512, 512, 1, 256);
        assert_ne!(h, 0);
        let tile = [200u8; 256 * 256 * 4];
        unsafe {
            assert_eq!(wasm_wet_mix_session_upload_tile(h, 0, 0, 256, 256, tile.as_ptr(), tile.len()), 0);
            assert_eq!(wasm_wet_mix_session_upload_tile(h, 1, 0, 256, 256, tile.as_ptr(), tile.len()), 0);
        }
        let dabs = [255.0f32, 40.0, 1.0, 1.0];
        let pf = [
            16.0, 0.5, 0.8, 0.5, 0.5, 20.0, 100.0, 220.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0,
            1.0, 1.0, 1.65, 0.35, 1.0,
        ];
        let pu = [2u32, 77u32, 0u32, FLAG_RESET_WELL_AND_LOAD];
        let mut rect = [0u32; 4];
        let mut out = [0u8; 64 * 64 * 4];
        unsafe {
            assert_eq!(wasm_wet_mix_session_stamp_dabs(h, dabs.as_ptr(), 1, pf.as_ptr(), 20, pu.as_ptr(), 4), 1);
            assert!(wasm_wet_mix_session_read_dirty_rgba(h, out.as_mut_ptr(), out.len(), rect.as_mut_ptr()) > 0);
        }
        assert!(rect[0] < 256 && rect[0] + rect[2] > 256);
        let mut stats_u = [0u32; 2];
        let mut stats_b = 0.0f64;
        unsafe {
            assert_eq!(wasm_wet_mix_session_stats(stats_u.as_mut_ptr(), &mut stats_b), 0);
        }
        assert!(stats_u[0] >= 1 && stats_u[1] >= 2 && stats_b > 0.0);
        assert_eq!(wasm_wet_mix_session_destroy(h), 1);
    }

    #[test]
    fn giant_radius_clamps_safely_and_overlap_leaves_out_rect_untouched() {
        let h = wasm_wet_mix_session_create(64, 64, 0, 0);
        assert_ne!(h, 0);
        let dabs = [32.0f32, 32.0, 100.0, 1.0];
        let pf = [
            1e10, 0.5, 0.6, 0.5, 0.5, 220.0, 80.0, 40.0, 0.0, 0.0, 0.0, 0.0, 0.5, 0.0, 0.0,
            1.0, 1.0, 1.65, 0.35, 1.0,
        ];
        let pu = [0u32, 1u32, 0u32, FLAG_RESET_WELL_AND_LOAD];
        unsafe {
            assert_eq!(wasm_wet_mix_session_stamp_dabs(h, dabs.as_ptr(), 1, pf.as_ptr(), 20, pu.as_ptr(), 4), 1);
        }
        // Overlap `out_rect_u32_ptr` inside `out_rgba_ptr` — must return FFI_ERR_NULL_OR_ALIAS and leave sentinel intact.
        let mut shared = [99u32; 64 * 64];
        let out_rect_ptr = shared.as_mut_ptr();
        let out_rgba_ptr = shared.as_mut_ptr().cast::<u8>();
        unsafe {
            assert_eq!(
                wasm_wet_mix_session_read_dirty_rgba(h, out_rgba_ptr, shared.len() * 4, out_rect_ptr),
                FFI_ERR_NULL_OR_ALIAS,
            );
        }
        assert_eq!(&shared[..4], &[99, 99, 99, 99]);
        assert_eq!(wasm_wet_mix_session_destroy(h), 1);
    }

    #[test]
    fn chunked_stamp_dabs_preserves_last_dab_for_speed_load() {
        let bg = [180u8; 64 * 64 * 4];
        let dabs = [10.0f32, 32.0, 1.0, 1.0, 40.0, 32.0, 1.0, 1.0];
        let pf = [
            10.0, 0.5, 0.7, 0.5, 0.5, 220.0, 40.0, 30.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0,
            1.0, 1.0, 1.65, 0.35, 1.0,
        ];
        let h_batch = wasm_wet_mix_session_create(64, 64, 0, 0);
        let h_chunk = wasm_wet_mix_session_create(64, 64, 0, 0);
        let mut out_batch = [0u8; 64 * 64 * 4];
        let mut out_chunk = [0u8; 64 * 64 * 4];
        let mut r1 = [0u32; 4];
        let mut r2 = [0u32; 4];
        unsafe {
            assert_eq!(wasm_wet_mix_session_upload_tile(h_batch, 0, 0, 64, 64, bg.as_ptr(), bg.len()), 0);
            assert_eq!(wasm_wet_mix_session_upload_tile(h_chunk, 0, 0, 64, 64, bg.as_ptr(), bg.len()), 0);
            let pu_start = [0u32, 9u32, 0u32, FLAG_RESET_WELL_AND_LOAD | FLAG_USE_SPEED_LOAD | FLAG_FAMILY_OIL];
            let pu_cont = [0u32, 9u32, 1u32, FLAG_USE_SPEED_LOAD | FLAG_FAMILY_OIL];
            assert_eq!(wasm_wet_mix_session_stamp_dabs(h_batch, dabs.as_ptr(), 2, pf.as_ptr(), 20, pu_start.as_ptr(), 4), 2);
            assert_eq!(wasm_wet_mix_session_stamp_dabs(h_chunk, dabs.as_ptr(), 1, pf.as_ptr(), 20, pu_start.as_ptr(), 4), 1);
            assert_eq!(wasm_wet_mix_session_stamp_dabs(h_chunk, dabs[4..].as_ptr(), 1, pf.as_ptr(), 20, pu_cont.as_ptr(), 4), 1);
            assert_eq!(
                wasm_wet_mix_session_read_dirty_rgba(h_batch, out_batch.as_mut_ptr(), out_batch.len(), r1.as_mut_ptr()),
                wasm_wet_mix_session_read_dirty_rgba(h_chunk, out_chunk.as_mut_ptr(), out_chunk.len(), r2.as_mut_ptr()),
            );
        }
        assert_eq!(r1, r2);
        assert_eq!(out_batch, out_chunk);
        assert_eq!(wasm_wet_mix_session_destroy(h_batch), 1);
        assert_eq!(wasm_wet_mix_session_destroy(h_chunk), 1);
    }

    #[test]
    fn chunked_trailing_lookahead_matches_oneshot_byte_for_byte() {
        use crate::session::FLAG_HAS_TRAILING_LOOKAHEAD;
        let bg: alloc::vec::Vec<u8> = (0..(64 * 64 * 4))
            .map(|i| match i % 4 { 0 => ((i * 3) & 255) as u8, 1 => ((i * 7) & 255) as u8, 2 => ((i * 11) & 255) as u8, _ => if i % 52 == 3 { 180 } else { 255 } })
            .collect();
        let dabs: [f32; 24] = [
            12.0, 20.0, 1.0, 1.0,
            20.0, 24.0, 0.95, 0.95,
            29.0, 31.0, 1.0, 0.9,
            37.0, 28.0, 0.9, 1.0,
            45.0, 38.0, 1.0, 0.85,
            51.0, 44.0, 0.88, 0.92,
        ];
        let dab_total = dabs.len() / 4;
        for mix_model in [0u32, 1u32, 2u32] {
            for blur in [0.0f32, 0.25f32] {
                let pf = [
                    10.0, 0.55, 0.78, 0.62, 0.5, 220.0, 55.0, 25.0,
                    0.08, 0.35, 0.4, 0.0, blur, 0.0, 0.0,
                    1.0, 1.0, 1.65, 0.35, 1.0,
                ];
                let h_once = wasm_wet_mix_session_create(64, 64, 0, 0);
                let mut out_once = [0u8; 64 * 64 * 4];
                let mut r_once = [0u32; 4];
                unsafe {
                    assert_eq!(wasm_wet_mix_session_upload_tile(h_once, 0, 0, 64, 64, bg.as_ptr(), bg.len()), 0);
                    let pu_once = [mix_model, 42u32, 0u32, FLAG_RESET_WELL_AND_LOAD | FLAG_FAMILY_OIL];
                    assert_eq!(wasm_wet_mix_session_stamp_dabs(h_once, dabs.as_ptr(), dab_total as u32, pf.as_ptr(), 20, pu_once.as_ptr(), 4), dab_total as i32);
                    assert!(wasm_wet_mix_session_read_dirty_rgba(h_once, out_once.as_mut_ptr(), out_once.len(), r_once.as_mut_ptr()) > 0);
                }
                assert_eq!(wasm_wet_mix_session_destroy(h_once), 1);

                for chunk in [1usize, 2, 3] {
                    let h_chunk = wasm_wet_mix_session_create(64, 64, 0, 0);
                    let mut out_chunk = [0u8; 64 * 64 * 4];
                    let mut r_chunk = [0u32; 4];
                    unsafe {
                        assert_eq!(wasm_wet_mix_session_upload_tile(h_chunk, 0, 0, 64, 64, bg.as_ptr(), bg.len()), 0);
                        // 단일 lookahead(1개만 전달) 시 0 반환·무변경 확인.
                        let pu_short = [mix_model, 42u32, 0u32, FLAG_RESET_WELL_AND_LOAD | FLAG_FAMILY_OIL | FLAG_HAS_TRAILING_LOOKAHEAD];
                        assert_eq!(wasm_wet_mix_session_stamp_dabs(h_chunk, dabs.as_ptr(), 1, pf.as_ptr(), 20, pu_short.as_ptr(), 4), 0);

                        let mut pos = 0usize;
                        while pos < dab_total {
                            let end = (pos + chunk).min(dab_total);
                            let has_la = end < dab_total;
                            let wire_count = end - pos + usize::from(has_la);
                            let mut flags = FLAG_FAMILY_OIL;
                            if pos == 0 { flags |= FLAG_RESET_WELL_AND_LOAD; }
                            if has_la { flags |= FLAG_HAS_TRAILING_LOOKAHEAD; }
                            let pu = [mix_model, 42u32, pos as u32, flags];
                            let rc = wasm_wet_mix_session_stamp_dabs(
                                h_chunk,
                                dabs[pos * 4..].as_ptr(),
                                wire_count as u32,
                                pf.as_ptr(), 20, pu.as_ptr(), 4,
                            );
                            assert_eq!(rc, (end - pos) as i32);
                            pos = end;
                        }
                        assert!(wasm_wet_mix_session_read_dirty_rgba(h_chunk, out_chunk.as_mut_ptr(), out_chunk.len(), r_chunk.as_mut_ptr()) > 0);
                    }
                    assert_eq!(r_once, r_chunk, "rect mismatch model={mix_model} blur={blur} chunk={chunk}");
                    assert_eq!(out_once, out_chunk, "pixel mismatch model={mix_model} blur={blur} chunk={chunk}");
                    assert_eq!(wasm_wet_mix_session_destroy(h_chunk), 1);
                }
            }
        }
    }
}
