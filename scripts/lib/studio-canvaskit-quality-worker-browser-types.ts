import {
  StudioQualityWorkerClientError,
  type StudioQualityWorkerClient,
} from "../../apps/web/src/domains/creator/workspace/quality-worker-client";

import type {
  StudioQualityPathOp,
  StudioStrokeToPathStyle,
} from "../../apps/web/src/domains/creator/render/studio-canvaskit-adapter";

export const MAIN_WORKER_EPOCH = 7_001;
export const INVALID_WORKER_EPOCH = 7_002;
export const WORKER_MESSAGE_TIMEOUT_MS = 30_000;
export const CLIENT_TIMEOUT_MS = 30_000;

export const PATH_A = "M0 0L80 0L80 60L0 60Z";
export const PATH_B = "M40 20L120 20L120 90L40 90Z";
export const STROKE_PATH = "M10 20L110 20";
export const STROKE_STYLE: StudioStrokeToPathStyle = {
  widthPx: 12,
  cap: "round",
  join: "round",
  miterLimit: 4,
};

export const EXPECTED_BOOLEAN_SAMPLES = {
  union: [true, true, true, false],
  intersect: [false, true, false, false],
  difference: [true, false, false, false],
  xor: [true, false, true, false],
} as const;
export const BOOLEAN_SAMPLE_POINTS = [
  [10, 10],
  [50, 30],
  [100, 50],
  [130, 100],
] as const;
export const EXPECTED_STROKE_SAMPLES = [true, true, true, false] as const;
export const STROKE_SAMPLE_POINTS = [
  [10, 20],
  [5, 20],
  [50, 25],
  [50, 30],
] as const;

export type WorkerMessageRecord = Readonly<Record<string, unknown>>;

export interface SerializableError {
  readonly name: string;
  readonly code: string | null;
  readonly message: string;
}

export interface PortableAudit {
  readonly checkedValues: number;
  readonly passed: boolean;
  readonly violations: readonly string[];
  readonly forbiddenKeys: readonly string[];
  readonly jsonRoundTrips: number;
  readonly structuredCloneRoundTrips: number;
}

export interface WorkerObservation {
  readonly label: string;
  readonly createdBy: "createStudioQualityModuleWorker";
  readonly outboundTypes: readonly string[];
  readonly inboundTypes: readonly string[];
  readonly outboundCount: number;
  readonly inboundCount: number;
  readonly errorEvents: readonly string[];
  readonly messageErrorEvents: readonly string[];
  readonly cloneFailures: readonly string[];
  readonly terminated: boolean;
}

export interface BooleanOperationEvidence {
  readonly op: StudioQualityPathOp;
  readonly requestId: number;
  readonly requestToken: string;
  readonly execution: "quality-worker";
  readonly providerId: "canvaskit";
  readonly pathData: string;
  readonly pathDataCodeUnits: number;
  readonly samples: readonly boolean[];
  readonly expectedSamples: readonly boolean[];
}

export interface StrokeEvidence {
  readonly requestId: number;
  readonly requestToken: string;
  readonly execution: "quality-worker";
  readonly providerId: "canvaskit";
  readonly pathData: string;
  readonly pathDataCodeUnits: number;
  readonly samples: readonly boolean[];
  readonly expectedSamples: readonly boolean[];
}

export interface SecurityPolicyViolationEvidence {
  readonly blockedUri: string;
  readonly effectiveDirective: string;
  readonly violatedDirective: string;
  readonly disposition: string;
  readonly sourceFile: string;
  readonly lineNumber: number;
  readonly columnNumber: number;
}

export interface BrowserCapabilities {
  readonly worker: boolean;
  readonly webAssembly: boolean;
  readonly structuredClone: boolean;
  readonly path2d: boolean;
  readonly userAgent: string;
}

export type BrowserQualityWorkerResult =
  | {
    readonly status: "ok";
    readonly backend: "canvaskit-wasm-module-worker";
    readonly capabilities: BrowserCapabilities;
    readonly provider: {
      readonly id: "canvaskit";
      readonly profile: "canvaskit-pathops-stroke-v1";
      readonly workerEpoch: number;
      readonly capabilities: {
        readonly pathBoolean: true;
        readonly strokeToPath: true;
      };
      readonly limits: Readonly<Record<string, number>>;
    };
    readonly booleanOperations: readonly BooleanOperationEvidence[];
    readonly strokeToFill: StrokeEvidence;
    readonly determinism: {
      readonly booleanSameInputExactPathData: boolean;
      readonly strokeSameInputExactPathData: boolean;
      readonly booleanFirstCodeUnits: number;
      readonly strokeFirstCodeUnits: number;
    };
    readonly structuredCloneBoundary: PortableAudit;
    readonly budgetFailClosed: {
      readonly limitCodeUnits: number;
      readonly testedCodeUnits: number;
      readonly error: SerializableError;
      readonly workerPostDelta: number;
      readonly pendingCountAfterFailure: number;
      readonly recoveryProviderId: "canvaskit";
      readonly recoveryOk: boolean;
    };
    readonly cancellationFailClosed: {
      readonly preAbortedError: SerializableError;
      readonly preAbortedWorkerPostDelta: number;
      readonly inFlightError: SerializableError;
      readonly cancelMessagePosted: boolean;
      readonly cancelledRequestId: number;
      readonly lateWorkerOutcomeTypes: readonly string[];
      readonly resultDeliveredToCaller: false;
      readonly pendingCountAfterAbort: number;
      readonly recoveryProviderId: "canvaskit";
      readonly recoveryOk: boolean;
    };
    readonly malformedPayloadFailClosed: {
      readonly initializedRealProvider: boolean;
      readonly fatalType: "studio-quality/fatal";
      readonly fatalStage: string;
      readonly fatalCode: string;
      readonly fatalWorkerEpoch: number | null;
      readonly requestId: number | null;
    };
    readonly workerObservations: readonly WorkerObservation[];
    readonly securityPolicyViolations: readonly SecurityPolicyViolationEvidence[];
  }
  | {
    readonly status: "unsupported";
    readonly reason:
      | "worker-unavailable"
      | "webassembly-unavailable"
      | "structured-clone-unavailable"
      | "path2d-unavailable";
    readonly message: string;
    readonly capabilities: BrowserCapabilities;
  }
  | {
    readonly status: "error";
    readonly message: string;
    readonly stack: string | null;
    readonly capabilities: BrowserCapabilities;
    readonly securityPolicyViolations: readonly SecurityPolicyViolationEvidence[];
  };

export function capabilities(): BrowserCapabilities {
  return {
    worker: typeof Worker === "function",
    webAssembly: typeof WebAssembly === "object",
    structuredClone: typeof structuredClone === "function",
    path2d: typeof Path2D === "function",
    userAgent: navigator.userAgent,
  };
}

export function isRecord(value: unknown): value is WorkerMessageRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function messageType(value: unknown): string {
  return isRecord(value) && typeof value.type === "string"
    ? value.type
    : "<unknown>";
}

export function errorEvidence(error: unknown): SerializableError {
  if (error instanceof StudioQualityWorkerClientError) {
    return {
      name: error.name,
      code: error.code,
      message: error.message,
    };
  }
  if (error instanceof Error) {
    return {
      name: error.name,
      code: null,
      message: error.message,
    };
  }
  return {
    name: "UnknownError",
    code: null,
    message: String(error),
  };
}

export function wait(milliseconds: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });
}

export function successfulPathData(
  result: Awaited<ReturnType<StudioQualityWorkerClient["pathBoolean"]>>,
  label: string,
): string {
  if (!result.result.ok) {
    throw new Error(`${label} failed in CanvasKit: ${result.result.reason}`);
  }
  return result.result.pathData;
}

export function sameRequest(
  value: unknown,
  request: unknown,
): boolean {
  if (!isRecord(value) || !isRecord(request)) return false;
  return (
    value.requestId === request.requestId
    && value.requestToken === request.requestToken
  );
}

export function securityViolation(
  event: SecurityPolicyViolationEvent,
): SecurityPolicyViolationEvidence {
  return {
    blockedUri: event.blockedURI,
    effectiveDirective: event.effectiveDirective,
    violatedDirective: event.violatedDirective,
    disposition: event.disposition,
    sourceFile: event.sourceFile,
    lineNumber: event.lineNumber,
    columnNumber: event.columnNumber,
  };
}
