//! 무글루(Zero-Glue) 64-bit WASM64(Memory64) & WASM32 겸용 C-ABI 바인딩 (`studio-llm-hybrid-store`).

#![allow(unsafe_code, clippy::missing_safety_doc)]

use crate::{
    Bm25Config, HnswConfig, HybridDocumentRecord, SemanticCacheConfig, StoryGraphEdge,
    StudioHybridRagEngine,
};
use std::alloc::{alloc, dealloc, Layout};
use std::collections::HashMap;
use std::mem;
use std::ptr;
use std::slice;
use std::sync::{Mutex, OnceLock};

const ALIGN_BYTES: usize = 16;

#[no_mangle]
pub extern "C" fn studio_rag_pointer_width_bits() -> u32 {
    usize::BITS
}

struct RagCAbiRegistry {
    next_id: u32,
    engines: HashMap<u32, StudioHybridRagEngine>,
    last_output: Vec<u8>,
}

fn registry() -> &'static Mutex<RagCAbiRegistry> {
    static REG: OnceLock<Mutex<RagCAbiRegistry>> = OnceLock::new();
    REG.get_or_init(|| {
        Mutex::new(RagCAbiRegistry {
            next_id: 1,
            engines: HashMap::new(),
            last_output: Vec::new(),
        })
    })
}

#[no_mangle]
pub extern "C" fn studio_rag_wasm_alloc(byte_len: usize) -> *mut u8 {
    if byte_len == 0 {
        return ptr::null_mut();
    }
    let Ok(layout) = Layout::from_size_align(byte_len, ALIGN_BYTES) else {
        return ptr::null_mut();
    };
    unsafe { alloc(layout) }
}

#[no_mangle]
pub unsafe extern "C" fn studio_rag_wasm_free(ptr_addr: *mut u8, byte_len: usize) {
    if ptr_addr.is_null() || byte_len == 0 {
        return;
    }
    let Ok(layout) = Layout::from_size_align(byte_len, ALIGN_BYTES) else {
        return;
    };
    unsafe { dealloc(ptr_addr, layout) };
}

#[no_mangle]
pub extern "C" fn studio_rag_create(dimension: u32) -> u32 {
    let dim = dimension as usize;
    let Ok(engine) = StudioHybridRagEngine::new(
        HnswConfig {
            dimension: dim,
            max_neighbors: 16,
            ef_search: 48,
        },
        Bm25Config::default(),
        SemanticCacheConfig {
            dimension: dim,
            max_entries: 512,
            similarity_threshold: 0.96,
            ttl_ms: 15 * 60 * 1_000,
        },
    ) else {
        return 0;
    };
    let Ok(mut guard) = registry().lock() else {
        return 0;
    };
    let id = guard.next_id;
    guard.next_id = guard.next_id.saturating_add(1);
    guard.engines.insert(id, engine);
    id
}

#[no_mangle]
pub extern "C" fn studio_rag_destroy(handle: u32) -> i32 {
    let Ok(mut guard) = registry().lock() else {
        return -1;
    };
    if guard.engines.remove(&handle).is_some() {
        1
    } else {
        0
    }
}

#[no_mangle]
pub unsafe extern "C" fn studio_rag_upsert_document(
    handle: u32,
    json_ptr: *const u8,
    json_len: usize,
    emb_ptr: *const f32,
    emb_len: usize,
) -> i32 {
    if json_ptr.is_null() || emb_ptr.is_null() || json_len == 0 || emb_len == 0 {
        return -1;
    }
    if !(emb_ptr as usize).is_multiple_of(mem::align_of::<f32>()) {
        return -2;
    }
    let (json_bytes, embedding) = unsafe {
        (
            slice::from_raw_parts(json_ptr, json_len),
            slice::from_raw_parts(emb_ptr, emb_len),
        )
    };
    let Ok(json_str) = std::str::from_utf8(json_bytes) else {
        return -3;
    };
    let Ok(record) = serde_json::from_str::<HybridDocumentRecord>(json_str) else {
        return -4;
    };
    let Ok(mut guard) = registry().lock() else {
        return -5;
    };
    let Some(engine) = guard.engines.get_mut(&handle) else {
        return -6;
    };
    match engine.upsert_document(record, embedding) {
        Ok(()) => engine.document_count() as i32,
        Err(_) => -7,
    }
}

#[no_mangle]
pub unsafe extern "C" fn studio_rag_add_edge(
    handle: u32,
    json_ptr: *const u8,
    json_len: usize,
) -> i32 {
    if json_ptr.is_null() || json_len == 0 {
        return -1;
    }
    let json_bytes = unsafe { slice::from_raw_parts(json_ptr, json_len) };
    let Ok(json_str) = std::str::from_utf8(json_bytes) else {
        return -2;
    };
    let Ok(edge) = serde_json::from_str::<StoryGraphEdge>(json_str) else {
        return -3;
    };
    let Ok(mut guard) = registry().lock() else {
        return -4;
    };
    let Some(engine) = guard.engines.get_mut(&handle) else {
        return -5;
    };
    engine.knowledge_graph_mut().add_edge(edge);
    1
}

#[no_mangle]
pub unsafe extern "C" fn studio_rag_query(
    handle: u32,
    query_ptr: *const u8,
    query_len: usize,
) -> i32 {
    if query_ptr.is_null() || query_len == 0 {
        return -1;
    }
    let query_bytes = unsafe { slice::from_raw_parts(query_ptr, query_len) };
    let Ok(query_str) = std::str::from_utf8(query_bytes) else {
        return -2;
    };
    let Ok(mut guard) = registry().lock() else {
        return -3;
    };
    let Some(engine) = guard.engines.get(&handle) else {
        return -4;
    };
    match engine.query_hybrid_rag_json(query_str) {
        Ok(out_json) => {
            let bytes = out_json.into_bytes();
            let len = bytes.len() as i32;
            guard.last_output = bytes;
            len
        }
        Err(_) => -5,
    }
}

#[no_mangle]
pub extern "C" fn studio_rag_last_output_ptr() -> *const u8 {
    let Ok(guard) = registry().lock() else {
        return ptr::null();
    };
    guard.last_output.as_ptr()
}

#[no_mangle]
pub extern "C" fn studio_rag_last_output_len() -> usize {
    let Ok(guard) = registry().lock() else {
        return 0;
    };
    guard.last_output.len()
}
