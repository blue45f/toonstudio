/**
 * 정직한 런타임 하드웨어 가속 텔레메트리 탐색기.
 *
 * 브라우저 환경에서 실제로 사용 가능한 API(WebGPU, WGSL Compute/FSR, WebNN, WASM SIMD128,
 * WASM64 Memory64)만 검증해 노출하며, 브라우저가 직접 접근할 수 없는 CUDA·DLSS·TensorRT 등은
 * 절대 위장하지 않고 `"Desktop Native Bridge Required"`로 명확히 표기한다.
 */

export const STUDIO_NATIVE_ONLY_ACCELERATION_LABEL = "Desktop Native Bridge Required" as const;

export type StudioHardwareWebGpuStatus = "active" | "available" | "canvas2d-fallback" | "unavailable";
export type StudioHardwareWgslComputeStatus = "active" | "cpu-fallback";
export type StudioHardwareWgslFsrStatus = "active" | "cpu-rcas-fallback";
export type StudioHardwareWebNnStatus = "available" | "unavailable";

export interface StudioHardwareCapabilityTelemetry {
  readonly webgpu: StudioHardwareWebGpuStatus;
  readonly wgslCompute: StudioHardwareWgslComputeStatus;
  readonly wgslFsr: StudioHardwareWgslFsrStatus;
  readonly wgslMediaCoverage: readonly string[];
  readonly webnn: StudioHardwareWebNnStatus;
  readonly wasmSimd128: boolean;
  readonly wasm64Memory64: boolean;
  readonly nativeBridgeRequired: Readonly<{
    readonly cuda: typeof STUDIO_NATIVE_ONLY_ACCELERATION_LABEL;
    readonly dlss: typeof STUDIO_NATIVE_ONLY_ACCELERATION_LABEL;
    readonly tensorrt: typeof STUDIO_NATIVE_ONLY_ACCELERATION_LABEL;
    readonly browserSupported: false;
  }>;
}

// 최소 유효 WASM SIMD128 (v128.const) 및 Memory64 (memory i64) 검증 바이트코드
const WASM_SIMD128_PROBE = new Uint8Array([
  0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
  0x01, 0x05, 0x01, 0x60, 0x00, 0x01, 0x7b,
  0x03, 0x02, 0x01, 0x00,
  0x0a, 0x16, 0x01, 0x14, 0x00, 0xfd, 0x0c,
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x0b,
]);
const WASM_MEMORY64_PROBE = new Uint8Array([
  0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
  0x05, 0x03, 0x01, 0x04, 0x00,
]);

let cachedWasmSimd128: boolean | null = null;
let cachedWasm64Memory64: boolean | null = null;

function validateWasmModule(bytes: Uint8Array): boolean {
  try {
    return typeof WebAssembly === "object" && typeof WebAssembly.validate === "function"
      ? WebAssembly.validate(bytes as BufferSource)
      : false;
  } catch {
    return false;
  }
}

export function probeWasmSimd128Support(): boolean {
  if (cachedWasmSimd128 === null) {
    cachedWasmSimd128 = validateWasmModule(WASM_SIMD128_PROBE);
  }
  return cachedWasmSimd128;
}

export function probeWasm64Memory64Support(): boolean {
  if (cachedWasm64Memory64 === null) {
    cachedWasm64Memory64 = validateWasmModule(WASM_MEMORY64_PROBE);
  }
  return cachedWasm64Memory64;
}

export interface ProbeStudioHardwareCapabilitiesInput {
  readonly activeBackend?: "webgpu" | "canvas2d" | null;
  readonly wgslComputeReady?: boolean;
  readonly wgslFsrReady?: boolean;
  readonly wgslMediaCoverage?: readonly string[];
  readonly navigatorOverride?: {
    readonly gpu?: unknown;
    readonly ml?: { readonly createContext?: unknown } | unknown;
  };
}

export function probeStudioHardwareCapabilities(
  input: ProbeStudioHardwareCapabilitiesInput = {},
): StudioHardwareCapabilityTelemetry {
  const nav = input.navigatorOverride ?? (typeof navigator !== "undefined" ? navigator : undefined);
  const hasWebGpuApi = Boolean(nav && "gpu" in nav && (nav as { gpu?: unknown }).gpu);
  const ml = nav && "ml" in nav ? (nav as { ml?: unknown }).ml : undefined;
  const hasWebNnApi = Boolean(
    ml && typeof ml === "object" && typeof (ml as { createContext?: unknown }).createContext === "function",
  );

  let webgpu: StudioHardwareWebGpuStatus;
  if (input.activeBackend === "webgpu") {
    webgpu = "active";
  } else if (input.activeBackend === "canvas2d") {
    webgpu = "canvas2d-fallback";
  } else {
    webgpu = hasWebGpuApi ? "available" : "unavailable";
  }

  const gpuActive = input.activeBackend === "webgpu";
  const wgslCompute: StudioHardwareWgslComputeStatus =
    (input.wgslComputeReady ?? gpuActive) && gpuActive ? "active" : "cpu-fallback";
  const wgslFsr: StudioHardwareWgslFsrStatus =
    (input.wgslFsrReady ?? gpuActive) && gpuActive ? "active" : "cpu-rcas-fallback";

  return Object.freeze({
    webgpu,
    wgslCompute,
    wgslFsr,
    wgslMediaCoverage: Object.freeze([...(input.wgslMediaCoverage ?? ["fluid", "oil", "crayon", "pencil"])]),
    webnn: hasWebNnApi ? "available" : "unavailable",
    wasmSimd128: probeWasmSimd128Support(),
    wasm64Memory64: probeWasm64Memory64Support(),
    nativeBridgeRequired: Object.freeze({
      cuda: STUDIO_NATIVE_ONLY_ACCELERATION_LABEL,
      dlss: STUDIO_NATIVE_ONLY_ACCELERATION_LABEL,
      tensorrt: STUDIO_NATIVE_ONLY_ACCELERATION_LABEL,
      browserSupported: false as const,
    }),
  });
}

export function buildStudioHardwareTelemetryDataAttributes(
  telemetry: StudioHardwareCapabilityTelemetry,
): Readonly<Record<string, string>> {
  return {
    "data-studio-hw-webgpu": telemetry.webgpu,
    "data-studio-hw-wgsl-compute": telemetry.wgslCompute,
    "data-studio-hw-wgsl-fsr": telemetry.wgslFsr,
    "data-studio-hw-wgsl-media-coverage": telemetry.wgslMediaCoverage.join(","),
    "data-studio-hw-webnn": telemetry.webnn,
    "data-studio-hw-wasm-simd128": telemetry.wasmSimd128 ? "supported" : "unavailable",
    "data-studio-hw-wasm64-memory64": telemetry.wasm64Memory64 ? "supported" : "unavailable",
    "data-studio-hw-native-cuda-dlss-tensorrt": STUDIO_NATIVE_ONLY_ACCELERATION_LABEL,
  };
}
