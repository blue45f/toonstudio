//! 프리리스트 노드 주소 범위 검증 순수 함수.
//!
//! `free_list_allocator`가 포인터를 역참조하기 전에 적용하는 규칙을 타깃 독립적인 정수 연산으로
//! 구현한다. WASM 고유 연산(선형 메모리 크기 조회, 포인터 역참조)을 쓰지 않으므로 호스트
//! `cargo test`에서도 단위 테스트할 수 있다.

/// 프리리스트에서 읽은 노드 주소가 역참조 전에 만족해야 할 범위 조건을 검사한다.
///
/// - `addr`는 null이 아니고 `align`의 배수이며 `min_addr` 이상이어야 한다.
///   (`min_addr`은 이전 노드의 끝 주소로, 단조 증가를 강제해 노드 간 겹침과 순환을 막는다.)
/// - 헤더(`header_size`) 전체가 `mem_bytes` 안에 있어야 한다.
/// - 블록 전체(`header_size + size`)가 `mem_bytes` 안에 있어야 한다.
///
/// 모든 덧셈은 checked 연산이며 오버플로는 실패(`false`)로 처리한다.
#[inline]
#[must_use]
pub fn free_block_range_valid(
    addr: usize,
    size: usize,
    header_size: usize,
    align: usize,
    mem_bytes: usize,
    min_addr: usize,
) -> bool {
    if addr == 0 || align == 0 || !addr.is_multiple_of(align) || addr < min_addr {
        return false;
    }
    let Some(header_end) = addr.checked_add(header_size) else {
        return false;
    };
    if header_end > mem_bytes {
        return false;
    }
    let Some(block_end) = header_end.checked_add(size) else {
        return false;
    };
    block_end <= mem_bytes
}

/// `dealloc`에 전달된 사용자 포인터와 `layout_size` 범위가 블록 데이터 영역 안에 있는지 검증한다.
///
/// 호출자가 할당 때보다 큰 길이를 넘기거나 블록 밖 주소를 넘기면 `false`를 반환하며,
/// 할당기는 그 블록을 해제하지 않는다(누수는 생기지만 프리리스트는 손상되지 않는다).
#[inline]
#[must_use]
pub fn dealloc_user_range_valid(
    ptr_addr: usize,
    min_user_addr: usize,
    layout_size: usize,
    block_end: usize,
) -> bool {
    if layout_size == 0 || ptr_addr < min_user_addr || ptr_addr >= block_end {
        return false;
    }
    let Some(user_end) = ptr_addr.checked_add(layout_size) else {
        return false;
    };
    user_end <= block_end
}

#[cfg(test)]
mod tests {
    use super::*;

    // `FreeBlock` 헤더와 최소 정렬은 `wasm32`/`wasm64` 모두 16바이트다.
    const HEADER_SIZE: usize = 16;
    const ALIGN: usize = 16;
    const MEM: usize = 0x20000;

    fn valid(addr: usize, size: usize, mem_bytes: usize, min_addr: usize) -> bool {
        free_block_range_valid(addr, size, HEADER_SIZE, ALIGN, mem_bytes, min_addr)
    }

    #[test]
    fn memory_inner_valid_block_passes() {
        assert!(valid(0x10000, 0x1000, MEM, 0));
        // 이전 노드 끝과 정확히 맞닿은 주소도 유효하다.
        assert!(valid(0x11000, 0x100, MEM, 0x11000));
        // 블록 끝이 메모리 끝과 정확히 일치하면 유효하다.
        assert!(valid(0x10000, 0xFFF0, MEM, 0));
    }

    #[test]
    fn null_misaligned_and_zero_alignment_fail() {
        assert!(!valid(0, 0x100, MEM, 0));
        assert!(!valid(0x10001, 0x100, MEM, 0));
        assert!(!valid(0x10008, 0x100, MEM, 0));
        assert!(!free_block_range_valid(
            0x10000,
            0x100,
            HEADER_SIZE,
            0,
            MEM,
            0
        ));
    }

    #[test]
    fn header_or_block_extent_outside_memory_fails() {
        // 헤더가 메모리 끝을 넘는다.
        assert!(!valid(0x1FFF0, 0x100, 0x1FFF8, 0));
        // 헤더는 안쪽이지만 블록 전체가 메모리 끝을 넘는다.
        assert!(!valid(0x1FFF0, 0x100, MEM, 0));
        assert!(!valid(0x10000, 0x10000, MEM, 0));
        assert!(!valid(0x10000, 0, 0, 0));
    }

    #[test]
    fn overflowing_size_or_address_fails() {
        assert!(!valid(0x10000, usize::MAX, MEM, 0));
        // 정렬된 최대 주소 근처에서 헤더 덧셈이 오버플로한다.
        assert!(!valid(usize::MAX - 15, 0x100, usize::MAX, 0));
    }

    #[test]
    fn address_before_previous_block_end_fails() {
        // 이전 노드와 겹치는 주소(역행·순환)는 거부한다.
        assert!(!valid(0x10000, 0x100, MEM, 0x10010));
        assert!(valid(0x10010, 0x100, MEM, 0x10010));
    }

    #[test]
    fn dealloc_user_range_must_stay_inside_block_data() {
        let (min_user, block_end) = (0x10020, 0x10100);
        assert!(dealloc_user_range_valid(0x10020, min_user, 0xE0, block_end));
        assert!(dealloc_user_range_valid(0x10040, min_user, 0x10, block_end));
        // 길이 0, 블록 앞쪽 주소, 블록 끝 주소는 거부한다.
        assert!(!dealloc_user_range_valid(0x10020, min_user, 0, block_end));
        assert!(!dealloc_user_range_valid(
            0x10010, min_user, 0x10, block_end
        ));
        assert!(!dealloc_user_range_valid(
            block_end, min_user, 0x10, block_end
        ));
        // 할당보다 큰 길이와 주소 오버플로는 거부한다.
        assert!(!dealloc_user_range_valid(
            0x10020, min_user, 0xE1, block_end
        ));
        assert!(!dealloc_user_range_valid(
            0x10020,
            min_user,
            usize::MAX,
            block_end
        ));
    }
}
