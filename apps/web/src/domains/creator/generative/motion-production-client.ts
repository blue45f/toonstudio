import { z } from "zod";
import { api, apiPath } from "@/platform/api";
import { studioMediaBlobSha256 } from "../media-provenance/studio-media-provenance";
import { parseStudioUploadImageDimensions } from "../studio-upload-image-safety";
import { generatedVideoMime } from "./generated-video-media";
import { motionResourceIdSchema, type MotionAssetKind, type MotionOperation } from "./motion-production-contract";

const taskId = motionResourceIdSchema;
const receiptSchema = z.object({ id: taskId, kind: z.enum(["video", "image"]), traceId: z.string().max(80).optional(), credits: z.number().nonnegative().optional() }).strict();
const utilitySchema = z.object({ kind: z.literal("data"), data: z.unknown(), traceId: z.string().max(80).optional() }).strict();
const statusSchema = z.object({
  id: taskId, kind: z.enum(["video", "image"]),
  state: z.enum(["queued", "running", "succeeded", "failed", "blocked"]),
  url: z.string().max(4096).optional(), error: z.string().max(500).optional(), providerStatus: z.number().int().optional(), traceId: z.string().max(80).optional(),
}).strict();
export type MotionReceipt = z.infer<typeof receiptSchema>;
export type MotionTaskStatus = z.infer<typeof statusSchema>;
export type MotionCatalogKind = "templates" | "speakers" | "restyles" | "balance";
export interface MotionCatalogItem {
  readonly id: string; readonly name: string; readonly prompt?: string; readonly thumbnail?: string; readonly preview?: string;
  readonly qualities?: readonly string[]; readonly durations?: readonly number[];
}
export interface MotionCatalog {
  readonly kind: MotionCatalogKind; readonly items: readonly MotionCatalogItem[];
  readonly monthlyCredits?: number; readonly packageCredits?: number; readonly details: string;
  readonly page: number; readonly nextPage?: number; readonly total?: number;
}
function catalogMediaUrl(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 4096) return undefined;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname === "media.pixverse.ai" && !url.username && !url.password && !url.hash && (!url.port || url.port === "443") ? url.href : undefined;
  } catch { return undefined; }
}
export function parseMotionCatalog(kind: MotionCatalogKind, value: unknown): MotionCatalog {
  const envelope = z.object({ kind: z.enum(["templates", "speakers", "restyles", "balance"]), data: z.record(z.string(), z.unknown()), traceId: z.string().max(80).optional() }).strict().parse(value);
  if (envelope.kind !== kind || envelope.data.catalog !== kind) throw new Error("요청한 종류와 다른 목록을 받았어요.");
  const data = envelope.data;
  const items: MotionCatalogItem[] = [];
  if (kind !== "balance") {
    for (const input of z.array(z.record(z.string(), z.unknown())).max(100).parse(data.items)) {
      const id = kind === "speakers" ? z.string().regex(/^[A-Za-z0-9_-]{1,128}$/u).safeParse(input.speaker_id)
        : taskId.safeParse(input[kind === "templates" ? "template_id" : "restyle_id"]);
      if (!id.success) continue;
      const label = kind === "templates" ? input.display_name : input.name;
      const qualities = z.array(z.string().max(20)).max(10).safeParse(input.qualities);
      const durations = z.array(z.number().int().min(1).max(15)).max(20).safeParse(input.effect_length);
      items.push({ id: id.data, name: typeof label === "string" && label.trim() ? label.slice(0, 300) : id.data,
        ...(typeof input.display_prompt === "string" ? { prompt: input.display_prompt.slice(0, 2048) } : {}),
        thumbnail: catalogMediaUrl(input.thumbnail), preview: catalogMediaUrl(input.thumbnail_video_url),
        ...(qualities.success ? { qualities: qualities.data } : {}), ...(durations.success ? { durations: durations.data } : {}) });
    }
  }
  const monthly = z.number().finite().nonnegative().safeParse(data.credit_monthly);
  const packageCredits = z.number().finite().nonnegative().safeParse(data.credit_package);
  const page = kind === "balance" ? 1 : z.number().int().min(1).max(10000).parse(data.page);
  const nextPage = z.number().int().min(1).max(10000).optional().parse(data.nextPage);
  if (nextPage !== undefined && nextPage !== page + 1) throw new Error("목록의 다음 페이지가 올바르지 않아요.");
  const total = z.number().int().nonnegative().optional().parse(data.total);
  return { kind, items, ...(monthly.success ? { monthlyCredits: monthly.data } : {}), ...(packageCredits.success ? { packageCredits: packageCredits.data } : {}),
    page, ...(nextPage === undefined ? {} : { nextPage }), ...(total === undefined ? {} : { total }),
    details: JSON.stringify(data, null, 2).slice(0, 24_000) };
}
function headers(key: string): Record<string, string> {
  if (!key.trim() || key.length > 512 || /[\r\n]/u.test(key)) throw new Error("API 키를 확인해 주세요.");
  return { "X-Motion-Api-Key": key.trim() };
}
export async function submitMotionRequest(operation: MotionOperation, payload: Record<string, unknown>, key: string, signal: AbortSignal, costConfirmed = false): Promise<MotionReceipt | z.infer<typeof utilitySchema>> {
  if (operation !== "verify-audio" && !costConfirmed) throw new Error("실행 전 비용 확인이 필요해요.");
  const result = await api.post<unknown>("/studio-ai/motion/requests", { operation, payload, costConfirmed: operation !== "verify-audio" && costConfirmed }, { headers: headers(key), signal, timeout: 60_000, retry: 0 });
  return z.union([receiptSchema, utilitySchema]).parse(result);
}
export async function readMotionTask(id: string, kind: MotionAssetKind, key: string, signal: AbortSignal): Promise<MotionTaskStatus> {
  taskId.parse(id);
  const result = statusSchema.parse(await api.get<unknown>("/studio-ai/motion/tasks/" + id, { params: { kind }, headers: headers(key), signal, timeout: 45_000, retry: 0 }));
  if (result.id !== id || result.kind !== kind) throw new Error("다른 제작 작업의 응답을 받았어요.");
  return result;
}
export async function readMotionCatalog(kind: MotionCatalogKind, key: string, signal: AbortSignal, page = 1): Promise<MotionCatalog> {
  z.number().int().min(1).max(10000).parse(page);
  const result = parseMotionCatalog(kind, await api.get<unknown>("/studio-ai/motion/catalog/" + kind, { params: { page }, headers: headers(key), signal, timeout: 45_000, retry: 0 }));
  if (kind !== "balance" && result.page !== page) throw new Error("요청한 목록 페이지와 응답이 달라요.");
  return result;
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
function assertImageSize(width: number, height: number): void {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1 || width > 8192 || height > 8192 || width * height > 16_777_216) throw new Error("이미지 원본의 실제 해상도가 안전 범위를 벗어났어요.");
}
/** 파일 서명만 맞춘 손상된 이미지가 완료 원본으로 저장되지 않도록 실제 해독을 확인한다. */
export function decodeMotionImage(blob: Blob, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(new DOMException("Aborted", "AbortError"));
  return new Promise((resolve, reject) => {
    let settled = false;
    let cleanImage: () => void = () => undefined;
    const done = (cause?: unknown) => {
      if (settled) return;
      settled = true; clearTimeout(timer); signal?.removeEventListener("abort", abort); cleanImage();
      if (cause) reject(cause); else resolve();
    };
    const abort = () => done(new DOMException("Aborted", "AbortError"));
    const timer = setTimeout(() => done(new Error("이미지 원본을 해독하는 시간이 초과됐어요.")), 15_000);
    signal?.addEventListener("abort", abort, { once: true });
    if (typeof createImageBitmap === "function") {
      void Promise.resolve().then(() => createImageBitmap(blob)).then((bitmap) => {
        try { if (!settled) { assertImageSize(bitmap.width, bitmap.height); done(); } }
        catch (cause) { done(cause); }
        finally { bitmap.close(); }
      }, () => done(new Error("브라우저가 이미지 원본을 해독하지 못했어요.")));
    } else if (typeof Image !== "undefined") {
      const url = URL.createObjectURL(blob); const image = new Image();
      cleanImage = () => { image.onload = null; image.onerror = null; image.removeAttribute("src"); URL.revokeObjectURL(url); };
      image.onload = () => { try { assertImageSize(image.naturalWidth, image.naturalHeight); done(); } catch (cause) { done(cause); } };
      image.onerror = () => done(new Error("브라우저가 이미지 원본을 해독하지 못했어요."));
      image.src = url;
    } else done(new Error("이미지 원본을 해독할 수 있는 브라우저가 필요해요."));
  });
}
export async function validateMotionArtifact(blob: Blob, kind: MotionAssetKind, signal?: AbortSignal): Promise<string> {
  if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
  if (!blob.size || blob.size > 64 * 1024 * 1024) throw new Error("원본은 0바이트 초과, 64MiB 이하여야 해요.");
  if (kind === "video") return generatedVideoMime(blob);
  const dimensions = parseStudioUploadImageDimensions(await blob.arrayBuffer());
  assertImageSize(dimensions.width, dimensions.height);
  const mime = "image/" + dimensions.format;
  if (blob.type.split(";")[0] !== mime) throw new Error("실제 이미지 원본을 확인하지 못했어요.");
  await decodeMotionImage(blob, signal);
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
  await validateMotionArtifact(blob, kind, signal);
  if (await studioMediaBlobSha256(blob, signal) !== expectedHash) throw new Error("전송된 결과 원본의 해시가 달라요.");
  return blob;
}

