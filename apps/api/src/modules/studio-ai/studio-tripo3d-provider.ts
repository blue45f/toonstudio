import {
  STUDIO_3D_GENERATION_PROVIDER_CONTRACT_VERSION,
  Studio3dGenerationProviderError,
  type Studio3dGenerationArtifacts,
  type Studio3dGenerationCapabilities,
  type Studio3dGenerationJobIdentity,
  type Studio3dGenerationJobProgress,
  type Studio3dGenerationProgress,
  type Studio3dGenerationProvider,
  type Studio3dGenerationRequest,
  type Studio3dGenerationSubmission,
} from "./studio-3d-generation-provider";
import {
  TRIPO_3D_CREDITS_EXHAUSTED_PROVIDER_CODE,
  TRIPO_3D_MAX_ARTIFACT_BYTES,
  assertSafeHttpsUrl,
  assertSafeTripoUrl,
  boundedString,
  extractTripoModelUrl,
  fetchTripoWithSafeRedirects,
  isPrivateOrRestrictedHost,
  mapTripoFailure,
  normalizeTripoState,
  readBoundedTripoResponseBytes,
  recordOf,
  redactTripoSensitiveMessage,
  sanitizeTripoBaseUrl,
  type Tripo3dHttpFetch,
  type TripoJsonRecord,
} from "./studio-tripo3d-http";
import {
  TRIPO_STUDIO_ADVANCED_TASK_KINDS,
  TRIPO_STUDIO_CAPABILITY_DESCRIPTORS,
  TRIPO_STUDIO_MAX_SMART_LOW_POLY_PARTS,
  TRIPO_STUDIO_MOTION_SEGMENT_MAX,
  TRIPO_STUDIO_MOTION_SEGMENT_MIN,
  TRIPO_STUDIO_TOOL_COUNT,
  TRIPO_STUDIO_ZERO_CREDIT_TOOLS,
  TRIPO_TASK_ID_REGEX,
  buildTripoStudioTaskPayload,
  type TripoStudioAdvancedTaskKind,
  type TripoStudioAdvancedTaskRequest,
  type TripoStudioBuiltTask,
  type TripoStudioCapabilitiesSummary,
  type TripoStudioCapabilityCategory,
  type TripoStudioCapabilityDescriptor,
} from "./studio-tripo3d-studio-protocol";

export {
  TRIPO_3D_CREDITS_EXHAUSTED_PROVIDER_CODE,
  TRIPO_3D_MAX_ARTIFACT_BYTES,
  TRIPO_STUDIO_ADVANCED_TASK_KINDS,
  TRIPO_STUDIO_CAPABILITY_DESCRIPTORS,
  TRIPO_STUDIO_MAX_SMART_LOW_POLY_PARTS,
  TRIPO_STUDIO_MOTION_SEGMENT_MAX,
  TRIPO_STUDIO_MOTION_SEGMENT_MIN,
  TRIPO_STUDIO_TOOL_COUNT,
  TRIPO_STUDIO_ZERO_CREDIT_TOOLS,
  TRIPO_TASK_ID_REGEX,
  assertSafeHttpsUrl,
  assertSafeTripoUrl,
  buildTripoStudioTaskPayload,
  isPrivateOrRestrictedHost,
  redactTripoSensitiveMessage,
  type TripoStudioAdvancedTaskKind,
  type TripoStudioAdvancedTaskRequest,
  type TripoStudioBuiltTask,
  type TripoStudioCapabilitiesSummary,
  type TripoStudioCapabilityCategory,
  type TripoStudioCapabilityDescriptor,
};

export const TRIPO_3D_PROVIDER_ID = "tripo-3d" as const;
export const TRIPO_3D_OPENAPI_DEFAULT_BASE_URL = "https://api.tripo3d.ai" as const;

export type Tripo3dModelVersion =
  | "H3.1-20260901"
  | "v3.1-20260211"
  | "P1-20260311"
  | "P2-20260801"
  | "v3.0-20250812"
  | "v2.5-20250123";

const DEFAULT_TIMEOUT_MS = 60_000;
const DEFAULT_FIRST_POLL_DELAY_MS = 2_000;
const DEFAULT_MAX_POLL_DELAY_MS = 10_000;
const DEFAULT_DEADLINE_MS = 15 * 60_000;
const DEFAULT_MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_JSON_RESPONSE_BYTES = 5 * 1024 * 1024;

const LOW_POLY_PROMPT_REGEX =
  /\b(low[-_\s]?poly|lowpoly|stylized\s+game\s+prop|mobile\s+mesh)\b|로우\s*폴리|저폴리곤/iu;

export type Tripo3dFetch = Tripo3dHttpFetch;

export interface Tripo3dProviderConfig {
  readonly apiKey: string;
  readonly baseUrl?: string;
  readonly timeoutMs?: number;
  readonly maxImageBytes?: number;
  readonly maxArtifactBytes?: number;
  readonly fetchImpl?: Tripo3dFetch;
  readonly now?: () => number;
}

export interface Tripo3dArtifactsWithBinary extends Studio3dGenerationArtifacts {
  readonly bytes: Uint8Array;
  readonly mimeType: string;
  readonly filename: string;
}

type JsonRecord = TripoJsonRecord;


export function isTripo3dCreditsExhaustedError(error: unknown): boolean {
  return (
    error instanceof Studio3dGenerationProviderError &&
    (error.responseStatus === 402 ||
      error.providerCode === TRIPO_3D_CREDITS_EXHAUSTED_PROVIDER_CODE)
  );
}

export function selectTripo3dModelVersion(options: {
  readonly requestedModel?: unknown;
  readonly prompt?: string;
  readonly quad?: boolean;
  readonly smartLowPoly?: boolean;
}): Tripo3dModelVersion {
  if (
    options.requestedModel === "H3.1-20260901" ||
    options.requestedModel === "h3.1" ||
    options.requestedModel === "tripo-h3.1"
  ) {
    return "H3.1-20260901";
  }
  if (
    options.requestedModel === "v3.1-20260211" ||
    options.requestedModel === "P1-20260311" ||
    options.requestedModel === "P2-20260801" ||
    options.requestedModel === "v3.0-20250812" ||
    options.requestedModel === "v2.5-20250123"
  ) {
    return options.requestedModel;
  }
  const isLowPoly =
    Boolean(options.smartLowPoly) ||
    (typeof options.prompt === "string" && LOW_POLY_PROMPT_REGEX.test(options.prompt));
  if (isLowPoly) {
    return options.quad ? "P2-20260801" : "P1-20260311";
  }
  return "v3.1-20260211";
}

function clampFaceLimit(
  requested: unknown,
  modelVersion: Tripo3dModelVersion,
  quad: boolean,
): number | undefined {
  if (typeof requested !== "number" || !Number.isFinite(requested) || requested <= 0) {
    return undefined;
  }
  if (modelVersion === "P1-20260311") {
    return Math.max(50, Math.min(20_000, Math.round(requested)));
  }
  if (modelVersion === "P2-20260801") {
    const max = quad ? 25_000 : 50_000;
    return Math.max(48, Math.min(max, Math.round(requested)));
  }
  const max = quad ? 150_000 : 2_000_000;
  return Math.max(1_000, Math.min(max, Math.round(requested)));
}


export class Tripo3dProvider implements Studio3dGenerationProvider {
  readonly providerId = TRIPO_3D_PROVIDER_ID;
  readonly #apiKey: string;
  readonly #baseUrl: string;
  readonly #baseHost: string;
  readonly #allowLocalhost: boolean;
  readonly #timeoutMs: number;
  readonly #maxImageBytes: number;
  readonly #maxArtifactBytes: number;
  readonly #fetch: Tripo3dFetch;
  readonly #now: () => number;

  constructor(config: Tripo3dProviderConfig) {
    const rawKey = config.apiKey.trim();
    this.#apiKey = rawKey.startsWith("tripo:") ? rawKey.slice("tripo:".length).trim() : rawKey;
    const base = sanitizeTripoBaseUrl(config.baseUrl, TRIPO_3D_OPENAPI_DEFAULT_BASE_URL);
    this.#baseUrl = base.baseUrl;
    this.#baseHost = base.host;
    this.#allowLocalhost = base.allowLocalhost;
    this.#timeoutMs =
      typeof config.timeoutMs === "number" &&
      Number.isFinite(config.timeoutMs) &&
      config.timeoutMs >= 1_000
        ? Math.round(config.timeoutMs)
        : DEFAULT_TIMEOUT_MS;
    this.#maxImageBytes = config.maxImageBytes ?? DEFAULT_MAX_IMAGE_BYTES;
    this.#maxArtifactBytes =
      typeof config.maxArtifactBytes === "number" &&
      Number.isFinite(config.maxArtifactBytes) &&
      config.maxArtifactBytes >= 1
        ? Math.min(TRIPO_3D_MAX_ARTIFACT_BYTES, Math.round(config.maxArtifactBytes))
        : TRIPO_3D_MAX_ARTIFACT_BYTES;
    this.#fetch = config.fetchImpl ?? fetch;
    this.#now = config.now ?? Date.now;
  }

  async capabilities(): Promise<Studio3dGenerationCapabilities> {
    return {
      schemaVersion: STUDIO_3D_GENERATION_PROVIDER_CONTRACT_VERSION,
      providerId: this.providerId,
      modes: ["text-to-3d", "image-to-3d", "multiview-to-3d", "texture-only"],
      maxImages: 4,
      supportedFormats: ["glb"],
      supportsCancellation: false,
      firstPollDelayMs: DEFAULT_FIRST_POLL_DELAY_MS,
      maxPollDelayMs: DEFAULT_MAX_POLL_DELAY_MS,
      deadlineMs: DEFAULT_DEADLINE_MS,
    };
  }

  /**
   * Tripo Studio 39-도구 생태계 중 0크레딧 전처리·입출력과 파츠 분할·자동 리깅·모션·4K/8K 업스케일
   * 기능 메타데이터를 반환한다. 기존 OpenAPI `capabilities()` 계약을 깨지 않고 확장한다.
   */
  studioCapabilities(): TripoStudioCapabilitiesSummary {
    return Object.freeze({
      providerId: this.providerId,
      studioToolCount: TRIPO_STUDIO_TOOL_COUNT,
      supportsAutoRig: true as const,
      maxSmartLowPolyParts: TRIPO_STUDIO_MAX_SMART_LOW_POLY_PARTS,
      zeroCreditTools: TRIPO_STUDIO_ZERO_CREDIT_TOOLS,
      descriptors: TRIPO_STUDIO_CAPABILITY_DESCRIPTORS,
    });
  }

  /**
   * Tripo Studio 고급 작업(파츠 분할·0cr 메우기·128파츠 로우폴리·자동 리깅·텍스트 모션·리타겟·4K/8K 업스케일·
   * PBR·0cr 멀티뷰/이미지 분할·0cr 입출력)을 검증 후 제출한다. 원문 API 키나 서명 URL은 반환·오류에 노출하지 않는다.
   */
  async submitStudioTask(
    request: TripoStudioAdvancedTaskRequest,
    signal: AbortSignal,
  ): Promise<Studio3dGenerationSubmission> {
    this.#assertConfigured();
    const built = buildTripoStudioTaskPayload(request);
    const { response, payload } = await this.#requestJson(
      `${this.#baseUrl}${built.endpoint}`,
      {
        method: "POST",
        headers: this.#authHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify(built.body),
      },
      signal,
    );
    if (!response.ok || (typeof payload.code === "number" && payload.code !== 0)) {
      throw mapTripoFailure(response.status, payload, this.#apiKey);
    }
    const data = recordOf(payload.data);
    const taskUuid =
      boundedString(data?.task_id, 128) ??
      boundedString(data?.asset_id, 128) ??
      boundedString(payload.task_id, 128);
    if (!taskUuid || !TRIPO_TASK_ID_REGEX.test(taskUuid)) {
      throw new Studio3dGenerationProviderError({
        code: "invalid-response",
        message: `Tripo Studio ${built.kind} submission did not return a valid task_id.`,
        responseStatus: response.status,
      });
    }
    return {
      schemaVersion: STUDIO_3D_GENERATION_PROVIDER_CONTRACT_VERSION,
      providerId: this.providerId,
      requestId: request.requestId,
      taskUuid,
      subscriptionKey: built.mcpToolName,
      jobUuids: [taskUuid],
      consumedCredits: built.zeroCredit ? 0 : null,
      submittedAt: new Date(this.#now()).toISOString(),
    };
  }

  #assertConfigured(): void {
    if (!this.#apiKey) {
      throw new Studio3dGenerationProviderError({
        code: "not-configured",
        message: "Tripo 3D API key is not configured.",
      });
    }
  }

  #authHeaders(extra?: Readonly<Record<string, string>>): Record<string, string> {
    return {
      Authorization: `Bearer ${this.#apiKey}`,
      Accept: "application/json",
      ...extra,
    };
  }

  async #fetchWithSafeRedirects(
    initialUrl: string,
    init: RequestInit,
    signal: AbortSignal,
    options: {
      readonly allowLocalhost: boolean;
      readonly restrictToApiHost: boolean;
      readonly stripAuthOnCrossOrigin: boolean;
      readonly errorCode: "invalid-request" | "invalid-response";
      readonly label: string;
    },
  ): Promise<Response> {
    return fetchTripoWithSafeRedirects({
      fetchImpl: this.#fetch,
      apiKey: this.#apiKey,
      timeoutMs: this.#timeoutMs,
      initialUrl,
      init,
      signal,
      allowLocalhost: options.allowLocalhost,
      allowedExactHost: options.restrictToApiHost ? this.#baseHost : undefined,
      stripAuthOnCrossOrigin: options.stripAuthOnCrossOrigin,
      errorCode: options.errorCode,
      label: options.label,
    });
  }

  async #requestJson(
    url: string,
    init: RequestInit,
    signal: AbortSignal,
  ): Promise<{ readonly response: Response; readonly payload: JsonRecord }> {
    const streamAbort = new AbortController();
    const requestSignal = AbortSignal.any([signal, streamAbort.signal]);
    const response = await this.#fetchWithSafeRedirects(url, init, requestSignal, {
      allowLocalhost: this.#allowLocalhost,
      restrictToApiHost: true,
      stripAuthOnCrossOrigin: true,
      errorCode: "invalid-request",
      label: "Tripo 3D request URL",
    });
    const rawBytes = await readBoundedTripoResponseBytes(
      response,
      MAX_JSON_RESPONSE_BYTES,
      streamAbort,
      this.#apiKey,
      "Tripo 3D JSON response",
    );
    const text = new TextDecoder().decode(rawBytes);
    let payload: JsonRecord = {};
    if (text.trim()) {
      try {
        const parsed = JSON.parse(text) as unknown;
        payload = recordOf(parsed) ?? { data: parsed };
      } catch {
        throw new Studio3dGenerationProviderError({
          code: "invalid-response",
          message: "Tripo 3D returned a non-JSON response.",
          responseStatus: response.status,
        });
      }
    }
    return { response, payload };
  }

  async #uploadImageToken(
    image: { readonly filename: string; readonly mimeType: string; readonly bytes: Uint8Array },
    signal: AbortSignal,
  ): Promise<{ readonly fileToken: string; readonly fileType: string }> {
    const cleanFilename = boundedString(image.filename, 180);
    if (
      !cleanFilename ||
      cleanFilename.includes("/") ||
      cleanFilename.includes("\\") ||
      cleanFilename.includes("\0")
    ) {
      throw new Studio3dGenerationProviderError({
        code: "invalid-request",
        message: "Tripo 3D image filename is invalid.",
      });
    }
    if (image.bytes.byteLength < 1 || image.bytes.byteLength > this.#maxImageBytes) {
      throw new Studio3dGenerationProviderError({
        code: "invalid-request",
        message: `Tripo 3D image ${cleanFilename} exceeds maximum allowed byte budget.`,
      });
    }
    const form = new FormData();
    form.append(
      "file",
      new Blob([new Uint8Array(image.bytes)], { type: image.mimeType }),
      cleanFilename,
    );
    const { response, payload } = await this.#requestJson(
      `${this.#baseUrl}/v2/openapi/upload/sts`,
      {
        method: "POST",
        headers: this.#authHeaders(),
        body: form,
      },
      signal,
    );
    if (!response.ok || (typeof payload.code === "number" && payload.code !== 0)) {
      throw mapTripoFailure(response.status, payload, this.#apiKey);
    }
    const data = recordOf(payload.data);
    const token = boundedString(data?.image_token) ?? boundedString(data?.file_token);
    if (!token) {
      throw new Studio3dGenerationProviderError({
        code: "invalid-response",
        message: "Tripo 3D upload did not return an image_token.",
        responseStatus: response.status,
      });
    }
    const ext = cleanFilename.split(".").pop()?.toLowerCase() || "png";
    return { fileToken: token, fileType: ext === "jpeg" ? "jpg" : ext };
  }

  async submit(
    request: Studio3dGenerationRequest,
    signal: AbortSignal,
  ): Promise<Studio3dGenerationSubmission> {
    this.#assertConfigured();
    const extOpts = recordOf(request.options) ?? {};
    const quad = request.options?.meshMode === "Quad" || extOpts.quad === true;
    const modelVersion = selectTripo3dModelVersion({
      requestedModel: extOpts.tripoModelVersion ?? request.options?.tier,
      prompt: request.prompt,
      quad,
      smartLowPoly: Boolean(extOpts.smartLowPoly),
    });
    const effectiveQuad = modelVersion === "P1-20260311" ? false : quad;
    const faceLimit = clampFaceLimit(request.options?.targetFaceCount, modelVersion, effectiveQuad);
    const generateTexture = request.options?.material !== "None";
    const pbr = request.options?.material !== "Shaded" && generateTexture;
    const textureQuality =
      request.options?.textureResolution === "High" ||
      request.options?.highDefinitionTexture === true ||
      extOpts.textureQuality === "detailed"
        ? "detailed"
        : "standard";

    const baseGenBody: Record<string, unknown> = {
      model_version: modelVersion,
      texture: generateTexture,
      pbr,
      texture_quality: textureQuality,
      auto_size: Boolean(extOpts.autoSize ?? true),
      ...(effectiveQuad ? { quad: true } : {}),
      ...(faceLimit !== undefined ? { face_limit: faceLimit } : {}),
      ...(typeof request.options?.seed === "number" ? { model_seed: request.options.seed } : {}),
    };
    if (modelVersion !== "P1-20260311") {
      if (extOpts.smartLowPoly) baseGenBody.smart_low_poly = true;
      if (extOpts.generateParts) baseGenBody.generate_parts = true;
      if (extOpts.geometryQuality === "detailed" || request.options?.quality === "high") {
        baseGenBody.geometry_quality = "detailed";
      }
    }

    let endpoint: string;
    let body: Record<string, unknown>;

    if (request.mode === "text-to-3d") {
      const prompt = boundedString(request.prompt, 1024);
      if (!prompt) {
        throw new Studio3dGenerationProviderError({
          code: "invalid-request",
          message: "Tripo 3D text-to-3d requires a non-empty prompt.",
        });
      }
      const poseSuffix =
        extOpts.pose === "T-Pose" || request.options?.taPose === true
          ? ", t-pose:1.0:1.0:1.0:1.0:9.0"
          : extOpts.pose === "A-Pose"
            ? ", a-pose:1.0:1.0:1.0:1.0:9.0"
            : "";
      endpoint = `${this.#baseUrl}/v3/generation/text-to-model`;
      body = { ...baseGenBody, prompt: `${prompt}${poseSuffix}` };
    } else if (request.mode === "image-to-3d") {
      const firstImage = request.images?.[0];
      if (!firstImage) {
        throw new Studio3dGenerationProviderError({
          code: "invalid-request",
          message: "Tripo 3D image-to-3d requires at least one reference image.",
        });
      }
      const uploaded = await this.#uploadImageToken(firstImage, signal);
      endpoint = `${this.#baseUrl}/v3/generation/image-to-model`;
      body = {
        ...baseGenBody,
        file: { type: uploaded.fileType, file_token: uploaded.fileToken },
      };
    } else if (request.mode === "multiview-to-3d") {
      const images = request.images ?? [];
      if (images.length < 2) {
        throw new Studio3dGenerationProviderError({
          code: "invalid-request",
          message: "Tripo 3D multiview-to-3d requires at least 2 view images.",
        });
      }
      const uploadedTokens = await Promise.all(
        images.slice(0, 4).map((img) => this.#uploadImageToken(img, signal)),
      );
      endpoint = `${this.#baseUrl}/v3/generation/multiview-to-model`;
      body = {
        ...baseGenBody,
        files: uploadedTokens.map((u) => ({ type: u.fileType, file_token: u.fileToken })),
      };
    } else if (request.mode === "texture-only") {
      const originalTaskId = boundedString(extOpts.originalModelTaskId, 128);
      if (!originalTaskId || !TRIPO_TASK_ID_REGEX.test(originalTaskId)) {
        throw new Studio3dGenerationProviderError({
          code: "invalid-request",
          message: "Tripo 3D texture-only requires a valid options.originalModelTaskId.",
        });
      }
      endpoint = `${this.#baseUrl}/v3/postprocess/texture`;
      body = {
        original_model_task_id: originalTaskId,
        model_version: "v3.5-20260815",
        texture: true,
        pbr: true,
        texture_quality: textureQuality,
        ...(request.prompt ? { text_prompt: request.prompt.trim() } : {}),
        ...(extOpts.delight || request.options?.textureDelight ? { delight: true } : {}),
      };
    } else {
      throw new Studio3dGenerationProviderError({
        code: "invalid-request",
        message: `Unsupported Tripo 3D generation mode: ${String(request.mode)}.`,
      });
    }

    const { response, payload } = await this.#requestJson(
      endpoint,
      {
        method: "POST",
        headers: this.#authHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify(body),
      },
      signal,
    );
    if (!response.ok || (typeof payload.code === "number" && payload.code !== 0)) {
      throw mapTripoFailure(response.status, payload, this.#apiKey);
    }
    const data = recordOf(payload.data);
    const taskUuid = boundedString(data?.task_id, 128) ?? boundedString(payload.task_id, 128);
    if (!taskUuid || !TRIPO_TASK_ID_REGEX.test(taskUuid)) {
      throw new Studio3dGenerationProviderError({
        code: "invalid-response",
        message: "Tripo 3D submission did not return a valid task_id.",
        responseStatus: response.status,
      });
    }
    return {
      schemaVersion: STUDIO_3D_GENERATION_PROVIDER_CONTRACT_VERSION,
      providerId: this.providerId,
      requestId: request.requestId,
      taskUuid,
      subscriptionKey: modelVersion,
      jobUuids: [taskUuid],
      consumedCredits: null,
      submittedAt: new Date(this.#now()).toISOString(),
    };
  }

  async poll(
    job: Studio3dGenerationJobIdentity,
    signal: AbortSignal,
  ): Promise<Studio3dGenerationProgress> {
    this.#assertConfigured();
    if (!job.taskUuid || !TRIPO_TASK_ID_REGEX.test(job.taskUuid)) {
      throw new Studio3dGenerationProviderError({
        code: "invalid-request",
        message: "Tripo 3D taskUuid format is invalid.",
      });
    }
    const { response, payload } = await this.#requestJson(
      `${this.#baseUrl}/v2/openapi/task/${encodeURIComponent(job.taskUuid)}`,
      { method: "GET", headers: this.#authHeaders() },
      signal,
    );
    if (!response.ok || (typeof payload.code === "number" && payload.code !== 0)) {
      throw mapTripoFailure(response.status, payload, this.#apiKey);
    }
    const data = recordOf(payload.data) ?? payload;
    const rawStatus = boundedString(data.status, 64) ?? "running";
    const modelUrl = extractTripoModelUrl(data);
    const state = normalizeTripoState(rawStatus, Boolean(modelUrl));
    if (state === "failed") {
      throw new Studio3dGenerationProviderError({
        code: "generation-failed",
        message: redactTripoSensitiveMessage(
          boundedString(data.message, 240) ?? `Tripo 3D task ended with status: ${rawStatus}.`,
          this.#apiKey,
        ),
        providerCode: redactTripoSensitiveMessage(rawStatus, this.#apiKey),
      });
    }
    const progressPercent =
      typeof data.progress === "number" && Number.isFinite(data.progress)
        ? Math.max(0, Math.min(100, Math.round(data.progress)))
        : state === "succeeded"
          ? 100
          : null;
    const jobs: Studio3dGenerationJobProgress[] = [
      {
        jobUuid: job.taskUuid,
        status: state === "succeeded" ? "Completed" : rawStatus,
        progressPercent,
      },
    ];
    return {
      schemaVersion: STUDIO_3D_GENERATION_PROVIDER_CONTRACT_VERSION,
      providerId: this.providerId,
      requestId: job.requestId,
      state,
      jobs,
      retryAfterMs: null,
    };
  }

  async download(
    job: Studio3dGenerationJobIdentity,
    signal: AbortSignal,
  ): Promise<Tripo3dArtifactsWithBinary> {
    this.#assertConfigured();
    if (!job.taskUuid || !TRIPO_TASK_ID_REGEX.test(job.taskUuid)) {
      throw new Studio3dGenerationProviderError({
        code: "invalid-request",
        message: "Tripo 3D taskUuid format is invalid.",
      });
    }
    const { response, payload } = await this.#requestJson(
      `${this.#baseUrl}/v2/openapi/task/${encodeURIComponent(job.taskUuid)}`,
      { method: "GET", headers: this.#authHeaders() },
      signal,
    );
    if (!response.ok || (typeof payload.code === "number" && payload.code !== 0)) {
      throw mapTripoFailure(response.status, payload, this.#apiKey);
    }
    const data = recordOf(payload.data) ?? payload;
    const glbUrl = extractTripoModelUrl(data);
    if (!glbUrl) {
      throw new Studio3dGenerationProviderError({
        code: "invalid-response",
        message: "Tripo 3D task output did not include a downloadable model URL.",
      });
    }
    const safeGlbUrl = assertSafeTripoUrl(glbUrl, {
      allowLocalhost: false,
      label: "Tripo 3D artifact URL",
      errorCode: "invalid-response",
    });
    const streamAbort = new AbortController();
    const downloadSignal = AbortSignal.any([signal, streamAbort.signal]);
    const binaryResp = await this.#fetchWithSafeRedirects(
      safeGlbUrl.toString(),
      { method: "GET" },
      downloadSignal,
      {
        allowLocalhost: false,
        restrictToApiHost: false,
        stripAuthOnCrossOrigin: true,
        errorCode: "invalid-response",
        label: "Tripo 3D artifact URL",
      },
    );
    if (!binaryResp.ok) {
      await binaryResp.body?.cancel().catch(() => undefined);
      throw new Studio3dGenerationProviderError({
        code: "provider-unavailable",
        message: `Tripo 3D GLB binary download failed with HTTP ${binaryResp.status}.`,
        retryable: binaryResp.status >= 500,
        responseStatus: binaryResp.status,
      });
    }
    const bytes = await readBoundedTripoResponseBytes(
      binaryResp,
      this.#maxArtifactBytes,
      streamAbort,
      this.#apiKey,
      "Tripo 3D GLB artifact",
    );
    const filename = `${job.taskUuid}.glb`;
    return {
      schemaVersion: STUDIO_3D_GENERATION_PROVIDER_CONTRACT_VERSION,
      providerId: this.providerId,
      requestId: job.requestId,
      taskUuid: job.taskUuid,
      artifacts: [{ name: filename, url: safeGlbUrl.toString() }],
      bytes,
      mimeType: "model/gltf-binary",
      filename,
    };
  }
}

export function createTripo3dProvider(config: Tripo3dProviderConfig): Tripo3dProvider {
  return new Tripo3dProvider(config);
}
