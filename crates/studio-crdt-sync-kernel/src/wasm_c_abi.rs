//! 무글루(Zero-Glue) 64-bit WASM64(Memory64) & WASM32 겸용 C-ABI 바인딩 (`studio-crdt-sync-kernel`).

#![allow(unsafe_code, clippy::missing_safety_doc)]

use crate::{CrdtElementOp, LayerDomainKind, StudioCrdtDocument};
use serde::Deserialize;
use std::alloc::{alloc, dealloc, Layout};
use std::collections::HashMap;
use std::ptr;
use std::slice;
use std::sync::{Mutex, OnceLock};

const ALIGN_BYTES: usize = 16;
const MAX_RETAINED_CABI_BYTES: usize = 4 * 1024 * 1024;

#[no_mangle]
pub extern "C" fn studio_crdt_pointer_width_bits() -> u32 {
    usize::BITS
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct LocalEditPayload {
    element_id: String,
    cut_id: String,
    layer_kind: LayerDomainKind,
    value: Option<String>,
    wall_ms: u64,
}

struct CrdtCAbiRegistry {
    next_id: u32,
    docs: HashMap<u32, StudioCrdtDocument>,
    last_output: Vec<u8>,
    input_staging: Vec<u8>,
}

impl CrdtCAbiRegistry {
    fn write_json_output<T: serde::Serialize>(&mut self, value: &T) -> i32 {
        self.last_output.clear();
        if self.last_output.capacity() > MAX_RETAINED_CABI_BYTES {
            self.last_output = Vec::with_capacity(4096);
        }
        if serde_json::to_writer(&mut self.last_output, value).is_err() {
            self.last_output.clear();
            return 0;
        }
        let Ok(len) = i32::try_from(self.last_output.len()) else {
            self.last_output.clear();
            return -6;
        };
        len
    }

    fn stage_input(&mut self, min_bytes: usize) -> *mut u8 {
        if min_bytes == 0 || min_bytes > isize::MAX as usize {
            return ptr::null_mut();
        }
        if self.input_staging.capacity() > MAX_RETAINED_CABI_BYTES
            && min_bytes <= MAX_RETAINED_CABI_BYTES
        {
            self.input_staging = Vec::with_capacity(min_bytes.max(1024));
        }
        if self.input_staging.len() < min_bytes {
            self.input_staging.resize(min_bytes, 0);
        }
        self.input_staging.as_mut_ptr()
    }
}

fn registry() -> &'static Mutex<CrdtCAbiRegistry> {
    static REG: OnceLock<Mutex<CrdtCAbiRegistry>> = OnceLock::new();
    REG.get_or_init(|| {
        Mutex::new(CrdtCAbiRegistry {
            next_id: 1,
            docs: HashMap::new(),
            last_output: Vec::with_capacity(1024),
            input_staging: Vec::with_capacity(4096),
        })
    })
}

#[no_mangle]
pub extern "C" fn studio_crdt_input_staging_ptr(min_bytes: usize) -> *mut u8 {
    let Ok(mut guard) = registry().lock() else {
        return ptr::null_mut();
    };
    guard.stage_input(min_bytes)
}

#[no_mangle]
pub extern "C" fn studio_crdt_wasm_alloc(byte_len: usize) -> *mut u8 {
    if byte_len == 0 {
        return ptr::null_mut();
    }
    let Ok(layout) = Layout::from_size_align(byte_len, ALIGN_BYTES) else {
        return ptr::null_mut();
    };
    unsafe { alloc(layout) }
}

#[no_mangle]
pub unsafe extern "C" fn studio_crdt_wasm_free(ptr_addr: *mut u8, byte_len: usize) {
    if ptr_addr.is_null() || byte_len == 0 {
        return;
    }
    let Ok(layout) = Layout::from_size_align(byte_len, ALIGN_BYTES) else {
        return;
    };
    unsafe { dealloc(ptr_addr, layout) };
}

#[no_mangle]
pub extern "C" fn studio_crdt_create(local_actor_id: u32) -> u32 {
    let Ok(mut guard) = registry().lock() else {
        return 0;
    };
    let id = guard.next_id;
    guard.next_id = guard.next_id.saturating_add(1);
    guard
        .docs
        .insert(id, StudioCrdtDocument::new(local_actor_id));
    id
}

#[no_mangle]
pub extern "C" fn studio_crdt_destroy(handle: u32) -> i32 {
    let Ok(mut guard) = registry().lock() else {
        return -1;
    };
    if guard.docs.remove(&handle).is_some() {
        1
    } else {
        0
    }
}

#[no_mangle]
pub extern "C" fn studio_crdt_set_actor_mask(handle: u32, actor_id: u32, mask: u32) -> i32 {
    let Ok(mut guard) = registry().lock() else {
        return -1;
    };
    let Some(doc) = guard.docs.get_mut(&handle) else {
        return -2;
    };
    doc.set_actor_layer_mask(actor_id, (mask & 0xFF) as u8);
    1
}

#[no_mangle]
pub unsafe extern "C" fn studio_crdt_apply_local(
    handle: u32,
    json_ptr: *const u8,
    json_len: usize,
) -> i32 {
    if json_ptr.is_null() || json_len == 0 || json_len > isize::MAX as usize {
        return -1;
    }
    let raw = unsafe { slice::from_raw_parts(json_ptr, json_len) };
    let Ok(req) = serde_json::from_slice::<LocalEditPayload>(raw) else {
        return -2;
    };
    let Ok(mut guard) = registry().lock() else {
        return -3;
    };
    let Some(doc) = guard.docs.get_mut(&handle) else {
        return -4;
    };
    let op = match doc.apply_local_edit(
        req.element_id,
        req.cut_id,
        req.layer_kind,
        req.value,
        req.wall_ms,
    ) {
        Ok(op) => op,
        Err(_) => return -5,
    };
    guard.write_json_output(&op)
}

#[no_mangle]
pub unsafe extern "C" fn studio_crdt_apply_remote_batch(
    handle: u32,
    ops_ptr: *const u8,
    ops_len: usize,
    wall_ms: u64,
) -> i32 {
    if ops_ptr.is_null() || ops_len == 0 || ops_len > isize::MAX as usize {
        return -1;
    }
    let raw = unsafe { slice::from_raw_parts(ops_ptr, ops_len) };
    let Ok(ops) = serde_json::from_slice::<Vec<CrdtElementOp>>(raw) else {
        return -2;
    };
    let Ok(mut guard) = registry().lock() else {
        return -3;
    };
    let Some(doc) = guard.docs.get_mut(&handle) else {
        return -4;
    };
    match doc.apply_remote_delta_batch(&ops, wall_ms) {
        Ok(applied) => i32::try_from(applied).unwrap_or(-6),
        Err(_) => -5,
    }
}

#[no_mangle]
pub extern "C" fn studio_crdt_undo_local(handle: u32, wall_ms: u64) -> i32 {
    let Ok(mut guard) = registry().lock() else {
        return -1;
    };
    let Some(doc) = guard.docs.get_mut(&handle) else {
        return -2;
    };
    let Some(op) = doc.undo_local(wall_ms) else {
        return 0;
    };
    guard.write_json_output(&op)
}

#[no_mangle]
pub extern "C" fn studio_crdt_redo_local(handle: u32, wall_ms: u64) -> i32 {
    let Ok(mut guard) = registry().lock() else {
        return -1;
    };
    let Some(doc) = guard.docs.get_mut(&handle) else {
        return -2;
    };
    let Some(op) = doc.redo_local(wall_ms) else {
        return 0;
    };
    guard.write_json_output(&op)
}

#[no_mangle]
pub unsafe extern "C" fn studio_crdt_get_live_value(
    handle: u32,
    id_ptr: *const u8,
    id_len: usize,
) -> i32 {
    if id_ptr.is_null() || id_len == 0 || id_len > isize::MAX as usize {
        return -1;
    }
    let raw = unsafe { slice::from_raw_parts(id_ptr, id_len) };
    let Ok(element_id) = std::str::from_utf8(raw) else {
        return -2;
    };
    let Ok(mut guard) = registry().lock() else {
        return -3;
    };
    let reg = &mut *guard;
    let Some(doc) = reg.docs.get(&handle) else {
        return -4;
    };
    let Some(val) = doc.get_live_value(element_id) else {
        return -10;
    };
    let bytes = val.as_bytes();
    reg.last_output.clear();
    if reg.last_output.capacity() > MAX_RETAINED_CABI_BYTES
        && bytes.len() <= MAX_RETAINED_CABI_BYTES
    {
        reg.last_output = Vec::with_capacity(bytes.len().max(256));
    }
    reg.last_output.extend_from_slice(bytes);
    let Ok(len) = i32::try_from(reg.last_output.len()) else {
        reg.last_output.clear();
        return -6;
    };
    len
}

#[no_mangle]
pub extern "C" fn studio_crdt_last_output_ptr() -> *const u8 {
    let Ok(guard) = registry().lock() else {
        return ptr::null();
    };
    guard.last_output.as_ptr()
}

#[no_mangle]
pub extern "C" fn studio_crdt_last_output_len() -> usize {
    let Ok(guard) = registry().lock() else {
        return 0;
    };
    guard.last_output.len()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn crdt_c_abi_reuses_persistent_output_and_staging_buffers_without_realloc() {
        let handle = studio_crdt_create(7);
        assert!(handle > 0);
        let st_ptr_1 = studio_crdt_input_staging_ptr(128);
        assert!(!st_ptr_1.is_null());
        let st_ptr_2 = studio_crdt_input_staging_ptr(64);
        assert_eq!(st_ptr_1, st_ptr_2);

        let payload =
            br#"{"elementId":"e1","cutId":"c1","layerKind":"lineart","value":"abc","wallMs":100}"#;
        let rc = unsafe { studio_crdt_apply_local(handle, payload.as_ptr(), payload.len()) };
        assert!(rc > 0);
        let out_ptr_1 = studio_crdt_last_output_ptr();
        let cap_1 = registry().lock().unwrap().last_output.capacity();

        let payload2 =
            br#"{"elementId":"e1","cutId":"c1","layerKind":"lineart","value":"xyz","wallMs":101}"#;
        let rc2 = unsafe { studio_crdt_apply_local(handle, payload2.as_ptr(), payload2.len()) };
        assert!(rc2 > 0);
        let out_ptr_2 = studio_crdt_last_output_ptr();
        let cap_2 = registry().lock().unwrap().last_output.capacity();
        assert_eq!(out_ptr_1, out_ptr_2);
        assert_eq!(cap_1, cap_2);

        let id = b"e1";
        let get_rc = unsafe { studio_crdt_get_live_value(handle, id.as_ptr(), id.len()) };
        assert_eq!(get_rc, 3);
        let slice = unsafe {
            slice::from_raw_parts(studio_crdt_last_output_ptr(), studio_crdt_last_output_len())
        };
        assert_eq!(slice, b"xyz");

        // isize::MAX 초과 길이는 slice::from_raw_parts 이전에 -1로 차단한다.
        let dummy = [b'x'; 4];
        assert_eq!(
            unsafe { studio_crdt_apply_local(handle, dummy.as_ptr(), isize::MAX as usize + 1) },
            -1
        );
        assert_eq!(
            unsafe {
                studio_crdt_apply_remote_batch(handle, dummy.as_ptr(), isize::MAX as usize + 1, 102)
            },
            -1
        );
        assert_eq!(
            unsafe { studio_crdt_get_live_value(handle, dummy.as_ptr(), isize::MAX as usize + 1) },
            -1
        );

        assert_eq!(studio_crdt_destroy(handle), 1);
    }
}
