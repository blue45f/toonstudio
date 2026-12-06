import type { SpatialBook } from "./spatial-book";
import type { SpatialFocus, SpatialSurface } from "./spatial-reader-surface";

export const SPATIAL_CURVATURE_MODES = [
  { id: "cylinder-90deg-canopy", ko: "90° 원통", en: "90° cylinder" },
  { id: "dome-120deg-cinema", ko: "120° 돔", en: "120° dome" },
  { id: "floating-panel-stack", ko: "평면 컷", en: "Flat panels" },
] as const satisfies readonly { id: SpatialSurface; ko: string; en: string }[];

export const SPATIAL_GAZE_FOCUSES = [
  { id: "pointed-panel", ko: "가리킨 컷 강조", en: "Highlight pointed panel" },
  { id: "all-panels", ko: "모든 컷 보기", en: "Show all panels" },
  { id: "current-panel", ko: "현재 컷만 보기", en: "Show current panel only" },
] as const satisfies readonly { id: SpatialFocus; ko: string; en: string }[];

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeSpatialReaderCsvCell(raw: string | number | boolean | null | undefined): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parseSpatialReaderSearch(search: string): {
  readonly curve: SpatialSurface;
  readonly gaze: SpatialFocus;
} {
  const params = new URLSearchParams(search);
  const rawCurve = params.get("curve");
  const rawGaze = params.get("gaze");
  const curve = SPATIAL_CURVATURE_MODES.find((item) => item.id === rawCurve)?.id ?? "cylinder-90deg-canopy";
  const gaze = SPATIAL_GAZE_FOCUSES.find((item) => item.id === rawGaze)?.id ?? "pointed-panel";
  return { curve, gaze };
}

export function buildSpatialReaderShareHref(
  origin: string,
  pathname: string,
  curve: SpatialSurface,
  gaze: SpatialFocus,
): string {
  const params = new URLSearchParams();
  params.set("curve", curve);
  params.set("gaze", gaze);
  return `${origin}${pathname}?${params.toString()}`;
}

export function buildSpatialBookPanelsCsv(options: {
  readonly book: SpatialBook | null;
  readonly curvature: SpatialSurface;
  readonly gaze: SpatialFocus;
  readonly isKo: boolean;
}): string {
  const header = options.isKo
    ? ["작품ID", "작품제목", "컷순번", "컷제목", "대사요약", "대체텍스트", "감상초", "깊이레이어수", "곡률모드", "시선포커스"]
    : ["BookId", "BookTitle", "PanelNo", "PanelTitle", "Caption", "AltText", "Seconds", "DepthLayers", "Curvature", "GazeFocus"];
  const rows: (string | number)[][] = options.book
    ? options.book.panels.map((panel, idx) => [
        options.book?.id ?? "",
        options.book?.title ?? "",
        idx + 1,
        panel.title,
        panel.caption,
        panel.alt,
        panel.seconds,
        panel.layers.length,
        options.curvature,
        options.gaze,
      ])
    : [[
        "preset-only",
        options.isKo ? "열린 작품 없음" : "No open book",
        0,
        "-",
        "-",
        "-",
        0,
        0,
        options.curvature,
        options.gaze,
      ]];
  const lines = [header, ...rows].map((cols) =>
    cols.map((cell) => escapeSpatialReaderCsvCell(cell)).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadSpatialBookPanelsCsv(options: {
  readonly book: SpatialBook | null;
  readonly curvature: SpatialSurface;
  readonly gaze: SpatialFocus;
  readonly isKo: boolean;
}): void {
  const csv = buildSpatialBookPanelsCsv(options);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  const safeId = (options.book?.id ?? "preset").replace(/[^a-zA-Z0-9_-]/g, "-") || "spatial";
  anchor.download = `toonstudio-spatial-cuesheet-${safeId}.csv`;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}
