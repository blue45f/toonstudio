//! 무글루(Zero-Glue) 64-bit WASM64(Memory64) & WASM32 겸용 C-ABI 바인딩 (`studio-llm-hybrid-store`).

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

#[allow(unsafe_code)]
#[inline]
unsafe fn checked_raw_slice<'a, T>(ptr_addr: *const T, len: usize) -> Result<&'a [T], i32> {
    if ptr_addr.is_null() || len == 0 || len > isize::MAX as usize {
        return Err(-1);
    }
    let Some(byte_len) = len.checked_mul(mem::size_of::<T>()) else {
        return Err(-1);
    };
    if byte_len > isize::MAX as usize || (ptr_addr as usize).checked_add(byte_len).is_none() {
        return Err(-1);
    }
    if !(ptr_addr as usize).is_multiple_of(mem::align_of::<T>()) {
        return Err(-2);
    }
    // SAFETY: 호출자가 `[ptr_addr, ptr_addr + len)`의 유효·불변 메모리를 보장하며,
    // null·정렬·`len <= isize::MAX`·`checked_mul` 바이트 길이·주소 공간 오버플로를 모두 검증했다.
    Ok(unsafe { slice::from_raw_parts(ptr_addr, len) })
}

#[allow(unsafe_code)]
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

#[allow(unsafe_code)]
#[no_mangle]
pub extern "C" fn studio_rag_wasm_alloc(byte_len: usize) -> *mut u8 {
    if byte_len == 0 || byte_len > isize::MAX as usize {
        return ptr::null_mut();
    }
    let Ok(layout) = Layout::from_size_align(byte_len, ALIGN_BYTES) else {
        return ptr::null_mut();
    };
    // SAFETY: `byte_len > 0` 및 `isize::MAX` 이하의 16바이트 정렬 레이아웃이 검증되었다.
    unsafe { alloc(layout) }
}

/// # Safety
/// `ptr_addr`은 반드시 `studio_rag_wasm_alloc(byte_len)`에서 할당된 정렬 포인터여야 하며 중복 해제할 수 없다.
#[allow(unsafe_code)]
#[no_mangle]
pub unsafe extern "C" fn studio_rag_wasm_free(ptr_addr: *mut u8, byte_len: usize) {
    if ptr_addr.is_null()
        || byte_len == 0
        || byte_len > isize::MAX as usize
        || !(ptr_addr as usize).is_multiple_of(ALIGN_BYTES)
        || (ptr_addr as usize).checked_add(byte_len).is_none()
    {
        return;
    }
    let Ok(layout) = Layout::from_size_align(byte_len, ALIGN_BYTES) else {
        return;
    };
    // SAFETY: 호출자가 동일한 `(byte_len, ALIGN_BYTES)` 레이아웃으로 할당한 정렬 포인터를 전달했다.
    unsafe { dealloc(ptr_addr, layout) };
}

#[allow(unsafe_code)]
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

#[allow(unsafe_code)]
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

/// # Safety
/// `json_ptr`은 `json_len` 바이트, `emb_ptr`은 4바이트 정렬된 `emb_len`개 `f32`의 유효한 읽기 전용 메모리를 가리켜야 한다.
#[allow(unsafe_code)]
#[no_mangle]
pub unsafe extern "C" fn studio_rag_upsert_document(
    handle: u32,
    json_ptr: *const u8,
    json_len: usize,
    emb_ptr: *const f32,
    emb_len: usize,
) -> i32 {
    // SAFETY: `checked_raw_slice`가 null·정렬·`len <= isize::MAX`·`checked_mul` 바이트 길이·주소 오버플로를 검증한다.
    let json_bytes = match unsafe { checked_raw_slice(json_ptr, json_len) } {
        Ok(s) => s,
        Err(code) => return code,
    };
    let embedding = match unsafe { checked_raw_slice(emb_ptr, emb_len) } {
        Ok(s) => s,
        Err(code) => return code,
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
        Ok(()) => i32::try_from(engine.document_count()).unwrap_or(-8),
        Err(_) => -7,
    }
}

/// # Safety
/// `json_ptr`은 `json_len` 바이트의 유효한 읽기 전용 메모리를 가리켜야 한다.
#[allow(unsafe_code)]
#[no_mangle]
pub unsafe extern "C" fn studio_rag_add_edge(
    handle: u32,
    json_ptr: *const u8,
    json_len: usize,
) -> i32 {
    // SAFETY: `checked_raw_slice`가 null·`len <= isize::MAX`·바이트 길이 및 주소 오버플로를 검증한다.
    let Ok(json_bytes) = (unsafe { checked_raw_slice(json_ptr, json_len) }) else {
        return -1;
    };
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

/// # Safety
/// `query_ptr`은 `query_len` 바이트의 유효한 읽기 전용 메모리를 가리켜야 한다.
#[allow(unsafe_code)]
#[no_mangle]
pub unsafe extern "C" fn studio_rag_query(
    handle: u32,
    query_ptr: *const u8,
    query_len: usize,
) -> i32 {
    // SAFETY: `checked_raw_slice`가 null·`len <= isize::MAX`·바이트 길이 및 주소 오버플로를 검증한다.
    let Ok(query_bytes) = (unsafe { checked_raw_slice(query_ptr, query_len) }) else {
        return -1;
    };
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
            let Ok(len) = i32::try_from(bytes.len()) else {
                guard.last_output.clear();
                return -6;
            };
            guard.last_output = bytes;
            len
        }
        Err(_) => -5,
    }
}

#[allow(unsafe_code)]
#[no_mangle]
pub extern "C" fn studio_rag_last_output_ptr() -> *const u8 {
    let Ok(guard) = registry().lock() else {
        return ptr::null();
    };
    guard.last_output.as_ptr()
}

#[allow(unsafe_code)]
#[no_mangle]
pub extern "C" fn studio_rag_last_output_len() -> usize {
    let Ok(guard) = registry().lock() else {
        return 0;
    };
    guard.last_output.len()
}

#[cfg(test)]
#[allow(unsafe_code)]
mod tests {
    use super::*;

    #[test]
    fn rag_c_abi_enforces_null_alignment_checked_mul_and_address_overflow_guards() {
        let handle = studio_rag_create(4);
        assert!(handle > 0);

        let valid_doc = br#"{"doc_id":1,"tenant_id":"t1","project_id":"p1","entity_kind":"character","title":"Hero","content":"main protagonist","estimated_tokens":8}"#;
        let valid_emb = [0.5_f32, 0.5, 0.5, 0.5];

        // 정상 upsert
        let rc = unsafe {
            studio_rag_upsert_document(
                handle,
                valid_doc.as_ptr(),
                valid_doc.len(),
                valid_emb.as_ptr(),
                valid_emb.len(),
            )
        };
        assert_eq!(rc, 1);

        // 비정렬 f32 포인터 -> -2
        let unaligned_buf = [0_u8; 32];
        let unaligned_ptr = unsafe { unaligned_buf.as_ptr().add(1) }.cast::<f32>();
        assert_eq!(
            unsafe {
                studio_rag_upsert_document(
                    handle,
                    valid_doc.as_ptr(),
                    valid_doc.len(),
                    unaligned_ptr,
                    4,
                )
            },
            -2
        );

        // checked_mul 바이트 길이 오버플로 (`emb_len * 4 > isize::MAX`) -> -1
        let huge_f32_len = (isize::MAX as usize / mem::size_of::<f32>()) + 1;
        assert_eq!(
            unsafe {
                studio_rag_upsert_document(
                    handle,
                    valid_doc.as_ptr(),
                    valid_doc.len(),
                    valid_emb.as_ptr(),
                    huge_f32_len,
                )
            },
            -1
        );

        // json_len > isize::MAX -> -1
        assert_eq!(
            unsafe {
                studio_rag_upsert_document(
                    handle,
                    valid_doc.as_ptr(),
                    isize::MAX as usize + 1,
                    valid_emb.as_ptr(),
                    valid_emb.len(),
                )
            },
            -1
        );

        // 주소 공간 랩어라운드 포인터 -> -1
        let wrap_ptr = (usize::MAX - 2) as *const u8;
        assert_eq!(unsafe { studio_rag_add_edge(handle, wrap_ptr, 8) }, -1);
        assert_eq!(unsafe { studio_rag_query(handle, wrap_ptr, 8) }, -1);
        assert_eq!(
            unsafe { studio_rag_add_edge(handle, valid_doc.as_ptr(), isize::MAX as usize + 1) },
            -1
        );
        assert_eq!(
            unsafe { studio_rag_query(handle, valid_doc.as_ptr(), isize::MAX as usize + 1) },
            -1
        );

        // alloc / free 라운드트립 및 비정렬 free 무해 차단
        let alloc_ptr = studio_rag_wasm_alloc(64);
        assert!(!alloc_ptr.is_null());
        assert!((alloc_ptr as usize).is_multiple_of(ALIGN_BYTES));
        unsafe { studio_rag_wasm_free(alloc_ptr.add(1), 64) };
        unsafe { studio_rag_wasm_free(alloc_ptr, 64) };
        assert!(studio_rag_wasm_alloc(0).is_null());
        assert!(studio_rag_wasm_alloc(isize::MAX as usize + 1).is_null());

        assert_eq!(studio_rag_destroy(handle), 1);
    }
}
