//! `wasm_alloc` / `wasm_free` 공용 구현.
//!
//! JS 호스트가 선형 메모리에 입력·출력 버퍼를 잡을 때 쓰는 힙 버퍼를 할당한다. 세 커널 크레이트가
//! 제각각 검사하던 조건을 가장 엄격한 쪽으로 통일한다.
//!
//! - 요청 크기는 `1..=`[`MAX_FFI_BUFFER_BYTES`](1 GiB)여야 한다.
//! - 정렬은 2의 거듭제곱이며 [`LINEAR_BUFFER_MAX_ALIGN`] 이하여야 하고, 최소 16바이트로 올린다.
//! - 해제 시 포인터가 그 정렬을 만족하지 않으면 할당기를 건드리지 않고 무시한다.

#![allow(unsafe_code)]

use alloc::alloc::{alloc, alloc_zeroed, dealloc, Layout};
use core::ptr;

use crate::pointer_guards::MAX_FFI_BUFFER_BYTES;

/// 모든 버퍼의 최소 정렬. `Uint8Array`·`Float32Array`·`v128` 제로카피 뷰를 보장한다.
pub const LINEAR_BUFFER_MIN_ALIGN: usize = 16;
/// 허용하는 최대 정렬(한 페이지).
pub const LINEAR_BUFFER_MAX_ALIGN: usize = 4096;

/// 요청이 유효하면 실제 할당에 쓸 레이아웃을 반환한다.
#[inline]
fn buffer_layout(bytes: usize, align: usize) -> Option<Layout> {
    if bytes == 0
        || bytes > MAX_FFI_BUFFER_BYTES
        || !align.is_power_of_two()
        || align > LINEAR_BUFFER_MAX_ALIGN
    {
        return None;
    }
    Layout::from_size_align(bytes, align.max(LINEAR_BUFFER_MIN_ALIGN)).ok()
}

/// `bytes` 크기, `align` 정렬의 버퍼를 할당한다. 요청이 잘못됐거나 메모리가 부족하면 null을 반환한다.
///
/// `zeroed`가 참이면 0으로 초기화한다.
#[inline]
#[must_use]
pub fn alloc_linear_buffer(bytes: usize, align: usize, zeroed: bool) -> *mut u8 {
    let Some(layout) = buffer_layout(bytes, align) else {
        return ptr::null_mut();
    };
    // SAFETY: `buffer_layout`이 크기 0이 아닌 유효한 레이아웃만 반환한다.
    unsafe {
        if zeroed {
            alloc_zeroed(layout)
        } else {
            alloc(layout)
        }
    }
}

/// 해제 요청이 유효하면 `dealloc`에 넘길 레이아웃을 반환하고, 아니면 `None`을 반환한다.
#[inline]
fn free_layout_if_valid(ptr: *mut u8, bytes: usize, align: usize) -> Option<Layout> {
    if ptr.is_null() {
        return None;
    }
    let layout = buffer_layout(bytes, align)?;
    (ptr as usize)
        .is_multiple_of(layout.align())
        .then_some(layout)
}

/// [`alloc_linear_buffer`]가 내준 버퍼를 해제한다. null·잘못된 크기·정렬 불일치는 무시한다.
///
/// # Safety
/// `ptr`은 null이거나, 같은 `(bytes, align)`으로 [`alloc_linear_buffer`]가 반환한 뒤 아직
/// 해제하지 않은 포인터여야 한다.
#[inline]
pub unsafe fn free_linear_buffer(ptr: *mut u8, bytes: usize, align: usize) {
    let Some(layout) = free_layout_if_valid(ptr, bytes, align) else {
        return;
    };
    // SAFETY: 호출자가 같은 레이아웃으로 할당된 미해제 포인터임을 보장하며, 정렬은 위에서 확인했다.
    unsafe { dealloc(ptr, layout) };
}

#[cfg(test)]
mod tests {
    use core::ptr::NonNull;

    use super::*;

    #[test]
    fn allocates_aligned_buffers_and_zero_fills_on_request() {
        for (bytes, align) in [(1usize, 1usize), (64, 16), (100, 64), (4096, 4096)] {
            let ptr = NonNull::new(alloc_linear_buffer(bytes, align, true))
                .expect("유효한 요청은 null이 아닌 버퍼를 반환해야 한다");
            assert_eq!(
                ptr.as_ptr() as usize % align.max(LINEAR_BUFFER_MIN_ALIGN),
                0
            );
            // SAFETY: 방금 `bytes` 크기로 할당해 0으로 초기화한 버퍼다.
            let view = unsafe { core::slice::from_raw_parts(ptr.as_ptr(), bytes) };
            assert!(view.iter().all(|&b| b == 0));
            // SAFETY: 같은 `(bytes, align)`으로 할당한 미해제 포인터다.
            unsafe { free_linear_buffer(ptr.as_ptr(), bytes, align) };
        }
        let raw = NonNull::new(alloc_linear_buffer(32, 16, false))
            .expect("32바이트 버퍼 할당에 성공해야 한다");
        // SAFETY: 같은 `(bytes, align)`으로 할당한 미해제 포인터다.
        unsafe { free_linear_buffer(raw.as_ptr(), 32, 16) };
    }

    #[test]
    fn rejects_zero_oversized_and_invalid_alignment_requests() {
        assert!(alloc_linear_buffer(0, 16, false).is_null());
        assert!(alloc_linear_buffer(MAX_FFI_BUFFER_BYTES + 1, 16, false).is_null());
        assert!(alloc_linear_buffer(usize::MAX, 16, true).is_null());
        assert!(alloc_linear_buffer(64, 0, false).is_null());
        assert!(alloc_linear_buffer(64, 24, false).is_null());
        assert!(alloc_linear_buffer(64, LINEAR_BUFFER_MAX_ALIGN * 2, false).is_null());
    }

    #[test]
    fn free_ignores_null_invalid_layout_and_misaligned_pointers() {
        let ptr = NonNull::new(alloc_linear_buffer(64, 16, false))
            .expect("64바이트 버퍼 할당에 성공해야 한다");
        let raw = ptr.as_ptr();
        // SAFETY: `raw`는 64바이트 버퍼 시작 주소이므로 1바이트 오프셋은 할당 범위 안이다.
        let misaligned = unsafe { raw.add(1) };

        assert!(free_layout_if_valid(ptr::null_mut(), 64, 16).is_none());
        assert!(free_layout_if_valid(raw, 0, 16).is_none());
        assert!(free_layout_if_valid(raw, MAX_FFI_BUFFER_BYTES + 1, 16).is_none());
        assert!(free_layout_if_valid(raw, 64, 3).is_none());
        assert!(free_layout_if_valid(misaligned, 64, 16).is_none());
        assert!(free_layout_if_valid(raw, 64, 16).is_some());

        // SAFETY: 아래 호출들은 `free_layout_if_valid`에서 걸러져 할당기에 도달하지 않는다.
        unsafe {
            free_linear_buffer(ptr::null_mut(), 64, 16);
            free_linear_buffer(raw, 0, 16);
            free_linear_buffer(raw, MAX_FFI_BUFFER_BYTES + 1, 16);
            free_linear_buffer(raw, 64, 3);
            free_linear_buffer(misaligned, 64, 16);
        }
        // SAFETY: 위 호출들이 무시되었으므로 `ptr`은 여전히 유효한 64바이트 미해제 버퍼다.
        let buf = unsafe { core::slice::from_raw_parts_mut(ptr.as_ptr(), 64) };
        buf[0] = 0xAB;
        assert_eq!(buf[0], 0xAB);
        // SAFETY: 같은 `(64, 16)`으로 할당한 미해제 포인터다.
        unsafe { free_linear_buffer(ptr.as_ptr(), 64, 16) };
    }
}
