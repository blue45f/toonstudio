//! C-ABI 선형 메모리 FFI 경계 (`wasm64` `i64` 포인터 및 `wasm32` `i32` 포인터 공용).
//!
//! 모든 포인터는 `studio_wasm_ffi_core`의 `FfiRegion`·`regions_alias_free`로
//! null·정렬·길이 오버플로·선형 메모리 경계·쓰기 비중첩을 검증한 뒤에만 슬라이스로 변환한다.

use studio_wasm_ffi_core::{
    alloc_linear_buffer, count_to_i32, ffi_range_valid, free_linear_buffer, ranges_overlap,
    ExclusiveCell, FrameSlabArena,
};

use crate::{
    map_kernel_error, FFI_ERR_INVALID_DIMENSIONS, FFI_ERR_INVALID_PARAMETER, FFI_ERR_NULL_OR_ALIAS,
    FFI_ERR_OUT_OF_BOUNDS, SCENE3D_KERNELS_ABI_VERSION, SCENE3D_KERNELS_CAPABILITIES,
};

const SLAB_INITIAL_BYTES: usize = 2 * 1024 * 1024;
const SLAB_MAX_BYTES: usize = 32 * 1024 * 1024;

static SLAB: ExclusiveCell<FrameSlabArena> =
    ExclusiveCell::new(FrameSlabArena::new(SLAB_INITIAL_BYTES, SLAB_MAX_BYTES));

const MAX_FFI_REGIONS: usize = 24;

/// 모노모피즘 sret 프레임을 제거하는 초경량 POD FFI 버퍼 기술자.
#[cfg(target_pointer_width = "64")]
#[derive(Clone, Copy)]
pub(crate) struct RawReg {
    pub(crate) ptr: usize,
    pub(crate) packed: usize,
}

#[cfg(not(target_pointer_width = "64"))]
#[derive(Clone, Copy)]
pub(crate) struct RawReg {
    pub(crate) ptr: usize,
    pub(crate) len: usize,
    pub(crate) flags: u8,
}

#[inline]
pub(crate) fn run_ffi(f: impl FnOnce() -> Result<i32, i32>) -> i32 {
    match f() {
        Ok(v) | Err(v) => v,
    }
}

/// 커널 `Result<usize, Scene3dKernelError>`를 레지스터 `i32`로 단일 비인라인 변환한다(sret 제거).
#[inline(never)]
pub(crate) fn finish_count_i32(res: Result<usize, crate::Scene3dKernelError>) -> i32 {
    match res {
        Ok(n) => count_to_i32(n),
        Err(e) => map_kernel_error(e),
    }
}
#[inline(always)]
pub(crate) fn finish_count(res: Result<usize, crate::Scene3dKernelError>) -> Result<i32, i32> {
    Ok(finish_count_i32(res))
}
pub(crate) trait FfiCountExt {
    fn ffi_count(self) -> Result<i32, i32>;
}
impl FfiCountExt for Result<usize, crate::Scene3dKernelError> {
    #[inline(always)]
    fn ffi_count(self) -> Result<i32, i32> {
        Ok(finish_count_i32(self))
    }
}

#[inline(always)]
const fn shift_of<T>() -> u8 {
    assert!(
        core::mem::size_of::<T>() == core::mem::align_of::<T>()
            && core::mem::align_of::<T>().is_power_of_two()
            && core::mem::align_of::<T>() <= 8
    );
    core::mem::align_of::<T>().trailing_zeros() as u8
}

#[inline(always)]
fn pack_reg<T>(ptr: usize, len: usize, writable: bool) -> RawReg {
    let shift = shift_of::<T>();
    #[cfg(target_pointer_width = "64")]
    {
        RawReg {
            ptr,
            packed: (len << 4) | (usize::from(shift) << 1) | usize::from(writable),
        }
    }
    #[cfg(not(target_pointer_width = "64"))]
    {
        RawReg {
            ptr,
            len,
            flags: (shift << 1) | u8::from(writable),
        }
    }
}

#[inline(always)]
pub(crate) fn reg_r<T>(ptr: *const T, len: usize) -> RawReg {
    pack_reg::<T>(ptr as usize, len, false)
}
#[inline(always)]
pub(crate) fn reg_w<T>(ptr: *mut T, len: usize) -> RawReg {
    pack_reg::<T>(ptr as usize, len, true)
}

/// 모든 FFI 영역의 null·정렬·길이 오버플로·선형 메모리 경계·쓰기 비중첩을 단일 비인라인 `i32` 함수로 검증한다.
#[inline(never)]
fn check_regions_raw(regs: &[RawReg]) -> i32 {
    if regs.len() > MAX_FFI_REGIONS {
        return FFI_ERR_INVALID_PARAMETER;
    }
    let mut checked = [(0usize, 0usize, false); MAX_FFI_REGIONS];
    let mut n = 0usize;
    for r in regs {
        #[cfg(target_pointer_width = "64")]
        let (len, shift, writable) = (r.packed >> 4, (r.packed >> 1) & 7, (r.packed & 1) != 0);
        #[cfg(not(target_pointer_width = "64"))]
        let (len, shift, writable) = (r.len, usize::from(r.flags >> 1), (r.flags & 1) != 0);
        if len == 0 {
            continue;
        }
        if r.ptr == 0 || (r.ptr & ((1usize << shift) - 1)) != 0 {
            return FFI_ERR_NULL_OR_ALIAS;
        }
        if len > ((isize::MAX as usize) >> shift) {
            return FFI_ERR_OUT_OF_BOUNDS;
        }
        let bytes = len << shift;
        if !ffi_range_valid(r.ptr, bytes) {
            return FFI_ERR_OUT_OF_BOUNDS;
        }
        checked[n] = (r.ptr, bytes, writable);
        n += 1;
    }
    for i in 0..n {
        let (a_addr, a_bytes, a_w) = checked[i];
        for &(b_addr, b_bytes, b_w) in &checked[i + 1..n] {
            if (a_w || b_w) && ranges_overlap(a_addr, a_bytes, b_addr, b_bytes) {
                return FFI_ERR_NULL_OR_ALIAS;
            }
        }
    }
    0
}

#[inline(always)]
pub(crate) fn check_regions(regs: &[RawReg]) -> Result<(), i32> {
    let rc = check_regions_raw(regs);
    if rc == 0 {
        Ok(())
    } else {
        Err(rc)
    }
}

/// `u32 × u32` 곱셈(`wasm64` 상수 전파로 무분기 인라인, `wasm32` 단일 비인라인 레지스터 반환).
#[cfg(target_pointer_width = "64")]
#[inline(always)]
pub(crate) fn cmul_u32(a: u32, b: u32) -> Result<usize, i32> {
    let prod = u64::from(a) * u64::from(b);
    if prod > ((isize::MAX as u64) >> 4) {
        Err(FFI_ERR_INVALID_DIMENSIONS)
    } else {
        Ok(prod as usize)
    }
}

#[cfg(not(target_pointer_width = "64"))]
#[inline(never)]
fn cmul_u32_raw(a: u32, b: u32) -> usize {
    let prod = u64::from(a) * u64::from(b);
    if prod > (u32::MAX as u64) - 1 {
        usize::MAX
    } else {
        prod as usize
    }
}

#[cfg(not(target_pointer_width = "64"))]
#[inline(always)]
pub(crate) fn cmul_u32(a: u32, b: u32) -> Result<usize, i32> {
    let v = cmul_u32_raw(a, b);
    if v == usize::MAX {
        Err(FFI_ERR_INVALID_DIMENSIONS)
    } else {
        Ok(v)
    }
}

/// `width × height × 4` RGBA 바이트 길이 오버플로 검사(sret 없는 단일 비인라인 레지스터 반환).
#[inline(never)]
fn cmul_u32_x4_raw(a: u32, b: u32) -> usize {
    let prod = (u64::from(a) * u64::from(b)).checked_mul(4);
    #[cfg(target_pointer_width = "64")]
    let limit = (isize::MAX as u64) >> 4;
    #[cfg(not(target_pointer_width = "64"))]
    let limit = (u32::MAX as u64) - 1;
    match prod {
        Some(p) if p <= limit => p as usize,
        _ => usize::MAX,
    }
}

#[inline(always)]
pub(crate) fn cmul_u32_x4(a: u32, b: u32) -> Result<usize, i32> {
    let v = cmul_u32_x4_raw(a, b);
    if v == usize::MAX {
        Err(FFI_ERR_INVALID_DIMENSIONS)
    } else {
        Ok(v)
    }
}

/// 작은 양의 컴파일타임 상수 배수 곱셈(sret 없는 레지스터 반환).
#[inline(never)]
fn cmul_const_raw(a: usize, k: usize) -> usize {
    let limit = ((isize::MAX as usize) >> 4) / k;
    if a > limit {
        usize::MAX
    } else {
        a * k
    }
}

#[inline(always)]
pub(crate) fn cmul_const(a: usize, k: usize) -> Result<usize, i32> {
    let v = cmul_const_raw(a, k);
    if v == usize::MAX {
        Err(FFI_ERR_INVALID_DIMENSIONS)
    } else {
        Ok(v)
    }
}

/// 범용 `usize × usize` 오버플로 검사 곱셈(sret 없는 레지스터 반환).
#[inline(never)]
fn cmul_raw(a: usize, b: usize) -> usize {
    match a.checked_mul(b) {
        Some(p) if p <= ((isize::MAX as usize) >> 4) => p,
        _ => usize::MAX,
    }
}

#[inline(always)]
pub(crate) fn cmul(a: usize, b: usize) -> Result<usize, i32> {
    let v = cmul_raw(a, b);
    if v == usize::MAX {
        Err(FFI_ERR_INVALID_DIMENSIONS)
    } else {
        Ok(v)
    }
}

#[inline]
pub(crate) unsafe fn ro<'a, T>(ptr: *const T, len: usize) -> &'a [T] {
    if len == 0 {
        &[]
    } else {
        unsafe { core::slice::from_raw_parts(ptr, len) }
    }
}

#[inline]
pub(crate) unsafe fn rw<'a, T>(ptr: *mut T, len: usize) -> &'a mut [T] {
    if len == 0 {
        &mut []
    } else {
        unsafe { core::slice::from_raw_parts_mut(ptr, len) }
    }
}

#[inline]
pub(crate) unsafe fn opt_ro<'a, T>(ptr: *const T, len: usize) -> Option<&'a [T]> {
    if ptr.is_null() || len == 0 {
        None
    } else {
        Some(unsafe { core::slice::from_raw_parts(ptr, len) })
    }
}

#[inline]
pub(crate) unsafe fn opt_rw<'a, T>(ptr: *mut T, len: usize) -> Option<&'a mut [T]> {
    if ptr.is_null() || len == 0 {
        None
    } else {
        Some(unsafe { core::slice::from_raw_parts_mut(ptr, len) })
    }
}

/// XPBD 거리 제약 3구간(`[structural, bend, seam]`) 개수를 검증·합산한다(단일 비인라인 구현).
#[inline(never)]
pub(crate) unsafe fn read_xpbd_dist_counts(
    dist_counts_ptr: *const u32,
    out_counts: &mut [usize; 3],
    out_reg: &mut RawReg,
) -> Result<usize, i32> {
    let dist_counts_len = if dist_counts_ptr.is_null() { 0 } else { 3 };
    let reg = reg_r(dist_counts_ptr, dist_counts_len);
    *out_reg = reg;
    if dist_counts_len == 3 {
        check_regions(&[reg])?;
        // SAFETY: `check_regions(&[reg])`로 비-null·정렬·선형 메모리 경계를 검증했다.
        let c = unsafe { ro(dist_counts_ptr, 3) };
        *out_counts = [c[0] as usize, c[1] as usize, c[2] as usize];
    } else {
        *out_counts = [0, 0, 0];
    }
    out_counts[0]
        .checked_add(out_counts[1])
        .and_then(|v| v.checked_add(out_counts[2]))
        .ok_or(FFI_ERR_INVALID_DIMENSIONS)
}

/// 3D 커널 ABI 버전(`1`) · 기능 비트마스크(`0x1F`) · 포인터 비트폭(`64`/`32`) · 할당/슬랩 FFI.
#[no_mangle]
pub extern "C" fn wasm_scene3d_kernels_abi_version() -> u32 {
    SCENE3D_KERNELS_ABI_VERSION
}
#[no_mangle]
pub extern "C" fn wasm_scene3d_kernels_capabilities() -> u32 {
    SCENE3D_KERNELS_CAPABILITIES
}
#[no_mangle]
pub extern "C" fn wasm_pointer_width_bits() -> u32 {
    usize::BITS
}
#[no_mangle]
pub extern "C" fn wasm_alloc(bytes: usize, align: usize) -> *mut u8 {
    alloc_linear_buffer(bytes, align, false)
}
/// # Safety
/// `ptr`은 동일 `(bytes, align)`으로 `wasm_alloc`이 반환한 포인터이거나 null이어야 한다.
#[no_mangle]
pub unsafe extern "C" fn wasm_free(ptr: *mut u8, bytes: usize, align: usize) {
    unsafe { free_linear_buffer(ptr, bytes, align) };
}
/// # Safety
/// null 확인 후 사용하며 `wasm_reset_slab_arena` 이후에는 역참조하지 않는다.
#[no_mangle]
pub unsafe extern "C" fn wasm_alloc_slab(byte_len: u32, align: u32) -> *mut u8 {
    SLAB.lock().alloc(byte_len as usize, align as usize)
}
#[no_mangle]
pub extern "C" fn wasm_reset_slab_arena() -> u32 {
    SLAB.lock().reset()
}
#[no_mangle]
pub extern "C" fn wasm_slab_arena_used_bytes() -> u32 {
    SLAB.lock().used_bytes().min(u32::MAX as usize) as u32
}
