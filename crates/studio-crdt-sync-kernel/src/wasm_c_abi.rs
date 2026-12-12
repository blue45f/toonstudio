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
}

fn registry() -> &'static Mutex<CrdtCAbiRegistry> {
    static REG: OnceLock<Mutex<CrdtCAbiRegistry>> = OnceLock::new();
    REG.get_or_init(|| {
        Mutex::new(CrdtCAbiRegistry {
            next_id: 1,
            docs: HashMap::new(),
            last_output: Vec::new(),
        })
    })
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
    guard.docs.insert(id, StudioCrdtDocument::new(local_actor_id));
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
    if json_ptr.is_null() || json_len == 0 {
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
    match doc.apply_local_edit(req.element_id, req.cut_id, req.layer_kind, req.value, req.wall_ms) {
        Ok(op) => {
            let encoded = serde_json::to_vec(&op).unwrap_or_default();
            let len = encoded.len() as i32;
            guard.last_output = encoded;
            len
        }
        Err(_) => -5,
    }
}

#[no_mangle]
pub unsafe extern "C" fn studio_crdt_apply_remote_batch(
    handle: u32,
    ops_ptr: *const u8,
    ops_len: usize,
    wall_ms: u64,
) -> i32 {
    if ops_ptr.is_null() || ops_len == 0 {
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
        Ok(applied) => applied as i32,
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
    match doc.undo_local(wall_ms) {
        Some(op) => {
            let encoded = serde_json::to_vec(&op).unwrap_or_default();
            let len = encoded.len() as i32;
            guard.last_output = encoded;
            len
        }
        None => 0,
    }
}

#[no_mangle]
pub extern "C" fn studio_crdt_redo_local(handle: u32, wall_ms: u64) -> i32 {
    let Ok(mut guard) = registry().lock() else {
        return -1;
    };
    let Some(doc) = guard.docs.get_mut(&handle) else {
        return -2;
    };
    match doc.redo_local(wall_ms) {
        Some(op) => {
            let encoded = serde_json::to_vec(&op).unwrap_or_default();
            let len = encoded.len() as i32;
            guard.last_output = encoded;
            len
        }
        None => 0,
    }
}

#[no_mangle]
pub unsafe extern "C" fn studio_crdt_get_live_value(
    handle: u32,
    id_ptr: *const u8,
    id_len: usize,
) -> i32 {
    if id_ptr.is_null() || id_len == 0 {
        return -1;
    }
    let raw = unsafe { slice::from_raw_parts(id_ptr, id_len) };
    let Ok(element_id) = std::str::from_utf8(raw) else {
        return -2;
    };
    let Ok(mut guard) = registry().lock() else {
        return -3;
    };
    let Some(doc) = guard.docs.get(&handle) else {
        return -4;
    };
    match doc.get_live_value(element_id) {
        Some(val) => {
            let copied = val.as_bytes().to_vec();
            let len = copied.len() as i32;
            guard.last_output = copied;
            len
        }
        None => -10,
    }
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
