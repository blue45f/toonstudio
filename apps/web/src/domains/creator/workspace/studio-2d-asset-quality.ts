import legacyManifest from "./studio-2d-asset-manifest.json";
import cc0Manifest from "./studio-2d-cc0-scene-manifest.json";
import { GENERATED_GPT25_ASSET_METADATA } from "./studio-2d-generated-backgrounds";
import { STUDIO_ILLUSTRATION_BACKGROUND_METADATA } from "../catalog/studio-illustration-pack";
import { STUDIO_BUNDLE_BACKGROUND_METADATA } from "../catalog/studio-bundle-backgrounds";

import type { StudioBundleSourceCredit } from "@toonstudio/contracts/studio-bundle-source-credit";

export interface Studio2dScene {
  readonly id: string;
  readonly label: string;
  readonly genre: string;
  readonly imgSrc?: string;
  readonly svg?: string;
  readonly width?: number;
  readonly height?: number;
  readonly bundleSourceCredit?: StudioBundleSourceCredit;
}

export interface Studio2dAssetMetadata {
  readonly id: string;
  readonly title: string;
  readonly src: string;
  readonly width: number;
  readonly height: number;
  readonly bytes: number;
  readonly sha256: string;
  readonly tags: readonly string[];
  readonly environment: "실내" | "실외";
  readonly timeOfDay: "낮" | "노을" | "밤";
  readonly containsPeople: boolean;
  readonly containsText: boolean;
  readonly recommended: boolean;
  readonly review: {
    readonly method: "full-image" | "contact-sheet";
    readonly status: "usable" | "small-panel-only";
    readonly reviewedAt: string;
    readonly notes: readonly string[];
  };
  readonly provenance: {
    readonly kind: "legacy-catalog" | "poly-haven-cc0" | "gpt-image-2.5" | "built-in-image-gen" | "creator-bundle-cc0";
    readonly licenseStatus: "unverified" | "cc0-verified" | "first-party-generated";
    readonly aiLabelInCatalog?: boolean;
    readonly licenseId?: string;
    readonly provider?: string;
    readonly sourceUrl?: string;
    readonly checkedOn?: string;
    readonly model?: string;
    readonly modelVersionVerified?: boolean;
    readonly promptHash?: string;
    readonly recipeId?: string;
    readonly generatedAt?: string;
  };
  readonly rightsReview?: {
    readonly status: "unverified" | "verified";
    readonly action: "verify-or-replace" | "none";
    readonly checkedOn: string | null;
    readonly note: string;
  };
  readonly mediaType: "image/jpeg" | "image/png" | "image/webp";
  readonly legacySrc: string | null;
  readonly label?: string;
  readonly genre?: string;
  readonly sourceManifest?: string;
  readonly style?: "photographic-reference" | "webtoon-illustration" | "stylized-low-poly";
}
export type Studio2dOrientation = "all" | "landscape" | "portrait" | "square";
export type Studio2dQualityFilter = "all" | "recommended" | "rights-verified" | "large" | "raster" | "vector";
export type Studio2dSort = "recommended" | "resolution" | "name";
export type Studio2dEnvironment = "all" | "실내" | "실외";
export type Studio2dTimeOfDay = "all" | "낮" | "노을" | "밤";

export interface Studio2dFilters {
  readonly query?: string;
  readonly genre?: string;
  readonly quality?: Studio2dQualityFilter;
  readonly orientation?: Studio2dOrientation;
  readonly emptySceneOnly?: boolean;
  readonly environment?: Studio2dEnvironment;
  readonly timeOfDay?: Studio2dTimeOfDay;
  readonly textFreeOnly?: boolean;
  readonly sort?: Studio2dSort;
}

const GENERATED_GPT25_IDS = new Set(GENERATED_GPT25_ASSET_METADATA.map((asset) => asset.id));

export const STUDIO_2D_ASSET_METADATA: readonly Studio2dAssetMetadata[] = Object.freeze([
  ...legacyManifest.assets.filter((asset) => !GENERATED_GPT25_IDS.has(asset.id)),
  ...cc0Manifest.assets,
  ...GENERATED_GPT25_ASSET_METADATA,
  ...STUDIO_ILLUSTRATION_BACKGROUND_METADATA,
  ...STUDIO_BUNDLE_BACKGROUND_METADATA,
] as unknown as Studio2dAssetMetadata[]);
const byId = new Map(STUDIO_2D_ASSET_METADATA.map((asset) => [asset.id, asset]));

/** An ID alone is insufficient: replacing the source must invalidate the old metadata. */
export function getStudio2dAssetMetadata(scene: Studio2dScene): Studio2dAssetMetadata | undefined {
  const asset = byId.get(scene.id);
  return asset && (asset.src === scene.imgSrc || asset.legacySrc === scene.imgSrc) ? asset : undefined;
}

export function isLargeStudio2dAsset(asset: Pick<Studio2dAssetMetadata, "width" | "height">): boolean {
  return Number.isInteger(asset.width) && Number.isInteger(asset.height)
    && Math.min(asset.width, asset.height) >= 900
    && Math.max(asset.width, asset.height) >= 1024;
}

export function isRecommendedStudio2dScene(scene: Studio2dScene): boolean {
  const asset = getStudio2dAssetMetadata(scene);
  return !!asset && asset.recommended && asset.review.status === "usable"
    && asset.review.method === "full-image" && isLargeStudio2dAsset(asset);
}

/** 권리 원장에서 확인이 끝난 배경인지. 원장이 없으면 확인된 것으로 보지 않는다. */
export function isRightsVerifiedStudio2dScene(scene: Studio2dScene): boolean {
  const asset = getStudio2dAssetMetadata(scene);
  return !!asset && asset.provenance.licenseStatus !== "unverified";
}

export function isRightsUnverifiedStudio2dScene(scene: Studio2dScene): boolean {
  return getStudio2dAssetMetadata(scene)?.provenance.licenseStatus === "unverified";
}

/**
 * 추천 노출 기준. 시각 검수를 통과해도 권리 미검증 배경은 추천하지 않는다.
 * 원본과 기존 문서 해석은 유지하고, 검증 또는 교체 전까지 추천에서만 제외한다.
 */
export function isFeaturedStudio2dScene(scene: Studio2dScene): boolean {
  return isRecommendedStudio2dScene(scene) && isRightsVerifiedStudio2dScene(scene);
}

export function studio2dRightsLabelKo(scene: Studio2dScene): string | null {
  const asset = getStudio2dAssetMetadata(scene);
  if (!asset) return null;
  if (asset.provenance.licenseStatus === "cc0-verified") return "CC0";
  if (asset.provenance.licenseStatus === "first-party-generated") return "Studio 생성";
  return "권리 미확인";
}

/** 권리 미검증 배경 목록(원장 기준). 검증·교체 작업의 대상이다. */
export const RIGHTS_UNVERIFIED_STUDIO_2D_ASSETS: readonly Studio2dAssetMetadata[] =
  Object.freeze(STUDIO_2D_ASSET_METADATA.filter(
    (asset) => asset.provenance.licenseStatus === "unverified",
  ));

/**
 * 권리 미검증 배경을 대신할 권리 확인된 배경을 찾는다.
 * 같은 실내외·시간대를 먼저 보고, 없으면 추천 가능한 확인된 배경 중 가장 큰 원본을 고른다.
 */
export function findVerifiedStudio2dReplacement<T extends Studio2dScene>(
  scene: Studio2dScene,
  candidates: readonly T[],
): T | null {
  const asset = getStudio2dAssetMetadata(scene);
  if (!asset || asset.provenance.licenseStatus !== "unverified") return null;
  const verified = candidates.filter(
    (candidate) => candidate.id !== scene.id && isFeaturedStudio2dScene(candidate),
  );
  const sameSetting = verified.filter((candidate) => {
    const meta = getStudio2dAssetMetadata(candidate);
    return meta?.environment === asset.environment && meta?.timeOfDay === asset.timeOfDay;
  });
  const pool = sameSetting.length > 0 ? sameSetting : verified;
  return [...pool].sort((a, b) => {
    const metaA = getStudio2dAssetMetadata(a);
    const metaB = getStudio2dAssetMetadata(b);
    return (metaB ? metaB.width * metaB.height : 0) - (metaA ? metaA.width * metaA.height : 0);
  })[0] ?? null;
}

export function studio2dOrientation(width: number, height: number): Exclude<Studio2dOrientation, "all"> {
  if (width === height) return "square";
  return width > height ? "landscape" : "portrait";
}

export function studio2dDisplayName(scene: Studio2dScene): string {
  return getStudio2dAssetMetadata(scene)?.title ?? scene.label;
}

export function studio2dResolutionLabel(scene: Studio2dScene): string {
  const asset = getStudio2dAssetMetadata(scene);
  if (asset) return `${asset.width} × ${asset.height}px`;
  return scene.imgSrc ? "원본 정보 미확인" : "벡터 · 크기 조절 가능";
}

const normalize = (value: string) => value.normalize("NFKC").trim().toLocaleLowerCase("ko-KR");

/** AND-search across name, original label, normalized genre, environment, and tags. */
export function filterStudio2dScenes<T extends Studio2dScene>(
  groups: readonly { readonly genre: string; readonly scenes: readonly T[] }[],
  filters: Studio2dFilters = {},
): T[] {
  const seen = new Set<string>();
  const tokens = normalize(filters.query ?? "").split(/\s+/u).filter(Boolean);
  const result: T[] = [];
  for (const group of groups) {
    if (filters.genre && filters.genre !== "all" && filters.genre !== group.genre) continue;
    for (const scene of group.scenes) {
      if (seen.has(scene.id)) continue;
      seen.add(scene.id);
      const asset = getStudio2dAssetMetadata(scene);
      if (filters.quality === "recommended" && !isFeaturedStudio2dScene(scene)) continue;
      if (filters.quality === "rights-verified" && !isRightsVerifiedStudio2dScene(scene)) continue;
      if (filters.quality === "large" && (!asset || !isLargeStudio2dAsset(asset))) continue;
      if (filters.quality === "raster" && !scene.imgSrc) continue;
      if (filters.quality === "vector" && (scene.imgSrc || !scene.svg)) continue;
      // Unknown content is not silently admitted as an empty/person-free scene.
      if (filters.emptySceneOnly && (!asset || asset.containsPeople !== false)) continue;
      // Descriptive filters require matching, reviewed source metadata. Unknown is not false.
      if (filters.textFreeOnly && (!asset || asset.containsText !== false)) continue;
      if (filters.environment && filters.environment !== "all" && asset?.environment !== filters.environment) continue;
      if (filters.timeOfDay && filters.timeOfDay !== "all" && asset?.timeOfDay !== filters.timeOfDay) continue;
      if (filters.orientation && filters.orientation !== "all") {
        if (!asset || studio2dOrientation(asset.width, asset.height) !== filters.orientation) continue;
      }
      const haystack = normalize([
        scene.label, scene.genre, group.genre, asset?.title,
        asset?.environment, asset?.timeOfDay, ...(asset?.tags ?? []),
      ].filter(Boolean).join(" "));
      if (!tokens.every((token) => haystack.includes(token))) continue;
      result.push(scene);
    }
  }
  const pixels = (scene: T) => {
    const asset = getStudio2dAssetMetadata(scene);
    return asset ? asset.width * asset.height : 0;
  };
  return result.sort((a, b) => {
    if (filters.sort === "name") return studio2dDisplayName(a).localeCompare(studio2dDisplayName(b), "ko");
    if (filters.sort === "resolution") return pixels(b) - pixels(a);
    return Number(isFeaturedStudio2dScene(b)) - Number(isFeaturedStudio2dScene(a))
      || pixels(b) - pixels(a);
  });
}
