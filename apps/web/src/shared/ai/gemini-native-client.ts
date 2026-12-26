/**
 * 브라우저 안전 Gemini Native REST 클라이언트 (`generativelanguage.googleapis.com/v1beta`).
 *
 * - 키는 항상 `x-goog-api-key` 헤더로만 전송(`?key=` 금지), `credentials: "omit"`,
 *   `redirect: "error"`, `referrerPolicy: "no-referrer"`, `cache: "no-store"`를 강제한다.
 * - `provider-free-tier`는 `free-ai-runtime-budget` 일일 한도·402/429 잠금을 거치고,
 *   `user-funded-byok`는 `allowUserFundedByok: true` 명시 전까지 fail-closed 차단한다.
 * - 모든 오류·응답 문자열에서 `AIza...` 비밀 키를 마스킹한다.
 */

import {
  getFreeAiRuntimeBudgetSnapshot,
  MANAGED_FREE_MAX_OUTPUT_TOKENS,
  MANAGED_FREE_MAX_RESPONSE_BYTES,
  recordFreeAiRuntimeResponse,
  reserveGeminiNativeFreeAiRequest,
} from "./free-ai-runtime-budget";
import { generativeAiOffMessage, isGenerativeAiOffError } from "./generative-ai-switch";
import { readBoundedResponseBytes } from "./user-ai-bounded-read";
import { userAiConnectionApiKeys, type UserAiConnection, type UserAiCostPolicy } from "./user-ai-types";

export const GEMINI_NATIVE_API_HOST = "generativelanguage.googleapis.com" as const;
export const GEMINI_NATIVE_DEFAULT_MODEL = "gemini-2.5-flash" as const;
export const GEMINI_VISION_MAX_IMAGE_BYTES = 180 * 1024;
export const GEMINI_VISION_DEFAULT_MAX_DIMENSION = 1280;
export const GEMINI_NATIVE_FREE_MAX_REQUEST_BYTES = 512 * 1024;
export const GEMINI_NATIVE_BYOK_MAX_REQUEST_BYTES = 2 * 1024 * 1024;

const GEMINI_MODEL_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/u;
const GEMINI_API_KEY_PATTERN = /AIza[0-9A-Za-z_-]{10,}/gu;
const REDACTED_SECRET_TOKEN = "[비밀정보 제거]";
const MAX_RAW_UPLOAD_BYTES = 20 * 1024 * 1024;

export type GeminiInlineMimeType = "image/webp" | "image/png" | "image/jpeg";
export type GeminiContentPart =
  | { readonly text: string }
  | { readonly inlineData: { readonly mimeType: GeminiInlineMimeType; readonly data: string } };

export interface GeminiResponseSchema {
  readonly type: "OBJECT" | "ARRAY" | "STRING" | "NUMBER" | "INTEGER" | "BOOLEAN";
  readonly description?: string; readonly nullable?: boolean; readonly enum?: readonly string[];
  readonly properties?: Readonly<Record<string, GeminiResponseSchema>>;
  readonly required?: readonly string[]; readonly items?: GeminiResponseSchema;
  readonly minimum?: number; readonly maximum?: number;
}

export interface GeminiGenerationConfig {
  readonly responseMimeType?: "application/json" | "text/plain"; readonly responseSchema?: GeminiResponseSchema;
  readonly maxOutputTokens?: number; readonly temperature?: number;
}

export interface GeminiNativeRequestBody {
  readonly contents: readonly [{ readonly role: "user"; readonly parts: readonly GeminiContentPart[] }];
  readonly systemInstruction?: { readonly parts: readonly [{ readonly text: string }] };
  readonly generationConfig: GeminiGenerationConfig;
}

export interface GeminiNativeCallOptions {
  readonly connection: UserAiConnection; readonly model?: string; readonly parts: readonly GeminiContentPart[];
  readonly systemInstruction?: string; readonly generationConfig?: GeminiGenerationConfig;
  /** `user-funded-byok` 키 호출 시 명시적 허용이 필요하다. 기본값은 `false`(무과금 차단). */
  readonly allowUserFundedByok?: boolean; readonly maxOutputTokensCap?: number;
  readonly fetchImpl?: typeof fetch; readonly signal?: AbortSignal; readonly now?: number;
}

export type GeminiNativeCallStatus =
  | "completed" | "turned-off" | "no-key" | "invalid-connection" | "paid-blocked"
  | "budget-blocked" | "quota-blocked" | "http-error" | "network-error";

export interface GeminiNativeCallResult<TJson = unknown> {
  readonly ok: boolean; readonly status: GeminiNativeCallStatus; readonly httpStatus: number | null;
  readonly endpoint: string; readonly model: string; readonly maxOutputTokens: number;
  readonly costPolicy: UserAiCostPolicy; readonly paidOverageBlocked: boolean;
  readonly text: string; readonly parsedJson: TJson | null; readonly errorKo: string | null;
}

export interface CompressedGeminiVisionImage {
  readonly mimeType: GeminiInlineMimeType; readonly base64: string; readonly byteLength: number;
  readonly width: number | null; readonly height: number | null; readonly downscaled: boolean;
}

/** 문자열에서 Google API 키(`AIza...`) 및 전달된 비밀 키 원문을 마스킹한다. */
export function redactGeminiSecret(message: string, apiKey?: string): string {
  const trimmedKey = apiKey?.trim();
  const base = trimmedKey ? message.replaceAll(trimmedKey, REDACTED_SECRET_TOKEN) : message;
  return base.replace(GEMINI_API_KEY_PATTERN, REDACTED_SECRET_TOKEN);
}

/** 연결 주소가 안전한 Google Gemini 공식 HTTPS 엔드포인트인지 검증한다. */
export function isGeminiNativeBaseUrl(baseUrl: string): boolean {
  try {
    const parsed = new URL(baseUrl);
    return parsed.protocol === "https:" && !parsed.username && !parsed.password && !parsed.search && !parsed.hash
      && parsed.hostname.toLowerCase() === GEMINI_NATIVE_API_HOST;
  } catch {
    return false;
  }
}

/** 모델 ID 검증 후 Gemini Native `:generateContent` 엔드포인트 URL을 조립한다. */
export function buildGeminiNativeEndpoint(model: string): string {
  const normalized = model.trim();
  if (!GEMINI_MODEL_ID_PATTERN.test(normalized)) {
    throw new Error("지원하지 않는 Gemini 모델 이름 형식이에요.");
  }
  return `https://${GEMINI_NATIVE_API_HOST}/v1beta/models/${normalized}:generateContent`;
}

function stripJsonCodeFence(raw: string): string {
  const trimmed = raw.trim();
  return /^```(?:json)?\s*([\s\S]*?)\s*```$/iu.exec(trimmed)?.[1]?.trim() ?? trimmed;
}

function failResult<TJson>(
  status: GeminiNativeCallStatus, endpoint: string, model: string, maxOutputTokens: number,
  costPolicy: UserAiCostPolicy, paidOverageBlocked: boolean, errorKo: string, httpStatus: number | null = null,
): GeminiNativeCallResult<TJson> {
  return { ok: false, status, httpStatus, endpoint, model, maxOutputTokens, costPolicy, paidOverageBlocked, text: "", parsedJson: null, errorKo };
}

async function readSafeResponseText(response: Response, maxBytes: number): Promise<string> {
  if (response.body) return new TextDecoder().decode(await readBoundedResponseBytes(response, maxBytes));
  const text = await response.text();
  if (new TextEncoder().encode(text).byteLength > maxBytes) throw new Error("AI 응답 용량이 허용 범위를 넘었어요.");
  return text;
}

/** Gemini Native REST API(`:generateContent`)를 예산·과금 차단 가드레일과 함께 호출한다. */
export async function callGeminiNativeGenerateContent<TJson = unknown>(
  options: GeminiNativeCallOptions,
): Promise<GeminiNativeCallResult<TJson>> {
  const { connection } = options;
  const now = options.now ?? Date.now();
  const model = (options.model ?? (connection.textModel || GEMINI_NATIVE_DEFAULT_MODEL)).trim();
  const costPolicy = connection.costPolicy;
  const isFreeTier = costPolicy === "provider-free-tier";
  const isUserByok = costPolicy === "user-funded-byok";
  const paidOverageBlocked = !isUserByok || options.allowUserFundedByok !== true;

  let endpoint: string;
  try {
    endpoint = buildGeminiNativeEndpoint(model);
  } catch (error) {
    return failResult("invalid-connection", "", model, 0, costPolicy, true, redactGeminiSecret(error instanceof Error ? error.message : "잘못된 Gemini 모델 이름이에요."));
  }
  if (!isGeminiNativeBaseUrl(connection.baseUrl)) {
    return failResult("invalid-connection", endpoint, model, 0, costPolicy, true, "Gemini 공식 HTTPS 주소가 아닌 연결은 호출할 수 없어요.");
  }
  const apiKey = userAiConnectionApiKeys(connection)[0]?.apiKey?.trim() || connection.apiKey.trim();
  if (!apiKey) return failResult("no-key", endpoint, model, 0, costPolicy, true, "등록된 Gemini API 키가 없어요.");
  if (options.parts.length === 0) return failResult("invalid-connection", endpoint, model, 0, costPolicy, true, "전송할 요청 콘텐츠가 비어 있어요.");

  const resolvedConnection: UserAiConnection = { ...connection, apiKey, textModel: model };
  if (isUserByok) {
    if (options.allowUserFundedByok !== true) {
      return failResult("paid-blocked", endpoint, model, 0, costPolicy, true, "유료 BYOK 키는 명시적 허용(allowUserFundedByok) 없이 자동 호출되지 않아요.");
    }
  } else if (isFreeTier) {
    const budget = getFreeAiRuntimeBudgetSnapshot(resolvedConnection, now);
    if (budget.blockedReason || (budget.remainingRequests !== null && budget.remainingRequests <= 0) || (budget.remainingReservedTokens !== null && budget.remainingReservedTokens <= 0)) {
      return failResult("budget-blocked", endpoint, model, 0, costPolicy, true, "Gemini 무료 일일 안전 한도 또는 잠금 상태여서 유료 전환 없이 차단했어요.");
    }
  } else {
    return failResult("paid-blocked", endpoint, model, 0, costPolicy, true, "검증된 Gemini 무료 티어 또는 허용된 BYOK 연결만 호출할 수 있어요.");
  }

  const maxCap = isFreeTier
    ? Math.min(options.maxOutputTokensCap ?? MANAGED_FREE_MAX_OUTPUT_TOKENS, MANAGED_FREE_MAX_OUTPUT_TOKENS)
    : Math.max(64, Math.trunc(options.maxOutputTokensCap ?? 4096));
  const maxOutputTokens = Math.min(maxCap, Math.max(32, Math.trunc(options.generationConfig?.maxOutputTokens ?? Math.min(1024, maxCap))));
  const generationConfig: GeminiGenerationConfig = {
    ...(options.generationConfig?.temperature !== undefined ? { temperature: options.generationConfig.temperature } : {}),
    ...(options.generationConfig?.responseMimeType ? { responseMimeType: options.generationConfig.responseMimeType } : {}),
    ...(options.generationConfig?.responseSchema ? { responseSchema: options.generationConfig.responseSchema } : {}),
    maxOutputTokens,
  };
  const body: GeminiNativeRequestBody = {
    contents: [{ role: "user", parts: options.parts }],
    ...(options.systemInstruction?.trim() ? { systemInstruction: { parts: [{ text: options.systemInstruction.trim() }] } } : {}),
    generationConfig,
  };

  const serializedBody = JSON.stringify(body);
  const maxReqBytes = isFreeTier ? GEMINI_NATIVE_FREE_MAX_REQUEST_BYTES : GEMINI_NATIVE_BYOK_MAX_REQUEST_BYTES;
  if (new TextEncoder().encode(serializedBody).byteLength > maxReqBytes) {
    return failResult("invalid-connection", endpoint, model, maxOutputTokens, costPolicy, paidOverageBlocked, "요청 본문이 안전 용량 상한을 초과했어요.");
  }
  const fetchFn = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchFn !== "function") {
    return failResult("network-error", endpoint, model, maxOutputTokens, costPolicy, paidOverageBlocked, "현재 환경에서 네트워크 요청(fetch)을 사용할 수 없어요.");
  }

  if (isFreeTier) {
    try {
      await reserveGeminiNativeFreeAiRequest(resolvedConnection, body, maxOutputTokens, now);
    } catch (error) {
      return failResult("budget-blocked", endpoint, model, maxOutputTokens, costPolicy, true,
        redactGeminiSecret(error instanceof Error ? error.message : "Gemini 무료 예산을 예약할 수 없어요.", apiKey));
    }
  }

  try {
    const response = await fetchFn(endpoint, {
      method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey }, body: serializedBody,
      credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", cache: "no-store", signal: options.signal,
    });
    if (isFreeTier) await recordFreeAiRuntimeResponse(resolvedConnection, response.status, response.headers, now);
    if (response.status === 402 || response.status === 429) {
      return failResult("quota-blocked", endpoint, model, maxOutputTokens, costPolicy, paidOverageBlocked, `Gemini 한도 초과(HTTP ${response.status})로 유료 전환 없이 즉시 중단했어요.`, response.status);
    }
    if (!response.ok) {
      const errRaw = await readSafeResponseText(response, 8_192).catch(() => "");
      const errSnippet = redactGeminiSecret(errRaw.slice(0, 180).trim(), apiKey);
      return failResult("http-error", endpoint, model, maxOutputTokens, costPolicy, paidOverageBlocked, `Gemini 응답을 받지 못했어요 (HTTP ${response.status})${errSnippet ? ` · ${errSnippet}` : ""}`, response.status);
    }

    const rawText = await readSafeResponseText(response, MANAGED_FREE_MAX_RESPONSE_BYTES);
    const payload = JSON.parse(rawText) as { readonly candidates?: readonly { readonly content?: { readonly parts?: readonly { readonly text?: string }[] } }[] };
    const text = redactGeminiSecret(payload.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("").trim() ?? "", apiKey);
    let parsedJson: TJson | null = null;
    if (generationConfig.responseMimeType === "application/json" && text) {
      try { parsedJson = JSON.parse(stripJsonCodeFence(text)) as TJson; } catch { parsedJson = null; }
    }
    return { ok: true, status: "completed", httpStatus: response.status, endpoint, model, maxOutputTokens, costPolicy, paidOverageBlocked, text, parsedJson, errorKo: null };
  } catch (error) {
    if (isGenerativeAiOffError(error)) return failResult("turned-off", endpoint, model, maxOutputTokens, costPolicy, paidOverageBlocked, generativeAiOffMessage());
    const rawMsg = error instanceof Error ? error.message : "네트워크 오류";
    return failResult("network-error", endpoint, model, maxOutputTokens, costPolicy, paidOverageBlocked, `Gemini 요청 중 연결에 실패했어요: ${redactGeminiSecret(rawMsg, apiKey)}`);
  }
}

function normalizeVisionMimeType(rawMime: string): GeminiInlineMimeType | null {
  const normalized = rawMime.trim().toLowerCase();
  if (normalized === "image/png" || normalized === "image/webp" || normalized === "image/jpeg") return normalized;
  return normalized === "image/jpg" ? "image/jpeg" : null;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let offset = 0; offset < bytes.byteLength; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}

function estimateBase64Bytes(base64: string): number {
  const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor((base64.length * 3) / 4) - padding);
}

/** 업로드 이미지를 Gemini 비전용 WebP/JPEG(<= 180 KiB)로 경량 축소한다. 비-Canvas/jsdom 환경에서는 안전 폴백한다. */
export async function compressImageFileForGeminiVision(
  file: File,
  maxDimension = GEMINI_VISION_DEFAULT_MAX_DIMENSION,
): Promise<CompressedGeminiVisionImage> {
  const normalizedMime = normalizeVisionMimeType(file.type);
  if (!normalizedMime) throw new Error("PNG, WebP, JPEG 이미지만 비전 점검에 올릴 수 있어요.");
  if (file.size === 0) throw new Error("비어 있는 이미지 파일은 점검할 수 없어요.");
  if (file.size > MAX_RAW_UPLOAD_BYTES) throw new Error("20MiB를 넘는 이미지는 브라우저에서 바로 압축할 수 없어요.");

  const safeMaxDim = Math.max(256, Math.min(2048, Math.trunc(maxDimension)));
  const isUnmockedJsdomImage =
    typeof navigator !== "undefined"
    && /\bjsdom\b/iu.test(navigator.userAgent)
    && typeof Image === "function"
    && typeof HTMLImageElement === "function"
    && (Image === HTMLImageElement || Image.prototype === HTMLImageElement.prototype);
  const canvas = typeof document !== "undefined" ? document.createElement("canvas") : null;
  const ctx = canvas?.getContext?.("2d") ?? null;

  if (!isUnmockedJsdomImage && canvas && ctx && typeof Image !== "undefined" && typeof URL.createObjectURL === "function") {
    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const element = new Image();
        const timer = setTimeout(() => reject(new Error("image_decode_timeout")), 3000);
        element.onload = () => { clearTimeout(timer); resolve(element); };
        element.onerror = () => { clearTimeout(timer); reject(new Error("image_decode_error")); };
        element.src = objectUrl;
      });
      const srcW = img.naturalWidth || img.width;
      const srcH = img.naturalHeight || img.height;
      if (srcW > 0 && srcH > 0) {
        const baseScale = Math.min(1, safeMaxDim / Math.max(srcW, srcH));
        let targetW = Math.max(1, Math.round(srcW * baseScale));
        let targetH = Math.max(1, Math.round(srcH * baseScale));
        for (let step = 0; step < 3; step += 1) {
          canvas.width = targetW;
          canvas.height = targetH;
          for (const targetMime of ["image/webp", "image/jpeg"] as const) {
            ctx.clearRect(0, 0, targetW, targetH);
            if (targetMime === "image/jpeg") { ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, targetW, targetH); }
            ctx.drawImage(img, 0, 0, targetW, targetH);
            for (const quality of [0.82, 0.72, 0.6, 0.48]) {
              const dataUrl = canvas.toDataURL(targetMime, quality);
              const prefix = `data:${targetMime};base64,`;
              if (!dataUrl.startsWith(prefix)) break;
              const base64 = dataUrl.slice(prefix.length);
              const byteLength = estimateBase64Bytes(base64);
              if (byteLength <= GEMINI_VISION_MAX_IMAGE_BYTES) {
                return { mimeType: targetMime, base64, byteLength, width: targetW, height: targetH, downscaled: baseScale < 1 || step > 0 || targetMime !== normalizedMime };
              }
            }
          }
          targetW = Math.max(256, Math.round(targetW * 0.75));
          targetH = Math.max(256, Math.round(targetH * 0.75));
        }
      }
    } catch {
      // Canvas decode unavailable -> fall back to bounded raw upload below.
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  }

  const buffer = typeof file.arrayBuffer === "function" ? await file.arrayBuffer() : await new Response(file).arrayBuffer();
  const bytes = new Uint8Array(buffer);
  if (bytes.byteLength > GEMINI_VISION_MAX_IMAGE_BYTES) {
    throw new Error("현재 환경에서는 180KiB를 넘는 이미지를 자동 축소할 수 없어요. 파일 크기를 180KiB 이하로 줄여서 올려 주세요.");
  }
  return { mimeType: normalizedMime, base64: bytesToBase64(bytes), byteLength: bytes.byteLength, width: null, height: null, downscaled: false };
}
