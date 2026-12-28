// 연속성 점검·제작 인사이트·게시 패키지 계산. 세 창 중 하나를 열 때만
// studio-host-publish-continuity-runtime-loader.ts 의 import() 로 불러온다.
import { studioPageCanvasWidth } from "../canvas/studio-page-canvas-size";
import { resolveAttributedStageLayerModels } from "../contracts/studio-bg3d-lt-layer-element";
import { attributedStageModelsForElement, stageModelCreditLine } from "../contracts/studio-stage-render-credit";
import type { StudioCharacterBible } from "../studio-character-bible";
import type { StudioCommentThread } from "../review/comments";
import {
  lintStudioContinuity,
  type StudioContinuityIssue,
} from "../project/continuity";
import type { PageState } from "../project/page-state";
import {
  createStudioCommunityAssetCredit,
  formatStudioCommunityAssetCredit,
} from "../workspace/community-asset-license";
import {
  computeStudioProductionInsights,
  type StudioProductionInsights,
} from "../workspace/production-insights";
import { buildStudioProductionInsightsInput } from "../workspace/production-projection";
import type { StudioPublishComplianceResult } from "../publishing/publish-compliance";
import {
  getStudioPublishPlatformPreset,
  planStudioPublishCanvasSlices,
  planStudioPublishPackage,
  type StudioPublishPackagePlan,
  type StudioPublishPackageSettings,
} from "../studio-publish-package";
import {
  validateStudioPublishPreflight,
  type StudioPublishPreflightInput,
  type StudioPublishProfile,
} from "../studio-publish-preflight";
import type { StudioContinuitySceneEntry } from "./studio-host-publish-continuity-helpers";

export function collectStudioPublishPackageCreditsText(
  manualCredits: string,
  pages: readonly PageState[],
): string {
  const credits = new Map<string, string>();
  if (manualCredits.trim()) credits.set("manual", manualCredits.trim());
  for (const page of pages) {
    for (const element of page.elements) {
      if (element.type !== "image") continue;
      if (element.stockImageCredit) {
        const credit = element.stockImageCredit;
        credits.set(
          `stock:${credit.unsplashPhotoPageUrl}`,
          `${credit.photographerName} · ${credit.photographerProfileUrl} · ${credit.unsplashPhotoPageUrl}`,
        );
      }
      const community = element.communityAssetCredit;
      if (!element.bg3dScene && !community) continue;
      // 주선에는 원본 장면이, 보조 레이어에는 묶음 귀속문이 남는다. 첨부 ID는 장면마다 달라질 수 있다.
      const models = attributedStageModelsForElement(element);
      for (const model of models) {
        const key = `stage:${model.sha256}`;
        if (!credits.has(key)) credits.set(key, stageModelCreditLine(model));
      }
      if (community && (!models.length || !resolveAttributedStageLayerModels(community, element.bg3dLtBundleId))) {
        const line = formatStudioCommunityAssetCredit(community);
        if (line) credits.set(`community:${community.assetId}`, line);
      }
      if (element.bg3dScene) {
        const prov = element.bg3dScene.marketplaceProvenance;
        if (
          prov
          && !element.vrmScene
          && !element.bg3dScene.pinnedVersionedCut?.source?.linkedVrm
        ) {
          const credit = createStudioCommunityAssetCredit({
            assetId: `market-3d:${prov.recordId}`,
            assetVersion: prov.resourceVersion,
            authorName: prov.publisherName,
            license: prov.license,
            attributionText: prov.attributionText || prov.publisherName,
            containsAi: false,
          });
          const line = credit ? formatStudioCommunityAssetCredit(credit) : null;
          if (line) credits.set(`bg3d-market:${prov.recordId}`, line);
        }
        if (Array.isArray(element.bg3dScene.attachments)) {
          for (const attachment of element.bg3dScene.attachments) {
            const attribution = attachment.rights?.attribution?.trim();
            if (!attribution || models.some(model => model.sha256 === attachment.hash
              && model.provenance.attribution === attribution)) continue;
            const license = attachment.rights?.licenseName?.trim();
            const line = license ? `${attribution} · ${license}` : attribution;
            credits.set(`bg3d:${attachment.id || attribution}`, line);
          }
        }
      }
    }
  }
  return [...credits.values()].join("\n");
}

export function deriveStudioContinuityIssues(
  active: boolean,
  characters: StudioCharacterBible["characters"],
  continuityScenes: readonly StudioContinuitySceneEntry[],
): StudioContinuityIssue[] {
  if (!active) return [];
  return lintStudioContinuity({
    characters: characters.map((character) => ({
      name: character.name,
      appearance: character.appearance,
      voice: character.voice,
      goal: character.goal,
    })),
    beats: continuityScenes.map((scene) => scene.beat),
  });
}

export interface BuildStudioPublishPackagePlanInput {
  readonly open: boolean;
  readonly pages: readonly PageState[];
  readonly canvasWidth: number;
  readonly currentPageId: string;
  readonly title: string;
  readonly episodeTitle: string;
  readonly settings: StudioPublishPackageSettings;
  readonly getCreditsText: () => string;
}

export function buildStudioPublishPackagePlan(
  input: BuildStudioPublishPackagePlanInput,
): StudioPublishPackagePlan | null {
  if (!input.open) return null;
  const canvases = input.pages.map((page) => ({
    id: page.id,
    width: studioPageCanvasWidth(page),
    height: page.canvasH,
  }));
  const slices = planStudioPublishCanvasSlices({
    destination: input.settings.destination,
    seriesTitle: input.title,
    canvases,
    format: input.settings.outputFormat,
  });
  const preset = getStudioPublishPlatformPreset(input.settings.destination);
  const thumbnails = preset.thumbnails
    .filter((thumbnail) =>
      input.settings.requestedThumbnailSlots.includes(thumbnail.slot),
    )
    .map((thumbnail) => ({
      id: `planned-thumbnail-${thumbnail.slot}`,
      sourceCanvasId: input.currentPageId,
      slot: thumbnail.slot,
      mimeType: thumbnail.allowedMimeTypes[0],
      width: thumbnail.width,
      height: thumbnail.height,
    }));
  return planStudioPublishPackage({
    settings: input.settings,
    seriesTitle: input.title,
    episodeTitle: input.episodeTitle,
    canvases,
    episodeImages: slices.map((slice, index) => ({
      id: `planned-episode-image-${index + 1}`,
      sourceCanvasId: slice.sourceCanvasId,
      mimeType: slice.mimeType,
      width: slice.output.width,
      height: slice.output.height,
      fileName: slice.fileName,
    })),
    thumbnails,
    creditsText: input.getCreditsText(),
  });
}

export interface DeriveStudioProductionInsightsInput {
  readonly open: boolean;
  readonly pages: readonly PageState[];
  readonly publishProfile: StudioPublishProfile;
  readonly continuityIssues: readonly StudioContinuityIssue[];
  readonly publishComplianceResult: StudioPublishComplianceResult;
  readonly commentThreads: readonly StudioCommentThread[];
  readonly buildPreflightInput: () => StudioPublishPreflightInput;
}

export function deriveStudioProductionInsightsResult(
  input: DeriveStudioProductionInsightsInput,
): StudioProductionInsights | null {
  if (!input.open) return null;
  const productionPreflightResult = validateStudioPublishPreflight(
    input.buildPreflightInput(),
    input.publishProfile,
  );
  return computeStudioProductionInsights(
    buildStudioProductionInsightsInput(input.pages, [
      ...input.continuityIssues.map((issue) => ({ severity: issue.severity, resolved: false })),
      ...productionPreflightResult.issues
        .filter((issue) => issue.code !== "EDITORIAL_COMMENTS_OPEN")
        .map((issue) => ({
          severity: issue.severity,
          resolved: false,
        })),
      ...input.publishComplianceResult.issues.map((issue) => ({
        severity: issue.severity,
        resolved: false,
      })),
      ...input.commentThreads.map((thread) => ({
        severity: "warning" as const,
        resolved: thread.resolved,
      })),
    ]),
  );
}
