import { lazyRetry } from "@/shared/lib/lazy-retry";
import { lazyPage } from "./lazy-page";
import { startStudioBg3dDirectEntryPreload } from "./studio-bg3d-direct-entry-preload";

/** Preload only the locale core required before an immersive Studio route mounts. */
function startStudioI18nCorePreload(): void {
  // Full-catalog compatibility API `loadStudioI18nDictionaries()` remains available for
  // explicit tooling. Route readiness intentionally starts only active-locale core strings.
  void import("@/domains/creator/localization/studio-i18n-priority-loader")
    .then(({ preloadStudioI18nCore }) => {
      void preloadStudioI18nCore().catch(() => undefined);
    })
    .catch(() => undefined);
}

export const StudioMusicPage = lazyPage(() => import("@/domains/creator/music/StudioMusicPage"), "StudioMusicPage");
export const CreateGalleryPage = lazyPage(() => import("@/domains/creator/CreateGalleryPage"), "CreateGalleryPage");
export const ShowcasePage = lazyPage(() => import("@/domains/creator/workspace/ShowcasePage"), "ShowcasePage");
export const CreateStartPage = lazyPage(() => import("@/domains/creator/CreateStartPage"), "CreateStartPage");
export const StudioPinnedReviewShowcasePage = lazyRetry(
  () => import("@/domains/creator/review/share/StudioPinnedReviewShowcasePage").then((module) => ({
    default: module.StudioPinnedReviewShowcasePage,
  })),
  "StudioPinnedReviewShowcasePage",
);
export const StudioPinnedReviewShowcaseDetailPage = lazyRetry(
  () => import("@/domains/creator/review/share/StudioPinnedReviewSharePage").then((module) => ({
    default: module.StudioPinnedReviewSharePage,
  })),
  "StudioPinnedReviewShowcaseDetailPage",
);
export const CreateWorkPage = lazyPage(() => import("@/domains/creator/CreateWorkPage"), "CreateWorkPage");
export const CreateSeriesPage = lazyPage(() => import("@/domains/creator/CreateSeriesPage"), "CreateSeriesPage");
export const CreateChallengesPage = lazyPage(() => import("@/domains/creator/CreateChallengesPage"), "CreateChallengesPage");
export const StudioPromoPage = lazyPage(() => import("@/domains/creator/promo/StudioPromoPage"), "StudioPromoPage");
export const CharacterShaperLandingPage = lazyRetry(
  () => import("@/domains/creator/CharacterSculptLandingPage").then((module) => ({
    default: module.CharacterShaperLandingPage,
  })),
  "CharacterShaperLandingPage",
);
export const StudioBrushLabPage = lazyRetry(
  () => {
    startStudioI18nCorePreload();
    return import("@/domains/creator/brush/stroke-sandbox/StudioBrushLabPage").then((module) => ({
      default: module.StudioBrushLabPage,
    }));
  },
  "StudioBrushLabPage",
);
export const StudioHomePage = lazyRetry(
  () => import("@/domains/creator/studio-shell/StudioProjectLibraryPage").then((module) => ({
    default: module.StudioProjectLibraryPage,
  })),
  "StudioProjectLibraryPage",
);
export const StudioCreatorSupportPage = lazyRetry(
  () => import("@/domains/creator/studio-shell/StudioCreatorSupportPage").then((module) => ({
    default: module.StudioCreatorSupportPage,
  })),
  "StudioCreatorSupportPage",
);
export const StudioNewPage = lazyRetry(
  () => import("@/domains/creator/studio-shell/StudioNewIntegratedPage").then((module) => ({
    default: module.StudioNewIntegratedPage,
  })),
  "StudioNewIntegratedPage",
);

export const StudioTemplatesPage = lazyRetry(
  () => import("@/domains/creator/studio-shell/StudioTemplatesPage").then((module) => ({
    default: module.StudioTemplatesPage,
  })),
  "StudioTemplatesPage",
);
export const StudioImportPage = lazyRetry(
  () => import("@/domains/creator/studio-shell/StudioImportIntegratedPage").then((module) => ({
    default: module.StudioImportIntegratedPage,
  })),
  "StudioImportIntegratedPage",
);
export const StudioAssetsPage = lazyRetry(
  () => import("@/domains/creator/studio-shell/StudioFrontDoorPages").then((module) => ({
    default: module.StudioAssetsPage,
  })),
  "StudioAssetsPage",
);
export const StudioAssetHubPage = lazyRetry(
  () => import("@/domains/creator/studio-shell/StudioAssetHubPage").then((module) => ({
    default: module.StudioAssetHubPage,
  })),
  "StudioAssetHubPage",
);
export const StudioProjectShellPage = lazyRetry(
  () => import("@/domains/creator/studio-shell/StudioProjectIntegratedPage").then((module) => ({
    default: module.StudioProjectIntegratedPage,
  })),
  "StudioProjectIntegratedPage",
);
export const StudioVirtualSpacePage = lazyRetry(
  () => import("@/domains/creator/virtual-space/StudioVirtualSpacePage").then((module) => ({
    default: module.StudioVirtualSpacePage,
  })),
  "StudioVirtualSpacePage",
);
export const StudioCharacterOnboardingPage = lazyRetry(
  () => import("@/domains/creator/onboarding/StudioCharacterOnboardingPage").then((module) => ({
    default: module.StudioCharacterOnboardingPage,
  })),
  "StudioCharacterOnboardingPage",
);
export const StudioDocumentWorkspaceRoute = lazyRetry(
  () => import("@/domains/creator/studio-shell/StudioDocumentWorkspaceRoute").then((module) => ({
    default: module.StudioDocumentWorkspaceRoute,
  })),
  "StudioDocumentWorkspaceRoute",
);
export const LearnPage = lazyRetry(
  () => import("./learn-route").then((module) => ({
    default: module.LearnRoute,
  })),
  "LearnPage",
);
// Public reference pages must not initialize the editor or its dictionaries/GPU engines.
export const StudioManualPage = lazyRetry(
  () => import("@/domains/creator/manual/StudioManualPage").then((module) => ({
    default: module.StudioManualPage,
  })),
  "StudioManualPage",
);
export const StudioRouter = lazyRetry(
  () => {
    startStudioI18nCorePreload();
    // The direct local BG3D URL otherwise waits for StudioRouter to download and
    // render before React can begin the much larger adapter import. Start only
    // the raw module request in parallel; StudioEditorRoute owns its mount,
    // authorization, document recovery and lazyRetry error handling.
    startStudioBg3dDirectEntryPreload(
      typeof window === "undefined" ? undefined : window.location,
      () => import("@/domains/creator/studio-legacy-editor-adapter"),
    );
    return import("@/domains/creator/studio-router/StudioRouter").then((module) => ({
      default: module.StudioRouter,
    }));
  },
  "StudioRouter",
);


export const CreatorEcosystemPage = lazyRetry(
  () => import("@/domains/creator/ecosystem/CreatorEcosystemPage").then((module) => ({
    default: module.CreatorEcosystemPage,
  })),
  "CreatorEcosystemPage",
);
export const CreatorEnvironmentGuidePage = lazyRetry(
  () => import("@/domains/creator/growth-ip/CreatorEnvironmentGuidePage").then((module) => ({
    default: module.CreatorEnvironmentGuidePage,
  })),
  "CreatorEnvironmentGuidePage",
);
export const CreatorGrowthIpPage = lazyRetry(
  () => import("@/domains/creator/growth-ip/CreatorGrowthIpPage").then((module) => ({
    default: module.CreatorGrowthIpPage,
  })),
  "CreatorGrowthIpPage",
);
export const CreatorEcosystemViewerPage = lazyRetry(
  () => import("@/domains/creator/ecosystem/CreatorEcosystemViewerPage").then((module) => ({
    default: module.CreatorEcosystemViewerPage,
  })),
  "CreatorEcosystemViewerPage",
);

export const CreatorInferencePage = lazyPage(() => import("@/domains/creator/ai/CreatorInferencePage"), "CreatorInferencePage");

export const StudioGenerativePage = lazyPage(() => import("@/domains/creator/generative/StudioGenerativePage"), "StudioGenerativePage");

export const StudioImmersiveHubPage = lazyPage(() => import("@/domains/creator/spatial/StudioImmersiveHubPage"), "StudioImmersiveHubPage");

export const MotionWebtoonPage = lazyPage(() => import("@/domains/creator/motion-webtoon/MotionWebtoonPage"), "MotionWebtoonPage");


export const StudioProductionToolchainPage = lazyPage(() => import("@/domains/creator/toolchain/StudioProductionToolchainPage"), "StudioProductionToolchainPage");
export const StudioEngineCenterPage = lazyPage(() => import("@/domains/creator/toolchain/StudioProductionToolchainPage"), "StudioEngineCenterPage");
export const StudioProductionJobsPage = lazyPage(() => import("@/domains/creator/toolchain/StudioProductionToolchainPage"), "StudioProductionJobsPage");
export const StudioMcpCliGuidePage = lazyPage(() => import("@/domains/creator/toolchain/StudioMcpCliGuidePage"), "StudioMcpCliGuidePage");
export const StudioMultiDeviceGuidePage = lazyPage(() => import("@/domains/creator/public/multi-device-guide"), "StudioMultiDeviceGuidePage");

export const StudioSpatialReaderPage = lazyPage(() => import("@/domains/creator/spatial-reader/StudioSpatialReaderPage"), "StudioSpatialReaderPage");
export const StudioCharacterConversionPage = lazyRetry(
  () => import("@/domains/creator/character-conversion/StudioCharacterConversionPage").then((module) => ({
    default: module.StudioCharacterConversionPage,
  })),
  "StudioCharacterConversionPage",
);

export const PersonalInferencePage = lazyPage(() => import("@/domains/creator/ai/PersonalInferencePage"), "PersonalInferencePage");
export const StudioStoryToolsPage = lazyPage(() => import("@/domains/creator/story-tools/StudioStoryToolsPage"), "StudioStoryToolsPage");
export const StudioAiSettingsPage = lazyRetry(
  () => import("@/domains/creator/ai/StudioAiSettingsPage").then((module) => ({
    default: module.StudioAiSettingsPage,
  })),
  "StudioAiSettingsPage",
);

export const CreatorGrowthLabPage = lazyRetry(
  () => import("@/domains/engagement/CreatorGrowthLabPage").then((module) => ({
    default: module.CreatorGrowthLabPage,
  })),
  "CreatorGrowthLabPage",
);

export const CreatorAnalyticsPage = lazyRetry(
  () => import("@/domains/creator/analytics/CreatorAnalyticsPage").then((module) => ({
    default: module.CreatorAnalyticsPage,
  })),
  "CreatorAnalyticsPage",
);

export const StudioPoserPage = lazyRetry(
  () => import("@/domains/creator/scene-3d/StudioPoserPage").then((module) => ({
    default: module.StudioPoserPage,
  })),
  "StudioPoserPage",
);

export const AnchorLabPage = lazyRetry(
  () => import("@/domains/creator/anchor-consistency/ui/AnchorLabPage").then((module) => ({
    default: module.AnchorLabPage,
  })),
  "AnchorLabPage",
);

export const PdfWorkbenchPage = lazyRetry(
  () => import("@/domains/creator/pdf-workbench/PdfWorkbenchPage").then((module) => ({
    default: module.PdfWorkbenchPage,
  })),
  "PdfWorkbenchPage",
);

// 분기형 컷툰 실험(Labs): 무거운 코드가 없는 목록형 화면이라 사용자가 라우트로 들어올 때만 불러온다.
export const BranchingCuttoonLabPage = lazyRetry(
  () => import("@/domains/creator/branching-cuttoon/BranchingCuttoonLabPage").then((module) => ({
    default: module.BranchingCuttoonLabPage,
  })),
  "BranchingCuttoonLabPage",
);

export const EasyComicStudioPage = lazyRetry(
  () => import("@/domains/creator/easy-comic/EasyComicStudioPage").then((module) => ({
    default: module.EasyComicStudioPage,
  })),
  "EasyComicStudioPage",
);
