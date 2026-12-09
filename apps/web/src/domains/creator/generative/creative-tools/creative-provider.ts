import { z } from "zod";
import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import {
  CREATIVE_LIMITS, type CreativeArtifact, type CreativeOperation,
  type CreativeProviderDependencies, type CreativeRequest,
} from "./creative-provider-schema";
import { creativeModel, creativeProviderRequest } from "./creative-provider-request";
import {
  assertCreativeActive, creativeBoundedBytes, creativeOutputMime,
  creativeQueueJson, safeCreativeArtifactUrl,
} from "./creative-provider-transport";

export { creativeModel, creativeRequestFingerprint } from "./creative-provider-request";
export type { CreativeProviderDependencies } from "./creative-provider-schema";
const t = (ko: string, en: string) => translateBilingualPair("studio.generative.creativeProvider", ko, en);
const QUEUE = "https://queue.fal.run/";
const requestIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/u);
const submittedSchema = z.object({
  request_id: requestIdSchema,
  status_url: z.string().max(2048).nullish(),
  response_url: z.string().max(2048).nullish(),
  cancel_url: z.string().max(2048).nullish(),
});
const statusSchema = z.object({
  request_id: requestIdSchema,
  status: z.enum(["IN_QUEUE", "IN_PROGRESS", "COMPLETED"]),
  error: z.string().max(8192).nullish(),
  error_type: z.string().max(160).nullish(),
});
const cancellationSchema = z.object({
  status: z.enum(["OK", "CANCELLATION_REQUESTED", "ALREADY_COMPLETED", "NOT_FOUND"]),
});
const artifactSchema = z.object({
  url: z.string().max(8192).refine(safeCreativeArtifactUrl),
  content_type: z.string().max(128).nullish(),
  file_size: z.number().int().positive().max(CREATIVE_LIMITS.videoOutputBytes).nullish(),
});
type ArtifactDescriptor = z.infer<typeof artifactSchema>;
export type CreativePollState = "queued" | "running" | "completed" | "failed" | "cancelled";
function invalidResponse(): never {
  throw new Error(t("공급자 응답이 선택한 작업의 형식과 일치하지 않아요. 작업 내역에서 요청 ID를 확인해 주세요.", "The provider response does not match the selected operation. Check the request ID in the job history."));
}
function parseResponse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) return invalidResponse();
  return result.data;
}
/** 하위 경로까지 포함한 접수 주소와 달리, 큐 조회는 공급자 소유자/앱 두 부분만 사용한다. */
export function creativeQueueUrl(operation: CreativeOperation, id: string, action: "status" | "result" | "cancel"): string {
  requestIdSchema.parse(id);
  const app = creativeModel(operation).id.split("/").slice(0, 2).join("/");
  return QUEUE + app + "/requests/" + id + (action === "result" ? "" : "/" + action);
}
export async function submitCreativeTool(input: CreativeRequest, key: string, deps: CreativeProviderDependencies): Promise<string> {
  assertCreativeActive(deps.signal);
  if (!input.costConfirmed) {
    throw new Error(t("선택한 창작 작업의 사용자 계정 과금을 확인해 주세요.", "Confirm billing to your account for this creative operation."));
  }
  const body = creativeProviderRequest(input);
  // 네트워크 오류·시간 초과·형식 오류 뒤에도 자동 재접수하지 않는다.
  const response = await creativeQueueJson(QUEUE + creativeModel(input.operation).id, key, deps, "POST", body);
  const submitted = parseResponse(submittedSchema, response.value);
  for (const [supplied, action] of [
    [submitted.status_url, "status"], [submitted.response_url, "result"], [submitted.cancel_url, "cancel"],
  ] as const) {
    if (supplied != null && supplied !== creativeQueueUrl(input.operation, submitted.request_id, action)) {
      return invalidResponse();
    }
  }
  return submitted.request_id;
}
export async function pollCreativeTool(operation: CreativeOperation, id: string, key: string, deps: CreativeProviderDependencies): Promise<CreativePollState> {
  const response = await creativeQueueJson(creativeQueueUrl(operation, id, "status"), key, deps);
  const status = parseResponse(statusSchema, response.value);
  if (status.request_id !== id) return invalidResponse();
  // 공급자의 COMPLETED에는 실패와 취소도 포함된다. 산출물 검증 전에는 제품의 완료로 저장하지 않는다.
  if (status.status === "COMPLETED") {
    if (status.error_type === "client_cancelled") return "cancelled";
    return status.error || status.error_type ? "failed" : "completed";
  }
  return status.status === "IN_QUEUE" ? "queued" : "running";
}
export async function cancelCreativeTool(operation: CreativeOperation, id: string, key: string, deps: CreativeProviderDependencies): Promise<"cancel-requested" | "cancelled"> {
  const response = await creativeQueueJson(creativeQueueUrl(operation, id, "cancel"), key, deps, "PUT", undefined, [400, 404]);
  const result = parseResponse(cancellationSchema, response.value);
  if (response.status === 400 && result.status === "ALREADY_COMPLETED") {
    throw new Error(t("이미 완료된 작업이에요. 상태를 다시 조회해 결과를 가져와 주세요.", "The job has already completed. Refresh to retrieve its result."));
  }
  if (response.status === 404 && result.status === "NOT_FOUND") {
    throw new Error(t("공급자에서 이 요청 ID를 찾지 못했어요. 연결한 계정과 요청 ID를 확인해 주세요.", "The provider could not find this request. Check the connected account and request ID."));
  }
  if (response.status === 200 && result.status === "OK") return "cancelled";
  if (response.status === 202 && result.status === "CANCELLATION_REQUESTED") return "cancel-requested";
  return invalidResponse();
}
function descriptors(operation: CreativeOperation, value: unknown): { readonly kind: "image" | "video"; readonly files: readonly ArtifactDescriptor[] } {
  if (!operation.startsWith("image-")) {
    return { kind: "video", files: [parseResponse(z.object({ video: artifactSchema }), value).video] };
  }
  if (operation === "image-remove-background" || operation === "image-upscale") {
    return { kind: "image", files: [parseResponse(z.object({ image: artifactSchema }), value).image] };
  }
  const maximum = operation === "image-layers" ? CREATIVE_LIMITS.maxOutputs
    : operation === "image-inpaint" || operation === "image-expand" ? 4 : 6;
  return { kind: "image", files: parseResponse(z.object({ images: z.array(artifactSchema).min(1).max(maximum) }), value).images };
}
function mediaType(value: string | null | undefined): string | undefined {
  const normalized = value?.split(";")[0]?.trim().toLowerCase();
  return !normalized || normalized === "application/octet-stream" ? undefined : normalized;
}
function assertDescriptor(descriptor: ArtifactDescriptor, kind: "image" | "video", maximum: number): void {
  const mime = mediaType(descriptor.content_type);
  if ((descriptor.file_size != null && descriptor.file_size > maximum)
    || (mime !== undefined && !(kind === "image" ? ["image/png", "image/jpeg", "image/webp"] : ["video/mp4", "video/webm"]).includes(mime))) {
    invalidResponse();
  }
}
async function downloadArtifact(
  descriptor: ArtifactDescriptor, kind: "image" | "video", maximum: number,
  deps: CreativeProviderDependencies,
): Promise<Blob> {
  assertCreativeActive(deps.signal);
  const signal = AbortSignal.any([deps.signal, AbortSignal.timeout(60_000)]);
  // 산출물에는 API 키·쿠키를 전달하지 않는다. 리다이렉트 목적지에 대한 재요청도 허용하지 않는다.
  const response = await (deps.fetch ?? fetch)(descriptor.url, { signal, credentials: "omit", redirect: "error" });
  const bytes = await creativeBoundedBytes(response, maximum, signal);
  assertCreativeActive(deps.signal);
  if (descriptor.file_size != null && bytes.byteLength !== descriptor.file_size) {
    throw new Error(t("생성 원본이 끝까지 전송되지 않았어요.", "The generated file download is incomplete."));
  }
  const actualMime = creativeOutputMime(bytes, kind);
  for (const expected of [mediaType(descriptor.content_type), mediaType(response.headers.get("content-type"))]) {
    if (expected !== undefined && expected !== actualMime) {
      throw new TypeError(t("생성 원본의 실제 형식과 응답 형식이 일치하지 않아요.", "The generated file signature and response format do not match."));
    }
  }
  return new Blob([bytes], { type: actualMime });
}
export async function downloadCreativeTool(operation: CreativeOperation, id: string, key: string, deps: CreativeProviderDependencies): Promise<CreativeArtifact[]> {
  const response = await creativeQueueJson(creativeQueueUrl(operation, id, "result"), key, deps);
  if (operation === "visual-prompt") {
    const result = parseResponse(z.object({ results: z.string().min(1).max(CREATIVE_LIMITS.textOutputBytes) }), response.value);
    if (!result.results.trim()) return invalidResponse();
    const bytes = new TextEncoder().encode(result.results);
    if (bytes.byteLength > CREATIVE_LIMITS.textOutputBytes) return invalidResponse();
    assertCreativeActive(deps.signal);
    return [{ blob: new Blob([bytes], { type: "text/plain" }), kind: "text", name: "caption.txt" }];
  }
  const { kind, files } = descriptors(operation, response.value);
  const maximum = kind === "image" ? CREATIVE_LIMITS.imageOutputBytes : CREATIVE_LIMITS.videoOutputBytes;
  // 모든 주소·타입·예고 용량을 먼저 검사하여 잘못된 결과 집합의 부분 다운로드를 피한다.
  for (const file of files) assertDescriptor(file, kind, maximum);
  const declaredTotal = files.reduce((sum, file) => sum + (file.file_size ?? 0), 0);
  if (declaredTotal > CREATIVE_LIMITS.totalOutputBytes) return invalidResponse();
  const artifacts: CreativeArtifact[] = [];
  let totalBytes = 0;
  for (const [index, file] of files.entries()) {
    const remaining = CREATIVE_LIMITS.totalOutputBytes - totalBytes;
    if (remaining <= 0) throw new RangeError(t("생성 결과의 합계가 저장 용량 한도를 넘었어요.", "The combined results exceed the storage limit."));
    const blob = await downloadArtifact(file, kind, Math.min(maximum, remaining), deps);
    totalBytes += blob.size;
    const extension = blob.type === "image/jpeg" ? "jpg" : blob.type.slice(blob.type.indexOf("/") + 1);
    artifacts.push({
      blob, kind, name: "creative-" + operation + "-" + (index + 1) + "." + extension,
      ...(operation === "image-layers" ? { layerIndex: index } : {}),
    });
  }
  assertCreativeActive(deps.signal);
  return artifacts;
}
