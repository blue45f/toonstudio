/**
 * 홍보 숏츠 일괄 제작 큐와 외부 영상 툴 인계 ZIP이 함께 쓰는 무의존성 유틸리티.
 * - 경로 순회 방지, 고정 타임스탬프 결정적 ZIP, 이미 압축된 미디어 STORE(level 0)
 * - 동적 import("fflate") 전용으로 진입 번들 오염을 막는다.
 */

import type { BubbleTextMeasurer } from "../../lettering/studio-bubble-text-fit";

export const PROMO_BATCH_ZIP_MAX_BYTES = 200_000_000;
const ZIP_FIXED_MTIME = new Date(Date.UTC(2000, 0, 1));
const STORE_ONLY_EXT_RE = /\.(?:png|jpe?g|webp|mp4|webm)$/iu;

export function assertSafePromoZipPath(path: string): void {
  if (!/^[A-Za-z0-9_./-]+$/u.test(path) || path.startsWith("/") || path.split("/").includes("..")) {
    throw new Error(`안전하지 않은 ZIP 경로예요: ${path}`);
  }
}

export function sanitizePromoFileSegment(value: string, fallback: string, maxLength = 64): string {
  const clean = value.trim().replace(/[^A-Za-z0-9_.-]+/gu, "-").replace(/^-+|-+$/gu, "").slice(0, maxLength);
  return clean || fallback;
}

export function createFallbackTextMeasurer(): BubbleTextMeasurer {
  return {
    measureWidth(text, fontPx) {
      return Array.from(text).length * fontPx * 0.65;
    },
  };
}

export function uint8ToZipBlob(bytes: Uint8Array): Blob {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new Blob([copy], { type: "application/zip" });
}

export async function packPromoBatchZip(
  files: Readonly<Record<string, string | Uint8Array>>,
  options?: { readonly maxBytes?: number; readonly overLimitMessage?: string },
): Promise<{ readonly zipBytes: Uint8Array; readonly totalUncompressedBytes: number }> {
  const maxBytes = options?.maxBytes ?? PROMO_BATCH_ZIP_MAX_BYTES;
  const encoder = new TextEncoder();
  const entries: Record<string, [Uint8Array, { level: 0 | 6; mtime: Date }]> = {};
  let totalUncompressedBytes = 0;
  for (const [path, value] of Object.entries(files)) {
    assertSafePromoZipPath(path);
    const bytes = typeof value === "string" ? encoder.encode(value) : value;
    totalUncompressedBytes += bytes.byteLength;
    if (totalUncompressedBytes > maxBytes) {
      throw new Error(options?.overLimitMessage ?? "ZIP 묶음이 200MB를 넘어요. 항목 수를 줄여 나눠 저장해 주세요.");
    }
    entries[path] = [bytes, { level: STORE_ONLY_EXT_RE.test(path) ? 0 : 6, mtime: ZIP_FIXED_MTIME }];
  }
  const { zipSync } = await import("fflate");
  return { zipBytes: zipSync(entries), totalUncompressedBytes };
}
