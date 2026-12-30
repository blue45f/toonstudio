import type { FastKernelsExtRuntime } from "./wasm64-fast-kernels-ext-loader";
import type { StudioWasm64ExtendedSuiteRuntime } from "./wasm64-extended-suite-types";
import type {
  WetMixWasmRuntime,
  WetMixWasmSession,
  WetMixWasmSessionMode,
} from "./wasm64-wet-mix-bridge";

export interface WetMixWasmCachedSlot {
  readonly runtime: WetMixWasmRuntime;
  readonly createSession: (
    width: number,
    height: number,
    mode?: WetMixWasmSessionMode,
  ) => WetMixWasmSession | null;
}

let cachedFastKernelsExtRuntimeSlot: FastKernelsExtRuntime | null = null;
let cachedExtendedSuiteRuntimeSlot: StudioWasm64ExtendedSuiteRuntime | null = null;
let cachedWetMixRuntimeSlot: WetMixWasmCachedSlot | null = null;
let prewarmFastKernelsInFlight = false;
let prewarmWetMixInFlight = false;
const fastKernelsDisposeHooks = new WeakMap<object, Set<() => void>>();

export function onFastKernelsRawExportsDisposed(raw: object, hook: () => void): void {
  let hooks = fastKernelsDisposeHooks.get(raw);
  if (!hooks) {
    hooks = new Set();
    fastKernelsDisposeHooks.set(raw, hooks);
  }
  hooks.add(hook);
}

export function notifyFastKernelsRawExportsDisposed(raw: object): void {
  const hooks = fastKernelsDisposeHooks.get(raw);
  if (!hooks) return;
  fastKernelsDisposeHooks.delete(raw);
  for (const hook of hooks) {
    try {
      hook();
    } catch {
      /* ignore teardown listener errors */
    }
  }
}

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

export function getCachedWetMixRuntimeSlot(): WetMixWasmCachedSlot | null {
  return cachedWetMixRuntimeSlot;
}

export function setCachedWetMixRuntimeSlot(slot: WetMixWasmCachedSlot | null): void {
  cachedWetMixRuntimeSlot = slot;
  if (!slot) prewarmWetMixInFlight = false;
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

/**
 * 초기 진입 그래프를 키우지 않고 동적 import로 `studio-wasm64-wet-mix`만 지연 예열한다.
 */
export function requestWetMixWasmPrewarmAsync(): void {
  if (cachedWetMixRuntimeSlot || prewarmWetMixInFlight) return;
  const hasHttp =
    typeof fetch === "function"
    && typeof location !== "undefined"
    && (location.protocol === "http:" || location.protocol === "https:");
  if (!hasHttp) return;
  prewarmWetMixInFlight = true;
  void import("./wasm64-wet-mix-bridge")
    .then((mod) => mod.loadWetMixWasmRuntime())
    .catch(() => {
      prewarmWetMixInFlight = false;
    });
}
