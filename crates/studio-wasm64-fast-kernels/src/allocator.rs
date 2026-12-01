//! `wasm32` / `wasm64` 공용 `#![no_std]` 병합형 프리리스트 전역 할당기.
//!
//! `-Z build-std=core,alloc` 환경에서 외부 의존성 없이 `Vec` 및 `wasm_alloc`/`wasm_free`
//! 반복 호출의 메모리를 재사용하고 인접 해제 블록을 병합해 누수를 방지한다.

#![cfg(target_family = "wasm")]
#![allow(unsafe_code)]

#[cfg(target_feature = "atomics")]
compile_error!("WasmFreeListAllocator는 단일 스레드 WASM 전용입니다(+atomics 빌드 미지원).");

use core::alloc::{GlobalAlloc, Layout};
use core::cell::UnsafeCell;
use core::mem;
use core::ptr;

use crate::free_list_validation::free_block_range_valid;

const PAGE_SIZE: usize = 65_536;
const MIN_GROW_PAGES: usize = 4;
const MIN_ALIGN: usize = 16;
/// 할당 중 블록의 `next` 슬롯에 XOR 기록해 병합 후 stale/double free를 차단하는 매직 값.
const ALLOC_MAGIC: usize = 0x5453_414C;

enum ListAllocOutcome {
    Allocated(*mut u8),
    NotFound,
    Corrupted,
}

#[repr(C, align(16))]
struct FreeBlock {
    size: usize,
    next: *mut FreeBlock,
}

const HEADER_SIZE: usize = mem::size_of::<FreeBlock>();
const PTR_SIZE: usize = mem::size_of::<usize>();

#[inline]
fn align_up(value: usize, align: usize) -> Option<usize> {
    let mask = align.checked_sub(1)?;
    value.checked_add(mask).map(|v| v & !mask)
}

#[inline]
fn wasm_memory_grow(pages: usize) -> usize {
    #[cfg(target_arch = "wasm64")]
    {
        core::arch::wasm64::memory_grow::<0>(pages)
    }
    #[cfg(target_arch = "wasm32")]
    {
        core::arch::wasm32::memory_grow::<0>(pages)
    }
}

/// 현재 선형 메모리 크기를 바이트 단위로 반환한다.
#[inline]
fn linear_memory_bytes() -> usize {
    #[cfg(target_arch = "wasm64")]
    let pages = core::arch::wasm64::memory_size::<0>();
    #[cfg(target_arch = "wasm32")]
    let pages = core::arch::wasm32::memory_size::<0>();
    pages.saturating_mul(PAGE_SIZE)
}

/// 프리리스트에서 읽은 노드 포인터를 역참조하기 전에 검증한다.
///
/// 검사 항목: null 아님, 16바이트 정렬, 헤더가 선형 메모리 범위 내,
/// 블록 전체(`HEADER_SIZE + size`)가 선형 메모리 범위 내,
/// 주소가 `min_addr` 이상(이전 노드의 끝 — 단조 증가·겹침 방지).
/// 하나라도 실패하면 `None`을 반환하며 호출자는 해당 포인터를 역참조하지 않는다.
///
/// # Safety
/// 헤더 범위 검사를 마친 뒤에야 `size`를 읽기 위해 노드를 한 번 역참조한다.
/// 이때 읽는 값은 신뢰하지 않고 범위 검사에만 사용한다.
#[inline]
unsafe fn validated_free_block_size(
    node: *const FreeBlock,
    mem_bytes: usize,
    min_addr: usize,
) -> Option<usize> {
    let addr = node as usize;
    if node.is_null() || !addr.is_multiple_of(MIN_ALIGN) || addr < min_addr {
        return None;
    }
    // 헤더가 선형 메모리 안에 있을 때만 `size`를 읽는다.
    let Some(header_end) = addr.checked_add(HEADER_SIZE) else {
        return None;
    };
    if header_end > mem_bytes {
        return None;
    }
    // SAFETY: 헤더가 선형 메모리 안에 있음을 위에서 확인했다.
    let size = unsafe { (*node).size };
    if free_block_range_valid(addr, size, HEADER_SIZE, MIN_ALIGN, mem_bytes, min_addr) {
        Some(size)
    } else {
        None
    }
}

/// 단일 스레드 WebAssembly 선형 메모리 전용 프리리스트 할당기.
pub struct WasmFreeListAllocator {
    head: UnsafeCell<*mut FreeBlock>,
}

// SAFETY: `target_family = "wasm"` 비원자(+atomics 미사용) 빌드는 단일 스레드로만 실행된다.
unsafe impl Sync for WasmFreeListAllocator {}

impl WasmFreeListAllocator {
    pub const fn new() -> Self {
        Self {
            head: UnsafeCell::new(ptr::null_mut()),
        }
    }

    unsafe fn insert_and_coalesce(&self, block: *mut FreeBlock) {
        // SAFETY: 단일 스레드 WASM 선형 메모리에서 호출된다. `block`은 `alloc`의
        // 새 메모리 영역이거나 `dealloc`이 호출자 포인터에서 읽은 주소이므로 유효한
        // 헤더라고 가정하지 않고 아래에서 검증한다. 리스트 노드도 메모리에서 읽은
        // 포인터이므로 역참조 전에 매번 검증한다. 검증에 실패하면 리스트를 건드리지
        // 않고 삽입을 포기한다(블록이 누수될 수는 있으나 UB는 없다).
        unsafe {
            let mem_bytes = linear_memory_bytes();
            // 삽입할 블록 자체를 먼저 검증한다.
            let Some(block_size) = validated_free_block_size(block, mem_bytes, 0) else {
                return;
            };
            let block_addr = block as usize;
            let Some(block_end) = block_addr
                .checked_add(HEADER_SIZE)
                .and_then(|end| end.checked_add(block_size))
            else {
                return;
            };

            let head_slot = self.head.get();
            let mut prev: *mut FreeBlock = ptr::null_mut();
            let mut prev_size = 0usize;
            let mut prev_end = 0usize;
            let mut curr = *head_slot;
            let mut curr_size = 0usize;

            // 주소 순으로 삽입 위치를 찾는다. 노드는 역참조 전에 매번 검증한다.
            while !curr.is_null() {
                let Some(size) = validated_free_block_size(curr, mem_bytes, prev_end) else {
                    // 손상된 리스트: 더 진행하면 UB가 되므로 삽입을 포기한다.
                    return;
                };
                if (curr as usize) >= block_addr {
                    curr_size = size;
                    break;
                }
                prev = curr;
                prev_size = size;
                prev_end = (curr as usize)
                    .checked_add(HEADER_SIZE)
                    .and_then(|end| end.checked_add(size))
                    .unwrap_or(usize::MAX);
                curr = (*curr).next;
            }

            // 이전 노드와 삽입 블록이 겹치면 손상된 리스트이므로 삽입을 포기한다.
            if prev_end > block_addr {
                return;
            }
            // 다음 노드와 삽입 블록이 겹치면 손상된 리스트이므로 삽입을 포기한다.
            if !curr.is_null() && block_end > (curr as usize) {
                return;
            }

            (*block).next = curr;
            if prev.is_null() {
                *head_slot = block;
            } else {
                // SAFETY: `prev`는 순회 중 검증된 노드다.
                (*prev).next = block;
            }

            // 다음 블록과 인접하면 병합하고 흡수된 옛 헤더를 지워 stale free를 막는다.
            if !curr.is_null() && block_end == (curr as usize) {
                let next_after_curr = (*curr).next;
                (*block).size = block_size
                    .saturating_add(HEADER_SIZE)
                    .saturating_add(curr_size);
                (*block).next = next_after_curr;
                (*curr).size = 0;
                (*curr).next = ptr::null_mut();
            }

            // 이전 블록과 인접하면 병합하고 흡수된 옛 헤더를 지워 stale free를 막는다.
            if !prev.is_null() && prev_end == block_addr {
                let merged_size = (*block).size;
                let merged_next = (*block).next;
                (*prev).size = prev_size
                    .saturating_add(HEADER_SIZE)
                    .saturating_add(merged_size);
                (*prev).next = merged_next;
                (*block).size = 0;
                (*block).next = ptr::null_mut();
            }
        }
    }

    unsafe fn try_alloc_from_list(&self, req_size: usize, align: usize) -> ListAllocOutcome {
        // SAFETY: 프리리스트 노드는 메모리에서 읽은 포인터이므로 역참조 전에 매번
        // 검증한다. 검증에 실패하면 손상(`Corrupted`)을 반환해 무한 memory.grow를 차단한다.
        unsafe {
            let mem_bytes = linear_memory_bytes();
            let head_slot = self.head.get();
            let mut prev: *mut FreeBlock = ptr::null_mut();
            let mut prev_end = 0usize;
            let mut curr = *head_slot;

            while !curr.is_null() {
                let Some(size) = validated_free_block_size(curr, mem_bytes, prev_end) else {
                    return ListAllocOutcome::Corrupted;
                };
                let block_addr = curr as usize;
                let data_start = block_addr + HEADER_SIZE;
                let Some(user_addr) = data_start
                    .checked_add(PTR_SIZE)
                    .and_then(|v| align_up(v, align))
                else {
                    return ListAllocOutcome::NotFound;
                };
                let Some(total_used) = (user_addr - data_start).checked_add(req_size) else {
                    return ListAllocOutcome::NotFound;
                };

                if size >= total_used {
                    let next_block = (*curr).next;
                    let remaining = size - total_used;
                    if remaining >= HEADER_SIZE + 32 {
                        let rem_addr = data_start + total_used;
                        let rem = rem_addr as *mut FreeBlock;
                        // `rem`은 검증된 블록 안에서 정렬·범위를 계산해 만든 파생 포인터다.
                        (*rem).size = remaining - HEADER_SIZE;
                        (*rem).next = next_block;
                        (*curr).size = total_used;
                        if prev.is_null() {
                            *head_slot = rem;
                        } else {
                            // SAFETY: `prev`는 이전 순회 단계에서 검증된 노드다.
                            (*prev).next = rem;
                        }
                    } else if prev.is_null() {
                        *head_slot = next_block;
                    } else {
                        // SAFETY: `prev`는 이전 순회 단계에서 검증된 노드다.
                        (*prev).next = next_block;
                    }

                    // 활성 할당 표식과 원본 헤더 주소를 기록해 stale/double free를 차단한다.
                    (*curr).next = (block_addr ^ ALLOC_MAGIC) as *mut FreeBlock;
                    *((user_addr - PTR_SIZE) as *mut usize) = block_addr;
                    return ListAllocOutcome::Allocated(user_addr as *mut u8);
                }

                prev = curr;
                prev_end = block_addr
                    .checked_add(HEADER_SIZE)
                    .and_then(|end| end.checked_add(size))
                    .unwrap_or(usize::MAX);
                curr = (*curr).next;
            }
            ListAllocOutcome::NotFound
        }
    }
}

// SAFETY: `GlobalAlloc` 계약(정렬·크기·null 실패 처리)을 단일 스레드 WASM 선형 메모리에서 만족한다.
unsafe impl GlobalAlloc for WasmFreeListAllocator {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        if layout.size() == 0 {
            return layout.align() as *mut u8;
        }
        let align = layout.align().max(MIN_ALIGN);
        let Some(req_size) = align_up(layout.size(), MIN_ALIGN) else {
            return ptr::null_mut();
        };

        // SAFETY: 단일 스레드 WASM 선형 메모리 프리리스트에서 할당 시도.
        unsafe {
            match self.try_alloc_from_list(req_size, align) {
                ListAllocOutcome::Allocated(ptr_out) => return ptr_out,
                ListAllocOutcome::Corrupted => return ptr::null_mut(),
                ListAllocOutcome::NotFound => {}
            }

            let Some(min_bytes) = HEADER_SIZE
                .checked_add(align)
                .and_then(|v| v.checked_add(req_size))
            else {
                return ptr::null_mut();
            };
            let pages = min_bytes.div_ceil(PAGE_SIZE).max(MIN_GROW_PAGES);
            let prev_pages = wasm_memory_grow(pages);
            if prev_pages == usize::MAX {
                return ptr::null_mut();
            }

            let Some(new_addr) = prev_pages.checked_mul(PAGE_SIZE) else {
                return ptr::null_mut();
            };
            let Some(grow_bytes) = pages.checked_mul(PAGE_SIZE) else {
                return ptr::null_mut();
            };
            // wasm32에서 정확히 4GiB(2^32)에 닿으면 마지막 16바이트를 제외해 checked_add 오버플로를 방지한다.
            let end = new_addr
                .checked_add(grow_bytes)
                .unwrap_or(usize::MAX & !(MIN_ALIGN - 1));
            let new_bytes = end.saturating_sub(new_addr);
            if new_addr == 0 || new_bytes <= HEADER_SIZE {
                return ptr::null_mut();
            }

            let new_block = new_addr as *mut FreeBlock;
            (*new_block).size = new_bytes - HEADER_SIZE;
            (*new_block).next = ptr::null_mut();
            self.insert_and_coalesce(new_block);
            match self.try_alloc_from_list(req_size, align) {
                ListAllocOutcome::Allocated(ptr_out) => ptr_out,
                ListAllocOutcome::NotFound | ListAllocOutcome::Corrupted => ptr::null_mut(),
            }
        }
    }

    unsafe fn dealloc(&self, ptr: *mut u8, layout: Layout) {
        if ptr.is_null() || layout.size() == 0 {
            return;
        }
        // SAFETY: FFI 경계에서 임의 포인터·중복 해제·병합 후 stale 포인터가 들어올 수 있으므로
        // 정렬·선형 메모리 범위·헤더 매직·사용자 포인터 포함 관계를 모두 확인한 뒤에만 해제한다.
        unsafe {
            let mem_bytes = linear_memory_bytes();
            let ptr_addr = ptr as usize;
            if !ptr_addr.is_multiple_of(MIN_ALIGN)
                || ptr_addr < HEADER_SIZE + PTR_SIZE
                || ptr_addr > mem_bytes
            {
                return;
            }
            let back_ptr_slot = (ptr_addr - PTR_SIZE) as *mut usize;
            let block_addr = *back_ptr_slot;
            let block = block_addr as *mut FreeBlock;
            let Some(block_size) = validated_free_block_size(block, mem_bytes, 0) else {
                return;
            };
            let expected_magic = (block_addr ^ ALLOC_MAGIC) as *mut FreeBlock;
            if (*block).next != expected_magic {
                return;
            }
            let Some(min_user_addr) = block_addr
                .checked_add(HEADER_SIZE)
                .and_then(|v| v.checked_add(PTR_SIZE))
            else {
                return;
            };
            let Some(block_end) = block_addr
                .checked_add(HEADER_SIZE)
                .and_then(|v| v.checked_add(block_size))
            else {
                return;
            };
            if ptr_addr < min_user_addr || ptr_addr > block_end {
                return;
            }
            // 매직과 백포인터 슬롯을 즉시 0으로 지워 재사용 영역에서의 이중 해제를 원천 차단한다.
            (*block).next = ptr::null_mut();
            *back_ptr_slot = 0;
            self.insert_and_coalesce(block);
        }
    }
}

#[global_allocator]
static GLOBAL_ALLOCATOR: WasmFreeListAllocator = WasmFreeListAllocator::new();

#[panic_handler]
fn wasm_panic_handler(_info: &core::panic::PanicInfo<'_>) -> ! {
    #[cfg(target_arch = "wasm64")]
    {
        core::arch::wasm64::unreachable()
    }
    #[cfg(target_arch = "wasm32")]
    {
        core::arch::wasm32::unreachable()
    }
}
