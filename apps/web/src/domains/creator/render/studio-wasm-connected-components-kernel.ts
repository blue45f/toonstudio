import {
  createStudioWasmMemoryRuntime,
  STUDIO_WASM_PAGE_BYTES,
  type StudioWasmAddressType,
  type StudioWasmByteViewFailureReason,
  type StudioWasmMemoryGrowFailureReason,
  type StudioWasmLinearMemoryRuntime,
} from "../wasm64/core-runtime/studio-wasm64-memory-governor";
import {
  STUDIO_WASM_COMPONENT_SCAN_WINDOW_BYTES,
  STUDIO_WASM_COMPONENT_SCAN_RESULT_BYTES,
  STUDIO_WASM_COMPONENT_SCAN_INPUT_OFFSET,
  type StudioBinaryMaskScan,
  type StudioBinaryMaskScanInput,
  type StudioValidatedMaskDimensions,
  type StudioBinaryMaskValidationFailureReason,
  type StudioBinaryMaskJsScanResult,
  validateDimensions,
  validateMaskInput,
  scanStudioBinaryMaskJs,
  buildStudioWasmConnectedComponentsModule,
} from "./studio-wasm-connected-components-binary";

export {
  STUDIO_WASM_COMPONENT_SCAN_WINDOW_BYTES,
  STUDIO_WASM_COMPONENT_SCAN_RESULT_BYTES,
  STUDIO_WASM_COMPONENT_SCAN_INPUT_OFFSET,
  STUDIO_WASM_COMPONENT_SCAN_MAX_INPUT_BYTES,
  scanStudioBinaryMaskJs,
  buildStudioWasmConnectedComponentsModule,
} from "./studio-wasm-connected-components-binary";
export type {
  StudioBinaryMaskBounds,
  StudioBinaryMaskScan,
  StudioBinaryMaskScanInput,
  StudioBinaryMaskValidationFailureReason,
  StudioBinaryMaskJsScanResult,
} from "./studio-wasm-connected-components-binary";

type StudioWasmMaskScanExport = (
  inputPointer: number | bigint,
  width: number | bigint,
  height: number | bigint,
  stride: number | bigint,
  resultPointer: number | bigint,
) => number;

export type StudioWasmConnectedComponentsKernelCreationFailureReason =
  | "webassembly-unavailable"
  | "module-validation-failed"
  | "module-instantiation-failed"
  | "scan-export-missing";

export type StudioWasmConnectedComponentsKernelCreationResult =
  | {
      readonly ok: true;
      readonly kernel: StudioWasmConnectedComponentsKernel;
    }
  | {
      readonly ok: false;
      readonly reason: StudioWasmConnectedComponentsKernelCreationFailureReason;
      readonly cause?: unknown;
    };

export type StudioWasmConnectedComponentsRunFailureReason =
  | StudioBinaryMaskValidationFailureReason
  | "invalid-resident-offset"
  | "output-overlaps-input"
  | "range-outside-resident-memory"
  | "stale-generation"
  | "memory-grow-failed"
  | "view-creation-failed"
  | "kernel-run-failed"
  | "malformed-kernel-output";

export type StudioWasmConnectedComponentsRunResult =
  | {
      readonly ok: true;
      readonly backend: "wasm64" | "wasm32";
      readonly scan: StudioBinaryMaskScan;
      readonly spanBytes: number;
      readonly generation: number;
    }
  | {
      readonly ok: false;
      readonly reason: StudioWasmConnectedComponentsRunFailureReason;
      readonly growReason?: StudioWasmMemoryGrowFailureReason;
      readonly viewReason?: StudioWasmByteViewFailureReason;
      readonly cause?: unknown;
    };

function parseKernelOutputFromView(
  output: DataView,
  dimensions: StudioValidatedMaskDimensions,
): StudioBinaryMaskScan | null {
  const foregroundPixelCount = output.getBigUint64(0, true);
  const rowRunCount = output.getBigUint64(8, true);
  const found = output.getUint32(32, true);
  if (
    found > 1
    || foregroundPixelCount > dimensions.pixelCount
    || rowRunCount > foregroundPixelCount
    || (foregroundPixelCount === BigInt(0)) !== (found === 0)
  ) {
    return null;
  }
  if (found === 0) {
    return {
      foregroundPixelCount,
      rowRunCount,
      bounds: null,
    };
  }

  const minX = output.getUint32(16, true);
  const minY = output.getUint32(20, true);
  const maxXExclusive = output.getUint32(24, true);
  const maxYExclusive = output.getUint32(28, true);
  if (
    minX >= maxXExclusive
    || minY >= maxYExclusive
    || maxXExclusive > dimensions.width
    || maxYExclusive > dimensions.height
  ) {
    return null;
  }
  return {
    foregroundPixelCount,
    rowRunCount,
    bounds: {
      minX,
      minY,
      maxXExclusive,
      maxYExclusive,
      width: maxXExclusive - minX,
      height: maxYExclusive - minY,
    },
  };
}

export interface StudioWasmResidentMaskScanRequest {
  readonly residentByteOffset: bigint;
  readonly width: number;
  readonly height: number;
  readonly stride?: number;
  /**
   * Required token obtained after the caller materialized the resident window.
   * A grow or external imported-memory mutation invalidates the request.
   */
  readonly expectedGeneration: number;
}

export class StudioWasmConnectedComponentsKernel {
  public readonly runtime: StudioWasmLinearMemoryRuntime;
  private readonly scanExport: StudioWasmMaskScanExport;
  private cachedOutputView: { buffer: ArrayBufferLike; offset: number; view: DataView } | null = null;

  public constructor(input: {
    readonly runtime: StudioWasmLinearMemoryRuntime;
    readonly scanExport: StudioWasmMaskScanExport;
  }) {
    this.runtime = input.runtime;
    this.scanExport = input.scanExport;
  }

  public scanResident(
    request: StudioWasmResidentMaskScanRequest,
  ): StudioWasmConnectedComponentsRunResult {
    const dimensions = validateDimensions(
      request.width,
      request.height,
      request.stride,
    );
    if (typeof dimensions === "string") {
      return { ok: false, reason: dimensions };
    }
    if (
      request.residentByteOffset < BigInt(0)
      || request.residentByteOffset > BigInt(Number.MAX_SAFE_INTEGER)
    ) {
      return { ok: false, reason: "invalid-resident-offset" };
    }
    const residentEnd =
      request.residentByteOffset + BigInt(dimensions.spanBytes);
    if (
      request.residentByteOffset < STUDIO_WASM_COMPONENT_SCAN_INPUT_OFFSET
      && residentEnd > BigInt(0)
    ) {
      return { ok: false, reason: "output-overlaps-input" };
    }
    if (
      residentEnd > BigInt(STUDIO_WASM_COMPONENT_SCAN_WINDOW_BYTES)
    ) {
      return { ok: false, reason: "resident-window-exceeded" };
    }

    const generationBefore = this.runtime.generation;
    if (
      !Number.isSafeInteger(request.expectedGeneration)
      || request.expectedGeneration !== generationBefore
    ) {
      return { ok: false, reason: "stale-generation" };
    }
    if (residentEnd > this.runtime.currentByteLength) {
      return { ok: false, reason: "range-outside-resident-memory" };
    }
    if (this.runtime.generation !== generationBefore) {
      return { ok: false, reason: "stale-generation" };
    }

    const outputView = this.runtime.createByteView(
      BigInt(0),
      STUDIO_WASM_COMPONENT_SCAN_RESULT_BYTES,
    );
    if (!outputView.ok) {
      return {
        ok: false,
        reason: "view-creation-failed",
        viewReason: outputView.reason,
      };
    }
    if (
      outputView.generation !== generationBefore
      || this.runtime.generation !== generationBefore
    ) {
      return { ok: false, reason: "stale-generation" };
    }
    outputView.view.fill(0);

    const isI64 = this.runtime.addressType === "i64";
    let status: number;
    try {
      status = isI64
        ? this.scanExport(request.residentByteOffset, BigInt(dimensions.width), BigInt(dimensions.height), BigInt(dimensions.stride), BigInt(0))
        : this.scanExport(Number(request.residentByteOffset), dimensions.width, dimensions.height, dimensions.stride, 0);
    } catch (cause) {
      return { ok: false, reason: "kernel-run-failed", cause };
    }
    if (status !== 0) {
      return { ok: false, reason: "kernel-run-failed" };
    }
    if (this.runtime.generation !== generationBefore) {
      return { ok: false, reason: "stale-generation" };
    }

    const view = outputView.view;
    let outputDataView: DataView;
    if (this.cachedOutputView && this.cachedOutputView.buffer === view.buffer && this.cachedOutputView.offset === view.byteOffset) {
      outputDataView = this.cachedOutputView.view;
    } else {
      try {
        outputDataView = new DataView(view.buffer, view.byteOffset, STUDIO_WASM_COMPONENT_SCAN_RESULT_BYTES);
        this.cachedOutputView = { buffer: view.buffer, offset: view.byteOffset, view: outputDataView };
      } catch { return { ok: false, reason: "malformed-kernel-output" }; }
    }
    const scan = parseKernelOutputFromView(outputDataView, dimensions);
    if (!scan) return { ok: false, reason: "malformed-kernel-output" };
    return {
      ok: true,
      backend: isI64 ? "wasm64" : "wasm32",
      scan,
      spanBytes: dimensions.spanBytes,
      generation: generationBefore,
    };
  }

  public copyAndScan(
    input: StudioBinaryMaskScanInput,
  ): StudioWasmConnectedComponentsRunResult {
    const dimensions = validateMaskInput(input);
    if (typeof dimensions === "string") {
      return { ok: false, reason: dimensions };
    }
    const requiredByteLength =
      STUDIO_WASM_COMPONENT_SCAN_INPUT_OFFSET
      + BigInt(dimensions.spanBytes);
    if (
      requiredByteLength
      > BigInt(STUDIO_WASM_COMPONENT_SCAN_WINDOW_BYTES)
    ) {
      return { ok: false, reason: "resident-window-exceeded" };
    }

    const grow = this.runtime.growToFit(requiredByteLength);
    if (!grow.ok) {
      return {
        ok: false,
        reason: "memory-grow-failed",
        growReason: grow.reason,
      };
    }
    const generation = this.runtime.generation;
    const inputView = this.runtime.createByteView(
      STUDIO_WASM_COMPONENT_SCAN_INPUT_OFFSET,
      dimensions.spanBytes,
    );
    if (!inputView.ok) {
      return {
        ok: false,
        reason: "view-creation-failed",
        viewReason: inputView.reason,
      };
    }
    if (
      inputView.generation !== generation
      || this.runtime.generation !== generation
    ) {
      return { ok: false, reason: "stale-generation" };
    }
    inputView.view.set(input.mask.subarray(0, dimensions.spanBytes));
    return this.scanResident({
      residentByteOffset: STUDIO_WASM_COMPONENT_SCAN_INPUT_OFFSET,
      width: dimensions.width,
      height: dimensions.height,
      stride: dimensions.stride,
      expectedGeneration: generation,
    });
  }
}

const COMPILED_MASK_MODULES = new Map<StudioWasmAddressType, WebAssembly.Module>();

/** Instantiates the matching scan module against the runtime's imported memory. */
export function createStudioWasmConnectedComponentsKernel(
  runtime: StudioWasmLinearMemoryRuntime,
): StudioWasmConnectedComponentsKernelCreationResult {
  if (typeof WebAssembly !== "object") {
    return { ok: false, reason: "webassembly-unavailable" };
  }
  let module = COMPILED_MASK_MODULES.get(runtime.addressType);
  if (!module) {
    const bytes = buildStudioWasmConnectedComponentsModule(runtime.addressType);
    try {
      if (!WebAssembly.validate(bytes)) return { ok: false, reason: "module-validation-failed" };
    } catch (cause) {
      return { ok: false, reason: "module-validation-failed", cause };
    }
    try {
      module = new WebAssembly.Module(bytes);
      COMPILED_MASK_MODULES.set(runtime.addressType, module);
    } catch (cause) {
      return { ok: false, reason: "module-instantiation-failed", cause };
    }
  }
  let instance: WebAssembly.Instance;
  try {
    instance = new WebAssembly.Instance(module, { env: { memory: runtime.memory } });
  } catch (cause) {
    return { ok: false, reason: "module-instantiation-failed", cause };
  }
  const scanExport = instance.exports.scan;
  if (typeof scanExport !== "function") {
    return { ok: false, reason: "scan-export-missing" };
  }
  return {
    ok: true,
    kernel: new StudioWasmConnectedComponentsKernel({
      runtime,
      scanExport: scanExport as StudioWasmMaskScanExport,
    }),
  };
}

export interface StudioPersistentBinaryMaskScanner {
  scan(input: StudioBinaryMaskScanInput): StudioPersistentBinaryMaskScanResult;
}

export interface StudioPersistentBinaryMaskScannerOptions {
  /** One backend is selected before this scanner accepts its first input. */
  readonly backend: "js" | "wasm32" | "wasm64";
  /** Test seam for the selected Wasm backend; it never authorizes another backend. */
  readonly createKernel?: () => StudioWasmConnectedComponentsKernelCreationResult;
}

export type StudioPersistentBinaryMaskScanResult =
  | StudioBinaryMaskJsScanResult
  | {
      readonly ok: true;
      readonly backend: "wasm64" | "wasm32";
      readonly scan: StudioBinaryMaskScan;
      readonly spanBytes: number;
      readonly generation: number;
    }
  | {
      readonly ok: false;
      readonly reason:
        | StudioWasmConnectedComponentsKernelCreationFailureReason
        | StudioWasmConnectedComponentsRunFailureReason;
      readonly cause?: unknown;
    };

function createDefaultMaskScanner(
  addressType: StudioWasmAddressType,
): StudioWasmConnectedComponentsKernelCreationResult {
  const maximumPages =
    BigInt(STUDIO_WASM_COMPONENT_SCAN_WINDOW_BYTES)
    / STUDIO_WASM_PAGE_BYTES;
  const runtime = createStudioWasmMemoryRuntime({
    selectedMode: addressType,
    initialPages: BigInt(1),
    maximumPages,
  });
  if (!runtime.ok) {
    return {
      ok: false,
      reason:
        runtime.reason === "webassembly-unavailable"
          ? "webassembly-unavailable"
          : "module-instantiation-failed",
    };
  }
  return createStudioWasmConnectedComponentsKernel(runtime.runtime);
}

/**
 * Persistent, lazy, exact-backend scanner for one Worker epoch. Unsupported or
 * failed Wasm remains terminal for the selected backend; no JS/other-Wasm retry occurs.
 */
export function createStudioPersistentBinaryMaskScanner(
  options: StudioPersistentBinaryMaskScannerOptions,
): StudioPersistentBinaryMaskScanner {
  if (
    options.backend !== "js"
    && options.backend !== "wasm32"
    && options.backend !== "wasm64"
  ) {
    throw new TypeError("A supported connected-components backend must be selected explicitly");
  }
  const addressType: StudioWasmAddressType | null = options.backend === "wasm32"
    ? "i32"
    : options.backend === "wasm64"
      ? "i64"
      : null;
  const kernelFactory = options.createKernel
    ?? (addressType ? () => createDefaultMaskScanner(addressType) : undefined);
  let kernel: StudioWasmConnectedComponentsKernel | undefined;
  let terminalFailure: {
    readonly reason:
      | StudioWasmConnectedComponentsKernelCreationFailureReason
      | StudioWasmConnectedComponentsRunFailureReason;
    readonly cause?: unknown;
  } | null = null;

  return Object.freeze({
    scan(
      input: StudioBinaryMaskScanInput,
    ): StudioPersistentBinaryMaskScanResult {
      const dimensions = validateMaskInput(input);
      if (typeof dimensions === "string") {
        return { ok: false, reason: dimensions };
      }
      if (options.backend === "js") {
        return scanStudioBinaryMaskJs(input);
      }
      if (terminalFailure) return { ok: false, ...terminalFailure };
      if (!kernel) {
        let created: StudioWasmConnectedComponentsKernelCreationResult;
        try {
          created = kernelFactory!();
        } catch (cause) {
          terminalFailure = { reason: "kernel-run-failed", cause };
          return { ok: false, ...terminalFailure };
        }
        if (!created.ok) {
          terminalFailure = {
            reason: created.reason,
            ...(created.cause === undefined ? {} : { cause: created.cause }),
          };
          return { ok: false, ...terminalFailure };
        }
        if (created.kernel.runtime.addressType !== addressType) {
          terminalFailure = { reason: "kernel-run-failed" };
          return { ok: false, ...terminalFailure };
        }
        kernel = created.kernel;
      }
      const result = kernel.copyAndScan(input);
      if (!result.ok) {
        kernel = undefined;
        terminalFailure = {
          reason: result.reason,
          ...(result.cause === undefined ? {} : { cause: result.cause }),
        };
        return { ok: false, ...terminalFailure };
      }
      if (result.backend !== options.backend) {
        kernel = undefined;
        terminalFailure = { reason: "kernel-run-failed" };
        return { ok: false, ...terminalFailure };
      }
      return result;
    },
  });
}
