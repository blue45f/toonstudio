import {
  PASS_LABELS,
  QUALITY_PROFILES,
  VIEW_LABELS,
  type CharacterView,
  type ConversionSettings,
  type RenderPass,
  type ShapeEngine,
} from "./conversion-contract";

export type ConversionDirection = "shape" | "image";

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeCharacterConversionCsvCell(
  raw: string | number | boolean | null | undefined,
): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parseConversionKindParam(raw: string | null): ConversionDirection {
  if (raw === "image") return "image";
  return "shape";
}

export function parseShapeEngineParam(raw: string | null): ShapeEngine {
  if (raw === "trellis") return "trellis";
  return "triposr";
}

export function parseConversionQualityParam(
  raw: string | null,
): ConversionSettings["quality"] {
  if (raw === "draft" || raw === "balanced" || raw === "detail") {
    return raw;
  }
  return "balanced";
}

export interface BuildCharacterConversionManifestCsvInput {
  readonly kind: ConversionDirection;
  readonly engine: ShapeEngine;
  readonly settings: ConversionSettings;
  readonly preparedViews: readonly CharacterView[];
  readonly activePass: RenderPass;
  readonly ready: boolean;
}

export function buildCharacterConversionManifestCsv(
  input: BuildCharacterConversionManifestCsvInput,
): string {
  const header = [
    "변환방향",
    "엔진또는스타일",
    "품질프로필",
    "해상도(px)",
    "시드",
    "재해석강도",
    "대상시점또는패스",
    "준비상태",
    "추가프롬프트",
  ];
  const profile = QUALITY_PROFILES[input.settings.quality];
  const viewSummary =
    input.kind === "shape"
      ? input.preparedViews.map((v) => VIEW_LABELS[v]).join(" | ") || "미선택"
      : PASS_LABELS[input.activePass];
  const row = [
    input.kind === "shape" ? "2D원화→AI3D" : "3D모델→2D일러스트",
    input.kind === "shape" ? input.engine : input.settings.style,
    profile.label,
    profile.size,
    input.settings.seed,
    input.settings.strength.toFixed(2),
    viewSummary,
    input.ready ? "준비완료" : "대기중",
    input.settings.prompt,
  ];
  const lines = [header, row].map((cols) =>
    cols.map(escapeCharacterConversionCsvCell).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadCharacterConversionCsv(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8" });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.click();
  globalThis.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
}
