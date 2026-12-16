//! 16바이트 SIMD 정렬 기반 무누수·재사용 가능한 커널 스크래치 풀 (`#![deny(unsafe_code)]`).
//!
//! WASM 선형 메모리 내 반복적인 대용량 `Vec` 할당·해제(`Clarity`, `Morphology`,
//! `Impasto`, `AtelierStage3D`)를 제거하고, 모든 스크래치 슬라이스의 시작 주소를
//! 안전 Rust만으로 16바이트 경계에 맞춘다.

#[cfg(not(target_family = "wasm"))]
use std::cell::RefCell;
use std::mem;
#[cfg(target_family = "wasm")]
use std::sync::{Mutex, MutexGuard};

/// 평상시 유지할 최대 스크래치 버퍼 크기(4 MiB) — 초대형 8K 호출 후 메모리 점유 회수용.
pub const MAX_RETAINED_SCRATCH_BYTES: usize = 4 * 1024 * 1024;

/// 16바이트 SIMD 정렬을 컴파일 타임에 보장하는 `f32x4` 블록.
#[repr(C, align(16))]
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct SimdF32x4(pub [f32; 4]);

/// 16바이트 정렬 슬라이스 시작 오프셋을 안전하게 계산한다 (`T` 정렬은 16의 약수여야 한다).
#[inline]
pub fn aligned_start_offset<T>(ptr_addr: usize) -> usize {
    let elem_bytes = mem::size_of::<T>();
    debug_assert!(elem_bytes > 0 && 16usize.is_multiple_of(mem::align_of::<T>()));
    let misalign = (16 - (ptr_addr & 15)) & 15;
    misalign / elem_bytes
}

/// 최소 `len` 길이의 16바이트 정렬 스크래치 슬라이스를 반환한다.
pub fn ensure_aligned_slice<'a, T: Copy + Default>(
    storage: &'a mut Vec<T>,
    len: usize,
    zero_fill: bool,
) -> &'a mut [T] {
    let pad = 16 / mem::size_of::<T>().max(1);
    let needed = len.saturating_add(pad);
    if storage.len() < needed {
        storage.resize(needed, T::default());
    }
    let off = aligned_start_offset::<T>(storage.as_ptr() as usize);
    let slice = &mut storage[off..off + len];
    if zero_fill {
        slice.fill(T::default());
    }
    slice
}

fn shrink_if_oversized<T>(storage: &mut Vec<T>) {
    let cap_bytes = storage.capacity().saturating_mul(mem::size_of::<T>());
    if cap_bytes > MAX_RETAINED_SCRATCH_BYTES {
        *storage = Vec::new();
    }
}

/// 스레드-로컬 재사용 스크래치 슬랩 묶음.
#[derive(Default)]
pub struct KernelScratchPool {
    pub u8_a: Vec<u8>,
    pub u8_b: Vec<u8>,
    pub u8_c: Vec<u8>,
    pub i8_a: Vec<i8>,
    pub i8_b: Vec<i8>,
    pub u16_a: Vec<u16>,
    pub i32_a: Vec<i32>,
    pub u32_a: Vec<u32>,
    pub u32_b: Vec<u32>,
    pub u64_a: Vec<u64>,
    pub f32_a: Vec<f32>,
    pub f32_b: Vec<f32>,
    pub f32_c: Vec<f32>,
    pub f64_a: Vec<f64>,
    #[cfg(feature = "extended-3d")]
    pub stage_spatial_grid: Option<crate::atelier_stage_3d_kernel::SpatialHashGrid3D>,
    #[cfg(feature = "extended-3d")]
    pub stage_spatial_candidates: Vec<u32>,
}

impl KernelScratchPool {
    /// 컴파일 타임 상수 초기화된 빈 스크래치 풀을 생성한다.
    #[must_use]
    pub const fn new() -> Self {
        Self {
            u8_a: Vec::new(),
            u8_b: Vec::new(),
            u8_c: Vec::new(),
            i8_a: Vec::new(),
            i8_b: Vec::new(),
            u16_a: Vec::new(),
            i32_a: Vec::new(),
            u32_a: Vec::new(),
            u32_b: Vec::new(),
            u64_a: Vec::new(),
            f32_a: Vec::new(),
            f32_b: Vec::new(),
            f32_c: Vec::new(),
            f64_a: Vec::new(),
            #[cfg(feature = "extended-3d")]
            stage_spatial_grid: None,
            #[cfg(feature = "extended-3d")]
            stage_spatial_candidates: Vec::new(),
        }
    }
    /// 최소 `len` 길이의 16바이트 정렬 `u8` 스크래치 슬라이스를 반환한다.
    #[inline]
    pub fn slice_u8_a(&mut self, len: usize, zero_fill: bool) -> &mut [u8] {
        ensure_aligned_slice(&mut self.u8_a, len, zero_fill)
    }

    /// 두 번째 16바이트 정렬 `u8` 스크래치 슬라이스를 반환한다.
    #[inline]
    pub fn slice_u8_b(&mut self, len: usize, zero_fill: bool) -> &mut [u8] {
        ensure_aligned_slice(&mut self.u8_b, len, zero_fill)
    }

    /// 세 번째 16바이트 정렬 `u8` 스크래치 슬라이스를 반환한다.
    #[inline]
    pub fn slice_u8_c(&mut self, len: usize, zero_fill: bool) -> &mut [u8] {
        ensure_aligned_slice(&mut self.u8_c, len, zero_fill)
    }

    /// 16바이트 정렬 `u16` 스크래치 슬라이스를 반환한다.
    #[inline]
    pub fn slice_u16_a(&mut self, len: usize, zero_fill: bool) -> &mut [u16] {
        ensure_aligned_slice(&mut self.u16_a, len, zero_fill)
    }

    /// 16바이트 정렬 `i32` 스크래치 슬라이스를 반환한다.
    #[inline]
    pub fn slice_i32_a(&mut self, len: usize, zero_fill: bool) -> &mut [i32] {
        ensure_aligned_slice(&mut self.i32_a, len, zero_fill)
    }

    /// 16바이트 정렬 `u32` 스크래치 슬라이스를 반환한다.
    #[inline]
    pub fn slice_u32_a(&mut self, len: usize, zero_fill: bool) -> &mut [u32] {
        ensure_aligned_slice(&mut self.u32_a, len, zero_fill)
    }

    /// 두 번째 16바이트 정렬 `u32` 스크래치 슬라이스를 반환한다.
    #[inline]
    pub fn slice_u32_b(&mut self, len: usize, zero_fill: bool) -> &mut [u32] {
        ensure_aligned_slice(&mut self.u32_b, len, zero_fill)
    }

    /// 16바이트 정렬 `u64` 스크래치 슬라이스를 반환한다.
    #[inline]
    pub fn slice_u64_a(&mut self, len: usize, zero_fill: bool) -> &mut [u64] {
        ensure_aligned_slice(&mut self.u64_a, len, zero_fill)
    }

    /// 16바이트 정렬 `f32` 스크래치 슬라이스를 반환한다.
    #[inline]
    pub fn slice_f32_a(&mut self, len: usize, zero_fill: bool) -> &mut [f32] {
        ensure_aligned_slice(&mut self.f32_a, len, zero_fill)
    }

    /// 두 번째 16바이트 정렬 `f32` 스크래치 슬라이스를 반환한다.
    #[inline]
    pub fn slice_f32_b(&mut self, len: usize, zero_fill: bool) -> &mut [f32] {
        ensure_aligned_slice(&mut self.f32_b, len, zero_fill)
    }

    /// 세 번째 16바이트 정렬 `f32` 스크래치 슬라이스를 반환한다.
    #[inline]
    pub fn slice_f32_c(&mut self, len: usize, zero_fill: bool) -> &mut [f32] {
        ensure_aligned_slice(&mut self.f32_c, len, zero_fill)
    }

    /// 16바이트 정렬 `f64` 스크래치 슬라이스를 반환한다.
    #[inline]
    pub fn slice_f64_a(&mut self, len: usize, zero_fill: bool) -> &mut [f64] {
        ensure_aligned_slice(&mut self.f64_a, len, zero_fill)
    }

    /// 상한(`MAX_RETAINED_SCRATCH_BYTES`)을 넘긴 버퍼만 회수한다.
    pub fn trim_oversized(&mut self) {
        shrink_if_oversized(&mut self.u8_a);
        shrink_if_oversized(&mut self.u8_b);
        shrink_if_oversized(&mut self.u8_c);
        shrink_if_oversized(&mut self.i8_a);
        shrink_if_oversized(&mut self.i8_b);
        shrink_if_oversized(&mut self.u16_a);
        shrink_if_oversized(&mut self.i32_a);
        shrink_if_oversized(&mut self.u32_a);
        shrink_if_oversized(&mut self.u32_b);
        shrink_if_oversized(&mut self.u64_a);
        shrink_if_oversized(&mut self.f32_a);
        shrink_if_oversized(&mut self.f32_b);
        shrink_if_oversized(&mut self.f32_c);
        shrink_if_oversized(&mut self.f64_a);
        #[cfg(feature = "extended-3d")]
        if self.stage_spatial_candidates.capacity() > 4096 {
            self.stage_spatial_candidates = Vec::new();
        }
    }

    /// 현재 풀에 유지 중인 총 바이트 용량을 반환한다(누수 검증·진단용).
    #[must_use]
    pub fn retained_bytes(&self) -> usize {
        self.u8_a.capacity()
            + self.u8_b.capacity()
            + self.u8_c.capacity()
            + self.i8_a.capacity()
            + self.i8_b.capacity()
            + self.u16_a.capacity() * 2
            + (self.i32_a.capacity() + self.u32_a.capacity() + self.u32_b.capacity()) * 4
            + (self.u64_a.capacity() + self.f64_a.capacity()) * 8
            + (self.f32_a.capacity() + self.f32_b.capacity() + self.f32_c.capacity()) * 4
    }
}

#[cfg(target_family = "wasm")]
static KERNEL_SCRATCH_POOL: Mutex<KernelScratchPool> = Mutex::new(KernelScratchPool::new());

#[cfg(target_family = "wasm")]
enum WasmScratchLease {
    Locked(MutexGuard<'static, KernelScratchPool>),
    Fallback(Box<KernelScratchPool>),
}

#[cfg(target_family = "wasm")]
impl WasmScratchLease {
    #[inline(never)]
    fn pool_mut(&mut self) -> &mut KernelScratchPool {
        match self {
            Self::Locked(g) => g,
            Self::Fallback(b) => b,
        }
    }
}

#[cfg(target_family = "wasm")]
impl Drop for WasmScratchLease {
    #[inline(never)]
    fn drop(&mut self) {
        if let Self::Locked(g) = self {
            g.trim_oversized();
        }
    }
}

#[cfg(target_family = "wasm")]
#[inline(never)]
fn acquire_wasm_lease() -> WasmScratchLease {
    match KERNEL_SCRATCH_POOL.try_lock() {
        Ok(guard) => WasmScratchLease::Locked(guard),
        Err(_) => WasmScratchLease::Fallback(Box::new(KernelScratchPool::new())),
    }
}

#[cfg(not(target_family = "wasm"))]
thread_local! {
    static KERNEL_SCRATCH_POOL: RefCell<KernelScratchPool> = const { RefCell::new(KernelScratchPool::new()) };
}

/// 스크래치 풀을 대여해 결과값을 반환한다. 재진입 시에만 임시 풀로 폴백해 패닉을 방지한다.
#[inline]
pub fn with_kernel_scratch_result<R>(f: impl FnOnce(&mut KernelScratchPool) -> R) -> R {
    #[cfg(target_family = "wasm")]
    {
        let mut lease = acquire_wasm_lease();
        f(lease.pool_mut())
    }
    #[cfg(not(target_family = "wasm"))]
    {
        KERNEL_SCRATCH_POOL.with(|cell| {
            if let Ok(mut guard) = cell.try_borrow_mut() {
                let out = f(&mut guard);
                guard.trim_oversized();
                out
            } else {
                let mut fallback = KernelScratchPool::new();
                f(&mut fallback)
            }
        })
    }
}

/// 스크래치 풀을 대여해 실행한다. 재진입 시에만 임시 풀로 폴백해 패닉을 방지한다.
#[inline]
pub fn with_kernel_scratch(mut f: impl FnMut(&mut KernelScratchPool)) {
    with_kernel_scratch_result(|pool| f(pool));
}

/// 현재 풀에 유지 중인 총 바이트 용량을 조회한다.
#[must_use]
pub fn current_scratch_retained_bytes() -> usize {
    #[cfg(target_family = "wasm")]
    {
        KERNEL_SCRATCH_POOL
            .try_lock()
            .map_or(0, |g| g.retained_bytes())
    }
    #[cfg(not(target_family = "wasm"))]
    {
        KERNEL_SCRATCH_POOL.with(|cell| cell.try_borrow().map_or(0, |g| g.retained_bytes()))
    }
}

/// 현재 풀을 비운다(단위·통합 테스트 격리용).
pub fn reset_kernel_scratch_pool() {
    #[cfg(target_family = "wasm")]
    {
        if let Ok(mut guard) = KERNEL_SCRATCH_POOL.try_lock() {
            *guard = KernelScratchPool::new();
        }
    }
    #[cfg(not(target_family = "wasm"))]
    {
        let _ = KERNEL_SCRATCH_POOL.with(|cell| {
            if let Ok(mut guard) = cell.try_borrow_mut() {
                *guard = KernelScratchPool::new();
            }
        });
    }
}
