import {
  isStudioProceduralSvgReference,
  parseStudioProceduralSvgRenderUri,
  parseStudioProceduralSvgSource,
} from "@toonstudio/contracts/studio-procedural-svg";

import { panelImportRightsAssetId, parsePanelImportRights } from "../panel-detect/panel-import-rights";
import { requireStudioBundleSourceCredit, studioBundleCreditMatchesSource } from "../catalog/studio-bundle-source-credit";
import { resolveStageRenderSources } from "../contracts/studio-stage-render-credit";
import type { LicensedStageModel } from "../contracts/studio-stage-licensed-models";
import { resolveVerifiedBg3dSceneRights } from "../contracts/studio-bg3d-lt-layer-element";
import type { AttributedStageModel } from "../contracts/studio-bg3d-attributed-props";
import { isToonStudioStandardLicenseId } from "./asset-rights-license-policy";

import type { StudioAssetRightsUsageInput } from "./asset-rights-manifest";
import type { El } from "../studio-element-model";

const LT_BUNDLE_PROPS = ["bg3dLtBundleReference", "bg3dLtLicensedModelHashes", "bg3dLtBundleId", "bg3dLtRole", "bg3dLtRenderMode"] as const;

/** 스튜디오 내부 절차형 벡터 요소(render/ URI 또는 검증된 proceduralSvg 원본)인지 판별한다. */
export function isVerifiedProceduralSvgImage(element: El): boolean {
  if (element.type !== "image" || element.bg3dScene || element.vrmScene || element.bundleSourceCredit) return false;
  if (LT_BUNDLE_PROPS.some((key) => Reflect.get(element, key) !== undefined)) return false;
  const src = typeof element.src === "string" ? element.src.trim() : "";
  if (parseStudioProceduralSvgRenderUri(src)) {
    return element.proceduralSvg === undefined || parseStudioProceduralSvgSource(element.proceduralSvg) !== null;
  }
  return isStudioProceduralSvgReference(
    { elementType: element.type, src, proceduralSvg: element.proceduralSvg },
    element.id,
  );
}

export interface StudioAssetRightsProjectionPage {
  readonly id: string;
  readonly elements: readonly El[];
}

type Placement = { readonly pageId: string; readonly elementId: string };

function unverifiedSceneUsage(placement: Placement): StudioAssetRightsUsageInput {
  return {
    ...placement,
    assetId: `3d:${placement.elementId}`,
    source: { kind: "3d-library", id: placement.elementId },
    licenseId: "unknown",
    commercialUse: "unknown",
    aiTraining: "unknown",
    redistribution: "unknown",
    scope: ["current-work", "commercial-publication"],
  };
}

function attributedModelUsages(placement: Placement, models: readonly AttributedStageModel[]): StudioAssetRightsUsageInput[] {
  return models.map(({ id, sha256, provenance }) => ({
    ...placement,
    assetId: id,
    assetVersion: sha256,
    source: { kind: "ai-generated", id },
    licenseId: "cc-by-4.0",
    licenseLabel: provenance.license,
    licenseUrl: provenance.licenseUrl,
    attributionRequired: true,
    attributionText: provenance.attribution,
    commercialUse: "allowed",
    aiTraining: "unknown",
    redistribution: "allowed",
    expiresAt: null,
    scope: ["current-work", "commercial-publication"],
  }));
}

function licensedModelUsages(placement: Placement, models: readonly LicensedStageModel[]): StudioAssetRightsUsageInput[] {
  return models.map(({ id, sha256, license }) => ({
    ...placement, assetId: id, assetVersion: sha256,
    source: { kind: "ai-generated", id },
    licenseId: "custom", licenseLabel: license, attributionRequired: false,
    commercialUse: "allowed", aiTraining: "prohibited", redistribution: "prohibited",
    expiresAt: null, scope: ["current-work", "commercial-publication"],
  }));
}

function imageUsage(
  pageId: string,
  element: Extract<El, { type: "image" }>
): StudioAssetRightsUsageInput | StudioAssetRightsUsageInput[] {
  const placement = { pageId, elementId: element.id };
  if (element.bundleSourceCredit !== undefined && studioBundleCreditMatchesSource(element.bundleSourceCredit, element.src, element.id)) {
    const credit = requireStudioBundleSourceCredit(element.bundleSourceCredit);
    return {
      ...placement, assetId: `bundle:${credit.assetId}`, assetVersion: credit.contentHash,
      source: { kind: "external", id: credit.sourceUrl },
      licenseId: credit.status === "public-domain" ? "cc0-1.0" : "custom",
      licenseLabel: credit.licenseName, licenseUrl: credit.licenseUrl,
      attributionRequired: credit.attributionRequired, attributionText: `${credit.provider} — ${credit.sourceUrl}`,
      commercialUse: credit.commercialUse, aiTraining: "unknown",
      redistribution: credit.status === "public-domain" ? "allowed" : "prohibited",
      expiresAt: null, scope: ["current-work", "commercial-publication"],
    };
  }
  const community = element.communityAssetCredit;
  if (community || element.bg3dScene || element.bg3dLtLicensedModelHashes !== undefined) {
    const sources = resolveStageRenderSources(element);
    if (sources === null) return unverifiedSceneUsage(placement);
    if (sources) return [
      ...attributedModelUsages(placement, sources.attributed),
      ...licensedModelUsages(placement, sources.licensed),
    ];
  }
  if (community) {
    return {
      ...placement,
      assetId: community.assetId,
      ...(community.assetVersion ? { assetVersion: community.assetVersion } : {}),
      source: { kind: "community", id: community.assetId },
      licenseId: community.licenseId,
      licenseLabel: community.licenseLabel,
      licenseUrl: community.licenseUrl,
      attributionRequired: community.attributionRequired,
      attributionText: community.attributionText || community.authorName,
      commercialUse: community.commercialUse,
      aiTraining: "unknown",
      redistribution: isToonStudioStandardLicenseId(community.licenseId) ? "prohibited" : "allowed",
      expiresAt: null,
      scope: ["current-work", "commercial-publication"],
    };
  }
  if (element.builtinRasterAssetId) {
    return {
      ...placement,
      assetId: element.builtinRasterAssetId,
      assetVersion: "1.0.0",
      source: { kind: "builtin", id: element.builtinRasterAssetId },
      licenseId: "toonspectrum-standard",
      attributionRequired: false,
      commercialUse: true,
      aiTraining: "unknown",
      redistribution: "prohibited",
      expiresAt: null,
      scope: ["current-work", "commercial-publication"],
    };
  }
  const stock = element.stockImageCredit;
  if (stock) {
    return {
      ...placement,
      assetId: `unsplash:${stock.unsplashPhotoPageUrl}`,
      source: { kind: "external", id: stock.unsplashPhotoPageUrl },
      licenseId: "custom",
      licenseLabel: "Unsplash License",
      licenseUrl: "https://unsplash.com/license",
      attributionRequired: true,
      attributionText: `${stock.photographerName} · ${stock.photographerProfileUrl}`,
      commercialUse: "allowed",
      aiTraining: "unknown",
      redistribution: "prohibited",
      expiresAt: null,
      scope: ["current-work", "commercial-publication"],
    };
  }
  if (element.aiProvenance) {
    return {
      ...placement,
      assetId: `ai:${element.id}`,
      source: {
        kind: "ai-generated",
        id: `${element.aiProvenance.provider}:${element.aiProvenance.model}`,
      },
      licenseId: "unknown",
      commercialUse: "unknown",
      aiTraining: "unknown",
      redistribution: "unknown",
      scope: ["current-work", "commercial-publication"],
    };
  }
  if (element.bg3dScene || element.vrmScene) {
    const verifiedBg3d = resolveVerifiedBg3dSceneRights(element.bg3dScene, {
      hasVrmScene: Boolean(element.vrmScene),
    });
    if (verifiedBg3d) {
      return {
        ...placement,
        assetId: verifiedBg3d.assetId ?? `3d:${element.id}`,
        assetVersion: verifiedBg3d.assetVersion,
        source: { kind: "3d-library", id: verifiedBg3d.assetId ?? element.id },
        licenseId: verifiedBg3d.licenseId,
        licenseLabel: verifiedBg3d.licenseLabel,
        licenseUrl: verifiedBg3d.licenseUrl,
        attributionRequired: verifiedBg3d.attributionRequired,
        ...(verifiedBg3d.attributionText ? { attributionText: verifiedBg3d.attributionText } : {}),
        commercialUse: verifiedBg3d.commercialUse,
        aiTraining: "not-applicable",
        redistribution: verifiedBg3d.redistribution,
        expiresAt: null,
        scope: ["current-work", "commercial-publication"],
      };
    }
    return unverifiedSceneUsage(placement);
  }
  // 컷 자동 감지 가져오기: 사용자가 "권리를 가졌거나 이용 허락을 받은 원고"라고 확인한 기록이 있으면 사용권을
  // 알 수 없음(unknown)이 아니라 사용자 확인(custom)으로 올린다. 이 확인은 허락 범위(상업 게시 포함)·만료·AI 학습·재배포를
  // 알려 주지 않으므로 그 값은 unknown 으로, 사용 범위도 다른 분기와 같게 둔다 — 범위를 좁히면 상업 게시 허용 여부가 확인되지
  // 않았다는 오류(COMMERCIAL_USE_UNKNOWN)가 조용히 사라진다.
  const attested = parsePanelImportRights(element.sourceRights);
  if (attested) {
    return {
      ...placement,
      assetId: panelImportRightsAssetId(attested),
      assetVersion: `sha256:${attested.source.sha256}`,
      source: { kind: "local-upload", id: attested.source.sha256.slice(0, 24) },
      licenseId: "custom",
      licenseLabel: "사용자 확인: 직접 권리 보유 또는 이용 허락",
      commercialUse: "unknown",
      aiTraining: "unknown",
      redistribution: "unknown",
      scope: ["current-work", "commercial-publication"],
    };
  }
  if (isVerifiedProceduralSvgImage(element)) {
    return {
      ...placement,
      assetId: `local:${element.id}`,
      assetVersion: "1.0.0",
      source: { kind: "local-upload", id: element.id },
      licenseId: "creator-owned",
      licenseLabel: "직접 제작: 스튜디오 절차형 벡터",
      commercialUse: "allowed",
      aiTraining: "not-applicable",
      redistribution: "allowed",
      expiresAt: null,
      scope: ["current-work", "commercial-publication"],
    };
  }
  return {
    ...placement,
    assetId: `local:${element.id}`,
    source: { kind: "local-upload", id: element.id },
    licenseId: "unknown",
    commercialUse: "unknown",
    aiTraining: "unknown",
    redistribution: "unknown",
    scope: ["current-work", "commercial-publication"],
  };
}

/** 배치된 이미지와 사용 내역을 함께 전달해 서로 다른 컷의 키가 겹쳐도 원래 출처가 유지된다. */
export function* studioAssetRightsPlacements(
  pages: readonly StudioAssetRightsProjectionPage[],
) {
  for (const page of pages) {
    for (const element of page.elements) {
      if (element.type !== "image" && !(element.type === "frame" && element.bundleSourceCredit)) continue;
      const projected = imageUsage(page.id, element.type === "image"
        ? element : { ...element, type: "image", src: element.bg ?? "", rotation: 0 });
      for (const usage of Array.isArray(projected) ? projected : [projected]) yield { element, usage };
    }
  }
}

export function projectStudioAssetRightsUsages(
  pages: readonly StudioAssetRightsProjectionPage[],
): StudioAssetRightsUsageInput[] {
  return Array.from(studioAssetRightsPlacements(pages), ({ usage }) => usage);
}
