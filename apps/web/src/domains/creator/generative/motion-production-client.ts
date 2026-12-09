import { z } from "zod";
import { api, apiPath } from "@/platform/api";
import { studioMediaBlobSha256 } from "../media-provenance/studio-media-provenance";
import { generatedVideoMime } from "./generated-video-media";
import type { MotionAssetKind, MotionOperation } from "./motion-production-contract";

const taskId = z.string().regex(/^[1-9]\d{0,15}$/u).refine((value) => Number.isSafeInteger(Number(value)));
const receiptSchema = z.object({ id: taskId, kind: z.enum(["video", "image"]), traceId: z.string().max(80).optional(), credits: z.number().nonnegative().optional() }).strict();
const utilitySchema = z.object({ kind: z.literal("data"), data: z.unknown() }).strict();
const statusSchema = z.object({
  id: taskId, kind: z.enum(["video", "image"]),
  state: z.enum(["queued", "running", "succeeded", "failed", "blocked"]),
  url: z.string().max(4096).optional(), error: z.string().max(500).optional(), providerStatus: z.number().int().optional(), traceId: z.string().max(80).optional(),
}).strict();
export type MotionReceipt = z.infer<typeof receiptSchema>;
export type MotionTaskStatus = z.infer<typeof statusSchema>;
function headers(key: string): Record<string, string> {
  if (!key.trim() || key.length > 512 || /[\r\n]/u.test(key)) throw new Error("API 키를 확인해 주세요.");
  return { "X-Motion-Api-Key": key.trim() };
}
export async function submitMotionRequest(operation: MotionOperation, payload: Record<string, unknown>, key: string, signal: AbortSignal): Promise<MotionReceipt | z.infer<typeof utilitySchema>> {
  const result = await api.post<unknown>("/studio-ai/motion/requests", { operation, payload, costConfirmed: !["select-mask", "verify-audio"].includes(operation) }, { headers: headers(key), signal, timeout: 60_000, retry: 0 });
  return z.union([receiptSchema, utilitySchema]).parse(result);
}
export async function readMotionTask(id: string, kind: MotionAssetKind, key: string, signal: AbortSignal): Promise<MotionTaskStatus> {
  taskId.parse(id);
  const result = statusSchema.parse(await api.get<unknown>("/studio-ai/motion/tasks/" + id, { params: { kind }, headers: headers(key), signal, timeout: 45_000, retry: 0 }));
  if (result.id !== id || result.kind !== kind) throw new Error("다른 제작 작업의 응답을 받았어요.");
  return result;
}
export async function readMotionCatalog(kind: "templates" | "speakers" | "restyles" | "balance", key: string, signal: AbortSignal): Promise<unknown> {
  return api.get<unknown>("/studio-ai/motion/catalog/" + kind, { headers: headers(key), signal, timeout: 45_000, retry: 0 });
}
export function motionFileData(file: File, signal: AbortSignal): Promise<string> {
  if (!file.size || file.size > 8 * 1024 * 1024) throw new Error("입력 파일은 0바이트 초과, 8MiB 이하여야 해요.");
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    const clean = () => signal.removeEventListener("abort", abort);
    const abort = () => { reader.abort(); clean(); reject(new DOMException("Aborted", "AbortError")); };
    reader.onerror = () => { clean(); reject(new Error("파일을 읽지 못했어요.")); };
    reader.onload = () => { clean(); if (typeof reader.result !== "string") reject(new Error("파일 형식을 확인하지 못했어요.")); else resolve(reader.result); };
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) { abort(); return; }
    reader.readAsDataURL(file);
  });
}
export async function uploadMotionInput(kind: "image" | "video" | "audio", data: string, name: string, key: string, signal: AbortSignal): Promise<{ id: string; kind: "image" | "video" | "audio" }> {
  if (data.length > 11_185_500) throw new Error("업로드 파일이 8MiB 한도를 넘었어요.");
  const value = z.object({ id: taskId, kind: z.enum(["image", "video", "audio"]) }).strict().parse(
    await api.post<unknown>("/studio-ai/motion/uploads/" + kind, { data, name }, { headers: headers(key), signal, timeout: 60_000, retry: 0 }),
  );
  if (value.kind !== kind) throw new Error("업로드한 입력 종류가 달라요.");
  return value;
}
export async function validateMotionArtifact(blob: Blob, kind: MotionAssetKind): Promise<string> {
  if (!blob.size || blob.size > 64 * 1024 * 1024) throw new Error("원본은 0바이트 초과, 64MiB 이하여야 해요.");
  if (kind === "video") return generatedVideoMime(blob);
  const bytes = new Uint8Array(await blob.slice(0, 32).arrayBuffer());
  const text = new TextDecoder("latin1").decode(bytes);
  const mime = bytes[0] === 137 && text.slice(1, 4) === "PNG" ? "image/png"
    : bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 ? "image/jpeg"
      : text.slice(0, 4) === "RIFF" && text.slice(8, 12) === "WEBP" ? "image/webp" : null;
  if (!mime || blob.type.split(";")[0] !== mime) throw new Error("실제 이미지 원본을 확인하지 못했어요.");
  return mime;
}
export async function downloadMotionArtifact(id: string, kind: MotionAssetKind, key: string, signal: AbortSignal): Promise<Blob> {
  taskId.parse(id);
  const response = await api.raw.post(apiPath("/studio-ai/motion/artifacts/" + id + "?kind=" + kind), {
    json: {}, headers: headers(key), signal, timeout: 90_000, retry: 0,
  });
  const mime = (response.headers.get("content-type") ?? "").split(";")[0];
  const expectedHash = response.headers.get("x-content-sha256");
  const expectedLength = Number(response.headers.get("content-length"));
  if (!expectedHash || !/^[a-f0-9]{64}$/u.test(expectedHash) || !Number.isSafeInteger(expectedLength)
    || expectedLength < 1 || expectedLength > 64 * 1024 * 1024 || !response.body) {
    await response.body?.cancel(); throw new Error("결과 파일의 검증 정보를 확인하지 못했어요.");
  }
  const reader = response.body.getReader(); const chunks: Uint8Array<ArrayBuffer>[] = []; let size = 0;
  try {
    for (;;) {
      if (signal.aborted) throw new DOMException("Aborted", "AbortError");
      const next = await reader.read(); if (next.done) break;
      size += next.value.byteLength;
      if (size > expectedLength || size > 64 * 1024 * 1024) throw new Error("결과 파일이 용량 한도를 넘었어요.");
      chunks.push(Uint8Array.from(next.value));
    }
  } catch (cause) { await reader.cancel(); throw cause; }
  finally { reader.releaseLock(); }
  if (size !== expectedLength) throw new Error("결과 파일이 끝까지 전송되지 않았어요.");
  const blob = new Blob(chunks, { type: mime });
  await validateMotionArtifact(blob, kind);
  if (await studioMediaBlobSha256(blob, signal) !== expectedHash) throw new Error("전송된 결과 원본의 해시가 달라요.");
  return blob;
}
