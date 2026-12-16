//! 검증을 마친 FFI 포인터에서 슬라이스를 만든다.
//!
//! [`crate::pointer_guards::FfiRegion`]과 같은 규칙(null·정렬·길이 오버플로·선형 메모리 경계)을
//! 적용한 뒤에만 `slice::from_raw_parts`를 호출한다. 서로 다른 포인터 사이의 겹침은 이 함수가
//! 알 수 없으므로, 쓰기 슬라이스를 둘 이상 만들거나 읽기 슬라이스와 함께 만들 때는 먼저
//! [`crate::pointer_guards::regions_alias_free`]로 전 쌍을 검사해야 한다.

#![allow(unsafe_code)]

use core::slice;

use crate::pointer_guards::{FfiGuardError, FfiRegion};

/// 읽기 전용 FFI 포인터를 검증해 `&[T]`로 바꾼다. `len == 0`이면 포인터를 보지 않고 빈 슬라이스를 반환한다.
///
/// # Safety
/// `len > 0`이면 `ptr`부터 `len`개의 `T`가 반환 수명 동안 초기화된 유효 메모리여야 하고,
/// 그동안 다른 경로로 쓰이지 않아야 한다.
#[inline]
pub unsafe fn slice_from_ffi<'a, T>(ptr: *const T, len: usize) -> Result<&'a [T], FfiGuardError> {
    FfiRegion::readable(ptr, len)?;
    if len == 0 {
        return Ok(&[]);
    }
    // SAFETY: null·정렬·길이·선형 메모리 경계를 위에서 검증했고, 초기화와 배타성은 호출자가 보장한다.
    Ok(unsafe { slice::from_raw_parts(ptr, len) })
}

/// 쓰기 가능한 FFI 포인터를 검증해 `&mut [T]`로 바꾼다. `len == 0`이면 포인터를 보지 않고 빈 슬라이스를 반환한다.
///
/// # Safety
/// `len > 0`이면 `ptr`부터 `len`개의 `T`가 반환 수명 동안 초기화된 유효 메모리여야 하고,
/// 그동안 이 슬라이스 말고는 어떤 경로로도 읽히거나 쓰이지 않아야 한다.
#[inline]
pub unsafe fn slice_from_ffi_mut<'a, T>(
    ptr: *mut T,
    len: usize,
) -> Result<&'a mut [T], FfiGuardError> {
    FfiRegion::writable(ptr, len)?;
    if len == 0 {
        return Ok(&mut []);
    }
    // SAFETY: null·정렬·길이·선형 메모리 경계를 위에서 검증했고, 초기화와 배타성은 호출자가 보장한다.
    Ok(unsafe { slice::from_raw_parts_mut(ptr, len) })
}

#[cfg(test)]
mod tests {
    use super::*;
    use alloc::vec;

    #[test]
    fn valid_pointers_become_slices_and_empty_lengths_ignore_the_pointer() {
        let mut data = vec![1.0f32, 2.0, 3.0, 4.0];
        // SAFETY: `data`가 살아 있는 동안 독점 접근하는 유효한 `f32` 4개다.
        let view = unsafe { slice_from_ffi(data.as_ptr(), 4) }.expect("readable");
        assert_eq!(view, &[1.0, 2.0, 3.0, 4.0]);
        // SAFETY: 위 공유 뷰를 더 쓰지 않으며 `data`에 대한 유일한 접근이다.
        let view_mut = unsafe { slice_from_ffi_mut(data.as_mut_ptr(), 4) }.expect("writable");
        view_mut[0] = 9.0;
        assert_eq!(data[0], 9.0);

        // SAFETY: 길이 0은 포인터를 역참조하지 않는다.
        let empty = unsafe { slice_from_ffi(core::ptr::null::<f32>(), 0) }.expect("empty");
        assert!(empty.is_empty());
        // SAFETY: 길이 0은 포인터를 역참조하지 않는다.
        let empty_mut = unsafe { slice_from_ffi_mut(core::ptr::null_mut::<u32>(), 0) };
        assert!(empty_mut.expect("empty").is_empty());
    }

    #[test]
    fn null_misaligned_and_overflowing_requests_are_rejected_before_dereference() {
        let data = [0u32; 4];
        let misaligned = (data.as_ptr() as usize + 1) as *const u32;
        // SAFETY: 아래 호출은 모두 검증 단계에서 거부되어 역참조에 도달하지 않는다.
        unsafe {
            assert_eq!(
                slice_from_ffi(core::ptr::null::<u32>(), 4),
                Err(FfiGuardError::NullPointer)
            );
            assert_eq!(
                slice_from_ffi(misaligned, 2),
                Err(FfiGuardError::Misaligned)
            );
            assert_eq!(
                slice_from_ffi(data.as_ptr(), usize::MAX / 2).map(<[u32]>::len),
                Err(FfiGuardError::LengthOverflow)
            );
            assert_eq!(
                slice_from_ffi_mut(misaligned.cast_mut(), 2).map(|s| s.len()),
                Err(FfiGuardError::Misaligned)
            );
        }
    }
}
