//! ToonStudio WASM 커널 공용 `#![no_std]` + `alloc` FFI 경계 코어.
//!
//! `studio-wasm64-fast-kernels`·`studio-wasm64-workflow-kernels`·`studio-wasm64-drawing-core`가
//! 크레이트마다 복제해 두던 선형 메모리 경계 코드를 한 곳에서 관리한다.
//!
//! | 모듈 | 책임 | `unsafe` |
//! | --- | --- | --- |
//! | [`linear_memory`] | 타깃별 선형 메모리 크기 조회·확장·트랩 | 없음 |
//! | [`pointer_guards`] | FFI 포인터 인자의 null·정렬·크기·경계·겹침 검증 | 없음 |
//! | [`free_list_validation`] | 프리리스트 노드 주소 범위 판정 | 없음 |
//! | [`scratch_arena`] | 재사용 스크래치 버퍼 대여 | 없음 |
//! | [`exclusive_cell`] | 원자 플래그 기반 단독 점유 셀 | 있음 |
//! | [`raw_slices`] | 검증을 마친 포인터에서 슬라이스 생성 | 있음 |
//! | [`linear_buffer`] | `wasm_alloc`/`wasm_free` 공용 구현 | 있음 |
//! | [`frame_slab`] | 프레임 단위 범프 슬랩 아레나 | 있음 |
//! | `free_list_allocator` | `wasm32`/`wasm64` 전역 프리리스트 할당기 | 있음 |
//!
//! # 오류 모델
//! 어떤 함수도 panic으로 실패를 알리지 않는다. 검증 함수는 `bool` 또는 `Result`를,
//! 할당 함수는 null 포인터를 반환한다.
//!
//! # 메모리 소유권
//! - [`linear_buffer`]가 내준 버퍼는 호출자(JS 호스트)가 같은 크기·정렬로 해제할 때까지 소유한다.
//! - [`frame_slab`]이 내준 포인터는 다음 `reset` 전까지만 유효하다.
//! - [`scratch_arena`] 대여 버퍼는 클로저가 끝나면 풀로 돌아간다.

#![no_std]
#![cfg_attr(target_arch = "wasm64", feature(simd_wasm64))]
#![deny(unsafe_code)]

extern crate alloc;
#[cfg(test)]
extern crate std;

pub mod exclusive_cell;
pub mod frame_slab;
#[cfg(target_family = "wasm")]
mod free_list_allocator;
pub mod free_list_validation;
pub mod linear_buffer;
pub mod linear_memory;
pub mod pointer_guards;
pub mod raw_slices;
pub mod scratch_arena;

pub use exclusive_cell::{ExclusiveCell, ExclusiveGuard};
pub use frame_slab::FrameSlabArena;
#[cfg(target_family = "wasm")]
pub use free_list_allocator::WasmFreeListAllocator;
pub use linear_buffer::{alloc_linear_buffer, free_linear_buffer};
pub use pointer_guards::{
    any_ranges_overlap, checked_array_bytes, count_to_i32, ffi_range_valid, is_aligned_for,
    ranges_overlap, regions_alias_free, FfiGuardError, FfiRegion, MAX_FFI_BUFFER_BYTES,
};
pub use scratch_arena::{ScratchPool, MAX_RETAINED_SCRATCH_BYTES};
