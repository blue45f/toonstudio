/**
 * 소재 라이선스 배지와 사용 추적, 팀 공유 소재함 판정(M10).
 * 권리 매니페스트 값만으로 판정한다. 미확인은 허용으로 바꾸지 않는다.
 */
import type { StudioAssetRightsManifestAsset } from "./asset-rights-manifest";

export type AssetLicenseBadgeTone = "ok" | "warn" | "bad";
export interface AssetLicenseBadge {
  readonly labelKo: string;
  readonly tone: AssetLicenseBadgeTone;
  readonly detailKo: string;
}

export function assetLicenseBadge(asset: StudioAssetRightsManifestAsset): AssetLicenseBadge {
  if (asset.commercialUse === "prohibited") {
    return { labelKo: "상업 사용 금지", tone: "bad", detailKo: "상업 출고에 쓰면 안 돼요." };
  }
  if (asset.commercialUse === "unknown" || asset.license.id === "unknown") {
    return { labelKo: "라이선스 미확인", tone: "warn", detailKo: "권리를 확인하기 전에는 출고에 넣지 마세요." };
  }
  if (asset.attribution.requirement === "required") {
    return { labelKo: "상업 가능 · 출처 표시", tone: "ok", detailKo: asset.attribution.text || "출처 표시 문구가 필요해요." };
  }
  if (asset.attribution.requirement === "unknown") {
    return { labelKo: "상업 가능 · 표시 여부 미확인", tone: "warn", detailKo: "출처 표시가 필요한지 확인해요." };
  }
  return { labelKo: "상업 가능", tone: "ok", detailKo: asset.license.label || asset.license.id };
}

export interface AssetUsageSummary {
  readonly totalPlaces: number;
  readonly pageCount: number;
  readonly workWideCount: number;
  readonly labelKo: string;
}

/** 사용 위치는 페이지 단위까지만 기록돼 있어 회차로 바꿔 말하지 않는다. */
export function summarizeAssetUsage(asset: StudioAssetRightsManifestAsset): AssetUsageSummary {
  const pages = new Set(asset.usages.map((usage) => usage.pageId).filter(Boolean));
  const workWideCount = asset.usages.filter((usage) => !usage.pageId).length;
  return {
    totalPlaces: asset.usages.length,
    pageCount: pages.size,
    workWideCount,
    labelKo: asset.usages.length === 0
      ? "사용 위치 없음"
      : `${pages.size}개 페이지 · ${asset.usages.length}곳${workWideCount ? ` · 작품 전체 ${workWideCount}곳` : ""}`,
  };
}

export type TeamShelfState = "shareable" | "needs-confirmation" | "not-shareable";
export function teamShelfState(asset: StudioAssetRightsManifestAsset): {
  readonly state: TeamShelfState;
  readonly labelKo: string;
} {
  if (asset.redistribution === "prohibited") {
    return { state: "not-shareable", labelKo: "팀 공유 소재함에 넣을 수 없어요" };
  }
  if (asset.redistribution === "unknown" || asset.commercialUse === "unknown") {
    return { state: "needs-confirmation", labelKo: "팀 공유 전 권리 확인 필요" };
  }
  return { state: "shareable", labelKo: "팀 공유 소재함에 넣을 수 있어요" };
}
