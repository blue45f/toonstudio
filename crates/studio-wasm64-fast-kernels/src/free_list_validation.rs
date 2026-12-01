//! 프리리스트 노드 주소 범위 검증 순수 함수.
//!
//! `allocator.rs`의 역참조 전 검증과 같은 규칙을 타깃 독립적인 정수 연산으로
//! 구현한다. WASM 고유 연산(선형 메모리 크기 조회, 포인터 역참조)을 쓰지 않으므로
//! 호스트 `cargo test`에서도 단위 테스트할 수 있다. `allocator.rs`는 이 함수를
//! `size`를 읽은 뒤의 최종 범위 판정에 재사용한다.

/// 프리리스트에서 읽은 노드 주소가 역참조 전에 만족해야 할 범위 조건을 검사한다.
///
/// - `addr`는 null이 아니고 `align`의 배수이며 `min_addr` 이상이어야 한다.
///   (`min_addr`은 이전 노드의 끝 주소 — 단조 증가와 노드 간 겹침을 막는다.)
/// - 헤더(`header_size`) 전체가 `mem_bytes` 안에 있어야 한다.
/// - 블록 전체(`header_size + size`)가 `mem_bytes` 안에 있어야 한다.
///
/// 모든 덧셈은 checked 연산이며 오버플로는 실패(`false`)로 처리한다.
/// 이 함수는 어떤 포인터도 역참조하지 않으므로 손상된 주소를 건네도 안전하다.
#[inline]
pub(crate) fn free_block_range_valid(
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

#[cfg(test)]
mod tests {
    use super::*;

    // 테스트용 상수: `FreeBlock` 헤더(`HEADER_SIZE`)와 정렬(`MIN_ALIGN`)은
    // wasm32/wasm64 모두 16바이트다.
    const HEADER_SIZE: usize = 16;
    const ALIGN: usize = 16;

    #[test]
    fn memory_inner_valid_block_passes() {
        assert!(free_block_range_valid(0x10000, 0x1000, HEADER_SIZE, ALIGN, 0x20000, 0));
        // 이전 노드 끝과 정확히 인접한 경우도 유효하다.
        assert!(free_block_range_valid(
            0x11000, 0x100, HEADER_SIZE, ALIGN, 0x20000, 0x11000
        ));
    }

    #[test]
    fn null_address_fails() {
        assert!(!free_block_range_valid(0, 0x100, HEADER_SIZE, ALIGN, 0x20000, 0));
    }

    #[test]
    fn misaligned_address_fails() {
        assert!(!free_block_range_valid(0x10001, 0x100, HEADER_SIZE, ALIGN, 0x20000, 0));
        assert!(!free_block_range_valid(0x10008, 0x100, HEADER_SIZE, ALIGN, 0x20000, 0));
    }

    #[test]
    fn header_outside_memory_fails() {
        // 헤더가 메모리 끝을 넘는다.
        assert!(!free_block_range_valid(0x1FFF0, 0x100, HEADER_SIZE, ALIGN, 0x1FFF8, 0));
        // 헤더는 안쪽이지만 블록 전체가 메모리 끝을 넘는다.
        assert!(!free_block_range_valid(0x1FFF0, 0x100, HEADER_SIZE, ALIGN, 0x20000, 0));
    }

    #[test]
    fn block_extent_outside_memory_fails() {
        assert!(!free_block_range_valid(0x10000, 0x10000, HEADER_SIZE, ALIGN, 0x20000, 0));
        // 블록 끝이 메모리 끝과 정확히 일치하면 유효하다.
        assert!(free_block_range_valid(0x10000, 0xFFF0, HEADER_SIZE, ALIGN, 0x20000, 0));
    }

    #[test]
    fn overflowing_size_fails() {
        assert!(!free_block_range_valid(0x10000, usize::MAX, HEADER_SIZE, ALIGN, 0x20000, 0));
        // 정렬된 최대 주소 근처에서 헤더 덧셈이 오버플로한다.
        assert!(!free_block_range_valid(
            usize::MAX - 15,
            0x100,
            HEADER_SIZE,
            ALIGN,
            usize::MAX,
            0
        ));
    }

    #[test]
    fn address_before_previous_block_end_fails() {
        // 이전 노드와 겹침(역행·사이클 방지).
        assert!(!free_block_range_valid(0x10000, 0x100, HEADER_SIZE, ALIGN, 0x20000, 0x10010));
        // 이전 노드 끝과 같은 주소는 겹치지 않으므로 유효하다.
        assert!(free_block_range_valid(0x10010, 0x100, HEADER_SIZE, ALIGN, 0x20000, 0x10010));
    }

    #[test]
    fn zero_memory_size_fails() {
        assert!(!free_block_range_valid(0x10000, 0, HEADER_SIZE, ALIGN, 0, 0));
    }
}
