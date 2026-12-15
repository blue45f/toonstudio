//! 프리리스트 노드 주소 범위 검증 순수 함수.
//!
//! WASM 고유 연산 없이 타깃 독립적 정수 연산만 사용하므로 호스트 `cargo test`에서도 검증 가능하다.

/// 프리리스트 노드 주소가 역참조 전 만족해야 할 정렬·경계·단조 증가 조건을 검사한다.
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

/// `dealloc` 시 사용자 포인터와 `layout.size()` 범위가 블록 데이터 영역 안에 있는지 검증한다.
#[inline]
pub(crate) fn dealloc_user_range_valid(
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

    const HEADER_SIZE: usize = 16;
    const ALIGN: usize = 16;

    #[test]
    fn valid_and_invalid_block_ranges() {
        assert!(free_block_range_valid(
            0x10000,
            0x1000,
            HEADER_SIZE,
            ALIGN,
            0x20000,
            0
        ));
        assert!(free_block_range_valid(
            0x11000,
            0x100,
            HEADER_SIZE,
            ALIGN,
            0x20000,
            0x11000
        ));
        assert!(!free_block_range_valid(
            0,
            0x100,
            HEADER_SIZE,
            ALIGN,
            0x20000,
            0
        ));
        assert!(!free_block_range_valid(
            0x10008,
            0x100,
            HEADER_SIZE,
            ALIGN,
            0x20000,
            0
        ));
        assert!(!free_block_range_valid(
            0x1FFF0,
            0x100,
            HEADER_SIZE,
            ALIGN,
            0x20000,
            0
        ));
        assert!(!free_block_range_valid(
            0x10000,
            usize::MAX,
            HEADER_SIZE,
            ALIGN,
            0x20000,
            0
        ));
        assert!(!free_block_range_valid(
            0x10000,
            0x100,
            HEADER_SIZE,
            ALIGN,
            0x20000,
            0x10010
        ));
    }
}
