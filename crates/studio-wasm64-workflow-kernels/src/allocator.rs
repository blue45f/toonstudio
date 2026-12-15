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
use core::ptr::{self, NonNull};

use crate::free_list_validation::{dealloc_user_range_valid, free_block_range_valid};

const PAGE_SIZE: usize = 65_536;
const MIN_GROW_PAGES: usize = 4;
const MIN_ALIGN: usize = 16;
const ALLOC_MAGIC: usize = 0x5453_574B;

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

#[inline]
fn linear_memory_bytes() -> usize {
    #[cfg(target_arch = "wasm64")]
    let pages = core::arch::wasm64::memory_size::<0>();
    #[cfg(target_arch = "wasm32")]
    let pages = core::arch::wasm32::memory_size::<0>();
    pages.saturating_mul(PAGE_SIZE)
}

#[derive(Clone, Copy)]
struct ValidatedBlock {
    ptr: NonNull<FreeBlock>,
    size: usize,
    end: usize,
}

impl ValidatedBlock {
    fn addr(self) -> usize {
        self.ptr.as_ptr() as usize
    }

    unsafe fn next(self) -> *mut FreeBlock {
        // SAFETY: 호출자가 검증된 헤더가 리스트 안에서 유효한 동안만 읽는다.
        unsafe { (*self.ptr.as_ptr()).next }
    }

    unsafe fn set_next(self, next: *mut FreeBlock) {
        // SAFETY: 호출자가 단일 스레드 독점 접근과 유효 헤더를 보장한다.
        unsafe { (*self.ptr.as_ptr()).next = next };
    }

    unsafe fn set_size(self, size: usize) {
        // SAFETY: 호출자가 단일 스레드 독점 접근과 유효 헤더를 보장한다.
        unsafe { (*self.ptr.as_ptr()).size = size };
    }
}

#[inline]
unsafe fn validate_block(
    node: *mut FreeBlock,
    mem_bytes: usize,
    min_addr: usize,
) -> Option<ValidatedBlock> {
    let ptr = NonNull::new(node)?;
    let addr = ptr.as_ptr() as usize;
    if !addr.is_multiple_of(MIN_ALIGN) || addr < min_addr {
        return None;
    }
    let header_end = addr.checked_add(HEADER_SIZE)?;
    if header_end > mem_bytes {
        return None;
    }
    // SAFETY: 헤더 끝이 선형 메모리 범위 안임을 위에서 확인했다.
    let size = unsafe { (*ptr.as_ptr()).size };
    if free_block_range_valid(addr, size, HEADER_SIZE, MIN_ALIGN, mem_bytes, min_addr) {
        Some(ValidatedBlock {
            ptr,
            size,
            end: header_end.checked_add(size)?,
        })
    } else {
        None
    }
}

pub struct WasmFreeListAllocator {
    head: UnsafeCell<*mut FreeBlock>,
}

// SAFETY: `target_family = "wasm"` 비원자 빌드는 단일 스레드로만 실행된다.
unsafe impl Sync for WasmFreeListAllocator {}

impl WasmFreeListAllocator {
    pub const fn new() -> Self {
        Self {
            head: UnsafeCell::new(ptr::null_mut()),
        }
    }

    unsafe fn insert_and_coalesce(&self, block: *mut FreeBlock) {
        // SAFETY: 단일 스레드 WASM 선형 메모리에서 호출되며, 모든 헤더는 검증 후 접근한다.
        unsafe {
            let mem_bytes = linear_memory_bytes();
            let Some(block) = validate_block(block, mem_bytes, 0) else {
                return;
            };
            let head_slot = self.head.get();
            let mut prev: Option<ValidatedBlock> = None;
            let mut curr = *head_slot;

            let next = loop {
                if curr.is_null() {
                    break None;
                }
                let min_addr = prev.map_or(0, |node| node.end);
                let Some(node) = validate_block(curr, mem_bytes, min_addr) else {
                    return;
                };
                if node.addr() >= block.addr() {
                    break Some(node);
                }
                prev = Some(node);
                curr = node.next();
            };

            if prev.is_some_and(|node| node.end > block.addr())
                || next.is_some_and(|node| block.end > node.addr())
            {
                return;
            }

            let mut size = block.size;
            let mut next_link = next.map_or(ptr::null_mut(), |node| node.ptr.as_ptr());
            if let Some(node) = next.filter(|node| block.end == node.addr()) {
                size = node.end - block.addr() - HEADER_SIZE;
                next_link = node.next();
                node.set_size(0);
                node.set_next(ptr::null_mut());
            }

            if let Some(node) = prev {
                if node.end == block.addr() {
                    node.set_size(block.addr() - node.addr() + size);
                    node.set_next(next_link);
                    block.set_size(0);
                    block.set_next(ptr::null_mut());
                } else {
                    block.set_size(size);
                    block.set_next(next_link);
                    node.set_next(block.ptr.as_ptr());
                }
            } else {
                block.set_size(size);
                block.set_next(next_link);
                *head_slot = block.ptr.as_ptr();
            }
        }
    }

    unsafe fn try_alloc_from_list(&self, req_size: usize, align: usize) -> ListAllocOutcome {
        // SAFETY: 프리리스트 노드는 역참조 전 매번 선형 메모리 경계·정렬·순서를 검증한다.
        unsafe {
            let mem_bytes = linear_memory_bytes();
            let head_slot = self.head.get();
            let mut prev: Option<ValidatedBlock> = None;
            let mut curr = *head_slot;

            while !curr.is_null() {
                let min_addr = prev.map_or(0, |node| node.end);
                let Some(block) = validate_block(curr, mem_bytes, min_addr) else {
                    return ListAllocOutcome::Corrupted;
                };
                let block_addr = block.addr();
                let size = block.size;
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
                    let next_block = block.next();
                    let remaining = size - total_used;
                    let replacement = if remaining >= HEADER_SIZE + 32 {
                        let rem_addr = data_start + total_used;
                        let rem = rem_addr as *mut FreeBlock;
                        (*rem).size = remaining - HEADER_SIZE;
                        (*rem).next = next_block;
                        block.set_size(total_used);
                        rem
                    } else {
                        next_block
                    };
                    if let Some(node) = prev {
                        node.set_next(replacement);
                    } else {
                        *head_slot = replacement;
                    }

                    block.set_next((block_addr ^ ALLOC_MAGIC) as *mut FreeBlock);
                    *((user_addr - PTR_SIZE) as *mut usize) = block_addr;
                    return ListAllocOutcome::Allocated(user_addr as *mut u8);
                }

                prev = Some(block);
                curr = block.next();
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

        // SAFETY: 단일 스레드 WASM 선형 메모리 프리리스트에서 할당한다.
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
        // SAFETY: 임의 포인터·중복 해제를 방어하기 위해 정렬·메모리 경계·매직 값을 모두 확인한다.
        unsafe {
            let mem_bytes = linear_memory_bytes();
            let ptr_addr = ptr as usize;
            let align = layout.align().max(MIN_ALIGN);
            if !ptr_addr.is_multiple_of(align)
                || ptr_addr < HEADER_SIZE + PTR_SIZE
                || ptr_addr
                    .checked_add(layout.size())
                    .is_none_or(|e| e > mem_bytes)
            {
                return;
            }
            let back_ptr_slot = (ptr_addr - PTR_SIZE) as *mut usize;
            let block_addr = *back_ptr_slot;
            let block = block_addr as *mut FreeBlock;
            let Some(block) = validate_block(block, mem_bytes, 0) else {
                return;
            };
            let expected_magic = (block_addr ^ ALLOC_MAGIC) as *mut FreeBlock;
            if block.next() != expected_magic {
                return;
            }
            let Some(min_user_addr) = block_addr
                .checked_add(HEADER_SIZE)
                .and_then(|v| v.checked_add(PTR_SIZE))
            else {
                return;
            };
            if ptr_addr >= block.end
                || !dealloc_user_range_valid(ptr_addr, min_user_addr, layout.size(), block.end)
            {
                return;
            }
            block.set_next(ptr::null_mut());
            *back_ptr_slot = 0;
            self.insert_and_coalesce(block.ptr.as_ptr());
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
