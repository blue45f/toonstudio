import { StudioMannequinPerspectiveSection } from "./perspective/StudioMannequinPerspectiveSection";
import { DEFAULT_STUDIO_MANNEQUIN_PERSPECTIVE, normalizeStudioMannequinPerspective } from "./perspective/studio-mannequin-perspective-settings";
import { useStudioMannequinJsonFiles } from "./imported-rig/useStudioMannequinJsonFiles";
import StudioMannequinImportedRigPanel from "./imported-rig/StudioMannequinImportedRigPanel";
import { useStudioMannequinStateSnapshots } from "./imported-rig/useStudioMannequinStateSnapshots";
import { useStudioMannequinImportedMessages } from "./imported-rig/useStudioMannequinImportedMessages";
import { useStudioMannequinPageActions } from "./use-studio-mannequin-page-actions";
import { useStudioMannequinCamera, type MannequinCameraSelection } from "./use-studio-mannequin-camera";
import { useStudioMannequinSceneSettings } from "./use-studio-mannequin-scene-settings";
import { useStudioMannequinImportedRestore } from "./imported-rig/useStudioMannequinImportedRestore";
import { applyStudioMannequinLoadedState } from "./imported-rig/studio-mannequin-loaded-state";
import { canApplyStudioMannequinImportedPose } from "./imported-rig/studio-mannequin-imported-persistence";
/** 데생 인형의 체형·포즈·카메라를 편집하고 SQLite/OPFS에 저장한다. */
import { StudioMannequinRotationControls, type StudioMannequinRotationCommand } from "./StudioMannequinRotationControls";
import { StudioToolArtwork } from "../tool-artwork/StudioToolArtwork";
import { Redo2, Undo2 } from "lucide-react";
import { StudioPoserHistoryCorner, StudioPoserPageHeader, StudioPoserPageTools, StudioPoserSaveNotice } from "./StudioPoserPageHeader";
import { isMannequinTab } from "./poser/studio-mannequin-poser-contracts";
import { useCallback, useEffect, useEffectEvent, useId, useImperativeHandle, useMemo, useRef, useState, type ReactElement } from "react";
import { createPortal } from "react-dom";

import { useStudioModalSheet } from "../workspace/useStudioModalSheet";
import { confirmStudioDestructiveAction } from "../workspace/destructive-action-preview";
import { studioDiscardUnpersistedMannequinStateRequest } from "../workspace/destructive-command-catalog";
import { frozenStatus2Text } from "../status-i18n/studio-collaboration-publish-status-i18n";
import { STUDIO_FOCUS_RING, studioSegmentChipClass } from "../studio-panel-ui";
import { copyStudioText } from "../workspace/workbench-clipboard";
import { StudioVrmPhotoPoseScanner, type StudioVrmPhotoPoseApplyPayload } from "../vrm/StudioVrmPhotoPoseScanner";

import { getWebtoonPosePresetById } from "./studio-3d-advanced-poses-library";
import { StudioMannequinDuoFigureSwitch, StudioMannequinDuoPartnerCard } from "./StudioMannequinDuoPartnerCard";
import { StudioMannequinHandReplaceDrop } from "./StudioMannequinHandReplaceDrop";
import { StudioMannequinFingerControls } from "./StudioMannequinFingerControls";
import { StudioMannequinEngineStatusBadge, StudioMannequinSceneErrorStage } from "./StudioMannequinEngineReadiness";
import { StudioMannequinModalCloseButton, StudioMannequinViewportNotices } from "./StudioMannequinWebglRecoveryBanner";
import { isStudioMannequinWebglUnavailableError } from "./studio-mannequin-webgl-probe";
import {
  isStudioMannequinDuoPreset, resolveStudioMannequinLibraryPresetPose, resolveStudioMannequinWebtoonPresetPose,
} from "./studio-mannequin-preset-application";
import { useStudioMannequinDuoPartner } from "./use-studio-mannequin-duo-partner";
import { StudioMannequinCameraSection, type StudioMannequinWebcamLoadingStage } from "./StudioMannequinCameraSection";
import { StudioMannequinPoserHeaderActions } from "./StudioMannequinPoserHeaderActions";
import { studioMannequinPosesNearlyEqual, useStudioMannequinViewportGestures } from "./use-studio-mannequin-viewport-gestures";

import { getProductStudioMannequinStateSqliteRepository } from "./studio-mannequin-bg3d-preset-sqlite-repository";
import { applyStudioBodyMorph, type StudioBodyMorph } from "./studio-body-morphs";
import type { StudioMannequinSurfaceMode } from "./studio-mannequin-ecorche-anatomy";
import { useStudioMannequinHandGestures } from "./use-studio-mannequin-hand-gestures";
import { handsForMannequinDocument, highFiveHands, relaxedMannequinHands, resolveStudioMannequinLibraryHandState, useStudioMannequinHandPose } from "./use-studio-mannequin-hand-pose";
import {
  analyzeStudioMannequinGesture, applyStudioMannequinBreathingParams, applyStudioMannequinGazeTarget, type StudioMannequinHandContactTargetId,
} from "./studio-mannequin-gesture-dynamics";
import { applyRecommendedHandGrip, matchingBodyRegion, matchingHandGrip, UNPINNED, quickHandGripEdit, quickSideEdit, rotateJointByStep } from "./studio-mannequin-quick-pose-edit";
import { applyPinPreservingPoseEdit, QUICK_BODY_REGION_OPTIONS, type AiSceneStagingRecommendation, type AnatomicalPinState, type GizmoManipulationMode, type HandGripQuickPresetId, type QuickBodyRegionId, type QuickExpressionPresetId } from "./studio-3d-tactile-pose-controls";
import { Studio3dPoseQuickGizmoBar, type Studio3dPoseQuickGizmoBarProps } from "./Studio3dPoseQuickGizmoBar";
import {
  STUDIO_MANNEQUIN_BODY_PRESETS, STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS,
  buildStudioMannequinSpec, clampStudioMannequinBodyParams, clampStudioMannequinJointRotation,
  resolveStudioMannequinArchetypeParams, type StudioMannequinBodyParams, type StudioMannequinBodyPresetId,
  type StudioMannequinJointId, type StudioMannequinMaterialStyle, type StudioMannequinVec3,
} from "./studio-mannequin-model";
import { STUDIO_MANNEQUIN_FOV_DEFAULT_DEG } from "./studio-mannequin-quad-view";
import { createStudioMannequinPhotoPoseApplyPlan, hasSufficientStudioMannequinPhotoJoints, standStudioMannequinPhotoPose } from "./studio-mannequin-photo-pose-apply";
import {
  createStudioMannequinHandFrameResult, disposeStudioMannequinHandLandmarker,
  getStudioMannequinHandTrackingErrorMessage, initStudioMannequinHandLandmarker, type StudioMannequinHandLandmarker,
} from "./studio-mannequin-hand-tracking";
import { canonicalizeStudioMannequinRigState, createStudioMannequinRestPose, encodeStudioMannequinShareHash, haveSameStudioMannequinBodyParams, normalizeStudioMannequinPose, STUDIO_MANNEQUIN_POSE_PRESETS, studioMannequinPosePresetScope, type StudioMannequinHandContactMap, type StudioMannequinPersistentPartner, type StudioMannequinPersistentRigState, type StudioMannequinPersistentState, type StudioMannequinPose, type StudioMannequinPoseCategory } from "./studio-mannequin-poses";
import { hasActiveStudioMannequinSemanticContacts, mirrorStudioMannequinSemanticContacts, parseStudioMannequinShareHashWithDiagnostics, reconcileStudioMannequinSemanticContactsAfterManualEdit, resolveContrappostoToggleTransition, resolveHandContactToggleTransition, retargetStudioMannequinSemanticPose } from "./studio-mannequin-semantic-persistence";
import {
  STUDIO_MANNEQUIN_DEFAULT_GUIDE_VISIBILITY, analyzeStudioMannequinBalance, applyStudioMannequinJointLocks,
  applyStudioMannequinScapulohumeralRhythm, exportMannequinParamsToCsp3dp, exportMannequinPoseToCspPep,
  importCsp3dpToMannequinParams, importCspPepPoseToMannequin, stabilizeStudioMannequinCenterOfMass,
  toggleStudioMannequinJointLock, type StudioMannequinGuideVisibility, type StudioMannequinJointLockMap,
} from "./studio-mannequin-kinematics";
import { StudioMannequinBodySection, StudioMannequinJointSection } from "./StudioMannequinProSections";
import { StudioMagicPoserPanel, type StudioMagicPoserScene } from "./StudioMagicPoserPanel";
import { describeStudioPoseHistory, nextLinkedPoseEdit, type StudioMannequinPoseSemanticMeta } from "./studio-pose-history";
import { useStudioMannequinPoseHistory, useStudioPoseHistoryState } from "./use-studio-mannequin-pose-history";
import { createStudioMannequinScene, type StudioMannequinProjection, type StudioMannequinSceneHandle } from "./studio-mannequin-scene";
import type { CompositionCameraSnapshot } from "../ai/studio-composition-generation-brief";
import { buildStudioMannequinCompositionSnapshot } from "./studio-mannequin-composition-snapshot";
import { applyStudioMannequinTimeOfDay, type StudioMannequinLightingRig, type StudioMannequinTimeOfDay } from "./studio-mannequin-lighting";
import { StudioMannequinFootGroundingToggle } from "./StudioMannequinFootGroundingToggle";
import { useStudioMannequinFootGrounding } from "./use-studio-mannequin-foot-grounding";
import { resolveStudioMannequinRenderFrame } from "./studio-mannequin-render-pipeline";
import {
  disposeStudioMannequinPoseLandmarker,
  followStudioMannequinWebcam,
  getStudioMannequinWebcamErrorMessage,
  initStudioMannequinPoseLandmarker,
  isStudioMannequinWebcamAbortError,
  requestStudioMannequinCameraStream,
  solvePoseToMannequinJoints,
  stopStudioMannequinMediaStream,
  type PoseLandmark,
  type StudioMannequinPoseLandmarker,
  type StudioMannequinWebcamErrorStage,
} from "./studio-mannequin-webcam-tracking";
import { standsInWebcamView } from "../vrm/studio-vrm-webcam-frame";
import {
  buildShaperLayeredPsd,
  SHAPER_MANNEQUIN_SUPPORTED_CATEGORIES,
  type ShaperPresetSelection,
} from "./studio-sculpt-model";
import { createWebcamPreflightError, downloadTextBlob, getErrorText } from "./studio-mannequin-poser-io";
import type { StudioAsset3dMannequinPosePresetId } from "./studio-asset3d-character-lab-diorama-catalog";
import { resolveStudioMannequinWorkbenchPose } from "./studio-mannequin-workbench-pose";
import { StudioMannequinPoseSection } from "./StudioMannequinPoserPoseSection";
import { StudioShaperPanel } from "./StudioSculptPanel";
import { shaperFacePatch, shaperPoseEdit } from "./studio-sculpt-mannequin";
import { StudioCompositionImageAssistPanel } from "../ai/StudioCompositionImageAssistPanel";
import { captureStudioCompositionReference, captureStudioCompositionReferenceBundle } from "../ai/studio-composition-reference-generation";
import { StudioMannequinOpenPoseExport } from "./openpose/StudioMannequinOpenPoseExport";
import { TABS, STUDIO_MANNEQUIN_PHOTO_MIN_APPLIED_JOINTS, STUDIO_MANNEQUIN_HAND_MAX_FRAME_FAILURES, type MannequinTabId, type StudioMannequinPersistenceStatus, type StudioMannequinPhotoPoseApplyStatus, type StudioMannequinPoserPanelProps } from "./poser/studio-mannequin-poser-contracts";
import "./viewport-ui/studio-3d-illustrated-chrome.css";
import "./viewport-ui/studio-3d-reference-workspace.css";

import { ModalStatusSlot } from "@/shared/components/modal-status-slot";
import { cn } from "@/shared/lib/utils";

export type { StudioMannequinApplyBody, Studio3dQuickPoseHandle, StudioMannequinPoserPanelProps } from "./poser/studio-mannequin-poser-contracts";
export { StudioMannequinBodySection, StudioMannequinCameraSection, StudioMannequinJointSection, StudioMannequinPoseSection };
export type { StudioMannequinCaptureResult } from "./studio-mannequin-scene";

export function StudioMannequinPoserPanel({
  open, onClose, onInsert, initialPosePresetId, applyBodyRef, quickActionRef, renderPageQuickGizmoBar, showQuickGizmoBar = true, isKo = true,
  captureTarget = "canvas", presentation = "modal", externalCameraRequest, onCameraChange, externalSolverRequest, pageChrome, skipUnmountFlushRef, generationContextKey: requestedGenerationContextKey = "standalone-poser",
}: StudioMannequinPoserPanelProps): ReactElement | null {
  const dialogTitleId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const modalRootRef = useRef<HTMLElement | null>(typeof document !== "undefined" ? document.body : null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<StudioMannequinSceneHandle | null>(null);
  const lightingRigRef = useRef<StudioMannequinLightingRig | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cspPepInputRef = useRef<HTMLInputElement | null>(null);
  const csp3dpInputRef = useRef<HTMLInputElement | null>(null);
  const [stateRepository] = useState(getProductStudioMannequinStateSqliteRepository);
  const [params, setParams] = useState<StudioMannequinBodyParams>(STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS);
  const morphBaseParamsRef = useRef<StudioMannequinBodyParams | null>(null);
  const [pose, setPose] = useState<StudioMannequinPose>(createStudioMannequinRestPose);
  const [materialStyle, setMaterialStyle] = useState<StudioMannequinMaterialStyle>("wood");
  const [surfaceMode, setSurfaceMode] = useState<StudioMannequinSurfaceMode>("ecorche");
  const [pectoralVolume, setPectoralVolume] = useState(1);
  const [muscleDefinition, setMuscleDefinition] = useState(1);
  const [breathPhase, setBreathPhase] = useState(0);
  const { fingerPose, handsRef, commitHands, leftSplayDeg, rightSplayDeg, fingerLocks, lockLead } = useStudioMannequinHandPose(open);
  const { clear: clearFingerLocks } = fingerLocks;
  const [jointLocks, setJointLocks] = useState<StudioMannequinJointLockMap>({});
  const [gizmoMode, setGizmoMode] = useState<GizmoManipulationMode>("rotate");
  const [pins, setPins] = useState<AnatomicalPinState>(UNPINNED);
  const [multiHandSync, setMultiHandSync] = useState(false);
  const expressionRef = useRef<QuickExpressionPresetId>("calm");
  const [activeBodyPreset, setActiveBodyPreset] = useState<StudioMannequinBodyPresetId>("neutral");
  const pinsRef = useRef(pins); pinsRef.current = pins;
  const gizmoModeRef = useRef(gizmoMode); gizmoModeRef.current = gizmoMode;
  const [scapulohumeralRhythm, setScapulohumeralRhythm] = useState(true);
  const [guideVisibility, setGuideVisibility] = useState<StudioMannequinGuideVisibility>(STUDIO_MANNEQUIN_DEFAULT_GUIDE_VISIBILITY);
  const [activeContrapposto, setActiveContrapposto] = useState<"left" | "right" | null>(null);
  const [activeHandContacts, setActiveHandContacts] = useState<StudioMannequinHandContactMap>({});

  const [poseCategory, setPoseCategory] = useState<StudioMannequinPoseCategory | "all">("all");
  const [tab, setTab] = useState<MannequinTabId>("pose");
  // 이름표 줄이 있는 화면에서 지금 펼친 도구. 없으면 인형만 크게 보인다.
  const [pageTool, setPageTool] = useState<string | null>(null);
  const choosePageTool = (next: string | null) => {
    setPageTool(next);
    if (isMannequinTab(next)) setTab(next);
  };
  const asideOpen = !pageChrome || isMannequinTab(pageTool);
  const [selectedJointId, setSelectedJointId] = useState<StudioMannequinJointId | null>(null);
  const [projection, setProjection] = useState<StudioMannequinProjection>("perspective");
  const [quadView, setQuadView] = useState(false);
  const [cameraFovDeg, setCameraFovDeg] = useState(STUDIO_MANNEQUIN_FOV_DEFAULT_DEG);
  const [perspectiveExaggeration, setPerspectiveExaggeration] = useState(DEFAULT_STUDIO_MANNEQUIN_PERSPECTIVE);
  const [captureCamera, setCaptureCamera] = useState<CompositionCameraSnapshot | null>(null);
  const [selectedCameraAngle, setSelectedCameraAngle] = useState<MannequinCameraSelection>(null);
  const [captureNotice, setCaptureNotice] = useState<string | null>(null);
  const [lastPosePresetId, setLastPosePresetId] = useState<string | null>(initialPosePresetId ?? null);
  const [captureScale, setCaptureScale] = useState<number>(2);
  const [capturing, setCapturing] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sceneError, setSceneError] = useState<string | null>(null);
  const [readyScene, setReadyScene] = useState<StudioMannequinSceneHandle | null>(null);
  const sceneReady = readyScene !== null;
  const [webglContextLost, setWebglContextLost] = useState(false);
  const [sceneRetry, setSceneRetry] = useState<{ scope: string; load: number } | null>(null);
  const loadRetry = sceneRetry?.load ?? 0;
  const [persistenceStatus, setPersistenceStatus] = useState<StudioMannequinPersistenceStatus>("idle");
  const [lastPhoto, setLastPhoto] = useState<(StudioMannequinPhotoPoseApplyStatus & { pose: StudioMannequinPose; partner: boolean }) | null>(null);
  const footGrounding = useStudioMannequinFootGrounding();
  const groundFootPose = footGrounding.groundPose;

  const rotateGestureRecordedRef = useRef(false);

  const [webcamActive, setWebcamActive] = useState(false);
  const [webcamLoadingStage, setWebcamLoadingStage] = useState<StudioMannequinWebcamLoadingStage>(null);
  const [webcamError, setWebcamError] = useState<string | null>(null);
  const [poseFrozen, setPoseFrozen] = useState(false);
  const [mirrorMode, setMirrorMode] = useState(true);
  const [handTracking, setHandTracking] = useState(false);
  const [handTrackingLoading, setHandTrackingLoading] = useState(false);
  const [handTrackingError, setHandTrackingError] = useState<string | null>(null);

  const webcamVideoRef = useRef<HTMLVideoElement | null>(null);
  const webcamStreamRef = useRef<MediaStream | null>(null);
  const webcamLandmarkerRef = useRef<StudioMannequinPoseLandmarker | null>(null);
  const webcamFrameRef = useRef<number | null>(null);
  const webcamAbortControllerRef = useRef<AbortController | null>(null);
  const webcamSessionRef = useRef(0);
  const webcamActiveRef = useRef(false);
  const webcamLoadingRef = useRef(false);
  const handLandmarkerRef = useRef<StudioMannequinHandLandmarker | null>(null);
  const handInitAbortControllerRef = useRef<AbortController | null>(null);
  const handTrackingRef = useRef(false);
  const handTrackingLoadingRef = useRef(false);
  const handFailureStreakRef = useRef(0);
  const poseFrozenRef = useRef(false);
  const mirrorModeRef = useRef(true);
  const mountedRef = useRef(false);
  const hydrationGenerationRef = useRef(0);
  const hydrationSafeForFinalFlushRef = useRef(false);
  const persistenceGenerationRef = useRef(0);
  const stateRevisionRef = useRef(0);
  const poseRef = useRef(pose);
  const poseSourceRef = useRef<"scene" | "gaze" | "panel">("panel");
  const jointLocksRef = useRef(jointLocks);
  const rhythmRef = useRef(scapulohumeralRhythm);
  const activeContrappostoRef = useRef<"left" | "right" | null>(activeContrapposto);
  const activeHandContactsRef = useRef<StudioMannequinHandContactMap>(activeHandContacts);
  const projectionRef = useRef<StudioMannequinProjection>(projection);
  const quadViewRef = useRef(quadView);
  const cameraFovDegRef = useRef(cameraFovDeg);
  const perspectiveExaggerationRef = useRef(perspectiveExaggeration);
  const breathPhaseRef = useRef(breathPhase);
  const duoPartnerRef = useRef<StudioMannequinPersistentPartner | null>(null);
  jointLocksRef.current = jointLocks;
  rhythmRef.current = scapulohumeralRhythm;
  activeContrappostoRef.current = activeContrapposto;
  activeHandContactsRef.current = activeHandContacts;
  projectionRef.current = projection;
  quadViewRef.current = quadView;
  cameraFovDegRef.current = cameraFovDeg;
  perspectiveExaggerationRef.current = perspectiveExaggeration;
  breathPhaseRef.current = breathPhase;

  const readCurrentSemanticMeta = useCallback((): StudioMannequinPoseSemanticMeta => ({
    ...(activeHandContactsRef.current.left || activeHandContactsRef.current.right ? { handContacts: activeHandContactsRef.current } : {}),
    ...(activeContrappostoRef.current ? { contrapposto: activeContrappostoRef.current } : {}),
  }), []);

  const buildCurrentCanonicalRig = useCallback((): StudioMannequinPersistentRigState | undefined =>
    canonicalizeStudioMannequinRigState({
      expression: expressionRef.current,
      handContacts: activeHandContactsRef.current, contrapposto: activeContrappostoRef.current ?? undefined,
      quadView: quadViewRef.current ? true : undefined,
      cameraFovDeg: cameraFovDegRef.current, perspectiveExaggeration: perspectiveExaggerationRef.current,
      projection: projectionRef.current === "orthographic" ? "orthographic" : undefined,
    }), []);

  const stateRef = useRef<StudioMannequinPersistentState>({ params, pose });
  const history = useStudioPoseHistoryState();
  const { poseHistoryRef, poseHistorySnapshot, setPoseHistorySnapshot, clearPoseHistory, branchHistory } = history;
  const { importedModelsRef, composePersistentState, syncStateSnapshot, commitDuoPartnerState, setImportedModels } =
    useStudioMannequinStateSnapshots({
      readSnapshot: () => stateRef.current,
      writeSnapshot: (state) => { stateRef.current = state; },
      readPartner: () => duoPartnerRef.current,
      writePartner: (partner) => { duoPartnerRef.current = partner; },
      markEdited: () => { stateRevisionRef.current += 1; },
      readRig: buildCurrentCanonicalRig,
      readHands: () => handsForMannequinDocument(handsRef.current),
      clearPoseHistory,
      resetPartnerHistory: (partner) => restoreDuoPartner(partner, { userEdit: false }),
    });
  const importedCopy = useStudioMannequinImportedMessages();
  const [modelImporting, setModelImporting] = useState(false);

  const duo = useStudioMannequinDuoPartner({ sceneRef, fingerLocks, onSelectJoint: setSelectedJointId,
    onPartnerCommitted: commitDuoPartnerState, onPartnerEdit: history.onPartnerEdit, groundPose: groundFootPose });
  const { attachScene: attachDuoScene, placeDuo, applyPoseToPartner, restorePartner: restoreDuoPartner, setActiveFigure } = duo;
  const editingPartner = duo.activeFigure === "partner" && duo.partner !== null;
  const activePose = editingPartner && duo.partner ? duo.partner.pose : pose;
  const photoPoseApplyStatus = lastPhoto?.partner === editingPartner && lastPhoto.pose === activePose ? lastPhoto : null;
  const activeRegion = matchingBodyRegion(selectedJointId);
  duoPartnerRef.current = duo.partner;
  stateRef.current = composePersistentState({ params, pose, rig: buildCurrentCanonicalRig() }, duo.partner);

  const webcamLoading = webcamLoadingStage !== null;
  webcamActiveRef.current = webcamActive;
  webcamLoadingRef.current = webcamLoading;
  handTrackingRef.current = handTracking;
  handTrackingLoadingRef.current = handTrackingLoading;
  poseFrozenRef.current = poseFrozen;
  mirrorModeRef.current = mirrorMode;

  const applySemanticMeta = useCallback((meta: StudioMannequinPoseSemanticMeta | undefined) => {
    if (meta?.duo) {
      restoreDuoPartner(meta.duo.partner, { history: meta.duo.partnerHistory });
      setLastPosePresetId(meta.duo.posePreset);
    }
    if (meta?.hands) commitHands(meta.hands);
    const nextHandContacts = meta?.handContacts ?? {};
    const nextContrapposto = meta?.contrapposto === "left" || meta?.contrapposto === "right" ? meta.contrapposto : null;
    activeHandContactsRef.current = nextHandContacts;
    activeContrappostoRef.current = nextContrapposto;
    setActiveHandContacts(nextHandContacts);
    setActiveContrapposto(nextContrapposto);
    syncStateSnapshot(stateRef.current.params, poseRef.current);
  }, [commitHands, restoreDuoPartner, syncStateSnapshot]);

  const commitParams = useCallback((nextParams: StudioMannequinBodyParams, scope: "body" | "face" = "body") => {
    if (importedModelsRef.current?.lead) { setError(importedCopy.bodyLocked); return; }
    if (!haveSameStudioMannequinBodyParams(stateRef.current.params, nextParams)) branchHistory("body");
    stateRevisionRef.current += 1;
    const currentMeta = readCurrentSemanticMeta();
    let nextPose = poseRef.current;
    if (scope === "body" && hasActiveStudioMannequinSemanticContacts(currentMeta)) {
      const nextSpec = buildStudioMannequinSpec(applyStudioMannequinBreathingParams(nextParams, breathPhaseRef.current), handsRef.current.fingerPose);
      nextPose = retargetStudioMannequinSemanticPose(nextSpec, poseRef.current, currentMeta, jointLocksRef.current);
      poseRef.current = nextPose;
      setPose(nextPose);
    }
    syncStateSnapshot(nextParams, nextPose);
    setParams(nextParams);
  }, [branchHistory, handsRef, readCurrentSemanticMeta, syncStateSnapshot, importedModelsRef, importedCopy.bodyLocked]);

  const commitPose = useCallback((nextPose: StudioMannequinPose, source: "scene" | "gaze" | "panel" = "panel"): StudioMannequinPose => {
    if (!canApplyStudioMannequinImportedPose(importedModelsRef.current?.lead, nextPose)) { setError(importedCopy.poseLocked); return poseRef.current; }
    poseSourceRef.current = source;
    stateRevisionRef.current += 1;
    poseRef.current = nextPose;
    syncStateSnapshot(stateRef.current.params, nextPose);
    setPose(nextPose);
    return nextPose;
  }, [syncStateSnapshot, importedModelsRef, importedCopy.poseLocked]);

  const effectiveParams = useMemo(() => applyStudioMannequinBreathingParams(params, breathPhase), [params, breathPhase]);
  const spec = useMemo(() => buildStudioMannequinSpec(effectiveParams, fingerPose), [effectiveParams, fingerPose]);
  const syncRigEdit = useCallback((cameraChanged = false) => {
    if (cameraChanged) branchHistory("camera");
    stateRevisionRef.current += 1;
    syncStateSnapshot(stateRef.current.params, poseRef.current);
  }, [branchHistory, syncStateSnapshot]);
  const { recordPoseHistory, stepHistory, activeExpression, changeExpression, restoreExpression, recordDocumentHistory } = useStudioMannequinPoseHistory({
    history, poseRef, expressionRef, handsRef, jointLocksRef, spec, readCurrentSemanticMeta, applySemanticMeta, commitPose, syncExpression: syncRigEdit,
    readDocument: () => ({ state: stateRef.current, partnerHistory: duo.readHistory(),
      morphBase: morphBaseParamsRef.current, bodyPreset: activeBodyPreset, posePreset: lastPosePresetId }),
  });

  const commitPoseWithHistory = useCallback(
    (nextPose: StudioMannequinPose, nextMeta: StudioMannequinPoseSemanticMeta = {}, edit?: { reconcileContacts?: boolean; preservePlacement?: boolean; duo?: StudioMannequinPoseSemanticMeta["duo"] }): StudioMannequinPose => {
      const locked = applyStudioMannequinJointLocks(poseRef.current, nextPose, jointLocksRef.current);
      const acceptedPose = importedModelsRef.current?.lead || edit?.preservePlacement ? locked : groundFootPose(locked, stateRef.current.params).pose;
      if (!canApplyStudioMannequinImportedPose(importedModelsRef.current?.lead, acceptedPose)) { setError(importedCopy.poseLocked); return poseRef.current; }
      recordPoseHistory(nextMeta.hands ? handsRef.current : undefined, nextMeta.linkedEdit, nextMeta.gazeOnly, edit?.duo);
      rotateGestureRecordedRef.current = true;
      applySemanticMeta({
        ...(edit?.reconcileContacts ? reconcileStudioMannequinSemanticContactsAfterManualEdit(poseRef.current, acceptedPose, readCurrentSemanticMeta()) : {}),
        ...nextMeta, hands: nextMeta.hands && lockLead(nextMeta.hands),
      });
      return commitPose(acceptedPose, nextMeta.gazeOnly ? "gaze" : "panel");
    },
    [applySemanticMeta, commitPose, groundFootPose, handsRef, lockLead, readCurrentSemanticMeta, recordPoseHistory, importedModelsRef, importedCopy.poseLocked],
  );

  const { hands: activeHands, fingerControls, reset: resetHandGesture, setFingerCurls, setFingerSpread, applyHandPresetToPartner,
    setPartnerFingerCurl, handScannerPose, handleApplyHandPad, handleScannerHandPoseChange } = useStudioMannequinHandGestures({
    duo, fingerLocks, readLead: () => handsRef.current,
    recordLead: (before, edit) => { recordPoseHistory(before, edit); rotateGestureRecordedRef.current = true; },
    writeLead: next => {
      commitHands(next); stateRevisionRef.current += 1;
      syncStateSnapshot(stateRef.current.params, poseRef.current);
    },
  });
  const resetPoseHistoryGesture = useCallback(() => { rotateGestureRecordedRef.current = false; resetHandGesture(); }, [resetHandGesture]);

  const recordPoseHistoryOncePerGesture = useCallback(() => {
    if (rotateGestureRecordedRef.current) return;
    rotateGestureRecordedRef.current = true;
    recordPoseHistory();
  }, [recordPoseHistory]);

  const resetPoseHistoryGestureOnKey = (event: React.KeyboardEvent) => {
    if (!event.repeat) resetPoseHistoryGesture();
  };
  const viewportGestures = useStudioMannequinViewportGestures({
    onGestureStart: resetPoseHistoryGesture,
    onCameraMoved: () => setSelectedCameraAngle(null),
  });
  const notePoseEdited = viewportGestures.notePoseEdited;

  const magicPoserScene = useMemo<StudioMagicPoserScene>(
    () => ({
      setPose: (nextPose: StudioMannequinPose) => {
        if (duo.editPartner(() => ({ pose: nextPose }), { gesture: true })) return nextPose;
        const prevPose = poseRef.current;
        const grounded = groundFootPose(applyStudioMannequinJointLocks(prevPose, nextPose, jointLocksRef.current), stateRef.current.params).pose;
        recordPoseHistoryOncePerGesture();
        applySemanticMeta(reconcileStudioMannequinSemanticContactsAfterManualEdit(prevPose, grounded, readCurrentSemanticMeta()));
        return commitPose(grounded);
      },
      getPose: () => editingPartner && duoPartnerRef.current ? duoPartnerRef.current.pose : poseRef.current,
      setJointRotation: (jointId, rotation) => {
        const clamped = clampStudioMannequinJointRotation(jointId, rotation);
        if (duo.editPartner(({ pose }) => ({
          pose: normalizeStudioMannequinPose({ ...pose, joints: { ...pose.joints, [jointId]: clamped } }),
        }), { gesture: true })) return;
        if (jointLocksRef.current[jointId]) return;
        const prevPose = poseRef.current;
        recordPoseHistoryOncePerGesture();
        let next = normalizeStudioMannequinPose({
          joints: { ...prevPose.joints, [jointId]: clamped },
          pelvisOffset: prevPose.pelvisOffset,
        });
        if (rhythmRef.current && (jointId === "leftUpperArm" || jointId === "rightUpperArm")) {
          next = applyStudioMannequinScapulohumeralRhythm(next, jointLocksRef.current, 1);
        }
        applySemanticMeta(reconcileStudioMannequinSemanticContactsAfterManualEdit(prevPose, next, readCurrentSemanticMeta()));
        commitPose(next);
      },
      setFingerSpread,
      setFingerCurls,
      // 다중 손 동시 조절 — 상대 손은 2인 구도 훅이 손 상태·포즈 관절을 함께 바꾼다.
      hasPartnerFigure: !editingPartner && duo.partner !== null,
      applyHandPresetToPartner, setPartnerFingerCurl,
      setLightingRig: (rig: StudioMannequinLightingRig) => {
        lightingRigRef.current = rig;
        sceneRef.current?.setLightingRig(rig);
      },
      getLightingRig: () => sceneRef.current?.getLightingRig() ?? lightingRigRef.current,
    }),
    [applySemanticMeta, commitPose, duo, editingPartner, applyHandPresetToPartner, setPartnerFingerCurl, groundFootPose, readCurrentSemanticMeta, recordPoseHistoryOncePerGesture, setFingerCurls, setFingerSpread],
  );

  const handleMagicBodyMorphChange = useCallback(
    (morph: StudioBodyMorph) => {
      if (!morphBaseParamsRef.current) morphBaseParamsRef.current = stateRef.current.params;
      commitParams(applyStudioBodyMorph(morphBaseParamsRef.current, morph));
    },
    [commitParams],
  );

  const balanceReport = useMemo(() => analyzeStudioMannequinBalance(spec, pose), [spec, pose]);
  const gestureAnalysis = useMemo(() => analyzeStudioMannequinGesture(spec, pose), [spec, pose]);

  const loadedDocument = useRef(0);
  const beginDocument = useCallback(() => {
    loadedDocument.current += 1;
    poseSourceRef.current = "panel";
    clearFingerLocks();
    setMultiHandSync(false);
  }, [clearFingerLocks]);
  const stepFigure = (direction: "undo" | "redo", partner = editingPartner) => {
    const id = nextLinkedPoseEdit(poseHistoryRef.current, direction);
    const both = id && id === duo.nextLinkedEdit(direction);
    if (both || !partner) stepHistory(direction, ({ state, partnerHistory, morphBase, posePreset, bodyPreset }) => {
      beginDocument();
      stateRevisionRef.current += 1;
      hydrateLoadedMannequinBase(state, false, () => restoreDuoPartner(state.partner ?? null, { history: partnerHistory }));
      morphBaseParamsRef.current = morphBase;
      setLastPosePresetId(posePreset);
      setActiveBodyPreset(bodyPreset);
    });
    if (both || partner) (direction === "undo" ? duo.undoPartner : duo.redoPartner)();
  };
  const poseHistoryDescription = editingPartner ? duo.history : describeStudioPoseHistory(poseHistorySnapshot);

  const compositionSnapshot = useMemo(
    () =>
      sceneReady && captureCamera ? buildStudioMannequinCompositionSnapshot({
        camera: captureCamera,
        heightCm: params.heightCm,
        posePresetId: lastPosePresetId,
        poseLabel: lastPosePresetId
          ? (STUDIO_MANNEQUIN_POSE_PRESETS.find((entry) => entry.id === lastPosePresetId)?.label
            ?? getWebtoonPosePresetById(lastPosePresetId)?.name
            ?? null)
          : null,
        materialStyle,
      }) : null,
    [captureCamera, lastPosePresetId, materialStyle, params.heightCm, sceneReady],
  );

  const releaseHandTrackingResources = useCallback(() => {
    handTrackingRef.current = false;
    handTrackingLoadingRef.current = false;
    handFailureStreakRef.current = 0;
    handInitAbortControllerRef.current?.abort();
    handInitAbortControllerRef.current = null;
    handLandmarkerRef.current = null;
    disposeStudioMannequinHandLandmarker();
  }, []);

  const releaseWebcamResources = useCallback(() => {
    releaseHandTrackingResources();
    setHandTracking(false);
    setHandTrackingLoading(false);
    setHandTrackingError(null);
    webcamSessionRef.current += 1;
    webcamActiveRef.current = false;
    webcamLoadingRef.current = false;
    webcamAbortControllerRef.current?.abort();
    webcamAbortControllerRef.current = null;
    if (webcamFrameRef.current !== null) {
      cancelAnimationFrame(webcamFrameRef.current);
      webcamFrameRef.current = null;
    }
    const video = webcamVideoRef.current;
    if (video) {
      try {
        video.pause();
      } catch {
        // Ignore embedded browser pause() errors prior to metadata load.
      }
      video.srcObject = null;
    }
    const stream = webcamStreamRef.current;
    webcamStreamRef.current = null;
    if (stream) stopStudioMannequinMediaStream(stream);
    webcamLandmarkerRef.current = null;
    disposeStudioMannequinPoseLandmarker();
  }, [releaseHandTrackingResources]);

  const stopWebcam = useCallback(() => {
    releaseWebcamResources();
    setWebcamActive(false);
    setWebcamLoadingStage(null);
    setWebcamError(null);
  }, [releaseWebcamResources]);

  const handleToggleWebcam = useCallback(async () => {
    if (webcamActiveRef.current || webcamLoadingRef.current) {
      stopWebcam();
      return;
    }
    const session = webcamSessionRef.current + 1;
    webcamSessionRef.current = session;
    const abortController = new AbortController();
    webcamAbortControllerRef.current = abortController;
    webcamLoadingRef.current = true;
    let failureStage: StudioMannequinWebcamErrorStage = "camera";

    try {
      setWebcamLoadingStage("engine");
      setWebcamError(null);
      if (window.isSecureContext === false) {
        throw createWebcamPreflightError("StudioMannequinInsecureContextError", "Camera access requires a secure context.");
      }
      if (!navigator.mediaDevices?.getUserMedia) {
        throw createWebcamPreflightError("StudioMannequinCameraUnavailableError", "navigator.mediaDevices.getUserMedia is unavailable.");
      }
      failureStage = "engine";
      const landmarker = await initStudioMannequinPoseLandmarker({ signal: abortController.signal });
      if (webcamSessionRef.current !== session || abortController.signal.aborted) return;

      failureStage = "camera";
      setWebcamLoadingStage("camera");
      const stream = await requestStudioMannequinCameraStream(
        () => navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: { ideal: "user" } },
        }),
        { signal: abortController.signal },
      );
      if (webcamSessionRef.current !== session || abortController.signal.aborted) {
        stopStudioMannequinMediaStream(stream);
        return;
      }
      webcamStreamRef.current = stream;
      const video = webcamVideoRef.current;
      if (!video) {
        throw createWebcamPreflightError("StudioMannequinCameraUnavailableError", "The webcam preview element is unavailable.");
      }
      video.srcObject = stream;
      await video.play();
      // Stop/close already released the assigned stream. A stale playback completion
      // must not detach a newer session, which can be using the same video element.
      if (webcamSessionRef.current !== session || abortController.signal.aborted) return;
      webcamLandmarkerRef.current = landmarker;
      webcamActiveRef.current = true;
      webcamLoadingRef.current = false;
      setWebcamLoadingStage(null);
      setWebcamActive(true);
    } catch (cause) {
      if (webcamSessionRef.current !== session || abortController.signal.aborted || isStudioMannequinWebcamAbortError(cause)) {
        return;
      }
      console.warn(`Studio mannequin webcam ${failureStage} initialization failed:`, cause);
      releaseWebcamResources();
      setWebcamActive(false);
      setWebcamLoadingStage(null);
      setWebcamError(getStudioMannequinWebcamErrorMessage(failureStage, cause));
    } finally {
      if (webcamSessionRef.current === session) {
        webcamLoadingRef.current = false;
        setWebcamLoadingStage(null);
      }
    }
  }, [releaseWebcamResources, stopWebcam]);

  const handleToggleHandTracking = useCallback(() => {
    if (handTrackingLoadingRef.current || handTrackingRef.current) {
      releaseHandTrackingResources();
      setHandTracking(false);
      setHandTrackingLoading(false);
      setHandTrackingError(null);
      return;
    }
    if (!webcamActiveRef.current) return;
    const abortController = new AbortController();
    handInitAbortControllerRef.current = abortController;
    handTrackingLoadingRef.current = true;
    setHandTrackingLoading(true);
    setHandTrackingError(null);

    void initStudioMannequinHandLandmarker({ signal: abortController.signal }).then(
      (landmarker) => {
        if (abortController.signal.aborted || !webcamActiveRef.current) {
          disposeStudioMannequinHandLandmarker();
          return;
        }
        handInitAbortControllerRef.current = null;
        handLandmarkerRef.current = landmarker;
        handTrackingLoadingRef.current = false;
        handTrackingRef.current = true;
        setHandTrackingLoading(false);
        setHandTracking(true);
      },
      (cause: unknown) => {
        if (abortController.signal.aborted || isStudioMannequinWebcamAbortError(cause)) return;
        console.warn("Studio mannequin hand tracking initialization failed:", cause);
        releaseHandTrackingResources();
        setHandTracking(false);
        setHandTrackingLoading(false);
        setHandTrackingError(getStudioMannequinHandTrackingErrorMessage(cause));
      },
    );
  }, [releaseHandTrackingResources]);

  useEffect(() => {
    if (!open) stopWebcam();
  }, [open, stopWebcam]);

  useEffect(() => () => releaseWebcamResources(), [releaseWebcamResources]);

  poseRef.current = pose;

  useEffect(() => {
    if (!webcamActive) return;
    let lastVideoTime = -1;
    let standing = false;
    // 손을 못 읽은 프레임도 몸은 따라간다.
    const readHands = (video: HTMLVideoElement, bodyLandmarks?: readonly PoseLandmark[]) => {
      const landmarker = handTrackingRef.current ? handLandmarkerRef.current : null;
      if (!landmarker) return undefined;
      try {
        const detection = landmarker.detectForVideo(video, performance.now());
        try {
          const { hands } = createStudioMannequinHandFrameResult(detection, { mirror: mirrorModeRef.current, bodyLandmarks });
          handFailureStreakRef.current = 0;
          return hands;
        } finally {
          detection.close?.();
        }
      } catch (cause) {
        console.warn("Studio mannequin hand frame analysis failed:", cause);
        handFailureStreakRef.current += 1;
        if (handFailureStreakRef.current >= STUDIO_MANNEQUIN_HAND_MAX_FRAME_FAILURES) {
          releaseHandTrackingResources();
          setHandTracking(false);
          setHandTrackingError(frozenStatus2Text("studio.frozenStatus2.mannequin.handTrackingStopped", "실시간 손 인식이 반복적으로 실패해 손 추적을 중단했어요. 신체 동작 인식은 계속돼요."));
        }
        return undefined;
      }
    };
    const loop = () => {
      if (!webcamActiveRef.current) return;
      try {
        const video = webcamVideoRef.current;
        const landmarker = webcamLandmarkerRef.current;
        if (
          !poseFrozenRef.current
          && video
          && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA
          && video.currentTime !== lastVideoTime
          && landmarker
        ) {
          lastVideoTime = video.currentTime;
          const detection = landmarker.detectForVideo(video, performance.now());
          try {
            const { joints } = poseRef.current;
            standing = standsInWebcamView(detection.landmarks?.[0], standing);
            // 화면 좌표는 가로세로 비율만큼 찌그러져 있어 각도는 실제 크기(m)로 잰 좌표에서 구한다.
            const seen = solvePoseToMannequinJoints(detection.worldLandmarks?.[0] ?? [], {
              mirrorMode: mirrorModeRef.current, hands: readHands(video, detection.landmarks?.[0]), current: joints,
            });
            if (Object.keys(seen).length > 0) {
              // 가져온 모델은 인형의 체형으로 잰 높이가 맞지 않아 그대로 둔다.
              const updatedPose = followStudioMannequinWebcam(poseRef.current, seen, jointLocksRef.current,
                standing && !importedModelsRef.current?.lead ? stateRef.current.params : undefined);
              if (updatedPose !== poseRef.current && poseHistoryRef.current.futureMeta) branchHistory("body");
              commitPose(updatedPose);
              sceneRef.current?.setPose(updatedPose);
            }
          } finally {
            detection.close?.();
          }
        }
      } catch (cause) {
        console.warn("Studio mannequin webcam frame analysis failed:", cause);
        releaseWebcamResources();
        setWebcamActive(false);
        setWebcamLoadingStage(null);
        setWebcamError(getStudioMannequinWebcamErrorMessage("tracking", cause));
        return;
      }
      webcamFrameRef.current = requestAnimationFrame(loop);
    };
    webcamFrameRef.current = requestAnimationFrame(loop);
    return () => {
      if (webcamFrameRef.current !== null) {
        cancelAnimationFrame(webcamFrameRef.current);
        webcamFrameRef.current = null;
      }
    };
  }, [branchHistory, commitPose, importedModelsRef, poseHistoryRef, releaseHandTrackingResources, releaseWebcamResources, webcamActive]);

  const hydrateLoadedMannequinBase = useCallback((loaded: StudioMannequinPersistentState, userEdit = false, restorePartner?: () => void) => {
    if (!restorePartner) {
      beginDocument();
      if (!userEdit) clearPoseHistory();
      else { setActiveFigure("lead"); setLastPosePresetId(null); }
    }
    commitHands(loaded.hands ?? relaxedMannequinHands());
    applyStudioMannequinLoadedState({ handsRef, breathPhaseRef, projectionRef, quadViewRef, cameraFovDegRef, perspectiveExaggerationRef, setPerspectiveExaggeration,
      activeHandContactsRef, activeContrappostoRef, morphBaseParamsRef, poseRef, duoPartnerRef, stateRevisionRef,
      stateRef, sceneRef, composePersistentState, setProjection, setQuadView, setCameraFovDeg, setActiveHandContacts, restoreExpression,
      setActiveContrapposto, setParams, setPose, restoreDuoPartner: restorePartner ?? restoreDuoPartner }, loaded, userEdit);
  }, [beginDocument, clearPoseHistory, commitHands, composePersistentState, handsRef, restoreDuoPartner, restoreExpression, setActiveFigure]);
  const { hydrateLoadedMannequinState, reconnectSceneModels, cancelRestore, restoring: modelRestoring } = useStudioMannequinImportedRestore({
    active: open, getContextKey: () => generationContextKey, getScene: () => sceneRef.current,
    getRevision: () => stateRevisionRef.current, createSpec: (nextParams) => buildStudioMannequinSpec(nextParams, handsRef.current.fingerPose),
    applyBase: hydrateLoadedMannequinBase, setModels: setImportedModels,
  });
  const { handleImportJson, handleExportJson, generationContextKey, requestedGenerationContextKeyRef } =
    useStudioMannequinJsonFiles({
      active: open,
      getScene: () => sceneRef.current,
      getRevision: () => stateRevisionRef.current,
      contextKey: requestedGenerationContextKey,
      imported: stateRef.current.imported,
      readSnapshot: () => stateRef.current,
      getFallbackParams: () => stateRef.current.params,
      hydrate: hydrateLoadedMannequinState,
      recordHistory: () => { recordDocumentHistory(); rotateGestureRecordedRef.current = true; },
      setError,
      setCaptureNotice,
      failureMessage: importedCopy.restoreFailed,
    });

  useEffect(() => {
    mountedRef.current = true; if (skipUnmountFlushRef) skipUnmountFlushRef.current = false;
    return () => {
      if (hydrationSafeForFinalFlushRef.current && !skipUnmountFlushRef?.current) {
        void stateRepository.save(stateRef.current).catch((cause: unknown) => {
          console.warn("Studio mannequin final SQLite flush failed:", cause);
        });
      }
      mountedRef.current = false;
      hydrationGenerationRef.current += 1;
      persistenceGenerationRef.current += 1;
    };
  }, [skipUnmountFlushRef, stateRepository]);

  const persistState = useCallback(async (): Promise<boolean> => {
    if (!hydrationSafeForFinalFlushRef.current) {
      setError(persistenceStatus === "memory-only" ? frozenStatus2Text("studio.frozenStatus2.mannequin.sqliteUnknownSave", "기존 SQLite 상태를 확인하지 못해 저장하거나 닫을 수 없어요. JSON으로 내보낸 뒤 다시 열어 주세요.") : frozenStatus2Text("studio.frozenStatus2.mannequin.sqliteLoadingRetry", "기존 SQLite 상태를 불러오는 중이에요. 완료된 뒤 다시 시도해 주세요."));
      return false;
    }
    const generation = persistenceGenerationRef.current + 1;
    persistenceGenerationRef.current = generation;
    setPersistenceStatus("saving");
    try {
      for (let attempt = 0; attempt < 4; attempt += 1) {
        const revision = stateRevisionRef.current;
        await stateRepository.save(stateRef.current);
        if (!mountedRef.current || persistenceGenerationRef.current !== generation) return false;
        if (stateRevisionRef.current === revision) {
          setPersistenceStatus("ready");
          setError(null);
          return true;
        }
      }
      throw new Error(frozenStatus2Text("studio.frozenStatus2.mannequin.snapshotUnstable", "저장 중 포즈가 계속 변경되어 안정된 스냅샷을 만들지 못했어요."));
    } catch (cause) {
      if (mountedRef.current && persistenceGenerationRef.current === generation) {
        setPersistenceStatus("memory-only");
        const detail = getErrorText(cause, frozenStatus2Text("studio.frozenStatus2.mannequin.storageError", "저장소 오류"));
        setError(frozenStatus2Text("studio.frozenStatus2.mannequin.saveFailed", { detail }, "SQLite/OPFS에 데생 인형 상태를 저장하지 못했어요. 현재 탭 메모리 임시 · 새로고침 시 사라짐. JSON 내보내기로 보존한 뒤 다시 닫아 주세요: {detail}"));
      }
      return false;
    }
  }, [persistenceStatus, stateRepository]);

  const closeWithPersist = useCallback(() => {
    if (!hydrationSafeForFinalFlushRef.current) {
      setError(persistenceStatus === "memory-only" ? frozenStatus2Text("studio.frozenStatus2.mannequin.sqliteUnknownCloseSave", "기존 SQLite 상태를 확인하지 못해 닫으면서 저장할 수 없어요. JSON으로 내보낸 뒤 다시 열어 주세요.") : frozenStatus2Text("studio.frozenStatus2.mannequin.sqliteLoadingRetryClose", "기존 SQLite 상태를 불러오는 중이에요. 완료된 뒤 다시 닫아 주세요."));
      return;
    }
    releaseWebcamResources();
    setWebcamActive(false);
    setWebcamLoadingStage(null);
    void persistState().then((saved) => {
      if (saved && mountedRef.current) onClose();
    });
  }, [onClose, persistState, persistenceStatus, releaseWebcamResources]);

  const closeWithoutPersist = useCallback(async () => {
    if (!(await confirmStudioDestructiveAction(studioDiscardUnpersistedMannequinStateRequest())) || !mountedRef.current) return;
    releaseWebcamResources();
    setWebcamActive(false);
    setWebcamLoadingStage(null);
    onClose();
  }, [onClose, releaseWebcamResources]);

  useEffect(() => {
    if (!open) return;
    const generation = hydrationGenerationRef.current + 1;
    hydrationGenerationRef.current = generation;
    hydrationSafeForFinalFlushRef.current = false;
    const startingRevision = stateRevisionRef.current;
    const startingModelRestoreScope = requestedGenerationContextKeyRef.current;
    let active = true;
    setPersistenceStatus("loading");
    setError(null);
    void stateRepository.load().then(async (stored) => {
        if (requestedGenerationContextKeyRef.current !== startingModelRestoreScope) return;
      if (!active || !mountedRef.current || hydrationGenerationRef.current !== generation) return;
      if (stateRevisionRef.current !== startingRevision) {
        hydrationSafeForFinalFlushRef.current = true;
        setPersistenceStatus("ready");
        return;
      }
      if (stored) {
        const restoration = hydrateLoadedMannequinState(stored, false);
        const restoredRevision = typeof restoration === "number" ? restoration : await restoration;
        if (requestedGenerationContextKeyRef.current !== startingModelRestoreScope || (!active || !mountedRef.current || hydrationGenerationRef.current !== generation) || stateRevisionRef.current !== restoredRevision) return;
      } else if (typeof window !== "undefined" && window.location.hash.includes("mannequin=")) {
        const hashResult = parseStudioMannequinShareHashWithDiagnostics(window.location.hash, { fallbackParams: stateRef.current.params });
        if (hashResult) {
          if (hashResult.ok) {
            const restoration = hydrateLoadedMannequinState(hashResult.state, true);
            const restoredRevision = typeof restoration === "number" ? restoration : await restoration;
        if (requestedGenerationContextKeyRef.current !== startingModelRestoreScope || (!active || !mountedRef.current || hydrationGenerationRef.current !== generation) || stateRevisionRef.current !== restoredRevision) return;
            if (hashResult.warnings.length > 0) setCaptureNotice(hashResult.warnings.join(" "));
          } else {
            setError(hashResult.messageKo);
          }
        }
      }
      hydrationSafeForFinalFlushRef.current = true;
      setPersistenceStatus("ready");
    }).catch((cause: unknown) => {
      if (!active || !mountedRef.current || hydrationGenerationRef.current !== generation) return;
        if (requestedGenerationContextKeyRef.current !== startingModelRestoreScope) return;
        if (cause instanceof DOMException && cause.name === "AbortError"
          && stateRevisionRef.current !== startingRevision) {
        hydrationSafeForFinalFlushRef.current = true;
        setPersistenceStatus("ready");
        return;
      }
      setPersistenceStatus("memory-only");
      const detail = getErrorText(cause, frozenStatus2Text("studio.frozenStatus2.mannequin.storageError", "저장소 오류"));
      setError(frozenStatus2Text("studio.frozenStatus2.mannequin.loadFailed", { detail }, "SQLite/OPFS에서 데생 인형 상태를 불러오지 못해 기본값을 현재 탭 메모리에만 유지해요. 현재 탭 메모리 임시 · 새로고침 시 사라짐: {detail}"));
    });
    return () => {
      active = false;
      if (hydrationGenerationRef.current === generation) hydrationGenerationRef.current += 1;
    };
  }, [hydrateLoadedMannequinState, loadRetry, open, stateRepository, requestedGenerationContextKey, requestedGenerationContextKeyRef]);

  function retryScene() {
    setSceneError(null); setWebglContextLost(false); setReadyScene(null);
    // 첫 로드가 끊긴 경우에만 저장소를 다시 읽는다. 이미 편집한 원고는 메모리의 상태를 쓴다.
    const reload = !hydrationSafeForFinalFlushRef.current && stateRevisionRef.current === 0;
    setSceneRetry({ scope: generationContextKey, load: loadRetry + Number(reload) });
  }
  // 설정을 바꿀 때 씬을 다시 만들지 않는다. 재연결 시에는 마지막으로 편집한 값을 읽는다.
  const onScenePoseEdited = useEffectEvent((editedPose: StudioMannequinPose) => {
    notePoseEdited();
    const prevPose = poseRef.current;
    const locked = applyStudioMannequinJointLocks(prevPose, editedPose, jointLocksRef.current);
    const hasPins = pinsRef.current.leftFoot || pinsRef.current.rightFoot || pinsRef.current.pelvis || pinsRef.current.leftHand || pinsRef.current.rightHand;
    const pinAdjusted = hasPins ? applyPinPreservingPoseEdit(buildStudioMannequinSpec(stateRef.current.params, handsRef.current.fingerPose), prevPose, locked, pinsRef.current) : locked;
    const grounded = groundFootPose(pinAdjusted, stateRef.current.params);
    if (!studioMannequinPosesNearlyEqual(grounded.pose, prevPose)) {
      recordPoseHistoryOncePerGesture();
      applySemanticMeta(reconcileStudioMannequinSemanticContactsAfterManualEdit(prevPose, grounded.pose, readCurrentSemanticMeta()));
    }
    commitPose(grounded.pose, grounded.applied ? "panel" : "scene");
  });
  const readSceneSetup = useEffectEvent(() => ({
    spec, surfaceMode, materialStyle, selectedJointId, activeFigure: duo.activeFigure, selectedCameraAngle,
    scope: generationContextKey, restoreFailed: importedCopy.restoreFailed,
  }));
  useEffect(() => {
    if (!open) return;
    const container = viewportRef.current;
    if (!container) return;

    let resizeObserver: ResizeObserver | undefined;
    const releaseScene = () => {
      resizeObserver?.disconnect();
      const mounted = sceneRef.current;
      sceneRef.current = null;
      cancelRestore(); setCaptureCamera(null); setReadyScene(null);
      mounted?.dispose();
    };
    let handle: StudioMannequinSceneHandle;
    try {
      const setup = readSceneSetup();
      handle = createStudioMannequinScene({
        container, initialSpec: setup.spec, initialSurfaceMode: setup.surfaceMode,
        initialPose: stateRef.current.pose, initialPerspectiveExaggeration: perspectiveExaggerationRef.current,
        initialLightingRig: lightingRigRef.current,
        onCaptureCameraChange: setCaptureCamera,
        onSelectJoint: (jointId) => setSelectedJointId(jointId),
        onPoseEdited: (editedPose) => onScenePoseEdited(editedPose),
        onContextLost: () => setWebglContextLost(true),
        onContextRestored: () => setWebglContextLost(false),
      });
      sceneRef.current = handle;
      if (projectionRef.current !== "perspective") handle.setProjection(projectionRef.current);
      attachDuoScene(handle);
      if (setup.materialStyle !== "wood") handle.setMaterialStyle(setup.materialStyle);
      if (setup.selectedJointId) {
        handle.selectJoint(setup.selectedJointId, setup.activeFigure);
        setSelectedJointId(setup.selectedJointId);
      }
      if (typeof setup.selectedCameraAngle === "string") handle.setCameraPreset(setup.selectedCameraAngle);
      else if (setup.selectedCameraAngle) handle.setCameraFovDeg?.(cameraFovDegRef.current, setup.selectedCameraAngle);
      setReadyScene(handle); setSceneError(null);
      if (sceneRetry?.scope === setup.scope && hydrationSafeForFinalFlushRef.current) {
        void reconnectSceneModels({
          readSnapshot: () => stateRef.current, onAttached: () => attachDuoScene(handle),
          onFailure: () => { releaseScene(); setSceneError(setup.restoreFailed); },
        });
      }
    } catch (cause) {
      releaseScene();
      const fallbackMsg = frozenStatus2Text("studio.frozenStatus2.mannequin.sceneInitFailed", "3D 데생 인형 씬을 초기화하지 못했어요. WebGL 지원을 확인하세요.");
      setSceneError(isStudioMannequinWebglUnavailableError(cause) ? fallbackMsg : getErrorText(cause, fallbackMsg));
      return;
    }

    if (sceneRef.current === handle && typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver(([entry]) => { if (entry) handle.resize(entry.contentRect.width, entry.contentRect.height); });
      resizeObserver.observe(container);
    }
    return releaseScene;
  }, [attachDuoScene, open, sceneRetry, reconnectSceneModels, cancelRestore]);

  const previousBodyParams = useRef<typeof effectiveParams | null>(null);
  useEffect(() => {
    sceneRef.current?.setBodySpec(spec, previousBodyParams.current === effectiveParams ? "fingers" : undefined);
    previousBodyParams.current = effectiveParams;
  }, [spec, effectiveParams]);

  useStudioMannequinSceneSettings(readyScene, { surfaceMode, expression: activeExpression, pectoralVolume, muscleDefinition, fingerPose,
    leftSplayDeg, rightSplayDeg, jointLocks, scapulohumeralRhythm, guideVisibility, quadView, cameraFovDeg });

  useEffect(() => {
    const source = poseSourceRef.current;
    poseSourceRef.current = "panel";
    if (source === "gaze") sceneRef.current?.setPose(pose, { preserveCamera: true });
    else if (source !== "scene") sceneRef.current?.setPose(pose);
  }, [pose]);

  const handleModalDismiss = useCallback(() => {
    if (capturing) return;
    if (sceneError && persistenceStatus !== "ready") { onClose(); return; }
    if (persistenceStatus === "ready") closeWithPersist();
  }, [capturing, closeWithPersist, onClose, persistenceStatus, sceneError]);
  useStudioModalSheet({ activeKey: open && presentation === "modal" ? "studio-mannequin-poser-modal" : null, dialogRef, rootRef: modalRootRef, onDismiss: handleModalDismiss });

  const applyDuoPreset = useCallback((presetId: string, leadPose: StudioMannequinPose) => {
    const before = { partner: duoPartnerRef.current, partnerHistory: duo.readHistory(), posePreset: lastPosePresetId };
    const plan = placeDuo({ presetId, leadPose, leadParams: params });
    commitPoseWithHistory(plan.leadPose, { hands: highFiveHands(plan, "lead", handsRef.current) }, { duo: before });
    setActiveFigure("lead");
  }, [commitPoseWithHistory, duo, handsRef, lastPosePresetId, params, placeDuo, setActiveFigure]);
  const applyPosePreset = useCallback((presetId: string) => {
    const preset = STUDIO_MANNEQUIN_POSE_PRESETS.find((entry) => entry.id === presetId);
    if (!preset) return;
    setLastPosePresetId(presetId);
    if (isStudioMannequinDuoPreset(preset)) return applyDuoPreset(presetId, resolveStudioMannequinLibraryPresetPose(preset, params, poseRef.current));
    const handOnly = studioMannequinPosePresetScope(preset) === "hand-only";
    if (applyPoseToPartner((partner) => resolveStudioMannequinLibraryPresetPose(preset, partner.params, partner.pose), handOnly ? preset.id : undefined)) return;
    const nextMeta: StudioMannequinPoseSemanticMeta = handOnly
      ? { contrapposto: activeContrappostoRef.current, hands: resolveStudioMannequinLibraryHandState(preset.id) }
      : {};
    commitPoseWithHistory(resolveStudioMannequinLibraryPresetPose(preset, params, poseRef.current), nextMeta);
  }, [applyDuoPreset, applyPoseToPartner, commitPoseWithHistory, params]);

  const applyWebtoonPosePreset = useCallback((presetId: string) => {
    const preset = getWebtoonPosePresetById(presetId);
    if (!preset) return;
    setLastPosePresetId(presetId);
    if (isStudioMannequinDuoPreset(preset)) return applyDuoPreset(presetId, resolveStudioMannequinWebtoonPresetPose(preset, params));
    if (applyPoseToPartner((partner) => resolveStudioMannequinWebtoonPresetPose(preset, partner.params))) return;
    commitPoseWithHistory(resolveStudioMannequinWebtoonPresetPose(preset, params), {});
  }, [applyDuoPreset, applyPoseToPartner, commitPoseWithHistory, params]);

  useImperativeHandle(applyBodyRef, () => async (patch, presetId) => {
    if (!hydrationSafeForFinalFlushRef.current) return false;
    const next = clampStudioMannequinBodyParams({ ...stateRef.current.params, ...patch });
    morphBaseParamsRef.current = next;
    commitParams(next);
    if (presetId) {
      const libraryPreset = STUDIO_MANNEQUIN_POSE_PRESETS.find((entry) => entry.id === presetId);
      const webtoonPreset = libraryPreset ? null : getWebtoonPosePresetById(presetId);
      if (libraryPreset) applyPosePreset(presetId);
      else if (webtoonPreset) applyWebtoonPosePreset(presetId);
      else {
        try { setLastPosePresetId(null); commitPoseWithHistory(resolveStudioMannequinWorkbenchPose(presetId as StudioAsset3dMannequinPosePresetId, next, poseRef.current), presetId === "contrapposto" ? { contrapposto: "left" } : {}); }
        catch { return false; }
      }
    }
    return persistState();
  }, [applyPosePreset, applyWebtoonPosePreset, commitParams, commitPoseWithHistory, persistState]);

  const starterPresetAppliedRef = useRef(false);
  useEffect(() => {
    if (!open || starterPresetAppliedRef.current) return;
    const starterId = initialPosePresetId?.trim();
    if (!starterId) return;
    starterPresetAppliedRef.current = true;
    if (STUDIO_MANNEQUIN_POSE_PRESETS.some((entry) => entry.id === starterId)) {
      applyPosePreset(starterId);
    } else {
      applyWebtoonPosePreset(starterId);
    }
  }, [open, initialPosePresetId, applyPosePreset, applyWebtoonPosePreset]);

  const handleRotateSelected = useCallback((rotation: StudioMannequinVec3) => {
    if (selectedJointId) magicPoserScene.setJointRotation(selectedJointId, rotation);
  }, [magicPoserScene, selectedJointId]);

  const handleBreathPhaseChange = useCallback((nextBreath: number) => {
    breathPhaseRef.current = nextBreath; setBreathPhase(nextBreath);
    const currentMeta = readCurrentSemanticMeta();
    if (hasActiveStudioMannequinSemanticContacts(currentMeta)) {
      branchHistory("body");
      const nextSpec = buildStudioMannequinSpec(applyStudioMannequinBreathingParams(stateRef.current.params, nextBreath), handsRef.current.fingerPose);
      commitPose(retargetStudioMannequinSemanticPose(nextSpec, poseRef.current, currentMeta, jointLocksRef.current));
    }
  }, [branchHistory, handsRef, commitPose, readCurrentSemanticMeta]);

  const handleAutoBalance = useCallback(() => {
    const stabilized = stabilizeStudioMannequinCenterOfMass(spec, poseRef.current);
    commitPoseWithHistory(stabilized, readCurrentSemanticMeta());
  }, [commitPoseWithHistory, readCurrentSemanticMeta, spec]);

  const handleApplyContrapposto = useCallback((weightSide: "left" | "right") => {
    recordPoseHistory();
    rotateGestureRecordedRef.current = true;
    const res = resolveContrappostoToggleTransition({
      spec,
      currentPose: poseRef.current,
      currentMeta: readCurrentSemanticMeta(),
      weightSide,
      locks: jointLocksRef.current,
      groundFallback: (p) => groundFootPose(p, stateRef.current.params).pose,
    });
    applySemanticMeta(res.meta);
    commitPose(res.pose);
  }, [applySemanticMeta, commitPose, groundFootPose, readCurrentSemanticMeta, recordPoseHistory, spec]);

  const handleApplyHandContact = useCallback((side: "left" | "right", targetId: StudioMannequinHandContactTargetId) => {
    recordPoseHistory();
    rotateGestureRecordedRef.current = true;
    const res = resolveHandContactToggleTransition({
      spec,
      currentPose: poseRef.current,
      currentMeta: readCurrentSemanticMeta(),
      side,
      targetId,
      locks: jointLocksRef.current,
      groundFallback: (p) => groundFootPose(p, stateRef.current.params).pose,
    });
    applySemanticMeta(res.meta);
    commitPose(res.pose);
  }, [applySemanticMeta, commitPose, groundFootPose, readCurrentSemanticMeta, recordPoseHistory, spec]);

  const handleClearSemanticContacts = useCallback(() => {
    if (!hasActiveStudioMannequinSemanticContacts(readCurrentSemanticMeta())) return;
    recordPoseHistory();
    stateRevisionRef.current += 1;
    applySemanticMeta({});
  }, [applySemanticMeta, readCurrentSemanticMeta, recordPoseHistory]);

  const handleMirrorPose = useCallback(() => {
    if (duo.editPartner(({ pose }, hands) => quickSideEdit(pose, hands, "mirror"))) return;
    recordPoseHistory(handsRef.current);
    rotateGestureRecordedRef.current = true;
    const mirroredBase = resolveStudioMannequinRenderFrame({ params, pose: poseRef.current, mirror: true, ground: true }).pose;
    const mirroredLocked = applyStudioMannequinJointLocks(poseRef.current, mirroredBase, jointLocksRef.current);
    const mirroredMeta = mirrorStudioMannequinSemanticContacts(readCurrentSemanticMeta());
    applySemanticMeta(mirroredMeta);
    const nextPose = hasActiveStudioMannequinSemanticContacts(mirroredMeta)
      ? retargetStudioMannequinSemanticPose(spec, mirroredLocked, mirroredMeta, jointLocksRef.current)
      : groundFootPose(mirroredLocked, stateRef.current.params).pose;
    commitHands(lockLead(quickSideEdit(poseRef.current, handsRef.current, "mirror").hands));
    commitPose(nextPose);
  }, [applySemanticMeta, commitHands, commitPose, duo, groundFootPose, handsRef, lockLead, params, readCurrentSemanticMeta, recordPoseHistory, spec]);

  const handleLookAtCamera = useCallback(() => {
    const target = sceneRef.current?.getCameraWorldPosition?.() ?? [0, spec.heightM * 0.88, 3.1];
    const currentMeta = readCurrentSemanticMeta();
    let next = applyStudioMannequinGazeTarget(spec, poseRef.current, target, jointLocksRef.current, 1);
    if (currentMeta.handContacts?.left || currentMeta.handContacts?.right) {
      next = retargetStudioMannequinSemanticPose(spec, next, { handContacts: currentMeta.handContacts }, jointLocksRef.current);
    }
    commitPoseWithHistory(next, currentMeta);
  }, [commitPoseWithHistory, readCurrentSemanticMeta, spec]);

  const handleRotateDirection = useCallback(
    (event: StudioMannequinRotationCommand) => {
      if (!selectedJointId) return;
      if (!event.repeat) resetPoseHistoryGesture();
      const shared = { rhythm: rhythmRef.current, mode: gizmoModeRef.current };
      if (duo.editPartner(({ pose, params }, hands) => ({
        pose: rotateJointByStep(event, selectedJointId, pose, params, hands,
          { ...shared, locks: {}, pins: UNPINNED }) ?? pose,
      }), { gesture: true })) return;
      if (jointLocksRef.current[selectedJointId]) return;
      const prevPose = poseRef.current;
      const next = rotateJointByStep(event, selectedJointId, prevPose, stateRef.current.params, handsRef.current,
        { ...shared, locks: jointLocksRef.current, pins: pinsRef.current });
      if (!next) return;
      recordPoseHistoryOncePerGesture();
      const grounded = groundFootPose(next, stateRef.current.params).pose;
      applySemanticMeta(reconcileStudioMannequinSemanticContactsAfterManualEdit(prevPose, grounded, readCurrentSemanticMeta()));
      commitPose(grounded);
    },
    [applySemanticMeta, commitPose, duo, groundFootPose, handsRef, readCurrentSemanticMeta, recordPoseHistoryOncePerGesture, resetPoseHistoryGesture, selectedJointId],
  );

  const handleProjectionChange = useCallback((next: StudioMannequinProjection) => {
    if (projectionRef.current === next) return;
    projectionRef.current = next; syncRigEdit(true);
    setProjection(next);
    sceneRef.current?.setProjection(next);
  }, [syncRigEdit]);

  const handleToggleQuadView = useCallback(() => {
    const next = !quadViewRef.current;
    quadViewRef.current = next; syncRigEdit(true);
    setQuadView(next);
    sceneRef.current?.setQuadView?.(next);
  }, [syncRigEdit]);

  const commitFov = useCallback((clamped: number) => {
    if (cameraFovDegRef.current === clamped) return;
    cameraFovDegRef.current = clamped; syncRigEdit(true); setCameraFovDeg(clamped);
  }, [syncRigEdit]);

  const { activeQuickLens, handleQuickApplyLens, handleCameraFovChange } = useStudioMannequinCamera({
    scene: readyScene, request: open ? externalCameraRequest : undefined, captured: captureCamera,
    fovDeg: cameraFovDeg, partnerOffset: duo.partner?.offset, commitFov, selectAngle: setSelectedCameraAngle, onCameraChange,
  });

  const selectFigureJoint = useCallback((joint: StudioMannequinJointId) => {
    setSelectedJointId(joint);
    sceneRef.current?.selectJoint(joint, duo.activeFigure);
  }, [duo.activeFigure]);
  const handleQuickSelectRegion = useCallback((region: QuickBodyRegionId) => {
    selectFigureJoint(QUICK_BODY_REGION_OPTIONS.find(item => item.id === region)?.primaryJoint ?? "head");
  }, [selectFigureJoint]);

  const handleQuickCopySide = useCallback((direction: "left-to-right" | "right-to-left") => {
    if (duo.editPartner(({ pose }, hands) => quickSideEdit(pose, hands, direction))) return;
    const next = quickSideEdit(poseRef.current, handsRef.current, direction);
    commitPoseWithHistory(next.pose, { hands: next.hands }, { reconcileContacts: true });
  }, [commitPoseWithHistory, duo, handsRef]);

  const handleQuickApplyHandGrip = useCallback((id: HandGripQuickPresetId, sync = multiHandSync) => {
    const linkedEdit = sync && duo.partner ? Symbol("hand-grip") : undefined;
    const partnerEdited = duo.editPartner(({ pose }) => quickHandGripEdit(pose, id), { linkedEdit });
    if (partnerEdited && !linkedEdit) return;
    const next = quickHandGripEdit(poseRef.current, id);
    commitPoseWithHistory(next.pose, { hands: next.hands, linkedEdit }, { reconcileContacts: true });
  }, [commitPoseWithHistory, duo, multiHandSync]);

  const handleQuickApplyTimeOfDay = useCallback((tod: StudioMannequinTimeOfDay) => {
    const rig = applyStudioMannequinTimeOfDay(tod);
    lightingRigRef.current = rig;
    sceneRef.current?.setLightingRig(rig);
  }, []);

  const handleQuickApplyAi = useCallback((rec: AiSceneStagingRecommendation) => {
    changeExpression(rec.expressionId);
    applyPosePreset(rec.posePresetId);
    applyRecommendedHandGrip(rec, handleQuickApplyHandGrip);
    handleQuickApplyLens(rec.cameraLensId);
    handleQuickApplyTimeOfDay(rec.mannequinTimeOfDay);
  }, [applyPosePreset, changeExpression, handleQuickApplyHandGrip, handleQuickApplyLens, handleQuickApplyTimeOfDay]);

  useStudioMannequinPageActions({
    handle: quickActionRef, scene: readyScene, solver: open ? externalSolverRequest : undefined,
    controls: {
      setGizmoMode, setPins, selectBodyRegion: handleQuickSelectRegion, mirrorPose: handleMirrorPose, applyExpression: changeExpression,
      copySideMirrored: handleQuickCopySide, applyHandGrip: handleQuickApplyHandGrip, applyCameraLens: handleQuickApplyLens, applyLightingTimeOfDay: handleQuickApplyTimeOfDay,
    },
    autoBalance: handleAutoBalance, setRhythm: setScapulohumeralRhythm, applyPosePreset, persist: persistState,
    applyUserPosePreset: async (body, savedPose) => {
      if (Object.values(jointLocksRef.current).some(Boolean)) return false;
      const next = clampStudioMannequinBodyParams(body);
      morphBaseParamsRef.current = next;
      commitParams(next);
      setLastPosePresetId(null);
      commitPoseWithHistory(normalizeStudioMannequinPose(savedPose), {}, { preservePlacement: true });
      return persistState();
    },
    canEdit: () => open && mountedRef.current && hydrationSafeForFinalFlushRef.current && persistenceStatus !== "saving"
      && !webglContextLost && !modelImporting && !modelRestoring && !capturing && !webcamActive && !handTracking && !importedModelsRef.current?.lead,
    figure: {
      stateRef, loadedDocument, hydrationGenerationRef, stateRevisionRef, poseHistoryRef, poseSourceRef, morphBaseParamsRef,
      lastPosePresetId, scapulohumeralRhythm, setPoseHistorySnapshot, setLastPosePresetId,
      capturePartnerUndo: duo.capturePartnerUndo, hydrate: hydrateLoadedMannequinBase,
    },
  });

  const handleImportCspPep = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const xml = typeof e.target?.result === "string" ? e.target.result : "";
        const imported = importCspPepPoseToMannequin(xml);
        commitPoseWithHistory(imported.pose, { hands: { ...handsRef.current, fingerPose: imported.fingerPose } });
        setCaptureNotice(`클립스튜디오 포즈 적용됨 (${imported.aliasName} · ${imported.mappedBoneCount}본)`);
        setError(null);
      } catch (cause) {
        setError(getErrorText(cause, "유효하지 않은 클립스튜디오 .pep 포즈 XML이에요."));
      }
    };
    reader.readAsText(file);
    event.target.value = "";
  }, [commitPoseWithHistory, handsRef]);

  const handleExportCspPep = useCallback(() => {
    const xml = exportMannequinPoseToCspPep(poseRef.current, "ToonStudio_Ecorche_v3", fingerPose);
    downloadTextBlob(xml, `toonstudio-pose-${Date.now()}.pep`, "application/xml");
  }, [fingerPose]);

  const handleImportCsp3dp = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const xml = typeof e.target?.result === "string" ? e.target.result : "";
        const nextParams = importCsp3dpToMannequinParams(xml, stateRef.current.params);
        morphBaseParamsRef.current = nextParams;
        commitParams(nextParams);
        setCaptureNotice("클립스튜디오 .3dp 체형 비율이 적용됐어요.");
        setError(null);
      } catch (cause) {
        setError(getErrorText(cause, "유효하지 않은 클립스튜디오 .3dp 체형 XML이에요."));
      }
    };
    reader.readAsText(file);
    event.target.value = "";
  }, [commitParams]);

  const handleExportCsp3dp = useCallback(() => {
    const xml = exportMannequinParamsToCsp3dp(stateRef.current.params);
    downloadTextBlob(xml, `toonstudio-body-${Date.now()}.3dp`, "application/xml");
  }, []);

  const handleCopyShareLink = useCallback(() => {
    const hash = encodeStudioMannequinShareHash(stateRef.current);
    const fullUrl = `${window.location.origin}${window.location.pathname}${hash}`;
    void copyStudioText(fullUrl).then((ok) => {
      if (!ok) return;
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    });
  }, []);

  const handleApplyPhotoPose = useCallback((payload: StudioVrmPhotoPoseApplyPayload): boolean => {
    if (payload.confidence.quality === "low" || payload.confidence.overall < 0.5 || payload.confidence.coverage < 0.6) {
      setError("사진 포즈 신뢰도가 낮아 적용하지 않았어요. 사람이 더 크게 보이는 전신 사진을 선택해 주세요.");
      return false;
    }
    const plan = createStudioMannequinPhotoPoseApplyPlan({
      currentPose: activePose, jointScope: payload.applyScope, mediaPipeLandmarks: payload.worldLandmarks,
      handDetections: payload.handDetections ?? [], mirrorMode: false, minimumVisibility: 0.35,
    });
    const appliedJointCount = plan.appliedJoints.filter(id => editingPartner || !jointLocks[id]).length;
    if (!appliedJointCount || !hasSufficientStudioMannequinPhotoJoints(plan.appliedJoints, payload.applyScope, STUDIO_MANNEQUIN_PHOTO_MIN_APPLIED_JOINTS)) {
      setError("사진에서 안전하게 적용할 수 있는 관절이 부족해 기존 포즈를 유지했어요. 팔·다리가 선명한 전신 사진을 다시 선택해 주세요.");
      return false;
    }
    const preservePlacement = payload.applyScope === "upper" || payload.applyScope === "arms";
    const figure = editingPartner ? duoPartnerRef.current : stateRef.current;
    // 가져온 모델은 인형의 체형으로 잰 높이가 맞지 않아 그대로 둔다.
    const nextPose = !figure || importedModelsRef.current?.[editingPartner ? "partner" : "lead"] ? plan.pose
      : standStudioMannequinPhotoPose(plan, { current: activePose, params: figure.params, locks: editingPartner ? {} : jointLocks });
    if (editingPartner && !duo.editPartner(() => ({ pose: nextPose }), { preservePlacement })) return false;
    const applied = editingPartner ? duoPartnerRef.current?.pose : commitPoseWithHistory(nextPose, {}, { reconcileContacts: true, preservePlacement });
    if (!applied || applied === activePose) return false;
    setLastPhoto({ pose: applied, partner: editingPartner, sourceName: payload.sourceName, confidencePercent: Math.round(payload.confidence.overall * 100), appliedJointCount });
    setError(null);
    return true;
  }, [activePose, commitPoseWithHistory, duo, editingPartner, importedModelsRef, jointLocks]);

  const handleShaperPresetApply = useCallback((patch: Partial<ShaperPresetSelection>) => {
    if (patch.face || patch.eye || patch.nose) {
      commitParams(clampStudioMannequinBodyParams({ ...stateRef.current.params, ...shaperFacePatch(patch) }), "face");
    }
    const edit = shaperPoseEdit(patch);
    if (!edit) return;
    setLastPosePresetId(edit.presetId);
    if (applyPoseToPartner(partner => edit.resolve(partner.params, partner.pose), edit.handId)) return;
    const contrapposto = edit.handOnly ? activeContrappostoRef.current : edit.hip ? "left" : null;
    commitPoseWithHistory(edit.resolve(stateRef.current.params, poseRef.current), {
      contrapposto, hands: edit.handId ? resolveStudioMannequinLibraryHandState(edit.handId) : undefined,
    });
  }, [applyPoseToPartner, commitParams, commitPoseWithHistory]);

  const handleShaperBodyParamsChange = useCallback((partial: Partial<StudioMannequinBodyParams>) => {
    commitParams(clampStudioMannequinBodyParams({ ...stateRef.current.params, ...partial }));
  }, [commitParams]);

  const handleExportPsdFromScene = useCallback(async () => {
    const handle = sceneRef.current;
    if (!handle) return;
    try {
      setCapturing(true);
      const result = await handle.captureDataUrl(2);
      const img = new Image();
      img.crossOrigin = "anonymous";
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = reject;
        img.src = result.pngDataUrl;
      });
      const offCanvas = document.createElement("canvas");
      offCanvas.width = result.width;
      offCanvas.height = result.height;
      const ctx = offCanvas.getContext("2d");
      if (!ctx) return;
      ctx.drawImage(img, 0, 0);
      const beauty = new Uint8ClampedArray(ctx.getImageData(0, 0, result.width, result.height).data);
      const flatColor = new Uint8ClampedArray(beauty.length);
      const shadowCel = new Uint8ClampedArray(beauty.length);
      const highlights = new Uint8ClampedArray(beauty.length);
      const lineArt = new Uint8ClampedArray(beauty.length);
      const w = result.width;
      const h = result.height;
      const luminanceAt = (i: number) => beauty[i] * 0.2126 + beauty[i + 1] * 0.7152 + beauty[i + 2] * 0.0722;

      for (let y = 0; y < h; y += 1) {
        for (let x = 0; x < w; x += 1) {
          const idx = (y * w + x) * 4;
          const alpha = beauty[idx + 3];
          if (alpha <= 4) continue;
          const normalize = Math.min(1.45, Math.max(0.72, 190 / Math.max(beauty[idx], beauty[idx + 1], beauty[idx + 2], 1)));
          flatColor[idx] = Math.min(255, Math.round(beauty[idx] * normalize));
          flatColor[idx + 1] = Math.min(255, Math.round(beauty[idx + 1] * normalize));
          flatColor[idx + 2] = Math.min(255, Math.round(beauty[idx + 2] * normalize));
          flatColor[idx + 3] = alpha;
          const lum = luminanceAt(idx);
          shadowCel[idx] = 48;
          shadowCel[idx + 1] = 36;
          shadowCel[idx + 2] = 52;
          shadowCel[idx + 3] = Math.round(alpha * Math.min(1, Math.max(0, (172 - lum) / 105)) * 0.76);
          highlights[idx] = 255;
          highlights[idx + 1] = 241;
          highlights[idx + 2] = 219;
          highlights[idx + 3] = Math.round(alpha * Math.min(1, Math.max(0, (lum - 188) / 67)) * 0.58);
        }
      }
      for (let y = 1; y < h - 1; y += 1) {
        for (let x = 1; x < w - 1; x += 1) {
          const idx = (y * w + x) * 4;
          const alpha = beauty[idx + 3];
          if (alpha <= 20) continue;
          const left = idx - 4;
          const right = idx + 4;
          const up = idx - w * 4;
          const down = idx + w * 4;
          const boundary = Math.max(Math.abs(alpha - beauty[left + 3]), Math.abs(alpha - beauty[right + 3]), Math.abs(alpha - beauty[up + 3]), Math.abs(alpha - beauty[down + 3]));
          const formEdge = Math.abs(luminanceAt(left) - luminanceAt(right)) + Math.abs(luminanceAt(up) - luminanceAt(down));
          const lineAlpha = Math.min(255, Math.round(boundary * 1.4 + Math.max(0, formEdge - 46) * 2.1));
          if (lineAlpha <= 18) continue;
          lineArt[idx] = 24;
          lineArt[idx + 1] = 20;
          lineArt[idx + 2] = 28;
          lineArt[idx + 3] = lineAlpha;
        }
      }
      const psdBlob = buildShaperLayeredPsd({ width: w, height: h, flatColor, shadowCel, highlights, lineArt });
      const url = URL.createObjectURL(psdBlob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `shaper-webtoon-${Date.now()}.psd`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (cause) {
      setError(getErrorText(cause, frozenStatus2Text("studio.frozenStatus2.mannequin.psdFailed", "PSD 내보내기를 실패했어요.")));
    } finally {
      setCapturing(false);
    }
  }, []);

  const handleCapture = useCallback(() => {
    const handle = sceneRef.current;
    if (!handle || capturing) return;
    if (!hydrationSafeForFinalFlushRef.current) {
      setError(persistenceStatus === "memory-only" ? frozenStatus2Text("studio.frozenStatus2.mannequin.sqliteUnknownCapture", "기존 SQLite 상태를 확인하지 못해 캡처를 삽입할 수 없어요. JSON으로 내보낸 뒤 다시 열어 주세요.") : frozenStatus2Text("studio.frozenStatus2.mannequin.sqliteLoadingRetryCapture", "기존 SQLite 상태를 불러오는 중이에요. 완료된 뒤 다시 캡처해 주세요."));
      return;
    }
    setCapturing(true);
    setError(null);
    void (async () => {
      try {
        const vpRect = viewportRef.current?.getBoundingClientRect(); if (vpRect && vpRect.width > 0 && vpRect.height > 0) handle.resize?.(vpRect.width, vpRect.height); const result = await handle.captureDataUrl(captureScale);
        const accepted = await onInsert(result);
        if (accepted === false) {
          throw new Error(frozenStatus2Text("studio.frozenStatus2.mannequin.docChanged", "편집 중 문서가 바뀌어 캡처를 삽입하지 않았어요. 현재 페이지에서 다시 시도해 주세요."));
        }
        if (!(await persistState())) return;
        if (captureTarget === "download") setCaptureNotice(`PNG로 저장했어요 (${result.width}×${result.height})`);
        else onClose();
      } catch (cause) {
        setError(getErrorText(cause, frozenStatus2Text("studio.frozenStatus2.mannequin.captureFailed", "3D 데생 인형 캡처를 추가하지 못했어요.")));
      } finally {
        setCapturing(false);
      }
    })();
  }, [captureScale, captureTarget, capturing, onClose, onInsert, persistState, persistenceStatus]);

  useEffect(() => {
    if (!captureNotice) return;
    const timer = window.setTimeout(() => setCaptureNotice(null), 4000);
    return () => window.clearTimeout(timer);
  }, [captureNotice]);

  if (!open) return null;

  const selectedRotation: StudioMannequinVec3 = selectedJointId ? activePose.joints[selectedJointId] ?? [0, 0, 0] : [0, 0, 0];
  const engineState = sceneError ? "error" : sceneReady ? "ready" : "initializing";
  const closePanel = sceneError && persistenceStatus !== "ready"
    ? onClose
    : persistenceStatus === "memory-only"
      ? closeWithoutPersist
      : closeWithPersist;

  const captureLocked = modelImporting || modelRestoring || (persistenceStatus !== "ready" || Boolean(sceneError) || !sceneReady || webglContextLost);
  const quickControls: Studio3dPoseQuickGizmoBarProps = {
    isKo, gizmoMode, onChangeGizmoMode: setGizmoMode, pins: editingPartner ? UNPINNED : pins,
    onTogglePin: (key) => setPins(prev => ({ ...prev, [key]: !prev[key] })),
    onToggleFeetPin: () => setPins(prev => { const next = !(prev.leftFoot && prev.rightFoot); return { ...prev, leftFoot: next, rightFoot: next }; }),
    activeRegion, onSelectBodyRegion: handleQuickSelectRegion, onMirrorPose: handleMirrorPose, onCopySideMirrored: handleQuickCopySide,
    activeHandGrip: matchingHandGrip(activeHands), activeFigure: duo.partner ? duo.activeFigure : undefined, multiHandSync: Boolean(duo.partner && multiHandSync),
    onToggleMultiHandSync: () => setMultiHandSync(v => !v), onApplyHandGrip: handleQuickApplyHandGrip,
    activeCameraLens: activeQuickLens, onApplyCameraLens: handleQuickApplyLens, activeExpression, onApplyExpression: changeExpression, activeBodyPreset,
    onApplyBodyPreset: (id) => { setActiveBodyPreset(id); const next = STUDIO_MANNEQUIN_BODY_PRESETS[id].params; morphBaseParamsRef.current = next; commitParams(next); },
    history: { ...poseHistoryDescription, step: stepFigure }, onApplyAiRecommendation: handleQuickApplyAi,
  };
  const pageTools = presentation === "page" && showQuickGizmoBar ? renderPageQuickGizmoBar?.(quickControls) : null;
  const panelContent = (
    <div
      ref={dialogRef}
      tabIndex={presentation === "page" ? undefined : -1}
      role={presentation === "page" ? "region" : "dialog"}
      aria-modal={presentation === "page" ? undefined : "true"}
      aria-labelledby={dialogTitleId}
      data-studio-mannequin-dialog="true"
      data-studio-mannequin-presentation={presentation}
      data-studio-3d-reference="tooncraft"
      className={pageChrome ? "relative isolate flex min-h-0 w-full flex-1 flex-col overflow-hidden text-fg" : presentation === "page"
        ? "relative isolate flex w-full flex-col text-fg md:min-h-0 md:flex-1 md:overflow-hidden"
        : "fixed inset-0 z-[80] isolate flex flex-col overflow-hidden overscroll-none bg-canvas/85 p-2 text-fg sm:p-4"}
      style={presentation === "page" ? undefined : { paddingTop: "max(0.5rem, env(safe-area-inset-top))", paddingBottom: "max(0.5rem, env(safe-area-inset-bottom))" }}
    >
      <input ref={fileInputRef} type="file" accept=".mannequin,.json" className="hidden" onChange={handleImportJson} />
      <input ref={cspPepInputRef} type="file" accept=".pep,.xml" className="hidden" onChange={handleImportCspPep} />
      <input ref={csp3dpInputRef} type="file" accept=".3dp,.xml" className="hidden" onChange={handleImportCsp3dp} />
      <div data-studio-mannequin-surface="true" className={pageChrome ? "flex h-full w-full flex-col overflow-hidden bg-panel" : presentation === "page" ? "flex w-full flex-col rounded-[var(--atelier-radius-outer,14px)] border border-line bg-panel shadow-[var(--atelier-elevation-dock)] md:h-[clamp(28rem,calc(100dvh-18rem),42rem)] md:overflow-hidden" : "mx-auto flex h-full w-full max-w-6xl flex-col overflow-y-auto overscroll-contain rounded-2xl border border-line bg-panel shadow-2xl"}>
        {pageChrome ? (
          <StudioPoserPageHeader chrome={pageChrome} titleId={dialogTitleId} engineState={engineState} saveStatus={persistenceStatus} notice={captureNotice}
            download={captureTarget === "download"} busy={capturing || captureLocked} copiedLink={copiedLink} isKo={isKo}
            onCapture={handleCapture} onPhotoPose={() => choosePageTool("pose")} onExportJson={handleExportJson}
            onImportJson={() => fileInputRef.current?.click()} onCopyLink={handleCopyShareLink} />
        ) : (
        <header data-studio-mannequin-header="true" className="flex shrink-0 flex-wrap items-center justify-between gap-1.5 border-b border-line/70 px-3 py-1.5">
          <div className="flex min-w-0 items-center gap-2">
            <h2 id={dialogTitleId} className="flex shrink-0 items-center gap-1.5 text-sm font-bold tracking-tight"><StudioToolArtwork tool="mannequin" className="[--studio-tool-art-size:20px]" />3D 데생 인형</h2>
            <StudioMannequinEngineStatusBadge state={engineState} />
            <StudioPoserSaveNotice status={persistenceStatus} notice={captureNotice} />
              <StudioMannequinPoserHeaderActions onExportJson={handleExportJson} onImportJson={() => fileInputRef.current?.click()} onCopyShareLink={handleCopyShareLink} copiedLink={copiedLink} onOpenPhotoPose={() => setTab("pose")} />
          </div>
          <div className="flex min-w-0 items-center gap-1.5">
            <ModalStatusSlot className="flex min-w-0 items-center justify-end [&>[data-service-status-placement]]:max-h-11 [&_button]:size-11" />
            {presentation === "page" ? null : (
              <StudioMannequinModalCloseButton
                disabled={!sceneError && (persistenceStatus === "idle" || persistenceStatus === "loading" || persistenceStatus === "saving")}
                title={!sceneError && (persistenceStatus === "loading" || persistenceStatus === "idle") ? "포즈 상태를 불러온 뒤 닫을 수 있어요." : persistenceStatus === "memory-only" ? "현재 탭의 변경을 저장하지 않고 닫아요. 먼저 JSON으로 내보내세요." : undefined}
                onClose={closePanel}
              />
            )}
          </div>
        </header>
        )}

        {showQuickGizmoBar && !pageTools && !pageChrome ? (
          <div className="max-h-[clamp(8rem,30dvh,24rem)] shrink-0 overflow-y-auto overscroll-contain border-b border-line/70 px-3 py-2">
            <Studio3dPoseQuickGizmoBar {...quickControls} compact />
          </div>
        ) : null}

        <div className={cn("flex flex-1 flex-col md:flex-row", pageChrome ? "min-h-0 overflow-hidden" : presentation === "page" ? "min-h-0" : "min-h-[19rem] md:min-h-[11.5rem]")}>
          <div data-studio-mannequin-stage="true" className={pageChrome ? "relative min-h-0 w-full flex-1" : presentation === "page" ? "relative min-h-[16rem] w-full md:min-h-0 md:flex-1" : "relative min-h-[11.5rem] flex-1 basis-1/2"}>
            {sceneError ? (
              <StudioMannequinSceneErrorStage message={sceneError} presentation={presentation} onRetry={retryScene} onReturnToStudio={closePanel} />
            ) : (
              <div
                ref={viewportRef}
                className={cn("absolute inset-0", STUDIO_FOCUS_RING)}
                data-studio-mannequin-viewport="true"
                role="group" aria-label="3D 데생 인형 뷰포트"
                {...viewportGestures.handlers}
              />
            )}
            {sceneError || (pageChrome && !selectedJointId) ? null : <StudioMannequinRotationControls disabled={!selectedJointId || (!editingPartner && !!jointLocks[selectedJointId])} onRotate={handleRotateDirection} />}
            {sceneError ? null : <StudioMannequinDuoFigureSwitch duo={duo} />}
            {pageChrome && !asideOpen ? <StudioPoserHistoryCorner canUndo={poseHistoryDescription.canUndo} canRedo={poseHistoryDescription.canRedo} isKo={isKo} onStep={stepFigure} /> : null}
            <StudioMannequinViewportNotices error={error} webglContextLost={webglContextLost} sceneError={sceneError} onRetryWebgl={retryScene} onReturnTo2d={closePanel} />
          </div>

          <aside data-studio-mannequin-aside-scroll="true" hidden={!asideOpen} className={pageChrome ? (asideOpen ? "flex max-h-[44%] w-full shrink-0 flex-col overflow-y-auto overscroll-contain border-t border-line/70 md:max-h-none md:w-[340px] md:border-l md:border-t-0" : "hidden") : presentation === "page" ? "flex w-full flex-col overflow-y-auto overscroll-contain border-t border-line/70 md:min-h-0 md:w-[320px] md:flex-none md:border-l md:border-t-0" : "flex min-h-0 w-full flex-1 basis-1/2 flex-col overflow-y-auto overscroll-contain border-t border-line/70 md:w-[320px] md:flex-none md:basis-auto md:border-l md:border-t-0"}>
            {pageChrome ? null : <nav className="grid shrink-0 grid-cols-3 gap-1 border-b border-line/60 p-2" aria-label="데생 인형 설정 탭">
              {TABS.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => setTab(entry.id)}
                  aria-pressed={tab === entry.id}
                  className={cn(studioSegmentChipClass(tab === entry.id), "min-h-11 min-w-0 justify-center gap-1 whitespace-nowrap rounded-xl px-2")}
                >
                  {entry.icon}
                  {entry.label}
                </button>
              ))}
            </nav>}

            <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-line/60 px-3 py-2" aria-label="포즈 변경 히스토리">
              <button
                type="button"
                onClick={() => stepFigure("undo")}
                disabled={!poseHistoryDescription.canUndo}
                title={poseHistoryDescription.canUndo ? `이전 포즈로 되돌리기 (${poseHistoryDescription.undoCount}개)` : frozenStatus2Text("studio.frozenStatus2.mannequin.undoUnavailable", "되돌릴 변경이 없어요")}
                aria-label={`되돌리기${poseHistoryDescription.canUndo ? ` (${poseHistoryDescription.undoCount}개 가능)` : ""}`}
                className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line px-2.5 py-1.5 text-xs font-semibold text-fg-2 transition-colors hover:border-accent/60 hover:text-fg disabled:cursor-not-allowed disabled:opacity-40 pointer-coarse:min-h-11"
              >
                <Undo2 size={13} aria-hidden /> 되돌리기
              </button>
              <button
                type="button"
                onClick={() => stepFigure("redo")}
                disabled={!poseHistoryDescription.canRedo}
                title={poseHistoryDescription.canRedo ? `다시 실행하기 (${poseHistoryDescription.redoCount}개)` : frozenStatus2Text("studio.frozenStatus2.mannequin.redoUnavailable", "다시 실행할 변경이 없어요")}
                aria-label={`다시실행${poseHistoryDescription.canRedo ? ` (${poseHistoryDescription.redoCount}개 가능)` : ""}`}
                className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line px-2.5 py-1.5 text-xs font-semibold text-fg-2 transition-colors hover:border-accent/60 hover:text-fg disabled:cursor-not-allowed disabled:opacity-40 pointer-coarse:min-h-11"
              >
                <Redo2 size={13} aria-hidden /> 다시실행
              </button>
              <span className="text-xs text-fg-3">
                {editingPartner ? (isKo ? "상대 · " : "Partner · ") : null}되돌리기 {poseHistoryDescription.undoCount} · 다시실행 {poseHistoryDescription.redoCount}
              </span>
              <StudioMannequinFootGroundingToggle enabled={footGrounding.enabled} onToggle={footGrounding.onToggle} lastResult={footGrounding.lastResult} />
            </div>

            <div className="shrink-0 p-3" onPointerDownCapture={resetPoseHistoryGesture} onKeyDownCapture={resetPoseHistoryGestureOnKey}
              onClickCapture={resetPoseHistoryGesture} onDropCapture={resetPoseHistoryGesture}>
              {(tab === "pose" || tab === "magic" || tab === "joint") && !stateRef.current.imported ? (
                <StudioMannequinFingerControls {...fingerControls} disabled={capturing || modelImporting || modelRestoring} isKo={isKo} sync={multiHandSync} onSync={setMultiHandSync} />
              ) : null}
              {tab === "shaper" ? (
                <fieldset disabled={Boolean(stateRef.current.imported) || modelImporting || modelRestoring} className="min-w-0 border-0 p-0 disabled:opacity-60">
                  <StudioShaperPanel supportedCategories={SHAPER_MANNEQUIN_SUPPORTED_CATEGORIES} initialBodyParams={params} onPresetApply={handleShaperPresetApply} onBodyParamsChange={handleShaperBodyParamsChange} onExportPsd={handleExportPsdFromScene} onTriggerPoseScanner={() => setTab("pose")} onInsertCanvas={handleCapture} />
                </fieldset>
              ) : null}
              {tab === "body" ? (
                <fieldset disabled={Boolean(stateRef.current.imported) || modelImporting || modelRestoring} className="min-w-0 border-0 p-0 disabled:opacity-60">
                  <StudioMannequinBodySection
                    params={params} materialStyle={materialStyle} surfaceMode={surfaceMode} pectoralVolume={pectoralVolume} muscleDefinition={muscleDefinition} breathPhase={breathPhase}
                    onParamsChange={(next) => { morphBaseParamsRef.current = next; commitParams(next); }}
                    onApplyPreset={(presetId) => { const next = STUDIO_MANNEQUIN_BODY_PRESETS[presetId].params; morphBaseParamsRef.current = next; commitParams(next); }}
                    onApplyArchetype={(archetypeId) => { const next = resolveStudioMannequinArchetypeParams(archetypeId); morphBaseParamsRef.current = next; commitParams(next); }}
                    onMaterialStyleChange={(style) => { setMaterialStyle(style); sceneRef.current?.setMaterialStyle(style); }}
                    onSurfaceModeChange={(mode) => { setSurfaceMode(mode); sceneRef.current?.setSurfaceMode?.(mode); }}
                    onPectoralVolumeChange={setPectoralVolume} onMuscleDefinitionChange={setMuscleDefinition} onBreathPhaseChange={handleBreathPhaseChange}
                    onImportCsp3dp={() => csp3dpInputRef.current?.click()} onExportCsp3dp={handleExportCsp3dp}
                  />
                </fieldset>
              ) : null}
              {tab === "pose" ? (
                <>
                  <StudioMannequinDuoPartnerCard
                    duo={{ ...duo, undoPartner: () => stepFigure("undo", true), redoPartner: () => stepFigure("redo", true) }}
                    gazeDisabled={capturing || modelImporting || modelRestoring || (webcamActive && !poseFrozen)}
                    onMatchGaze={stateRef.current.imported ? undefined : () => duo.matchGaze({ spec, pose: poseRef.current, locks: jointLocksRef.current },
                      (next, linkedEdit) => commitPoseWithHistory(next, { ...readCurrentSemanticMeta(), linkedEdit, gazeOnly: true }, { preservePlacement: true }))}
                  />
                  <StudioVrmPhotoPoseScanner disabled={webcamActive || webcamLoading || capturing} includeHandDetection minimumApplyQuality="medium" onApply={handleApplyPhotoPose} />
                  {photoPoseApplyStatus ? (
                    <div role="status" aria-live="polite" className="mb-3 rounded-lg border border-accent/35 bg-accent-soft/60 p-2 text-xs leading-relaxed text-fg-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="min-w-0 truncate" title={photoPoseApplyStatus.sourceName}>
                          사진 포즈 적용됨 · 관절 {photoPoseApplyStatus.appliedJointCount}개 · 신뢰도 {photoPoseApplyStatus.confidencePercent}%
                        </span>
                        <span className="shrink-0 text-fg-3">위 되돌리기로 취소 가능</span>
                      </div>
                    </div>
                  ) : null}
                  <fieldset disabled={capturing || Boolean(stateRef.current.imported) || modelImporting || modelRestoring} className="min-w-0 border-0 p-0 disabled:opacity-60">
                    <StudioMannequinPoseSection
                      selectedCategory={poseCategory} onCategorySelect={setPoseCategory}
                      onApplyPreset={applyPosePreset} onApplyWebtoonPreset={applyWebtoonPosePreset}
                      applyDisabled={capturing} onMirror={handleMirrorPose}
                      onResetJoints={() => {
                        clearFingerLocks(duo.activeFigure);
                        const rest = { pose: createStudioMannequinRestPose(), hands: relaxedMannequinHands() };
                        if (!duo.editPartner(() => rest)) commitPoseWithHistory(rest.pose, { hands: rest.hands });
                      }}
                      handPose={handScannerPose} onHandPoseChange={handleScannerHandPoseChange} handWebcamActive={webcamActive && handTracking}
                      onToggleHandWebcam={async () => {
                        if (!webcamActiveRef.current) {
                          const pendingCamera = handleToggleWebcam(), session = webcamSessionRef.current;
                          await pendingCamera;
                          if (session !== webcamSessionRef.current) return;
                        }
                        handleToggleHandTracking();
                      }}
                    />
                  </fieldset>
                </>
              ) : null}
              {tab === "magic" ? (
                <div>
                  <fieldset disabled={capturing || Boolean(stateRef.current.imported) || modelImporting || modelRestoring} className="min-w-0 border-0 p-0 disabled:opacity-60">
                    <StudioMagicPoserPanel
                      scene={magicPoserScene}
                      currentPose={activePose}
                      currentFingerPose={activeHands.fingerPose}
                      hostOwnsHistory
                      onBodyMorphChange={handleMagicBodyMorphChange}
                    />
                  </fieldset>
                  <fieldset disabled={capturing || Boolean(stateRef.current.imported) || modelImporting || modelRestoring} className="min-w-0 border-0 p-0 disabled:opacity-60">
                    <StudioMannequinHandReplaceDrop scene={magicPoserScene} />
                  </fieldset>
                </div>
              ) : null}
              {tab === "joint" ? (
                <div>
                  <StudioMannequinJointSection
                    selectedJointId={selectedJointId} rotation={selectedRotation} onSelectJoint={selectFigureJoint}
                    noJointSelectedText={frozenStatus2Text("studio.frozenStatus2.mannequin.noJointSelected", "선택된 관절이 없어요. 뷰포트의 마네킹을 클릭하면 해당 부위 관절이 선택돼요.")}
                    onRotate={handleRotateSelected} onResetJoint={() => handleRotateSelected([0, 0, 0])}
                    {...(editingPartner ? {} : {
                      jointLocks, scapulohumeralRhythm, guideVisibility, balanceReport, gestureAnalysis, activeContrapposto, activeHandContacts,
                      onToggleJointLock: (id: StudioMannequinJointId) => setJointLocks(prev => toggleStudioMannequinJointLock(prev, id)),
                      onClearAllJointLocks: () => setJointLocks({}), onToggleScapulohumeralRhythm: setScapulohumeralRhythm,
                      onGuideVisibilityChange: (patch: Partial<StudioMannequinGuideVisibility>) => setGuideVisibility(prev => ({ ...prev, ...patch })),
                      onAutoBalance: handleAutoBalance, onApplyContrapposto: handleApplyContrapposto, onApplyHandContact: handleApplyHandContact,
                      onClearSemanticContacts: handleClearSemanticContacts, onLookAtCamera: handleLookAtCamera, onApplyHandPad: handleApplyHandPad,
                      onImportCspPep: () => cspPepInputRef.current?.click(), onExportCspPep: handleExportCspPep,
                    })}
                  />
                </div>
              ) : null}
              {tab === "camera" ? (
                <>
                  <StudioMannequinCameraSection
                    projection={projection} onProjectionChange={handleProjectionChange} quadView={quadView} onToggleQuadView={handleToggleQuadView}
                    cameraFovDeg={cameraFovDeg} onCameraFovChange={handleCameraFovChange} captureScale={captureScale} onCaptureScaleChange={setCaptureScale}
                    onCameraPreset={(preset) => { setSelectedCameraAngle(preset); sceneRef.current?.setCameraPreset(preset); }}
                    selectedCameraAngle={selectedCameraAngle}
                    onResetCamera={() => { setSelectedCameraAngle(null); sceneRef.current?.resetCamera(); }}
                    onCapture={handleCapture} capturing={capturing} captureLabel={captureTarget === "download" ? "PNG로 저장" : "캔버스로 캡처"}
                    captureDisabled={captureLocked}
                    webcamActive={webcamActive} webcamLoadingStage={webcamLoadingStage} webcamError={webcamError}
                    onToggleWebcam={handleToggleWebcam} poseFrozen={poseFrozen} onTogglePoseFreeze={() => setPoseFrozen((prev) => !prev)}
                    mirrorMode={mirrorMode} onToggleMirrorMode={() => setMirrorMode((prev) => !prev)}
                    handTracking={handTracking} onToggleHandTracking={handleToggleHandTracking}
                    handTrackingLoading={handTrackingLoading} handTrackingError={handTrackingError}
                  />
                  <StudioMannequinPerspectiveSection value={perspectiveExaggeration}
                    disabled={capturing || modelImporting || modelRestoring || !sceneReady || webglContextLost || persistenceStatus !== "ready"}
                    onChange={(value) => { const next = normalizeStudioMannequinPerspective(value), before = perspectiveExaggerationRef.current;
                      perspectiveExaggerationRef.current = next; syncRigEdit(before.profile !== next.profile || before.strength !== next.strength);
                      setPerspectiveExaggeration(next); sceneRef.current?.setPerspectiveExaggeration?.(next); }} />
                  <StudioMannequinImportedRigPanel getScene={() => sceneRef.current} contextKey={generationContextKey}
                    getRevision={() => stateRevisionRef.current} onBusyChange={setModelImporting}
                    onModelsChange={(models, userEdit) => { applySemanticMeta({}); setImportedModels(models, userEdit); }}
                    disabled={capturing || modelRestoring || !sceneReady || webglContextLost || persistenceStatus !== "ready"} />
                  <StudioMannequinOpenPoseExport getScene={() => sceneRef.current} scale={captureScale}
                    contextKey={generationContextKey} onBusyChange={setCapturing}
                    disabled={modelImporting || modelRestoring || Boolean(stateRef.current.imported) || (capturing || persistenceStatus !== "ready" || Boolean(sceneError) || !sceneReady || webglContextLost)} />
                  <div className="mt-3 border-t border-line/60 pt-3">
                    <StudioCompositionImageAssistPanel
                      snapshot={compositionSnapshot} contextKey={generationContextKey + ":perspective:" + perspectiveExaggeration.profile + ":" + perspectiveExaggeration.strength}
                      captureReference={(signal) => captureStudioCompositionReference(sceneRef.current, captureScale, hydrationSafeForFinalFlushRef.current, signal)}
                      captureOpenPoseReference={stateRef.current.imported ? undefined : ((signal) => captureStudioCompositionReference(sceneRef.current, captureScale, hydrationSafeForFinalFlushRef.current, signal, "openpose"))}
                      captureHandReferences={(kind, signal) => captureStudioCompositionReferenceBundle(sceneRef.current, captureScale, hydrationSafeForFinalFlushRef.current, signal, kind)}
                      onInsert={onInsert} onBusyChange={setCapturing} onInserted={persistState}
                      onInsertCaptureFallback={handleCapture} captureFallbackMode={captureTarget}
                      disabled={modelImporting || modelRestoring || (capturing || persistenceStatus !== "ready" || Boolean(sceneError) || !sceneReady || webglContextLost)}
                    />
                  </div>
                </>
              ) : null}
              <video ref={webcamVideoRef} className="hidden" playsInline muted />
            </div>
          </aside>
        </div>
        {pageChrome ? <StudioPoserPageTools chrome={pageChrome} tool={pageTool} fallback={pageTools} isKo={isKo} onChoose={choosePageTool} /> : null}
      </div>
    </div>
  );
  return presentation === "page" ? <>{panelContent}{pageChrome ? null : pageTools}</> : createPortal(panelContent, document.body);
}
