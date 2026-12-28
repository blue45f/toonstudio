import { isPublicHttpsUrl } from "@toonstudio/contracts/public-https-url";

import {
  STUDIO_3D_GENERATION_PROVIDER_CONTRACT_VERSION,
  Studio3dGenerationProviderError,
  type Studio3dGenerationArtifacts,
  type Studio3dGenerationBinary,
  type Studio3dGenerationOptions,
  type Studio3dGenerationCapabilities,
  type Studio3dGenerationJobIdentity,
  type Studio3dGenerationJobProgress,
  type Studio3dGenerationJobState,
  type Studio3dGenerationProgress,
  type Studio3dGenerationProvider,
  type Studio3dGenerationRequest,
  type Studio3dGenerationSubmission,
} from "./studio-3d-generation-provider";
import { VARCO_IMAGE_MAX_BYTES, varcoModelViewError } from "./studio-3d-model-views";
import { assertGlb } from "./studio-3d-provider-envelope";

export const VARCO_3D_PROVIDER_ID = "varco-3d" as const;
export const VARCO_3D_NC_OPENAPI_DEFAULT_BASE_URL = "https://openapi.ai.nc.com" as const;
export const VARCO_3D_STUDIO_DEFAULT_BASE_URL = "https://3d.varco.ai/api/rest/v1" as const;

const DEFAULT_TIMEOUT_MS = 60_000;
const DEFAULT_FIRST_POLL_DELAY_MS = 3_000;
const DEFAULT_MAX_POLL_DELAY_MS = 20_000;
const DEFAULT_DEADLINE_MS = 10 * 60_000;
const MAX_JSON_BYTES = 4 * 1024 * 1024;
const MAX_ARTIFACT_BYTES = 100 * 1024 * 1024;

export type Varco3dSurface = "nc-openapi" | "studio";

export type Varco3dFetch = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;

export interface Varco3dProviderConfig {
  readonly apiKey: string;
  readonly surface?: Varco3dSurface;
  readonly ncOpenApiBaseUrl?: string;
  readonly studioBaseUrl?: string;
  readonly timeoutMs?: number;
  readonly maxImageBytes?: number;
  readonly fetchImpl?: Varco3dFetch;
  readonly now?: () => number;
}

interface Varco3dGenerationRequest extends Omit<Studio3dGenerationRequest, "images" | "options"> {
  readonly images?: readonly (Studio3dGenerationBinary & { readonly label?: string })[];
  readonly options?: Omit<Studio3dGenerationOptions, "textureResolution"> & {
    readonly surface?: Varco3dSurface;
    readonly textureResolution?: Studio3dGenerationOptions["textureResolution"] | number;
    readonly pose?: string;
  };
}

export interface Varco3dArtifactsWithBinary extends Studio3dGenerationArtifacts {
  readonly bytes: Uint8Array;
  readonly mimeType: string;
  readonly filename: string;
}

type JsonRecord = Record<string, unknown>;

function recordOf(value: unknown): JsonRecord | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as JsonRecord)
    : null;
}

function boundedString(value: unknown, maxLength = 512): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, maxLength) : null;
}

function sanitizeBaseUrl(value: string | undefined, fallback: string): string {
  const candidate = value?.trim() || fallback;
  const parsed = new URL(candidate);
  if (
    parsed.protocol !== "https:" &&
    parsed.hostname !== "127.0.0.1" &&
    parsed.hostname !== "localhost"
  ) {
    throw new Studio3dGenerationProviderError({
      code: "invalid-request",
      message: "VARCO 3D provider URL must use HTTPS.",
    });
  }
  return parsed.toString().replace(/\/+$/u, "");
}

export const VARCO_3D_CREDITS_EXHAUSTED_PROVIDER_CODE = "credits-exhausted" as const;

export function isVarco3dCreditsExhaustedError(error: unknown): boolean {
  return (
    error instanceof Studio3dGenerationProviderError &&
    (error.responseStatus === 402 ||
      error.providerCode === VARCO_3D_CREDITS_EXHAUSTED_PROVIDER_CODE)
  );
}

function parseConsumedCredits(payload: JsonRecord): number | null {
  const candidate = payload.consumedCredits ?? payload.creditsUsed ?? payload.creditCost;
  return typeof candidate === "number" && Number.isFinite(candidate) && candidate >= 0
    ? candidate
    : null;
}

function mapHttpFailure(
  status: number,
  payload: unknown,
): Studio3dGenerationProviderError {
  const rec = recordOf(payload);
  const errorCode = recordOf(rec?.error)?.code;
  const rawMessage =
    boundedString(rec?.message, 240) ??
    boundedString(rec?.error, 240) ??
    `VARCO 3D rejected the request with HTTP ${status}.`;
  if (status === 401 || status === 403 || errorCode === "INVALID_API_KEY") {
    return new Studio3dGenerationProviderError({
      code: "authentication",
      message: "VARCO 3D authentication failed.",
      responseStatus: status,
    });
  }
  if (
    status === 402 ||
    rec?.statusCode === 402 ||
    errorCode === "INSUFFICIENT_POINT" ||
    /no available credits/iu.test(rawMessage)
  ) {
    return new Studio3dGenerationProviderError({
      code: "provider-rejected",
      message: "VARCO 3D 생성 포인트가 부족해요.",
      retryable: false,
      responseStatus: 402,
      providerCode: VARCO_3D_CREDITS_EXHAUSTED_PROVIDER_CODE,
    });
  }
  if (status === 429 || errorCode === "RATE_LIMITED" || errorCode === "MAX_PARALLEL_EXECUTION") {
    return new Studio3dGenerationProviderError({
      code: "rate-limited",
      message: "VARCO 3D rate limit was reached.",
      retryable: true,
      responseStatus: status,
    });
  }
  if (status >= 500) {
    return new Studio3dGenerationProviderError({
      code: "provider-unavailable",
      message: "VARCO 3D is temporarily unavailable.",
      retryable: true,
      responseStatus: status,
    });
  }
  return new Studio3dGenerationProviderError({
    code: "provider-rejected",
    message: "VARCO 3D에서 요청을 처리하지 못했어요.",
    responseStatus: status,
  });
}

function invalidResponse(message: string): Studio3dGenerationProviderError {
  return new Studio3dGenerationProviderError({ code: "invalid-response", message });
}

function studioObjectPath(value: unknown): string {
  const path = typeof value === "string"
    ? /^(?:https:\/\/3d\.varco\.ai)?(\/api\/objects\/[0-9a-f]{32}\.(?:png|jpe?g|webp))$/u.exec(value)?.[1]
    : undefined;
  if (!path) throw invalidResponse("VARCO 3D 이미지 업로드 경로가 올바르지 않아요.");
  return path;
}

function studioTaskId(value: unknown): string {
  if (typeof value !== "string" || !/^[a-zA-Z0-9_-]{1,240}$/u.test(value)) {
    throw invalidResponse("VARCO 3D 작업 번호가 올바르지 않아요.");
  }
  return value;
}

function isStudioJob(job: Studio3dGenerationJobIdentity): boolean {
  if (job.providerId !== VARCO_3D_PROVIDER_ID ||
    (job.subscriptionKey !== "studio" && job.subscriptionKey !== "nc-openapi")) {
    throw invalidResponse("VARCO 3D 작업 종류가 올바르지 않아요.");
  }
  if (job.subscriptionKey === "studio") studioTaskId(job.taskUuid);
  return job.subscriptionKey === "studio";
}

function jobState(status: string, studio: boolean, payload: JsonRecord): Studio3dGenerationJobState {
  if (status === "CANCELLED" || status === "CANCELED") {
    throw new Studio3dGenerationProviderError({
      code: "cancelled", providerCode: status, message: "VARCO 3D에서 생성을 취소했어요.",
    });
  }
  if (status === "FAILED" || status === "ERROR" || status === "DELETED") {
    throw new Studio3dGenerationProviderError({
      code: "generation-failed", providerCode: status, message: "VARCO 3D 모델을 생성하지 못했어요.",
    });
  }
  if (status === "COMPLETED") return "succeeded";
  if (!studio && (["DONE", "SUCCEEDED", "SUCCESS"].includes(status) ||
    boundedString(payload.model_url) || boundedString(payload.glbUrl))) return "succeeded";
  if (status === "PENDING" || (!studio && status === "QUEUED")) return "queued";
  if (!studio || status === "IN_PROGRESS") return "running";
  throw invalidResponse("VARCO 3D 작업 상태가 올바르지 않아요.");
}

export class Varco3dProvider implements Studio3dGenerationProvider {
  readonly providerId = VARCO_3D_PROVIDER_ID;
  readonly #apiKey: string;
  readonly #surface: Varco3dSurface;
  readonly #ncOpenApiBaseUrl: string;
  readonly #completedTasks = new WeakMap<Studio3dGenerationJobIdentity, string>();
  readonly #timeoutMs: number;
  readonly #maxImageBytes: number;
  readonly #fetch: Varco3dFetch;
  readonly #now: () => number;

  constructor(config: Varco3dProviderConfig) {
    const rawKey = config.apiKey.trim();
    this.#apiKey = rawKey.startsWith("varco:") ? rawKey.slice("varco:".length).trim() : rawKey;
    this.#surface = config.surface ?? "nc-openapi";
    this.#ncOpenApiBaseUrl = sanitizeBaseUrl(
      config.ncOpenApiBaseUrl,
      VARCO_3D_NC_OPENAPI_DEFAULT_BASE_URL,
    );
    if (config.studioBaseUrl && config.studioBaseUrl.replace(/\/+$/u, "") !== VARCO_3D_STUDIO_DEFAULT_BASE_URL) {
      throw new Studio3dGenerationProviderError({
        code: "invalid-request", message: "VARCO 3D Studio는 공식 API 주소만 사용할 수 있어요.",
      });
    }
    this.#timeoutMs =
      typeof config.timeoutMs === "number" &&
      Number.isFinite(config.timeoutMs) &&
      config.timeoutMs >= 1 && config.timeoutMs <= 2_147_483_647
        ? Math.round(config.timeoutMs)
        : DEFAULT_TIMEOUT_MS;
    this.#maxImageBytes = config.maxImageBytes ?? VARCO_IMAGE_MAX_BYTES;
    this.#fetch = config.fetchImpl ?? fetch;
    this.#now = config.now ?? Date.now;
  }

  async capabilities(): Promise<Studio3dGenerationCapabilities> {
    return {
      schemaVersion: STUDIO_3D_GENERATION_PROVIDER_CONTRACT_VERSION,
      providerId: this.providerId,
      modes: ["image-to-3d", "multiview-to-3d"],
      maxImages: 4,
      supportedFormats: ["glb"],
      supportsCancellation: false,
      firstPollDelayMs: DEFAULT_FIRST_POLL_DELAY_MS,
      maxPollDelayMs: DEFAULT_MAX_POLL_DELAY_MS,
      deadlineMs: DEFAULT_DEADLINE_MS,
    };
  }

  #assertConfigured(): void {
    if (!this.#apiKey) {
      throw new Studio3dGenerationProviderError({
        code: "not-configured",
        message: "VARCO 3D API key is not configured.",
      });
    }
  }

  async #withResponse<T>(
    url: string,
    init: RequestInit,
    signal: AbortSignal,
    consume: (response: Response, signal: AbortSignal) => Promise<T>,
    allowModelRedirect = false,
  ): Promise<T> {
    const controller = new AbortController();
    const abort = () => controller.abort();
    const timer = setTimeout(abort, this.#timeoutMs);
    timer.unref?.();
    signal.addEventListener("abort", abort, { once: true });
    try {
      signal.throwIfAborted();
      const request = { signal: controller.signal, redirect: "manual" } as const;
      let response = await this.#fetch(url, { ...init, ...request });
      if (allowModelRedirect && response.status === 302) {
        void response.body?.cancel().catch(() => undefined);
        const location = response.headers.get("location");
        if (!isPublicHttpsUrl(location)) throw invalidResponse("VARCO 3D 모델 파일 주소가 올바르지 않아요.");
        const file = new URL(location);
        if (file.origin === new URL(url).origin && file.pathname.startsWith("/api/rest/v1/tasks/")) {
          throw invalidResponse("VARCO 3D 모델 파일 주소가 올바르지 않아요.");
        }
        // 공개 파일 주소에는 키를 비롯한 원래 요청 헤더를 전달하지 않는다.
        controller.signal.throwIfAborted();
        response = await this.#fetch(location, { ...request, method: "GET" });
      }
      if (response.redirected || (response.status >= 300 && response.status < 400)) {
        void response.body?.cancel().catch(() => undefined);
        throw invalidResponse("VARCO 3D에서 허용되지 않은 이동을 요청했어요.");
      }
      const value = await consume(response, controller.signal);
      controller.signal.throwIfAborted();
      return value;
    } catch (error) {
      if (signal.aborted) {
        throw new Studio3dGenerationProviderError({ code: "cancelled", message: "VARCO 3D 요청이 중단됐어요." });
      }
      if (controller.signal.aborted) {
        throw new Studio3dGenerationProviderError({
          code: "timeout", message: "VARCO 3D 응답 시간이 초과됐어요.", retryable: true,
        });
      }
      if (error instanceof Studio3dGenerationProviderError) throw error;
      throw new Studio3dGenerationProviderError({
        code: "provider-unavailable", message: "VARCO 3D 응답을 받을 수 없어요.", retryable: true,
      });
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
    }
  }

  async #requestJson(url: string, init: RequestInit, signal: AbortSignal): Promise<JsonRecord> {
    return this.#withResponse(url, init, signal, async (response, responseSignal) => {
      const bytes = await readBoundedBytes(response, MAX_JSON_BYTES, responseSignal);
      let payload: JsonRecord | null;
      try {
        payload = recordOf(JSON.parse(new TextDecoder().decode(bytes)));
      } catch {
        payload = null;
      }
      if (!response.ok) throw mapHttpFailure(response.status, payload);
      if (!payload) throw invalidResponse("VARCO 3D 응답 형식이 올바르지 않아요.");
      return payload;
    });
  }

  async #submitStudio(
    images: NonNullable<Varco3dGenerationRequest["images"]>,
    options: NonNullable<Varco3dGenerationRequest["options"]>,
    signal: AbortSignal,
  ): Promise<JsonRecord> {
    const headers = { Authorization: `Bearer ${this.#apiKey}`, Accept: "application/json" };
    const paths: Record<string, string> = {};
    for (const image of images) {
      const direction = images.length === 1 ? "front" : image.label!;
      const upload = await this.#requestJson(`${VARCO_3D_STUDIO_DEFAULT_BASE_URL}/uploads`, {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/octet-stream" },
        body: new Uint8Array(image.bytes),
      }, signal);
      paths[direction] = studioObjectPath(upload.url);
    }
    return this.#requestJson(`${VARCO_3D_STUDIO_DEFAULT_BASE_URL}/tasks/generate-textured-mesh`, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({
        workspace: "personal",
        images: paths,
        topology: options.meshMode === "Quad" ? "quad" : "tri",
        polygonCount: options.targetFaceCount ?? null,
        textureSize: options.textureResolution ?? null,
        usePbrTexture: options.material === "PBR",
        useTPoseEdit: options.pose === "T-pose",
      }),
    }, signal);
  }

  async submit(
    request: Varco3dGenerationRequest,
    signal: AbortSignal,
  ): Promise<Studio3dGenerationSubmission> {
    this.#assertConfigured();
    const surface = request.options?.surface ?? this.#surface;
    const options = { ...request.options, surface };
    const issue = varcoModelViewError({ ...request, options }, this.#maxImageBytes);
    if (issue) throw new Studio3dGenerationProviderError({ code: "invalid-request", message: issue });
    const images = request.images ?? [];
    let payload: JsonRecord;
    let taskUuid: string;
    if (surface === "studio") {
      payload = await this.#submitStudio(images, options, signal);
      taskUuid = studioTaskId(payload.id);
    } else {
      const firstImage = images[0]!;
      const form = new FormData();
      form.append(
        "image",
        new Blob([new Uint8Array(firstImage.bytes)], { type: firstImage.mimeType }),
        firstImage.filename,
      );
      form.append("target_face_type", options.meshMode === "Quad" ? "quad" : "tri");
      form.append("target_face_num", String(options.targetFaceCount ?? 300_000));
      form.append("generate_texture", options.material === "None" ? "false" : "true");
      form.append("seed", String(options.seed ?? -1));
      payload = await this.#requestJson(`${this.#ncOpenApiBaseUrl}/3d/varco/v1/image-to-3d`, {
        method: "POST",
        headers: { OPENAPI_KEY: this.#apiKey, Accept: "application/json" },
        body: form,
      }, signal);
      const requestId = boundedString(payload.requestId) ?? boundedString(payload.taskId);
      if (!requestId) throw invalidResponse("VARCO 3D OpenAPI가 작업 번호를 돌려주지 않았어요.");
      taskUuid = requestId;
    }
    return {
      schemaVersion: STUDIO_3D_GENERATION_PROVIDER_CONTRACT_VERSION,
      providerId: this.providerId,
      requestId: request.requestId,
      taskUuid,
      subscriptionKey: surface,
      jobUuids: [taskUuid],
      consumedCredits: parseConsumedCredits(payload),
      submittedAt: new Date(this.#now()).toISOString(),
    };
  }

  #ncResult(job: Studio3dGenerationJobIdentity, signal: AbortSignal): Promise<JsonRecord> {
    return this.#requestJson(`${this.#ncOpenApiBaseUrl}/inference/result/${encodeURIComponent(job.taskUuid)}`, {
      method: "GET", headers: { OPENAPI_KEY: this.#apiKey, Accept: "application/json" },
    }, signal);
  }

  async poll(
    job: Studio3dGenerationJobIdentity,
    signal: AbortSignal,
  ): Promise<Studio3dGenerationProgress> {
    this.#assertConfigured();
    const studio = isStudioJob(job);
    this.#completedTasks.delete(job);
    const payload = studio
      ? await this.#requestJson(`${VARCO_3D_STUDIO_DEFAULT_BASE_URL}/tasks/${job.taskUuid}`, {
          method: "GET",
          headers: { Authorization: `Bearer ${this.#apiKey}`, Accept: "application/json" },
        }, signal)
      : await this.#ncResult(job, signal);
    if (studio && payload.id !== job.taskUuid) {
      throw invalidResponse("VARCO 3D 조회 결과의 작업 번호가 일치하지 않아요.");
    }
    const rawStatus = boundedString(payload.status) ?? "running";
    const state = jobState(rawStatus.toUpperCase(), studio, payload);
    if (studio && state === "succeeded") this.#completedTasks.set(job, job.taskUuid);
    const jobs: Studio3dGenerationJobProgress[] = [
      {
        jobUuid: job.taskUuid,
        status: state === "succeeded" ? "Completed" : rawStatus,
        progressPercent: state === "succeeded" ? 100 : null,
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
  ): Promise<Varco3dArtifactsWithBinary> {
    this.#assertConfigured();
    const studio = isStudioJob(job);
    let glbUrl: string;
    if (studio) {
      // 모델 내보내기마다 사용량이 차감된다. 같은 작업의 완료 확인 한 번당 한 번만 요청한다.
      if (this.#completedTasks.get(job) !== job.taskUuid) {
        throw new Studio3dGenerationProviderError({
          code: "invalid-request", message: "VARCO 3D 작업 완료를 먼저 확인해 주세요.",
        });
      }
      this.#completedTasks.delete(job);
      glbUrl = `${VARCO_3D_STUDIO_DEFAULT_BASE_URL}/tasks/${job.taskUuid}/model?format=glb&pivotToBottom=true`;
    } else {
      const payload = await this.#ncResult(job, signal);
      const url = payload.glbUrl ?? payload.model_url;
      if (!isPublicHttpsUrl(url)) throw invalidResponse("VARCO 3D 모델 파일 주소가 올바르지 않아요.");
      glbUrl = url;
    }
    // Node fetch가 gzip을 해제한 뒤 실제로 읽은 본문 크기와 GLB 헤더를 검증한다.
    const bytes = await this.#withResponse(glbUrl, {
      method: "GET",
      ...(studio ? { headers: { Authorization: `Bearer ${this.#apiKey}`, "Accept-Encoding": "gzip" } } : {}),
    }, signal, async (response, responseSignal) => {
      if (!response.ok) {
        void response.body?.cancel().catch(() => undefined);
        throw mapHttpFailure(response.status, null);
      }
      const binary = await readBoundedBytes(response, MAX_ARTIFACT_BYTES, responseSignal);
      try {
        assertGlb(binary);
      } catch {
        throw invalidResponse("VARCO 3D 모델이 손상되었거나 전송이 끝나지 않았어요.");
      }
      return binary;
    }, studio);
    const filename = `${job.taskUuid}.glb`;
    return {
      schemaVersion: STUDIO_3D_GENERATION_PROVIDER_CONTRACT_VERSION,
      providerId: this.providerId,
      requestId: job.requestId,
      taskUuid: job.taskUuid,
      artifacts: [{ name: filename, url: glbUrl }],
      bytes,
      mimeType: "model/gltf-binary",
      filename,
    };
  }
}

async function readBoundedBytes(response: Response, limit: number, signal: AbortSignal): Promise<Uint8Array> {
  const oversized = () => invalidResponse("VARCO 3D 응답이 허용된 용량을 넘었어요.");
  if (Number(response.headers.get("content-length")) > limit) {
    void response.body?.cancel().catch(() => undefined);
    throw oversized();
  }
  if (!response.body) return new Uint8Array();
  const reader = response.body.getReader();
  const abort = () => { void reader.cancel().catch(() => undefined); };
  const chunks: Uint8Array[] = [];
  let total = 0;
  signal.addEventListener("abort", abort, { once: true });
  try {
    signal.throwIfAborted();
    for (;;) {
      const { done, value } = await reader.read();
      signal.throwIfAborted();
      if (done) break;
      if (!value.byteLength) continue;
      total += value.byteLength;
      if (total > limit) {
        abort();
        throw oversized();
      }
      chunks.push(value);
    }
  } finally {
    signal.removeEventListener("abort", abort);
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

export function createVarco3dProvider(config: Varco3dProviderConfig): Varco3dProvider {
  return new Varco3dProvider(config);
}
