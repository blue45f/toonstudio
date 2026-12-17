import { createHash } from "node:crypto";

import { burnPinnedShareWatermark, inspectWatermarkRaster } from "../studio-project-graph/pinned-share/pinned-share-watermark";

const MAX_SOURCE_CHARS = 36 * 1024 * 1024;
const MAX_ISSUANCE_SOURCE_CHARS = 128 * 1024 * 1024;
const MAX_VERIFY_PIXELS = 40_000_000;
const MAX_CACHE_ENTRIES = 32;
const MAX_CACHE_CHARS = 16 * 1024 * 1024;
const MAX_RESPONSE_SOURCE_CHARS = 4_000_000;
const cache = new Map<string, string>();
let cachedChars = 0;

export class UnsupportedProtectedReviewSourceError extends Error {}

function reviewRaster(source: string) {
  if (source.length > MAX_SOURCE_CHARS) throw new UnsupportedProtectedReviewSourceError();
  const match = /^data:(image\/png|image\/jpeg);base64,([A-Za-z0-9+/]+={0,2})$/u.exec(source);
  const mediaType = match?.[1];
  const encoded = match?.[2];
  if ((mediaType !== "image/png" && mediaType !== "image/jpeg") || !encoded) throw new UnsupportedProtectedReviewSourceError();
  const bytes = Buffer.from(encoded, "base64");
  const canonical = bytes.toString("base64");
  if (encoded !== canonical && (encoded.includes("=") || encoded !== canonical.replace(/={1,2}$/u, ""))) {
    throw new UnsupportedProtectedReviewSourceError();
  }
  return { bytes, mediaType } as const;
}

/** 새 보호 링크에는 현재 파생본을 만들 수 없는 페이지를 포함하지 않는다. */
export function assertProtectedReviewPages(pages: readonly { id: string; source: string }[], pageIds: readonly string[]): void {
  const ids = new Set(pageIds);
  const selected = ids.size > 0 ? pages.filter((page) => ids.has(page.id)) : pages;
  if (selected.length === 0 || (ids.size > 0 && selected.length !== ids.size) || selected.reduce((size, page) => size + page.source.length, 0) > MAX_ISSUANCE_SOURCE_CHARS) {
    throw new UnsupportedProtectedReviewSourceError();
  }
  let remainingPixels = MAX_VERIFY_PIXELS;
  for (const page of selected) {
    try {
      const { width, height } = inspectWatermarkRaster(reviewRaster(page.source));
      remainingPixels -= width * height;
      if (remainingPixels < 0) throw new UnsupportedProtectedReviewSourceError();
    } catch {
      throw new UnsupportedProtectedReviewSourceError();
    }
  }
  if (selected.some((page) => !protectedExternalReviewSource(page.source))) throw new UnsupportedProtectedReviewSourceError();
}

/** 외부 URL을 가져오거나 원본을 대신 내지 않고, 확인된 파생본만 돌려준다. */
export function protectedExternalReviewSource(source: string): string {
  if (source.length > MAX_SOURCE_CHARS) return "";
  const key = createHash("sha256").update(source).digest("hex");
  const cached = cache.get(key);
  if (cached !== undefined) return cached;
  try {
    const derivative = burnPinnedShareWatermark(reviewRaster(source));
    const result = `data:image/png;base64,${derivative.toString("base64")}`;
    if (result.length > MAX_RESPONSE_SOURCE_CHARS) return "";
    while (cache.size >= MAX_CACHE_ENTRIES || cachedChars + result.length > MAX_CACHE_CHARS) {
      const oldest = cache.entries().next().value;
      if (!oldest) break;
      cache.delete(oldest[0]);
      cachedChars -= oldest[1].length;
    }
    cache.set(key, result);
    cachedChars += result.length;
    return result;
  } catch {
    return "";
  }
}

/** 원본 값을 반환하지 않는다. 보호본을 확인할 수 없는 페이지에는 재발급 상태만 남긴다. */
export function projectProtectedExternalReviewPage(page: { readonly id: string; readonly index: number; readonly source: string }) {
  const source = protectedExternalReviewSource(page.source);
  return source
    ? { id: page.id, index: page.index, source }
    : { id: page.id, index: page.index, source: "", unavailable: "owner-reexport-required" as const };
}
