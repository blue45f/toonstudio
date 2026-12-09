import { z } from "zod";
import { generatedVideoMime } from "../generative/generated-video-media";
import { assertLipSyncActive } from "./lip-sync-audio";
import { NEURAL_LIP_SYNC_LIMITS, NEURAL_LIP_SYNC_MODEL, neuralLipSyncText as t, type NeuralLipSyncPrepared } from "./neural-lip-sync-input";

const requestIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/u);
const BASE = "https://queue.fal.run/";
const APP = "fal-ai/kling-video";
export interface NeuralLipSyncProviderDependencies { readonly signal: AbortSignal; readonly fetch?: typeof fetch }
export class NeuralLipSyncHttpError extends Error {
  constructor(readonly status: number) { super(t("AI 립싱크 공급자 요청이 실패했어요 (" + status + "). 키와 작업 내역을 확인해 주세요.", "The AI lip sync provider request failed (" + status + "). Check the key and job history.")); }
}
export function neuralLipSyncQueueUrl(id: string, action: "status" | "result" | "cancel"): string {
  requestIdSchema.parse(id); return BASE + APP + "/requests/" + id + (action === "result" ? "" : "/" + action);
}
async function bounded(response: Response, max: number, signal: AbortSignal, accepted: readonly number[] = []): Promise<Uint8Array<ArrayBuffer>> {
  if (!response.ok && !accepted.includes(response.status)) { await response.body?.cancel(); throw new NeuralLipSyncHttpError(response.status); }
  const length = Number(response.headers.get("content-length") ?? 0);
  if (!response.body || !Number.isFinite(length) || length < 0 || length > max) { await response.body?.cancel(); throw new Error(t("공급자 응답 용량이 한도를 넘거나 올바르지 않아요.", "The provider response size is invalid or exceeds its limit.")); }
  const reader = response.body.getReader(); const chunks: Uint8Array[] = []; let size = 0;
  try {
    for (;;) {
      assertLipSyncActive(signal); const chunk = await reader.read(); assertLipSyncActive(signal);
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > max) throw new Error(t("공급자 응답 용량이 한도를 넘었어요.", "The provider response exceeds its size limit."));
      chunks.push(chunk.value);
    }
    const bytes = new Uint8Array(new ArrayBuffer(size)); let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    return bytes;
  } catch (cause) {
    try { await reader.cancel(); } catch (cancelCause) { if (!signal.aborted) throw new AggregateError([cause, cancelCause], "응답 읽기와 정리를 완료하지 못했어요.", { cause: cancelCause }); }
    throw cause;
  } finally { reader.releaseLock(); }
}
async function json(url: string, key: string, deps: NeuralLipSyncProviderDependencies, method = "GET", body?: unknown, accepted: readonly number[] = []): Promise<unknown> {
  assertLipSyncActive(deps.signal);
  if (!key.trim() || /[\r\n]/u.test(key)) throw new Error(t("통합 AI 설정에서 본인의 fal 키를 연결해 주세요.", "Connect your fal key in AI settings."));
  const signal = AbortSignal.any([deps.signal, AbortSignal.timeout(30_000)]);
  const response = await (deps.fetch ?? fetch)(url, { method, signal, credentials: "omit", redirect: "error", headers: { Authorization: "Key " + key.trim(), ...(body === undefined ? {} : { "Content-Type": "application/json" }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const bytes = await bounded(response, 256 * 1024, signal, accepted); assertLipSyncActive(deps.signal);
  try { return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); }
  catch { throw new Error(t("공급자 응답을 읽지 못했어요. 같은 유료 요청은 자동 재접수하지 않아요.", "The provider response could not be read. The paid request will not be resubmitted automatically.")); }
}

/** 2026-12-09 공식 Kling Avatar v2 schema: image_url + audio_url, 음성 길이를 따르는 영상. */
export async function submitNeuralLipSync(input: NeuralLipSyncPrepared, key: string, deps: NeuralLipSyncProviderDependencies): Promise<string> {
  if (!input.imageDataUrl.startsWith("data:image/") || !input.audioDataUrl.startsWith("data:audio/wav;base64,") || input.image.size > NEURAL_LIP_SYNC_LIMITS.imageBytes || input.submittedAudio.size > 44 + 48000 * 4 * NEURAL_LIP_SYNC_LIMITS.maxSeconds || input.durationSec <= 0 || input.durationSec > NEURAL_LIP_SYNC_LIMITS.maxSeconds + 1 / 48000) throw new Error(t("검증된 이미지와 음성 입력이 필요해요.", "Verified image and audio inputs are required."));
  const result = z.object({ request_id: requestIdSchema, status_url: z.string().optional(), response_url: z.string().optional(), cancel_url: z.string().optional() }).parse(await json(BASE + NEURAL_LIP_SYNC_MODEL, key, deps, "POST", { image_url: input.imageDataUrl, audio_url: input.audioDataUrl, prompt: input.prompt, enable_safety_checker: true }));
  for (const [url, action] of [[result.status_url, "status"], [result.response_url, "result"], [result.cancel_url, "cancel"]] as const) {
    if (url !== undefined && url !== neuralLipSyncQueueUrl(result.request_id, action)) throw new Error(t("공급자 작업 주소가 선택한 모델과 다릅니다.", "The provider job URL differs from the selected model."));
  }
  return result.request_id;
}
export async function pollNeuralLipSync(id: string, key: string, deps: NeuralLipSyncProviderDependencies): Promise<"queued" | "running" | "completed" | "failed" | "cancelled"> {
  const value = z.object({ request_id: requestIdSchema, status: z.enum(["IN_QUEUE", "IN_PROGRESS", "COMPLETED"]), error: z.string().max(8192).nullish(), error_type: z.string().max(160).nullish() }).parse(await json(neuralLipSyncQueueUrl(id, "status"), key, deps));
  if (value.request_id !== id) throw new Error(t("공급자가 다른 작업의 상태를 반환했어요.", "The provider returned another job's status."));
  return value.status === "COMPLETED" ? value.error_type === "client_cancelled" ? "cancelled" : value.error || value.error_type ? "failed" : "completed" : value.status === "IN_QUEUE" ? "queued" : "running";
}
export async function cancelNeuralLipSync(id: string, key: string, deps: NeuralLipSyncProviderDependencies): Promise<"cancelled" | "cancel-requested"> {
  const value = z.object({ status: z.enum(["OK", "CANCELLATION_REQUESTED", "ALREADY_COMPLETED", "NOT_FOUND"]) }).parse(await json(neuralLipSyncQueueUrl(id, "cancel"), key, deps, "PUT", undefined, [400, 404]));
  if (value.status === "ALREADY_COMPLETED") throw new Error(t("이미 완료된 작업이에요. 상태를 조회해 원본을 가져와 주세요.", "The job has already completed. Refresh its status to retrieve the original."));
  if (value.status === "NOT_FOUND") throw new Error(t("공급자에서 이 요청 ID를 찾지 못했어요.", "The provider could not find this request ID."));
  return value.status === "OK" ? "cancelled" : "cancel-requested";
}
function trustedArtifactUrl(value: string): boolean {
  try { const url = new URL(value); return url.protocol === "https:" && !url.username && !url.password && !url.port && !url.hash && (url.hostname === "fal.media" || url.hostname.endsWith(".fal.media") || url.hostname === "storage.googleapis.com" && url.pathname.startsWith("/falserverless/")); }
  catch { return false; }
}
export async function downloadNeuralLipSync(id: string, key: string, deps: NeuralLipSyncProviderDependencies): Promise<Blob> {
  const result = z.object({ video: z.object({ url: z.string().refine(trustedArtifactUrl), content_type: z.enum(["video/mp4", "video/webm", "application/octet-stream"]).optional(), file_size: z.number().int().positive().max(NEURAL_LIP_SYNC_LIMITS.resultBytes).optional() }), duration: z.number().positive().max(30).optional() }).parse(await json(neuralLipSyncQueueUrl(id, "result"), key, deps));
  const signal = AbortSignal.any([deps.signal, AbortSignal.timeout(60_000)]);
  // 서명된 산출물 URL에는 API 키·쿠키를 보내지 않고 리디렉션도 따라가지 않는다.
  const response = await (deps.fetch ?? fetch)(result.video.url, { signal, credentials: "omit", redirect: "error" });
  const bytes = await bounded(response, NEURAL_LIP_SYNC_LIMITS.resultBytes, signal); assertLipSyncActive(deps.signal);
  if (result.video.file_size !== undefined && bytes.byteLength !== result.video.file_size) throw new Error(t("생성 영상 원본을 끝까지 받지 못했어요.", "The generated original was not downloaded completely."));
  const blob = new Blob([bytes], { type: result.video.content_type === "application/octet-stream" ? "" : result.video.content_type ?? "" });
  const mime = await generatedVideoMime(blob); assertLipSyncActive(deps.signal);
  return new Blob([bytes], { type: mime });
}
