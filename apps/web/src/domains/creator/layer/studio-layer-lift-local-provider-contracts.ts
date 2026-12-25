import { sha256HexPortable } from "../studio-sha256";
import {
  STUDIO_SCENE_LAYER_LIFT_BUDGETS,
  type StudioSceneLayerLiftRequest,
  type StudioSceneLayerLiftSha256,
  type StudioSceneLayerLiftSuccess,
} from "./studio-layer-lift-contract";

export const STUDIO_LAYER_LIFT_LOCAL_FOREGROUND_CAPABILITY =
  "person-character-foreground-beta-v1" as const;
export const STUDIO_LAYER_LIFT_GENERAL_FOREGROUND_CAPABILITY =
  "general-subject-foreground-beta-v1" as const;
export type StudioLayerLiftLocalForegroundSubjectKind =
  | "person-character"
  | "general-subject";
export type StudioLayerLiftLocalForegroundCapability =
  | typeof STUDIO_LAYER_LIFT_LOCAL_FOREGROUND_CAPABILITY
  | typeof STUDIO_LAYER_LIFT_GENERAL_FOREGROUND_CAPABILITY;

export interface StudioLayerLiftSubjectProfile {
  readonly kind: StudioLayerLiftLocalForegroundSubjectKind;
  readonly capability: StudioLayerLiftLocalForegroundCapability;
  readonly layerRole: "character" | "foreground";
  readonly layerLabel: string;
  readonly layerIdSuffix: string;
  readonly fallbackDiagnosticMessage: string;
  readonly lowConfidenceDiagnosticMessage: string;
  readonly unsupportedCapabilityMessage: string;
  readonly unsupportedCapabilityDetail: string;
  readonly emptyForegroundMessage: string;
}

const PERSON_CHARACTER_SUBJECT_PROFILE: StudioLayerLiftSubjectProfile =
  Object.freeze({
    kind: "person-character",
    capability: STUDIO_LAYER_LIFT_LOCAL_FOREGROUND_CAPABILITY,
    layerRole: "character",
    layerLabel: "인물·캐릭터 전경",
    layerIdSuffix: "person-character-foreground",
    fallbackDiagnosticMessage: "로컬 베타는 인물·캐릭터 전경 한 개만 제안해요.",
    lowConfidenceDiagnosticMessage:
      "인물·캐릭터 전경 신뢰도가 낮아 마스크 검수가 필요해요.",
    unsupportedCapabilityMessage:
      "The local beta supports only person or character foreground extraction.",
    unsupportedCapabilityDetail:
      "request.requestedRoles.person-character-foreground",
    emptyForegroundMessage:
      "The local foreground model found no visible person or character.",
  });

const GENERAL_SUBJECT_PROFILE: StudioLayerLiftSubjectProfile = Object.freeze({
  kind: "general-subject",
  capability: STUDIO_LAYER_LIFT_GENERAL_FOREGROUND_CAPABILITY,
  layerRole: "foreground",
  layerLabel: "일반 피사체 전경",
  layerIdSuffix: "general-subject-foreground",
  fallbackDiagnosticMessage: "로컬 베타는 일반 피사체 전경 한 개만 제안해요.",
  lowConfidenceDiagnosticMessage:
    "일반 피사체 전경 신뢰도가 낮아 마스크 검수가 필요해요.",
  unsupportedCapabilityMessage:
    "The local beta supports only general subject foreground extraction.",
  unsupportedCapabilityDetail: "request.requestedRoles.general-subject-foreground",
  emptyForegroundMessage: "The local foreground model found no visible subject.",
});

export function subjectProfileFor(
  kind: StudioLayerLiftLocalForegroundSubjectKind | undefined,
): StudioLayerLiftSubjectProfile {
  return kind === "general-subject"
    ? GENERAL_SUBJECT_PROFILE
    : PERSON_CHARACTER_SUBJECT_PROFILE;
}
export const STUDIO_LAYER_LIFT_LOCAL_FOREGROUND_DEFAULT_TIMEOUT_MS = 45_000;
export const STUDIO_LAYER_LIFT_LOCAL_FOREGROUND_MAX_TIMEOUT_MS = 120_000;

const DEFAULT_THRESHOLD = 0.5;
const DEFAULT_FEATHER = 0.08;
const MODEL_IDENTIFIER_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@+-]*$/u;
const PROVIDER_VERSION_MAX_CHARACTERS =
  STUDIO_SCENE_LAYER_LIFT_BUDGETS.maximumProviderVersionCharacters;
export const TEXT_ENCODER = new TextEncoder();

export interface StudioLayerLiftLocalForegroundModelIdentity {
  /** Examples: `mediapipe-image-segmenter`, `onnxruntime-web`. */
  readonly providerId: string;
  /** Runtime/adapter version, not a mutable display label. */
  readonly providerVersion: string;
  /** Examples: `selfie-segmenter`, a registered ONNX model ID. */
  readonly modelId: string;
  readonly modelVersion: string;
  /** Stable preselected execution route such as `gpu`, `cpu-explicit`, or `webgpu`. */
  readonly executionRoute: string;
}

export interface StudioLayerLiftLocalForegroundInferenceInput {
  readonly width: number;
  readonly height: number;
  readonly pixelCount: number;
  readonly sourceSha256: StudioSceneLayerLiftSha256;
  /**
   * A provider-owned defensive copy. Mutating it cannot mutate the admitted
   * request or the pixels used to construct the returned layer.
   */
  readonly rgba: Uint8Array<ArrayBuffer>;
  readonly signal: AbortSignal;
}

export interface StudioLayerLiftLocalForegroundInferenceOutput {
  /** Native model dimensions are allowed; the mask foundation resamples them. */
  readonly width: number;
  readonly height: number;
  readonly confidence: Float32Array;
}

export interface StudioLayerLiftLocalForegroundInferenceEngine {
  readonly model: StudioLayerLiftLocalForegroundModelIdentity;
  infer(
    input: StudioLayerLiftLocalForegroundInferenceInput,
  ): Promise<StudioLayerLiftLocalForegroundInferenceOutput>;
}

/**
 * Model loading is intentionally injectable. Production can lazy-load the
 * existing MediaPipe route or an ONNX WebGPU/WASM route; unit tests never fetch
 * a model and use a deterministic fake engine.
 */
export type StudioLayerLiftLocalForegroundInferenceLoader = (
  signal: AbortSignal,
) => Promise<StudioLayerLiftLocalForegroundInferenceEngine>;

export interface CreateStudioLayerLiftLocalForegroundProviderOptions {
  readonly loadInference: StudioLayerLiftLocalForegroundInferenceLoader;
  /** Subject profile; omission keeps the original person/character beta. */
  readonly subjectKind?: StudioLayerLiftLocalForegroundSubjectKind;
  /** Monotonic clock seam used only for the canonical provider receipt. */
  readonly now?: () => number;
}

export interface StudioLayerLiftLocalForegroundAnalyzeOptions {
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
  /** Confidence midpoint. */
  readonly threshold?: number;
  /** Total smoothstep transition width in confidence space. */
  readonly feather?: number;
}

export interface StudioLayerLiftLocalForegroundProvider {
  readonly capability: StudioLayerLiftLocalForegroundCapability;
  analyze(
    request: unknown,
    options?: StudioLayerLiftLocalForegroundAnalyzeOptions,
  ): Promise<StudioSceneLayerLiftSuccess>;
}

export interface ApplyStudioLayerLiftLocalForegroundCorrectionInput {
  readonly request: unknown;
  readonly providerResult: unknown;
  readonly mask: Uint8Array<ArrayBuffer>;
}

export type StudioLayerLiftLocalForegroundProviderErrorCode =
  | "invalid-request"
  | "unsupported-capability"
  | "invalid-options"
  | "invalid-model-identity"
  | "inference-failed"
  | "invalid-inference"
  | "empty-foreground"
  | "contract-rejected"
  | "aborted"
  | "timeout";

export class StudioLayerLiftLocalForegroundProviderError extends Error {
  readonly code: StudioLayerLiftLocalForegroundProviderErrorCode;
  readonly detail: string;

  constructor(
    code: StudioLayerLiftLocalForegroundProviderErrorCode,
    detail: string,
    message?: string,
  ) {
    super(message ?? messageForProviderError(code));
    this.name = code === "aborted"
      ? "AbortError"
      : code === "timeout"
        ? "TimeoutError"
        : "StudioLayerLiftLocalForegroundProviderError";
    this.code = code;
    this.detail = detail;
  }
}

export interface NormalizedAnalyzeOptions {
  readonly timeoutMs: number;
  readonly threshold: number;
  readonly feather: number;
}

export interface CanonicalModelBinding {
  readonly providerId: string;
  readonly providerVersion: string;
}

function messageForProviderError(
  code: StudioLayerLiftLocalForegroundProviderErrorCode,
): string {
  switch (code) {
    case "invalid-request":
      return "Scene Layer Lift request validation failed.";
    case "unsupported-capability":
      return "The local beta supports only person or character foreground extraction.";
    case "invalid-options":
      return "Local foreground extraction options are invalid.";
    case "invalid-model-identity":
      return "The local foreground model identity is invalid.";
    case "inference-failed":
      return "The local foreground model could not complete inference.";
    case "invalid-inference":
      return "The local foreground model returned an invalid confidence mask.";
    case "empty-foreground":
      return "The local foreground model found no visible person or character.";
    case "contract-rejected":
      return "The local foreground proposal failed the Scene Layer Lift contract.";
    case "aborted":
      return "Local foreground extraction was cancelled.";
    case "timeout":
      return "Local foreground extraction exceeded its time budget.";
  }
}

export function providerError(
  code: StudioLayerLiftLocalForegroundProviderErrorCode,
  detail: string,
  message?: string,
): StudioLayerLiftLocalForegroundProviderError {
  return new StudioLayerLiftLocalForegroundProviderError(code, detail, message);
}

export function defaultNow(): number {
  if (
    typeof globalThis.performance === "object"
    && typeof globalThis.performance.now === "function"
  ) {
    return globalThis.performance.now();
  }
  return Date.now();
}

export function safeElapsedMilliseconds(startedAt: number, endedAt: number): number {
  if (
    !Number.isFinite(startedAt)
    || !Number.isFinite(endedAt)
    || endedAt <= startedAt
  ) {
    return 0;
  }
  return Math.min(
    endedAt - startedAt,
    STUDIO_SCENE_LAYER_LIFT_BUDGETS.maximumDurationMilliseconds,
  );
}

export function normalizeAnalyzeOptions(
  input: StudioLayerLiftLocalForegroundAnalyzeOptions | undefined,
): NormalizedAnalyzeOptions {
  let timeoutMs: unknown;
  let threshold: unknown;
  let feather: unknown;
  try {
    timeoutMs =
      input?.timeoutMs ?? STUDIO_LAYER_LIFT_LOCAL_FOREGROUND_DEFAULT_TIMEOUT_MS;
    threshold = input?.threshold ?? DEFAULT_THRESHOLD;
    feather = input?.feather ?? DEFAULT_FEATHER;
  } catch {
    throw providerError("invalid-options", "options.unreadable");
  }

  if (
    typeof timeoutMs !== "number"
    || !Number.isSafeInteger(timeoutMs)
    || timeoutMs < 1
    || timeoutMs > STUDIO_LAYER_LIFT_LOCAL_FOREGROUND_MAX_TIMEOUT_MS
  ) {
    throw providerError("invalid-options", "options.timeoutMs");
  }
  if (
    typeof threshold !== "number"
    || typeof feather !== "number"
    || !Number.isFinite(threshold)
    || !Number.isFinite(feather)
    || threshold < 0
    || threshold > 1
    || feather < 0
    || feather > 1
    || (
      feather > 0
      && (
        threshold - feather / 2 < 0
        || threshold + feather / 2 > 1
      )
    )
  ) {
    throw providerError("invalid-options", "options.mask");
  }
  return Object.freeze({ timeoutMs, threshold, feather });
}

export function assertSupportedCapability(
  request: StudioSceneLayerLiftRequest,
  profile: StudioLayerLiftSubjectProfile,
): void {
  // Both profiles lift exactly one foreground subject; they differ in which
  // engine understands the subject, not in the request gate.
  if (
    !request.requestedRoles.includes("character")
    && !request.requestedRoles.includes("foreground")
  ) {
    throw providerError(
      "unsupported-capability",
      profile.unsupportedCapabilityDetail,
      profile.unsupportedCapabilityMessage,
    );
  }
}

function modelIdentifier(value: unknown, detail: string): string {
  if (
    typeof value !== "string"
    || value.length < 1
    || value.length
      > STUDIO_SCENE_LAYER_LIFT_BUDGETS.maximumIdentifierCharacters
    || !MODEL_IDENTIFIER_PATTERN.test(value)
  ) {
    throw providerError("invalid-model-identity", detail);
  }
  return value;
}

export function canonicalModelBinding(
  model: StudioLayerLiftLocalForegroundModelIdentity,
  options: NormalizedAnalyzeOptions,
  profile: StudioLayerLiftSubjectProfile,
): CanonicalModelBinding {
  let providerIdValue: unknown;
  let providerVersionValue: unknown;
  let modelIdValue: unknown;
  let modelVersionValue: unknown;
  let executionRouteValue: unknown;
  try {
    providerIdValue = model.providerId;
    providerVersionValue = model.providerVersion;
    modelIdValue = model.modelId;
    modelVersionValue = model.modelVersion;
    executionRouteValue = model.executionRoute;
  } catch {
    throw providerError("invalid-model-identity", "model.unreadable");
  }

  const providerBase = modelIdentifier(
    providerIdValue,
    "model.providerId",
  );
  const providerRuntimeVersion = modelIdentifier(
    providerVersionValue,
    "model.providerVersion",
  );
  const modelId = modelIdentifier(modelIdValue, "model.modelId");
  const modelVersion = modelIdentifier(
    modelVersionValue,
    "model.modelVersion",
  );
  const executionRoute = modelIdentifier(
    executionRouteValue,
    "model.executionRoute",
  );
  const providerId = `${providerBase}.${modelId}`;
  if (
    providerId.length
      > STUDIO_SCENE_LAYER_LIFT_BUDGETS.maximumIdentifierCharacters
  ) {
    throw providerError("invalid-model-identity", "model.providerBinding");
  }

  const canonicalConfiguration = JSON.stringify([
    profile.capability,
    providerBase,
    providerRuntimeVersion,
    modelId,
    modelVersion,
    executionRoute,
    options.threshold,
    options.feather,
    profile.layerRole,
    "straight-alpha-source-multiply-v1",
  ]);
  const configurationSha256 = sha256HexPortable(
    TEXT_ENCODER.encode(canonicalConfiguration),
  );
  const readableVersion =
    `${providerRuntimeVersion}+${modelVersion}+${executionRoute}`
    + `+o.${configurationSha256.slice(0, 16)}`;
  const providerVersion = readableVersion.length <= PROVIDER_VERSION_MAX_CHARACTERS
    ? readableVersion
    : `cfg.${configurationSha256.slice(
        0,
        PROVIDER_VERSION_MAX_CHARACTERS - 4,
      )}`;
  return Object.freeze({ providerId, providerVersion });
}

export function createAbortError(): StudioLayerLiftLocalForegroundProviderError {
  return providerError("aborted", "operation.signal");
}

function createTimeoutError(): StudioLayerLiftLocalForegroundProviderError {
  return providerError("timeout", "operation.timeout");
}

export function runWithDeadline<Value>(
  work: (signal: AbortSignal) => Promise<Value>,
  callerSignal: AbortSignal | undefined,
  timeoutMs: number,
): Promise<Value> {
  if (callerSignal?.aborted) return Promise.reject(createAbortError());

  return new Promise<Value>((resolve, reject) => {
    const controller = new AbortController();
    let settled = false;
    let timer: ReturnType<typeof globalThis.setTimeout> | null = null;

    const cleanup = () => {
      if (timer !== null) {
        globalThis.clearTimeout(timer);
        timer = null;
      }
      callerSignal?.removeEventListener("abort", onAbort);
    };
    const settle = (callback: () => void) => {
      if (settled) return;
      settled = true;
      cleanup();
      callback();
    };
    const onAbort = () => {
      const error = createAbortError();
      controller.abort(error);
      settle(() => reject(error));
    };

    callerSignal?.addEventListener("abort", onAbort, { once: true });
    timer = globalThis.setTimeout(() => {
      const error = createTimeoutError();
      controller.abort(error);
      settle(() => reject(error));
    }, timeoutMs);

    void Promise.resolve()
      .then(() => work(controller.signal))
      .then(
        (value) => settle(() => resolve(value)),
        (cause: unknown) => settle(() => reject(cause)),
      );
  });
}
