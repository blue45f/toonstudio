import {
  WEBTOON_EPISODE_PIPELINE,
  WEBTOON_LIFECYCLE_PHASES,
  type WebtoonProductionModelId,
} from "./webtoon-production-guide";

export type ProcessGuideView =
  | "lifecycle"
  | "episode"
  | "rolling"
  | "onboarding";

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeWebtoonProcessCsvCell(
  raw: string | number | boolean | null | undefined,
): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parseProcessGuideViewParam(
  raw: string | null,
  fallback: ProcessGuideView = "lifecycle",
): ProcessGuideView {
  if (
    raw === "lifecycle" ||
    raw === "episode" ||
    raw === "rolling" ||
    raw === "onboarding"
  ) {
    return raw;
  }
  return fallback;
}

export function parseProductionModelParam(
  raw: string | null,
): WebtoonProductionModelId {
  if (
    raw === "creator-assistant" ||
    raw === "studio" ||
    raw === "platform-global"
  ) {
    return raw;
  }
  return "solo";
}

export function buildWebtoonProcessCsv(
  activeModel: WebtoonProductionModelId,
  activeView: ProcessGuideView,
): string {
  const header = [
    "구분",
    "운영모델",
    "현재보기",
    "순서",
    "단계명",
    "게이트또는담당",
    "핵심산출물",
  ];
  const lifecycleRows = WEBTOON_LIFECYCLE_PHASES.map((phase) => [
    "생애주기",
    activeModel,
    activeView,
    phase.order,
    phase.title,
    phase.gate,
    phase.outputs.join(" / "),
  ]);
  const episodeRows = WEBTOON_EPISODE_PIPELINE.map((stage) => [
    "회차파이프라인",
    activeModel,
    activeView,
    stage.order,
    stage.title,
    stage.lock ?? stage.owner,
    stage.output,
  ]);
  const lines = [header, ...lifecycleRows, ...episodeRows].map((cols) =>
    cols.map(escapeWebtoonProcessCsvCell).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadWebtoonProcessCsv(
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
