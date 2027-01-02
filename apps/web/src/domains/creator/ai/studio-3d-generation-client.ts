import { aiErrorText } from "./studio-ai-error-i18n";

export type Studio3dGenerationMode = "text-to-3d" | "image-to-3d" | "multiview-to-3d" | "texture-only";
export type Studio3dGenerationProviderId = "hyper3d-rodin" | "varco-3d" | "tripo-3d" | "meshy-3d";
export type Studio3dGenerationJobState = "queued" | "uploading" | "generating-geometry" | "generating-texture" | "downloading" | "validating" | "importing" | "ready" | "failed" | "cancelled" | "expired";
export interface Studio3dGenerationArtifactRevision {
  readonly id: string;
  readonly modelId: string;
  readonly contentHashSha256: string;
  readonly byteLength: number;
  readonly mimeType: string;
  readonly createdAtMs: number;
  readonly sourceJobId: string;
}
export interface Studio3dGenerationJob {
  readonly id: string;
  readonly state: Studio3dGenerationJobState;
  readonly generation: number;
  readonly estimatedCredits: number;
  readonly actualCredits?: number;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
  readonly deadlineAtMs: number;
  readonly terminalReason?: string;
  readonly request: {
    readonly mode: Studio3dGenerationMode;
    readonly provider: string;
    readonly model: string;
    readonly tier: string;
    readonly seed?: number;
    readonly transport: "server" | "byok";
    readonly organizationId?: string;
  };
  readonly artifactRevision?: Studio3dGenerationArtifactRevision;
}
export interface Studio3dGenerationBinaryInput {
  readonly filename: string;
  readonly mimeType: string;
  readonly dataBase64: string;
  readonly label?: string;
}
export interface Studio3dGenerationCreateInput {
  readonly mode: Studio3dGenerationMode;
  readonly prompt?: string;
  readonly images?: readonly Studio3dGenerationBinaryInput[];
  readonly model?: Studio3dGenerationBinaryInput;
  readonly transport?: "server" | "byok";
  readonly options?: Readonly<Record<string, string | number | boolean | readonly number[]>>;
  readonly estimatedCredits?: number;
  readonly organizationId?: string;
}
export interface Studio3dGenerationStatus {
  readonly configured: boolean;
  readonly durable: boolean;
  readonly provider: string;
  readonly modes: readonly Studio3dGenerationMode[];
  readonly apiKeyExposedToClient: false;
  readonly inputTransport: "inline-json";
  readonly maxInlineInputBytes: number;
  readonly largerInputsRequireObjectStorage: true;
}
export interface Studio3dGenerationClientOptions {
  readonly baseUrl?: string;
  readonly userId: string;
  readonly fetchImpl?: typeof fetch;
  readonly providerApiKey?: () => string | undefined;
  readonly providerApiKeyFor?: (provider: string) => string | undefined;
}
export const STUDIO_3D_INLINE_INPUT_MAX_BYTES = 10 * 1024 * 1024;
const MAX_ARTIFACT_BYTES = 200 * 1024 * 1024;
const MAX_JSON_BYTES = 4 * 1024 * 1024;
const MODES = new Set(["text-to-3d", "image-to-3d", "multiview-to-3d", "texture-only"]);
const STATES = new Set(["queued", "uploading", "generating-geometry", "generating-texture", "downloading", "validating", "importing", "ready", "failed", "cancelled", "expired"]);

/**
 * 3D 생성 요청 오류 코드 (T3, 2026-10-22). 메시지는 생산 시점에 현재
 * 로케일로 해석해 싣고(aiErrorText), code는 상태·사유 기반의 안정
 * 식별자다. 서버가 준 메시지를 그대로 실은 경우(server_message)는
 * 설계 §3.4-②대로 본문을 유지하되 코드로 구분한다. 로컬 검증
 * 오류는 HTTP 상태가 없어 status 0을 쓴다.
 */
export type Studio3dGenerationErrorCode =
  | "invalid_response"
  | "response_too_large"
  | "auth_required"
  | "rate_limited"
  | "server_unavailable"
  | "request_rejected"
  | "server_message"
  | "user_identity_required"
  | "idempotency_key_required"
  | "inline_input_too_large"
  | "job_id_required"
  | "artifact_download_blocked"
  | "artifact_empty"
  | "artifact_size_mismatch"
  | "secure_context_required"
  | "artifact_integrity_mismatch"
  | "artifact_wrong_document"
  | "input_limit_invalid"
  | "input_size_range"
  | "input_size_mismatch";

export class Studio3dGenerationRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly retryAfterMs: number | null = null,
    readonly code: Studio3dGenerationErrorCode = "request_rejected",
  ) {
    super(message);
    this.name = "Studio3dGenerationRequestError";
  }
}
function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function nonempty(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= 512;
}
function nonnegative(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}
function invalidResponse(): never { throw new Studio3dGenerationRequestError(aiErrorText("studio.aiError.threed.invalidResponse", "3D 생성 서버의 응답 형식이 올바르지 않아요. 원본 작업은 변경하지 않았어요."), 0, null, "invalid_response"); }
export function validateStudio3dGenerationJob(value: unknown): Studio3dGenerationJob {
  if (!object(value) || !nonempty(value.id) || !STATES.has(String(value.state))
    || !Number.isSafeInteger(value.generation) || !nonnegative(value.generation)
    || !nonnegative(value.estimatedCredits) || !nonnegative(value.createdAtMs)
    || !nonnegative(value.updatedAtMs) || !nonnegative(value.deadlineAtMs)
    || (value.actualCredits !== undefined && !nonnegative(value.actualCredits))
    || !object(value.request) || !MODES.has(String(value.request.mode))
    || !["server", "byok"].includes(String(value.request.transport))
    || !nonempty(value.request.provider) || !nonempty(value.request.model) || !nonempty(value.request.tier)) invalidResponse();
  const revision = value.artifactRevision;
  if (revision !== undefined && (!object(revision) || !nonempty(revision.id) || !nonempty(revision.modelId)
    || typeof revision.contentHashSha256 !== "string" || !/^[a-f\d]{64}$/iu.test(revision.contentHashSha256)
    || !Number.isSafeInteger(revision.byteLength) || !nonnegative(revision.byteLength) || revision.byteLength < 1 || revision.byteLength > MAX_ARTIFACT_BYTES
    || !nonempty(revision.mimeType) || !nonnegative(revision.createdAtMs) || revision.sourceJobId !== value.id)) invalidResponse();
  if (value.state === "ready" && revision === undefined) invalidResponse();
  return value as unknown as Studio3dGenerationJob;
}
/** Stop streaming as soon as a response exceeds its budget; Content-Length is not trusted. */
// The stream is assembled into an owned ArrayBuffer, suitable for Web Crypto and Blob.
async function responseBytes(response: Response, maxBytes: number, signal?: AbortSignal): Promise<Uint8Array<ArrayBuffer>> {
  signal?.throwIfAborted();
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    await response.body?.cancel().catch(() => undefined);
    throw new Studio3dGenerationRequestError(aiErrorText("studio.aiError.threed.responseTooLarge", "3D 생성 응답이 허용 크기를 초과했어요."), 0, null, "response_too_large");
  }
  if (!response.body) return new Uint8Array();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  const abort = () => { void reader.cancel().catch(() => undefined); };
  signal?.addEventListener("abort", abort, { once: true });
  try {
    while (true) {
      signal?.throwIfAborted();
      const { done, value } = await reader.read();
      signal?.throwIfAborted();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new Studio3dGenerationRequestError(aiErrorText("studio.aiError.threed.responseTooLarge", "3D 생성 응답이 허용 크기를 초과했어요."), 0, null, "response_too_large");
      }
      chunks.push(value);
    }
  } finally {
    signal?.removeEventListener("abort", abort);
    reader.releaseLock();
  }
  const output = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { output.set(chunk, offset); offset += chunk.byteLength; }
  return output;
}
async function responseJson(response: Response, signal?: AbortSignal): Promise<unknown> {
  const bytes = await responseBytes(response, MAX_JSON_BYTES, signal);
  let payload: unknown;
  try { payload = JSON.parse(new TextDecoder().decode(bytes)); } catch { payload = undefined; }
  if (!response.ok) {
    const defaultCode: Studio3dGenerationErrorCode = response.status === 401 || response.status === 403 ? "auth_required"
      : response.status === 429 ? "rate_limited"
      : response.status >= 500 ? "server_unavailable"
      : "request_rejected";
    const defaultMessage = defaultCode === "auth_required" ? aiErrorText("studio.aiError.threed.authRequired", "3D 생성을 사용하려면 로그인과 이용 권한을 확인해 주세요.")
      : defaultCode === "rate_limited" ? aiErrorText("studio.aiError.threed.rateLimited", "3D 생성 요청이 많아요. 잠시 후 다시 시도해 주세요.")
      : defaultCode === "server_unavailable" ? aiErrorText("studio.aiError.threed.serverUnavailable", "3D 생성 서버가 응답하지 못했어요. 원본을 유지한 채 다시 시도할 수 있어요.")
      : aiErrorText("studio.aiError.threed.requestRejected", { status: response.status }, "3D 생성 요청에 실패했어요. (HTTP {status})");
    // 서버 메시지는 <> 검사·500자 절단을 통과한 경우에만 본문으로 채택한다(설계 §3.4-②).
    const serverMessage = object(payload) && payload.code !== "STUDIO_3D_PROVIDER_UNAVAILABLE"
      && typeof payload.message === "string" && !/[<>]/u.test(payload.message)
      ? payload.message.slice(0, 500) : null;
    const raw = response.headers.get("retry-after");
    const seconds = raw && /^\d+$/u.test(raw) ? Number(raw) : NaN;
    throw new Studio3dGenerationRequestError(serverMessage ?? defaultMessage, response.status, Number.isFinite(seconds) ? Math.min(seconds * 1000, 3_600_000) : null, serverMessage ? "server_message" : defaultCode);
  }
  if (payload === undefined) invalidResponse();
  return payload;
}
function normalizedBaseUrl(value: string | undefined): string {
  const raw = value?.trim() || "/api/studio-ai/3d";
  return raw.replace(/\/$/u, "");
}
function requestHeaders(options: Studio3dGenerationClientOptions, idempotencyKey?: string, provider?: string): Headers {
  const headers = new Headers({ Accept: "application/json", "Content-Type": "application/json", "X-User-Id": options.userId });
  if (idempotencyKey) headers.set("Idempotency-Key", idempotencyKey);
  const providerKey = (options.providerApiKeyFor
    ? provider ? options.providerApiKeyFor(provider) : undefined
    : options.providerApiKey?.())?.trim();
  if (provider && options.providerApiKeyFor && !providerKey) {
    throw new Studio3dGenerationRequestError(aiErrorText("studio.aiError.threed.providerKeyRequired", "이 작업에 사용한 3D 공급자의 개인 키를 통합 AI 설정에서 연결해 주세요."), 0, null, "auth_required");
  }
  if (providerKey) headers.set("X-Studio-3D-Provider-Key", providerKey);
  return headers;
}
export class Studio3dGenerationHttpClient {
  readonly #baseUrl: string;
  readonly #fetch: typeof fetch;
  readonly #revisions = new Map<string, Studio3dGenerationArtifactRevision>();
  readonly #jobProviders = new Map<string, string>();
  constructor(private readonly options: Studio3dGenerationClientOptions) {
    if (!options.userId.trim()) throw new Studio3dGenerationRequestError(aiErrorText("studio.aiError.threed.userIdentityRequired", "Studio 3D generation client requires a user identity."), 0, null, "user_identity_required");
    this.#baseUrl = normalizedBaseUrl(options.baseUrl);
    this.#fetch = options.fetchImpl ?? fetch;
  }
  #remember(value: unknown): Studio3dGenerationJob {
    const job = validateStudio3dGenerationJob(value);
    this.#jobProviders.set(job.id, job.request.provider);
    if (this.#jobProviders.size > 1000) {
      const oldest = this.#jobProviders.keys().next().value;
      if (oldest !== undefined) this.#jobProviders.delete(oldest);
    }
    if (job.artifactRevision) {
      this.#revisions.set(job.artifactRevision.id, Object.freeze({ ...job.artifactRevision }));
      if (this.#revisions.size > 1000) {
        const oldest = this.#revisions.keys().next().value;
        if (oldest !== undefined) this.#revisions.delete(oldest);
      }
    }
    return job;
  }
  async status(signal?: AbortSignal): Promise<Studio3dGenerationStatus> {
    const response = await this.#fetch(`${this.#baseUrl}/status`, { headers: requestHeaders(this.options), credentials: "include", signal });
    const status = await responseJson(response, signal);
    if (!object(status) || typeof status.configured !== "boolean" || typeof status.durable !== "boolean"
      || typeof status.provider !== "string" || status.apiKeyExposedToClient !== false
      || status.inputTransport !== "inline-json" || status.maxInlineInputBytes !== STUDIO_3D_INLINE_INPUT_MAX_BYTES
      || status.largerInputsRequireObjectStorage !== true || !Array.isArray(status.modes)
      || !status.modes.every((mode) => typeof mode === "string" && MODES.has(mode))) invalidResponse();
    return status as unknown as Studio3dGenerationStatus;
  }
  async create(input: Studio3dGenerationCreateInput, idempotencyKey: string, signal?: AbortSignal): Promise<Studio3dGenerationJob> {
    if (!idempotencyKey.trim()) throw new Studio3dGenerationRequestError(aiErrorText("studio.aiError.threed.idempotencyKeyRequired", "중복 생성을 막으려면 요청 ID가 필요해요."), 0, null, "idempotency_key_required");
    const encodedCharacters = (input.images ?? []).reduce(
      (total, item) => total + item.dataBase64.length,
      input.model?.dataBase64.length ?? 0,
    );
    if (encodedCharacters > Math.ceil(STUDIO_3D_INLINE_INPUT_MAX_BYTES * 4 / 3) + 128) {
      throw new Studio3dGenerationRequestError(aiErrorText("studio.aiError.threed.inlineInputTooLarge", "현재 3D 요청은 입력 파일 합계 10MB까지 지원해요. 더 큰 자산은 객체 저장소 업로드가 필요해요."), 0, null, "inline_input_too_large");
    }
    const provider = typeof input.options?.provider === "string" ? input.options.provider : "hyper3d-rodin";
    const response = await this.#fetch(`${this.#baseUrl}/jobs`, { method: "POST", headers: requestHeaders(this.options, idempotencyKey, provider), credentials: "include", body: JSON.stringify(input), signal });
    return this.#remember(await responseJson(response, signal));
  }
  async advance(jobId: string, signal?: AbortSignal): Promise<Studio3dGenerationJob> {
    return this.#jobRequest(jobId, "/advance", "POST", signal);
  }
  async cancel(jobId: string, signal?: AbortSignal): Promise<Studio3dGenerationJob> {
    return this.#jobRequest(jobId, "/cancel", "POST", signal);
  }
  async get(jobId: string, signal?: AbortSignal): Promise<Studio3dGenerationJob> {
    return this.#jobRequest(jobId, "", "GET", signal);
  }
  async #jobRequest(jobId: string, suffix: string, method: "GET" | "POST", signal?: AbortSignal): Promise<Studio3dGenerationJob> {
    if (!jobId.trim()) throw new Studio3dGenerationRequestError(aiErrorText("studio.aiError.threed.jobIdRequired", "3D 생성 작업 ID가 필요해요."), 0, null, "job_id_required");
    if (method === "POST" && this.options.providerApiKeyFor && !this.#jobProviders.has(jobId)) {
      await this.get(jobId, signal);
    }
    const provider = method === "POST" ? this.#jobProviders.get(jobId) : undefined;
    const response = await this.#fetch(`${this.#baseUrl}/jobs/${encodeURIComponent(jobId)}${suffix}`, { method, headers: requestHeaders(this.options, undefined, provider), credentials: "include", signal });
    return this.#remember(await responseJson(response, signal));
  }
  async list(signal?: AbortSignal): Promise<readonly Studio3dGenerationJob[]> {
    const response = await this.#fetch(`${this.#baseUrl}/jobs`, { headers: requestHeaders(this.options), credentials: "include", signal });
    const jobs = await responseJson(response, signal);
    if (!Array.isArray(jobs) || jobs.length > 1000) invalidResponse();
    return jobs.map((job) => this.#remember(job));
  }
  async downloadArtifact(revisionId: string, signal?: AbortSignal): Promise<Blob> {
    const headers = requestHeaders(this.options);
    headers.delete("Content-Type");
    headers.set("Accept", "model/gltf-binary, application/octet-stream");
    const response = await this.#fetch(`${this.#baseUrl}/artifacts/${encodeURIComponent(revisionId)}`, { headers, credentials: "include", signal });
    if (!response.ok) { await responseJson(response, signal); throw new Studio3dGenerationRequestError(aiErrorText("studio.aiError.threed.artifactDownloadFailed", "3D 결과를 내려받지 못했어요."), 0, null, "artifact_download_blocked"); }
    const expected = this.#revisions.get(revisionId);
    const bytes = await responseBytes(response, expected?.byteLength ?? MAX_ARTIFACT_BYTES, signal);
    if (!bytes.length) throw new Studio3dGenerationRequestError(aiErrorText("studio.aiError.threed.artifactEmpty", "3D 결과 파일이 비어 있어요."), 0, null, "artifact_empty");
    if (expected) {
      if (bytes.byteLength !== expected.byteLength) throw new Studio3dGenerationRequestError(aiErrorText("studio.aiError.threed.artifactSizeMismatch", "3D 결과의 크기가 기록과 달라요. 다시 내려받아 주세요."), 0, null, "artifact_size_mismatch");
      if (!globalThis.crypto?.subtle) throw new Studio3dGenerationRequestError(aiErrorText("studio.aiError.threed.secureContextRequired", "3D 결과 무결성 검증에는 보안 연결이 필요해요."), 0, null, "secure_context_required");
      const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
      signal?.throwIfAborted();
      const hex = Array.from(hash, (byte) => byte.toString(16).padStart(2, "0")).join("");
      if (hex !== expected.contentHashSha256.toLowerCase()) throw new Studio3dGenerationRequestError(aiErrorText("studio.aiError.threed.artifactIntegrityMismatch", "3D 결과 검증에 실패했어요. 손상된 파일은 삽입하지 않았어요."), 0, null, "artifact_integrity_mismatch");
    }
    const mime = expected?.mimeType ?? response.headers.get("content-type")?.split(";")[0] ?? "application/octet-stream";
    if (mime.includes("html") || mime.includes("json") || mime.includes("javascript")) throw new Studio3dGenerationRequestError(aiErrorText("studio.aiError.threed.artifactWrongDocument", "3D 모델 대신 오류 문서가 반환되었어요."), 0, null, "artifact_wrong_document");
    return new Blob([bytes], { type: mime });
  }
}
export async function studioFileToGenerationInput(file: File, maxBytes: number, label?: string, signal?: AbortSignal): Promise<Studio3dGenerationBinaryInput> {
  signal?.throwIfAborted();
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > MAX_ARTIFACT_BYTES) throw new Studio3dGenerationRequestError(aiErrorText("studio.aiError.threed.inputLimitInvalid", "입력 파일의 크기 제한이 올바르지 않아요."), 0, null, "input_limit_invalid");
  if (file.size < 1 || file.size > maxBytes) throw new Studio3dGenerationRequestError(aiErrorText("studio.aiError.threed.inputSizeRange", { maxBytes }, "File must be between 1 byte and {maxBytes} bytes."), 0, null, "input_size_range");
  const bytes = new Uint8Array(await file.arrayBuffer());
  signal?.throwIfAborted();
  if (bytes.byteLength !== file.size || bytes.byteLength > maxBytes) throw new Studio3dGenerationRequestError(aiErrorText("studio.aiError.threed.inputSizeMismatch", "입력 파일의 실제 크기가 파일 정보와 달라요."), 0, null, "input_size_mismatch");
  let binary = "";
  const chunkSize = 32_768;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    signal?.throwIfAborted();
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return Object.freeze({ filename: file.name, mimeType: file.type || "application/octet-stream", dataBase64: btoa(binary), ...(label ? { label } : {}) });
}
