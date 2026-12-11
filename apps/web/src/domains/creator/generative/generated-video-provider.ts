import { z } from "zod";
import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import { sha256HexPortable } from "@/shared/lib/sha256-portable";
import { assertGeneratedVideoActive } from "./generated-video-media";

const t = (ko: string, en: string) => translateBilingualPair("studio.generative.provider", ko, en);
/** 2026-12-09 fal 공식 모델 API schema 확인. 제출은 사용자가 선택한 하나의 모델만 호출한다. */
export const GENERATED_VIDEO_ENGINES = [
  { id: "veo", label: "Veo 3.1 Fast", model: "fal-ai/veo3.1/fast/image-to-video", durations: [4, 6, 8], defaultDuration: 6, resolutions: ["720p", "1080p"],
    docs: "https://fal.ai/models/fal-ai/veo3.1/fast/image-to-video/api" },
  { id: "kling", label: "Kling 3.0 Pro", model: "fal-ai/kling-video/v3/pro/image-to-video", durations: [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], defaultDuration: 6, resolutions: ["provider-default"],
    docs: "https://fal.ai/models/fal-ai/kling-video/v3/pro/image-to-video/api" },
  { id: "seedance", label: "Seedance 2.0 Fast", model: "bytedance/seedance-2.0/fast/image-to-video", durations: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], defaultDuration: 6, resolutions: ["480p", "720p"],
    docs: "https://fal.ai/models/bytedance/seedance-2.0/fast/image-to-video/api" },
] as const;
export type GeneratedVideoEngineId = (typeof GENERATED_VIDEO_ENGINES)[number]["id"];
export const GENERATED_VIDEO_BATCH_LIMIT = 8;
export const GENERATED_VIDEO_ACTIVE_LIMIT = 3;
export type GeneratedVideoResolution = "480p" | "720p" | "1080p" | "provider-default";
export interface GeneratedVideoProviderInput {
  readonly engine: GeneratedVideoEngineId; readonly image: string; readonly prompt: string;
  readonly durationSec: number; readonly generateAudio: boolean;
  readonly aspect: "16:9" | "9:16"; readonly costConfirmed: boolean; readonly resolution?: GeneratedVideoResolution;
}
const requestId = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/u);
export const generatedVideoSourceImageSchema = z.object({
  hash: z.string().regex(/^sha256:[a-f0-9]{64}$/u), bytes: z.number().int().min(1).max(8 * 1024 * 1024),
  mime: z.enum(["image/png", "image/jpeg", "image/webp"]),
}).strict();
export type GeneratedVideoSourceImage = z.infer<typeof generatedVideoSourceImageSchema>;
const batchSchema = z.object({
  id: z.string().uuid(), index: z.number().int().min(0).max(GENERATED_VIDEO_BATCH_LIMIT - 1),
  total: z.number().int().min(1).max(GENERATED_VIDEO_BATCH_LIMIT),
  sourceCutId: z.string().trim().min(1).max(240), sourceLabel: z.string().trim().min(1).max(240),
}).strict();
export const generatedVideoJobSchema = z.object({
  id: z.string().uuid(), scope: z.string().min(1).max(1024), engine: z.enum(["veo", "kling", "seedance"]),
  prompt: z.string().min(1).max(2000), fingerprint: z.string().regex(/^[a-f0-9]{64}$/u), durationSec: z.number().int().min(3).max(15),
  generateAudio: z.boolean(), aspect: z.enum(["16:9", "9:16"]),
  resolution: z.enum(["480p", "720p", "1080p", "provider-default"]).optional(),
  sourceImage: generatedVideoSourceImageSchema.optional(), batch: batchSchema.optional(), cancellationRequested: z.boolean().optional(),
  state: z.enum(["prepared", "submission-unknown", "queued", "running", "cancel-requested", "cancelled", "completed", "failed"]),
  providerRequestId: requestId.optional(), createdAt: z.string().datetime(), updatedAt: z.string().datetime(),
  artifact: z.object({ hash: z.string().regex(/^sha256:[a-f0-9]{64}$/u), bytes: z.number().int().min(1).max(64 * 1024 * 1024), mime: z.enum(["video/mp4", "video/webm"]), name: z.string().min(1).max(240) }).strict().optional(),
}).strict().superRefine((job, context) => {
  if (["queued", "running", "cancel-requested", "completed"].includes(job.state) && !job.providerRequestId) context.addIssue({ code: "custom", message: "공급자 작업 식별자가 없습니다." });
  if (job.state === "completed" && !job.artifact) context.addIssue({ code: "custom", message: "검증한 영상 원본이 없습니다." });
  if (job.batch && (!job.sourceImage || job.batch.index >= job.batch.total)) context.addIssue({ code: "custom", message: "배치의 원본 또는 순서가 올바르지 않습니다." });
  try { generatedVideoResolution(job); } catch { context.addIssue({ code: "custom", message: "엔진이 지원하지 않는 생성 해상도입니다." }); }
});
export type GeneratedVideoProviderJob = z.infer<typeof generatedVideoJobSchema>;
export interface GeneratedVideoProviderDependencies { readonly fetch?: typeof fetch; readonly signal: AbortSignal }
const QUEUE = "https://queue.fal.run/";

export function generatedVideoEngine(id: GeneratedVideoEngineId) {
  const engine = GENERATED_VIDEO_ENGINES.find((item) => item.id === id);
  if (!engine) throw new Error(t("지원하지 않는 영상 엔진이에요.", "This video engine is not supported."));
  return engine;
}
export function generatedVideoResolution(input: Pick<GeneratedVideoProviderInput, "engine" | "resolution">): GeneratedVideoResolution {
  const resolution = input.resolution ?? (input.engine === "kling" ? "provider-default" : "720p");
  if (!(generatedVideoEngine(input.engine).resolutions as readonly string[]).includes(resolution)) throw new RangeError(t("선택한 엔진이 지원하는 생성 해상도를 골라 주세요.", "Choose a generation resolution supported by this engine."));
  return resolution;
}
export function readGeneratedVideoSourceImage(image: string): { readonly bytes: Uint8Array<ArrayBuffer>; readonly mime: GeneratedVideoSourceImage["mime"] } {
  const prefix = /^data:image\/(png|jpeg|webp);base64,/u.exec(image);
  if (!prefix || image.length > 11_185_000) throw new RangeError(t("8MiB 이하의 PNG·JPEG·WebP 원본 이미지를 선택해 주세요.", "Choose a PNG, JPEG or WebP image no larger than 8 MiB."));
  const base64 = image.slice(prefix[0].length);
  if (base64.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/u.test(base64)) throw new TypeError(t("참조 이미지 형식이 올바르지 않아요.", "The reference image is invalid."));
  const raw = atob(base64);
  const signature = prefix[1] === "png" ? raw.startsWith("\x89PNG\r\n\x1a\n") : prefix[1] === "jpeg" ? raw.charCodeAt(0) === 255 && raw.charCodeAt(1) === 216 : raw.startsWith("RIFF") && raw.slice(8, 12) === "WEBP";
  if (!signature || raw.length > 8 * 1024 * 1024) throw new RangeError(t("참조 이미지의 원본 서명이나 용량이 올바르지 않아요.", "The reference image signature or size is invalid."));
  const bytes = new Uint8Array(raw.length);
  for (let index = 0; index < raw.length; index += 1) bytes[index] = raw.charCodeAt(index);
  return { bytes, mime: prefix[1] === "png" ? "image/png" : prefix[1] === "jpeg" ? "image/jpeg" : "image/webp" };
}
export function generatedVideoProviderInput(input: GeneratedVideoProviderInput): Record<string, string | boolean> {
  const engine = generatedVideoEngine(input.engine);
  if (!input.costConfirmed) throw new Error(t("선택한 영상 생성의 사용자 계정 과금을 확인해 주세요.", "Confirm billing to your account for this video generation."));
  if (!input.prompt.trim() || input.prompt.length > 2000 || !(engine.durations as readonly number[]).includes(input.durationSec) || !["16:9", "9:16"].includes(input.aspect) || typeof input.generateAudio !== "boolean") throw new RangeError(t("프롬프트·영상 길이·화면 비율을 확인해 주세요.", "Check the prompt, duration and aspect ratio."));
  readGeneratedVideoSourceImage(input.image);
  const resolution = generatedVideoResolution(input);
  const common = { prompt: input.prompt.trim(), generate_audio: input.generateAudio };
  if (input.engine === "kling") return { ...common, start_image_url: input.image, duration: String(input.durationSec), enable_safety_checker: true };
  return { ...common, image_url: input.image, duration: input.engine === "veo" ? `${input.durationSec}s` : String(input.durationSec), aspect_ratio: input.aspect, resolution, ...(input.engine === "seedance" ? { codec: "H264", bitrate_mode: "standard" } : {}) };
}
export function generatedVideoRequestFingerprint(input: GeneratedVideoProviderInput): string {
  return sha256HexPortable(new TextEncoder().encode(JSON.stringify([input.engine, generatedVideoProviderInput(input)])));
}
export function generatedVideoQueueUrl(engineId: GeneratedVideoEngineId, id: string, action: "status" | "result" | "cancel"): string {
  requestId.parse(id);
  const app = generatedVideoEngine(engineId).model.split("/").slice(0, 2).join("/");
  return `${QUEUE}${app}/requests/${id}${action === "result" ? "" : `/${action}`}`;
}

export class GeneratedVideoProviderHttpError extends Error {
  constructor(readonly status: number) { super(t(`영상 공급자 요청이 실패했어요 (${status}). 키·잔액·작업 내역을 확인해 주세요.`, `The video provider request failed (${status}). Check your key, balance and job history.`)); }
}
async function boundedBytes(response: Response, max: number, signal: AbortSignal, acceptedStatuses: readonly number[] = []): Promise<Uint8Array<ArrayBuffer>> {
  if (!response.ok && !acceptedStatuses.includes(response.status)) { await response.body?.cancel(); throw new GeneratedVideoProviderHttpError(response.status); }
  if (!response.body || Number(response.headers.get("content-length") ?? 0) > max) { await response.body?.cancel(); throw new Error(t("공급자 응답이 파일 용량 한도를 넘었어요.", "The provider response exceeds the size limit.")); }
  const reader = response.body.getReader(); const chunks: Uint8Array[] = []; let size = 0;
  try {
    for (;;) {
      assertGeneratedVideoActive(signal); const chunk = await reader.read(); assertGeneratedVideoActive(signal);
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > max) throw new Error(t("공급자 응답이 파일 용량 한도를 넘었어요.", "The provider response exceeds the size limit."));
      chunks.push(chunk.value);
    }
    const bytes = new Uint8Array(new ArrayBuffer(size)); let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    return bytes;
  } catch (error) { await reader.cancel().catch(() => undefined); throw error; }
  finally { reader.releaseLock(); }
}
async function queueJson(url: string, key: string, deps: GeneratedVideoProviderDependencies, method = "GET", body?: unknown, acceptedStatuses: readonly number[] = []): Promise<unknown> {
  assertGeneratedVideoActive(deps.signal);
  if (!key.trim() || /[\r\n]/u.test(key)) throw new Error(t("본인의 fal API 키를 통합 설정에서 연결해 주세요.", "Connect your fal API key in AI settings."));
  const signal = AbortSignal.any([deps.signal, AbortSignal.timeout(30_000)]);
  const response = await (deps.fetch ?? fetch)(url, { method, signal, credentials: "omit", redirect: "error", headers: { Authorization: `Key ${key.trim()}`, ...(body === undefined ? {} : { "Content-Type": "application/json" }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const bytes = await boundedBytes(response, 256 * 1024, signal, acceptedStatuses); assertGeneratedVideoActive(deps.signal);
  try { return JSON.parse(new TextDecoder().decode(bytes)); }
  catch { throw new Error(t("공급자 응답의 형식이 올바르지 않아요. 같은 요청을 자동 재접수하지 않았어요.", "The provider response is invalid. The request was not automatically resubmitted.")); }
}
export async function submitGeneratedVideoProvider(input: GeneratedVideoProviderInput, key: string, deps: GeneratedVideoProviderDependencies): Promise<string> {
  const body = generatedVideoProviderInput(input);
  const value = z.object({ request_id: requestId, status_url: z.string().optional(), response_url: z.string().optional(), cancel_url: z.string().optional() }).parse(await queueJson(`${QUEUE}${generatedVideoEngine(input.engine).model}`, key, deps, "POST", body));
  for (const [supplied, action] of [[value.status_url, "status"], [value.response_url, "result"], [value.cancel_url, "cancel"]] as const) {
    if (supplied !== undefined && supplied !== generatedVideoQueueUrl(input.engine, value.request_id, action)) throw new Error(t("공급자 작업 주소가 선택한 엔진과 일치하지 않아요.", "The provider job URL does not match the selected engine."));
  }
  return value.request_id;
}
export async function pollGeneratedVideoProvider(engine: GeneratedVideoEngineId, id: string, key: string, deps: GeneratedVideoProviderDependencies): Promise<"queued" | "running" | "completed" | "cancelled" | "failed"> {
  const result = z.object({ request_id: requestId, status: z.enum(["IN_QUEUE", "IN_PROGRESS", "COMPLETED"]), error: z.string().max(8192).nullish(), error_type: z.string().max(160).nullish() }).parse(await queueJson(generatedVideoQueueUrl(engine, id, "status"), key, deps));
  if (result.request_id !== id) throw new Error(t("공급자가 다른 영상 작업의 상태를 반환했어요.", "The provider returned the status of another video job."));
  // fal의 COMPLETED는 성공·실패·취소 모두를 포함한다. 원본 검증 전까지 제품 완료 상태로 쓰지 않는다.
  if (result.status === "COMPLETED") return result.error_type === "client_cancelled" ? "cancelled" : result.error || result.error_type ? "failed" : "completed";
  return result.status === "IN_QUEUE" ? "queued" : "running";
}
export async function cancelGeneratedVideoProvider(engine: GeneratedVideoEngineId, id: string, key: string, deps: GeneratedVideoProviderDependencies): Promise<"cancel-requested" | "cancelled"> {
  const result = z.object({ status: z.enum(["OK", "CANCELLATION_REQUESTED", "ALREADY_COMPLETED", "NOT_FOUND"]) }).parse(await queueJson(generatedVideoQueueUrl(engine, id, "cancel"), key, deps, "PUT", undefined, [400, 404]));
  if (result.status === "ALREADY_COMPLETED") throw new Error(t("이미 완료된 작업이에요. 상태를 다시 조회해 결과를 가져와 주세요.", "The job has already completed. Refresh to retrieve its result."));
  if (result.status === "NOT_FOUND") throw new Error(t("공급자에서 이 요청 ID를 찾지 못했어요. 현재 연결한 계정과 요청 ID를 확인해 주세요.", "The provider could not find this request. Check the connected account and request ID."));
  return result.status === "OK" ? "cancelled" : "cancel-requested";
}
function safeArtifactUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && !url.port && !url.hash
      && (url.hostname === "fal.media" || url.hostname.endsWith(".fal.media") || (url.hostname === "storage.googleapis.com" && url.pathname.startsWith("/falserverless/")));
  } catch { return false; }
}
export async function downloadGeneratedVideoProvider(engine: GeneratedVideoEngineId, id: string, key: string, deps: GeneratedVideoProviderDependencies): Promise<Blob> {
  const result = z.object({ video: z.object({ url: z.string().refine(safeArtifactUrl), content_type: z.enum(["video/mp4", "video/webm"]).optional(), file_size: z.number().int().positive().max(64 * 1024 * 1024).optional() }) }).parse(await queueJson(generatedVideoQueueUrl(engine, id, "result"), key, deps));
  const signal = AbortSignal.any([deps.signal, AbortSignal.timeout(60_000)]);
  // 산출물 호스트에는 사용자 키·쿠키를 절대 전달하지 않는다.
  const response = await (deps.fetch ?? fetch)(result.video.url, { signal, credentials: "omit", redirect: "error" });
  const bytes = await boundedBytes(response, 64 * 1024 * 1024, signal); assertGeneratedVideoActive(deps.signal);
  if (result.video.file_size !== undefined && bytes.byteLength !== result.video.file_size) throw new Error(t("영상 원본이 끝까지 전송되지 않았어요.", "The video download is incomplete."));
  const { generatedVideoMime } = await import("./generated-video-media");
  const untyped = new Blob([bytes], { type: result.video.content_type ?? "" });
  const mime = await generatedVideoMime(untyped); assertGeneratedVideoActive(deps.signal);
  return new Blob([bytes], { type: mime });
}
