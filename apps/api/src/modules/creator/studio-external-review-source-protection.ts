import { createHash } from "node:crypto";
import { burnPinnedShareWatermark } from "../studio-project-graph/pinned-share/pinned-share-watermark";

/**
 * 워터마크·다운로드 차단 링크에는 원본 페이지 소스를 내지 않는다.
 * 데이터 URL(PNG·JPEG)은 화소에 띠를 섞은 파생본으로 바꾸고,
 * 파생본을 만들 수 없는 소스(외부 URL·WebP 등)는 빈 값으로 막는다.
 * 외부 URL을 서버가 가져오면 SSRF 경계가 되므로 가져오지 않는다.
 */
const MAX_PROTECTED_SOURCE_CHARS = 36 * 1024 * 1024;
const protectedSourceCache = new Map<string, string>();
const MAX_PROTECTED_SOURCE_CACHE = 32;

export function protectedExternalReviewSource(source: string): string {
  if (source.length > MAX_PROTECTED_SOURCE_CHARS) return "";
  const match = /^data:(image\/(?:png|jpeg));base64,([A-Za-z0-9+/=\s]+)$/u.exec(source);
  if (!match?.[1] || !match[2]) return "";
  const cacheKey = createHash("sha256").update(source).digest("hex");
  const cached = protectedSourceCache.get(cacheKey);
  if (cached !== undefined) return cached;
  let result: string;
  try {
    const derivative = burnPinnedShareWatermark({
      bytes: Buffer.from(match[2], "base64"),
      mediaType: match[1] as "image/png" | "image/jpeg",
    });
    result = `data:image/png;base64,${derivative.toString("base64")}`;
  } catch {
    result = "";
  }
  if (protectedSourceCache.size >= MAX_PROTECTED_SOURCE_CACHE) {
    const oldest = protectedSourceCache.keys().next().value;
    if (oldest !== undefined) protectedSourceCache.delete(oldest);
  }
  protectedSourceCache.set(cacheKey, result);
  return result;
}
