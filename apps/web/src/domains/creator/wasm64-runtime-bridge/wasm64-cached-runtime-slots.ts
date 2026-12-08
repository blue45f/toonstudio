import type { FastKernelsExtRuntime } from "./wasm64-fast-kernels-ext-loader";
import type { StudioWasm64ExtendedSuiteRuntime } from "./wasm64-extended-suite-types";

let cachedFastKernelsExtRuntimeSlot: FastKernelsExtRuntime | null = null;
let cachedExtendedSuiteRuntimeSlot: StudioWasm64ExtendedSuiteRuntime | null = null;
let prewarmFastKernelsInFlight = false;

export function getCachedFastKernelsExtRuntimeSlot(): FastKernelsExtRuntime | null {
  return cachedFastKernelsExtRuntimeSlot;
}

export function setCachedFastKernelsExtRuntimeSlot(runtime: FastKernelsExtRuntime | null): void {
  cachedFastKernelsExtRuntimeSlot = runtime;
  if (!runtime) prewarmFastKernelsInFlight = false;
}

export function getCachedExtendedSuiteRuntimeSlot(): StudioWasm64ExtendedSuiteRuntime | null {
  return cachedExtendedSuiteRuntimeSlot;
}

export function setCachedExtendedSuiteRuntimeSlot(
  runtime: StudioWasm64ExtendedSuiteRuntime | null,
): void {
  cachedExtendedSuiteRuntimeSlot = runtime;
}

/**
 * 초기 진입 그래프(`check-studio-eager-graph`)를 키우지 않고 동적 import로 고속 커널만 지연 예열한다.
 */
export function requestFastKernelsPrewarmAsync(): void {
  if (cachedFastKernelsExtRuntimeSlot || prewarmFastKernelsInFlight) return;
  const hasHttp =
    typeof fetch === "function"
    && typeof location !== "undefined"
    && (location.protocol === "http:" || location.protocol === "https:");
  if (!hasHttp) return;
  prewarmFastKernelsInFlight = true;
  void import("./wasm64-fast-kernels-ext-loader")
    .then((mod) => mod.triggerFastKernelsBrowserPrewarm())
    .catch(() => {
      prewarmFastKernelsInFlight = false;
    });
}
