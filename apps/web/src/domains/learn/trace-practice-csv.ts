export type TraceFocusId =
  | "gesture"
  | "anatomy"
  | "perspective"
  | "clean-lines";
export type TraceGuideCheckId = "light" | "balanced" | "contrast";

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeTracePracticeCsvCell(
  raw: string | number | boolean | null | undefined,
): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parseTraceFocusParam(raw: string | null): TraceFocusId {
  if (raw === "anatomy" || raw === "perspective" || raw === "clean-lines") {
    return raw;
  }
  return "gesture";
}

export function parseTraceGuideCheckParam(
  raw: string | null,
): TraceGuideCheckId {
  if (raw === "light" || raw === "contrast") {
    return raw;
  }
  return "balanced";
}

export interface TraceOptionItem {
  readonly id: string;
  readonly ko: string;
  readonly en: string;
  readonly tipKo: string;
}

export function buildTracePracticeGuideCsv(
  focusList: readonly TraceOptionItem[],
  guideList: readonly TraceOptionItem[],
  activeFocusId: TraceFocusId,
  activeGuideId: TraceGuideCheckId,
): string {
  const header = ["구분", "옵션ID", "이름(한국어)", "이름(English)", "선택여부", "연습안내"];
  const focusRows = focusList.map((item) => [
    "연습목표",
    item.id,
    item.ko,
    item.en,
    item.id === activeFocusId ? "선택됨" : "참고",
    item.tipKo,
  ]);
  const guideRows = guideList.map((item) => [
    "가이드보기",
    item.id,
    item.ko,
    item.en,
    item.id === activeGuideId ? "선택됨" : "참고",
    item.tipKo,
  ]);
  const lines = [header, ...focusRows, ...guideRows].map((cols) =>
    cols.map(escapeTracePracticeCsvCell).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadTracePracticeCsv(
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
