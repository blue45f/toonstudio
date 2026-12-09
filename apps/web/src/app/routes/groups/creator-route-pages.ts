import { preloadStudioI18nCore } from "@/domains/creator/localization/studio-i18n-priority-loader";
import { lazyRetry } from "@/shared/lib/lazy-retry";

/** Preload only the locale core required before an immersive Studio route mounts. */
function startStudioI18nCorePreload(): void {
  // Full-catalog compatibility API `loadStudioI18nDictionaries()` remains available for
  // explicit tooling. Route readiness intentionally starts only active-locale core strings.
  void preloadStudioI18nCore().catch(() => undefined);
}

export const StudioMusicPage = lazyRetry(
  () => import("@/domains/creator/music/StudioMusicPage").then((module) => ({
    default: module.StudioMusicPage,
  })),
  "StudioMusicPage",
);
export const CreateGalleryPage = lazyRetry(
  () => import("@/domains/creator/CreateGalleryPage").then((module) => ({
    default: module.CreateGalleryPage,
  })),
  "CreateGalleryPage",
);
export const ShowcasePage = lazyRetry(
  () => import("@/domains/creator/ShowcasePage").then((module) => ({
    default: module.ShowcasePage,
  })),
  "ShowcasePage",
);
export const CreateStartPage = lazyRetry(
  () => import("@/domains/creator/CreateStartPage").then((module) => ({
    default: module.CreateStartPage,
  })),
  "CreateStartPage",
);
export const StudioPinnedReviewShowcasePage = lazyRetry(
  () => import("@/domains/creator/review-share/StudioPinnedReviewShowcasePage").then((module) => ({
    default: module.StudioPinnedReviewShowcasePage,
  })),
  "StudioPinnedReviewShowcasePage",
);
export const StudioPinnedReviewShowcaseDetailPage = lazyRetry(
  () => import("@/domains/creator/review-share/StudioPinnedReviewSharePage").then((module) => ({
    default: module.StudioPinnedReviewSharePage,
  })),
  "StudioPinnedReviewShowcaseDetailPage",
);
export const CreateWorkPage = lazyRetry(
  () => import("@/domains/creator/CreateWorkPage").then((module) => ({
    default: module.CreateWorkPage,
  })),
  "CreateWorkPage",
);
export const CreateSeriesPage = lazyRetry(
  () => import("@/domains/creator/CreateSeriesPage").then((module) => ({
    default: module.CreateSeriesPage,
  })),
  "CreateSeriesPage",
);
export const CreateChallengesPage = lazyRetry(
  () => import("@/domains/creator/CreateChallengesPage").then((module) => ({
    default: module.CreateChallengesPage,
  })),
  "CreateChallengesPage",
);
export const StudioPromoPage = lazyRetry(
  () => import("@/domains/creator/promo/StudioPromoPage").then((module) => ({
    default: module.StudioPromoPage,
  })),
  "StudioPromoPage",
);
export const CharacterShaperLandingPage = lazyRetry(
  () => import("@/domains/creator/CharacterShaperLandingPage").then((module) => ({
    default: module.CharacterShaperLandingPage,
  })),
  "CharacterShaperLandingPage",
);
export const StudioBrushLabPage = lazyRetry(
  () => {
    startStudioI18nCorePreload();
    return import("@/domains/creator/brush-lab/StudioBrushLabPage").then((module) => ({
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
  () => import("@/domains/learn/LearnPage").then((module) => ({
    default: module.LearnPage,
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

export const CreatorInferencePage = lazyRetry(
  () => import("@/domains/creator/ai/CreatorInferencePage").then((m) => ({ default: m.CreatorInferencePage })),
  "CreatorInferencePage",
);

export const StudioGenerativePage = lazyRetry(
  () => import("@/domains/creator/generative/StudioGenerativePage").then((m) => ({ default: m.StudioGenerativePage })),
  "StudioGenerativePage",
);

export const StudioImmersiveHubPage = lazyRetry(
  () => import("@/domains/creator/spatial/StudioImmersiveHubPage").then((m) => ({ default: m.StudioImmersiveHubPage })),
  "StudioImmersiveHubPage",
);

export const MotionWebtoonPage = lazyRetry(
  () => import("@/domains/creator/motion-webtoon/MotionWebtoonPage").then((m) => ({ default: m.MotionWebtoonPage })),
  "MotionWebtoonPage",
);


export const StudioProductionToolchainPage = lazyRetry(
  () => import("@/domains/creator/toolchain/StudioProductionToolchainPage").then((m) => ({ default: m.StudioProductionToolchainPage })),
  "StudioProductionToolchainPage",
);
export const StudioEngineCenterPage = lazyRetry(
  () => import("@/domains/creator/toolchain/StudioProductionToolchainPage").then((m) => ({ default: m.StudioEngineCenterPage })),
  "StudioEngineCenterPage",
);
export const StudioProductionJobsPage = lazyRetry(
  () => import("@/domains/creator/toolchain/StudioProductionToolchainPage").then((m) => ({ default: m.StudioProductionJobsPage })),
  "StudioProductionJobsPage",
);
export const StudioMcpCliGuidePage = lazyRetry(
  () => import("@/domains/creator/toolchain/StudioMcpCliGuidePage").then((m) => ({ default: m.StudioMcpCliGuidePage })),
  "StudioMcpCliGuidePage",
);
export const StudioMultiDeviceGuidePage = lazyRetry(
  () => import("@/domains/creator/public/multi-device-guide").then((m) => ({ default: m.StudioMultiDeviceGuidePage })),
  "StudioMultiDeviceGuidePage",
);

export const StudioSpatialReaderPage = lazyRetry(
  () => import("@/domains/creator/spatial-reader/StudioSpatialReaderPage").then((m) => ({ default: m.StudioSpatialReaderPage })),
  "StudioSpatialReaderPage",
);
export const StudioCharacterConversionPage = lazyRetry(
  () => import("@/domains/creator/character-conversion/StudioCharacterConversionPage").then((module) => ({
    default: module.StudioCharacterConversionPage,
  })),
  "StudioCharacterConversionPage",
);

export const PersonalInferencePage = lazyRetry(
  () => import("@/domains/creator/ai/PersonalInferencePage").then((module) => ({
    default: module.PersonalInferencePage,
  })),
  "PersonalInferencePage",
);
export const StudioStoryToolsPage = lazyRetry(
  () => import("@/domains/creator/story-tools/StudioStoryToolsPage").then((module) => ({
    default: module.StudioStoryToolsPage,
  })),
  "StudioStoryToolsPage",
);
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
