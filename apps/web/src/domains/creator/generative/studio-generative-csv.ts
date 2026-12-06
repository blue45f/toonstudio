import {
  GENERATIVE_MODES,
  generativeMode,
  inferenceStateLabel,
  isAspectOption,
} from "./generative-modes";
import type { InferenceJob, InferenceKind, InferenceRequest } from "./media-inference-client";

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeGenerativeCsvCell(raw: string | number | boolean | null | undefined): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parseGenerativeKindParam(raw: string | null): InferenceKind {
  if (raw === "image-to-video" || raw === "image-to-3d" || raw === "render-to-2d") {
    return raw;
  }
  return "image-to-video";
}

export function parseGenerativeAspectParam(
  raw: string | null,
): InferenceRequest["aspect"] {
  if (raw && isAspectOption(raw)) {
    return raw;
  }
  return "landscape";
}

export function buildGenerativeJobsAndModesCsv(
  readinessStates: Readonly<Record<InferenceKind, string>>,
  history: readonly InferenceJob[] | null,
): string {
  const header = ["구분", "항목ID", "변환방식", "상태", "세부메모", "시각"];

  const modeRows = GENERATIVE_MODES.map((mode) => [
    "변환모드",
    mode.kind,
    mode.title.ko,
    readinessStates[mode.kind] ?? "확인중",
    mode.input.ko,
    "",
  ]);

  const jobRows = (history ?? []).map((job) => [
    "추론작업",
    job.id,
    generativeMode(job.kind).title.ko,
    inferenceStateLabel(job.state).ko,
    job.error ?? "",
    job.updatedAt || job.createdAt,
  ]);

  const lines = [header, ...modeRows, ...jobRows].map((cols) =>
    cols.map(escapeGenerativeCsvCell).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadGenerativeCsv(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8" });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.click();
  globalThis.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
}
