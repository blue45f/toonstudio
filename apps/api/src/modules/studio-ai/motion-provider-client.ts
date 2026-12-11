import { randomUUID } from "node:crypto";
import {
  MOTION_OPERATION_CONTRACTS,
  MotionValidationError,
  motionResourceId,
  validateMotionRequest,
  type MotionOperation,
  type MotionResultKind,
} from "./motion-provider-contract";

const API_ORIGIN = "https://app-api.pixverse.ai";
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const RESULT_HOST = "media.pixverse.ai";
const RATE_LIMIT_CODES = new Set([500044, 500069, 712008]);
// 공식 Error Codes에서 입력·권한·미디어·잔액 거절로 확인한 코드만 확정 실패로 분류한다.
// 내부 오류, 상위 네트워크 오류, 미확인 코드는 유료 작업의 접수 여부를 보장하지 않는다.
const DEFINITE_REJECTION_CODES = new Set([
  400, 10001, 10002, 10003, 10004, 10005, 10011,
  400009, 400011, 400012, 400013, 400017, 400018, 400019, 400032,
  500008, 500012, 500020, 500030, 500031, 500032, 500033, 500042, 500044, 500047,
  500052, 500054, 500058, 500060, 500061, 500063, 500064, 500069, 500070, 500071,
  500081, 500085, 500090, 500111, 500112, 500113, 500170,
  701001, 701002, 701003, 701009, 701020, 701024, 701025, 702003, 712008, 4000012,
]);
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
  /** 접근 가능 여부와 실제 바이트의 무결성은 산출물 다운로드에서만 검증한다. */
  outputVerified: false;
  credits?: number;
  data?: Record<string, unknown>;
}
export interface MotionUploadFile { bytes: Uint8Array; filename: string; mimeType: string; }
export interface MotionCatalogOptions { page?: number; pageSize?: 10 | 20 | 50 | 100; }
export type MotionProviderErrorCode = "PROVIDER_REJECTED" | "HTTP_ERROR" | "TRANSPORT_ERROR" | "INVALID_RESPONSE" | "RESPONSE_TOO_LARGE" | "AUDIO_VERIFICATION_FAILED";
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
  // 줄바꿈 등 제어 문자를 묵인하지 않는다.
  if (input.length < 8 || input.length > 512 || Array.from(input).some((character) => {
    const code = character.charCodeAt(0);
    return code < 0x21 || code > 0x7e;
  })) {
    throw new MotionValidationError("The API key has an invalid length or format.", "apiKey");
  }
  return input;
}
function safeText(value: unknown, maximum = 200): string | undefined {
  if (typeof value !== "string") return undefined;
  return Array.from(value).slice(0, maximum).map((character) => {
    const code = character.charCodeAt(0);
    return code < 0x20 || code === 0x7f ? " " : character;
  }).join("");
}
function nonnegative(value: unknown): number | undefined {
  const number = typeof value === "number" ? value :
    typeof value === "string" && /^(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/.test(value) ? Number(value) : NaN;
  return Number.isFinite(number) && number >= 0 && number <= Number.MAX_SAFE_INTEGER ? number : undefined;
}
function nonnegativeInteger(value: unknown): number | undefined {
  const number = typeof value === "number" ? value :
    typeof value === "string" && /^(?:0|[1-9][0-9]*)$/.test(value) ? Number(value) : NaN;
  return Number.isSafeInteger(number) && number >= 0 ? number : undefined;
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
/** API 키를 가진 공급자 클라이언트는 응답에 포함된 링크를 직접 요청하지 않는다. */
export function safeMotionOutputUrl(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 4096 || Array.from(value).some((character) => {
    const code = character.charCodeAt(0);
    return code <= 0x20 || code === 0x7f;
  })) return undefined;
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
  // 인증 정보는 요청마다 받고 인스턴스에 저장하지 않는다.
  constructor(private readonly fetchImpl: typeof fetch = fetch) {}

  private async request(apiKey: string, method: "GET" | "POST", path: string, body?: string | FormData, timeoutMs = 30000): Promise<ProviderReply> {
    const key = validKey(apiKey);
    if (!path.startsWith("/openapi/v2/") || path.startsWith("//") || path.includes("..") || path.includes("\\") ||
        Array.from(path).some((character) => character.charCodeAt(0) <= 0x20)) {
      throw new MotionValidationError("Invalid provider route.", "path");
    }
    const traceId = randomUUID();
    const headers = new Headers({ "API-KEY": key, "Ai-trace-id": traceId, Accept: "application/json" });
    if (typeof body === "string") headers.set("Content-Type", "application/json");
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    const mutation = method === "POST";
    try {
      // 고정 출처만 호출하고 리다이렉트·재시도를 금지한다. 타임아웃 전에 유료 작업이 접수될 수 있다.
      const response = await this.fetchImpl(API_ORIGIN + path, { method, headers, body, signal: controller.signal, redirect: "manual" });
      if (!response.ok) {
        await response.body?.cancel().catch(() => undefined);
        // 408을 제외한 4xx는 확정 거절이다. 상태를 보존해야 컨트롤러가 접수 불명과 구분한다.
        const definitive = response.status >= 400 && response.status < 500 && response.status !== 408;
        throw new MotionProviderError("HTTP_ERROR", "PixVerse returned HTTP " + response.status + ".", definitive ? response.status : 502,
          traceId, mutation && !definitive);
      }
      const envelope = await boundedJson(response, traceId, mutation);
      if (typeof envelope.ErrCode !== "number" || !Number.isSafeInteger(envelope.ErrCode)) {
        throw new MotionProviderError("INVALID_RESPONSE", "The provider response has no valid business status.", 502, traceId, mutation);
      }
      if (envelope.ErrCode !== 0) {
        const type = object(envelope.Error) ? token(envelope.Error.Type) : undefined;
        const definitive = DEFINITE_REJECTION_CODES.has(envelope.ErrCode);
        const status = RATE_LIMIT_CODES.has(envelope.ErrCode) ? 429 : definitive ? 422 : 502;
        // ErrMsg에는 입력 문장·식별자·자격증명이 되돌아올 수 있으므로 노출하지 않는다.
        throw new MotionProviderError("PROVIDER_REJECTED", "PixVerse reported a request error (code " + envelope.ErrCode + ").",
          status, traceId, mutation && !definitive, envelope.ErrCode, type);
      }
      if (!object(envelope.Resp)) throw new MotionProviderError("INVALID_RESPONSE", "The provider response has no result object.", 502, traceId, mutation);
      return { resp: envelope.Resp, traceId };
    } catch (error) {
      if (error instanceof MotionProviderError || error instanceof MotionValidationError) throw error;
      throw new MotionProviderError("TRANSPORT_ERROR", "The provider request did not produce a verifiable response.", 502, traceId, mutation);
    } finally { clearTimeout(timeout); }
  }

  private async verifyAudio(apiKey: string, audioId: unknown, preflight: boolean): Promise<string> {
    // 검증과 생성에 같은 소유자의 키와 음원 ID를 사용한다. 검증 실패 시 유료 요청은 아직 전송되지 않았다.
    const path = MOTION_OPERATION_CONTRACTS["verify-audio"].path;
    try {
      const { resp, traceId } = await this.request(apiKey, "POST", path, JSON.stringify({ audio_media_id: audioId }), preflight ? 15000 : 30000);
      if (Object.keys(resp).length !== 0) {
        throw new MotionProviderError("INVALID_RESPONSE", "Unexpected audio verification result.", 502, traceId);
      }
      return traceId;
    } catch (error) {
      if (!preflight || !(error instanceof MotionProviderError)) throw error;
      throw new MotionProviderError("AUDIO_VERIFICATION_FAILED", "Audio verification failed before submission.",
        422, error.traceId, false, error.providerCode);
    }
  }

  async submit(apiKey: string, operation: unknown, payload: unknown): Promise<MotionProviderResult> {
    const request = validateMotionRequest(operation, payload);
    if (request.resultKind === "verification" || request.operation === "vibe-mv") {
      const traceId = await this.verifyAudio(apiKey, request.payload.audio_media_id, request.operation === "vibe-mv");
      if (request.resultKind === "verification") {
        return { ...base("verification", traceId, "completed"), operation: request.operation,
          data: { verified: true, audio_media_id: String(request.payload.audio_media_id) } };
      }
    }
    const { resp, traceId } = await this.request(apiKey, "POST", request.path, JSON.stringify(request.payload));
    if (request.resultKind === "mask") {
      const keyframe = nonnegativeInteger(resp.keyframe_id);
      if (keyframe === undefined || !Array.isArray(resp.mask_info)) {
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
    if (requiredId(replyId, traceId, false) !== taskId) {
      throw new MotionProviderError("INVALID_RESPONSE", "The provider returned a different task identifier.", 502, traceId);
    }
    if (typeof resp.status !== "number" || !Number.isSafeInteger(resp.status) || resp.status < 0 || resp.status > 999) {
      throw new MotionProviderError("INVALID_RESPONSE", "The provider returned an invalid task status.", 502, traceId);
    }
    const outputUrl = resp.status === 1 ? safeMotionOutputUrl(resp.url) : undefined;
    const states: Record<number, MotionTaskStatus> = { 1: outputUrl ? "completed" : "output-unavailable", 5: "processing", 7: "moderated", 8: "failed" };
    return { ...base(kind, traceId, states[resp.status] ?? "unknown"), taskId, providerStatus: resp.status, outputUrl,
      credits: nonnegative(resp.credits), data: { width: nonnegativeInteger(resp.outputWidth), height: nonnegativeInteger(resp.outputHeight),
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
        thumbnail_video_url: safeMotionOutputUrl(item.thumbnail_video_url), type: nonnegativeInteger(item.type),
        qualities: Array.isArray(item.qualities) ? item.qualities.slice(0, 10).map((v) => safeText(v, 20)).filter(Boolean) : [],
        effect_length: Array.isArray(item.effect_length) ? item.effect_length.slice(0, 20).map(nonnegativeInteger).filter((v) => v !== undefined) : [],
        template_mode: safeText(item.template_mode, 32), canvas_image_count: nonnegativeInteger(item.canvas_image_count),
        input_limit: Array.isArray(item.input_limit) ? item.input_limit.slice(0, 32).filter(object).map((v) => ({
          input_key: safeText(v.input_key, 128), content_type: safeText(v.content_type, 20), name: safeText(v.name, 300), max_size: nonnegativeInteger(v.max_size),
        })) : [],
        outputs: Array.isArray(item.outputs) ? item.outputs.slice(0, 16).filter(object).map((v) => ({ content_type: safeText(v.content_type, 20) })) : [],
        credit_consume: Array.isArray(item.credit_consume) ? item.credit_consume.slice(0, 16).filter(object).map((v) => ({
          consume_desc_key: safeText(v.consume_desc_key, 50), credit: nonnegative(v.credit),
        })) : [],
      };
    });
    const total = nonnegativeInteger(resp.total);
    const hasNext = total === undefined ? raw.length >= pageSize : page * pageSize < total;
    return { ...base("catalog", traceId, "completed"), data: { catalog: kind, items, page, pageSize, total,
      nextPage: hasNext ? page + 1 : undefined } };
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
    const { resp, traceId } = await this.request(apiKey, "POST", "/openapi/v2/" + kind + "/upload", form, 60000);
    const field = kind === "image" ? "img_id" : "media_id";
    const taskId = requiredId(resp[field], traceId, true);
    return { ...base("upload", traceId, "completed"), taskId, data: { [field]: taskId,
      mediaKind: kind === "image" ? "image" : videoTypes.includes(file.mimeType) ? "video" : "audio",
      mimeType: file.mimeType, width: nonnegativeInteger(resp.width), height: nonnegativeInteger(resp.height) } };
  }
}
