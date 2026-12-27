// 연속성 점검·제작 인사이트·게시 패키지 계산. 세 창 중 하나를 열 때만
// studio-host-publish-continuity-runtime-loader.ts 의 import() 로 불러온다.
import { studioPageCanvasWidth } from "../canvas/studio-page-canvas-size";
import type { StudioCharacterBible } from "../studio-character-bible";
import type { StudioCommentThread } from "../review/comments";
import {
  lintStudioContinuity,
  type StudioContinuityIssue,
} from "../project/continuity";
import type { PageState } from "../project/page-state";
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
