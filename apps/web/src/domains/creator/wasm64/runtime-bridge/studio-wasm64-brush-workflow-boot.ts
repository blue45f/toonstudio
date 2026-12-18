/**
 * `/wasm/studio-wasm64-workflow-kernels-memory64.wasm` 제로카피 스트리밍(`WebAssembly.instantiateStreaming`) 부트 및
 * `@toonstudio/studio-brush-platform` 전역 `StudioBrushWorkflowWasm64Bridge` 공유 메모리 장착기.
 *
 * - 이미 `workflow-kernels-wasm64-loader`가 로드한 인스턴스가 있으면 `rawExports`를 재사용해 중복 `WebAssembly.Memory` 할당을 방지한다.
 * - `application/wasm` HTTP 응답에서는 `WebAssembly.instantiateStreaming`으로 다운로드와 JIT 컴파일을 파이프라이닝하고,
 *   `memory64` 미지원 엔진에서는 `/wasm/studio-wasm64-workflow-kernels.wasm`(`wasm32`)로 자동 폴백한다.
 */

import {
  createStudioBrushWorkflowWasm64FromBytes,
  createStudioBrushWorkflowWasm64FromExports,
  getStudioBrushWorkflowWasm64,
  registerStudioBrushWorkflowWasm64,
  type StudioBrushWorkflowWasm64Bridge,
} from "@toonstudio/studio-brush-platform";

import {
  createWorkflowKernelsDualPointerAdapter,
  createWorkflowKernelsFromBytes,
  detectWasmMemory64Support,
  getRegisteredWorkflowKernelsRuntime,
  registerWorkflowKernelsRuntime,
  STUDIO_WASM64_WORKFLOW_KERNELS_MEMORY64_URL,
  STUDIO_WASM64_WORKFLOW_KERNELS_URL,
} from "./workflow-kernels-wasm64-loader";

export interface BootStudioBrushWorkflowWasm64Options {
  readonly fetchFn?: typeof fetch;
  readonly preferMemory64?: boolean;
  readonly validateFn?: (bytes: Uint8Array) => boolean;
  readonly wasm64Url?: string;
  readonly wasm32Url?: string;
}

export interface StudioBrushWorkflowWasm64BootReceipt {
  readonly active: boolean;
  readonly addressBits: 64 | 32 | 0;
  readonly memory64Active: boolean;
  readonly streamingUsed: boolean;
  readonly resolvedUrl: string | null;
}

let ownedBridge: StudioBrushWorkflowWasm64Bridge | null = null;
let inflightBoot: Promise<StudioBrushWorkflowWasm64BootReceipt> | null = null;
let lastBootReceipt: StudioBrushWorkflowWasm64BootReceipt = Object.freeze({
  active: false,
  addressBits: 0,
  memory64Active: false,
  streamingUsed: false,
  resolvedUrl: null,
});

function attachBridgeFromExports(
  exportsObj: WebAssembly.Exports,
  resolvedUrl: string | null,
  streamingUsed: boolean,
): StudioBrushWorkflowWasm64BootReceipt {
  ownedBridge?.dispose();
  ownedBridge = createStudioBrushWorkflowWasm64FromExports(exportsObj, {
    autoRegister: true,
  });
  lastBootReceipt = Object.freeze({
    active: true,
    addressBits: ownedBridge.addressBits,
    memory64Active: ownedBridge.memory64Active,
    streamingUsed,
    resolvedUrl,
  });
  return lastBootReceipt;
}

async function tryInstantiateUrl(
  url: string,
  expectMemory64: boolean,
  fetchFn: typeof fetch,
): Promise<StudioBrushWorkflowWasm64BootReceipt> {
  const response = await fetchFn(url);
  if (!response.ok) {
    throw new Error(`WASM64 브러시 커널 로드 실패(${String(response.status)}): ${url}`);
  }
  const contentType = response.headers.get("content-type") ?? "";
  if (
    typeof WebAssembly.instantiateStreaming === "function" &&
    contentType.toLowerCase().includes("application/wasm")
  ) {
    try {
      const { instance } = await WebAssembly.instantiateStreaming(response.clone(), {});
      const dual = createWorkflowKernelsDualPointerAdapter(instance.exports, expectMemory64);
      if (dual.addressBits === (expectMemory64 ? 64 : 32)) {
        // 바이트 사본이 있으면 workflow-kernels 슬롯도 동일 바이너리로 동기화
        if (!getRegisteredWorkflowKernelsRuntime()) {
          const bytes = new Uint8Array(await response.arrayBuffer());
          await createWorkflowKernelsFromBytes(bytes, {
            expectMemory64,
            resolvedUrl: url,
            registerCache: true,
          }).catch(() => undefined);
        }
        return attachBridgeFromExports(instance.exports, url, true);
      }
    } catch {
      // 스트리밍 인스턴스화 실패 시 아래 ArrayBuffer 경로로 폴백
    }
  }

  const bytes = new Uint8Array(await response.arrayBuffer());
  const wfRuntime = await createWorkflowKernelsFromBytes(bytes, {
    expectMemory64,
    resolvedUrl: url,
    registerCache: true,
  });
  const rawExports = wfRuntime.getDualPointerAdapter()?.rawExports;
  if (!rawExports) {
    throw new Error("workflow-kernels rawExports를 추출하지 못했어요");
  }
  return attachBridgeFromExports(rawExports, url, false);
}

/**
 * 단일 비행(Single-Flight)으로 `studio-wasm64-workflow-kernels-memory64.wasm`을 스트리밍 로드하고
 * `@toonstudio/studio-brush-platform` 전역 브러시 핫패스(`1-Euro C2 원심` + `TSH1 ZigZag-LEB128`)에 장착한다.
 */
export async function ensureStudioBrushWorkflowWasm64Booted(
  options: BootStudioBrushWorkflowWasm64Options = {},
): Promise<StudioBrushWorkflowWasm64BootReceipt> {
  const existing = getStudioBrushWorkflowWasm64();
  const hasCustomOptions =
    options.fetchFn !== undefined ||
    options.validateFn !== undefined ||
    options.wasm64Url !== undefined ||
    options.wasm32Url !== undefined;

  if (existing && !hasCustomOptions) {
    return lastBootReceipt.active
      ? lastBootReceipt
      : Object.freeze({
          active: true,
          addressBits: existing.addressBits,
          memory64Active: existing.memory64Active,
          streamingUsed: false,
          resolvedUrl: null,
        });
  }

  const existingWf = getRegisteredWorkflowKernelsRuntime();
  const existingExports = existingWf?.getDualPointerAdapter()?.rawExports;
  if (existingExports && !hasCustomOptions) {
    return attachBridgeFromExports(
      existingExports,
      existingWf?.getMetadata().resolvedUrl ?? null,
      false,
    );
  }

  if (!hasCustomOptions && inflightBoot) {
    return inflightBoot;
  }

  const fetchFn = options.fetchFn ?? (typeof fetch === "function" ? fetch : null);
  if (!fetchFn) {
    return lastBootReceipt;
  }

  const wasm64Url = options.wasm64Url ?? STUDIO_WASM64_WORKFLOW_KERNELS_MEMORY64_URL;
  const wasm32Url = options.wasm32Url ?? STUDIO_WASM64_WORKFLOW_KERNELS_URL;
  const preferMem64 = options.preferMemory64 !== false;

  const task = (async (): Promise<StudioBrushWorkflowWasm64BootReceipt> => {
    if (preferMem64 && detectWasmMemory64Support(options.validateFn)) {
      try {
        return await tryInstantiateUrl(wasm64Url, true, fetchFn);
      } catch {
        // memory64 실패 시 wasm32로 즉시 폴백
      }
    }
    try {
      return await tryInstantiateUrl(wasm32Url, false, fetchFn);
    } catch {
      return Object.freeze({
        active: false,
        addressBits: 0,
        memory64Active: false,
        streamingUsed: false,
        resolvedUrl: null,
      });
    }
  })().finally(() => {
    if (inflightBoot === task) inflightBoot = null;
  });

  if (!hasCustomOptions) inflightBoot = task;
  return task;
}

export async function attachStudioBrushWorkflowWasm64FromBytes(
  wasmBytes: Uint8Array | ArrayBuffer,
  resolvedUrl: string | null = STUDIO_WASM64_WORKFLOW_KERNELS_MEMORY64_URL,
): Promise<StudioBrushWorkflowWasm64BootReceipt> {
  ownedBridge?.dispose();
  ownedBridge = await createStudioBrushWorkflowWasm64FromBytes(wasmBytes, {
    autoRegister: true,
  });
  lastBootReceipt = Object.freeze({
    active: true,
    addressBits: ownedBridge.addressBits,
    memory64Active: ownedBridge.memory64Active,
    streamingUsed: false,
    resolvedUrl,
  });
  return lastBootReceipt;
}

export function resetStudioBrushWorkflowWasm64BootForTests(): void {
  ownedBridge?.dispose();
  ownedBridge = null;
  inflightBoot = null;
  registerStudioBrushWorkflowWasm64(null);
  registerWorkflowKernelsRuntime(null);
  lastBootReceipt = Object.freeze({
    active: false,
    addressBits: 0,
    memory64Active: false,
    streamingUsed: false,
    resolvedUrl: null,
  });
}
