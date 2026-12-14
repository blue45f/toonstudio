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
  buildTripoGenerationBody,
  tripoMultiviewViews,
  tripoTextPrompt,
} from "./studio-tripo3d-generation-request";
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

export { selectTripo3dModelVersion, type Tripo3dModelVersion } from "./studio-tripo3d-generation-request";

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
export const TRIPO_3D_OPENAPI_DEFAULT_BASE_URL = "https://openapi.tripo3d.ai" as const;
const TRIPO_LEGACY_BASE_URL = "https://api.tripo3d.ai";
const TRIPO_V3_SUBSCRIPTION_PREFIX = "tripo-v3:";

const DEFAULT_TIMEOUT_MS = 60_000;
const DEFAULT_FIRST_POLL_DELAY_MS = 2_000;
const DEFAULT_MAX_POLL_DELAY_MS = 10_000;
const DEFAULT_DEADLINE_MS = 15 * 60_000;
const DEFAULT_MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_JSON_RESPONSE_BYTES = 5 * 1024 * 1024;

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

export class Tripo3dProvider implements Studio3dGenerationProvider {
  readonly providerId = TRIPO_3D_PROVIDER_ID;
  readonly #apiKey: string;
  readonly #baseUrl: string;
  readonly #baseHost: string;
  readonly #legacyBaseUrl: string;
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
    const officialHost = base.host === "api.tripo3d.ai" || base.host === "openapi.tripo3d.ai";
    this.#baseUrl = officialHost ? TRIPO_3D_OPENAPI_DEFAULT_BASE_URL : base.baseUrl;
    this.#baseHost = new URL(this.#baseUrl).hostname;
    this.#legacyBaseUrl = officialHost ? TRIPO_LEGACY_BASE_URL : base.baseUrl;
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
      readonly apiHost?: string;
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
      allowedExactHost: options.restrictToApiHost ? options.apiHost ?? this.#baseHost : undefined,
      stripAuthOnCrossOrigin: options.stripAuthOnCrossOrigin,
      errorCode: options.errorCode,
      label: options.label,
    });
  }

  async #requestJson(
    url: string,
    init: RequestInit,
    signal: AbortSignal,
    apiHost = this.#baseHost,
  ): Promise<{ readonly response: Response; readonly payload: JsonRecord }> {
    const streamAbort = new AbortController();
    const requestSignal = AbortSignal.any([signal, streamAbort.signal]);
    const response = await this.#fetchWithSafeRedirects(url, init, requestSignal, {
      allowLocalhost: this.#allowLocalhost,
      restrictToApiHost: true,
      apiHost,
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
  ): Promise<string> {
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
      `${this.#baseUrl}/v3/files`,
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
    const token = boundedString(data?.file_token);
    if (!token) {
      throw new Studio3dGenerationProviderError({
        code: "invalid-response",
        message: "Tripo 3D upload did not return a file_token.",
        responseStatus: response.status,
      });
    }
    return token;
  }

  async submit(
    request: Studio3dGenerationRequest,
    signal: AbortSignal,
  ): Promise<Studio3dGenerationSubmission> {
    this.#assertConfigured();
    const extOpts = recordOf(request.options) ?? {};
    const { model, body: baseGenBody, textureQuality } = buildTripoGenerationBody(request);

    let endpoint: string;
    let body: Record<string, unknown>;

    if (request.mode === "text-to-3d") {
      endpoint = `${this.#baseUrl}/v3/generation/text-to-model`;
      body = { ...baseGenBody, prompt: tripoTextPrompt(request) };
    } else if (request.mode === "image-to-3d") {
      const firstImage = request.images?.[0];
      if (!firstImage || request.images?.length !== 1) {
        throw new Studio3dGenerationProviderError({
          code: "invalid-request",
          message: "Tripo 3D image-to-3d requires exactly one reference image.",
        });
      }
      const uploaded = await this.#uploadImageToken(firstImage, signal);
      endpoint = `${this.#baseUrl}/v3/generation/image-to-model`;
      body = {
        ...baseGenBody,
        input: uploaded,
      };
    } else if (request.mode === "multiview-to-3d") {
      const images = request.images ?? [];
      const views = tripoMultiviewViews(images);
      const uploadedTokens = await Promise.all(
        images.map((img) => this.#uploadImageToken(img, signal)),
      );
      endpoint = `${this.#baseUrl}/v3/generation/multiview-to-model`;
      body = {
        ...baseGenBody,
        inputs: uploadedTokens.map((token, index) => ({ [views[index]!]: token })),
      };
    } else if (request.mode === "texture-only") {
      const originalTaskId = boundedString(extOpts.originalModelTaskId, 128);
      if (!originalTaskId || !TRIPO_TASK_ID_REGEX.test(originalTaskId)) {
        throw new Studio3dGenerationProviderError({
          code: "invalid-request",
          message: "Tripo 3D texture-only requires a valid options.originalModelTaskId.",
        });
      }
      endpoint = `${this.#baseUrl}/v3/models/texture`;
      body = {
        input: originalTaskId,
        model: "v3.5-20260815",
        pbr: true,
        texture_quality: textureQuality,
        ...(request.prompt ? { texture_prompt: { text: request.prompt.trim() } } : {}),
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
      subscriptionKey: `${TRIPO_V3_SUBSCRIPTION_PREFIX}${model}`,
      jobUuids: [taskUuid],
      consumedCredits: null,
      submittedAt: new Date(this.#now()).toISOString(),
    };
  }

  async #readTask(
    job: Studio3dGenerationJobIdentity,
    signal: AbortSignal,
  ): Promise<JsonRecord> {
    this.#assertConfigured();
    if (!job.taskUuid || !TRIPO_TASK_ID_REGEX.test(job.taskUuid)) {
      throw new Studio3dGenerationProviderError({
        code: "invalid-request",
        message: "Tripo 3D taskUuid format is invalid.",
      });
    }
    // 재시작 후 복구하는 기존 v2 작업은 원래 API에서 조회한다. 새 작업만 v3 표식을 갖는다.
    const v3 = job.subscriptionKey.startsWith(TRIPO_V3_SUBSCRIPTION_PREFIX);
    const baseUrl = v3 ? this.#baseUrl : this.#legacyBaseUrl;
    const path = v3 ? "/v3/tasks/" : "/v2/openapi/task/";
    const { response, payload } = await this.#requestJson(
      `${baseUrl}${path}${encodeURIComponent(job.taskUuid)}`,
      { method: "GET", headers: this.#authHeaders() },
      signal,
      new URL(baseUrl).hostname,
    );
    if (!response.ok || (typeof payload.code === "number" && payload.code !== 0)) {
      throw mapTripoFailure(response.status, payload, this.#apiKey);
    }
    return recordOf(payload.data) ?? payload;
  }

  async poll(
    job: Studio3dGenerationJobIdentity,
    signal: AbortSignal,
  ): Promise<Studio3dGenerationProgress> {
    const data = await this.#readTask(job, signal);
    const rawStatus = boundedString(data.status, 64) ?? "running";
    const state = normalizeTripoState(rawStatus);
    if (state === "failed") {
      throw new Studio3dGenerationProviderError({
        code: "generation-failed",
        message: redactTripoSensitiveMessage(
          boundedString(data.error_message, 240) ?? boundedString(data.message, 240) ??
            `Tripo 3D task ended with status: ${rawStatus}.`,
          this.#apiKey,
        ),
        providerCode: typeof data.error_code === "number" ? String(data.error_code) :
          redactTripoSensitiveMessage(rawStatus, this.#apiKey),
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
    const data = await this.#readTask(job, signal);
    if (data.files_expired === true || normalizeTripoState(String(data.status)) !== "succeeded") {
      throw new Studio3dGenerationProviderError({
        code: "invalid-response",
        message: data.files_expired === true ? "Tripo 3D output files have expired." :
          "Tripo 3D output is not ready for download.",
      });
    }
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
    const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (bytes.byteLength < 12 || header.getUint32(0, true) !== 0x46546c67 ||
      header.getUint32(4, true) !== 2 || header.getUint32(8, true) !== bytes.byteLength) {
      throw new Studio3dGenerationProviderError({
        code: "invalid-response",
        message: "Tripo 3D output is not a valid GLB binary.",
      });
    }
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
