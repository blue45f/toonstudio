//! 원자 플래그로 단독 점유를 보장하는 내부 가변 셀.
//!
//! WASM 커널의 전역 스크래치 풀·슬랩 아레나처럼 `static`에 두고 FFI 호출마다 잠깐 빌려 쓰는
//! 상태를 담는다. 단일 스레드 WASM에서는 재진입 감지기로, 네이티브 호스트 테스트에서는
//! 스핀 잠금으로 동작한다.

#![allow(unsafe_code)]

use core::cell::UnsafeCell;
use core::ops::{Deref, DerefMut};
use core::sync::atomic::{AtomicBool, Ordering};

/// 한 번에 하나의 실행 흐름만 내부 값에 접근하도록 보장하는 셀.
pub struct ExclusiveCell<T> {
    locked: AtomicBool,
    value: UnsafeCell<T>,
}

// SAFETY: `locked` 플래그를 획득한 실행 흐름만 `value`에 접근한다([`ExclusiveGuard`] 참조).
// 따라서 `T`를 스레드 사이로 옮길 수 있으면(`Send`) 여러 스레드가 `&ExclusiveCell<T>`를
// 공유해도 데이터 경쟁이 생기지 않는다.
unsafe impl<T: Send> Sync for ExclusiveCell<T> {}

/// [`ExclusiveCell`] 점유권. 떨어질 때 플래그를 해제한다.
pub struct ExclusiveGuard<'a, T> {
    cell: &'a ExclusiveCell<T>,
}

impl<T> ExclusiveCell<T> {
    /// 값을 감싼 미점유 셀을 만든다.
    #[must_use]
    pub const fn new(value: T) -> Self {
        Self {
            locked: AtomicBool::new(false),
            value: UnsafeCell::new(value),
        }
    }

    /// 점유를 시도한다. 이미 점유 중(재진입 또는 다른 스레드)이면 `None`을 반환한다.
    #[inline]
    #[must_use]
    pub fn try_lock(&self) -> Option<ExclusiveGuard<'_, T>> {
        self.locked
            .compare_exchange(false, true, Ordering::Acquire, Ordering::Relaxed)
            .ok()
            .map(|_| ExclusiveGuard { cell: self })
    }

    /// 점유할 때까지 스핀한다.
    ///
    /// 같은 실행 흐름이 점유권을 쥔 채 다시 호출하면 교착하므로, 재진입 가능성이 있는
    /// 경로에서는 [`Self::try_lock`]을 쓴다.
    #[inline]
    #[must_use]
    pub fn lock(&self) -> ExclusiveGuard<'_, T> {
        while self
            .locked
            .compare_exchange_weak(false, true, Ordering::Acquire, Ordering::Relaxed)
            .is_err()
        {
            core::hint::spin_loop();
        }
        ExclusiveGuard { cell: self }
    }

    /// 독점 참조로 내부 값에 접근한다(`&mut self`이므로 점유 플래그가 필요 없다).
    #[inline]
    pub fn get_mut(&mut self) -> &mut T {
        self.value.get_mut()
    }
}

impl<T> Deref for ExclusiveGuard<'_, T> {
    type Target = T;

    #[inline]
    fn deref(&self) -> &T {
        // SAFETY: 이 가드는 `locked` 플래그를 획득한 뒤에만 만들어지고 떨어질 때까지
        // 다른 가드가 생길 수 없으므로 내부 값에 대한 유일한 접근 경로다.
        unsafe { &*self.cell.value.get() }
    }
}

impl<T> DerefMut for ExclusiveGuard<'_, T> {
    #[inline]
    fn deref_mut(&mut self) -> &mut T {
        // SAFETY: `deref`와 같은 근거로 유일한 접근 경로이며, `&mut self`가 가드 자체의
        // 공유를 막아 가변 참조가 하나만 존재한다.
        unsafe { &mut *self.cell.value.get() }
    }
}

impl<T> Drop for ExclusiveGuard<'_, T> {
    #[inline]
    fn drop(&mut self) {
        self.cell.locked.store(false, Ordering::Release);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;
    use std::thread;

    #[test]
    fn try_lock_detects_reentrancy_and_releases_on_drop() {
        let cell = ExclusiveCell::new(7u32);
        {
            let mut first = cell.try_lock().expect("first lock");
            *first += 1;
            assert!(
                cell.try_lock().is_none(),
                "점유 중 재진입은 거부되어야 한다"
            );
        }
        assert_eq!(*cell.try_lock().expect("released"), 8);
    }

    #[test]
    fn lock_serializes_concurrent_increments() {
        let cell = Arc::new(ExclusiveCell::new(0u64));
        let workers: std::vec::Vec<_> = (0..8)
            .map(|_| {
                let cell = Arc::clone(&cell);
                thread::spawn(move || {
                    for _ in 0..10_000 {
                        *cell.lock() += 1;
                    }
                })
            })
            .collect();
        for worker in workers {
            worker.join().expect("worker");
        }
        assert_eq!(*cell.lock(), 80_000);
    }

    #[test]
    fn panic_while_locked_releases_the_flag() {
        let cell = Arc::new(ExclusiveCell::new(1u8));
        let shared = Arc::clone(&cell);
        let outcome = thread::spawn(move || {
            let _guard = shared.lock();
            panic!("의도한 패닉");
        })
        .join();
        assert!(outcome.is_err());
        assert!(
            cell.try_lock().is_some(),
            "패닉 후에도 점유가 해제되어야 한다"
        );
    }

    #[test]
    fn get_mut_bypasses_the_flag_with_exclusive_borrow() {
        let mut cell = ExclusiveCell::new(3i32);
        *cell.get_mut() = 9;
        assert_eq!(*cell.lock(), 9);
    }
}
