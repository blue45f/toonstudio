import { randomUUID } from "node:crypto";
import {
  MotionValidationError,
  motionResourceId,
  validateMotionRequest,
  type MotionOperation,
  type MotionResultKind,
} from "./motion-provider-contract";

const API_ORIGIN = "https://app-api.pixverse.ai";
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const RESULT_HOST = "media.pixverse.ai";
export type MotionTaskStatus = "accepted" | "processing" | "completed" | "moderated" | "failed" | "unknown" | "output-unavailable";
export type MotionCatalogKind = "templates" | "speakers" | "restyles" | "balance";
export interface MotionProviderResult {
  kind: MotionResultKind | "catalog" | "upload";
  traceId: string;
  operation?: MotionOperation;
  taskId?: string;
  status: MotionTaskStatus;
  providerStatus?: number;
  outputUrl?: string;
  /** Only the artifact download verifies accessibility, bytes, and integrity. */
  outputVerified: false;
  credits?: number;
  data?: Record<string, unknown>;
}
export interface MotionUploadFile { bytes: Uint8Array; filename: string; mimeType: string; }
export interface MotionCatalogOptions { page?: number; pageSize?: 10 | 20 | 50 | 100; }
export type MotionProviderErrorCode = "PROVIDER_REJECTED" | "HTTP_ERROR" | "TRANSPORT_ERROR" | "INVALID_RESPONSE" | "RESPONSE_TOO_LARGE";
export class MotionProviderError extends Error {
  constructor(
    readonly code: MotionProviderErrorCode,
    message: string,
    readonly httpStatus = 502,
    readonly traceId?: string,
    readonly deliveryUnknown = false,
    readonly providerCode?: number,
    readonly providerErrorType?: string,
  ) {
    super(message);
    this.name = "MotionProviderError";
  }
}
interface ProviderReply { resp: Record<string, unknown>; traceId: string; }
function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
function validKey(input: string): string {
  if (typeof input !== "string") throw new MotionValidationError("A user-supplied PixVerse API key is required.", "apiKey");
  // Do not silently accept line breaks or other control characters.
  if (/[\u0000-\u0020\u007f]/.test(input) || !/^[\u0021-\u007e]{8,512}$/.test(input)) {
    throw new MotionValidationError("The API key has an invalid length or format.", "apiKey");
  }
  return input;
}
function safeText(value: unknown, maximum = 200): string | undefined {
  if (typeof value !== "string") return undefined;
  return Array.from(value.replace(/[\u0000-\u001f\u007f]/g, " ")).slice(0, maximum).join("");
}
function nonnegative(value: unknown): number | undefined {
  const number = typeof value === "number" ? value :
    typeof value === "string" && /^(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/.test(value) ? Number(value) : NaN;
  return Number.isFinite(number) && number >= 0 && number <= Number.MAX_SAFE_INTEGER ? number : undefined;
}
function token(value: unknown): string | undefined {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(value) ? value : undefined;
}
function optionalId(value: unknown): string | undefined {
  try { return motionResourceId(value); } catch { return undefined; }
}
function requiredId(value: unknown, traceId: string, deliveryUnknown: boolean): string {
  const id = optionalId(value);
  if (!id) throw new MotionProviderError("INVALID_RESPONSE", "PixVerse did not return a safe resource identifier.", 502, traceId, deliveryUnknown);
  return id;
}
/** Returned links are never fetched by the key-bearing provider client. */
export function safeMotionOutputUrl(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 4096 || /[\u0000-\u0020\u007f]/.test(value)) return undefined;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.hostname !== RESULT_HOST || url.username || url.password ||
        (url.port && url.port !== "443") || url.hash) return undefined;
    return url.href;
  } catch { return undefined; }
}
async function boundedJson(response: Response, traceId: string, deliveryUnknown: boolean): Promise<Record<string, unknown>> {
  const size = response.headers.get("content-length");
  if (size && /^[0-9]+$/.test(size) && Number(size) > MAX_RESPONSE_BYTES) {
    await response.body?.cancel().catch(() => undefined);
    throw new MotionProviderError("RESPONSE_TOO_LARGE", "The provider response exceeds the safety limit.", 502, traceId, deliveryUnknown);
  }
  if (!response.body) throw new MotionProviderError("INVALID_RESPONSE", "The provider returned an empty response.", 502, traceId, deliveryUnknown);
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const next = await reader.read();
      if (next.done) break;
      length += next.value.byteLength;
      if (length > MAX_RESPONSE_BYTES) {
        await reader.cancel().catch(() => undefined);
        throw new MotionProviderError("RESPONSE_TOO_LARGE", "The provider response exceeds the safety limit.", 502, traceId, deliveryUnknown);
      }
      chunks.push(next.value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  let parsed: unknown;
  try { parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); }
  catch { throw new MotionProviderError("INVALID_RESPONSE", "The provider returned malformed JSON.", 502, traceId, deliveryUnknown); }
  if (!object(parsed)) throw new MotionProviderError("INVALID_RESPONSE", "The provider returned an invalid response envelope.", 502, traceId, deliveryUnknown);
  return parsed;
}
function base(kind: MotionProviderResult["kind"], traceId: string, status: MotionTaskStatus): MotionProviderResult {
  return { kind, traceId, status, outputVerified: false };
}

export class MotionProviderClient {
  // Authentication is passed per request and is never retained on the instance.
  constructor(private readonly fetchImpl: typeof fetch = fetch) {}

  private async request(apiKey: string, method: "GET" | "POST", path: string, body?: string | FormData, upload = false): Promise<ProviderReply> {
    const key = validKey(apiKey);
    if (!path.startsWith("/openapi/v2/") || path.startsWith("//") || path.includes("..") || /[\u0000-\u0020\\]/.test(path)) {
      throw new MotionValidationError("Invalid provider route.", "path");
    }
    const traceId = randomUUID();
    const headers = new Headers({ "API-KEY": key, "Ai-trace-id": traceId, Accept: "application/json" });
    if (typeof body === "string") headers.set("Content-Type", "application/json");
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), upload ? 60000 : 30000);
    const mutation = method === "POST";
    try {
      // Fixed origin, no redirects, no retries. A timeout may follow an accepted paid request.
      const response = await this.fetchImpl(API_ORIGIN + path, { method, headers, body, signal: controller.signal, redirect: "manual" });
      if (!response.ok) {
        await response.body?.cancel().catch(() => undefined);
        throw new MotionProviderError("HTTP_ERROR", "PixVerse returned HTTP " + response.status + ".", response.status === 429 ? 429 : 502,
          traceId, mutation && (response.status >= 500 || response.status === 408));
      }
      const envelope = await boundedJson(response, traceId, mutation);
      if (typeof envelope.ErrCode !== "number" || !Number.isSafeInteger(envelope.ErrCode)) {
        throw new MotionProviderError("INVALID_RESPONSE", "The provider response has no valid business status.", 502, traceId, mutation);
      }
      if (envelope.ErrCode !== 0) {
        const type = object(envelope.Error) ? token(envelope.Error.Type) : undefined;
        // Do not surface ErrMsg, which may echo submitted text, identifiers, or credentials.
        throw new MotionProviderError("PROVIDER_REJECTED", "PixVerse rejected the request (code " + envelope.ErrCode + ").",
          envelope.ErrCode === 500044 ? 429 : 422, traceId, false, envelope.ErrCode, type);
      }
      if (!object(envelope.Resp)) throw new MotionProviderError("INVALID_RESPONSE", "The provider response has no result object.", 502, traceId, mutation);
      return { resp: envelope.Resp, traceId };
    } catch (error) {
      if (error instanceof MotionProviderError || error instanceof MotionValidationError) throw error;
      throw new MotionProviderError("TRANSPORT_ERROR", "The provider request did not produce a verifiable response.", 502, traceId, mutation);
    } finally { clearTimeout(timeout); }
  }

  async submit(apiKey: string, operation: unknown, payload: unknown): Promise<MotionProviderResult> {
    const request = validateMotionRequest(operation, payload);
    const { resp, traceId } = await this.request(apiKey, "POST", request.path, JSON.stringify(request.payload));
    if (request.resultKind === "verification") {
      return { ...base("verification", traceId, "completed"), operation: request.operation,
        data: { verified: true, audio_media_id: String(request.payload.audio_media_id) } };
    }
    if (request.resultKind === "mask") {
      const keyframe = nonnegative(resp.keyframe_id);
      if (keyframe === undefined || !Number.isSafeInteger(keyframe) || !Array.isArray(resp.mask_info)) {
        throw new MotionProviderError("INVALID_RESPONSE", "The mask selection response is incomplete.", 502, traceId, true);
      }
      const masks = resp.mask_info.slice(0, 128).filter(object).flatMap((mask) => {
        const id = token(mask.mask_id);
        return id ? [{ mask_id: id, mask_name: safeText(mask.mask_name), mask_url: safeMotionOutputUrl(mask.mask_url) }] : [];
      });
      return { ...base("mask", traceId, "completed"), operation: request.operation, credits: nonnegative(resp.credits),
        data: { keyframe_id: keyframe, keyframe_url: safeMotionOutputUrl(resp.keyframe_url), mask_info: masks } };
    }
    const taskId = requiredId(resp[request.resultKind === "image" ? "image_id" : "video_id"], traceId, true);
    return { ...base(request.resultKind, traceId, "accepted"), operation: request.operation, taskId, credits: nonnegative(resp.credits) };
  }

  async status(apiKey: string, kind: "video" | "image", inputId: string): Promise<MotionProviderResult> {
    if (kind !== "video" && kind !== "image") throw new MotionValidationError("Invalid task kind.", "kind");
    const taskId = motionResourceId(inputId);
    const { resp, traceId } = await this.request(apiKey, "GET", "/openapi/v2/" + kind + "/result/" + taskId);
    const replyId = resp[kind === "image" ? "image_id" : "id"];
    if (replyId !== undefined && requiredId(replyId, traceId, false) !== taskId) {
      throw new MotionProviderError("INVALID_RESPONSE", "The provider returned a different task identifier.", 502, traceId);
    }
    if (typeof resp.status !== "number" || !Number.isSafeInteger(resp.status) || resp.status < 0 || resp.status > 999) {
      throw new MotionProviderError("INVALID_RESPONSE", "The provider returned an invalid task status.", 502, traceId);
    }
    const outputUrl = resp.status === 1 ? safeMotionOutputUrl(resp.url) : undefined;
    const states: Record<number, MotionTaskStatus> = { 1: outputUrl ? "completed" : "output-unavailable", 5: "processing", 7: "moderated", 8: "failed" };
    return { ...base(kind, traceId, states[resp.status] ?? "unknown"), taskId, providerStatus: resp.status, outputUrl,
      credits: nonnegative(resp.credits), data: { width: nonnegative(resp.outputWidth), height: nonnegative(resp.outputHeight),
        duration: nonnegative(resp.duration), hasAudio: typeof resp.has_audio === "boolean" ? resp.has_audio : undefined } };
  }

  async catalog(apiKey: string, kind: MotionCatalogKind, options: MotionCatalogOptions = {}): Promise<MotionProviderResult> {
    const page = options.page ?? 1;
    const pageSize = options.pageSize ?? 100;
    if (!Number.isSafeInteger(page) || page < 1 || page > 10000 || ![10, 20, 50, 100].includes(pageSize)) {
      throw new MotionValidationError("Invalid catalog pagination.", "page");
    }
    const routes: Record<MotionCatalogKind, string> = {
      templates: "/openapi/v2/video/effects/templates/list?page=" + page + "&pageSize=" + pageSize,
      speakers: "/openapi/v2/video/tts_speaker?page_num=" + page + "&page_size=" + pageSize + "&speaker_type=all",
      restyles: "/openapi/v2/video/restyle/list?page_num=" + page + "&page_size=" + pageSize,
      balance: "/openapi/v2/account/balance",
    };
    if (!Object.prototype.hasOwnProperty.call(routes, kind)) throw new MotionValidationError("Invalid catalog.", "kind");
    const { resp, traceId } = await this.request(apiKey, "GET", routes[kind]);
    if (kind === "balance") {
      return { ...base("catalog", traceId, "completed"), data: { catalog: kind,
        credit_monthly: nonnegative(resp.credit_monthly), credit_package: nonnegative(resp.credit_package) } };
    }
    const raw = kind === "templates" ? resp.effect_items : resp.data;
    if (!Array.isArray(raw)) throw new MotionProviderError("INVALID_RESPONSE", "The catalog response contains no items.", 502, traceId);
    const items = raw.slice(0, pageSize).filter(object).map((item) => {
      if (kind === "speakers") return { speaker_id: token(item.speaker_id), name: safeText(item.name), speaker_type: safeText(item.speaker_type, 20) };
      if (kind === "restyles") return { restyle_id: optionalId(item.restyle_id), name: safeText(item.name), thumbnail: safeMotionOutputUrl(item.thumbnail) };
      return {
        template_id: optionalId(item.template_id), display_name: safeText(item.display_name), display_prompt: safeText(item.display_prompt, 2048),
        thumbnail_video_url: safeMotionOutputUrl(item.thumbnail_video_url), type: nonnegative(item.type),
        qualities: Array.isArray(item.qualities) ? item.qualities.slice(0, 10).map((v) => safeText(v, 20)).filter(Boolean) : [],
        effect_length: Array.isArray(item.effect_length) ? item.effect_length.slice(0, 20).map(nonnegative).filter((v) => v !== undefined) : [],
        template_mode: safeText(item.template_mode, 32), canvas_image_count: nonnegative(item.canvas_image_count),
        input_limit: Array.isArray(item.input_limit) ? item.input_limit.slice(0, 32).filter(object).map((v) => ({
          input_key: safeText(v.input_key, 128), content_type: safeText(v.content_type, 20), name: safeText(v.name, 300), max_size: nonnegative(v.max_size),
        })) : [],
        outputs: Array.isArray(item.outputs) ? item.outputs.slice(0, 16).filter(object).map((v) => ({ content_type: safeText(v.content_type, 20) })) : [],
        credit_consume: Array.isArray(item.credit_consume) ? item.credit_consume.slice(0, 16).filter(object).map((v) => ({
          consume_desc_key: safeText(v.consume_desc_key, 50), credit: nonnegative(v.credit),
        })) : [],
      };
    });
    return { ...base("catalog", traceId, "completed"), data: { catalog: kind, items, page, pageSize, total: nonnegative(resp.total),
      nextPage: raw.length >= pageSize ? page + 1 : undefined } };
  }

  async upload(apiKey: string, kind: "image" | "media", file: MotionUploadFile): Promise<MotionProviderResult> {
    if (kind !== "image" && kind !== "media") throw new MotionValidationError("Invalid upload kind.", "kind");
    const imageTypes = ["image/jpeg", "image/png", "image/webp"];
    const videoTypes = ["video/mp4", "video/quicktime", "video/webm"];
    const audioTypes = ["audio/mpeg", "audio/wav", "audio/x-wav", "audio/mp4", "audio/aac", "audio/x-m4a"];
    if (!file || !(file.bytes instanceof Uint8Array) || file.bytes.byteLength === 0 ||
        file.bytes.byteLength >= (kind === "image" ? 20000000 : 100000000)) {
      throw new MotionValidationError("The file is empty or exceeds the upload limit.", "file");
    }
    const allowed = kind === "image" ? imageTypes : [...videoTypes, ...audioTypes];
    if (!allowed.includes(file.mimeType)) throw new MotionValidationError("Unsupported upload media type.", "mimeType");
    if (typeof file.filename !== "string" || file.filename.length > 255) throw new MotionValidationError("Invalid file name.", "filename");
    const filename = file.filename.split(/[\\/]/).pop()!.replace(/[^A-Za-z0-9._-]/g, "-").slice(0, 120) || "media";
    const copied = new Uint8Array(file.bytes.byteLength);
    copied.set(file.bytes);
    const form = new FormData();
    form.set(kind === "image" ? "image" : "file", new Blob([copied.buffer], { type: file.mimeType }), filename);
    const { resp, traceId } = await this.request(apiKey, "POST", "/openapi/v2/" + kind + "/upload", form, true);
    const field = kind === "image" ? "img_id" : "media_id";
    const taskId = requiredId(resp[field], traceId, true);
    return { ...base("upload", traceId, "completed"), taskId, data: { [field]: taskId,
      mediaKind: kind === "image" ? "image" : videoTypes.includes(file.mimeType) ? "video" : "audio",
      mimeType: file.mimeType, width: nonnegative(resp.width), height: nonnegative(resp.height) } };
  }
}
