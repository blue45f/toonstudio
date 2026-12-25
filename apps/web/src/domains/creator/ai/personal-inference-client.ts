import {
  getUnifiedAiAuxSettings,
  validateUserAiBaseUrl,
} from "@/shared/ai/unified-ai-settings";

import { assertGenerativeAiOn } from "@/shared/ai/generative-ai-switch";
import { aiErrorText } from "./studio-ai-error-i18n";
import { sha256HexPortable } from "@/shared/lib/sha256-portable";
import { getAuthUserId } from "@/domains/auth/public/session/auth-session-store";
import type { StoryInferenceRequest } from "./personal-story-inference-contract";

/**
 * 개인 추론 클라이언트 오류 (T3, 2026-10-22). 메시지는 생산 시점에 현재
 * 로케일로 해석해 싣고(aiErrorText), 기계 판정용 code를 함께 보유한다 —
 * 호출부의 `cause.message` 표시 계약은 그대로이며, code가 영속·전송돼도
 * 표시측이 키(studio.aiError.personal.*)로 재해석할 수 있다.
 */
export type PersonalInferenceErrorCode =
  | "runtime_changed"
  | "runtime_not_configured"
  | "response_size_unknown"
  | "response_too_large"
  | "invalid_path"
  | "request_rejected"
  | "invalid_json"
  | "invalid_job"
  | "invalid_artifact_info"
  | "capabilities_unknown"
  | "asset_too_large"
  | "invalid_upload_response"
  | "job_list_unknown"
  | "invalid_idempotency_key"
  | "invalid_job_id"
  | "unverified_artifact"
  | "artifact_chunk_truncated"
  | "integrity_mismatch";

export class PersonalInferenceError extends Error {
  readonly code: PersonalInferenceErrorCode;
  readonly httpStatus?: number;
  readonly admissionRejected: boolean;
  constructor(code: PersonalInferenceErrorCode, message: string, options?: { cause?: unknown; httpStatus?: number; admissionRejected?: boolean }) {
    super(message, options);
    this.name = "PersonalInferenceError";
    this.code = code;
    this.httpStatus = options?.httpStatus;
    this.admissionRejected = options?.admissionRejected === true;
  }
}

export type PersonalMediaInferenceMode = "image-to-video" | "image-to-3d" | "model-to-2d";
export type PersonalInferenceMode = PersonalMediaInferenceMode | "storyboard-images";
export interface PersonalInferenceArtifact { name: string; bytes: number; mime: string; sha256: string }
export interface PersonalInferenceJob {
  id: string;
  mode: PersonalInferenceMode;
  state: "queued" | "running" | "succeeded" | "failed" | "cancelled" | "interrupted";
  progress: number;
  stage: string;
  error: string | null;
  artifacts: PersonalInferenceArtifact[];
}
export interface PersonalInferenceCapabilities {
  enabled: boolean;
  reason?: string;
  engines: Partial<Record<PersonalInferenceMode, { configured: boolean; model: string; validation: string }>>;
}
export interface PersonalInferenceRequest {
  mode: PersonalMediaInferenceMode;
  assets: string[];
  prompt: string;
  negativePrompt: string;
  captions: string[];
  seed: number;
  frames: number;
  steps: number;
  strength: number;
  yaw: number;
}

const CHUNK = 1024 * 1024;
const ID = /^[a-f0-9]{32}$/u;
const STATES = new Set(["queued", "running", "succeeded", "failed", "cancelled", "interrupted"]);
function object(value: unknown): value is Record<string, unknown> { return Boolean(value && typeof value === "object" && !Array.isArray(value)); }
function connection() {
  const settings = getUnifiedAiAuxSettings();
  if (!settings.creatorRuntimeBaseUrl || !settings.creatorRuntimeToken) throw new PersonalInferenceError("runtime_not_configured", aiErrorText("studio.aiError.personal.runtimeNotConfigured", "통합 AI 설정에서 외부 Creator Runtime 주소와 토큰을 등록하세요."));
  return { base: validateUserAiBaseUrl(settings.creatorRuntimeBaseUrl, false), token: settings.creatorRuntimeToken, owner: settings.creatorRuntimeOwner };
}
/** 비밀값을 노출하지 않는 지문으로 분할 전송의 모든 단계를 같은 계정·런타임에 묶는다. */
export function personalInferenceScope(): string {
  const settings = getUnifiedAiAuxSettings();
  return sha256HexPortable(new TextEncoder().encode(JSON.stringify([getAuthUserId() ?? "guest", settings.creatorRuntimeBaseUrl, settings.creatorRuntimeToken, settings.creatorRuntimeOwner])));
}
function assertScope(expected?: string) {
  if (expected && personalInferenceScope() !== expected) throw new PersonalInferenceError("runtime_changed", aiErrorText("studio.aiError.personal.runtimeChanged", "계정 또는 추론 설정이 바뀌어 요청을 중단했어요."));
}
async function boundedBytes(response: Response, maximum: number): Promise<Uint8Array> {
  const declared = Number(response.headers.get("content-length") ?? 0);
  if (declared > maximum || !response.body) { await response.body?.cancel(); throw new PersonalInferenceError("response_size_unknown", aiErrorText("studio.aiError.personal.responseSizeUnknown", "클라우드 추론 런타임 응답 크기를 확인할 수 없어요.")); }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const next = await reader.read();
      if (next.done) break;
      total += next.value.byteLength;
      if (total > maximum) { await reader.cancel(); throw new PersonalInferenceError("response_too_large", aiErrorText("studio.aiError.personal.responseTooLarge", "클라우드 추론 런타임 응답이 허용 크기를 초과했어요.")); }
      chunks.push(next.value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  return bytes;
}
export function isPersonalInferenceRequestPath(path: string): boolean {
  if (path.length < 2 || path.length > 512 || path[0] !== "/" || path.includes("..")) return false;
  const segments = path.slice(1).split("/");
  if (segments.some((segment) => segment.length === 0 || segment.length > 128)) return false;
  return segments.every((segment) => {
    for (const character of segment) {
      const code = character.charCodeAt(0);
      const alphaNumeric = code >= 0x30 && code <= 0x39
        || code >= 0x41 && code <= 0x5a
        || code >= 0x61 && code <= 0x7a;
      if (!alphaNumeric && character !== "." && character !== "_" && character !== "-") return false;
    }
    return true;
  });
}

async function request(path: string, init: RequestInit = {}, maximum = 1536 * 1024, scope?: string): Promise<Response> {
  assertScope(scope);
  if (!isPersonalInferenceRequestPath(path)) throw new PersonalInferenceError("invalid_path", aiErrorText("studio.aiError.personal.invalidPath", "클라우드 추론 런타임 경로가 올바르지 않아요."));
  const current = connection();
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${current.token}`);
  headers.set("X-Creator-Owner", current.owner);
  const response = await fetch(`${current.base}${path}`, { ...init, headers, credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", cache: "no-store" });
  const bytes = await boundedBytes(response, maximum);
  assertScope(scope);
  if (!response.ok) {
    let admissionRejected = false;
    if (path === "/jobs" && init.method === "POST" && [400, 404, 429, 503, 507].includes(response.status)) {
      try {
        const failure: unknown = JSON.parse(new TextDecoder().decode(bytes));
        admissionRejected = object(failure) && object(failure.detail) && failure.detail.code === "INFERENCE_NOT_ADMITTED" && failure.detail.idempotencyKey === headers.get("Idempotency-Key");
      } catch { /* 프록시 오류는 접수 여부가 불명확하므로 같은 요청 키를 유지한다. */ }
    }
    throw new PersonalInferenceError("request_rejected", aiErrorText("studio.aiError.personal.requestRejected", { status: response.status }, "클라우드 추론 런타임 요청 실패 (HTTP {status}). 자동 재시도하지 않았어요."), { httpStatus: response.status, admissionRejected });
  }
  return new Response(Uint8Array.from(bytes).buffer, { status: response.status, headers: response.headers });
}
async function json<T>(path: string, init: RequestInit = {}, scope?: string): Promise<T> {
  const response = await request(path, init, undefined, scope);
  try { return await response.json() as T; }
  catch (error) { throw new PersonalInferenceError("invalid_json", aiErrorText("studio.aiError.personal.invalidJson", "클라우드 추론 런타임 JSON 응답을 확인하지 못했어요."), { cause: error }); }
}
function base64(bytes: Uint8Array): string {
  let value = "";
  for (let offset = 0; offset < bytes.length; offset += 32_768) value += String.fromCharCode(...bytes.subarray(offset, offset + 32_768));
  return btoa(value);
}
async function sha256(buffer: ArrayBuffer): Promise<string> {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", buffer)), (value) => value.toString(16).padStart(2, "0")).join("");
}

export function validatePersonalInferenceJob(value: unknown): PersonalInferenceJob {
  if (!object(value) || typeof value.id !== "string" || !ID.test(value.id)
    || typeof value.mode !== "string" || !["image-to-video", "image-to-3d", "model-to-2d", "storyboard-images"].includes(value.mode)
    || typeof value.state !== "string" || !STATES.has(value.state)
    || typeof value.progress !== "number" || !Number.isFinite(value.progress) || value.progress < 0 || value.progress > 100
    || typeof value.stage !== "string" || !Array.isArray(value.artifacts) || value.artifacts.length > (value.mode === "storyboard-images" ? 50 : 16)) throw new PersonalInferenceError("invalid_job", aiErrorText("studio.aiError.personal.invalidJob", "클라우드 추론 작업 응답이 올바르지 않아요."));
  const artifacts = value.artifacts.map((entry) => {
    if (!object(entry) || typeof entry.name !== "string" || !/^[a-z0-9_-]+\.(?:mp4|glb|png|json|srt)$/u.test(entry.name)
      || typeof entry.bytes !== "number" || !Number.isSafeInteger(entry.bytes) || entry.bytes <= 0 || entry.bytes > 256 * CHUNK
      || typeof entry.mime !== "string" || typeof entry.sha256 !== "string" || !/^[a-f0-9]{64}$/u.test(entry.sha256)) throw new PersonalInferenceError("invalid_artifact_info", aiErrorText("studio.aiError.personal.invalidArtifactInfo", "클라우드 추론 결과 파일 정보가 올바르지 않아요."));
    return { name: entry.name, bytes: entry.bytes, mime: entry.mime, sha256: entry.sha256 };
  });
  if (new Set(artifacts.map((entry) => entry.name)).size !== artifacts.length) throw new PersonalInferenceError("invalid_artifact_info", "중복된 결과 파일 이름이에요.");
  return { id: value.id, mode: value.mode as PersonalInferenceMode, state: value.state as PersonalInferenceJob["state"], progress: value.progress, stage: value.stage.slice(0, 160), error: typeof value.error === "string" ? value.error.slice(0, 500) : null, artifacts };
}

export async function personalInferenceCapabilities(signal?: AbortSignal, scope?: string): Promise<PersonalInferenceCapabilities> {
  const value = await json<unknown>("/capabilities", { signal }, scope);
  if (!object(value) || typeof value.enabled !== "boolean" || !object(value.engines)) throw new PersonalInferenceError("capabilities_unknown", aiErrorText("studio.aiError.personal.capabilitiesUnknown", "클라우드 추론 런타임 기능 정보를 확인하지 못했어요."));
  const engines: PersonalInferenceCapabilities["engines"] = {};
  for (const mode of ["image-to-video", "image-to-3d", "model-to-2d", "storyboard-images"] as const) {
    const raw = value.engines[mode];
    if (object(raw) && typeof raw.configured === "boolean" && typeof raw.model === "string" && typeof raw.validation === "string") engines[mode] = { configured: raw.configured, model: raw.model.slice(0, 200), validation: raw.validation.slice(0, 500) };
  }
  return { enabled: value.enabled, engines, ...(typeof value.reason === "string" ? { reason: value.reason.slice(0, 500) } : {}) };
}

export async function uploadPersonalInferenceAsset(file: File, signal: AbortSignal, onProgress: (percent: number) => void, scope?: string): Promise<string> {
  const mime = file.name.toLowerCase().endsWith(".glb") ? "model/gltf-binary" : file.type;
  const maximum = mime === "model/gltf-binary" ? 32 * CHUNK : 8 * CHUNK;
  if (!["image/png", "image/jpeg", "image/webp", "model/gltf-binary"].includes(mime) || !file.size || file.size > maximum) throw new PersonalInferenceError("asset_too_large", aiErrorText("studio.aiError.personal.assetTooLarge", "이미지는 8MB, GLB는 32MB 이하만 사용할 수 있어요."));
  const checksum = await sha256(await file.arrayBuffer());
  signal.throwIfAborted();
  // 작가의 서버라 주소만 봐서는 AI인지 알 수 없다. 올리는 중에 꺼도 다음 조각부터 보내지 않는다.
  assertGenerativeAiOn();
  const upload = await json<{ id: string; chunkBytes: number; chunks: number }>("/uploads", { method: "POST", signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mime, bytes: file.size, sha256: checksum }) }, scope);
  if (!ID.test(upload.id) || upload.chunkBytes !== CHUNK || upload.chunks !== Math.ceil(file.size / CHUNK)) throw new PersonalInferenceError("invalid_upload_response", aiErrorText("studio.aiError.personal.invalidUploadResponse", "클라우드 추론 런타임 업로드 응답이 올바르지 않아요."));
  try {
    for (let index = 0; index < upload.chunks; index += 1) {
      signal.throwIfAborted();
      assertGenerativeAiOn();
      const bytes = new Uint8Array(await file.slice(index * CHUNK, (index + 1) * CHUNK).arrayBuffer());
      await json(`/uploads/${upload.id}/chunks/${index}`, { method: "PUT", signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ data: base64(bytes) }) }, scope);
      onProgress(Math.round(((index + 1) / upload.chunks) * 100));
    }
    await json(`/uploads/${upload.id}/complete`, { method: "POST", signal, headers: { "Content-Type": "application/json" }, body: "{}" }, scope);
    return upload.id;
  } catch (error) {
    void request(`/uploads/${upload.id}`, { method: "DELETE" }, undefined, scope).catch(() => undefined);
    throw error;
  }
}

export async function listPersonalInferenceJobs(signal?: AbortSignal): Promise<PersonalInferenceJob[]> {
  const value = await json<{ jobs?: unknown[] }>("/jobs", { signal });
  if (!Array.isArray(value.jobs) || value.jobs.length > 40) throw new PersonalInferenceError("job_list_unknown", aiErrorText("studio.aiError.personal.jobListUnknown", "클라우드 추론 작업 목록을 확인하지 못했어요."));
  return value.jobs.map(validatePersonalInferenceJob);
}
export async function submitPersonalInferenceJob(input: PersonalInferenceRequest | StoryInferenceRequest, key: string, signal: AbortSignal, scope?: string): Promise<PersonalInferenceJob> {
  if (!/^[A-Za-z0-9_-]{16,128}$/u.test(key)) throw new PersonalInferenceError("invalid_idempotency_key", aiErrorText("studio.aiError.personal.invalidIdempotencyKey", "중복 방지 요청 키가 올바르지 않아요."));
  assertGenerativeAiOn();
  return validatePersonalInferenceJob(await json("/jobs", { method: "POST", signal, headers: { "Content-Type": "application/json", "Idempotency-Key": key }, body: JSON.stringify(input) }, scope));
}
export async function cancelPersonalInferenceJob(id: string, scope?: string, signal?: AbortSignal): Promise<PersonalInferenceJob> {
  if (!ID.test(id)) throw new PersonalInferenceError("invalid_job_id", aiErrorText("studio.aiError.personal.invalidJobId", "작업 ID가 올바르지 않아요."));
  return validatePersonalInferenceJob(await json(`/jobs/${id}/cancel`, { method: "POST", signal, headers: { "Content-Type": "application/json" }, body: "{}" }, scope));
}
export async function downloadPersonalInferenceArtifact(job: PersonalInferenceJob, artifact: PersonalInferenceArtifact, signal: AbortSignal, onProgress: (percent: number) => void, scope?: string): Promise<Blob> {
  validatePersonalInferenceJob(job);
  if (job.state !== "succeeded" || !job.artifacts.some((entry) => entry.name === artifact.name && entry.sha256 === artifact.sha256 && entry.bytes === artifact.bytes && entry.mime === artifact.mime)) throw new PersonalInferenceError("unverified_artifact", aiErrorText("studio.aiError.personal.unverifiedArtifact", "검증되지 않은 결과 파일이에요."));
  const output = new Uint8Array(artifact.bytes);
  const chunks = Math.ceil(artifact.bytes / CHUNK);
  for (let index = 0; index < chunks; index += 1) {
    const response = await request(`/jobs/${job.id}/artifacts/${artifact.name}/chunks/${index}`, { signal }, CHUNK, scope);
    const bytes = new Uint8Array(await response.arrayBuffer());
    const expected = Math.min(CHUNK, artifact.bytes - index * CHUNK);
    if (bytes.length !== expected) throw new PersonalInferenceError("artifact_chunk_truncated", aiErrorText("studio.aiError.personal.artifactChunkTruncated", "결과 파일 조각이 잘렸어요."));
    output.set(bytes, index * CHUNK);
    onProgress(Math.round(((index + 1) / chunks) * 100));
  }
  if (await sha256(output.buffer) !== artifact.sha256) throw new PersonalInferenceError("integrity_mismatch", aiErrorText("studio.aiError.personal.integrityMismatch", "결과 파일 무결성 검사에 실패했어요."));
  return new Blob([output], { type: artifact.mime });
}

/** Read-only recovery after a lost submission response; this never creates or retries a job. */
export async function lookupPersonalInferenceJob(key: string, signal: AbortSignal, scope?: string): Promise<PersonalInferenceJob | null> {
  if (!/^[A-Za-z0-9_-]{16,128}$/u.test(key)) throw new PersonalInferenceError("invalid_idempotency_key", "중복 방지 요청 키가 올바르지 않아요.");
  const value = await json<{ job?: unknown }>(`/jobs/by-key/${key}`, { signal }, scope);
  if (value.job === null) return null;
  return validatePersonalInferenceJob(value.job);
}
