import {
  probeWasmCpuCapabilities,
  probeWebGpuCapabilities,
  probeWebNnCapabilities,
  type StudioHardwareAcceleratorProbeDeps,
} from "../../toon-silicon-runtime/studio-hardware-accelerator-probe";
import { buildSessionOptionsForProvider } from "../../toon-silicon-runtime/studio-onnx-session-cascade";

import type { InferenceSession } from "onnxruntime-web";

export type BrowserAccelerator = "webnn-npu" | "webgpu" | "webgl2" | "wasm-simd" | "cpu";
export interface BrowserProbe extends StudioHardwareAcceleratorProbeDeps {
  readonly hasWebGl2?: () => boolean;
}

function hasWebGl2(): boolean {
  const canvas = typeof OffscreenCanvas === "function" ? new OffscreenCanvas(1, 1)
    : typeof document !== "undefined" ? document.createElement("canvas") : null;
  const gl = canvas?.getContext("webgl2");
  if (!gl) return false;
  try {
    return !gl.isContextLost();
  } finally {
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
}

/** 모델 세션 초기화에만 폴백한다. 획 실행·저장 중에는 백엔드를 바꾸지 않는다. */
export async function openBrowserAccelerator<T>(
  open: (backend: BrowserAccelerator) => Promise<T>,
  deps: BrowserProbe = {},
  signal?: AbortSignal,
): Promise<{ backend: BrowserAccelerator; session: T }> {
  const probes: readonly [BrowserAccelerator, () => Promise<boolean> | boolean][] = [
    ["webnn-npu", async () => (await probeWebNnCapabilities(deps)).npuAvailable],
    ["webgpu", async () => (await probeWebGpuCapabilities(deps)).available],
    ["webgl2", deps.hasWebGl2 ?? hasWebGl2],
    ["wasm-simd", () => probeWasmCpuCapabilities(deps).simd128],
  ];
  for (const [backend, available] of probes) {
    signal?.throwIfAborted();
    try {
      if (!await available()) continue;
      signal?.throwIfAborted();
      return { backend, session: await open(backend) };
    } catch (error) {
      signal?.throwIfAborted();
      if (error instanceof Error && (error.name === "AbortError" || error.message.includes("schema-mismatch"))) {
        throw error;
      }
      // API 노출만으로는 지원 여부를 알 수 없다. 권한 거부·지원하지 않는 연산은 다음 후보로 넘긴다.
    }
  }
  signal?.throwIfAborted();
  return { backend: "cpu", session: await open("cpu") };
}

/** ORT 번들은 모델 소유자가 지연 로드한다. WebGL과 스칼라 구현은 독립 실행기다. */
export function openBrowserInference<T>(options: {
  createSession(options: InferenceSession.SessionOptions): Promise<T>;
  cpu(): Promise<T>;
  probe?: BrowserProbe;
  signal?: AbortSignal;
}) {
  return openBrowserAccelerator((backend) => {
    if (backend === "cpu") return options.cpu();
    if (backend === "webgl2") return options.createSession({ executionProviders: ["webgl"] });
    return options.createSession(buildSessionOptionsForProvider(backend === "wasm-simd" ? "wasm" : backend));
  }, options.probe, options.signal);
}
