import type { MarketingEvent, MarketingEventBenefit } from "./event-catalog";

export type BetaBenefitFilterId =
  | "all"
  | "beta-unlimited"
  | "signup-six-months"
  | "creator-one-year";

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeBetaOpenCsvCell(
  raw: string | number | boolean | null | undefined,
): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parseBetaBenefitFilterParam(
  raw: string | null,
): BetaBenefitFilterId {
  if (
    raw === "beta-unlimited" ||
    raw === "signup-six-months" ||
    raw === "creator-one-year"
  ) {
    return raw;
  }
  return "all";
}

export function filterBetaOpenBenefits(
  benefits: readonly MarketingEventBenefit[],
  filterId: BetaBenefitFilterId,
): MarketingEventBenefit[] {
  if (filterId === "all") return [...benefits];
  return benefits.filter((benefit) => benefit.id === filterId);
}

export function buildBetaOpenEventCsv(
  event: MarketingEvent,
  benefits: readonly MarketingEventBenefit[],
  isKo: boolean,
): string {
  const header = isKo
    ? ["구분", "항목ID", "핵심혜택", "설명"]
    : ["Section", "Item ID", "Headline", "Description"];

  const benefitRows = benefits.map((item) => [
    isKo ? "창작자혜택" : "Benefit",
    item.id,
    isKo ? item.title.ko : item.title.en,
    isKo ? item.body.ko : item.body.en,
  ]);

  const noticeRows = event.notices.map((notice, index) => [
    isKo ? "운영기준" : "Policy Notice",
    `notice-${index + 1}`,
    isKo ? `유의사항 ${index + 1}` : `Notice ${index + 1}`,
    isKo ? notice.ko : notice.en,
  ]);

  const lines = [header, ...benefitRows, ...noticeRows].map((cols) =>
    cols.map(escapeBetaOpenCsvCell).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadBetaOpenEventCsv(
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
