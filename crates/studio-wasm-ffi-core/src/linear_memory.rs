//! 타깃별 WebAssembly 선형 메모리 조회·확장·트랩.
//!
//! `wasm32`와 `wasm64`의 `core::arch` 내장 함수 이름이 달라 생기는 분기를 이 모듈에만 둔다.
//! 네이티브 호스트에는 선형 메모리가 없으므로 크기 조회는 `None`을 반환한다.

/// WebAssembly 페이지 크기(64 KiB).
pub const WASM_PAGE_BYTES: usize = 65_536;

/// 현재 선형 메모리 크기를 페이지 단위로 반환한다.
#[cfg(target_family = "wasm")]
#[inline]
fn page_count() -> usize {
    #[cfg(target_arch = "wasm64")]
    {
        core::arch::wasm64::memory_size::<0>()
    }
    #[cfg(target_arch = "wasm32")]
    {
        core::arch::wasm32::memory_size::<0>()
    }
}

/// 현재 선형 메모리 크기(바이트). `wasm32`의 4 GiB 경계에서도 정확하도록 `u64`로 계산한다.
#[inline]
#[must_use]
pub fn size_bytes() -> Option<u64> {
    #[cfg(target_family = "wasm")]
    {
        Some((page_count() as u64).saturating_mul(WASM_PAGE_BYTES as u64))
    }
    #[cfg(not(target_family = "wasm"))]
    {
        None
    }
}

/// 현재 선형 메모리 크기(바이트)를 `usize`로 반환하며 표현 범위를 넘으면 포화한다.
#[cfg(target_family = "wasm")]
#[inline]
#[must_use]
pub fn size_bytes_saturating() -> usize {
    page_count().saturating_mul(WASM_PAGE_BYTES)
}

/// 선형 메모리를 `pages` 페이지만큼 늘리고 직전 페이지 수를 반환한다. 실패하면 `usize::MAX`.
#[cfg(target_family = "wasm")]
#[inline]
pub fn grow_pages(pages: usize) -> usize {
    #[cfg(target_arch = "wasm64")]
    {
        core::arch::wasm64::memory_grow::<0>(pages)
    }
    #[cfg(target_arch = "wasm32")]
    {
        core::arch::wasm32::memory_grow::<0>(pages)
    }
}

/// `unreachable` 명령으로 즉시 트랩한다. `#![no_std]` WASM 크레이트의 `#[panic_handler]` 본문으로 쓴다.
#[cfg(target_family = "wasm")]
#[inline]
pub fn trap() -> ! {
    #[cfg(target_arch = "wasm64")]
    {
        core::arch::wasm64::unreachable()
    }
    #[cfg(target_arch = "wasm32")]
    {
        core::arch::wasm32::unreachable()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn native_host_reports_no_linear_memory() {
        assert_eq!(size_bytes(), None);
        assert_eq!(WASM_PAGE_BYTES, 1 << 16);
    }
}
