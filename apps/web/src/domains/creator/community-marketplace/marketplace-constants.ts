import {
  BadgeCheck,
  Box,
  Brush,
  Cuboid,
  Filter,
  LayoutTemplate,
  PackageCheck,
  Palette,
} from "lucide-react";

import type {
  CreatorMarketplaceCloudLibraryItem,
  CreatorMarketplaceCloudLibraryMembership,
} from "@/shared/lib/creator-marketplace-cloud-library-contract";
import { creatorMarketplaceStudioPackId } from "@/shared/lib/creator-marketplace-package-identity";
import type {
  CreatorMarketplaceResourceKind,
  CreatorMarketplaceResourceLicense,
  CreatorMarketplaceResourceRecord,
} from "@/shared/lib/creator-marketplace-resource-contract";
import { formatJosaTemplate, resolveJosa } from "@/shared/lib/resolve-josa";
import type { StudioMarketplaceImageAsset } from "../assets/marketplace-assets";
import type { StudioCommunityShareCandidateKind } from "../workspace/community-marketplace";
import type { StudioCommunityMarketplaceView } from "../workspace/community-marketplace-view";

export const STUDIO_MARKET_LIBRARY_EVENT = "toonspectrum:market:library-changed" as const;
export const STUDIO_COMMUNITY_PANEL_LIBRARY_EVENT_SOURCE = "studio-community-panel" as const;

const MARKET_RESOURCE_CACHE_PREFIXES = [
  "toonstudio.resource.authority.v2:",
  "toonstudio.resource.v1:",
] as const;

export function evictCachedMarketResource(id: string): void {
  if (typeof localStorage === "undefined") return;
  for (const prefix of MARKET_RESOURCE_CACHE_PREFIXES) {
    try {
      localStorage.removeItem(`${prefix}${id}`);
    } catch {
      // Ignore storage access errors in restricted environments.
    }
  }
}

export function dispatchStudioMarketLibraryChanged(userId: string | null): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(STUDIO_MARKET_LIBRARY_EVENT, {
    detail: {
      ...(userId ? { userId } : {}),
      source: STUDIO_COMMUNITY_PANEL_LIBRARY_EVENT_SOURCE,
    },
  }));
}

export function marketplaceImageAssetName(asset: StudioMarketplaceImageAsset): string {
  if ("name" in asset && typeof asset.name === "string") return asset.name;
  if ("title" in asset && typeof asset.title === "string") return asset.title;
  return asset.id;
}

export const FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-1 focus-visible:ring-offset-panel";
export const CONTROL =
  `min-h-11 rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg-2 transition-colors hover:border-line-strong hover:bg-raised ${FOCUS}`;
export const PRIMARY =
  `min-h-11 rounded-lg bg-accent px-3 text-xs font-bold text-on-accent transition-colors hover:bg-accent/90 disabled:cursor-not-allowed disabled:opacity-45 ${FOCUS}`;
export const MARKETPLACE_VIEW_ORDER = [
  "community",
  "library",
  "mine",
  "share",
] as const satisfies readonly StudioCommunityMarketplaceView[];

export function restoreButtonFocusIfUnclaimed(button: HTMLButtonElement | null): void {
  if (!button?.isConnected || button.disabled) return;
  const active = document.activeElement;
  if (active === button) return;
  if (
    active === null
    || active === document.body
    || active === document.documentElement
  ) {
    button.focus();
  }
}

export function hasExactCreatorMarketplacePublicEvidence(
  expected: CreatorMarketplaceResourceRecord,
  current: CreatorMarketplaceResourceRecord,
): boolean {
  return current.id === expected.id
    && current.schemaVersion === expected.schemaVersion
    && current.publisher.id === expected.publisher.id
    && current.packageId === expected.packageId
    && current.kind === expected.kind
    && current.resourceVersion === expected.resourceVersion
    && current.minimumStudioVersion === expected.minimumStudioVersion
    && current.manifestHash === expected.manifestHash
    && current.manifestByteSize === expected.manifestByteSize
    && creatorMarketplaceStudioPackId(current) === creatorMarketplaceStudioPackId(expected);
}

export type StudioCommunityT = (key: string, fallback?: string) => string;

export function localizeText(t: StudioCommunityT, fallback: string, key: string): string {
  const translated = t(key, fallback);
  return translated === key ? fallback : translated;
}

export function interpolateText(
  message: string,
  values?: Record<string, string | number>,
): string {
  if (!values) return resolveJosa(message);
  return formatJosaTemplate(message, /\{([^{}]+)\}/gu, (key) => Object.hasOwn(values, key) ? values[key] : undefined);
}

export function tText(
  t: StudioCommunityT,
  fallback: string,
  key: string,
  values?: Record<string, string | number>,
): string {
  return interpolateText(localizeText(t, fallback, key), values);
}

export function errorText(caught: unknown, fallback: string): string {
  return caught instanceof Error && caught.message
    ? caught.message
    : fallback;
}

export interface StudioCloudLibraryEntry {
  readonly item: CreatorMarketplaceCloudLibraryItem;
  readonly record: CreatorMarketplaceResourceRecord | null;
  readonly issue: string | null;
}

export interface LibraryFocusRestoreRequest {
  readonly itemId: string;
  readonly origin: HTMLButtonElement;
  readonly target: "action" | CreatorMarketplaceCloudLibraryMembership;
}

export const KIND_OPTIONS: readonly {
  id: CreatorMarketplaceResourceKind | "all";
  labelKey: string;
  labelFallback: string;
  Icon: typeof Brush;
}[] = [
  { id: "all", labelKey: "studio.community.kind.all", labelFallback: "전체", Icon: PackageCheck },
  { id: "asset", labelKey: "studio.community.kind.asset", labelFallback: "소재", Icon: BadgeCheck },
  { id: "brush", labelKey: "studio.community.kind.brush", labelFallback: "브러시", Icon: Brush },
  { id: "filter", labelKey: "studio.community.kind.filter", labelFallback: "필터", Icon: Filter },
  { id: "palette", labelKey: "studio.community.kind.palette", labelFallback: "팔레트", Icon: Palette },
  { id: "template", labelKey: "studio.community.kind.template", labelFallback: "템플릿", Icon: LayoutTemplate },
  { id: "3d-preset", labelKey: "studio.community.kind.threeDPreset", labelFallback: "3D 프리셋", Icon: Box },
  { id: "3d-asset", labelKey: "studio.community.kind.threeDAsset", labelFallback: "3D 소재", Icon: Cuboid },
];

export const KIND_LABEL: Readonly<Record<CreatorMarketplaceResourceKind, string>> = Object.freeze({
  asset: "studio.community.kind.asset",
  brush: "studio.community.kind.brush",
  filter: "studio.community.kind.filter",
  palette: "studio.community.kind.palette",
  template: "studio.community.kind.template",
  "3d-preset": "studio.community.kind.threeDPreset",
  "3d-asset": "studio.community.kind.threeDAsset",
});

export const KIND_LABEL_FALLBACK: Readonly<Record<CreatorMarketplaceResourceKind, string>> = Object.freeze({
  asset: "소재",
  brush: "브러시",
  filter: "필터",
  palette: "팔레트",
  template: "템플릿",
  "3d-preset": "3D",
  "3d-asset": "3D 소재",
});

export const LICENSE_LABEL: Readonly<Record<CreatorMarketplaceResourceLicense, string>> = Object.freeze({
  "toonstudio-standard": "studio.community.license.toonstudioStandard",
  "toonspectrum-standard": "studio.community.license.toonstudioStandard",
  "cc0-1.0": "studio.community.license.cc0",
  "cc-by-4.0": "studio.community.license.ccBy4",
  "cc-by-nc-4.0": "studio.community.license.ccByNc4",
});

export const LICENSE_LABEL_FALLBACK: Readonly<Record<CreatorMarketplaceResourceLicense, string>> = Object.freeze({
  "toonstudio-standard": "표준 · 파일 재배포 금지",
  "toonspectrum-standard": "표준 · 파일 재배포 금지",
  "cc0-1.0": "CC0 · 제한 없이 허용",
  "cc-by-4.0": "CC BY · 출처 표시",
  "cc-by-nc-4.0": "CC BY-NC · 비상업",
});

export const LICENSE_OPTIONS: readonly {
  value: CreatorMarketplaceResourceLicense;
  labelKey: string;
  labelFallback: string;
}[] = [
  { value: "toonstudio-standard", labelKey: "studio.community.license.toonstudioStandard", labelFallback: "표준 · 파일 재배포 금지" },
  { value: "cc0-1.0", labelKey: "studio.community.license.cc0", labelFallback: "CC0 · 제한 없이 허용" },
  { value: "cc-by-4.0", labelKey: "studio.community.license.ccBy4", labelFallback: "CC BY · 출처 표시" },
  { value: "cc-by-nc-4.0", labelKey: "studio.community.license.ccByNc4", labelFallback: "CC BY-NC · 비상업" },
];

export const SHARE_KIND_LABEL: Readonly<Record<StudioCommunityShareCandidateKind, string>> = Object.freeze({
  brush: "studio.community.kind.brush",
  filter: "studio.community.kind.filter",
  palette: "studio.community.kind.palette",
});

export const SHARE_KIND_LABEL_FALLBACK: Readonly<Record<StudioCommunityShareCandidateKind, string>> = Object.freeze({
  brush: "브러시",
  filter: "필터",
  palette: "팔레트",
});

export function nextMarketplaceTabView(
  currentView: StudioCommunityMarketplaceView,
  key: string,
): StudioCommunityMarketplaceView | null {
  const currentIndex = MARKETPLACE_VIEW_ORDER.indexOf(currentView);
  if (key === "ArrowRight") return MARKETPLACE_VIEW_ORDER[(currentIndex + 1) % MARKETPLACE_VIEW_ORDER.length];
  if (key === "ArrowLeft") return MARKETPLACE_VIEW_ORDER[(currentIndex - 1 + MARKETPLACE_VIEW_ORDER.length) % MARKETPLACE_VIEW_ORDER.length];
  if (key === "Home") return MARKETPLACE_VIEW_ORDER[0];
  if (key === "End") return MARKETPLACE_VIEW_ORDER[MARKETPLACE_VIEW_ORDER.length - 1];
  return null;
}
