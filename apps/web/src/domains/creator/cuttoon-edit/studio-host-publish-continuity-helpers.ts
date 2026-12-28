import {
  filterAssetsByLabel,
  filterBgSceneSections,
} from "../studio-assets";
import { resolveAttributedStageLayerModels } from "../contracts/studio-bg3d-lt-layer-element";
import { attributedStageModelsForElement, stageModelCreditLine } from "../contracts/studio-stage-render-credit";
import {
  createStudioCommunityAssetCredit,
  formatStudioCommunityAssetCredit,
} from "../workspace/community-asset-license";
// 연속성 린트·게시 패키지·제작 인사이트 계산은 studio-host-publish-continuity-runtime.ts 가 맡는다.
// 장면 타입만 쓰므로 import type 으로 두어 연속성 모듈을 첫 청크에 끌어오지 않는다.
import type { StudioStoryBeat } from "../project/continuity";
import type { FrameEl } from "../studio-element-model";
import { pageDisplayName } from "../studio-page-meta";
import type { PageState } from "../project/page-state";
import { EMPTY_STUDIO_OPTIONAL_ASSETS } from "../project/page-editor-ui-contracts";
import type {
  FxPickerSection,
  StudioOptionalAssetPacks,
} from "../StudioToolBeltContent";

export interface StudioContinuitySceneEntry {
  readonly id: string;
  readonly frameId: string;
  readonly pageId: string;
  readonly label: string;
  readonly beat: StudioStoryBeat;
}

export interface StudioProductionBibleAssetOption {
  readonly id: string;
  readonly label: `${string} · ${string}`;
}

export function deriveStudioContinuityScenes(
  active: boolean,
  pages: readonly PageState[],
): StudioContinuitySceneEntry[] {
  if (!active) return [];
  return pages.flatMap((page, pageIndex) =>
    page.elements
      .filter((element): element is FrameEl => element.type === "frame" && !!element.storyBeat)
      .sort((a, b) => a.y - b.y || a.x - b.x)
      .map((frame, sceneIndex) => ({
        id: frame.id,
        frameId: frame.id,
        pageId: page.id,
        label: `${pageDisplayName(page, pageIndex)} · 장면 ${sceneIndex + 1}${
          frame.storyBeat?.summary ? ` — ${frame.storyBeat.summary.slice(0, 48)}` : ""
        }`,
        beat: {
          sceneId: frame.id,
          ...(frame.storyBeat?.continuity ?? {}),
        } satisfies StudioStoryBeat,
      })),
  );
}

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

export function deriveStudioProductionBibleAssetOptions(
  open: boolean,
  pages: readonly PageState[],
): StudioProductionBibleAssetOption[] {
  if (!open) return [];
  return Array.from(
    new Map(
      pages.flatMap((page, pageIndex) =>
        page.elements.flatMap((element) => {
          if (element.type !== "image") return [];
          const id =
            element.communityAssetCredit?.assetId
            ?? element.builtinRasterAssetId
            ?? element.id;
          return [[
            id,
            {
              id,
              label: `${pageDisplayName(page, pageIndex)} · ${element.name?.trim() || id}`,
            },
          ] as const];
        }),
      ),
    ).values(),
  );
}

export interface StudioFxPickerResultCounts {
  readonly fxMenuOpen: boolean;
  readonly sectionVisible: (section: Exclude<FxPickerSection, "all">) => boolean;
  readonly rasterCount: number;
  readonly sfxCount: number;
  readonly emojiCount: number;
  readonly comicCount: number;
  readonly creatureCount: number;
  readonly propCount: number;
  readonly linePresetCount: number;
  readonly overlayCount: number;
}

export function hasStudioFxPickerResults(input: StudioFxPickerResultCounts): boolean {
  return (
    input.fxMenuOpen && (
      (input.sectionVisible("raster") && input.rasterCount > 0) ||
      (input.sectionVisible("sfx") && input.sfxCount > 0) ||
      (input.sectionVisible("emoji") && input.emojiCount > 0) ||
      (input.sectionVisible("comic") && input.comicCount > 0) ||
      (input.sectionVisible("creature") && input.creatureCount > 0) ||
      (input.sectionVisible("prop") && input.propCount > 0) ||
      (input.sectionVisible("lines") && input.linePresetCount > 0) ||
      (input.sectionVisible("overlay") && input.overlayCount > 0)
    )
  );
}

export function filterStudioBgSceneCatalogSections(
  bgSceneMenuOpen: boolean,
  bgSceneGenreFilter: string,
  bgSceneSections: StudioOptionalAssetPacks["bgSceneSections"],
  bgSceneGenreGroups: StudioOptionalAssetPacks["bgSceneGenreGroups"],
  bgSceneSearchQuery: string,
): StudioOptionalAssetPacks["bgSceneSections"] {
  if (!bgSceneMenuOpen) return EMPTY_STUDIO_OPTIONAL_ASSETS.bgSceneSections;
  return filterBgSceneSections(
    bgSceneGenreFilter === "all"
      ? bgSceneSections
      : bgSceneGenreGroups.filter((group) => group.genre === bgSceneGenreFilter),
    bgSceneSearchQuery,
  );
}

export function filterStudioEmeresCatalogSections(
  emeresMenuOpen: boolean,
  emeresSections: StudioOptionalAssetPacks["emeresSections"],
  emeresCategoryFilter: string,
  emeresSearchQuery: string,
): StudioOptionalAssetPacks["emeresSections"] {
  if (!emeresMenuOpen) return EMPTY_STUDIO_OPTIONAL_ASSETS.emeresSections;
  return emeresSections
    .filter((section) => emeresCategoryFilter === "all" || section.category === emeresCategoryFilter)
    .map((section) => ({
      ...section,
      templates: filterAssetsByLabel(section.templates, emeresSearchQuery),
    }))
    .filter((section) => section.templates.length > 0);
}
