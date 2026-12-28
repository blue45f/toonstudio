import studioRevisionCompareWorkerBootstrapSource from "./studio-revision-compare.worker-bootstrap.ts?raw";
import {
  StudioRevisionCompareComplexityError,
  StudioRevisionCompareError,
  type StudioRevisionCompareComplexityLabelCode,
  type StudioRevisionCompareErrorCode,
} from "./workspace/revision-compare-error";
import {
  STUDIO_REVISION_COMPARE_MAX_PAGE_ID_LIST,
  STUDIO_REVISION_COMPARE_MAX_PAGE_LABELS,
  STUDIO_REVISION_COMPARE_MAX_REVISION,
  STUDIO_REVISION_COMPARE_MAX_WORKER_ERROR_MESSAGE,
  STUDIO_REVISION_COMPARE_MAX_WORKER_ERROR_NAME,
  STUDIO_REVISION_COMPARE_WORKER_VERSION,
  isPlainRecord,
  isRevision,
  parseWorkerResponse,
  type StudioRevisionCompareWorkerFailure,
  type StudioRevisionCompareWorkerRequest,
  type StudioRevisionCompareWorkerResponse,
  type StudioRevisionCompareWorkerSuccess,
} from "./workspace/revision-compare-worker-validation";
import studioRevisionCompareWorkerRuntimeUrl from "./workspace/revision-compare.worker.ts?worker&url";
import {
  buildStudioServerRevisionComparison,
  type StudioServerRevisionComparison,
  type StudioServerRevisionComparisonInput,
} from "./workspace/server-revision-comparison";

import { projectRevisionComparisonValue } from "@/shared/lib/revision-comparison-projection";

const STUDIO_REVISION_COMPARE_RUNTIME_MODULE_URL_TOKEN =
  "__TOONSPECTRUM_REVISION_COMPARE_RUNTIME_MODULE_URL__";
const STUDIO_REVISION_COMPARE_BOOTSTRAP_READY_TYPE =
  "studio-revision-compare/bootstrap-ready";
export const STUDIO_REVISION_COMPARE_DIRECT_MAX_ELEMENTS = 50_000;
/** Shared clone/compute ceiling used even when a module Worker is available. */
export const STUDIO_REVISION_COMPARE_MAX_ELEMENTS = 250_000;
export const STUDIO_REVISION_COMPARE_MAX_NODES = 2_000_000;
export const STUDIO_REVISION_COMPARE_MAX_ARRAY_ITEMS = 500_000;
export const STUDIO_REVISION_COMPARE_MAX_OBJECT_KEYS = 2_000_000;
export const STUDIO_REVISION_COMPARE_MAX_KEYS_PER_OBJECT = 4_096;
export const STUDIO_REVISION_COMPARE_MAX_DEPTH = 64;
/** One server payload is capped at 15 MiB; three compare inputs get a bounded aggregate budget. */
export const STUDIO_REVISION_COMPARE_MAX_STRING_CODE_UNITS = 48 * 1024 * 1024;
export const STUDIO_REVISION_COMPARE_MAX_INDIVIDUAL_STRING_CODE_UNITS = 16 * 1024 * 1024;
export {
  STUDIO_REVISION_COMPARE_MAX_PAGE_ID_LIST,
  STUDIO_REVISION_COMPARE_MAX_PAGE_LABELS,
  STUDIO_REVISION_COMPARE_MAX_REVISION,
  STUDIO_REVISION_COMPARE_MAX_WORKER_ERROR_MESSAGE,
  STUDIO_REVISION_COMPARE_MAX_WORKER_ERROR_NAME,
};

interface StudioRevisionCompareInputComplexity {
  elements: number;
  nodes: number;
  arrayItems: number;
  objectKeys: number;
  stringCodeUnits: number;
}

export interface StudioRevisionCompareWorkerLike {
  onmessage: ((event: MessageEvent<StudioRevisionCompareWorkerResponse>) => void) | null;
  onerror: ((event: { error?: unknown; message?: string; preventDefault?(): void }) => void) | null;
  postMessage(message: StudioRevisionCompareWorkerRequest): void;
  terminate(): void;
}

interface StudioRevisionCompareNativeWorkerLike {
  onmessage: ((event: MessageEvent<unknown>) => void) | null;
  onerror: StudioRevisionCompareWorkerLike["onerror"];
  postMessage(message: StudioRevisionCompareWorkerRequest): void;
  terminate(): void;
}

export type StudioRevisionCompareWorkerFactory = () => StudioRevisionCompareWorkerLike | null;
export type StudioRevisionCompareExecutionBackend = "worker" | "direct";

export interface StudioRevisionCompareRunOptions {
  /** Fixed before projection/comparison begins. Browser product callers select `worker`. */
  readonly executionBackend?: StudioRevisionCompareExecutionBackend;
  readonly signal?: AbortSignal;
  /** Test/platform seam for the selected Worker backend. */
  readonly workerFactory?: StudioRevisionCompareWorkerFactory | null;
}

export type { StudioRevisionCompareWorkerResponse };

function isStudioRevisionCompareBootstrapReady(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const message = value as Record<string, unknown>;
  return message.type === STUDIO_REVISION_COMPARE_BOOTSTRAP_READY_TYPE && message.version === 1;
}

function createIdempotentBlobUrlRevoker(
  bootstrapUrl: string,
  revokeObjectURL: (url: string) => void
): () => void {
  let revoked = false;
  return () => {
    if (revoked) return;
    revoked = true;
    revokeObjectURL(bootstrapUrl);
  };
}

class StudioRevisionCompareOwnedModuleWorker implements StudioRevisionCompareWorkerLike {
  onmessage: StudioRevisionCompareWorkerLike["onmessage"] = null;
  onerror: StudioRevisionCompareWorkerLike["onerror"] = null;
  private terminated = false;

  constructor(
    private readonly worker: StudioRevisionCompareNativeWorkerLike,
    private readonly revokeBootstrapUrl: () => void
  ) {
    worker.onmessage = (event) => {
      if (isStudioRevisionCompareBootstrapReady(event.data)) {
        this.revokeBootstrapUrl();
        return;
      }
      this.onmessage?.(event as MessageEvent<StudioRevisionCompareWorkerResponse>);
    };
    worker.onerror = (event) => {
      this.revokeBootstrapUrl();
      this.onerror?.(event);
    };
  }

  postMessage(message: StudioRevisionCompareWorkerRequest): void {
    this.worker.postMessage(message);
  }

  terminate(): void {
    this.revokeBootstrapUrl();
    if (this.terminated) return;
    this.terminated = true;
    this.worker.onmessage = null;
    this.worker.onerror = null;
    this.worker.terminate();
  }
}

export function createStudioRevisionCompareModuleWorker(): StudioRevisionCompareWorkerLike | null {
  if (
    typeof Worker !== "function" ||
    typeof Blob !== "function" ||
    typeof URL.createObjectURL !== "function" ||
    typeof URL.revokeObjectURL !== "function"
  ) {
    return null;
  }
  const tokenParts = studioRevisionCompareWorkerBootstrapSource.split(
    STUDIO_REVISION_COMPARE_RUNTIME_MODULE_URL_TOKEN
  );
  if (tokenParts.length !== 2) {
    throw new Error("Revision comparison Worker bootstrap contract is invalid.");
  }
  const runtimeUrl = new URL(studioRevisionCompareWorkerRuntimeUrl, import.meta.url).href;
  const bootstrapUrl = URL.createObjectURL(new Blob([
    tokenParts[0],
    runtimeUrl,
    tokenParts[1],
  ], { type: "text/javascript;charset=utf-8" }));
  const revokeBootstrapUrl = createIdempotentBlobUrlRevoker(
    bootstrapUrl,
    URL.revokeObjectURL.bind(URL)
  );
  let worker: StudioRevisionCompareNativeWorkerLike | undefined;
  try {
    worker = new Worker(bootstrapUrl, {
      type: "module",
      name: "toonstudio-revision-compare",
    }) as unknown as StudioRevisionCompareNativeWorkerLike;
    return new StudioRevisionCompareOwnedModuleWorker(worker, revokeBootstrapUrl);
  } catch (error) {
    revokeBootstrapUrl();
    worker?.terminate();
    throw error;
  }
}

function createAbortError(): Error {
  if (typeof DOMException === "function") {
    return new DOMException("aborted", "AbortError");
  }
  return new StudioRevisionCompareError("aborted", "AbortError");
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw createAbortError();
}

function complexityError(
  labelCode: StudioRevisionCompareComplexityLabelCode,
  params?: Readonly<Record<string, string>>,
): StudioRevisionCompareComplexityError {
  return new StudioRevisionCompareComplexityError(labelCode, params);
}

function maxParam(maximum: number): Readonly<Record<string, string>> {
  return { max: maximum.toLocaleString("en-US") };
}

function incrementBudget(
  current: number,
  increment: number,
  maximum: number,
  labelCode: StudioRevisionCompareComplexityLabelCode
): number {
  if (!Number.isSafeInteger(increment) || increment < 0 || current > maximum - increment) {
    throw complexityError(labelCode, maxParam(maximum));
  }
  return current + increment;
}

function isCanonicalArrayIndex(key: string, length: number): boolean {
  if (key === "") return false;
  const index = Number(key);
  return Number.isSafeInteger(index) && index >= 0 && index < length && String(index) === key;
}

/**
 * Structured clone is not a validation boundary. Walk the same graph before either Worker or
 * direct execution so a hostile legacy/extension snapshot cannot allocate or recurse without a
 * deterministic ceiling. Shared references are accepted, but actual cycles fail closed.
 */
function assertStudioRevisionCompareInputComplexity(
  input: StudioServerRevisionComparisonInput
): StudioRevisionCompareInputComplexity {
  if (!isPlainRecord(input)) throw complexityError("inputFormat");
  if (!isRevision(input.targetRevision) || !isRevision(input.baseRevision)) {
    throw complexityError("revisionFormat");
  }

  const complexity: StudioRevisionCompareInputComplexity = {
    elements: 0,
    nodes: 0,
    arrayItems: 0,
    objectKeys: 0,
    stringCodeUnits: 0,
  };
  const seen = new WeakSet<object>();
  const active = new WeakSet<object>();
  const countedElementArrays = new WeakSet<object>();

  const consumeString = (value: string): void => {
    if (value.length > STUDIO_REVISION_COMPARE_MAX_INDIVIDUAL_STRING_CODE_UNITS) {
      throw complexityError("individualString", maxParam(STUDIO_REVISION_COMPARE_MAX_INDIVIDUAL_STRING_CODE_UNITS));
    }
    complexity.stringCodeUnits = incrementBudget(
      complexity.stringCodeUnits,
      value.length,
      STUDIO_REVISION_COMPARE_MAX_STRING_CODE_UNITS,
      "stringTotal"
    );
  };

  const visit = (value: unknown, depth: number, propertyName?: string): void => {
    if (depth > STUDIO_REVISION_COMPARE_MAX_DEPTH) {
      throw complexityError("depth", { max: String(STUDIO_REVISION_COMPARE_MAX_DEPTH) });
    }
    complexity.nodes = incrementBudget(
      complexity.nodes,
      1,
      STUDIO_REVISION_COMPARE_MAX_NODES,
      "nodes"
    );

    if (typeof value === "string") {
      consumeString(value);
      return;
    }
    if (
      value === null ||
      value === undefined ||
      typeof value === "boolean" ||
      (typeof value === "number" && Number.isFinite(value))
    ) {
      return;
    }
    if (typeof value !== "object") throw complexityError("uncloneable");
    if (Array.isArray(value) && propertyName === "elements" && !countedElementArrays.has(value)) {
      countedElementArrays.add(value);
      complexity.elements = incrementBudget(
        complexity.elements,
        value.length,
        STUDIO_REVISION_COMPARE_MAX_ELEMENTS,
        "elements"
      );
    }
    if (active.has(value)) throw complexityError("circular");
    if (seen.has(value)) return;
    seen.add(value);
    active.add(value);

    try {
      if (Array.isArray(value)) {
        complexity.arrayItems = incrementBudget(
          complexity.arrayItems,
          value.length,
          STUDIO_REVISION_COMPARE_MAX_ARRAY_ITEMS,
          "arrayItems"
        );

        const keys = Object.keys(value);
        const ownNames = Object.getOwnPropertyNames(value);
        if (ownNames.length !== keys.length + 1 || !ownNames.includes("length")) {
          throw complexityError("arrayNonEnumerable");
        }
        for (const key of keys) {
          if (!isCanonicalArrayIndex(key, value.length)) {
            throw complexityError("arrayCustomProperty");
          }
          const descriptor = Object.getOwnPropertyDescriptor(value, key);
          if (!descriptor || !("value" in descriptor) || !descriptor.enumerable) {
            throw complexityError("arrayPropertyFormat");
          }
          consumeString(key);
          visit(descriptor.value, depth + 1);
        }
        if (Object.getOwnPropertySymbols(value).length > 0) {
          throw complexityError("symbolProperty");
        }
        return;
      }

      if (!isPlainRecord(value)) throw complexityError("nonPlainObject");
      const keys = Object.keys(value);
      if (Object.getOwnPropertyNames(value).length !== keys.length) {
        throw complexityError("nonEnumerable");
      }
      if (keys.length > STUDIO_REVISION_COMPARE_MAX_KEYS_PER_OBJECT) {
        throw complexityError("keysPerObject", maxParam(STUDIO_REVISION_COMPARE_MAX_KEYS_PER_OBJECT));
      }
      complexity.objectKeys = incrementBudget(
        complexity.objectKeys,
        keys.length,
        STUDIO_REVISION_COMPARE_MAX_OBJECT_KEYS,
        "objectKeys"
      );
      if (Object.getOwnPropertySymbols(value).length > 0) {
        throw complexityError("symbolProperty");
      }
      for (const key of keys) {
        const descriptor = Object.getOwnPropertyDescriptor(value, key);
        if (!descriptor || !("value" in descriptor) || !descriptor.enumerable) {
          throw complexityError("accessorProperty");
        }
        consumeString(key);
        visit(descriptor.value, depth + 1, key);
      }
    } finally {
      active.delete(value);
    }
  };

  try {
    visit(input, 0);
  } catch (error) {
    if (error instanceof StudioRevisionCompareComplexityError) throw error;
    throw complexityError("unverifiableStructure");
  }
  return complexity;
}

function runDirect(
  input: StudioServerRevisionComparisonInput,
  complexity: StudioRevisionCompareInputComplexity,
  signal?: AbortSignal
): StudioServerRevisionComparison {
  throwIfAborted(signal);
  if (complexity.elements > STUDIO_REVISION_COMPARE_DIRECT_MAX_ELEMENTS) {
    throw new StudioRevisionCompareError("directLimitExceeded", "RangeError", maxParam(STUDIO_REVISION_COMPARE_DIRECT_MAX_ELEMENTS));
  }
  const comparison = buildStudioServerRevisionComparison(input);
  throwIfAborted(signal);
  return comparison;
}

function revisionWorkerFailure(
  code: StudioRevisionCompareErrorCode,
  name = "StudioRevisionCompareWorkerError",
): StudioRevisionCompareError {
  return new StudioRevisionCompareError(code, name);
}

function workerError(response: StudioRevisionCompareWorkerFailure): Error {
  // 잔존 병기: Worker 페이로드가 실어 보낸 동적 message는 발신측 소유 문자열이라 패스스루한다(설계 §2.19).
  if (!response.error.message) return revisionWorkerFailure("workerFailed");
  const error = new Error(response.error.message);
  error.name = response.error.name || "Error";
  return error;
}

function comparisonMatchesRequest(
  comparison: StudioServerRevisionComparison,
  input: StudioServerRevisionComparisonInput
): boolean {
  return comparison.targetRevision === input.targetRevision && comparison.baseRevision === input.baseRevision;
}

async function projectStudioRevisionComparisonInput(
  input: StudioServerRevisionComparisonInput
): Promise<StudioServerRevisionComparisonInput> {
  const projected = await projectRevisionComparisonValue(input);
  if (
    !isPlainRecord(projected) ||
    !isRevision(projected.targetRevision) ||
    !isRevision(projected.baseRevision) ||
    !isPlainRecord(projected.targetSnapshot) ||
    !isPlainRecord(projected.baseSnapshot) ||
    !isPlainRecord(projected.localProject)
  ) {
    throw complexityError("projectionFormat");
  }
  return projected as unknown as StudioServerRevisionComparisonInput;
}

function runWithWorker(
  worker: StudioRevisionCompareWorkerLike,
  input: StudioServerRevisionComparisonInput,
  signal?: AbortSignal
): Promise<StudioServerRevisionComparison> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timeout = setTimeout(() => {
      finish(() => reject(revisionWorkerFailure("workerTimeout", "TimeoutError")));
    }, 30_000);
    const cleanup = () => {
      clearTimeout(timeout);
      signal?.removeEventListener("abort", onAbort);
      worker.onmessage = null;
      worker.onerror = null;
      worker.terminate();
    };
    const finish = (callback: () => void) => {
      if (settled) return;
      settled = true;
      cleanup();
      callback();
    };
    const onAbort = () => finish(() => reject(createAbortError()));

    worker.onmessage = (event) => {
      let response: StudioRevisionCompareWorkerResponse;
      try {
        response = parseWorkerResponse(event.data);
      } catch (error) {
        finish(() => reject(error));
        return;
      }
      if (response.type === "studio-revision-compare/failure") {
        finish(() => reject(workerError(response)));
        return;
      }
      if (!comparisonMatchesRequest(response.comparison, input)) {
        finish(() => reject(revisionWorkerFailure("workerRevisionMismatch")));
        return;
      }
      finish(() => resolve(response.comparison));
    };
    worker.onerror = (event) => {
      event.preventDefault?.();
      finish(() => reject(revisionWorkerFailure("workerFailed")));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    if (signal?.aborted) {
      onAbort();
      return;
    }
    try {
      worker.postMessage({
        type: "studio-revision-compare/run",
        version: STUDIO_REVISION_COMPARE_WORKER_VERSION,
        input,
      });
    } catch {
      finish(() => reject(revisionWorkerFailure("workerRequestFailed")));
    }
  });
}

/** Runs the potentially large semantic comparison away from the canvas/UI main thread. */
export async function runStudioRevisionComparison(
  input: StudioServerRevisionComparisonInput,
  options: StudioRevisionCompareRunOptions = {},
): Promise<StudioServerRevisionComparison> {
  const executionBackend = options.executionBackend ?? "worker";
  if (executionBackend !== "worker" && executionBackend !== "direct") {
    throw new StudioRevisionCompareError("backendInvalid");
  }
  throwIfAborted(options.signal);
  // Validate the raw graph before the projection itself allocates, then ensure no data:/blob:
  // resource string can cross the Worker boundary or diverge from projected server revisions.
  const complexity = assertStudioRevisionCompareInputComplexity(input);
  const projectedInput = await projectStudioRevisionComparisonInput(input);
  throwIfAborted(options.signal);
  assertStudioRevisionCompareInputComplexity(projectedInput);
  if (executionBackend === "direct") {
    return runDirect(projectedInput, complexity, options.signal);
  }
  const factory = options.workerFactory === undefined
    ? createStudioRevisionCompareModuleWorker
    : options.workerFactory;
  if (!factory) {
    throw revisionWorkerFailure("workerUnavailable");
  }

  let worker: StudioRevisionCompareWorkerLike | null;
  try {
    worker = factory();
  } catch {
    throw revisionWorkerFailure("workerCreateFailed");
  }
  if (!worker) {
    throw revisionWorkerFailure("workerUnavailable");
  }
  return runWithWorker(worker, projectedInput, options.signal);
}

export type {
  StudioRevisionCompareWorkerFailure,
  StudioRevisionCompareWorkerRequest,
  StudioRevisionCompareWorkerSuccess,
};
