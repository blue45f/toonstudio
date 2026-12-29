import "../scene-3d/viewport-ui/studio-3d-reference-workspace.css";
// The legacy editor still reuses one mutable host object. Keep this shell out of React Compiler
// memoization until the remaining document/session controllers stop mutating that identity.

import { SlidersHorizontal, Compass, X } from "lucide-react";
import { useCallback, useLayoutEffect, useMemo, useReducer, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useInRouterContext, useNavigate } from "react-router-dom";

import { StudioToolArtwork } from "../tool-artwork/StudioToolArtwork";
import { STUDIO_3D_ACTION_LABELS } from "../scene-3d/viewport-ui/studio-3d-terminology";
import { useStudio3dVisualViewport } from "../scene-3d/viewport-ui/useStudio3dVisualViewport";
import { PageMotionExplainerBanner } from "@/shared/components/PageMotionExplainerBanner";
import "./studio-bg3d-mobile-workspace.css";
import "../scene-3d/viewport-ui/studio-3d-illustrated-chrome.css";

import type { MouseEventHandler, ReactNode, RefObject } from "react";

import type { StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";
import { translateCurrentStaticSourceText, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import type { StudioWebXrSessionState } from "../studio-webxr-session";
import type { Bg3dShelfStageId } from "./StudioBg3dAssetShelf";
import { StudioBg3dEditorSidebar } from "./StudioBg3dEditorSidebar";
import { StudioBg3dEditorViewport } from "./StudioBg3dEditorViewport";
import { useStageActorDetailMemory } from "./useStageActorDetailView";
import { StageDialoguePairBoundary, type StageDialogueHistory } from "./StageDialoguePairBoundary";
import { StageHandSelectionBoundary } from "./StageHandSelectionBoundary";
import { StudioStageFramingTraceBoundary } from "./StudioStageFramingTrace";
import { StudioBg3dCaptureInteractionBoundary } from "./StudioBg3dCaptureInteractionBoundary";
import { StudioBg3dProfessionalWorkspace } from "./StudioBg3dProfessionalWorkspace";
import { notifyStudioBg3dViewportLayoutChange } from "./studio-bg3d-viewport-layout-events";
import { StudioBg3dHeaderMenu } from "./StudioBg3dHeaderMenu";
import { StudioStageCameraHistory } from "./StudioStageCameraHistory";
import { StudioBg3dReadinessBadge } from "./StudioBg3dReadinessBadge";
import { StudioBg3dSceneAssistantWorkspace } from "./StudioBg3dSceneAssistantWorkspace";
import { StudioStageArrivals } from "./StudioStagePoseArrival";
import { StudioBg3dStoryCamera } from "./StudioBg3dStoryCamera";
import { StudioBg3dWebglRecoveryNotice } from "./StudioBg3dWebglRecoveryNotice";
import { StudioUnifiedStageInspector } from "./StudioUnifiedStageInspector";
import { applyStageTemplatePose, supportsStageTemplatePose } from "./studio-stage-template-pose";
import { executeShelfEntryOnHost } from "./studio-stage-actor-spawner";
import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";
import type { StudioBg3dReadinessSnapshot } from "./studio-bg3d-readiness-state";
import type { StudioBg3dResourceRecoveryPorts } from "./studio-bg3d-resource-recovery-host";
import type { StudioBg3dOutputPreviewPorts } from "./studio-bg3d-output-preview";

import type { StudioBg3dDetailTab, StudioBg3dSceneAssistantHost } from "./StudioBg3dSceneAssistantWorkspace";
import { StudioBg3dSceneOutliner } from "./StudioBg3dSceneOutliner";
import {
  STUDIO_BG3D_CONTROL_BUTTON,
  STUDIO_BG3D_ICON_BUTTON,
  studioBg3dClassNames,
} from "./studio-bg3d-editor-ui";

import type { StudioBg3dSceneOutlinerController } from "./studio-bg3d-scene-outliner-controller";
import type { StudioBg3dCaptureAdapter } from "./studio-bg3d-capture-adapter";
import type {
  StudioBg3dWebtoonAtmospherePreset,
  StudioBg3dWebtoonAtmospherePresetId,
} from "./studio-bg3d-lighting-studio";
import {
  buildReshootRestorePayload,
  getBakedManuscriptCutLayerForCut,
  saveBakedManuscriptCutLayer,
  type BakedManuscriptCutLayer,
  type Scene3DCaptureCameraSnapshot,
  type Scene3DCaptureSnapshot,
  type Stage3DMode,
} from "./studio-bg3d-live-ink-bake-bridge";
import { captureStudioBg3dLiveInkSnapshot } from "./studio-bg3d-live-ink-viewport-capture";
import {
  DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
  type StudioBg3dCameraSettings,
  type StudioBg3dSceneDocument,
} from "./studio-bg3d-scene-document";
import type { StudioBg3dSectionCapSummary } from "./studio-bg3d-section-cap-coordination";
import type { StageShotFileAction } from "./studio-stage-shot-file";
import { StudioBg3dInsertProgress } from "./StudioBg3dInsertProgress";
import { StudioBg3dLayoutFlagsProvider } from "./StudioBg3dLayoutFlags";
import { resolveBg3dEnginePanelState, useBg3dLayoutFlagsRegistry } from "./studio-bg3d-layout-flags";
import { preventStudioBg3dInsertRepeat } from "./studio-bg3d-return-focus";
import { StudioBg3dInsertTask } from "./studio-bg3d-insert-task";
import {
  DEFAULT_BG3D_WALL_CUTAWAY_CONFIG,
  type Bg3dWallCutawayConfig,
} from "./studio-bg3d-wall-cutaway-runtime";
import type { StudioBackground3DProps, StudioBg3dExperienceMode } from "./StudioBackground3DTypes";
import { readStorySceneCues } from "../scene-3d/story-scene-cues";
import { StoryRenderCapture, captureStoryRender } from "./story-render-input";

interface StudioBg3dShotBatchProgress {
  readonly sceneFile?: StageShotFileAction;
  readonly stage: "render" | "contact" | "archive";
  readonly completed: number;
  readonly total: number;
}

export interface StudioBg3dEditorModalHost extends StageDialogueHistory, Pick<StudioBg3dSceneAssistantHost,
  "isRestoringScene" | "operation" | "cutWorkId" | "cutDocumentKey" | "cutCopy" | "frozenCut"
  | "cameraFrameLocked" | "captureInFlightRef" | "isTransforming" | "placementActive" | "placementSession"
  | "renderingThumbnail" | "isUploadingModel"
>,
  Pick<StudioStageSpawnerHostLike, "beginStageImport" | "importMarketplaceModelFiles"> {
  readonly open: boolean;
  readonly webXrRendererLifetimeRetained: boolean;
  readonly modalDialogRef: RefObject<HTMLDivElement | null>;
  readonly isBatchRenderingShots: boolean;
  readonly shotBatchProgress: StudioBg3dShotBatchProgress | null;
  readonly shotBatchAbortRef: RefObject<AbortController | null>;
  readonly isCapturing: boolean;
  readonly ltInsertAbortRef?: StudioBg3dEditorHostBag["ltInsertAbortRef"];
  readonly deletingModelId: string | null;
  readonly webXrSessionState: StudioWebXrSessionState;
  readonly requestUserClose: () => void | Promise<true | void>;
  readonly handleInsert?: StudioBg3dSceneAssistantHost["handleInsert"];
  readonly groundSelectedEntity?: StudioBg3dEditorHostBag["groundSelectedEntity"];
  readonly hasGroundTarget?: StudioBg3dEditorHostBag["hasGroundTarget"];
  readonly onInsert?: StudioBackground3DProps["onInsert"];
  readonly outlinerController: StudioBg3dSceneOutlinerController;
  readonly sharedStageSessionScopeKey?: string;
  readonly modalAssetSessionRef?: StudioBg3dEditorHostBag["modalAssetSessionRef"];
  readonly recoveryScope?: StudioBackground3DProps["recoveryScope"];
  readonly readinessState?: StudioBg3dReadinessSnapshot;
  readonly resourceRecovery?: StudioBg3dResourceRecoveryPorts;
  readonly outputPreview?: StudioBg3dOutputPreviewPorts;
  readonly cameraNavigation?: StudioBg3dEditorHostBag["cameraNavigation"];
  readonly framingPreviews?: StudioBg3dSceneAssistantHost["framingPreviews"];
  readonly [key: string]: unknown;
}

interface StudioBg3dEditorModalProps {
  readonly children?: ReactNode;
  readonly h: StudioBg3dEditorModalHost;
}

export function StudioBg3dEditorModal(props: StudioBg3dEditorModalProps) {
  "use no memo";
  return useInRouterContext() ? <RoutedEditor {...props} /> : <EditorDialog {...props} />;
}

function RoutedEditor(props: StudioBg3dEditorModalProps) {
  "use no memo";
  const navigate = useNavigate();
  return <EditorDialog {...props} navigate={navigate} />;
}

const modelerPath = "/studio/3d/dcc/model";

function EditorDialog({ h, children, navigate }: StudioBg3dEditorModalProps & {
  readonly navigate?: ReturnType<typeof useNavigate>;
}) {
  "use no memo";
  const bt = useBilingual("StudioBg3dEditorModal");
  const {
    open,
    webXrRendererLifetimeRetained,
    modalDialogRef,
    isBatchRenderingShots,
    shotBatchProgress,
    shotBatchAbortRef,
    isCapturing: capturePresentationBusy,
    deletingModelId,
    webXrSessionState,
    requestUserClose,
    updateCameraLens,
  } = h;
  const framingCaptureOwner = h.framingPreviews?.isCaptureOwner?.() === true;
  const previewCaptureOwner = framingCaptureOwner || h.outputPreview?.isCaptureOwner?.() === true;
  const isCapturing = capturePresentationBusy || previewCaptureOwner;
  // 일반 클릭과 Enter만 현재 편집기를 떠난다. 새 탭·드래그·링크 복사는 브라우저에 맡긴다.
  const openModeler: MouseEventHandler<HTMLElement> = event => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target instanceof Element ? event.target.closest("a") : null;
    if (!link || link.origin !== window.location.origin || !link.pathname.endsWith(modelerPath)
      || (link.target && link.target !== "_self") || link.hasAttribute("download")) return;
    event.preventDefault();
    if (isCapturing || isBatchRenderingShots || h.framingPreviews?.isCaptureOwner?.() || h.outputPreview?.isCaptureOwner?.()) return;
    const { href, search, hash } = link;
    void Promise.resolve(h.requestUserClose()).then(closed => {
      if (!closed) return;
      if (navigate) void navigate(modelerPath + search + hash);
      else window.location.assign(href);
    });
  };
  const [urlRequestedStage] = useState<string>(() => {
    if (readStorySceneCues()) return "shot";
    if (typeof h.initialUnifiedStage === "string" && h.initialUnifiedStage.trim()) {
      return h.initialUnifiedStage.trim();
    }
    if (typeof window !== "undefined") {
      try {
        return new URLSearchParams(window.location.search).get("stage")?.trim() ?? "";
      } catch {
        return "";
      }
    }
    return "";
  });
  const hasUrlStageRequest = ["build", "pose", "shot", "ink", "live-ink"].includes(urlRequestedStage);
  const [experienceMode, setExperienceMode] = useState<StudioBg3dExperienceMode>(() =>
    h.defaultExperienceMode === "pro" || hasUrlStageRequest ? "pro" : "simple",
  );
  const [activeUnifiedStage, setActiveUnifiedStage] = useState<Bg3dShelfStageId>(() => {
    if (urlRequestedStage === "pose" || urlRequestedStage === "shot" || urlRequestedStage === "ink") {
      return urlRequestedStage;
    }
    if (urlRequestedStage === "live-ink") return "ink";
    return "build";
  });
  const [initialInspectorRequested, setInitialInspectorRequested] = useState(false);
  // 정밀 편집에 이미 들어와 있어도 세부 도구를 부르면 간편 속성 대신 전체 속성을 연다.
  const [detailRequest, setDetailRequest] = useState(0);
  const openDetails = (tab: StudioBg3dDetailTab) => {
    if (h.framingPreviews?.isCaptureOwner?.()) return;
    setActiveUnifiedStage(({ models: "pose", view: "shot", lt: "ink", templates: "build" } as const)[tab]);
    setInitialInspectorRequested(true);
    setDetailRequest(value => value + 1);
    setExperienceMode("pro");
  };
  const [, refreshViewport] = useReducer((version: number) => version + 1, 0);
  const [liveCaptureSnapshot, setLiveCaptureSnapshot] = useState<Scene3DCaptureSnapshot | null>(null);
  const [isLiveCapturing, setIsLiveCapturing] = useState(false);
  const [localWallCutawayConfig, setLocalWallCutawayConfig] = useState<Bg3dWallCutawayConfig>(
    DEFAULT_BG3D_WALL_CUTAWAY_CONFIG,
  );
  const resolvedTargetDocumentId = useMemo(() => {
    const cutDocKey = typeof h.cutDocumentKey === "string" && h.cutDocumentKey.trim()
      ? h.cutDocumentKey.trim()
      : null;
    const scope = typeof h.sharedStageSessionScopeKey === "string" && h.sharedStageSessionScopeKey.trim()
      ? h.sharedStageSessionScopeKey.trim()
      : null;
    const recovery = h.recoveryScope as { readonly projectId?: string; readonly cutId?: string } | undefined;
    const recoveryKey = recovery?.projectId?.trim() || recovery?.cutId?.trim() || null;
    return cutDocKey ?? scope ?? recoveryKey ?? "studio-manuscript-active";
  }, [h.cutDocumentKey, h.recoveryScope, h.sharedStageSessionScopeKey]);
  const resolvedTargetCutIndex = useMemo(() => {
    const candidate = h.activeCutIndex;
    return typeof candidate === "number" && Number.isInteger(candidate) && candidate >= 0 ? candidate : 0;
  }, [h.activeCutIndex]);
  const detailMemory = useStageActorDetailMemory(h, JSON.stringify([resolvedTargetDocumentId, resolvedTargetCutIndex]));
  const [lastBakedLayer, setLastBakedLayer] = useState<BakedManuscriptCutLayer | null>(() =>
    getBakedManuscriptCutLayerForCut(resolvedTargetDocumentId, resolvedTargetCutIndex),
  );
  const sceneDoc = (h.sceneBaseDocument as StudioBg3dSceneDocument | undefined)
    ?? DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT;
  const wallCutawayConfig = (h.wallCutawayConfig as Bg3dWallCutawayConfig | undefined)
    ?? localWallCutawayConfig;
  const setWallCutawayConfig = useCallback(
    (next: Bg3dWallCutawayConfig) => {
      setLocalWallCutawayConfig(next);
      const setter = h.setWallCutawayConfig as ((config: Bg3dWallCutawayConfig) => void) | undefined;
      setter?.(next);
    },
    [h],
  );
  const activeWebtoonAtmosphereId =
    (h.activeWebtoonAtmosphereId as StudioBg3dWebtoonAtmospherePresetId | null | undefined) ?? null;
  const handleApplyWebtoonAtmosphere = useCallback(
    (preset: StudioBg3dWebtoonAtmospherePreset) => {
      const applyFn = h.applyWebtoonAtmospherePreset as
        | ((value: StudioBg3dWebtoonAtmospherePreset) => void)
        | undefined;
      applyFn?.(preset);
    },
    [h],
  );
  const handleRequestLiveCapture = useCallback(
    async (stage: Stage3DMode): Promise<Scene3DCaptureSnapshot | null> => {
      const captureRef = h.captureRef as
        | RefObject<{ readonly adapter?: StudioBg3dCaptureAdapter } | null>
        | undefined;
      const adapter = captureRef?.current?.adapter ?? null;
      if (!adapter) return liveCaptureSnapshot;
      setIsLiveCapturing(true);
      try {
        const viewportApi = (
          h.viewportApiRef as RefObject<{ readonly readView?: () => StudioBg3dCameraSettings } | null> | undefined
        )?.current;
        const liveView = viewportApi?.readView?.() ?? sceneDoc.camera;
        const liveCamera: Scene3DCaptureCameraSnapshot = {
          position: [liveView.position[0], liveView.position[1], liveView.position[2]],
          target: [liveView.target[0], liveView.target[1], liveView.target[2]],
          fovDegrees: liveView.fovDegrees,
        };
        const customModels = Array.isArray(h.customModels)
          ? (h.customModels as ReadonlyArray<{ readonly modelId?: string; readonly id?: string }>)
          : [];
        const primitives = Array.isArray(h.primitives)
          ? (h.primitives as ReadonlyArray<{ readonly id?: string }>)
          : [];
        const sharedCharacters = Array.isArray(h.sharedCharacters)
          ? (h.sharedCharacters as ReadonlyArray<{ readonly elementId?: string }>)
          : [];
        const assetIds = [
          ...customModels.map((item) => item.modelId ?? item.id ?? ""),
          ...sharedCharacters.map((item) => item.elementId ?? ""),
          ...primitives.map((item) => item.id ?? ""),
        ].filter((id) => id.trim().length > 0);
        const snapshot = await captureStudioBg3dLiveInkSnapshot({
          adapter,
          document: sceneDoc,
          sceneId: resolvedTargetDocumentId,
          cameraId: sceneDoc.activeShotId ?? "main-camera",
          stage,
          liveCamera,
          atmospherePresetId: activeWebtoonAtmosphereId,
          assetIds,
          includeSceneDocumentJson: true,
        });
        setLiveCaptureSnapshot(snapshot);
        return snapshot;
      } finally {
        setIsLiveCapturing(false);
      }
    },
    [activeWebtoonAtmosphereId, h, liveCaptureSnapshot, resolvedTargetDocumentId, sceneDoc],
  );
  // 선화 미리보기는 재촬영용 사본이다. 원고용 레이어 생성과 적용은 편집기의 handleInsert가 맡는다.
  const saveReshoot = useCallback((layer: BakedManuscriptCutLayer) => {
    saveBakedManuscriptCutLayer(layer);
    setLastBakedLayer(layer);
  }, []);
  const handleRestoreReshootFromBakedLayer = useCallback(
    (layer: BakedManuscriptCutLayer) => {
      const payload = buildReshootRestorePayload(layer);
      if (payload.camera) {
        const nextCameraView: StudioBg3dCameraSettings = {
          ...sceneDoc.camera,
          position: [...payload.camera.position] as [number, number, number],
          target: [...payload.camera.target] as [number, number, number],
          fovDegrees: payload.camera.fovDegrees,
        };
        const viewportApi = (
          h.viewportApiRef as RefObject<{ readonly applyView?: (view: StudioBg3dCameraSettings) => boolean } | null> | undefined
        )?.current;
        viewportApi?.applyView?.(nextCameraView);
        const commitCamera = h.commitCameraViewCommand as
          | ((view: StudioBg3dCameraSettings, label?: string) => void)
          | undefined;
        commitCamera?.(nextCameraView, "3D 재촬영 구도 복원");
      }
      if (payload.atmospherePresetId) {
        const applyFn = h.applyWebtoonAtmospherePreset as
          | ((id: StudioBg3dWebtoonAtmospherePresetId) => void)
          | undefined;
        applyFn?.(payload.atmospherePresetId);
      }
    },
    [h, sceneDoc.camera],
  );
  const [viewportMount] = useState(() => {
    if (typeof document === "undefined") return null;
    const node = document.createElement("div");
    node.className = "contents";
    node.dataset.bg3dViewportMount = "true";
    return node;
  });
  const placeViewport = useCallback((anchor: HTMLSpanElement | null) => {
    if (!viewportMount) return;
    // 간편·정밀 전환은 배치만 바꾼다. 같은 캔버스와 그 GPU 장치는 편집기가 닫힐 때까지 유지한다.
    if (anchor) anchor.before(viewportMount);
    else viewportMount.remove();
  }, [viewportMount]);
  useLayoutEffect(() => notifyStudioBg3dViewportLayoutChange(viewportMount), [experienceMode, viewportMount]);
  const [pendingPose, setPendingPose] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const batchCancel = useRef<HTMLButtonElement>(null);
  const fileAction = isBatchRenderingShots ? shotBatchProgress?.sceneFile : undefined;
  const activeTask = !isBatchRenderingShots && !previewCaptureOwner && isCapturing ? h.ltInsertAbortRef?.current : null;
  const insertion = activeTask instanceof StudioBg3dInsertTask ? activeTask : null;
  const showActions = !isBatchRenderingShots && !insertion;
  useLayoutEffect(() => {
    // 도우미와 캔버스는 촬영 중 inert 상태라 헤더에서 중단할 수 있어야 한다.
    if (open && isBatchRenderingShots) batchCancel.current?.focus({ preventScroll: true });
  }, [open, isBatchRenderingShots]);
  useStudio3dVisualViewport(modalDialogRef, open);
  const registerLayoutFlag = useBg3dLayoutFlagsRegistry(modalDialogRef, open);
  const storyBlocked = !open || isCapturing || isLiveCapturing || isBatchRenderingShots
    || deletingModelId !== null || h.isRestoringScene === true || h.physicsInteractionLocked === true;
  const hasContent = [h.primitives, h.customModels, h.sharedCharacterCaptureElementIds]
    .some(items => Array.isArray(items) && items.length > 0);
  const insertBlocked = storyBlocked || Boolean(h.cutCopy) || (!hasContent && !h.mayApplyEmptySharedStageMutation)
    || Boolean(h.placementActive || h.insertBlocked || h.immersiveSceneActive
      || h.sharedStageUpdateBlockedReason || h.sixPassLtInsertUnavailableReason);
  const sceneRevision = useRef(0);
  useLayoutEffect(() => {
    sceneRevision.current++;
    return () => { sceneRevision.current++; };
  }, [storyBlocked, sceneDoc, resolvedTargetDocumentId, resolvedTargetCutIndex, h.primitives, h.customModels, h.captureRef]);
  if (!open && !webXrRendererLifetimeRetained) return null;
  const storyCapture = storyBlocked ? null : async (signal: AbortSignal) => {
      const capture = h.captureRef as RefObject<{ readonly adapter?: StudioBg3dCaptureAdapter } | null> | undefined;
      const adapter = capture?.current?.adapter;
      if (!adapter || h.outputPreview?.isCaptureOwner?.() || h.framingPreviews?.isCaptureOwner?.()) throw new Error("3D 화면이 아직 준비되지 않았어요.");
      const start = sceneRevision.current;
      const viewport = h.viewportApiRef as RefObject<{ readonly readView?: () => StudioBg3dCameraSettings } | null> | undefined;
      const camera = () => JSON.stringify(viewport?.current?.readView?.() ?? sceneDoc.camera);
      const before = camera();
      const image = await captureStoryRender(adapter, sceneDoc.background.color, signal);
      if (start !== sceneRevision.current || capture?.current?.adapter !== adapter || h.outputPreview?.isCaptureOwner?.() || h.framingPreviews?.isCaptureOwner?.()
        || before !== camera()) throw new Error("캡처 중 장면이 변경됐어요.");
      return image;
    };
  const viewportSlot = <span hidden ref={placeViewport} />;

  const title = experienceMode === "simple"
    ? translateCurrentStaticSourceText(
        "domains.creator.bg3d.StudioBg3dEditorModal",
        "ko",
        "장면 도우미",
      )
    : translateCurrentStaticSourceText(
        "domains.creator.bg3d.StudioBg3dEditorModal",
        "ko",
        "정밀 3D 편집",
      );
  const description = experienceMode === "simple"
    ? translateCurrentStaticSourceText(
        "domains.creator.bg3d.StudioBg3dEditorModal",
        "ko",
        "장소를 고르고 구도를 맞춘 뒤 현재 컷에 바로 적용하세요.",
      )
    : translateCurrentStaticSourceText(
        "domains.creator.bg3d.StudioBg3dEditorModal",
        "ko",
        "계층, 재질, 물리, 렌더 출력을 정밀하게 편집해요.",
      );

  const engineReady = h.readinessState?.phase === "ready";
  const stageImportReady = engineReady && !storyBlocked && !h.cutCopy && !h.frozenCut && !h.isTransforming
    && !h.isUploadingModel && !h.placementActive && h.placementSession?.phase !== "preview" && !h.immersiveSceneActive;
  const targetKey = JSON.stringify([resolvedTargetDocumentId, resolvedTargetCutIndex, h.sharedStageSessionScopeKey,
    h.operation, h.cutWorkId, h.recoveryScope?.pageId, h.recoveryScope?.elementId, h.cutCopy?.source.bundleId, h.cutCopy?.frameId]);
  const roomPlacement = open && h.importMarketplaceModelFiles && h.beginStageImport ? {
    host: h, refresh: refreshViewport, ready: stageImportReady,
    readRevision: () => h.historyCommandTimelineRef?.current?.revision,
    sessionKey: JSON.stringify([targetKey, h.cutDocumentKey, h.modalAssetSessionRef?.current?.epoch]),
  } : undefined;
  // 간편 화면과 좁은 정밀 화면에서는 준비가 끝나면 엔진 이름을 접고, 오류·저화질 안내는 유지한다.
  const quietEngine = experienceMode === "simple" && engineReady && !h.resourceRecovery?.lowQualityActive;
  const openTemplates = () => {
    const assistant = h as unknown as StudioBg3dSceneAssistantHost;
    if (assistant.handlePanelTabChange) assistant.handlePanelTabChange("templates");
    else assistant.setActivePanelTab("templates");
    openDetails("templates");
  };
  const showCameraHistory = Boolean(experienceMode === "simple" && hasContent && h.cameraNavigation && !detailMemory.bookmark && showActions);
  return (
    <div ref={modalDialogRef} onKeyDownCapture={preventStudioBg3dInsertRepeat}
      aria-hidden={!open || undefined} aria-modal={open ? "true" : undefined}
      aria-labelledby="studio-bg3d-dialog-title" aria-describedby="studio-bg3d-dialog-description"
      data-testid="studio-bg3d-dialog" data-studio-3d-reference="tooncraft"
      data-studio-bg3d-workspace={experienceMode === "simple" ? "scene-assistant-v1" : "professional-v2"}
      data-studio-bg3d-experience={experienceMode} data-bg3d-engine-panel={resolveBg3dEnginePanelState(open, h)}
      hidden={!open} inert={!open ? true : undefined}
      className="fixed inset-0 z-[80] max-lg:overflow-y-auto max-lg:overscroll-contain bg-scrim/95 p-2 text-fg sm:p-4"
      role={open ? "dialog" : undefined} tabIndex={-1}
      style={{
        paddingTop: "max(0.5rem, env(safe-area-inset-top))",
        paddingBottom: "max(0.5rem, env(safe-area-inset-bottom))",
        paddingLeft: "max(var(--bg3d-side-gutter, 0.5rem), env(safe-area-inset-left))",
        paddingRight: "max(var(--bg3d-side-gutter, 0.5rem), env(safe-area-inset-right))",
      }}
    >
      {children}
      <div className="mx-auto flex h-full max-h-full max-w-[1800px] flex-col max-lg:overflow-x-hidden max-lg:overflow-y-auto max-lg:overscroll-contain lg:overflow-hidden rounded-2xl border border-line bg-panel shadow-2xl">
        <header
          onClickCapture={openModeler}
          data-bg3d-workspace-header="true"
          data-bg3d-header-layout="compact-two-row"
          data-has-camera-history={showCameraHistory || undefined}
          className="flex shrink-0 flex-wrap items-center justify-between gap-x-2 gap-y-1.5 border-b border-line px-2.5 py-1.5 sm:flex-nowrap sm:items-center sm:gap-3 sm:px-5 sm:py-3"
        >
          <div
            data-bg3d-header-title="true"
            className="order-1 flex min-w-0 flex-1 items-center gap-2 sm:flex-initial sm:gap-2.5"
          >
            <StudioToolArtwork tool="environment" className="shrink-0 [--studio-tool-art-size:26px] sm:[--studio-tool-art-size:38px]" />
            <div className="min-w-0">
              <h2
                id="studio-bg3d-dialog-title"
                className="truncate text-sm font-bold tracking-tight text-fg sm:mt-0.5 sm:text-xl"
              >
                {title}
              </h2>
              <p id="studio-bg3d-dialog-description" className="sr-only">
                {description}
              </p>
            </div>
          </div>
          {h.readinessState ? (
            <div
              data-bg3d-header-status-row="true"
              className={quietEngine ? "sr-only"
                : studioBg3dClassNames(
                  "order-3 flex w-full min-w-0 items-center justify-between gap-1.5 sm:order-2 sm:ml-auto sm:w-auto sm:shrink-0 sm:justify-end",
                  engineReady && !h.resourceRecovery?.lowQualityActive && "max-sm:sr-only",
                )}
            >
              <StudioBg3dReadinessBadge
                readiness={h.readinessState}
                lowQualityActive={Boolean(h.resourceRecovery?.lowQualityActive)}
                exposeLegacyActiveBackendTestId={experienceMode === "simple"}
                disableReturnTo2d={isCapturing || deletingModelId !== null}
                onReturnTo2d={engineReady ? undefined : h.resourceRecovery?.returnTo2d ?? requestUserClose}
              />
            </div>
          ) : null}
          <div
            data-bg3d-header-actions="true"
            data-has-camera-history={showCameraHistory || undefined}
            className={studioBg3dClassNames(
              // 진행률이 모드 선택기를 대신해도 카메라의 뷰포트 높이와 투영 행렬은 유지한다.
              "order-2 flex min-h-[calc(2.75rem+2px)] shrink-0 items-center gap-1.5 sm:order-3 sm:min-h-[calc(3rem+2px)] sm:gap-2",
              (!h.readinessState || quietEngine) && "sm:ml-auto",
            )}
          >
            {showCameraHistory && h.cameraNavigation && (
              <StudioStageCameraHistory h={h} controller={h.cameraNavigation.controller}
                activeShotId={sceneDoc.activeShotId ?? null} busy={storyBlocked} />
            )}
            {showActions && <div
              className="flex shrink-0 items-center rounded-lg border border-line bg-card p-0 sm:p-0.5"
              role="group"
              aria-label={translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dEditorModal", "ko", "3D 편집 모드")}
            >
              {experienceMode === "simple" ? null : <button
                type="button"
                aria-pressed={false}
                disabled={framingCaptureOwner}
                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md px-2 text-xs font-bold whitespace-nowrap text-fg-2 hover:text-fg aria-pressed:bg-accent-soft aria-pressed:text-fg sm:px-3"
                onClick={() => {
                  setInitialInspectorRequested(false);
                  setExperienceMode("simple");
                }}
              >
                <Compass size={12} className="mr-1 hidden sm:inline" aria-hidden />
                <span className="hidden sm:inline">장면 도우미</span>
                <span className="sm:hidden">간편</span>
              </button>}
              <button
                type="button"
                aria-pressed={experienceMode === "pro"}
                disabled={framingCaptureOwner}
                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md px-2 text-xs font-bold whitespace-nowrap text-fg-2 hover:text-fg aria-pressed:bg-accent-soft aria-pressed:text-fg sm:px-3"
                onClick={() => setExperienceMode("pro")}
              >
                <SlidersHorizontal size={12} className="mr-1 hidden sm:inline" aria-hidden />
                <span className="hidden sm:inline">정밀 편집</span>
                <span className="sm:hidden">정밀</span>
              </button>
            </div>}
            {insertion ? <StudioBg3dInsertProgress task={insertion} /> : fileAction ? (
              <>
                <span data-testid="bg3d-batch-progress" role="status" className="text-xs font-semibold text-fg">
                  {fileAction.phase === "saving" ? bt("파일 저장 중", "Saving file")
                    : fileAction.phase === "cancelling" ? bt("저장 취소 중", "Cancelling")
                    : bt("구도 복원 중", "Restoring view")}
                </span>
                <button type="button" ref={batchCancel} data-testid="bg3d-batch-cancel" data-bg3d-initial-focus="true"
                  aria-label={bt("파일 저장 취소", "Cancel file export")} aria-disabled={fileAction.phase !== "saving"}
                  className={studioBg3dClassNames(STUDIO_BG3D_CONTROL_BUTTON, "border-line bg-card text-fg hover:bg-raised aria-disabled:text-fg-2")}
                  onClick={fileAction.phase === "saving" ? fileAction.cancel : undefined}>
                  <X size={14} aria-hidden className="hidden sm:inline" />
                  {bt("취소", "Cancel")}
                </button>
              </>
            ) : isBatchRenderingShots ? (
              <>
                <span data-testid="bg3d-batch-progress" className="text-xs font-semibold tabular-nums text-fg" role="status" aria-live="polite">
                  {shotBatchProgress?.stage === "contact" ? bt("모아보기", "Overview")
                    : shotBatchProgress?.stage === "render"
                    ? translateCurrentStaticSourceText(
                        "domains.creator.bg3d.StudioBg3dEditorModal",
                        "ko",
                        "컷 렌더",
                      )
                    : translateCurrentStaticSourceText(
                        "domains.creator.bg3d.StudioBg3dEditorModal",
                        "ko",
                        "ZIP 생성",
                      )}{" "}
                  {shotBatchProgress?.completed ?? 0}/{shotBatchProgress?.total ?? 0}
                </span>
                <button
                  ref={batchCancel}
                  data-testid="bg3d-batch-cancel"
                  data-bg3d-initial-focus="true"
                  type="button"
                  className={studioBg3dClassNames(
                    STUDIO_BG3D_CONTROL_BUTTON,
                    "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
                  )}
                  onClick={() => shotBatchAbortRef.current?.abort()}
                >
                  <X size={14} aria-hidden className="hidden sm:inline" />
                  <span aria-hidden="true" className="sm:hidden">{bt("취소", "Cancel")}</span>
                  <span className="sr-only sm:not-sr-only">{translateCurrentStaticSourceText(
                    "domains.creator.bg3d.StudioBg3dEditorModal",
                    "ko",
                    "일괄 렌더 취소",
                  )}</span>
                </button>
              </>
            ) : null}
            {showActions && (
              <StudioBg3dHeaderMenu modelerPath={modelerPath} routed={Boolean(navigate)}
                locked={framingCaptureOwner} guideOpen={guideOpen} onGuideOpenChange={setGuideOpen}
                onOpenTemplates={experienceMode === "simple" ? openTemplates : undefined} />
            )}
            {showActions && (
              <button
                type="button"
                aria-label={translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dEditorModal", "ko", "닫기")}
                data-bg3d-initial-focus="true" aria-keyshortcuts="Escape"
                data-app-tooltip-exclude={!isCapturing && deletingModelId === null && webXrSessionState.status === "idle"}
                title={isCapturing || deletingModelId !== null
                  ? translateCurrentStaticSourceText(
                      "domains.creator.bg3d.StudioBg3dEditorModal",
                      "ko",
                      "진행 중인 작업이 끝난 뒤 닫을 수 있어요",
                    )
                  : webXrSessionState.status !== "idle" && webXrSessionState.status !== "error"
                    ? translateCurrentStaticSourceText(
                        "domains.creator.bg3d.StudioBg3dEditorModal",
                        "ko",
                        "AR·VR 미리보기를 종료하고 닫기",
                      )
                    : bt("닫기 (Esc)", "Close (Esc)")}
                className={STUDIO_BG3D_ICON_BUTTON}
                disabled={isCapturing}
                aria-disabled={deletingModelId !== null || undefined}
                onClick={requestUserClose}
              >
                <X size={17} aria-hidden />
              </button>
            )}
          </div>
        </header>
        {experienceMode === "pro" && h.cutCopy && <p role="status"
          className="shrink-0 border-b border-line bg-card px-3 py-1.5 text-xs leading-relaxed text-fg [word-break:keep-all]">
          {bt("다른 컷을 선택했어요. 장면 도우미의 작화 적용에서 넣을 컷을 확인해 주세요.",
            "Another panel is selected. Confirm the destination in the scene assistant before applying.")}
        </p>}
        <div id="bg3d-motion-guide-region" hidden={!guideOpen} onClickCapture={openModeler}
          className="max-h-[42dvh] shrink-0 overflow-y-auto overscroll-contain border-b border-line px-3">
          {guideOpen ? (
            <div className="pb-2 pt-1">
              <PageMotionExplainerBanner
                id="bg3d-staging-guide"
                domain="3d"
                compact={false}
                defaultCollapsed={false}
                kicker="4초 3D 배경 가이드"
                heading="3D 공간을 돌려 구도와 투시를 고정한 뒤 선화를 굽습니다"
                summary="장면 배치, 눈높이·소실점 잠금, 시간대 조명을 맞추고 2D 원고 레이어로 바로 추출하는 흐름입니다."
                steps={[
                  {
                    id: "bg3d-place",
                    label: "공간·소품 배치",
                    detail: "교실·실내·거리 프리셋과 캐릭터 3D 포즈를 배치해요.",
                    previewTimeSec: 0,
                  },
                  {
                    id: "bg3d-camera",
                    label: "카메라·투시 잠금",
                    detail: "렌즈 화각, 눈높이, 단면 컷어웨이를 고르게 맞춰요.",
                    previewTimeSec: 1.4,
                  },
                  {
                    id: "bg3d-bake",
                    label: "2D 컷 선화 추출",
                    detail: "LT 선·톤 분리 결과를 캔버스 원고 레이어로 내보내요.",
                    previewTimeSec: 2.8,
                  },
                ]}
                cta={{ label: STUDIO_3D_ACTION_LABELS.openPrecisionModeler, href: modelerPath }}
                videoSrc="/brand/page-guides/bg3d-staging.mp4"
                posterSrc="/brand/atelier-editorial/pipeline-three-stage-transform.webp"
                posterAlt="3D 배경 배치에서 카메라 구도 고정, 2D 컷 선화 추출로 이어지는 안내 장면"
              />
            </div>
          ) : null}
        </div>
        {open ? (
          <div className="shrink-0 px-3 pt-2 sm:px-5 empty:hidden">
            <StudioBg3dWebglRecoveryNotice
              lowQualityActive={Boolean(h.resourceRecovery?.lowQualityActive)}
              onReopenLowQuality={h.resourceRecovery?.reopenLowQuality}
              onReturnTo2d={h.resourceRecovery?.returnTo2d ?? requestUserClose}
            />
            <StudioBg3dStoryCamera
              key={JSON.stringify([resolvedTargetDocumentId, resolvedTargetCutIndex])}
              disabled={isCapturing || isLiveCapturing || isBatchRenderingShots || deletingModelId !== null
                || h.isRestoringScene === true || h.physicsInteractionLocked === true}
              updateCameraLens={typeof updateCameraLens === "function"
                ? (patch) => updateCameraLens(patch) === true
                : undefined}
            />
          </div>
        ) : null}
        <StudioBg3dLayoutFlagsProvider register={registerLayoutFlag}><StoryRenderCapture.Provider value={storyCapture}>
        <StudioStageFramingTraceBoundary enabled={experienceMode === "simple" && !storyBlocked}>
        <StudioBg3dCaptureInteractionBoundary busy={isCapturing}
          previewCapture={previewCaptureOwner} destructiveBusy={deletingModelId !== null}>
          <StageDialoguePairBoundary h={h} shots={sceneDoc.shots} key={JSON.stringify([resolvedTargetDocumentId, resolvedTargetCutIndex, h.sharedStageSessionScopeKey])}>
          <StageHandSelectionBoundary h={h}>
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {open && <StudioStageArrivals host={h} empty={!hasContent} engineReady={engineReady} pendingPose={pendingPose}
            sessionRef={h.modalAssetSessionRef} onPendingChange={setPendingPose}
            targetKey={targetKey} ready={stageImportReady} />}
          {experienceMode === "simple" ? (
            <StudioBg3dSceneAssistantWorkspace
              pendingPose={pendingPose} detailMemory={detailMemory} roomPlacement={roomPlacement}
              h={h as unknown as StudioBg3dSceneAssistantHost}
              viewport={viewportSlot}
              onHostChange={refreshViewport}
              onOpenProfessional={openDetails}
            />
          ) : (
            <StudioBg3dProfessionalWorkspace
              cutHost={h}
              initialInspectorRequested={initialInspectorRequested}
              scopeKey={h.sharedStageSessionScopeKey ?? null}
              activeStage={activeUnifiedStage}
              onActiveStageChange={setActiveUnifiedStage}
              captureSnapshot={liveCaptureSnapshot}
              isLiveCapturing={isLiveCapturing}
              onRequestLiveCapture={handleRequestLiveCapture}
              targetDocumentId={resolvedTargetDocumentId}
              targetCutIndex={resolvedTargetCutIndex}
              heroCamera={{
                position: sceneDoc.camera.position,
                target: sceneDoc.camera.target,
              }}
              activeWebtoonAtmosphereId={activeWebtoonAtmosphereId}
              onApplyWebtoonAtmosphere={handleApplyWebtoonAtmosphere}
              wallCutawayConfig={wallCutawayConfig}
              onWallCutawayConfigChange={setWallCutawayConfig}
              sectionCapSummary={(h.sectionCapSummary as StudioBg3dSectionCapSummary | null | undefined) ?? null}
              lastBakedLayer={lastBakedLayer}
              currentCut={h.handleInsert ? { apply: h.handleInsert, disabled: insertBlocked, needsAsset: !hasContent && !h.mayApplyEmptySharedStageMutation } : undefined}
              onBakeToManuscriptCut={saveReshoot}
              onRestoreReshootFromBakedLayer={handleRestoreReshootFromBakedLayer}
              onInsertShelfAsset={async (entry) => {
                const placed = await executeShelfEntryOnHost(h, entry);
                if (placed) refreshViewport();
                return placed;
              }}
              onGroundSnap={h.groundSelectedEntity}
              hasGroundTarget={h.hasGroundTarget}
              onSelectReverseShot={(shot) => {
                const applyCam = h.applyCameraPreset as ((presetId: string) => void) | undefined;
                applyCam?.(shot.id === "reverse" ? "reverse" : "threeQuarter");
              }}
              supportsTemplatePose={(slot) => supportsStageTemplatePose(h, slot)}
              roomPlacement={roomPlacement}
              onTransferTemplatePose={({ slot }) => applyStageTemplatePose(h, slot)}
              outliner={<StudioBg3dSceneOutliner controller={h.outlinerController} variant="dock" />}
              viewport={viewportSlot}
              inspector={
                h.preferLegacySidebar === true ? (
                  <StudioBg3dEditorSidebar
                    h={h as unknown as StudioBg3dEditorHostBag}
                    experienceMode="pro"
                    onOpenPro={() => setExperienceMode("pro")}
                  />
                ) : (
                  <StudioUnifiedStageInspector
                    key={detailRequest}
                    initialFullTabsOpen={initialInspectorRequested}
                    h={h}
                    activeStage={activeUnifiedStage}
                    onSelectStage={setActiveUnifiedStage}
                    wallCutawayConfig={wallCutawayConfig}
                    onToggleWallCutaway={() =>
                      setWallCutawayConfig({ ...wallCutawayConfig, enabled: !wallCutawayConfig.enabled })
                    }
                    activeAtmosphereId={activeWebtoonAtmosphereId}
                    onApplyAtmosphere={handleApplyWebtoonAtmosphere}
                    onBakeToManuscriptCut={insertBlocked ? undefined : h.handleInsert}
                  />
                )
              }
            />
          )}
          </div>
          </StageHandSelectionBoundary>
          </StageDialoguePairBoundary>
          {viewportMount && createPortal(<StudioBg3dEditorViewport h={h as unknown as StudioBg3dEditorHostBag} simplified={experienceMode === "simple"}
            onOpenProSuite={() => openDetails("view")} />, viewportMount)}
        </StudioBg3dCaptureInteractionBoundary>
        </StudioStageFramingTraceBoundary>
        </StoryRenderCapture.Provider></StudioBg3dLayoutFlagsProvider>
      </div>
    </div>
  );
}
