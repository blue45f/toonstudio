/** Load the standard WebGPU entry with its matching, same-origin WASM/glue pair. */
export async function loadStudioOnnxWebgpuRuntime() {
  const [ort, wasm, mjs] = await Promise.all([
    import("onnxruntime-web/webgpu"),
    import("onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url"),
    import("onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url"),
  ]);

  // This entry uses Asyncify in ORT 1.31. JSEP can run WASM sessions but
  // does not provide the webgpuInit export expected by this GPU entry.
  // The matched pair still supports the standard CPU/WASM execution provider.
  ort.env.wasm.wasmPaths = { wasm: wasm.default, mjs: mjs.default };
  return ort;
}
