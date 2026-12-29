"use no memo";
import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";
// React Compiler 옵트아웃: 가변 호스트 백(h) 을 렌더마다 재대입해 공유하는 추출 패턴이라,
// 컴파일러가 h 참조 동일성만 보고 JSX/계산을 캐시하면 첫 렌더에서 UI 가 영구 동결된다
// (탭 전환 등 커밋된 상태 변경이 화면에 반영되지 않음).
import { readStudioBg3dEditorBindings } from "./studio-bg3d-editor-bindings";
import * as R from "./studio-bg3d-editor-runtime-bindings";
import { studioBg3dFramingOutput } from "./studio-bg3d-shot-aspect-authoring";
import { patchStudioBg3dLtStyle, type StudioBg3dLtStylePatch } from "./studio-bg3d-lt-style-edit";
import { captureStudioBg3dLtStylePreview, studioBg3dLtPreviewView, type StudioBg3dLtStylePreviewHost } from "./studio-bg3d-lt-style-preview";
import type { StudioBg3dSixPassLtSettings } from "./studio-bg3d-scene-document-types";
import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import { resolveJosa } from "@/shared/lib/resolve-josa";
import { studioBg3dDocumentRequiresSixPassReader } from "../contracts/studio-bg3d-six-pass-settings";
import type { BgPanelTab, StudioBg3dBackgroundSettings, StudioBg3dLightingSettings, StudioBg3dLineOutputSettings, StudioBg3dLtUserPresetMutationResult, StudioBg3dLtUserPresetMutationSuccess, StudioBg3dSceneDocument, StudioBg3dSunRigConfig, StudioBg3dToneOutputSettings } from "./studio-bg3d-editor-runtime-bindings";
import {
  beginStudio3dGradeDocumentGesture,
  classifyStudio3dLightingGestureCommandId,
  commitStudio3dGradeDocumentGesture,
  ensureStudio3dGradeHistory,
} from "./studio-bg3d-grade-history-bridge";
import {
  applyStudio3dLightingSettings,
  patchStudio3dSceneBackground,
} from "./studio-bg3d-grade-plates";
import { captureStudio3dPlatesFromAdapter } from "./studio-bg3d-grade-plates-production";
import {
  applyStudioBg3dWebtoonAtmospherePresetToDocument,
  getStudioBg3dWebtoonAtmospherePreset,
  resolveStudioBg3dWebtoonAtmospherePreset,
  type StudioBg3dWebtoonAtmospherePreset,
  type StudioBg3dWebtoonAtmospherePresetId,
} from "./studio-bg3d-lighting-studio";

export function attachStudioBg3dEditorLtHost(h: StudioBg3dEditorHostBag) {
  const {
    canonicalSceneDocument, generateLtUserPresetId,
    ltUserPresetFailureMessage, waitForStudioBg3dPaintFrame, createStudioBg3dLtUserPreset,
    deleteStudioBg3dLtUserPreset, renameStudioBg3dLtUserPreset, upsertStudioBg3dLtUserPreset,
    STUDIO_BG3D_LT_BUILT_IN_PRESETS, applyStudioBg3dLtPreset, applyStudioBg3dMoodRig,
    isStudioBg3dPhysicsTransientPhase, applyStudioBg3dSunRig, DEFAULT_LT_USER_PRESET_DESCRIPTION, primitives,
    lineArtPreview, setLineArtPreview, isCapturing, setIsCapturing, error, setError, setActivePanelTab,
    setModelsPanelActivated, setLtPresetPanelActivated, ltUserPresetRepository,
    ltUserPresetMutationGenerationRef, ltUserPresetPayload, setLtUserPresetPayload, setLtUserPresetNotice,
    setLtPreferredPresetId, ltManagedUserPresetId, setLtManagedUserPresetId, ltDeleteConfirmId,
    setLtDeleteConfirmId, ltUserPresetName, setLtUserPresetName, ltUserPresetDescription,
    setLtUserPresetDescription, canUndo, setCanUndo, canRedo, setCanRedo, sunRigConfig, setSunRigConfig,
    customModels, isRestoringScene, sceneBaseDocument, setSceneBaseDocument, captureRef, viewportApiRef,
    viewportBoxSize, panelScrollRef, componentActiveRef, modalAssetSessionRef, captureInFlightRef,
    physicsPhaseRef, historyRef, historyIndexRef, historyCommandTimelineRef, insertBlocked,
    commitImmediateHistoryTransition, setLtUserPresetLibraryStatus,
  } = readStudioBg3dEditorBindings(R, h);

  const handlePanelTabChange = (tab: BgPanelTab) => {
    if (tab === "models") setModelsPanelActivated(true);
    if (tab === "lt") setLtPresetPanelActivated(true);
    setActivePanelTab(tab);
    if (panelScrollRef.current) panelScrollRef.current.scrollTop = 0;
  };
  h.handlePanelTabChange = handlePanelTabChange;
  function reportLtUserPresetMutationFailure(
    result: StudioBg3dLtUserPresetMutationResult
  ): result is StudioBg3dLtUserPresetMutationSuccess {
    if (result.ok) return true;
    setLtUserPresetNotice({
      tone: "error",
      message: ltUserPresetFailureMessage(result.reason),
    });
    return false;
  }
  h.reportLtUserPresetMutationFailure = reportLtUserPresetMutationFailure;
  function persistLtUserPresetMutation(
    result: StudioBg3dLtUserPresetMutationSuccess,
    successMessage: string
  ): boolean {
    const generation = ltUserPresetMutationGenerationRef.current + 1;
    ltUserPresetMutationGenerationRef.current = generation;
    setLtUserPresetPayload(result.payload);
    setLtUserPresetLibraryStatus("saving");
    setLtUserPresetNotice({ tone: "info", message: "SQLite/OPFS에 프리셋을 저장하는 중이에요." });
    void ltUserPresetRepository.save(result.payload).then((persisted) => {
      if (
        !componentActiveRef.current ||
        ltUserPresetMutationGenerationRef.current !== generation
      ) {
        return;
      }
      setLtUserPresetPayload(persisted);
      setLtUserPresetLibraryStatus("ready");
      setLtUserPresetNotice({ tone: "success", message: successMessage });
    }).catch((cause: unknown) => {
      if (
        !componentActiveRef.current ||
        ltUserPresetMutationGenerationRef.current !== generation
      ) {
        return;
      }
      setLtUserPresetLibraryStatus("memory-only");
      setLtUserPresetNotice({
        tone: "error",
        message: `SQLite/OPFS 저장에 실패해 변경을 현재 탭 메모리에만 유지해요. 현재 탭 메모리 임시 · 새로고침 시 사라짐: ${cause instanceof Error ? cause.message : String(cause)}`,
      });
    });
    return true;
  }
  h.persistLtUserPresetMutation = persistLtUserPresetMutation;
  function currentLtUserPresetDraft(id: string) {
    return {
      id,
      name: ltUserPresetName,
      description: ltUserPresetDescription,
      line: sceneBaseDocument.output.line,
      tone: sceneBaseDocument.output.tone,
    };
  }
  h.currentLtUserPresetDraft = currentLtUserPresetDraft;
  function saveCurrentLtAsUserPreset() {
    const id = generateLtUserPresetId(ltUserPresetPayload);
    if (!id) {
      setLtUserPresetNotice({
        tone: "error",
        message: "충돌하지 않는 안전한 프리셋 ID를 만들지 못했어요. 다시 시도해 주세요.",
      });
      return;
    }
    const result = createStudioBg3dLtUserPreset(
      ltUserPresetPayload,
      currentLtUserPresetDraft(id)
    );
    if (!reportLtUserPresetMutationFailure(result)) return;
    if (!persistLtUserPresetMutation(result, `“${result.preset?.name ?? ltUserPresetName}” 프리셋을 저장했어요.`)) return;
    setLtManagedUserPresetId(id);
    setLtPreferredPresetId(id);
    setLtDeleteConfirmId(null);
  }
  h.saveCurrentLtAsUserPreset = saveCurrentLtAsUserPreset;
  function updateManagedLtUserPreset() {
    if (
      !ltManagedUserPresetId ||
      !ltUserPresetPayload.presets.some((preset) => preset.id === ltManagedUserPresetId)
    ) {
      setLtUserPresetNotice({ tone: "error", message: "업데이트할 사용자 프리셋을 먼저 선택해 주세요." });
      return;
    }
    const result = upsertStudioBg3dLtUserPreset(
      ltUserPresetPayload,
      currentLtUserPresetDraft(ltManagedUserPresetId)
    );
    if (!reportLtUserPresetMutationFailure(result)) return;
    if (!persistLtUserPresetMutation(result, `“${result.preset?.name ?? ltUserPresetName}”에 현재 LT 설정을 반영했어요.`)) return;
    setLtPreferredPresetId(ltManagedUserPresetId);
    setLtDeleteConfirmId(null);
  }
  h.updateManagedLtUserPreset = updateManagedLtUserPreset;
  function renameManagedLtUserPreset() {
    if (!ltManagedUserPresetId) {
      setLtUserPresetNotice({ tone: "error", message: "이름을 바꿀 사용자 프리셋을 먼저 선택해 주세요." });
      return;
    }
    const result = renameStudioBg3dLtUserPreset(
      ltUserPresetPayload,
      ltManagedUserPresetId,
      ltUserPresetName
    );
    if (!reportLtUserPresetMutationFailure(result)) return;
    if (!persistLtUserPresetMutation(result, resolveJosa`프리셋 이름을 “${result.preset?.name ?? ltUserPresetName}”(으)로 변경했어요.`)) return;
    setLtPreferredPresetId(ltManagedUserPresetId);
    setLtDeleteConfirmId(null);
  }
  h.renameManagedLtUserPreset = renameManagedLtUserPreset;
  function deleteManagedLtUserPreset() {
    if (!ltManagedUserPresetId) {
      setLtUserPresetNotice({ tone: "error", message: "삭제할 사용자 프리셋을 먼저 선택해 주세요." });
      return;
    }
    if (ltDeleteConfirmId !== ltManagedUserPresetId) {
      setLtDeleteConfirmId(ltManagedUserPresetId);
      setLtUserPresetNotice({
        tone: "info",
        message: "삭제 버튼을 한 번 더 누르면 이 프리셋이 로컬 라이브러리에서 삭제돼요.",
      });
      return;
    }
    const deletingName = ltUserPresetPayload.presets.find(
      (preset) => preset.id === ltManagedUserPresetId
    )?.name;
    const result = deleteStudioBg3dLtUserPreset(
      ltUserPresetPayload,
      ltManagedUserPresetId
    );
    if (!reportLtUserPresetMutationFailure(result)) return;
    if (!persistLtUserPresetMutation(result, resolveJosa`“${deletingName ?? "사용자 프리셋"}”을(를) 삭제했어요.`)) return;
    setLtManagedUserPresetId(null);
    setLtPreferredPresetId(null);
    setLtDeleteConfirmId(null);
    setLtUserPresetName("");
    setLtUserPresetDescription(DEFAULT_LT_USER_PRESET_DESCRIPTION);
  }
  h.deleteManagedLtUserPreset = deleteManagedLtUserPreset;
  function applyLtPreset(presetId: string) {
    const applied = applyStudioBg3dLtPreset(
      sceneBaseDocument,
      presetId,
      ltUserPresetPayload
    );
    if (!applied) {
      setError("LT 프리셋을 장면 원본에 안전하게 적용하지 못했어요.");
      return;
    }
    const userPreset = ltUserPresetPayload.presets.find((preset) => preset.id === presetId);
    const builtInPreset = STUDIO_BG3D_LT_BUILT_IN_PRESETS.find((preset) => preset.id === presetId);
    setSceneBaseDocument(applied);
    setLineArtPreview(applied.output.line.enabled);
    setLtPreferredPresetId(presetId);
    setLtDeleteConfirmId(null);
    if (userPreset) {
      setLtManagedUserPresetId(userPreset.id);
      setLtUserPresetName(userPreset.name);
      setLtUserPresetDescription(userPreset.description);
    } else {
      setLtManagedUserPresetId(null);
      if (builtInPreset) {
        setLtUserPresetName(`${builtInPreset.name} 사본`);
        setLtUserPresetDescription(builtInPreset.description);
      }
    }
    setError(null);
  }
  h.applyLtPreset = applyLtPreset;
  h.updateSixPassLt = (settings: StudioBg3dSixPassLtSettings | null): boolean => {
    if (isStudioBg3dPhysicsTransientPhase(physicsPhaseRef.current) || h.insertBlocked || h.isCapturing || h.isRestoringScene) return false;
    if (settings && h.sixPassLtUnavailableReason) { setError(h.sixPassLtUnavailableReason); return false; }
    if (settings && !h.captureRef.current?.adapter?.sixPassProfile) {
      setError(translateBilingualPair("Bg3dSixPass", "현재 렌더러는 실제 6패스 분리 캡처를 지원하지 않아요. Three.js WebGL 렌더러가 필요해요.", "This renderer does not support six-pass capture. Select the Three.js WebGL renderer."));
      return false;
    }
    const { sixPassLt: previous, ...output } = sceneBaseDocument.output;
    if (JSON.stringify(previous ?? null) === JSON.stringify(settings)) return true;
    const candidate = { ...sceneBaseDocument, output: { ...output, ...(settings ? { sixPassLt: settings } : {}) } };
    const next = canonicalSceneDocument({ ...candidate, version: studioBg3dDocumentRequiresSixPassReader(candidate) ? 4 : 3 });
    if (!next) { setError(translateBilingualPair("Bg3dSixPass", "6패스 LT 설정을 장면에 저장하지 못했어요.", "Could not save six-pass LT settings to the scene.")); return false; }
    commitImmediateHistoryTransition(primitives, customModels, next, undefined, { label: "6패스 LT 출력 설정", source: "inspector" });
    setSceneBaseDocument(next);
    setError(null);
    return true;
  };
  function commitLtStyle(patch: StudioBg3dLtStylePatch, atmosphere?: StudioBg3dWebtoonAtmospherePresetId | null) {
    if (captureInFlightRef.current || h.isRestoringScene || isStudioBg3dPhysicsTransientPhase(physicsPhaseRef.current)) return;
    if (atmosphere) return applyWebtoonAtmospherePreset(atmosphere, patch);
    const next = patchStudioBg3dLtStyle(sceneBaseDocument, patch);
    if (JSON.stringify(next.output) === JSON.stringify(sceneBaseDocument.output)) return;
    commitImmediateHistoryTransition(primitives, customModels, next, undefined, { label: "선·톤 설정", source: "inspector" });
    setSceneBaseDocument(next); setError(null);
  }
  h.updateLtStyle = commitLtStyle;
  function updateLtLineSettings(patch: Partial<StudioBg3dLineOutputSettings>) { commitLtStyle({ line: patch }); }
  h.updateLtLineSettings = updateLtLineSettings;
  function updateLtToneSettings(patch: Partial<StudioBg3dToneOutputSettings>) { commitLtStyle({ tone: patch }); }
  h.updateLtToneSettings = updateLtToneSettings;
  const ltStylePreview: StudioBg3dLtStylePreviewHost = {
    readView: () => viewportApiRef.current
      ? studioBg3dLtPreviewView(viewportApiRef.current.readView(), captureRef.current.camera)
      : sceneBaseDocument.camera,
    readReferenceHeight: () => viewportBoxSize?.height || 640,
    render: (document, signal) => {
      const session = modalAssetSessionRef.current;
      return captureStudioBg3dLtStylePreview({ document, signal, readCapture: () => captureRef.current,
        isActive: () => componentActiveRef.current && modalAssetSessionRef.current === session,
        waitForPaint: waitForStudioBg3dPaintFrame,
        acquire: () => {
          if (captureInFlightRef.current || h.isRestoringScene || isStudioBg3dPhysicsTransientPhase(physicsPhaseRef.current)) return null;
          const previous = lineArtPreview;
          captureInFlightRef.current = true; setLineArtPreview(false); setIsCapturing(true);
          return () => {
            if (modalAssetSessionRef.current !== session) return;
            captureInFlightRef.current = false;
            if (componentActiveRef.current) { setLineArtPreview(previous); setIsCapturing(false); }
          };
        },
      });
    },
  };
  h.ltStylePreview = ltStylePreview;
  function updateLtExportHeight(exportHeight: number) {
    setSceneBaseDocument((current: StudioBg3dSceneDocument) => {
      const candidate: StudioBg3dSceneDocument = {
        ...current,
        output: { ...current.output, exportHeight },
      };
      return canonicalSceneDocument(candidate) ?? current;
    });
    setError(null);
  }
  h.updateLtExportHeight = updateLtExportHeight;
  function updateLtExportAspectRatio(exportAspectRatio: number | null) {
    if (captureInFlightRef.current || h.isRestoringScene || isStudioBg3dPhysicsTransientPhase(physicsPhaseRef.current)) return;
    const output = studioBg3dFramingOutput(sceneBaseDocument.output, exportAspectRatio);
    if (!output || output === sceneBaseDocument.output) return;
    const next = canonicalSceneDocument({ ...sceneBaseDocument, output });
    if (!next) return;
    commitImmediateHistoryTransition(primitives, customModels, next, undefined, { label: "삽입 비율", source: "inspector" });
    setSceneBaseDocument(next);
    setError(null);
  }
  h.updateLtExportAspectRatio = updateLtExportAspectRatio;
  if (!h.gradeHistoryRef) h.gradeHistoryRef = { current: null };
  if (!h.ltGradeDocumentGestureRef) h.ltGradeDocumentGestureRef = { current: null };
  if (!h.ltGradeDocumentGestureTimerRef) h.ltGradeDocumentGestureTimerRef = { current: null };
  if (!h.ltGradeDocumentLatestRef) h.ltGradeDocumentLatestRef = { current: null };
  const gradeHistoryRef = h.gradeHistoryRef;
  const ltGradeDocumentGestureRef = h.ltGradeDocumentGestureRef;
  const ltGradeDocumentGestureTimerRef = h.ltGradeDocumentGestureTimerRef;
  const ltGradeDocumentLatestRef = h.ltGradeDocumentLatestRef;
  const ltCommandHistoryRefs = {
    historyRef,
    historyIndexRef,
    historyCommandTimelineRef,
  };
  function scheduleStudio3dPlateCapture(scene: StudioBg3dSceneDocument) {
    void captureStudio3dPlatesFromAdapter(
      scene,
      48,
      27,
      captureRef?.current?.adapter ?? null,
    );
  }
  function clearLtGradeDocumentGestureTimer() {
    if (ltGradeDocumentGestureTimerRef.current !== null) {
      clearTimeout(ltGradeDocumentGestureTimerRef.current);
      ltGradeDocumentGestureTimerRef.current = null;
    }
  }
  function finishLtDocumentGesture() {
    clearLtGradeDocumentGestureTimer();
    const gesture = ltGradeDocumentGestureRef.current;
    const afterDocument = ltGradeDocumentLatestRef.current ?? sceneBaseDocument;
    ltGradeDocumentGestureRef.current = null;
    ltGradeDocumentLatestRef.current = null;
    if (!gesture) return;
    const committed = commitStudio3dGradeDocumentGesture({
      gesture,
      refs: ltCommandHistoryRefs,
      primitives,
      customModels,
      afterDocument,
      source: "inspector",
    });
    if (!committed) return;
    gradeHistoryRef.current = committed.grade;
    setCanUndo(committed.receipt.canUndo);
    setCanRedo(committed.receipt.canRedo);
    scheduleStudio3dPlateCapture(committed.grade.scene);
  }
  h.finishLtDocumentGesture = finishLtDocumentGesture;
  function armLtGradeDocumentGestureSafetyTimer() {
    clearLtGradeDocumentGestureTimer();
    // Pointer cancel / lost blur must not leave a preview outside history forever.
    ltGradeDocumentGestureTimerRef.current = setTimeout(finishLtDocumentGesture, 800);
  }
  function updateBackgroundSettings(patch: Partial<StudioBg3dBackgroundSettings>) {
    const current = ltGradeDocumentLatestRef.current ?? sceneBaseDocument;
    const withExtrasCandidate = {
      ...patchStudio3dSceneBackground(current, patch),
      background: { ...current.background, ...patch },
    };
    const next = canonicalSceneDocument(withExtrasCandidate);
    if (!next || next === current) {
      setError(null);
      return;
    }
    ltGradeDocumentGestureRef.current = beginStudio3dGradeDocumentGesture(
      ltGradeDocumentGestureRef.current,
      {
        grade: gradeHistoryRef.current,
        beforeDocument: current,
        primaryCommandId: "set-background",
      },
    );
    ltGradeDocumentLatestRef.current = next;
    armLtGradeDocumentGestureSafetyTimer();
    setSceneBaseDocument(next);
    scheduleStudio3dPlateCapture(next);
    setError(null);
  }
  h.updateBackgroundSettings = updateBackgroundSettings;
  function updateLightingSettings(patch: Partial<StudioBg3dLightingSettings>) {
    if (isStudioBg3dPhysicsTransientPhase(physicsPhaseRef.current)) return;
    const current = ltGradeDocumentLatestRef.current ?? sceneBaseDocument;
    const merged = applyStudio3dLightingSettings(current, patch);
    const next = canonicalSceneDocument(merged);
    if (!next || next === current) {
      setError(null);
      return;
    }
    const primaryCommandId = classifyStudio3dLightingGestureCommandId(current, next);
    ltGradeDocumentGestureRef.current = beginStudio3dGradeDocumentGesture(
      ltGradeDocumentGestureRef.current,
      {
        grade: gradeHistoryRef.current,
        beforeDocument: current,
        primaryCommandId,
      },
    );
    ltGradeDocumentLatestRef.current = next;
    armLtGradeDocumentGestureSafetyTimer();
    setSceneBaseDocument(next);
    scheduleStudio3dPlateCapture(next);
    setError(null);
  }
  h.updateLightingSettings = updateLightingSettings;
  function updateRenderExposure(exposure: number) {
    if (isStudioBg3dPhysicsTransientPhase(physicsPhaseRef.current)) return;
    setSceneBaseDocument((current: StudioBg3dSceneDocument) => {
      const candidate: StudioBg3dSceneDocument = {
        ...current,
        render: { ...current.render, exposure },
      };
      return canonicalSceneDocument(candidate) ?? current;
    });
    setError(null);
  }
  h.updateRenderExposure = updateRenderExposure;
  function applyMoodRig(rigId: string) {
    if (isStudioBg3dPhysicsTransientPhase(physicsPhaseRef.current)) return;
    const applied = applyStudioBg3dMoodRig(sceneBaseDocument, rigId);
    if (!applied) {
      setError("시간대·무드 리그를 장면 원본에 안전하게 적용하지 못했어요.");
      return;
    }
    commitImmediateHistoryTransition(primitives, customModels, applied);
    setSceneBaseDocument(applied);
    setError(null);
  }
  h.applyMoodRig = applyMoodRig;
  function applySunRigConfig(patch: Partial<StudioBg3dSunRigConfig>) {
    if (isStudioBg3dPhysicsTransientPhase(physicsPhaseRef.current)) return;
    const nextConfig: StudioBg3dSunRigConfig = { ...sunRigConfig, ...patch };
    setSunRigConfig(nextConfig);
    setSceneBaseDocument((currentDocument: StudioBg3dSceneDocument) =>
      applyStudioBg3dSunRig(currentDocument, nextConfig) ?? currentDocument);
    setError(null);
  }
  h.applySunRigConfig = applySunRigConfig;
  const activeWebtoonAtmospherePreset = resolveStudioBg3dWebtoonAtmospherePreset(sceneBaseDocument);
  h.activeWebtoonAtmosphereId = activeWebtoonAtmospherePreset?.id ?? null;
  function applyWebtoonAtmospherePreset(
    presetOrId: StudioBg3dWebtoonAtmospherePreset | StudioBg3dWebtoonAtmospherePresetId,
    style?: StudioBg3dLtStylePatch,
  ) {
    if (isStudioBg3dPhysicsTransientPhase(physicsPhaseRef.current)) return;
    const preset = typeof presetOrId === "string"
      ? getStudioBg3dWebtoonAtmospherePreset(presetOrId)
      : presetOrId;
    if (!preset) return;
    const litScene = applyStudioBg3dWebtoonAtmospherePresetToDocument(sceneBaseDocument, preset);
    if (!litScene) {
      setError("웹툰 분위기 프리셋을 장면 원본에 안전하게 적용하지 못했어요.");
      return;
    }
    // 분위기에도 기본 선 두께가 있으므로 사용자가 고른 선·톤을 마지막에 반영한다.
    const applied = style ? patchStudioBg3dLtStyle(litScene, style) : litScene;
    setSunRigConfig({
      ...sunRigConfig,
      timeOfDayHours: preset.weather.sunTimeHours,
      azimuthDeg: preset.weather.sunAzimuthDeg,
    });
    commitImmediateHistoryTransition(primitives, customModels, applied);
    setSceneBaseDocument(applied);
    scheduleStudio3dPlateCapture(applied);
    setError(null);
  }
  h.applyWebtoonAtmospherePreset = applyWebtoonAtmospherePreset;
}
