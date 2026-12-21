//! `wasm32` / `wasm64` 공용 `#![no_std]` 전역 할당기 및 패닉 핸들러.

#![cfg(target_family = "wasm")]

use studio_wasm_ffi_core::WasmFreeListAllocator;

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
