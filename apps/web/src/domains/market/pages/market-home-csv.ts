import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";
import type { MarketEcosystemPresetId } from "@/shared/navigation/webtoon-platform-router-ux-model";

export type MarketRightsFilterId =
  | "all"
  | "free-cc0"
  | "commercial"
  | "no-ai"
  | "team-ready";

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeMarketHomeCsvCell(
  raw: string | number | boolean | null | undefined,
): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parseMarketHomePresetParam(
  raw: string | null,
): MarketEcosystemPresetId | null {
  if (
    raw === "all" ||
    raw === "brush-2d" ||
    raw === "bg-3d" ||
    raw === "char-pose-3d" ||
    raw === "tone-sfx" ||
    raw === "free-point"
  ) {
    return raw;
  }
  return null;
}

export function parseMarketHomeRightsParam(
  raw: string | null,
): MarketRightsFilterId | null {
  if (
    raw === "all" ||
    raw === "free-cc0" ||
    raw === "commercial" ||
    raw === "no-ai" ||
    raw === "team-ready"
  ) {
    return raw;
  }
  return null;
}

export function buildMarketHomeShareSearch(
  currentSearch: string,
  presetId: MarketEcosystemPresetId,
  rightsId: MarketRightsFilterId,
): string {
  const params = new URLSearchParams(currentSearch);
  if (presetId === "all") params.delete("preset");
  else params.set("preset", presetId);
  if (rightsId === "all") params.delete("rights");
  else params.set("rights", rightsId);
  // 전체 목록을 공유할 때도 받는 사람의 저장된 추천 목표가 다시 적용되지 않게 한다.
  if (presetId === "all" && rightsId === "all") {
    params.set("preset", "all");
    params.set("rights", "all");
  }
  const query = params.toString();
  return query ? `?${query}` : "";
}

export function buildMarketHomeFeedCsv(
  items: readonly CreatorMarketplaceResourceRecord[],
  presetId: MarketEcosystemPresetId,
  rightsId: MarketRightsFilterId,
  isKo: boolean,
): string {
  const header = isKo
    ? ["소재ID", "소재명", "종류", "배포자", "사용권", "AI포함", "프리셋필터", "권리필터"]
    : [
        "Resource ID",
        "Name",
        "Kind",
        "Publisher",
        "License",
        "AI Included",
        "Preset Filter",
        "Rights Filter",
      ];

  const rows = items.map((item) => [
    item.id,
    item.name ?? item.id,
    item.kind ?? "",
    item.publisher?.name ?? "",
    item.license ?? "",
    item.containsAi === false ? "No-AI" : item.containsAi === true ? "AI" : "",
    presetId,
    rightsId,
  ]);

  const lines = [header, ...rows].map((cols) =>
    cols.map(escapeMarketHomeCsvCell).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadMarketHomeCsv(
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
