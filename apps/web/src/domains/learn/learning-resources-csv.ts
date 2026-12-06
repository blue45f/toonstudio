import {
  PRODUCTION_STEP_LABELS,
  RESOURCE_FORMAT_LABELS,
  RESOURCE_SOURCE_LABELS,
  type LearningResource,
} from "./learning-resources";

export type ResourceSkillTrackId =
  | "storyboard-pacing"
  | "anatomy-croquis"
  | "bg3d-perspective"
  | "color-lighting";

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeLearningResourcesCsvCell(
  raw: string | number | boolean | null | undefined,
): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parseResourceSkillTrackParam(
  raw: string | null,
): ResourceSkillTrackId {
  if (
    raw === "anatomy-croquis" ||
    raw === "bg3d-perspective" ||
    raw === "color-lighting"
  ) {
    return raw;
  }
  return "storyboard-pacing";
}

export function buildLearningResourcesCsv(
  resources: readonly LearningResource[],
): string {
  const header = [
    "자료ID",
    "제목",
    "출처",
    "형식",
    "난이도",
    "언어",
    "제작단계",
    "제공처",
    "검증여부",
    "경로",
  ];
  const rows = resources.map((res) => [
    res.id,
    res.title,
    RESOURCE_SOURCE_LABELS[res.source],
    RESOURCE_FORMAT_LABELS[res.format],
    res.level,
    res.language,
    res.steps.map((s) => PRODUCTION_STEP_LABELS[s]).join(" / "),
    res.provider,
    res.verified ? "공식·검증" : "일반",
    res.url,
  ]);
  const lines = [header, ...rows].map((cols) =>
    cols.map(escapeLearningResourcesCsvCell).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadLearningResourcesCsv(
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
