import {
  Studio3dGenerationProviderError,
  type Studio3dGenerationBinary,
  type Studio3dGenerationJobIdentity,
  type Studio3dGenerationJobState,
} from "./studio-3d-generation-provider";

export const MESHY_3D_PROVIDER_ID = "meshy-3d" as const;
export const MESHY_3D_DEFAULT_BASE_URL = "https://api.meshy.ai" as const;
export const MESHY_TASKS_ENDPOINT = "/openapi/v2/tasks" as const;
export const MESHY_3D_CREDITS_EXHAUSTED_PROVIDER_CODE = "meshy-credits-exhausted" as const;
export const MESHY_3D_MAX_INPUT_BYTES = 10 * 1024 * 1024;
export const MESHY_3D_RIGGING_MAX_FACES = 300_000;
export const MESHY_3D_UV_UNWRAP_MAX_FACES = 40_000;

export const MESHY_AI_MODELS = ["meshy-t2", "meshy-t2.5", "meshy-6", "meshy-7", "meshy-7.1", "latest"] as const;
export type MeshyAiModel = (typeof MESHY_AI_MODELS)[number];

export const MESHY_CREATIVE_LAB_TYPES = [
  "figure", "vinyl-figure", "brick-figure", "keychain", "fridge-magnet", "lamp", "keycap",
] as const;
export type MeshyCreativeLabMerchType = (typeof MESHY_CREATIVE_LAB_TYPES)[number];

export const MESHY_CREATIVE_LAB_CREDIT_COSTS: Readonly<Record<MeshyCreativeLabMerchType, number>> =
  Object.freeze({
    figure: 36,
    "vinyl-figure": 36,
    "brick-figure": 36,
    keychain: 36,
    "fridge-magnet": 36,
    lamp: 36,
    keycap: 62,
  });

export const MESHY_POST_PROCESS_ENDPOINTS = Object.freeze({
  remesh: "/openapi/v2/remesh",
  rigging: "/openapi/v2/rigging",
  animation: "/openapi/v2/animations",
  "uv-unwrap": "/openapi/v2/uv-unwrap",
  "creative-lab": "/openapi/v1/creative-lab",
  printability: "/openapi/v2/print/analyze",
  "multicolor-3mf": "/openapi/v2/print/multi-color",
} as const);

export type MeshyPostProcessKind = keyof typeof MESHY_POST_PROCESS_ENDPOINTS;

export type MeshyPostProcessRequest =
  | {
      readonly kind: "remesh";
      readonly requestId: string;
      readonly inputTaskId?: string;
      readonly modelUrl?: string;
      readonly topology?: "quad" | "triangle";
      readonly targetPolycount?: number;
      readonly targetFormats?: readonly ("glb" | "usdz" | "fbx" | "obj" | "stl")[];
      readonly originAt?: "bottom" | "center";
    }
  | {
      readonly kind: "rigging";
      readonly requestId: string;
      readonly inputTaskId?: string;
      readonly modelUrl?: string;
      readonly faceCount: number;
      readonly heightMeters?: number;
      readonly textureImageUrl?: string;
    }
  | {
      readonly kind: "animation";
      readonly requestId: string;
      readonly rigTaskId: string;
      readonly actionId: number;
      readonly fps?: 24 | 25 | 30 | 60;
    }
  | {
      readonly kind: "uv-unwrap";
      readonly requestId: string;
      readonly inputTaskId?: string;
      readonly modelUrl?: string;
      readonly faceCount: number;
    }
  | {
      readonly kind: "creative-lab";
      readonly requestId: string;
      readonly merchType: MeshyCreativeLabMerchType;
      readonly imageUrl?: string;
      readonly prompt?: string;
      readonly headSizeMm?: number;
    }
  | {
      readonly kind: "printability";
      readonly requestId: string;
      readonly inputTaskId?: string;
      readonly modelUrl?: string;
      readonly targetHeightMm?: number;
    }
  | {
      readonly kind: "multicolor-3mf";
      readonly requestId: string;
      readonly inputTaskId?: string;
      readonly modelUrl?: string;
      readonly maxColors?: number;
    };

export interface MeshyBuiltPostProcess {
  readonly endpoint: string;
  readonly body: Readonly<Record<string, unknown>>;
  readonly estimatedCredits: number;
}

export type JsonRecord = Record<string, unknown>;

export const MESHY_TASK_ID_REGEX = /^(?!\.{1,2}$)[A-Za-z0-9._-]{1,128}$/u;
export const MESHY_ALLOWED_TASK_ENDPOINTS = new Set<string>([
  MESHY_TASKS_ENDPOINT,
  "/openapi/v2/text-to-3d",
  "/openapi/v2/image-to-3d",
  "/openapi/v2/multi-image-to-3d",
  "/openapi/v2/retexture",
  ...Object.values(MESHY_POST_PROCESS_ENDPOINTS),
  // 저장된 이전 작업의 subscriptionKey도 공통 Tasks 경로로 조회한다.
  "/openapi/v1/image-to-3d",
  "/openapi/v1/multi-image-to-3d",
  "/openapi/v1/retexture",
  "/openapi/v1/remesh",
  "/openapi/v1/rigging",
  "/openapi/v1/animation",
  "/openapi/v1/animations",
  "/openapi/v1/uv-unwrap",
  "/openapi/v1/printability",
  "/openapi/v1/multicolor-3mf",
  "/openapi/v1/print/analyze",
  "/openapi/v1/print/multi-color",
]);

export function recordOf(value: unknown): JsonRecord | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as JsonRecord)
    : null;
}

export function boundedString(value: unknown, maxLength = 512): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, maxLength) : null;
}

function trimmedString(value: unknown): string | null {
  return typeof value === "string" ? value.trim() || null : null;
}

export function isLocalHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/\.+$/u, "");
  return lower === "localhost" || lower === "127.0.0.1" || lower === "::1" || lower === "[::1]";
}

function isPrivateOrRestrictedHost(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/gu, "").replace(/\.+$/u, "");
  if (!lower || lower === "0.0.0.0" || lower === "::" || lower === "metadata.google.internal" || lower === "metadata") {
    return true;
  }
  if (lower.endsWith(".local") || lower.endsWith(".internal") || lower.endsWith(".localhost")) {
    return true;
  }
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/u.exec(lower);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    if (a === 0 || a === 10 || a === 127 || (a === 169 && b === 254)) return true;
    if ((a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) return true;
    if ((a === 100 && b >= 64 && b <= 127) || a >= 224) return true;
    return false;
  }
  if (lower.includes(":")) {
    return lower === "::1" || lower.startsWith("fc") || lower.startsWith("fd") || lower.startsWith("fe80") || lower.startsWith("::ffff:");
  }
  return false;
}

export function assertSafeMeshyUrl(
  rawUrl: string,
  options: { readonly allowLocalhost: boolean; readonly allowedExactHost?: string; readonly label: string },
): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Studio3dGenerationProviderError({ code: "invalid-request", message: `${options.label} must be a valid URL.` });
  }
  if (parsed.username || parsed.password) {
    throw new Studio3dGenerationProviderError({ code: "invalid-request", message: `${options.label} must not embed credentials.` });
  }
  const isLocal = isLocalHostname(parsed.hostname);
  if (parsed.protocol !== "https:" && !(options.allowLocalhost && isLocal && parsed.protocol === "http:")) {
    throw new Studio3dGenerationProviderError({ code: "invalid-request", message: `${options.label} must use HTTPS.` });
  }
  if (!isLocal && isPrivateOrRestrictedHost(parsed.hostname)) {
    throw new Studio3dGenerationProviderError({ code: "invalid-request", message: `${options.label} targets a restricted network address.` });
  }
  if (isLocal && !options.allowLocalhost) {
    throw new Studio3dGenerationProviderError({ code: "invalid-request", message: `${options.label} cannot target localhost.` });
  }
  if (options.allowedExactHost && parsed.hostname.toLowerCase() !== options.allowedExactHost.toLowerCase()) {
    throw new Studio3dGenerationProviderError({ code: "invalid-response", message: `${options.label} redirected to an unauthorized host.` });
  }
  return parsed;
}

export function sanitizeMeshyBaseUrl(value: string | undefined): {
  readonly baseUrl: string;
  readonly host: string;
  readonly allowLocalhost: boolean;
} {
  const parsed = assertSafeMeshyUrl(value?.trim() || MESHY_3D_DEFAULT_BASE_URL, {
    allowLocalhost: true,
    label: "Meshy provider URL",
  });
  if (parsed.search || parsed.hash) {
    throw new Studio3dGenerationProviderError({
      code: "invalid-request",
      message: "Meshy provider URL must not include query or fragment parameters.",
    });
  }
  return {
    baseUrl: parsed.toString().replace(/\/+$/u, ""),
    host: parsed.hostname.toLowerCase(),
    allowLocalhost: isLocalHostname(parsed.hostname),
  };
}

export function redactSensitiveMessage(message: string, apiKey: string): string {
  let clean = apiKey ? message.split(apiKey).join("[redacted]") : message;
  clean = clean.replace(/https?:\/\/[^\s"'<>]+/giu, "[redacted-url]");
  clean = clean.replace(/\b(?:Bearer\s+[A-Za-z0-9._-]+|(?:msy|sk|tsk)_[A-Za-z0-9_-]{6,})\b/gu, "[redacted]");
  return clean.slice(0, 240);
}

export function isMeshy3dCreditsExhaustedError(error: unknown): boolean {
  return (
    error instanceof Studio3dGenerationProviderError &&
    (error.providerCode === MESHY_3D_CREDITS_EXHAUSTED_PROVIDER_CODE ||
      error.providerCode === "insufficient_credits" || error.providerCode === "credit_limit_reached")
  );
}

export function getMeshyCreativeLabCreditCost(merchType: MeshyCreativeLabMerchType): number {
  const cost = MESHY_CREATIVE_LAB_CREDIT_COSTS[merchType];
  if (typeof cost !== "number") {
    throw new Studio3dGenerationProviderError({
      code: "invalid-request",
      message: `Unsupported Meshy creative-lab merch type: ${String(merchType)}.`,
    });
  }
  return cost;
}

export function assertValidGlbV2Bytes(bytes: Uint8Array): void {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < 20) {
    throw new Studio3dGenerationProviderError({
      code: "invalid-response",
      message: "Meshy artifact payload is smaller than a valid GLB header.",
    });
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== 0x46546c67 || view.getUint32(4, true) !== 2) {
    throw new Studio3dGenerationProviderError({
      code: "invalid-response",
      message: "Meshy artifact payload does not match GLB v2 magic bytes.",
    });
  }
  if (view.getUint32(8, true) !== bytes.byteLength) {
    throw new Studio3dGenerationProviderError({
      code: "invalid-response",
      message: "Meshy GLB container length header does not match payload bytes.",
    });
  }
}

export function parseMeshyAiModel(value: unknown): MeshyAiModel {
  if (value === undefined || value === null || value === "") return "latest";
  if (typeof value === "string" && (MESHY_AI_MODELS as readonly string[]).includes(value)) {
    return value as MeshyAiModel;
  }
  throw new Studio3dGenerationProviderError({ code: "invalid-request", message: "Unsupported Meshy ai_model option." });
}

export function resolveMeshyGeometryOptions(input: {
  aiModel: MeshyAiModel;
  modelType: unknown;
  topology: "quad" | "triangle";
  targetFaceCount: number | undefined;
  multiview?: boolean;
  useStableGeometry?: boolean;
}) {
  const smartModel = input.aiModel === "meshy-t2" || input.aiModel === "meshy-t2.5";
  const smart = smartModel || input.modelType === "smart-topology" || input.modelType === "lowpoly";
  if (smart && (input.multiview || input.topology === "quad" || (!smartModel && input.aiModel !== "latest"))) {
    throw new Studio3dGenerationProviderError({
      code: "invalid-request",
      message: "Meshy Smart Topology requires text or single-image generation, triangle output, and a Smart Topology model.",
    });
  }
  // Unset geometry keeps the standard import budget; explicit latest remains an opt-in.
  const model = smart
    ? (smartModel ? input.aiModel : "meshy-t2.5")
    : (input.useStableGeometry || input.aiModel === "meshy-7" ? "meshy-7.1" : input.aiModel);
  const target = input.targetFaceCount;
  const max = model === "meshy-t2" ? 15_000 : model === "meshy-t2.5" ? 30_000 : 300_000;
  return {
    ai_model: model,
    topology: input.topology,
    ...(typeof target === "number" ? { target_polycount: assertMeshyTargetPolycount(target, "targetFaceCount", max) } : {}),
  };
}

function assertMeshyTargetPolycount(value: unknown, label: string, max: number): number {
  const count = assertPositiveFiniteInt(value, label, max);
  if (count < 100) {
    throw new Studio3dGenerationProviderError({ code: "invalid-request", message: `Meshy ${label} requires at least 100 faces.` });
  }
  return count;
}

export function assertPositiveFiniteInt(value: unknown, label: string, max?: number): number {
  if (typeof value !== "number" || !Number.isFinite(value) || !Number.isInteger(value) || value <= 0) {
    throw new Studio3dGenerationProviderError({ code: "invalid-request", message: `${label} must be a positive integer.` });
  }
  if (max !== undefined && value > max) {
    throw new Studio3dGenerationProviderError({ code: "invalid-request", message: `${label} exceeds maximum limit of ${max}.` });
  }
  return value;
}

export function validateMeshyInputBinary(
  binary: Studio3dGenerationBinary,
  label: string,
  maxBytes: number,
  expected: "image" | "model",
): void {
  const filename = boundedString(binary.filename, 180);
  if (!filename || filename.includes("/") || filename.includes("\\") || filename.includes("\0")) {
    throw new Studio3dGenerationProviderError({ code: "invalid-request", message: `${label} filename is invalid.` });
  }
  if (!(binary.bytes instanceof Uint8Array) || binary.bytes.byteLength < 1 || binary.bytes.byteLength > maxBytes) {
    throw new Studio3dGenerationProviderError({ code: "invalid-request", message: `${label} exceeds the 10 MiB byte limit or is empty.` });
  }
  if (expected === "image" && !binary.mimeType.trim().toLowerCase().startsWith("image/")) {
    throw new Studio3dGenerationProviderError({ code: "invalid-request", message: `${label} must be an image.` });
  }
  if (expected === "model") assertValidGlbV2Bytes(binary.bytes);
}

export function toMeshyDataUri(binary: Studio3dGenerationBinary): string {
  return `data:${binary.mimeType.trim()};base64,${Buffer.from(binary.bytes).toString("base64")}`;
}

export function buildMeshyPostProcessRequest(spec: MeshyPostProcessRequest, allowLocalhost = false): MeshyBuiltPostProcess {
  const safeModelRef = (inputTaskId?: string, modelUrl?: string): Record<string, unknown> => {
    const id = trimmedString(inputTaskId);
    const url = boundedString(modelUrl, 2048);
    if (Boolean(id) === Boolean(url)) {
      throw new Studio3dGenerationProviderError({
        code: "invalid-request",
        message: `Meshy ${spec.kind} requires exactly one of inputTaskId or modelUrl.`,
      });
    }
    if (id) {
      if (!MESHY_TASK_ID_REGEX.test(id)) {
        throw new Studio3dGenerationProviderError({ code: "invalid-request", message: "Invalid Meshy inputTaskId." });
      }
      return { input_task_id: id };
    }
    return { model_url: assertSafeMeshyUrl(url!, { allowLocalhost, label: "Meshy modelUrl" }).toString() };
  };

  if (spec.kind === "remesh") {
    if (spec.originAt !== undefined) {
      throw new Studio3dGenerationProviderError({
        code: "invalid-request",
        message: "Meshy v2 Remesh does not accept originAt. Move the origin with a separate Resize task after remeshing.",
      });
    }
    const targetPolycount = spec.targetPolycount !== undefined
      ? assertMeshyTargetPolycount(spec.targetPolycount, "targetPolycount", 300_000)
      : undefined;
    return {
      endpoint: MESHY_POST_PROCESS_ENDPOINTS.remesh,
      estimatedCredits: 5,
      body: Object.freeze({
        ...safeModelRef(spec.inputTaskId, spec.modelUrl),
        topology: spec.topology ?? "quad",
        ...(targetPolycount !== undefined ? { target_polycount: targetPolycount } : {}),
        ...(spec.targetFormats?.length ? { target_formats: [...spec.targetFormats] } : {}),
      }),
    };
  }
  if (spec.kind === "rigging") {
    assertPositiveFiniteInt(spec.faceCount, "rigging faceCount", MESHY_3D_RIGGING_MAX_FACES);
    if (spec.heightMeters !== undefined && (!Number.isFinite(spec.heightMeters) || spec.heightMeters <= 0 || spec.heightMeters > 10)) {
      throw new Studio3dGenerationProviderError({ code: "invalid-request", message: "rigging heightMeters is out of range." });
    }
    if (spec.textureImageUrl !== undefined) {
      throw new Studio3dGenerationProviderError({
        code: "invalid-request",
        message: "Meshy v2 Rigging does not accept textureImageUrl. Use the input task's textures or embed textures in the GLB.",
      });
    }
    return {
      endpoint: MESHY_POST_PROCESS_ENDPOINTS.rigging,
      estimatedCredits: 5,
      body: Object.freeze({
        ...safeModelRef(spec.inputTaskId, spec.modelUrl),
        // v1 기본 크기와 뼈 이름을 유지한다. v2 기본 골격은 mixamo다.
        height_meters: spec.heightMeters ?? 1.7,
        skeleton_template: "meshyrig",
      }),
    };
  }
  if (spec.kind === "animation") {
    const rigId = trimmedString(spec.rigTaskId);
    if (!rigId || !MESHY_TASK_ID_REGEX.test(rigId)) {
      throw new Studio3dGenerationProviderError({ code: "invalid-request", message: "Invalid Meshy rigTaskId." });
    }
    if (!Number.isInteger(spec.actionId) || spec.actionId < 0) {
      throw new Studio3dGenerationProviderError({ code: "invalid-request", message: "animation actionId must be a non-negative integer." });
    }
    return {
      endpoint: MESHY_POST_PROCESS_ENDPOINTS.animation,
      estimatedCredits: 3,
      body: Object.freeze({
        rig_task_id: rigId,
        action_id: spec.actionId,
        ...(spec.fps ? { post_process: { operation_type: "change_fps", fps: spec.fps } } : {}),
      }),
    };
  }
  if (spec.kind === "uv-unwrap") {
    assertPositiveFiniteInt(spec.faceCount, "uv-unwrap faceCount", MESHY_3D_UV_UNWRAP_MAX_FACES);
    return {
      endpoint: MESHY_POST_PROCESS_ENDPOINTS["uv-unwrap"],
      estimatedCredits: 5,
      body: Object.freeze({ ...safeModelRef(spec.inputTaskId, spec.modelUrl) }),
    };
  }
  if (spec.kind === "creative-lab") {
    const cost = getMeshyCreativeLabCreditCost(spec.merchType);
    const imgUrl = spec.imageUrl
      ? assertSafeMeshyUrl(spec.imageUrl, { allowLocalhost, label: "creative-lab imageUrl" }).toString()
      : undefined;
    const prompt = boundedString(spec.prompt, 1024);
    if (!imgUrl && !prompt) {
      throw new Studio3dGenerationProviderError({ code: "invalid-request", message: "Meshy creative-lab requires imageUrl or prompt." });
    }
    if (spec.merchType === "keycap") {
      if (typeof spec.headSizeMm !== "number" || !Number.isFinite(spec.headSizeMm) || spec.headSizeMm < 10 || spec.headSizeMm > 40) {
        throw new Studio3dGenerationProviderError({
          code: "invalid-request",
          message: "Meshy creative-lab keycap requires headSizeMm within 10..40mm.",
        });
      }
    }
    return {
      endpoint: MESHY_POST_PROCESS_ENDPOINTS["creative-lab"],
      estimatedCredits: cost,
      body: Object.freeze({
        merch_type: spec.merchType,
        ...(imgUrl ? { image_url: imgUrl } : {}),
        ...(prompt ? { prompt } : {}),
        ...(spec.headSizeMm !== undefined ? { head_size_mm: spec.headSizeMm } : {}),
      }),
    };
  }
  if (spec.kind === "printability") {
    if (spec.targetHeightMm !== undefined && (!Number.isFinite(spec.targetHeightMm) || spec.targetHeightMm < 1 || spec.targetHeightMm > 1000)) {
      throw new Studio3dGenerationProviderError({ code: "invalid-request", message: "printability targetHeightMm must be within 1..1000mm." });
    }
    return {
      endpoint: MESHY_POST_PROCESS_ENDPOINTS.printability,
      estimatedCredits: 0,
      body: Object.freeze({
        ...safeModelRef(spec.inputTaskId, spec.modelUrl),
        ...(spec.targetHeightMm !== undefined ? { intended_print_height_mm: spec.targetHeightMm } : {}),
      }),
    };
  }
  const maxColors = spec.maxColors !== undefined ? assertPositiveFiniteInt(spec.maxColors, "maxColors", 16) : 4;
  return {
    endpoint: MESHY_POST_PROCESS_ENDPOINTS["multicolor-3mf"],
    estimatedCredits: 10,
    body: Object.freeze({ ...safeModelRef(spec.inputTaskId, spec.modelUrl), max_colors: maxColors }),
  };
}

export function parseMeshyRetryAfterMs(value: string | null | undefined): number | null {
  const seconds = value?.trim() ? Number(value) : NaN;
  return Number.isFinite(seconds) && seconds >= 0
    ? Math.min(300_000, Math.max(1_000, Math.round(seconds * 1_000)))
    : null;
}

export function mapMeshyTaskFailure(
  taskError: unknown,
  apiKey: string,
  rawStatus = "FAILED",
): Studio3dGenerationProviderError {
  const detail = recordOf(taskError);
  const rawCode = trimmedString(detail?.code) ?? trimmedString(detail?.type) ?? rawStatus;
  const message = trimmedString(detail?.message) ?? `Meshy 3D task ended with status: ${rawStatus}.`;
  return new Studio3dGenerationProviderError({
    code: "generation-failed",
    message: redactSensitiveMessage(message, apiKey),
    providerCode: redactSensitiveMessage(rawCode, apiKey).slice(0, 120),
    // 종료된 작업은 다시 조회해도 성공하지 않는다. 새 유료 작업은 자동으로 만들지 않는다.
    retryable: false,
  });
}

export function mapMeshyFailure(
  status: number,
  payload: JsonRecord,
  apiKey: string,
  retryAfterHeader?: string | null,
): Studio3dGenerationProviderError {
  const rawCode = trimmedString(payload.code) ?? trimmedString(payload.error);
  const rawType = trimmedString(payload.type);
  const rawMsg = trimmedString(payload.message) ?? rawCode ?? `Meshy rejected the request with HTTP ${status}.`;
  const providerCode = rawCode ?? rawType;
  const safeCode = providerCode ? redactSensitiveMessage(providerCode, apiKey).slice(0, 120) : null;
  const knownType = rawType !== null && [
    "invalid_input", "timeout", "service_unavailable", "server_error", "authentication_error",
    "insufficient_credits", "permission_denied", "not_found", "conflict", "rate_limited",
  ].includes(rawType);
  if (
    rawType === "authentication_error" || rawCode === "api_key_missing" || rawCode === "api_key_invalid" ||
    (!knownType && status === 401)
  ) {
    return new Studio3dGenerationProviderError({
      code: "authentication",
      message: "Meshy 3D authentication failed.",
      responseStatus: status,
      providerCode: safeCode,
    });
  }
  // v2의 402에는 요금제 제한도 포함된다. 이전 응답의 PaymentRequired만 별도로 호환한다.
  const legacyPaymentRequired = status === 402 && !rawType && (!rawCode || rawCode === "PaymentRequired");
  if (
    rawType === "insufficient_credits" || rawCode === "insufficient_credits" || rawCode === "credit_limit_reached" ||
    legacyPaymentRequired
  ) {
    return new Studio3dGenerationProviderError({
      code: "provider-rejected",
      message: "Meshy 3D credits are exhausted.",
      retryable: false,
      responseStatus: status,
      providerCode: MESHY_3D_CREDITS_EXHAUSTED_PROVIDER_CODE,
    });
  }
  if (
    rawType === "rate_limited" || rawCode === "rate_limit_exceeded" || rawCode === "pending_task_limit_reached" ||
    rawCode === "concurrent_task_limit_reached" || (!knownType && status === 429)
  ) {
    return new Studio3dGenerationProviderError({
      code: "rate-limited",
      message: "Meshy 3D rate limit was reached.",
      retryable: true,
      responseStatus: status,
      retryAfterMs: parseMeshyRetryAfterMs(retryAfterHeader),
      providerCode: safeCode,
    });
  }
  if (
    rawType === "server_error" || rawType === "service_unavailable" || rawCode === "internal_error" ||
    rawCode === "service_unavailable" || (!knownType && status >= 500)
  ) {
    return new Studio3dGenerationProviderError({
      code: "provider-unavailable",
      message: "Meshy 3D is temporarily unavailable.",
      retryable: true,
      responseStatus: status,
      providerCode: safeCode,
    });
  }
  if (rawType === "timeout") {
    return new Studio3dGenerationProviderError({
      code: "timeout",
      message: "Meshy 3D request timed out.",
      retryable: true,
      responseStatus: status,
      providerCode: safeCode,
    });
  }
  return new Studio3dGenerationProviderError({
    code: "provider-rejected",
    message: redactSensitiveMessage(rawMsg, apiKey),
    retryable: false,
    responseStatus: status,
    providerCode: safeCode,
  });
}

export function normalizeMeshyState(rawStatus: string): Studio3dGenerationJobState {
  const upper = rawStatus.toUpperCase();
  if (upper === "SUCCEEDED" || upper === "COMPLETED") return "succeeded";
  if (upper === "FAILED" || upper === "EXPIRED" || upper === "CANCELED" || upper === "CANCELLED") return "failed";
  if (upper === "PENDING" || upper === "QUEUED") return "queued";
  return "running";
}

export function extractMeshyTaskEndpoint(job: Studio3dGenerationJobIdentity): string {
  if (!MESHY_ALLOWED_TASK_ENDPOINTS.has(job.subscriptionKey)) {
    throw new Studio3dGenerationProviderError({
      code: "invalid-request",
      message: "Meshy task subscriptionKey endpoint is not allowlisted.",
    });
  }
  if (!MESHY_TASK_ID_REGEX.test(job.taskUuid)) {
    throw new Studio3dGenerationProviderError({ code: "invalid-request", message: "Meshy taskUuid format is invalid." });
  }
  return job.subscriptionKey === MESHY_POST_PROCESS_ENDPOINTS["creative-lab"]
    ? job.subscriptionKey
    : MESHY_TASKS_ENDPOINT;
}
