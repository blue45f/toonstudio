use studio_wasm_ffi_core::WasmFreeListAllocator;

#[global_allocator]
static GLOBAL_ALLOCATOR: WasmFreeListAllocator = WasmFreeListAllocator::new();

#[panic_handler]
fn wasm_panic_handler(_info: &core::panic::PanicInfo<'_>) -> ! {
    studio_wasm_ffi_core::linear_memory::trap()
}
