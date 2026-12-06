import {
  MATERIAL_KINDS,
  MATERIAL_PROVIDERS,
  type MaterialAsset,
} from "./material-atlas/model";

export type AtlasShaderPassId = "cel-step-2tone" | "hatching-screentone-lt" | "pbr-wet-specular";
export type AtlasTileScaleId = "1k-mobile-fast" | "2k-webtoon-standard" | "4k-print-master";

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeMaterialAtlasCsvCell(raw: string | number | boolean | null | undefined): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parseShaderPassParam(raw: string | null): AtlasShaderPassId {
  if (raw === "hatching-screentone-lt" || raw === "pbr-wet-specular") {
    return raw;
  }
  return "cel-step-2tone";
}

export function parseTileScaleParam(raw: string | null): AtlasTileScaleId {
  if (raw === "2k-webtoon-standard" || raw === "4k-print-master") {
    return raw;
  }
  return "1k-mobile-fast";
}

export interface BuildMaterialAtlasCsvOptions {
  readonly selectedIds: readonly string[];
  readonly shaderPassLabel: string;
  readonly tileScaleLabel: string;
  readonly studyTitle?: string;
}

export function buildMaterialAtlasCsv(
  assets: readonly MaterialAsset[],
  options: BuildMaterialAtlasCsvOptions,
): string {
  const selectedSet = new Set(options.selectedIds);
  const header = [
    "자산ID",
    "제공처",
    "종류",
    "제목",
    "태그",
    "제작자크레딧",
    "보드선택",
    "셰이더패스",
    "타일배율",
    "제작가이드",
    "라이선스",
    "원문URL",
  ];
  const rows = assets.map((asset) => [
    asset.id,
    MATERIAL_PROVIDERS[asset.provider].name,
    MATERIAL_KINDS[asset.kind],
    asset.title,
    asset.tags.join(" | "),
    asset.authors.join(", ") || MATERIAL_PROVIDERS[asset.provider].name,
    selectedSet.has(asset.id) ? "선택됨" : "미선택",
    options.shaderPassLabel,
    options.tileScaleLabel,
    options.studyTitle || "",
    asset.license,
    asset.sourceUrl,
  ]);
  const lines = [header, ...rows].map((cols) => cols.map(escapeMaterialAtlasCsvCell).join(","));
  return `\uFEFF${lines.join("\r\n")}`;
}
