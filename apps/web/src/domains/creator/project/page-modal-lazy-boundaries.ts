import { lazyRetry } from "@/shared/lib/lazy-retry";

export const LazyStudioMenubarContent = lazyRetry(
  () =>
    import("../StudioMenubarContent").then(({ StudioMenubarContent }) => ({
      default: StudioMenubarContent,
    })),
  "StudioMenubarContent",
);

export const LazyStudioInterchangeLossPreviewDialog = lazyRetry(
  () =>
    import("../StudioInterchangeLossPreviewDialog").then(({
      StudioInterchangeLossPreviewDialog,
    }) => ({
      default: StudioInterchangeLossPreviewDialog,
    })),
  "StudioInterchangeLossPreviewDialog",
);

export const LazyStudioQuickComicWizard = lazyRetry(
  () =>
    import("../comic/StudioQuickComicWizard").then(({ StudioQuickComicWizard }) => ({
      default: StudioQuickComicWizard,
    })),
  "StudioQuickComicWizard",
);

export const LazyStudioSceneSnapshotDialog = lazyRetry(
  () =>
    import("../workspace/StudioSceneSnapshotDialog").then(({ StudioSceneSnapshotDialog }) => ({
      default: StudioSceneSnapshotDialog,
    })),
  "StudioSceneSnapshotDialog",
);

export const LazyStudioProductionBibleWorkspace = lazyRetry(
  () =>
    import("../StudioProductionBibleWorkspace").then(({ StudioProductionBibleWorkspace }) => ({
      default: StudioProductionBibleWorkspace,
    })),
  "StudioProductionBibleWorkspace",
);

export const LazyStudioAssetRightsAuditDialog = lazyRetry(
  () =>
    import("../assets/StudioAssetRightsAuditDialog").then(({ StudioAssetRightsAuditDialog }) => ({
      default: StudioAssetRightsAuditDialog,
    })),
  "StudioAssetRightsAuditDialog",
);

export const LazyStudioAnimaticTimelineDialog = lazyRetry(
  () =>
    import("../timeline/StudioAnimaticTimelineDialog").then(({ StudioAnimaticTimelineDialog }) => ({
      default: StudioAnimaticTimelineDialog,
    })),
  "StudioAnimaticTimelineDialog",
);

export const LazyStudioHybridDccDialog = lazyRetry(
  () =>
    import("../hybrid-dcc/StudioHybridDccDialog").then(({ StudioHybridDccDialog }) => ({
      default: StudioHybridDccDialog,
    })),
  "StudioHybridDccDialog",
);

export const LazyStudioHybridDccRouteGate = lazyRetry(
  () =>
    import("../hybrid-dcc/StudioHybridDccRouteGate").then(({ StudioHybridDccRouteGate }) => ({
      default: StudioHybridDccRouteGate,
    })),
  "StudioHybridDccRouteGate",
);

export const LazyStudioQuickAccessSurface = lazyRetry(
  () =>
    import("../workspace/StudioQuickAccessSurface").then(({ StudioQuickAccessSurface }) => ({
      default: StudioQuickAccessSurface,
    })),
  "StudioQuickAccessSurface",
);

export const LazyStudioPageListPane = lazyRetry(
  () =>
    import("../StudioPageListPane").then(({ StudioPageListPane }) => ({
      default: StudioPageListPane,
    })),
  "StudioPageListPane",
);

export const LazyStudioLeftToolRail = lazyRetry(
  () =>
    import("../StudioLeftToolRail").then(({ StudioLeftToolRail }) => ({
      default: StudioLeftToolRail,
    })),
  "StudioLeftToolRail",
);
