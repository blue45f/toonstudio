export type BrandFilmEditionId = "all" | "landscape" | "portrait" | "square";

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeBrandFilmCsvCell(
  raw: string | number | boolean | null | undefined,
): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parseBrandFilmEditionParam(
  raw: string | null,
): BrandFilmEditionId {
  if (raw === "landscape" || raw === "portrait" || raw === "square") {
    return raw;
  }
  return "all";
}

export interface BrandFilmEditionSpec {
  readonly id: Exclude<BrandFilmEditionId, "all">;
  readonly ratio: string;
  readonly compositionId: string;
  readonly assetFile: string;
  readonly channelKo: string;
  readonly channelEn: string;
}

export const BRAND_FILM_EDITION_SPECS: readonly BrandFilmEditionSpec[] = [
  {
    id: "landscape",
    ratio: "16:9",
    compositionId: "ToonStudioLandscape",
    assetFile: "/brand/toonstudio-intro.mp4",
    channelKo: "웹 히어로 · 데스크톱 쇼케이스",
    channelEn: "Web hero · desktop showcase",
  },
  {
    id: "portrait",
    ratio: "9:16",
    compositionId: "ToonStudioPortrait",
    assetFile: "/brand/toonstudio-intro-portrait.mp4",
    channelKo: "모바일 숏폼 · 세로형 홍보",
    channelEn: "Mobile shorts · vertical promo",
  },
  {
    id: "square",
    ratio: "1:1",
    compositionId: "ToonStudioSquare",
    assetFile: "/brand/toonstudio-intro-square.mp4",
    channelKo: "소셜 피드 · 커뮤니티 카드",
    channelEn: "Social feed · community card",
  },
];

export function filterBrandFilmEditionSpecs(
  editionId: BrandFilmEditionId,
): readonly BrandFilmEditionSpec[] {
  if (editionId === "all") return BRAND_FILM_EDITION_SPECS;
  return BRAND_FILM_EDITION_SPECS.filter((spec) => spec.id === editionId);
}

export function buildBrandFilmSpecsCsv(
  specs: readonly BrandFilmEditionSpec[],
  durationSeconds: number,
  isKo: boolean,
): string {
  const header = isKo
    ? ["컴포지션ID", "화면비율", "재생시간초", "프레임사양", "권장채널", "에셋경로"]
    : ["Composition ID", "Aspect Ratio", "Duration (s)", "Frame Spec", "Target Channel", "Asset Path"];

  const rows = specs.map((spec) => [
    spec.compositionId,
    spec.ratio,
    String(durationSeconds),
    "30fps / 720f",
    isKo ? spec.channelKo : spec.channelEn,
    spec.assetFile,
  ]);

  const lines = [header, ...rows].map((cols) =>
    cols.map(escapeBrandFilmCsvCell).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadBrandFilmCsv(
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
