import type { PdfMetadataFormValue } from "./pdf-workbench-metadata";
import type { PdfWorkbenchState } from "./pdf-workbench-model";

export type PdfTrimSpecId =
  | "b5-manga-bleed3mm"
  | "a5-tankobon-spread"
  | "webtoon-scroll-to-page";

export type PdfInkProfileId =
  | "cmyk-japan-color-300pct"
  | "monochrome-600dpi-screentone"
  | "pdfx4-font-outline";

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapePdfWorkbenchCsvCell(
  raw: string | number | boolean | null | undefined,
): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parsePdfTrimSpecParam(raw: string | null): PdfTrimSpecId {
  if (raw === "a5-tankobon-spread" || raw === "webtoon-scroll-to-page") {
    return raw;
  }
  return "b5-manga-bleed3mm";
}

export function parsePdfInkProfileParam(raw: string | null): PdfInkProfileId {
  if (raw === "monochrome-600dpi-screentone" || raw === "pdfx4-font-outline") {
    return raw;
  }
  return "cmyk-japan-color-300pct";
}

export function readPdfWorkbenchUrlState(search: string): {
  readonly trim: PdfTrimSpecId;
  readonly ink: PdfInkProfileId;
} {
  const params = new URLSearchParams(search);
  return {
    trim: parsePdfTrimSpecParam(params.get("trim")),
    ink: parsePdfInkProfileParam(params.get("ink")),
  };
}

export function syncPdfWorkbenchUrlState(next: {
  readonly trim: PdfTrimSpecId;
  readonly ink: PdfInkProfileId;
}): string {
  if (typeof window === "undefined") return "";
  const params = new URLSearchParams(window.location.search);
  if (next.trim === "b5-manga-bleed3mm") params.delete("trim");
  else params.set("trim", next.trim);
  if (next.ink === "cmyk-japan-color-300pct") params.delete("ink");
  else params.set("ink", next.ink);
  const query = params.toString();
  const nextUrl = `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`;
  window.history.replaceState(window.history.state, "", nextUrl);
  return `${window.location.origin}${nextUrl}`;
}

export function buildPdfWorkbenchPlanCsv(
  state: PdfWorkbenchState,
  trimSpec: PdfTrimSpecId,
  inkProfile: PdfInkProfileId,
  metadata: PdfMetadataFormValue,
): string {
  const header = [
    "출력순번",
    "원본파일",
    "원본페이지",
    "추가회전(도)",
    "재단규격",
    "잉크프로파일",
    "문서제목",
    "저자",
  ];
  const sourceById = new Map(state.sources.map((s) => [s.id, s.name]));
  const rows =
    state.pages.length > 0
      ? state.pages.map((entry, idx) => [
          idx + 1,
          sourceById.get(entry.sourceId) ?? entry.sourceId,
          entry.sourcePageIndex + 1,
          entry.rotationDelta,
          trimSpec,
          inkProfile,
          metadata.title,
          metadata.author,
        ])
      : [
          [
            0,
            "미추가(프리플라이트규격)",
            0,
            0,
            trimSpec,
            inkProfile,
            metadata.title,
            metadata.author,
          ],
        ];
  const lines = [header, ...rows].map((cols) =>
    cols.map(escapePdfWorkbenchCsvCell).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadPdfWorkbenchCsv(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8" });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.click();
  globalThis.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
}
