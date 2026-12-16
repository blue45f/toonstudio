pub(crate) use studio_wasm_ffi_core::free_list_validation::free_block_range_valid;
#[cfg(test)]
mod tests {
    use super::*;

    // 테스트용 상수: `FreeBlock` 헤더(`HEADER_SIZE`)와 정렬(`MIN_ALIGN`)은
    // wasm32/wasm64 모두 16바이트다.
    const HEADER_SIZE: usize = 16;
    const ALIGN: usize = 16;

    #[test]
    fn memory_inner_valid_block_passes() {
        assert!(free_block_range_valid(
            0x10000,
            0x1000,
            HEADER_SIZE,
            ALIGN,
            0x20000,
            0
        ));
        // 이전 노드 끝과 정확히 인접한 경우도 유효하다.
        assert!(free_block_range_valid(
            0x11000,
            0x100,
            HEADER_SIZE,
            ALIGN,
            0x20000,
            0x11000
        ));
    }

    #[test]
    fn null_address_fails() {
        assert!(!free_block_range_valid(
            0,
            0x100,
            HEADER_SIZE,
            ALIGN,
            0x20000,
            0
        ));
    }

    #[test]
    fn misaligned_address_fails() {
        assert!(!free_block_range_valid(
            0x10001,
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
    }

    #[test]
    fn header_outside_memory_fails() {
        // 헤더가 메모리 끝을 넘는다.
        assert!(!free_block_range_valid(
            0x1FFF0,
            0x100,
            HEADER_SIZE,
            ALIGN,
            0x1FFF8,
            0
        ));
        // 헤더는 안쪽이지만 블록 전체가 메모리 끝을 넘는다.
        assert!(!free_block_range_valid(
            0x1FFF0,
            0x100,
            HEADER_SIZE,
            ALIGN,
            0x20000,
            0
        ));
    }

    #[test]
    fn block_extent_outside_memory_fails() {
        assert!(!free_block_range_valid(
            0x10000,
            0x10000,
            HEADER_SIZE,
            ALIGN,
            0x20000,
            0
        ));
        // 블록 끝이 메모리 끝과 정확히 일치하면 유효하다.
        assert!(free_block_range_valid(
            0x10000,
            0xFFF0,
            HEADER_SIZE,
            ALIGN,
            0x20000,
            0
        ));
    }

    #[test]
    fn overflowing_size_fails() {
        assert!(!free_block_range_valid(
            0x10000,
            usize::MAX,
            HEADER_SIZE,
            ALIGN,
            0x20000,
            0
        ));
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
        assert!(!free_block_range_valid(
            0x10000,
            0x100,
            HEADER_SIZE,
            ALIGN,
            0x20000,
            0x10010
        ));
        // 이전 노드 끝과 같은 주소는 겹치지 않으므로 유효하다.
        assert!(free_block_range_valid(
            0x10010,
            0x100,
            HEADER_SIZE,
            ALIGN,
            0x20000,
            0x10010
        ));
    }

    #[test]
    fn zero_memory_size_fails() {
        assert!(!free_block_range_valid(
            0x10000,
            0,
            HEADER_SIZE,
            ALIGN,
            0,
            0
        ));
    }
}
