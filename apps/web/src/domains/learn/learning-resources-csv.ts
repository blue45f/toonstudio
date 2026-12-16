import {
  PRODUCTION_STEP_LABELS,
  RESOURCE_FORMAT_LABELS,
  RESOURCE_SOURCE_LABELS,
  type LearningResource,
} from "./learning-resources";
import { downloadCsvFile, escapeCsvCell } from "@/shared/lib/csv";

export type ResourceSkillTrackId =
  | "storyboard-pacing"
  | "anatomy-croquis"
  | "bg3d-perspective"
  | "color-lighting";

export function escapeLearningResourcesCsvCell(
  raw: string | number | boolean | null | undefined,
): string {
  return escapeCsvCell(raw);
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
  downloadCsvFile(filename, csvContent, { revokeDelayMs: 10000 });
}
