//! 16파장·5안료 농도 추정의 4096칸 직접 사상 캐시.
//!
//! TypeScript `kmConcCache`와 같이 5비트 양자화 키로 재사용한다. WASM은 단일 스레드이고
//! 호스트 테스트도 한 번에 한 호출만 캐시를 만진다.

#![allow(unsafe_code)]

use core::cell::UnsafeCell;

const CACHE_SLOTS: usize = 4096;
const CACHE_MASK: u16 = 4095;

#[derive(Clone, Copy)]
struct CacheSlot {
    occupied: bool,
    key: u16,
    conc: [f64; 5],
    base: [f64; 3],
}

struct CacheCell(UnsafeCell<[CacheSlot; CACHE_SLOTS]>);

// SAFETY: WASM 단일 스레드와 호스트 단위 테스트의 직렬 호출만 가정한다.
unsafe impl Sync for CacheCell {}

static CACHE: CacheCell = CacheCell(UnsafeCell::new(
    [CacheSlot {
        occupied: false,
        key: 0,
        conc: [0.0; 5],
        base: [0.0; 3],
    }; CACHE_SLOTS],
));

pub fn lookup(key: u16) -> Option<([f64; 5], [f64; 3])> {
    let slot = unsafe { (*CACHE.0.get())[(key & CACHE_MASK) as usize] };
    if slot.occupied && slot.key == key {
        Some((slot.conc, slot.base))
    } else {
        None
    }
}

pub fn store(key: u16, conc: [f64; 5], base: [f64; 3]) {
    unsafe {
        (*CACHE.0.get())[(key & CACHE_MASK) as usize] = CacheSlot {
            occupied: true,
            key,
            conc,
            base,
        };
    }
}
