import type { z } from "zod";
import type { pinnedSharePublicEntrySchema } from "@toonstudio/studio-project-model/pinned-review-share";

export type PinnedReviewEntry = z.infer<typeof pinnedSharePublicEntrySchema>;
export type PinnedDiffModeId =
  | "side-by-side-sync"
  | "onion-skin-50pct"
  | "pixel-delta-heatmap";
export type WatermarkPolicyId =
  | "c2pa-public-verified"
  | "reviewer-id-trace"
  | "clean-press-kit";

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapePinnedReviewCsvCell(
  raw: string | number | boolean | null | undefined,
): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parsePinnedDiffModeParam(raw: string | null): PinnedDiffModeId {
  if (raw === "onion-skin-50pct" || raw === "pixel-delta-heatmap") {
    return raw;
  }
  return "side-by-side-sync";
}

export function parseWatermarkPolicyParam(raw: string | null): WatermarkPolicyId {
  if (raw === "reviewer-id-trace" || raw === "clean-press-kit") {
    return raw;
  }
  return "c2pa-public-verified";
}

export function filterPinnedReviewItems(
  items: readonly PinnedReviewEntry[],
  query: string,
): PinnedReviewEntry[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return [...items];
  return items.filter(
    (item) =>
      item.title.toLowerCase().includes(normalized) ||
      item.id.toLowerCase().includes(normalized),
  );
}

export function buildPinnedReviewShowcaseCsv(
  items: readonly PinnedReviewEntry[],
  diffMode: PinnedDiffModeId,
  watermarkPolicy: WatermarkPolicyId,
): string {
  const header = [
    "공개승인본ID",
    "작품제목",
    "고정페이지수",
    "만료시각ISO",
    "비교모드",
    "워터마크정책",
    "상세경로",
  ];
  const rows = items.map((item) => [
    item.id,
    item.title,
    item.pageCount,
    item.expiresAt,
    diffMode,
    watermarkPolicy,
    `/showcase/reviews/${encodeURIComponent(item.id)}`,
  ]);
  const lines = [header, ...rows].map((cols) =>
    cols.map(escapePinnedReviewCsvCell).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadPinnedReviewCsv(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8" });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.click();
  globalThis.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
}
