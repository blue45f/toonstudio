//! FFI 포인터 인자 검증 순수 함수 모음.
//!
//! 이 모듈은 어떤 포인터도 역참조하지 않는다. 주소를 정수로만 다루므로 손상되었거나
//! 악의적인 값을 건네도 안전하며, 호스트 `cargo test`에서 그대로 검증할 수 있다.

use core::mem;

use crate::linear_memory;

/// 단일 `wasm_alloc` 요청 상한(1 GiB). `wasm32`·`wasm64` 모두에서 `isize::MAX` 이하다.
pub const MAX_FFI_BUFFER_BYTES: usize = 1 << 30;

/// FFI 영역 검증 실패 사유. 크레이트별 음수 오류 코드로 변환해 호출자에게 돌려준다.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FfiGuardError {
    /// 길이가 0이 아닌데 포인터가 null이다.
    NullPointer,
    /// 포인터가 원소 타입의 정렬 요구를 만족하지 않는다.
    Misaligned,
    /// 바이트 길이 계산이 오버플로하거나 `isize::MAX`를 넘는다.
    LengthOverflow,
    /// 영역이 현재 선형 메모리 범위를 벗어난다.
    OutOfLinearMemory,
    /// 쓰기 영역이 다른 영역과 겹친다.
    Overlap,
}

/// 두 반열린 구간 `[start, start + len)`이 겹치는지 판정한다.
///
/// 길이가 0인 구간은 어떤 구간과도 겹치지 않는다. 끝 주소 계산이 오버플로하면
/// 주소 공간을 벗어난 잘못된 구간이므로 겹친다고 보고 거부한다.
#[inline]
#[must_use]
pub fn ranges_overlap(a_start: usize, a_len: usize, b_start: usize, b_len: usize) -> bool {
    if a_len == 0 || b_len == 0 {
        return false;
    }
    let Some(a_end) = a_start.checked_add(a_len) else {
        return true;
    };
    let Some(b_end) = b_start.checked_add(b_len) else {
        return true;
    };
    a_start < b_end && b_start < a_end
}

/// `(시작 주소, 바이트 길이)` 구간 목록에서 한 쌍이라도 겹치면 `true`를 반환한다.
///
/// 구간 `n`개에 대해 `n * (n - 1) / 2`쌍을 모두 검사한다(4개면 6쌍).
#[must_use]
pub fn any_ranges_overlap(ranges: &[(usize, usize)]) -> bool {
    for (i, &(a_start, a_len)) in ranges.iter().enumerate() {
        for &(b_start, b_len) in &ranges[i + 1..] {
            if ranges_overlap(a_start, a_len, b_start, b_len) {
                return true;
            }
        }
    }
    false
}

/// 슬라이스 생성 전에 `isize::MAX` 상한, 주소 덧셈 오버플로, 선형 메모리 경계를 검증한다.
///
/// 네이티브 호스트에는 선형 메모리가 없으므로 경계 검사를 건너뛴다.
#[inline]
#[must_use]
pub fn ffi_range_valid(ptr_addr: usize, bytes: usize) -> bool {
    if bytes > isize::MAX as usize {
        return false;
    }
    let Some(end) = ptr_addr.checked_add(bytes) else {
        return false;
    };
    match linear_memory::size_bytes() {
        Some(memory_bytes) => (end as u64) <= memory_bytes,
        None => true,
    }
}

/// `addr`가 `T`의 정렬 요구를 만족하는지 판정한다.
#[inline]
#[must_use]
pub fn is_aligned_for<T>(addr: usize) -> bool {
    addr.is_multiple_of(mem::align_of::<T>())
}

/// `T` 원소 `len`개의 바이트 길이를 오버플로 없이 계산한다.
#[inline]
#[must_use]
pub fn checked_array_bytes<T>(len: usize) -> Option<usize> {
    len.checked_mul(mem::size_of::<T>())
}

/// 처리 개수를 FFI 반환용 `i32`로 변환하며 범위를 넘으면 `i32::MAX`로 포화한다.
#[inline]
#[must_use]
pub fn count_to_i32(count: usize) -> i32 {
    i32::try_from(count).unwrap_or(i32::MAX)
}

/// 검증을 통과한 FFI 버퍼 영역.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct FfiRegion {
    addr: usize,
    bytes: usize,
    writable: bool,
}

impl FfiRegion {
    /// 읽기 전용 `T` 원소 `len`개 영역을 검증한다.
    pub fn readable<T>(ptr: *const T, len: usize) -> Result<Self, FfiGuardError> {
        Self::validated::<T>(ptr as usize, len, false)
    }

    /// 쓰기 가능한 `T` 원소 `len`개 영역을 검증한다.
    pub fn writable<T>(ptr: *mut T, len: usize) -> Result<Self, FfiGuardError> {
        Self::validated::<T>(ptr as usize, len, true)
    }

    fn validated<T>(addr: usize, len: usize, writable: bool) -> Result<Self, FfiGuardError> {
        if len == 0 {
            return Ok(Self {
                addr,
                bytes: 0,
                writable,
            });
        }
        if addr == 0 {
            return Err(FfiGuardError::NullPointer);
        }
        if !is_aligned_for::<T>(addr) {
            return Err(FfiGuardError::Misaligned);
        }
        let bytes = checked_array_bytes::<T>(len)
            .filter(|&bytes| bytes <= isize::MAX as usize)
            .ok_or(FfiGuardError::LengthOverflow)?;
        if !ffi_range_valid(addr, bytes) {
            return Err(FfiGuardError::OutOfLinearMemory);
        }
        Ok(Self {
            addr,
            bytes,
            writable,
        })
    }

    /// 영역 시작 주소.
    #[inline]
    #[must_use]
    pub const fn addr(&self) -> usize {
        self.addr
    }

    /// 영역 바이트 길이.
    #[inline]
    #[must_use]
    pub const fn bytes(&self) -> usize {
        self.bytes
    }

    /// 쓰기 영역 여부.
    #[inline]
    #[must_use]
    pub const fn is_writable(&self) -> bool {
        self.writable
    }
}

/// 쓰기 영역이 다른 어떤 영역과도 겹치지 않으면 `true`를 반환한다.
///
/// 모든 쌍을 검사하되 읽기-읽기 겹침은 `&[T]` 공유 참조로 안전하므로 허용한다.
/// `&mut [T]`가 다른 참조와 겹치면 정의되지 않은 동작이므로 슬라이스를 만들기 전에 반드시 호출한다.
#[must_use]
pub fn regions_alias_free(regions: &[FfiRegion]) -> bool {
    for (i, a) in regions.iter().enumerate() {
        for b in &regions[i + 1..] {
            if (a.writable || b.writable) && ranges_overlap(a.addr, a.bytes, b.addr, b.bytes) {
                return false;
            }
        }
    }
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ranges_overlap_handles_touching_empty_and_overflowing_ranges() {
        assert!(ranges_overlap(100, 10, 105, 10));
        assert!(ranges_overlap(100, 10, 100, 1));
        // 맞닿은 구간은 겹치지 않는다.
        assert!(!ranges_overlap(100, 10, 110, 10));
        assert!(!ranges_overlap(110, 10, 100, 10));
        // 길이 0 구간은 어디에도 겹치지 않는다.
        assert!(!ranges_overlap(100, 0, 100, 10));
        assert!(!ranges_overlap(100, 10, 105, 0));
        // 끝 주소 오버플로는 거부한다.
        assert!(ranges_overlap(usize::MAX - 4, 8, 0, 4));
        assert!(ranges_overlap(0, 4, usize::MAX - 4, 8));
    }

    #[test]
    fn any_ranges_overlap_checks_all_six_pairs_of_four_buffers() {
        let disjoint = [(0x1000, 16), (0x2000, 16), (0x3000, 16), (0x4000, 16)];
        assert!(!any_ranges_overlap(&disjoint));
        // 여섯 쌍 각각을 하나씩 겹치게 만들어 모두 검출되는지 확인한다.
        let pairs = [(0, 1), (0, 2), (0, 3), (1, 2), (1, 3), (2, 3)];
        for (i, j) in pairs {
            let mut ranges = disjoint;
            ranges[j].0 = ranges[i].0 + 8;
            assert!(
                any_ranges_overlap(&ranges),
                "pair ({i}, {j}) must be detected"
            );
        }
        assert!(!any_ranges_overlap(&[]));
        assert!(!any_ranges_overlap(&[(0x1000, 16)]));
    }

    #[test]
    fn ffi_range_valid_rejects_isize_and_address_overflow() {
        assert!(ffi_range_valid(0x1000, 4096));
        assert!(ffi_range_valid(0x1000, 0));
        assert!(!ffi_range_valid(0x1000, isize::MAX as usize + 1));
        assert!(!ffi_range_valid(usize::MAX - 8, 16));
    }

    #[test]
    fn alignment_and_byte_length_helpers() {
        assert!(is_aligned_for::<f32>(0x1000));
        assert!(!is_aligned_for::<f32>(0x1002));
        assert!(is_aligned_for::<u8>(0x1003));
        assert!(!is_aligned_for::<u64>(0x1004));
        assert_eq!(checked_array_bytes::<f32>(10), Some(40));
        assert_eq!(checked_array_bytes::<u64>(usize::MAX / 4), None);
        assert_eq!(count_to_i32(42), 42);
        assert_eq!(count_to_i32(usize::MAX), i32::MAX);
    }

    #[test]
    fn region_validation_reports_each_failure_reason() {
        let f32_ptr = 0x1000 as *const f32;
        let region = FfiRegion::readable(f32_ptr, 8).expect("valid region");
        assert_eq!(
            (region.addr(), region.bytes(), region.is_writable()),
            (0x1000, 32, false)
        );

        assert_eq!(
            FfiRegion::readable(core::ptr::null::<f32>(), 4),
            Err(FfiGuardError::NullPointer)
        );
        assert_eq!(
            FfiRegion::writable(0x1002 as *mut f32, 4),
            Err(FfiGuardError::Misaligned)
        );
        assert_eq!(
            FfiRegion::writable(0x1000 as *mut u64, usize::MAX / 2),
            Err(FfiGuardError::LengthOverflow)
        );
        assert_eq!(
            FfiRegion::writable((usize::MAX - 7) as *mut u8, 64),
            Err(FfiGuardError::OutOfLinearMemory)
        );
        // 길이 0 영역은 포인터 값과 무관하게 통과하고 어디에도 겹치지 않는다.
        let empty = FfiRegion::writable(core::ptr::null_mut::<f32>(), 0).expect("empty region");
        assert_eq!(empty.bytes(), 0);
    }

    #[test]
    fn alias_check_allows_shared_reads_but_rejects_any_writable_overlap() {
        let read_a = FfiRegion::readable(0x1000 as *const u8, 64).unwrap();
        let read_b = FfiRegion::readable(0x1020 as *const u8, 64).unwrap();
        let write_c = FfiRegion::writable(0x2000 as *mut u8, 64).unwrap();
        let write_d = FfiRegion::writable(0x2020 as *mut u8, 64).unwrap();
        let write_e = FfiRegion::writable(0x1030 as *mut u8, 8).unwrap();

        assert!(regions_alias_free(&[read_a, read_b]));
        assert!(regions_alias_free(&[read_a, read_b, write_c]));
        assert!(!regions_alias_free(&[write_c, write_d]));
        assert!(!regions_alias_free(&[read_a, write_e]));
        assert!(!regions_alias_free(&[read_a, write_c, read_b, write_e]));
    }
}
