import type { GuideChecklistItem } from "./accessible-webtoon-guide";

export type VisionSimId =
  | "wcag-aa-contrast-45"
  | "deuteranopia-safe"
  | "screenreader-alt-script";
export type ReadingAidId =
  | "panel-order-aria-flow"
  | "sfx-caption-brackets"
  | "dyslexia-line-height";

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeAccessibleGuideCsvCell(
  raw: string | number | boolean | null | undefined,
): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parseVisionSimParam(raw: string | null): VisionSimId {
  if (raw === "deuteranopia-safe" || raw === "screenreader-alt-script") {
    return raw;
  }
  return "wcag-aa-contrast-45";
}

export function parseReadingAidParam(raw: string | null): ReadingAidId {
  if (raw === "sfx-caption-brackets" || raw === "dyslexia-line-height") {
    return raw;
  }
  return "panel-order-aria-flow";
}

export function buildAccessibleChecklistCsv(
  items: readonly GuideChecklistItem[],
  checked: ReadonlySet<string>,
  visionSim: VisionSimId,
  readingAid: ReadingAidId,
): string {
  const header = [
    "항목ID",
    "점검항목(한국어)",
    "점검항목(English)",
    "확인여부",
    "시각검증모드",
    "읽기보조모드",
    "연결경로",
  ];
  const rows = items.map((item) => [
    item.id,
    item.label.ko,
    item.label.en,
    checked.has(item.id) ? "확인완료" : "미확인",
    visionSim,
    readingAid,
    item.link?.href ?? "",
  ]);
  const lines = [header, ...rows].map((cols) =>
    cols.map(escapeAccessibleGuideCsvCell).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadAccessibleChecklistCsv(
  filename: string,
  csvContent: string,
): void {
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8" });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.click();
  globalThis.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
}
