//! 무글루(Zero-Glue) 64-bit WASM64(Memory64) & WASM32 겸용 C-ABI 바인딩 (`studio-crdt-sync-kernel`).

use crate::{CrdtElementOp, LayerDomainKind, StudioCrdtDocument};
use serde::Deserialize;
use std::alloc::{alloc, dealloc, Layout};
#[cfg(not(target_family = "wasm"))]
use std::cell::RefCell;
use std::collections::HashMap;
use std::mem;
use std::ptr;
use std::slice;
use std::sync::{Mutex, OnceLock};

const ALIGN_BYTES: usize = 16;
const MAX_RETAINED_CABI_BYTES: usize = 4 * 1024 * 1024;

#[allow(unsafe_code)]
#[inline]
unsafe fn checked_raw_slice<'a, T>(ptr_addr: *const T, len: usize) -> Option<&'a [T]> {
    if ptr_addr.is_null() || len == 0 || len > isize::MAX as usize {
        return None;
    }
    if !(ptr_addr as usize).is_multiple_of(mem::align_of::<T>()) {
        return None;
    }
    let byte_len = len.checked_mul(mem::size_of::<T>())?;
    if byte_len > isize::MAX as usize {
        return None;
    }
    (ptr_addr as usize).checked_add(byte_len)?;
    // SAFETY: 호출자가 `[ptr_addr, ptr_addr + len)`의 유효·불변 메모리를 보장하며,
    // null·정렬·`len <= isize::MAX`·`checked_mul` 바이트 길이·주소 공간 오버플로를 모두 검증했다.
    Some(unsafe { slice::from_raw_parts(ptr_addr, len) })
}

#[allow(unsafe_code)]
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
}

struct CrdtCAbiBuffers {
    last_output: Vec<u8>,
    input_staging: Vec<u8>,
}

impl CrdtCAbiBuffers {
    fn new() -> Self {
        Self {
            last_output: Vec::with_capacity(1024),
            input_staging: Vec::with_capacity(4096),
        }
    }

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

    fn write_bytes_output(&mut self, bytes: &[u8]) -> i32 {
        self.last_output.clear();
        if self.last_output.capacity() > MAX_RETAINED_CABI_BYTES
            && bytes.len() <= MAX_RETAINED_CABI_BYTES
        {
            self.last_output = Vec::with_capacity(bytes.len().max(256));
        }
        self.last_output.extend_from_slice(bytes);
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
        })
    })
}

#[cfg(not(target_family = "wasm"))]
thread_local! {
    static NATIVE_CABI_BUFFERS: RefCell<CrdtCAbiBuffers> = RefCell::new(CrdtCAbiBuffers::new());
}

#[cfg(not(target_family = "wasm"))]
fn with_cabi_buffers<R>(f: impl FnOnce(&mut CrdtCAbiBuffers) -> R) -> Option<R> {
    NATIVE_CABI_BUFFERS.with(|cell| cell.try_borrow_mut().ok().map(|mut bufs| f(&mut bufs)))
}

#[cfg(target_family = "wasm")]
fn with_cabi_buffers<R>(f: impl FnOnce(&mut CrdtCAbiBuffers) -> R) -> Option<R> {
    static WASM_CABI_BUFFERS: OnceLock<Mutex<CrdtCAbiBuffers>> = OnceLock::new();
    WASM_CABI_BUFFERS
        .get_or_init(|| Mutex::new(CrdtCAbiBuffers::new()))
        .lock()
        .ok()
        .map(|mut guard| f(&mut guard))
}

/// 입력 스테이징 버퍼의 가변 포인터를 반환한다.
///
/// # Safety / Pointer Validity
/// - 네이티브 타깃(`not(target_family = "wasm")`)에서는 `thread_local!` 버퍼를 사용하므로
///   다른 스레드의 호출이 이 스레드의 스테이징 포인터를 재할당하거나 무효화하지 않는다.
/// - 반환된 포인터는 **같은 스레드**(WASM에서는 같은 인스턴스)가 `studio_crdt_input_staging_ptr`를
///   다시 호출하기 전까지 최소 `min_bytes` 바이트 동안 유효하다.
#[allow(unsafe_code)]
#[no_mangle]
pub extern "C" fn studio_crdt_input_staging_ptr(min_bytes: usize) -> *mut u8 {
    with_cabi_buffers(|bufs| bufs.stage_input(min_bytes)).unwrap_or(ptr::null_mut())
}

#[allow(unsafe_code)]
#[no_mangle]
pub extern "C" fn studio_crdt_wasm_alloc(byte_len: usize) -> *mut u8 {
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
/// `ptr_addr`은 반드시 `studio_crdt_wasm_alloc(byte_len)`에서 할당된 16바이트 정렬 포인터여야 하며 중복 해제할 수 없다.
#[allow(unsafe_code)]
#[no_mangle]
pub unsafe extern "C" fn studio_crdt_wasm_free(ptr_addr: *mut u8, byte_len: usize) {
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

#[allow(unsafe_code)]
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

#[allow(unsafe_code)]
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

/// # Safety
/// `json_ptr`은 `json_len` 바이트의 유효한 읽기 전용 메모리를 가리켜야 한다.
/// JSON 파싱이 `last_output` 갱신 전에 완료되므로 호출 스레드의 `input_staging` 또는 `last_output`을 가리켜도 안전하다.
#[allow(unsafe_code)]
#[no_mangle]
pub unsafe extern "C" fn studio_crdt_apply_local(
    handle: u32,
    json_ptr: *const u8,
    json_len: usize,
) -> i32 {
    let req = {
        // SAFETY: `checked_raw_slice`가 null·정렬·`len <= isize::MAX`·`checked_mul` 바이트 길이·주소 오버플로를 검증한다.
        let Some(raw) = (unsafe { checked_raw_slice(json_ptr, json_len) }) else {
            return -1;
        };
        let Ok(req) = serde_json::from_slice::<LocalEditPayload>(raw) else {
            return -2;
        };
        req
    };
    let op = {
        let Ok(mut guard) = registry().lock() else {
            return -3;
        };
        let Some(doc) = guard.docs.get_mut(&handle) else {
            return -4;
        };
        match doc.apply_local_edit(
            req.element_id,
            req.cut_id,
            req.layer_kind,
            req.value,
            req.wall_ms,
        ) {
            Ok(op) => op,
            Err(_) => return -5,
        }
    };
    with_cabi_buffers(|bufs| bufs.write_json_output(&op)).unwrap_or(-3)
}

/// # Safety
/// `ops_ptr`은 `ops_len` 바이트의 유효한 읽기 전용 메모리를 가리켜야 한다.
/// 역직렬화가 레지스트리 락 획득 전에 완료되므로 호출 스레드의 `input_staging` 또는 `last_output`을 가리켜도 안전하다.
#[allow(unsafe_code)]
#[no_mangle]
pub unsafe extern "C" fn studio_crdt_apply_remote_batch(
    handle: u32,
    ops_ptr: *const u8,
    ops_len: usize,
    wall_ms: u64,
) -> i32 {
    let ops = {
        // SAFETY: `checked_raw_slice`가 null·정렬·`len <= isize::MAX`·`checked_mul` 바이트 길이·주소 오버플로를 검증한다.
        let Some(raw) = (unsafe { checked_raw_slice(ops_ptr, ops_len) }) else {
            return -1;
        };
        let Ok(ops) = serde_json::from_slice::<Vec<CrdtElementOp>>(raw) else {
            return -2;
        };
        ops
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

#[allow(unsafe_code)]
#[no_mangle]
pub extern "C" fn studio_crdt_undo_local(handle: u32, wall_ms: u64) -> i32 {
    let op = {
        let Ok(mut guard) = registry().lock() else {
            return -1;
        };
        let Some(doc) = guard.docs.get_mut(&handle) else {
            return -2;
        };
        let Some(op) = doc.undo_local(wall_ms) else {
            return 0;
        };
        op
    };
    with_cabi_buffers(|bufs| bufs.write_json_output(&op)).unwrap_or(-1)
}

#[allow(unsafe_code)]
#[no_mangle]
pub extern "C" fn studio_crdt_redo_local(handle: u32, wall_ms: u64) -> i32 {
    let op = {
        let Ok(mut guard) = registry().lock() else {
            return -1;
        };
        let Some(doc) = guard.docs.get_mut(&handle) else {
            return -2;
        };
        let Some(op) = doc.redo_local(wall_ms) else {
            return 0;
        };
        op
    };
    with_cabi_buffers(|bufs| bufs.write_json_output(&op)).unwrap_or(-1)
}

/// # Safety
/// `id_ptr`은 `id_len` 바이트의 유효한 읽기 전용 UTF-8 메모리를 가리켜야 한다.
/// 함수는 락 획득 및 `last_output` 변경 전에 `element_id`를 소유 `String`으로 복사하므로
/// 호출 스레드의 `input_staging` 또는 `last_output` 포인터를 그대로 전달해도 앨리어싱 UB가 발생하지 않는다.
#[allow(unsafe_code)]
#[no_mangle]
pub unsafe extern "C" fn studio_crdt_get_live_value(
    handle: u32,
    id_ptr: *const u8,
    id_len: usize,
) -> i32 {
    let element_id = {
        // SAFETY: `checked_raw_slice`가 null·정렬·`len <= isize::MAX`·`checked_mul` 바이트 길이·주소 오버플로를 검증한다.
        let Some(raw) = (unsafe { checked_raw_slice(id_ptr, id_len) }) else {
            return -1;
        };
        let Ok(s) = std::str::from_utf8(raw) else {
            return -2;
        };
        s.to_owned()
    };
    let Ok(guard) = registry().lock() else {
        return -3;
    };
    let Some(doc) = guard.docs.get(&handle) else {
        return -4;
    };
    let Some(val) = doc.get_live_value(&element_id) else {
        return -10;
    };
    with_cabi_buffers(|bufs| bufs.write_bytes_output(val.as_bytes())).unwrap_or(-3)
}

/// 최근 출력 버퍼의 읽기 전용 포인터를 반환한다.
///
/// # Safety / Pointer Validity
/// 네이티브 타깃에서는 스레드 로컬 `last_output`을 가리키며, 같은 스레드(WASM에서는 같은 인스턴스)가
/// 출력을 생성하는 C-ABI 함수를 다시 호출하기 전까지 `studio_crdt_last_output_len()` 바이트 동안 유효하다.
#[allow(unsafe_code)]
#[no_mangle]
pub extern "C" fn studio_crdt_last_output_ptr() -> *const u8 {
    with_cabi_buffers(|bufs| bufs.last_output.as_ptr()).unwrap_or(ptr::null())
}

#[allow(unsafe_code)]
#[no_mangle]
pub extern "C" fn studio_crdt_last_output_len() -> usize {
    with_cabi_buffers(|bufs| bufs.last_output.len()).unwrap_or(0)
}

#[cfg(test)]
#[allow(unsafe_code)]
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
        let cap_1 = with_cabi_buffers(|b| b.last_output.capacity()).unwrap();

        let payload2 =
            br#"{"elementId":"e1","cutId":"c1","layerKind":"lineart","value":"xyz","wallMs":101}"#;
        let rc2 = unsafe { studio_crdt_apply_local(handle, payload2.as_ptr(), payload2.len()) };
        assert!(rc2 > 0);
        let out_ptr_2 = studio_crdt_last_output_ptr();
        let cap_2 = with_cabi_buffers(|b| b.last_output.capacity()).unwrap();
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

        // 주소 공간 랩어라운드 및 null/0 길이·비정렬 free 차단 검증
        let wrap_ptr = (usize::MAX - 2) as *const u8;
        assert_eq!(
            unsafe { studio_crdt_apply_local(handle, wrap_ptr, 8) },
            -1
        );
        assert_eq!(
            unsafe { studio_crdt_apply_remote_batch(handle, wrap_ptr, 8, 103) },
            -1
        );
        assert_eq!(
            unsafe { studio_crdt_get_live_value(handle, wrap_ptr, 8) },
            -1
        );
        let alloc_ptr = studio_crdt_wasm_alloc(64);
        assert!(!alloc_ptr.is_null());
        assert!((alloc_ptr as usize).is_multiple_of(ALIGN_BYTES));
        unsafe { studio_crdt_wasm_free(alloc_ptr.add(1), 64) };
        unsafe { studio_crdt_wasm_free(alloc_ptr, 64) };
        assert!(studio_crdt_wasm_alloc(isize::MAX as usize + 1).is_null());

        assert_eq!(studio_crdt_destroy(handle), 1);
    }

    #[test]
    fn crdt_c_abi_get_live_value_safely_handles_aliased_last_output_pointer() {
        let handle = studio_crdt_create(9);
        let large_val = "L".repeat(4096);
        let p1 = br#"{"elementId":"ptr-key","cutId":"c1","layerKind":"lineart","value":"target-id","wallMs":200}"#;
        let p2 = format!(
            r#"{{"elementId":"target-id","cutId":"c1","layerKind":"lineart","value":"{large_val}","wallMs":201}}"#
        );
        assert!(unsafe { studio_crdt_apply_local(handle, p1.as_ptr(), p1.len()) } > 0);
        assert!(unsafe { studio_crdt_apply_local(handle, p2.as_ptr(), p2.len()) } > 0);

        // 1차 조회로 `last_output`에 "target-id"를 적재한 뒤, `id_ptr == last_output_ptr`로 재호출해
        // `last_output` 재할당(4096B)을 유발해도 앨리어싱 없이 정확한 값을 돌려주어야 한다.
        assert_eq!(
            unsafe { studio_crdt_get_live_value(handle, b"ptr-key".as_ptr(), 7) },
            9
        );
        let aliased_ptr = studio_crdt_last_output_ptr();
        let aliased_len = studio_crdt_last_output_len();
        let rc = unsafe { studio_crdt_get_live_value(handle, aliased_ptr, aliased_len) };
        assert_eq!(rc, large_val.len() as i32);
        let got = unsafe {
            slice::from_raw_parts(studio_crdt_last_output_ptr(), studio_crdt_last_output_len())
        };
        assert_eq!(got, large_val.as_bytes());
        assert_eq!(studio_crdt_destroy(handle), 1);
    }

    #[cfg(not(target_family = "wasm"))]
    #[test]
    fn crdt_c_abi_native_staging_and_output_buffers_are_isolated_across_threads() {
        use std::sync::{Arc, Barrier};

        let handle = studio_crdt_create(11);
        let big_b = "B".repeat(16_384);
        let pa = br#"{"elementId":"t-a","cutId":"c1","layerKind":"lineart","value":"alpha-only","wallMs":300}"#;
        let pb = format!(
            r#"{{"elementId":"t-b","cutId":"c1","layerKind":"lineart","value":"{big_b}","wallMs":301}}"#
        );
        assert!(unsafe { studio_crdt_apply_local(handle, pa.as_ptr(), pa.len()) } > 0);
        assert!(unsafe { studio_crdt_apply_local(handle, pb.as_ptr(), pb.len()) } > 0);

        let barrier = Arc::new(Barrier::new(2));
        let b1 = Arc::clone(&barrier);
        let b2 = Arc::clone(&barrier);

        let t1 = std::thread::spawn(move || {
            let st = studio_crdt_input_staging_ptr(64);
            if !st.is_null() {
                unsafe { ptr::write_bytes(st, 0xA1, 64) };
                assert_eq!(
                    unsafe { studio_crdt_get_live_value(handle, b"t-a".as_ptr(), 3) },
                    10
                );
                let out_ptr = studio_crdt_last_output_ptr();
                b1.wait();
                b1.wait();
                let staged = unsafe { slice::from_raw_parts(st, 64) };
                assert!(staged.iter().all(|&b| b == 0xA1));
                assert_eq!(studio_crdt_last_output_ptr(), out_ptr);
                let out = unsafe {
                    slice::from_raw_parts(
                        studio_crdt_last_output_ptr(),
                        studio_crdt_last_output_len(),
                    )
                };
                assert_eq!(out, b"alpha-only");
                (st as usize, out_ptr as usize)
            } else {
                panic!("thread-1 staging pointer must be non-null");
            }
        });

        let t2 = std::thread::spawn(move || {
            b2.wait();
            // 다른 스레드에서 대용량 스테이징·출력 재할당을 강제해도 스레드 1의 포인터는 불변이어야 한다.
            let st_big = studio_crdt_input_staging_ptr(128 * 1024);
            if !st_big.is_null() {
                unsafe { ptr::write_bytes(st_big, 0xB2, 128 * 1024) };
                assert_eq!(
                    unsafe { studio_crdt_get_live_value(handle, b"t-b".as_ptr(), 3) },
                    big_b.len() as i32
                );
                let out_ptr = studio_crdt_last_output_ptr();
                let out = unsafe { slice::from_raw_parts(out_ptr, studio_crdt_last_output_len()) };
                assert_eq!(out, big_b.as_bytes());
                b2.wait();
                (st_big as usize, out_ptr as usize)
            } else {
                panic!("thread-2 staging pointer must be non-null");
            }
        });

        let (st1, out1) = t1.join().unwrap();
        let (st2, out2) = t2.join().unwrap();
        assert_ne!(st1, st2);
        assert_ne!(out1, out2);
        assert_eq!(studio_crdt_destroy(handle), 1);
    }
}
