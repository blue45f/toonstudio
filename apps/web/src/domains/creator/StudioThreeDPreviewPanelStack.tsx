import { studioCutVrmDocumentScope, studioTeamCutVrmDocumentScope } from "./workspace/shared-3d-scene-runtime";
import { matchesCharacterStageSession, useStudioCharacterStageEntry, useStudioFloorPropTransfer } from "./runtime-leaves/studio-character-stage-entry";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { studioPageCanvasSize } from "./canvas/studio-page-canvas-size";
import { panelStatusText } from "./status-i18n/studio-panel-primary-status-i18n-core";
import { Loader2 } from "lucide-react";
import { Suspense, memo, useEffect, useMemo, useState, type ReactNode } from "react";
import { StudioSurfaceErrorBoundary } from "./workspace/StudioSurfaceErrorBoundary";
import { useStudioPersonalImageRoute } from "./ai/studio-ai-personal-image-route";
import { subscribeStudioAiComicComposerOpenRequest } from "./ai/studio-ai-comic-composer-intent";
import {
  StudioBackground3D,
  StudioPageReviewPanel,
  StudioQuickActionsMenu,
  StudioScenarioAutoLayoutPanel,
  StudioMannequinPoserPanel,
  StudioScrollPreviewPanel,
  ReaderPreviewPanel,
  StudioStoryboardGridPanel,
  StudioTimelapsePanel,
  StudioVrmPoser,
  StudioTeamVrmCutEditorGate,
  StudioCharacterShaper,
} from "./studio-page-lazy-ui";
import { isEffectivelyLocked } from "./layer/layers";
import { pageDisplayName } from "./studio-page-meta";
import {
  EMPTY_STUDIO_SHARED_3D_SCENE_SESSION,
  selectStudioShared3dVisibleSceneElements,
} from "./runtime-leaves/studio-shared-3d-character-identity";
import {
  loadStudioShared3dSceneSessionModules,
  StudioBg3dRetainedOwnerRouteBridge,
  type StudioShared3dSceneSessionModules,
} from "./runtime-leaves/studio-shared-3d-scene-session-loader";
import {
  findStudioShared3dStageEntryByBundleId,
  resolveStudioShared3dStageCollectionForBundle,
  studioShared3dStageOwnedCharacterElementIds,
  studioShared3dStageReusableHiddenCharacterElementIds,
} from "./contracts/studio-shared-3d-stage-collection-eager-ops";
import { migrateStudioShared3dStageCollectionDocument } from "./contracts/studio-shared-3d-stage-collection-normalize";

import type { StudioBg3dSceneDocument } from "./bg3d/studio-bg3d-scene-document";
import type { ScrollPreviewPinReturn } from "./StudioScrollPreviewPanel";
import { resolveStudioBg3dObjectSeed } from "./studio-object-insert-drag";
import type { StudioLazyPanelStackHandlers, StudioLazyPanelStackProps } from "./StudioLazyPanelStack";

const guardPanel = (surfaceLabel: string, resetKey: unknown, onExit: () => void, node: ReactNode) => (
  <StudioSurfaceErrorBoundary surfaceLabel={surfaceLabel} resetKey={resetKey} onExit={onExit}>{node}</StudioSurfaceErrorBoundary>
);

const EMPTY_STUDIO_PAGE_ELEMENTS: never[] = [];
const EMPTY_STUDIO_PAGE_GROUPS: never[] = [];

type StudioThreeDPreviewPanelStackHandlers = Pick<
  StudioLazyPanelStackHandlers,
  | "addPage"
  | "captureTimelapseStep"
  | "commitShotTag"
  | "deletePage"
  | "duplicatePage"
  | "executeQuickAction"
  | "handleTimelapseRecordingEnd"
  | "handleTimelapseRecordingStart"
  | "insertBg3dResult"
  | "insertVrmResult"
  | "insertCharacterLtLayers"
  | "insertMannequinResult"
  | "patchPageReview"
  | "setCurrentPageId"
  | "useBg3dFrameAsAiMethodReference"
>;

export type StudioThreeDPreviewPanelStackProps = Pick<
  StudioLazyPanelStackProps,
  | "activePage"
  | "bg3dInitialDataUrl"
  | "bg3dInitialScene"
  | "bg3dOperation"
  | "bg3dSixPassLtUnavailableReason"
  | "bg3dTargetBundleId" | "bg3dSelectedCut"
  | "bg3dBatchRecoveryScope"
  | "studioAuthUserId"
  | "validateRecoveryAccess"
  | "bg3dOpen"
  | "bg3dMarketplaceModelId"
  | "bg3dSeedTemplateId"
  | "bg3dSeedPrimitiveKind"
  | "onSeedObjectInsertConsumed"
  | "composeWorkAssetPreviewPage"
  | "currentPageId"
  | "elementById"
  | "isMobile"
  | "masterEditMode"
  | "pageDnd"
  | "pageReviewOpen"
  | "pages"
  | "pagesHi"
  | "pagesHistory"
  | "mannequinPoserOpen"
  | "poserInitialDataUrl"
  | "poserInitialElementId"
  | "poserSeedPropId"
  | "poserVrmOpen"
  | "characterShaperOpen"
  | "quickActionsAnchor"
  | "quickActionsDisabledActions"
  | "quickActionsOpen"
  | "quickActionsPreferences"
  | "setBg3dInitialDataUrl"
  | "setBg3dInitialElementId"
  | "setBg3dInitialScene"
  | "setBg3dOpen"
  | "setMannequinPoserOpen"
  | "setPageReviewOpen"
  | "setPoserInitialDataUrl"
  | "setPoserInitialElementId"
  | "setPoserVrmOpen"
  | "setCharacterShaperOpen"
  | "setQuickActionsOpen"
  | "setQuickActionsPreferences"
  | "setStoryboardGridOpen"
  | "setTimelapseOpen"
  | "storyboardGridOpen"
  | "timelapseOpen"
  | "title"
> & {
  onOpenPrecisionModeler?: (scene: StudioBg3dSceneDocument) => void;
  cutTeamDocument?: boolean;
  cutWorkScope?: import("./studio-cuttoon-editor/runtime/studio-local-vrm-cut-scope").StudioLocalVrmCutHostScope["cutWorkScope"];
  cutDocumentKey?: string;
  stableHandlers: StudioThreeDPreviewPanelStackHandlers;
};

type StudioScrollScenarioPreviewPanelStackHandlers = Pick<
  StudioLazyPanelStackHandlers,
  | "onApplyScenarioPreview"
  | "onCancelScenario"
  | "onChangeScenarioScene"
  | "onDiscardScenarioPreview"
  | "onGenerateScenario"
  | "onGenerateScenarioImages"
  | "onImportScenarioProductionPlan"
  | "onRegenerateScenarioImage"
  | "onRemoveScenarioScene"
  | "onScenarioApplyTargetChange"
  | "setCurrentPageId"
>;

export type StudioScrollScenarioPreviewPanelStackProps = Pick<
  StudioLazyPanelStackProps,
  | "aiSettings"
  | "composeWorkAssetPreviewPage"
  | "currentPageId"
  | "pages"
  | "scenarioApplyTarget"
  | "scenarioBusy"
  | "scenarioError"
  | "scenarioImageReferenceAssetOptions"
  | "scenarioImageReferenceDocument"
  | "scenarioImageReferenceMissingCount"
  | "scenarioImageReferencesLoading"
  | "scenarioOpen"
  | "scenarioProgress"
  | "scenarioRegeneratingIndex"
  | "scenarioResult"
  | "scenarioSceneCountHint"
  | "scenarioStageLabel"
  | "scenarioStoryText"
  | "scrollPreview"
  | "readerPreviewOpen"
  | "setScenarioOpen"
  | "setScenarioImageReferenceDocument"
  | "setScenarioSceneCountHint"
  | "setScenarioStoryText"
  | "setScrollPreviewOpen"
  | "setReaderPreviewOpen"
  | "textAiConfigured"
> & {
  stableHandlers: StudioScrollScenarioPreviewPanelStackHandlers;
};

function StageTransferNotice({ loading, onClose }: { loading: boolean; onClose: () => void }) {
  const bt = useBilingual("StudioCharacterStageTransfer");
  return (
    <div className="fixed inset-0 z-[80] grid place-items-center bg-canvas/95 p-4">
      <div role={loading ? "status" : "alert"} className="grid max-w-sm gap-3 rounded-xl border border-line bg-card p-4 text-sm leading-relaxed text-fg shadow-xl [word-break:keep-all]">
        {loading ? bt("원고 인물을 배경에 연결하고 있어요.", "Linking the character to the background.")
          : bt("원고에 인물을 저장했지만 배경에 연결하지 못했어요. 인물과 배경 레이어를 확인한 뒤 다시 시도해 주세요.", "The character was saved to the page. Check the character and background layers, then try linking them again.")}
        <button type="button" className="min-h-11 rounded-lg border border-line bg-panel font-semibold"
          onClick={onClose}>{bt("원고로 돌아가기", "Return to page")}</button>
      </div>
    </div>
  );
}

function PoserLoadingOverlay() {
  return (
    <div aria-live="polite" data-studio-3d-loading-gate="true" className="fixed inset-0 z-[75] grid place-items-center bg-canvas/95 p-4 text-fg">
      <div className="inline-flex items-center gap-2 rounded-lg border border-line bg-panel px-4 py-3 text-sm font-semibold shadow-xl">
        <Loader2 className="animate-spin text-accent motion-reduce:animate-none" size={16} aria-hidden />
        <span>{panelStatusText("studio.panelStatus.threeDPreviewStack.poserLoading", "포저를 여는 중")}</span>
      </div>
    </div>
  );
}

function MannequinLoadingOverlay() {
  return (
    <div aria-live="polite" data-studio-3d-loading-gate="true" className="fixed inset-0 z-[75] grid place-items-center bg-canvas/95 p-4 text-fg">
      <div className="inline-flex items-center gap-2 rounded-lg border border-line bg-panel px-4 py-3 text-sm font-semibold shadow-xl">
        <Loader2 className="animate-spin text-accent motion-reduce:animate-none" size={16} aria-hidden />
        <span>{panelStatusText("studio.panelStatus.threeDPreviewStack.mannequinLoading", "3D 데생 인형을 여는 중")}</span>
      </div>
    </div>
  );
}

function TimelapseLoadingOverlay() {
  return (
    <div aria-live="polite" data-studio-3d-loading-gate="true" className="fixed inset-0 z-[75] grid place-items-center bg-canvas/95 p-4 text-fg">
      <div className="inline-flex items-center gap-2 rounded-lg border border-line bg-panel px-4 py-3 text-sm font-semibold shadow-xl">
        <Loader2 className="animate-spin text-accent motion-reduce:animate-none" size={16} aria-hidden />
        <span>{panelStatusText("studio.panelStatus.threeDPreviewStack.timelapseLoading", "타임랩스 도구를 여는 중")}</span>
      </div>
    </div>
  );
}

function StoryboardGridLoadingOverlay() {
  return (
    <div aria-live="polite" data-studio-3d-loading-gate="true" className="fixed inset-0 z-[75] grid place-items-center bg-canvas/95 p-4 text-fg">
      <div className="inline-flex items-center gap-2 rounded-lg border border-line bg-panel px-4 py-3 text-sm font-semibold shadow-xl">
        <Loader2 className="animate-spin text-accent motion-reduce:animate-none" size={16} aria-hidden />
        <span>{panelStatusText("studio.panelStatus.threeDPreviewStack.storyboardLoading", "스토리보드 그리드를 여는 중")}</span>
      </div>
    </div>
  );
}

function ScrollPreviewLoadingOverlay() {
  return (
    <div aria-live="polite" data-studio-3d-loading-gate="true" className="fixed inset-0 z-[75] grid place-items-center bg-canvas/95 p-4 text-fg">
      <div className="inline-flex items-center gap-2 rounded-lg border border-line bg-panel px-4 py-3 text-sm font-semibold shadow-xl">
        <Loader2 className="animate-spin text-accent motion-reduce:animate-none" size={16} aria-hidden />
        <span>{panelStatusText("studio.panelStatus.threeDPreviewStack.scrollPreviewLoading", "스크롤 미리보기를 여는 중")}</span>
      </div>
    </div>
  );
}

function ScenarioAutoLayoutLoadingOverlay() {
  return (
    <div aria-live="polite" data-studio-3d-loading-gate="true" className="fixed inset-0 z-[75] grid place-items-center bg-canvas/95 p-4 text-fg">
      <div className="inline-flex items-center gap-2 rounded-lg border border-line bg-panel px-4 py-3 text-sm font-semibold shadow-xl">
        <Loader2 className="animate-spin text-accent motion-reduce:animate-none" size={16} aria-hidden />
        <span>{panelStatusText("studio.panelStatus.threeDPreviewStack.scenarioLoading", "시나리오 자동 생성 도구를 여는 중")}</span>
      </div>
    </div>
  );
}

export const StudioThreeDPreviewPanelStack = memo(function StudioThreeDPreviewPanelStack({
  activePage, bg3dInitialDataUrl, bg3dInitialScene,
  bg3dTargetBundleId, bg3dSelectedCut,
  bg3dOperation,
  bg3dSixPassLtUnavailableReason,
  bg3dBatchRecoveryScope, studioAuthUserId, cutTeamDocument, cutDocumentKey, cutWorkScope,
  validateRecoveryAccess,
  bg3dOpen,
  bg3dMarketplaceModelId = null,
  bg3dSeedTemplateId = null,
  bg3dSeedPrimitiveKind = null,
  onSeedObjectInsertConsumed,
  onOpenPrecisionModeler,
  composeWorkAssetPreviewPage,
  currentPageId,
  elementById,
  masterEditMode,
  pageDnd,
  pageReviewOpen,
  pages,
  pagesHi,
  pagesHistory,
  mannequinPoserOpen,
  poserInitialDataUrl,
  poserInitialElementId,
  poserSeedPropId = null,
  poserVrmOpen,
  characterShaperOpen,
  quickActionsAnchor,
  quickActionsDisabledActions,
  quickActionsOpen,
  quickActionsPreferences,
  setBg3dInitialDataUrl,
  setBg3dInitialElementId,
  setBg3dInitialScene,
  setBg3dOpen,
  setMannequinPoserOpen,
  setPageReviewOpen,
  setPoserInitialDataUrl,
  setPoserInitialElementId,
  setPoserVrmOpen,
  setCharacterShaperOpen,
  setQuickActionsOpen,
  setQuickActionsPreferences,
  setStoryboardGridOpen,
  setTimelapseOpen,
  storyboardGridOpen,
  timelapseOpen,
  title,
  stableHandlers,
}: StudioThreeDPreviewPanelStackProps) {
  const {
    addPage,
    captureTimelapseStep,
    commitShotTag,
    deletePage,
    duplicatePage,
    executeQuickAction,
    handleTimelapseRecordingEnd,
    handleTimelapseRecordingStart,
    insertBg3dResult,
    insertVrmResult,
    insertCharacterLtLayers,
    insertMannequinResult,
    patchPageReview,
    setCurrentPageId,
    useBg3dFrameAsAiMethodReference,
  } = stableHandlers;
  const poserInitialElement = poserInitialElementId
    ? elementById.get(poserInitialElementId) ?? null
    : null;
  const poserInitialScene = poserInitialElement?.type === "image"
    ? poserInitialElement.vrmScene
    : undefined;
  // Recovery/tests may briefly render the lazy shell before its page snapshot is available. Keep
  // 3D panels fail-soft instead of turning that transient boundary into a whole-Studio crash.
  const activePageElements = activePage?.elements ?? EMPTY_STUDIO_PAGE_ELEMENTS;
  const activePageGroups = activePage?.groups ?? EMPTY_STUDIO_PAGE_GROUPS;
  const activePageShared3dStage = activePage?.shared3dStage;
  const activePageId = activePage?.id ?? currentPageId;
  const sharedStageCollection = useMemo(
    () => masterEditMode || activePageShared3dStage === undefined
      ? undefined
      : migrateStudioShared3dStageCollectionDocument(activePageShared3dStage),
    [activePageShared3dStage, masterEditMode],
  );
  const sharedStageCollectionInvalid = !masterEditMode
    && activePageShared3dStage !== undefined
    && !sharedStageCollection;
  const documentScope = JSON.stringify([studioAuthUserId, cutDocumentKey, cutWorkScope?.workId, cutWorkScope?.actorId, activePageId, currentPageId, masterEditMode]);
  const [shared3dSessionModules, setShared3dSessionModules] = useState<StudioShared3dSceneSessionModules | null>(null);
  const canEditSource = !cutWorkScope || cutWorkScope.authorized;
  const stage = useStudioCharacterStageEntry({
    scope: documentScope, page: activePage, currentPageId, enabled: !masterEditMode && !sharedStageCollectionInvalid,
    editedId: poserInitialElementId, shaperOpen: characterShaperOpen, backgroundOpen: bg3dOpen,
    initialScene: bg3dInitialScene, targetBundleId: bg3dTargetBundleId, operation: bg3dOperation, insert: insertVrmResult,
    modules: canEditSource ? shared3dSessionModules : null,
    editSource: (id, src) => {
      setPoserInitialElementId(id); setPoserInitialDataUrl(src);
      setBg3dOpen(false); setCharacterShaperOpen(true);
    },
    open: target => {
      setBg3dInitialElementId(target?.id); setBg3dInitialScene(target?.scene);
      setBg3dInitialDataUrl(undefined); setBg3dOpen(true);
    },
  });
  const { enteringElementId, transferring } = stage;
  const shared3dStageResolution = useMemo(
    () => !bg3dOpen || masterEditMode
      ? resolveStudioShared3dStageCollectionForBundle(undefined, [], null)
      : resolveStudioShared3dStageCollectionForBundle(
          activePageShared3dStage,
          activePageElements,
          bg3dTargetBundleId,
        ),
    [
      activePageElements,
      activePageShared3dStage,
      bg3dOpen,
      bg3dTargetBundleId,
      masterEditMode,
    ],
  );
  const targetSharedStageEntry = findStudioShared3dStageEntryByBundleId(sharedStageCollection, bg3dTargetBundleId);
  const targetHasPersistentSharedStage = Boolean(targetSharedStageEntry);
  const sharedCharactersLinkedToOtherBackgroundCount = useMemo(() => {
    if (!bg3dOpen || masterEditMode || sharedStageCollectionInvalid) return 0;
    const linkedToAnotherBackground = studioShared3dStageOwnedCharacterElementIds(
      sharedStageCollection,
      bg3dTargetBundleId,
    );
    const reusableHiddenIds = studioShared3dStageReusableHiddenCharacterElementIds(
      sharedStageCollection,
      activePageElements,
    );
    const visibleIds = new Set(selectStudioShared3dVisibleSceneElements(
      activePageElements,
      activePageGroups,
    ).map(({ id }) => id));
    return activePageElements.filter((element) =>
      linkedToAnotherBackground.has(element.id)
      && (visibleIds.has(element.id) || reusableHiddenIds.has(element.id))
      && element.type === "image"
      && element.vrmScene !== undefined).length;
  }, [
    activePageElements,
    activePageGroups,
    bg3dOpen,
    bg3dTargetBundleId,
    masterEditMode,
    sharedStageCollection,
    sharedStageCollectionInvalid,
  ]);
  const [bg3dBridgeActivated, setBg3dBridgeActivated] = useState(bg3dOpen);
  const [stageLoadFailed, setStageLoadFailed] = useState(false);
  useEffect(() => {
    if (!bg3dOpen) { setStageLoadFailed(false); return; }
    setBg3dBridgeActivated(true);
    if (shared3dSessionModules) return;
    let active = true;
    void loadStudioShared3dSceneSessionModules().then((modules) => {
      if (active) setShared3dSessionModules(modules);
    }, () => { if (active) setStageLoadFailed(true); });
    return () => { active = false; };
  }, [bg3dOpen, shared3dSessionModules]);

  const shared3dSceneSession = useMemo(() => {
    if (!bg3dOpen || !shared3dSessionModules) return EMPTY_STUDIO_SHARED_3D_SCENE_SESSION;
    // 원본과 그룹의 잠금은 현재 세션에만 반영한다. 구도나 VRM 저장 데이터는 그대로 둔다.
    const sourceElements = masterEditMode ? [] : activePageElements.map((element) =>
      element.type === "image" && element.vrmScene && isEffectivelyLocked(element, activePageGroups)
        ? { ...element, locked: true } : element);
    if (sharedStageCollectionInvalid || (transferring && !enteringElementId)) {
      return shared3dSessionModules.createStudioShared3dSceneSessionFromElements([]);
    }
    if (enteringElementId) {
      return shared3dSessionModules.createStudioShared3dSceneSessionForStage(
        sharedStageCollection, sourceElements, bg3dTargetBundleId, enteringElementId, stage.cast,
      );
    }
    if (!targetHasPersistentSharedStage || targetSharedStageEntry?.characters.length === 0) {
      const reusableHiddenIds = studioShared3dStageReusableHiddenCharacterElementIds(
        sharedStageCollection,
        sourceElements,
      );
      const visibleIds = new Set(selectStudioShared3dVisibleSceneElements(
        sourceElements,
        activePageGroups,
      ).map(({ id }) => id));
      // Exact receipt-owned hidden sources are reusable instances. Their Stage-local placement is
      // captured independently, while the single VRM model/pose/wardrobe authority stays shared.
      return shared3dSessionModules.createStudioShared3dSceneSessionFromElements(
        sourceElements.filter((element) =>
          visibleIds.has(element.id) || reusableHiddenIds.has(element.id)),
      );
    }
    return shared3dSessionModules.createStudioShared3dSceneSessionForStage(
      sharedStageCollection,
      sourceElements,
      bg3dTargetBundleId,
    );
  }, [
    activePageElements,
    activePageGroups,
    bg3dTargetBundleId,
    bg3dOpen,
    enteringElementId, stage.cast,
    transferring,
    masterEditMode,
    shared3dSessionModules,
    sharedStageCollection,
    sharedStageCollectionInvalid,
    targetHasPersistentSharedStage,
    targetSharedStageEntry?.characters.length,
  ]);
  const sharedStageSessionScopeKey = JSON.stringify({
    pageId: activePageId, backgroundBundleId: bg3dTargetBundleId ?? null, operation: bg3dOperation,
    floorScene: stage.floorScene,
    ...(stage.cast && enteringElementId ? { castLead: enteringElementId, cast: stage.cast, blocked: shared3dSceneSession?.castBlocked } : {}),
  });

  const transferFailed = transferring && (stageLoadFailed || (shared3dSessionModules !== null
    && !matchesCharacterStageSession(shared3dSceneSession, shared3dStageResolution, enteringElementId)));
  const transferLoading = transferring && !stageLoadFailed && !shared3dSessionModules;
  const floorProp = useStudioFloorPropTransfer(transferFailed || transferLoading ? {} : stage.floorPropProps(shared3dSceneSession, canEditSource));
  const closeBackground = () => {
    if (!stage.isBackgroundCurrent()) return;
    stage.dismiss();
    setBg3dOpen(false); setBg3dInitialDataUrl(undefined); setBg3dInitialScene(undefined); setBg3dInitialElementId(undefined);
    if (typeof onSeedObjectInsertConsumed === "function") onSeedObjectInsertConsumed();
  };
  const backgroundEditor = !transferFailed && !transferLoading && bg3dOpen ? (
    <StudioBackground3D key={documentScope} unappliedDraftOwnerKey={documentScope}
      documentCanvasSize={activePage ? studioPageCanvasSize(activePage) : undefined} selectedCut={bg3dSelectedCut}
      open={bg3dOpen} initialDataUrl={bg3dInitialDataUrl} initialScene={bg3dInitialScene}
      copySource={bg3dOperation === "update" && activePage && activePage.id === currentPageId && bg3dTargetBundleId
        && cutTeamDocument === false && !cutWorkScope && !masterEditMode && !sharedStageCollectionInvalid
        ? { page: activePage, bundleId: bg3dTargetBundleId } : undefined}
      marketplaceModelId={bg3dMarketplaceModelId}
      seedSceneTemplateId={bg3dSeedTemplateId}
      {...resolveStudioBg3dObjectSeed(bg3dSeedPrimitiveKind)}
      onSeedObjectInsertConsumed={onSeedObjectInsertConsumed}
      {...(onOpenPrecisionModeler ? { onOpenPrecisionModeler } : {})}
      cutTeamDocument={cutTeamDocument} cutWorkId={cutWorkScope?.authorized ? cutWorkScope.workId : undefined} cutDocumentKey={cutWorkScope && activePageId ? studioTeamCutVrmDocumentScope(cutWorkScope.workId, activePageId) : studioCutVrmDocumentScope(cutDocumentKey, activePageId)}
      onEditStageCharacter={canEditSource ? stage.editOriginal : undefined}
      sharedSceneSession={shared3dSceneSession}
      {...floorProp}
      sharedStageResolution={masterEditMode ? undefined : shared3dStageResolution}
      sharedStageSessionScopeKey={sharedStageSessionScopeKey}
      sharedCharactersLinkedToOtherBackgroundCount={sharedCharactersLinkedToOtherBackgroundCount}
      operation={bg3dOperation}
      sixPassLtUnavailableReason={bg3dSixPassLtUnavailableReason}
      recoveryScope={bg3dBatchRecoveryScope}
      validateRecoveryAccess={validateRecoveryAccess}
      onClose={closeBackground}
      onInsert={insertBg3dResult}
      onUseAsAiMethodReference={useBg3dFrameAsAiMethodReference}
    />
  ) : null;
  const sourceBundle = activePage?.bg3dLtBundles?.bundles.find(bundle => bundle.bundleId === bg3dTargetBundleId);
  const sourceRevision = sourceBundle?.revisions.find(revision => revision.renderRevisionId === sourceBundle.activeRevisionId);
  const sixPassSource = sourceRevision?.version === 2 ? sourceRevision.workVrmCut : undefined;
  const workAnchor = sixPassSource?.anchorId ?? (cutWorkScope?.anchorId?.startsWith("vrmcut-") ? cutWorkScope.anchorId : undefined);
  const missingTeamSeal = Boolean(bg3dInitialScene?.output.sixPassLt && bg3dInitialScene.pinnedVersionedCut?.source.linkedVrm && bg3dTargetBundleId && !sixPassSource);
  const bg3dElement = backgroundEditor && cutWorkScope && (workAnchor || missingTeamSeal) && activePageId
    ? <StudioTeamVrmCutEditorGate key={JSON.stringify([cutWorkScope.actorId, cutWorkScope.workId, activePageId, workAnchor, sourceRevision?.renderRevisionId])}
        editor={backgroundEditor} authority={cutWorkScope.authority} actorId={cutWorkScope.actorId} authorized={cutWorkScope.authorized && !missingTeamSeal} workId={cutWorkScope.workId} pageId={activePageId} anchorId={workAnchor ?? ""} sixPassSource={sixPassSource} /> : backgroundEditor;

  return (
    <>
      {quickActionsOpen ? guardPanel("빠른 작업", quickActionsOpen, () => setQuickActionsOpen(false), <Suspense fallback={null}>
        <StudioQuickActionsMenu
          open={quickActionsOpen}
          anchor={quickActionsAnchor}
          preferences={quickActionsPreferences}
          disabledActions={[...quickActionsDisabledActions]}
          onExecute={executeQuickAction}
          onPreferencesChange={setQuickActionsPreferences}
          onClose={() => setQuickActionsOpen(false)}
        />
      </Suspense>) : null}

      {poserVrmOpen ? guardPanel("3D VRM 포저", `${poserVrmOpen}:${poserInitialElementId ?? ""}`, () => {
        setPoserVrmOpen(false); setPoserInitialDataUrl(undefined); setPoserInitialElementId(undefined);
        if (typeof onSeedObjectInsertConsumed === "function") onSeedObjectInsertConsumed();
      }, <Suspense fallback={<PoserLoadingOverlay />}>
          <StudioVrmPoser
            open
            initialDataUrl={poserInitialDataUrl}
            initialScene={poserInitialScene}
            seedPropId={poserSeedPropId}
            onSeedObjectInsertConsumed={onSeedObjectInsertConsumed}
            onClose={() => {
              setPoserVrmOpen(false);
              setPoserInitialDataUrl(undefined);
              setPoserInitialElementId(undefined);
              if (typeof onSeedObjectInsertConsumed === "function") {
                onSeedObjectInsertConsumed();
              }
            }}
            onInsert={insertVrmResult}
          />
      </Suspense>) : null}

      {/* 3D 캐릭터에서 VRM 런타임과 원고 삽입 경로를 공유한다. 컨트롤러와 대화상자가 한 커밋에
          마운트되도록 Suspense 경계는 이 바깥에만 둔다. */}
      <Suspense fallback={<PoserLoadingOverlay />}>
        {characterShaperOpen ? (
          <StudioCharacterShaper
            key={poserInitialElementId}
            stageDestinations={stage.destinations} onOpenBackground={stage.onOpenBackground}
            stageReturn={stage.returning}
            onInsertLtLayers={stage.returning ? undefined : insertCharacterLtLayers && (async (layers, signal) => {
              if (!stage.isCurrent() || signal.aborted) return false;
              if (!await insertCharacterLtLayers(layers, signal) || signal.aborted || !stage.isCurrent()) return false;
              setCharacterShaperOpen(false);
              setPoserInitialElementId(undefined); setPoserInitialDataUrl(undefined);
              return true;
            })}
            open
            initialDataUrl={poserInitialDataUrl}
            initialScene={stage.editingScene ?? poserInitialScene}
            seedPropId={poserSeedPropId}
            onSeedObjectInsertConsumed={onSeedObjectInsertConsumed}
            onClose={() => {
              if (!stage.isCurrent()) return;
              stage.finishEdit();
              setCharacterShaperOpen(false);
              setPoserInitialDataUrl(undefined); setPoserInitialElementId(undefined);
              if (typeof onSeedObjectInsertConsumed === "function") onSeedObjectInsertConsumed();
            }}
            onInsert={stage.onInsert}
          />
        ) : null}
      </Suspense>

      {mannequinPoserOpen ? guardPanel("3D 데생 인형", mannequinPoserOpen, () => setMannequinPoserOpen(false), <Suspense fallback={<MannequinLoadingOverlay />}>
          <StudioMannequinPoserPanel
            open generationContextKey={`${cutDocumentKey}:${activePageId}:${masterEditMode}`}
            onClose={() => setMannequinPoserOpen(false)}
            onInsert={insertMannequinResult}
          />
      </Suspense>) : null}

      {stage.failedDestination || transferFailed || transferLoading ? (
        <StageTransferNotice loading={transferLoading} onClose={transferring ? closeBackground : stage.dismiss} />
      ) : null}
      {bg3dBridgeActivated || bg3dOpen ? guardPanel("3D 배경 편집기", `${bg3dOpen}:${bg3dTargetBundleId ?? ""}`, closeBackground, <Suspense fallback={null}>
          <StudioBg3dRetainedOwnerRouteBridge
            element={bg3dElement}
            open={bg3dOpen}
          />
      </Suspense>) : null}

      {timelapseOpen ? guardPanel("타임랩스", `${timelapseOpen}:${activePageId}`, () => setTimelapseOpen(false), <Suspense fallback={<TimelapseLoadingOverlay />}>
          <StudioTimelapsePanel
            open
            onClose={() => setTimelapseOpen(false)}
            pageId={activePageId}
            history={pagesHistory.slice(0, pagesHi + 1)}
            title={title}
            masterEditMode={masterEditMode}
            captureStep={captureTimelapseStep}
            onRecordingStart={handleTimelapseRecordingStart}
            onRecordingEnd={handleTimelapseRecordingEnd}
          />
      </Suspense>) : null}

      {storyboardGridOpen ? guardPanel("스토리보드 그리드", storyboardGridOpen, () => setStoryboardGridOpen(false), <Suspense fallback={<StoryboardGridLoadingOverlay />}>
          <StudioStoryboardGridPanel
            open
            onClose={() => setStoryboardGridOpen(false)}
            pages={pages.map(composeWorkAssetPreviewPage)}
            currentPageId={currentPageId}
            dnd={pageDnd}
            onSelectPage={(id) => {
              setCurrentPageId(id);
              setStoryboardGridOpen(false);
            }}
            onAddPage={addPage}
            onDuplicatePage={duplicatePage}
            onDeletePage={deletePage}
            canDelete={pages.length > 1}
            onShotTagChange={(pageId, patch) => commitShotTag(pageId, patch)}
          />
      </Suspense>) : null}

      {pageReviewOpen ? guardPanel("페이지 검토", pageReviewOpen, () => setPageReviewOpen(false), <Suspense fallback={null}>
          <StudioPageReviewPanel
            open
            onClose={() => setPageReviewOpen(false)}
            pages={pages.map((page, index) => ({
              id: page.id,
              label: pageDisplayName(page, index),
              review: page.review,
            }))}
            currentPageId={currentPageId}
            onSelectPage={setCurrentPageId}
            onPatchReview={patchPageReview}
          />
      </Suspense>) : null}
    </>
  );
});

export const StudioScrollScenarioPreviewPanelStack = memo(function StudioScrollScenarioPreviewPanelStack({
  composeWorkAssetPreviewPage,
  currentPageId,
  pages,
  scenarioApplyTarget,
  scenarioBusy,
  scenarioError,
  scenarioImageReferenceAssetOptions,
  scenarioImageReferenceDocument,
  scenarioImageReferenceMissingCount,
  scenarioImageReferencesLoading,
  scenarioOpen,
  scenarioProgress,
  scenarioRegeneratingIndex,
  scenarioResult,
  scenarioSceneCountHint,
  scenarioStageLabel,
  scenarioStoryText,
  scrollPreview: { open: scrollPreviewOpen, documentEpoch: scrollPreviewDocumentEpoch, onOpenPin, theme },
  readerPreviewOpen,
  setScenarioOpen,
  setScenarioImageReferenceDocument,
  setScenarioSceneCountHint,
  setScenarioStoryText,
  setScrollPreviewOpen,
  setReaderPreviewOpen,
  textAiConfigured,
  stableHandlers,
}: StudioScrollScenarioPreviewPanelStackProps) {
  // 호스트와 같은 개인 이미지 경로 판정(쓸 경로가 없으면 버튼을 끄고 키 안내를 보인다).
  const personalImageRoute = useStudioPersonalImageRoute();
  const [pinReturn, setPinReturn] = useState<{ epoch: number; point: ScrollPreviewPinReturn }>();
  const {
    onApplyScenarioPreview,
    onCancelScenario,
    onChangeScenarioScene,
    onDiscardScenarioPreview,
    onGenerateScenario,
    onGenerateScenarioImages,
    onImportScenarioProductionPlan,
    onRegenerateScenarioImage,
    onRemoveScenarioScene,
    onScenarioApplyTargetChange,
    setCurrentPageId,
  } = stableHandlers;

  useEffect(
    () =>
      subscribeStudioAiComicComposerOpenRequest((handoff) => {
        setScenarioStoryText(handoff.storyText);
        setScenarioSceneCountHint(
          handoff.totalCuts >= 2 && handoff.totalCuts <= 10 ? handoff.totalCuts : undefined
        );
        onImportScenarioProductionPlan(handoff);
        setScenarioOpen(true);
      }),
    [
      onImportScenarioProductionPlan,
      setScenarioOpen,
      setScenarioSceneCountHint,
      setScenarioStoryText,
    ]
  );

  return (
    <>
      {scrollPreviewOpen ? guardPanel("스크롤 미리보기", scrollPreviewDocumentEpoch, () => setScrollPreviewOpen(false), <Suspense fallback={<ScrollPreviewLoadingOverlay />}>
          <StudioScrollPreviewPanel
            key={scrollPreviewDocumentEpoch}
            open
            onOpenFeedbackPin={onOpenPin}
            initialPinReturn={pinReturn && pinReturn.epoch === scrollPreviewDocumentEpoch ? pinReturn.point : undefined}
            onClose={(nextReturn) => {
              setPinReturn(nextReturn && { epoch: scrollPreviewDocumentEpoch, point: nextReturn });
              setScrollPreviewOpen(false);
            }}
            pages={pages.map(composeWorkAssetPreviewPage)} sourcePages={pages} theme={theme}
            currentPageId={currentPageId}
            onSelectPage={setCurrentPageId}
          />
      </Suspense>) : null}

      {readerPreviewOpen ? guardPanel("독자 미리보기", readerPreviewOpen, () => setReaderPreviewOpen(false), <Suspense fallback={<ScrollPreviewLoadingOverlay />}>
          <ReaderPreviewPanel
            open
            onClose={() => setReaderPreviewOpen(false)}
            pages={pages.map(composeWorkAssetPreviewPage)} sourcePages={pages} theme={theme}
            currentPageId={currentPageId}
            onSelectPage={(id) => {
              setCurrentPageId(id);
              setReaderPreviewOpen(false);
            }}
          />
      </Suspense>) : null}

      {scenarioOpen ? guardPanel("시나리오 자동 생성", scenarioOpen, () => setScenarioOpen(false), <Suspense fallback={<ScenarioAutoLayoutLoadingOverlay />}>
          <StudioScenarioAutoLayoutPanel
            open
            onClose={() => setScenarioOpen(false)}
            textConfigured={textAiConfigured}
            imageConfigured={personalImageRoute}
            storyText={scenarioStoryText}
            onStoryTextChange={setScenarioStoryText}
            sceneCountHint={scenarioSceneCountHint}
            onSceneCountHintChange={setScenarioSceneCountHint}
            applyTarget={scenarioApplyTarget}
            onApplyTargetChange={onScenarioApplyTargetChange}
            busy={scenarioBusy}
            stageLabel={scenarioStageLabel}
            progress={scenarioProgress}
            error={scenarioError}
            imageReferenceAssetOptions={scenarioImageReferenceAssetOptions}
            imageReferenceDocument={scenarioImageReferenceDocument}
            imageReferenceMissingCount={scenarioImageReferenceMissingCount}
            imageReferencesLoading={scenarioImageReferencesLoading}
            onImageReferenceDocumentChange={setScenarioImageReferenceDocument}
            preview={scenarioResult?.items ?? null} comicContext={scenarioResult?.comicContext}
            textProvenance={scenarioResult?.textAiProvenance ?? null}
            onGenerate={onGenerateScenario}
            onGenerateImages={onGenerateScenarioImages}
            onChangeScene={onChangeScenarioScene}
            onRemoveScene={onRemoveScenarioScene}
            onRegenerateScene={onRegenerateScenarioImage}
            regeneratingIndex={scenarioRegeneratingIndex}
            onCancel={onCancelScenario}
            onApply={onApplyScenarioPreview}
            onDiscard={onDiscardScenarioPreview}
          />
      </Suspense>) : null}
    </>
  );
});
