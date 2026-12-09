import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import { CREATIVE_LIMITS, type CreativeProviderDependencies } from "./creative-provider-schema";

const t = (ko: string, en: string) => translateBilingualPair("studio.generative.creativeProvider", ko, en);
export function assertCreativeActive(signal: AbortSignal): void {
  if (signal.aborted) throw new DOMException(t("창작 도구 처리를 취소했어요.", "Creative tool processing was cancelled."), "AbortError");
}
export class CreativeProviderHttpError extends Error {
  constructor(readonly status: number) {
    super(t("창작 공급자 요청이 실패했어요 (" + status + "). 키·잔액·작업 내역을 확인해 주세요.", "The creative provider request failed (" + status + "). Check your key, balance and job history."));
    this.name = "CreativeProviderHttpError";
  }
}
export async function creativeBoundedBytes(response: Response, maximum: number, signal: AbortSignal, acceptedStatuses: readonly number[] = []): Promise<Uint8Array<ArrayBuffer>> {
  if (!response.ok && !acceptedStatuses.includes(response.status)) {
    await response.body?.cancel();
    throw new CreativeProviderHttpError(response.status);
  }
  const declaredLength = response.headers.get("content-length");
  const declared = declaredLength === null ? undefined : Number(declaredLength);
  if (!response.body || (declared !== undefined && (!Number.isSafeInteger(declared) || declared < 0 || declared > maximum))) {
    await response.body?.cancel();
    throw new RangeError(t("공급자 응답이 용량 한도를 넘었거나 길이가 올바르지 않아요.", "The provider response exceeds its size limit or has an invalid length."));
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      assertCreativeActive(signal);
      const chunk = await reader.read();
      assertCreativeActive(signal);
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > maximum) throw new RangeError(t("공급자 응답이 용량 한도를 넘었어요.", "The provider response exceeds its size limit."));
      chunks.push(chunk.value);
    }
    // 압축 전송의 Content-Length는 해제된 본문과 다를 수 있다. 실제 원본 크기는 결과 메타데이터와 비교한다.
    const bytes = new Uint8Array(new ArrayBuffer(size));
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    return bytes;
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    throw error;
  } finally {
    reader.releaseLock();
  }
}
/** 기존 영상 공급자와 같은 자격증명·리다이렉트·크기 경계를 사용한다. 자동 재접수하지 않는다. */
export async function creativeQueueJson(
  url: string, key: string, deps: CreativeProviderDependencies, method = "GET",
  body?: unknown, acceptedStatuses: readonly number[] = [],
): Promise<{ readonly value: unknown; readonly status: number }> {
  assertCreativeActive(deps.signal);
  if (!key.trim() || key.length > 8192 || /[\r\n]/u.test(key)) {
    throw new Error(t("본인의 fal API 키를 통합 설정에서 연결해 주세요.", "Connect your fal API key in AI settings."));
  }
  const parsed = new URL(url);
  if (parsed.origin !== "https://queue.fal.run" || parsed.username || parsed.password || parsed.hash || parsed.search) {
    throw new Error(t("공급자 작업 주소가 올바르지 않아요.", "The provider job URL is invalid."));
  }
  const signal = AbortSignal.any([deps.signal, AbortSignal.timeout(30_000)]);
  const response = await (deps.fetch ?? fetch)(url, {
    method, signal, credentials: "omit", redirect: "error",
    headers: {
      Authorization: "Key " + key.trim(),
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(method === "POST" ? { "x-app-fal-disable-fallback": "true" } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const bytes = await creativeBoundedBytes(response, CREATIVE_LIMITS.jsonBytes, signal, acceptedStatuses);
  assertCreativeActive(deps.signal);
  try { return { value: JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)), status: response.status }; }
  catch {
    throw new Error(t("공급자 응답 형식이 올바르지 않아요. 같은 요청을 자동 재접수하지 않았어요.", "The provider response is invalid. The request was not automatically resubmitted."));
  }
}
export function safeCreativeArtifactUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && !url.port && !url.hash
      && (url.hostname === "fal.media" || url.hostname.endsWith(".fal.media")
        || (url.hostname === "storage.googleapis.com" && url.pathname.startsWith("/falserverless/")));
  } catch { return false; }
}
export function creativeImageMime(bytes: Uint8Array): "image/png" | "image/jpeg" | "image/webp" {
  const starts = (...header: number[]) => bytes.length >= header.length && header.every((byte, index) => bytes[index] === byte);
  if (starts(137, 80, 78, 71, 13, 10, 26, 10)) return "image/png";
  if (starts(255, 216, 255)) return "image/jpeg";
  if (starts(82, 73, 70, 70) && bytes.length >= 12
    && bytes[8] === 87 && bytes[9] === 69 && bytes[10] === 66 && bytes[11] === 80) return "image/webp";
  throw new TypeError(t("실제 PNG·JPEG·WebP 이미지 파일이 아니에요.", "The result is not a PNG, JPEG or WebP image."));
}
export function creativeOutputMime(bytes: Uint8Array, kind: "image" | "video"): "image/png" | "image/jpeg" | "image/webp" | "video/mp4" | "video/webm" {
  if (!bytes.byteLength) throw new TypeError(t("생성 결과가 비어 있어요.", "The generated result is empty."));
  if (kind === "image") return creativeImageMime(bytes);
  if (bytes.length >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) return "video/webm";
  if (bytes.length >= 12 && new TextDecoder().decode(bytes.subarray(4, 8)) === "ftyp") return "video/mp4";
  throw new TypeError(t("실제 MP4 또는 WebM 영상 파일이 아니에요.", "The result is not an MP4 or WebM video."));
}
