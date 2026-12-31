"use no memo";
import { studioBg3dCameraForSave } from "./studio-bg3d-camera-navigation-history";
import { studioBg3dHeldArtworkCaptureCurrent } from "./studio-bg3d-held-artwork-capture";
import { readStageArtworkGrip } from "./studio-stage-artwork-grip";
import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";
// React Compiler 옵트아웃: 가변 호스트 백(h) 을 렌더마다 재대입해 공유하는 추출 패턴이라,
// 컴파일러가 h 참조 동일성만 보고 JSX/계산을 캐시하면 첫 렌더에서 UI 가 영구 동결된다
// (탭 전환 등 커밋된 상태 변경이 화면에 반영되지 않음).
import type { StudioShared3dCharacterSource } from "../workspace/shared-3d-scene-bridge";
import { assertStudioSixPassActorCoverage } from "./studio-bg3d-six-pass-cast";
import { readStudioBg3dEditorBindings } from "./studio-bg3d-editor-bindings";
import * as R from "./studio-bg3d-editor-runtime-bindings";
import { createStudioBg3dCaptureDocumentEnvironmentFingerprint } from "./studio-bg3d-capture-document-environment";
import {
  assertStudioBg3dCaptureEnvironmentCurrent, attachStudioBg3dCaptureEnvironmentReceipt,
  type StudioBg3dCaptureEnvironmentReceipt,
} from "./studio-bg3d-capture-environment-receipt";
import { createStudioBg3dCaptureWindowMatcher, StudioBg3dCaptureFrameChangedError } from "./studio-bg3d-capture-frame-view-offset";
import { captureStudioBg3dRasterSettled } from "./studio-bg3d-capture-submission";
import type { StudioBackground3DInsertResult, StudioBg3dLtRenderSettings, StudioBg3dMagicBabylonBackend, StudioBg3dMagicSelectionSnapshot, StudioBg3dSceneDocument } from "./studio-bg3d-editor-runtime-bindings"; import { hasStudioBg3dRenderEffects } from "../contracts/studio-bg3d-render-effects";
import { bakeStudioBg3dTagVisibilityIntoDocument } from "./studio-bg3d-hierarchy";
import { studioBg3dFramingOutput } from "./studio-bg3d-shot-aspect-authoring";
import { StudioBg3dInsertTask } from "./studio-bg3d-insert-task";
import { resolveStudioBg3dInsertQualityPlan } from "./studio-bg3d-insert-quality-policy";
import { confirmStudioBg3dInsertCastFrame } from "./studio-bg3d-insert-cast-frame";
import { studioBg3dLineNeedsDepth, studioBg3dToneNeedsDepth } from "./studio-bg3d-line-output-rules";
import { persistTemporaryStudioModels, SESSION_MODEL_STORAGE_NOTICE } from "./studio-bg3d-session-model-storage";
import { clearStudioBg3dUnappliedDraft, studioBg3dUnappliedDraftScopeKey } from "./studio-bg3d-draft-session";
import { recoverStudioBg3dCaptureOrRethrow, resolveEffectiveBg3dLtSettings, resolveStudioBg3dInsertFailureMessage } from "./studio-bg3d-fallback-raster";

export function attachStudioBg3dEditorInsertHost(h: StudioBg3dEditorHostBag) {
  const {
    createStudioBg3dCaptureBackgroundSnapshot, studioBg3dCaptureBackgroundRequestFromSnapshot,
    resolveStudioBg3dCaptureFrame, resolveStudioBg3dCaptureFrameCameraSettings,
    applyStudioBg3dCaptureFrameViewOffset, acquireStudioBg3dCaptureAdapterAfterViewTransition,
    getStudioBg3dCaptureSourceSize, SHARED_CHARACTER_CAPTURE_AUTHORITY_ERROR_MESSAGE,
    studioBg3dMagicCaptureCompatibilityMessage, waitForStudioBg3dPaintFrame, resolveStudioBg3dLtCaptureSize,
    encodeStudioBg3dLtLayers, STUDIO_BG3D_LT_RENDER_MAX_PIXELS, renderStudioBg3dLtLayersInWorker,
    StudioBg3dLtRenderWorkerError, buildStudioBg3dMagicFilterMask, encodeStudioBg3dMagicMaskPngDataUrl,
    captureStudioBg3dMagicObjectIds, STUDIO_BG3D_MAGIC_OBJECT_ID_RUNTIME_CAPABILITIES,
    resolveStudioBg3dMagicSelection, deriveStudioBg3dVanishingPoints,
    isStudioBg3dPhysicsTransientPhase, createStudioBg3dRuntimeSnapshot, normalizeStudioBg3dSceneDocument,
    tryAdaptStudioBg3dRuntimeToDocument, createStudioBg3dLinkedCharacterCapture,
    loadStudioBg3dBabylonSpecialistEntry, STUDIO_BG3D_LT_INSERT_WORKER_TIMEOUT_MS, openedUnappliedDraft,
    operation, onClose, onInsert, acquireSharedCharacterCaptureAuthority,
    verifySharedCharacterCaptureAuthority, primitives, selectedIds, lineArtPreview, setLineArtPreview,
    magicLayerEnabled, isCapturing, setIsCapturing, setError, customModels, placementSessionRef,
    sceneBaseDocument, setSceneBaseDocument, insertBackgroundIntent, transparentInsert, captureRef,
    viewportApiRef, viewportHostRef, attachmentByStorageModelIdRef, componentActiveRef, modalAssetSessionRef,
    captureInFlightRef, ltInsertAbortRef, ltInsertSceneEpochRef, ltMagicSelectionEpochRef,
    ltMagicCaptureGenerationRef, ltInsertRestoreLineArtPreviewRef, destructiveMutationGuardRef,
    physicsPhaseRef, isModalAssetSessionCurrent, invalidateModalAssetSession, deviceQuality, engineRuntime,
    hasPendingSharedCharacter, hasUnavailableSharedCharacter, insertBlocked, selectedIdsRef, sharedCharacters,
    sharedStageMaterializationKind, sharedStageMutationKind, placementActive, setCaptureBackgroundSnapshot,
    sharedStageUpdateBlockedReason,
  } = readStudioBg3dEditorBindings(R, h);

  const draftScopeKey = studioBg3dUnappliedDraftScopeKey(h);
  let pendingInsertLineOverride: Partial<StudioBg3dSceneDocument["output"]["line"]> | null = null;
  async function handleInsert(copy: StudioBg3dEditorHostBag["cutCopy"] = null) {
    const lineOverride = pendingInsertLineOverride;
    pendingInsertLineOverride = null;
    // 도우미에서 복사를 고른 뒤 정밀 편집으로 옮겨도 기존 컷에 저장하지 않는다.
    if ((h.cutCopy ?? null) !== copy) {
      setError("장면 도우미의 적용 단계에서 넣을 컷을 확인해 주세요. 원래 컷은 그대로예요.");
      return;
    }
    if (copy && (operation !== "update" || !h.copySource || h.copySource.page !== copy.source.page
      || h.copySource.bundleId !== copy.source.bundleId || h.cutTeamDocument !== false || h.cutWorkId
      || h.frozenCut || magicLayerEnabled || h.sceneBaseDocument.output.sixPassLt || h.sceneBaseDocument.pinnedVersionedCut
      || sharedStageMutationKind === "unlink" || sharedStageMutationKind === "relink"
      || sharedStageMaterializationKind === "detached-editable-composite")) {
      setError("원고나 출력 설정이 바뀌었어요. 넣을 컷을 다시 선택해 주세요.");
      return;
    }
    if (placementActive || placementSessionRef?.current?.phase === "preview" || h.objectClipboard?.busy || h.objectClipboard?.preview || h.dollyZoom?.isActive()) return;
    if (h.sceneBaseDocument.output.sixPassLt && h.sixPassLtUnavailableReason) { setError(h.sixPassLtUnavailableReason); return; }
    if (h.sceneBaseDocument.output.sixPassLt && (customModels.length > 0)) { setError("6패스 묶음 v1은 기본 도형 장면만 저장할 수 있어요. 외부 모델 원본 보관은 아직 지원하지 않아요."); return; }
    if (
      captureInFlightRef.current || isCapturing ||
      destructiveMutationGuardRef.current.blocksClose
    ) return;
    if (isStudioBg3dPhysicsTransientPhase(physicsPhaseRef.current)) {
      setError("물리 미리보기를 초기화하거나 현재 자세를 적용한 뒤 3D 배경을 추가하세요.");
      return;
    }
    if (sharedStageUpdateBlockedReason) {
      setError(sharedStageUpdateBlockedReason);
      return;
    }
    if (insertBlocked) {
      setError(
        hasUnavailableSharedCharacter
          ? "연결된 3D 캐릭터 중 불러오지 못한 모델이 있어 합성을 중단했어요. 캐릭터 레이어의 모델 파일을 확인해 주세요."
          : hasPendingSharedCharacter
            ? "연결된 3D 캐릭터를 모두 불러온 뒤 합성할 수 있어요."
            : "3D 장면 복원과 모델 렌더 준비를 모두 마친 뒤 추가할 수 있어요.",
      );
      return;
    }
    if (!insertBackgroundIntent.ok) {
      setError(insertBackgroundIntent.reason);
      return;
    }
    const currentCapture = captureRef.current;
    if (!currentCapture.adapter) {
      setError("캡처할 3D 장면이 아직 준비되지 않았어요.");
      return;
    }
    const session = modalAssetSessionRef.current;
    if (!session || !isModalAssetSessionCurrent(session)) return;
    const backgroundSnapshot = createStudioBg3dCaptureBackgroundSnapshot({
      background: sceneBaseDocument.background,
      transparent: transparentInsert,
    });
    const currentView = studioBg3dCameraForSave(sceneBaseDocument.camera, viewportApiRef.current?.readView());
    const output = studioBg3dFramingOutput(sceneBaseDocument.output, copy?.previewAspectRatio);
    if (!output) {
      setError("고른 컷의 비율을 확인하고 다시 선택해 주세요.");
      return;
    }
    const currentBaseDocument: StudioBg3dSceneDocument = {
      ...sceneBaseDocument,
      camera: currentView,
      background: backgroundSnapshot.background,
      output: {
        ...output,
        transparentBackground: backgroundSnapshot.transparent,
        ...(lineOverride ? { line: { ...sceneBaseDocument.output.line, ...lineOverride } } : {}),
      },
    };
    const adaptation = tryAdaptStudioBg3dRuntimeToDocument({
      primitives,
      customModels,
      attachmentByStorageModelId: attachmentByStorageModelIdRef.current,
      baseDocument: currentBaseDocument,
    });
    if (!adaptation.ok) {
      setError("현재 장면이 안전 예산을 초과해 추가를 시작하지 않았어요. 장면을 나누거나 일부 오브젝트를 정리해 주세요.");
      return;
    }
    const adapted = adaptation.value;
    if (adapted.document.output.sixPassLt && sharedCharacters.length && !adapted.document.pinnedVersionedCut?.source.linkedVrm) {
      setError("연결한 캐릭터를 컷 버전으로 고정한 뒤 6패스를 저장해 주세요."); return;
    }
    const expectedEnvironmentFingerprint = createStudioBg3dCaptureDocumentEnvironmentFingerprint(adapted.document, deviceQuality.profile);
    if (
      adapted.diagnostics.length > 0 ||
      adapted.omittedDiagnosticCount > 0 ||
      adapted.counts.droppedPrimitives > 0 ||
      adapted.counts.droppedCustomModels > 0 ||
      adapted.counts.emittedPrimitives !== primitives.length ||
      adapted.counts.emittedCustomModels !== customModels.length
    ) {
      setError("장면 원본을 손실 없이 저장할 수 없어 추가를 중단했어요. 문제가 있는 도형이나 모델을 확인해 주세요.");
      return;
    }
    const sharedCharacterAuthorityResult = acquireSharedCharacterCaptureAuthority();
    if (!sharedCharacterAuthorityResult?.ok) {
      setError(SHARED_CHARACTER_CAPTURE_AUTHORITY_ERROR_MESSAGE);
      return;
    }
    const sharedCharacterAuthorityLease = sharedCharacterAuthorityResult.lease;
    const heldScene = sharedCharacters.some(actor => actor.heldArtwork)
      ? bakeStudioBg3dTagVisibilityIntoDocument(adapted.document) : adapted.document;
    const heldArtworkCurrent = () => studioBg3dHeldArtworkCaptureCurrent(
      h, sharedCharacterAuthorityLease, sharedCharacters, customModels, heldScene,
      model => readStageArtworkGrip(h, model)?.hash,
    );
    if (!heldArtworkCurrent()) {
      setError("배역이 든 원화 소품을 확인해 주세요. 배경만 적용하려면 먼저 소품을 놓아 주세요.");
      return;
    }

    let magicSelectionSnapshot: StudioBg3dMagicSelectionSnapshot | null = null;
    if (magicLayerEnabled) {
      const compatibilityMessage =
        studioBg3dMagicCaptureCompatibilityMessage(adapted.document);
      if (compatibilityMessage) {
        setError(compatibilityMessage);
        return;
      }
      // 숨긴 태그가 가리는 오브젝트는 렌더에서 빠지므로 숨김으로 판정한다(저장할 adapted.document 는 건드리지 않는 사본이다).
      const magicSelection = resolveStudioBg3dMagicSelection({
        operation,
        document: bakeStudioBg3dTagVisibilityIntoDocument(adapted.document),
        selectedIds: Object.freeze([...selectedIds]),
      });
      if (!magicSelection.ok) {
        setError(magicSelection.message);
        return;
      }
      magicSelectionSnapshot = magicSelection.snapshot;
    }

    const ltSettingsSnapshot: StudioBg3dLtRenderSettings = Object.freeze({
      line: Object.freeze({ ...adapted.document.output.line }),
      tone: Object.freeze({ ...adapted.document.output.tone }),
      ...(adapted.document.output.sixPassLt ? { sixPassLt: Object.freeze({ ...adapted.document.output.sixPassLt }) } : {}),
    });
    ltInsertAbortRef.current?.abort();
    const insertController = new StudioBg3dInsertTask();
    ltInsertAbortRef.current = insertController;
    const insertSceneEpoch = ltInsertSceneEpochRef.current;
    const magicSelectionEpoch = ltMagicSelectionEpochRef.current;
    // 취소된 캡처도 자기 잠금은 풀어야 한다. 새 창이나 다음 요청의 잠금은 건드리지 않는다.
    const ownsInsertSession = () =>
      ltInsertAbortRef.current === insertController &&
      modalAssetSessionRef.current === session &&
      isModalAssetSessionCurrent(session);
    const reportInterruptedInsert = (stage: string, adapterChanged = false) => {
      if (!ownsInsertSession() || !componentActiveRef.current || insertController.cancelledByUser) return;
      setError(`3D 원고 적용이 중단되었어요 (${stage}: ${adapterChanged ? "촬영 화면 변경" : "장면 또는 작업 변경"}). 장면은 그대로예요. 다시 적용해 주세요.`);
    };
    const isInsertCurrent = () => (
      !insertController.signal.aborted &&
      ownsInsertSession() &&
      ltInsertSceneEpochRef.current === insertSceneEpoch &&
      (
        magicSelectionSnapshot === null ||
        (
          ltMagicSelectionEpochRef.current === magicSelectionEpoch &&
          selectedIdsRef.current.size === 1 &&
          selectedIdsRef.current.has(magicSelectionSnapshot.selectedId)
        )
      )
    );

    // LT 검출은 깨끗한 셰이딩 캡처를 입력으로 삼는다. 캡처 중에는 그리드·변환 핸들·프리미티브의
    // 뷰포트용 edge overlay를 숨기고, 순수 래스터 단계가 주선·재질선·톤을 독립적으로 계산한다.
    const previousLineArtPreview = lineArtPreview;
    ltInsertRestoreLineArtPreviewRef.current = previousLineArtPreview;
    captureInFlightRef.current = true;
    if (h.error) setError(null);
    if (h.librarySaveNotice) h.setLibrarySaveNotice(null);
    setCaptureBackgroundSnapshot(backgroundSnapshot);
    setLineArtPreview(false);
    setIsCapturing(true);
    let insertPhase:
      | "lt"
      | "character-capture"
      | "magic-object-id"
      | "magic-png"
      | "lt-encode"
      | "commit" = "lt";
    try {
      const saved = await persistTemporaryStudioModels(customModels, attachmentByStorageModelIdRef.current, insertController.signal);
      if (!isInsertCurrent()) return reportInterruptedInsert("모델 저장");
      if (!saved) { setError(SESSION_MODEL_STORAGE_NOTICE); return; }
      // React/R3F가 캡처 전용 visibility와 셰이딩 상태를 반영할 시간을 보장한다.
      const captureAdapter = await acquireStudioBg3dCaptureAdapterAfterViewTransition({
        isActive: isInsertCurrent,
        readAdapter: () => captureRef.current.adapter,
        waitForPaintFrame: waitForStudioBg3dPaintFrame,
        signal: insertController.signal,
        timeoutMs: 15_000,
      });
      if (!captureAdapter) {
        if (isInsertCurrent()) {
          setError("캡처할 단일 3D 시점을 준비하지 못했어요. 잠시 후 다시 시도해 주세요.");
        } else reportInterruptedInsert("촬영 준비");
        return;
      }
      const captureAdapterIsStale = () => captureRef.current.adapter !== captureAdapter;

      const sourceSize = await getStudioBg3dCaptureSourceSize(captureAdapter);
      if (!isInsertCurrent() || captureAdapterIsStale()) return reportInterruptedInsert("촬영 크기", captureAdapterIsStale());
      // The document owns capture aspect; legacy documents retain the full viewport ratio.
      const captureFrame = resolveStudioBg3dCaptureFrame({
        viewportWidth: sourceSize.width,
        viewportHeight: sourceSize.height,
        aspectRatio: adapted.document.output.exportAspectRatio ?? null,
      });
      if (!captureFrame) {
        throw new Error("LT capture frame admission failed.");
      }
      // Canvas insertion is a persisted output-pixel contract, not a display-density
      // contract. Keep identical scenes deterministic across monitors and retain enough
      // source pixels for webtoon composition before the device pixel budget clamps it.
      const qualityPlan = resolveStudioBg3dInsertQualityPlan({
  exportHeight: adapted.document.output.exportHeight,
  aspectRatio: captureFrame.aspectRatio,
  deviceMaxPixels: deviceQuality.maxRenderPixels,
  rendererMaxPixels: STUDIO_BG3D_LT_RENDER_MAX_PIXELS,
});
const captureSize = resolveStudioBg3dLtCaptureSize({
  sourceWidth: sourceSize.width,
  sourceHeight: sourceSize.height,
  aspectRatio: captureFrame.aspectRatio,
  requestedHeight: qualityPlan.requestedHeight,
  maxPixels: qualityPlan.maxPixels,
});
      if (!captureSize) {
        throw new Error("LT capture size admission failed.");
      }
      const rasterAuthority = verifySharedCharacterCaptureAuthority(
        sharedCharacterAuthorityLease,
        "raster",
      );
      if (!rasterAuthority?.ok || !heldArtworkCurrent()) {
        setError(SHARED_CHARACTER_CAPTURE_AUTHORITY_ERROR_MESSAGE);
        return;
      }
      const linkedColorCapture = !ltSettingsSnapshot.sixPassLt && rasterAuthority.captureElementIds.length > 0;
      // 선화 추출을 꺼도 컬러 원고에는 번들 캐릭터의 기본 외곽선을 남긴다.
      const manuscriptCastInk = linkedColorCapture && sharedCharacters.some(
        (actor: StudioShared3dCharacterSource) => actor.scene.model.source === "bundled" && rasterAuthority.captureElementIds.includes(actor.elementId),
      );
      const captureFrameCameraSettings =
        resolveStudioBg3dCaptureFrameCameraSettings(
          adapted.document.camera,
          captureFrame,
        );
      const pinnedCut = ltSettingsSnapshot.sixPassLt && adapted.document.pinnedVersionedCut?.source.linkedVrm ? adapted.document.pinnedVersionedCut : undefined;
      if (pinnedCut && !h.frozenCut) throw new Error("고정한 배우의 원본을 불러온 뒤 6패스를 만들 수 있어요.");
      // Apply a camera view offset only for crop frames and fail closed if it cannot be acquired.
      const captureCamera = captureRef.current.camera;
      if (!captureCamera || captureAdapterIsStale()) throw new StudioBg3dCaptureFrameChangedError();
      const releaseCaptureFrameViewOffset = applyStudioBg3dCaptureFrameViewOffset(captureCamera, captureFrame, sourceSize);
      if (!releaseCaptureFrameViewOffset) {
        throw new Error("LT capture frame could not be applied to the live camera.");
      }
      const matchesFrame = createStudioBg3dCaptureWindowMatcher(captureCamera);
      const assertFrameCurrent = () => {
        if (captureAdapterIsStale() || captureRef.current.camera !== captureCamera || !matchesFrame()) {
          throw new StudioBg3dCaptureFrameChangedError();
        }
      };
      let submittedEnvironment: StudioBg3dCaptureEnvironmentReceipt | undefined;
      if (linkedColorCapture) {
        // 취소하면 GPU에 제출하지 않고 일반 캡처와 동일하게 원래 투영과 잠금을 복구한다.
        let proceed = false;
        try {
          proceed = confirmStudioBg3dInsertCastFrame(h, adapted.document, captureRef.current.camera, captureSize,
            sharedCharacters, rasterAuthority.captureElementIds, message => window.confirm(message))
            && isInsertCurrent() && !captureAdapterIsStale();
        } finally {
          if (!proceed) releaseCaptureFrameViewOffset();
        }
        if (!proceed) return;
      }
      const captureBackgroundRequest = studioBg3dCaptureBackgroundRequestFromSnapshot(backgroundSnapshot);
      insertController.update("capturing");
      const captured = await captureStudioBg3dRasterSettled(captureAdapter, {
        width: captureSize.width,
        height: captureSize.height,
        background: studioBg3dCaptureBackgroundRequestFromSnapshot(backgroundSnapshot),
        includeDepth: Boolean(ltSettingsSnapshot.sixPassLt) || studioBg3dLineNeedsDepth(ltSettingsSnapshot.line) || studioBg3dToneNeedsDepth(ltSettingsSnapshot.tone),
        ...(ltSettingsSnapshot.sixPassLt ? { includeSixPass: true } : {}),
        ...(pinnedCut ? { measureFrozenCast: true } : {}),
        ...(manuscriptCastInk ? { manuscriptCastInk: true } : {}),
        ...(captureAdapter.normalProfile && ltSettingsSnapshot.line.depthEnabled && !ltSettingsSnapshot.line.depthOutlineOnly
          ? { includeNormals: true } : {}),
      }, {
        signal: insertController.signal, timeoutMs: 30_000, expectedEnvironmentFingerprint, manuscript: true,
        beforeSubmit: environment => {
          assertFrameCurrent();
          submittedEnvironment = environment;
        },
        onBand: (completed, total) => insertController.update({ completed, total }),
      })
        .catch((error: unknown) => {
          // 대체 화면은 연결 인물이 그려졌다는 보장이 없어 원고의 인물 레이어를 대체할 수 없다.
          if (linkedColorCapture) {
            insertPhase = "character-capture";
            throw error;
          }
          // 환경 로드·구도 검증 단계의 실패에는 대체할 화면이 없다. 실제 제출 때의 환경만 허용한다.
          if (!submittedEnvironment || insertController.signal.aborted) throw error;
          submittedEnvironment.assertCurrent(expectedEnvironmentFingerprint);
          assertFrameCurrent();
          const fallback = recoverStudioBg3dCaptureOrRethrow(error, {
            frame: captureFrame,
            viewportHost: viewportHostRef.current, width: captureSize.width, height: captureSize.height,
            background: captureBackgroundRequest, aborted: insertController.signal.aborted,
            sixPassLocked: Boolean(pinnedCut || ltSettingsSnapshot.sixPassLt || ltSettingsSnapshot.line.distanceWidth || studioBg3dToneNeedsDepth(ltSettingsSnapshot.tone)),
            effectsLocked: hasStudioBg3dRenderEffects(adapted.document.render.effects),
            objectScopeLocked: adapted.document.output.objectScope != null,
            sectionLocked: adapted.document.render.sectionPlanes?.some((plane: import("../contracts/studio-bg3d-section-planes").StudioBg3dSectionPlane) => plane.enabled),
          });
          attachStudioBg3dCaptureEnvironmentReceipt(fallback, submittedEnvironment);
          return fallback;
        })
        // 성공·실패·취소 어느 쪽이든 라이브 카메라를 원래 view 창으로 되돌린다(멱등).
        .finally(releaseCaptureFrameViewOffset);
      if (!isInsertCurrent() || captureAdapterIsStale()) return reportInterruptedInsert("장면 촬영", captureAdapterIsStale());
      if (pinnedCut) assertStudioSixPassActorCoverage(sharedCharacters, captured.frozenCastPixels, captured.width * captured.height);
      insertController.update("processing");
      const ltRenderInput = Object.freeze({
        width: captured.width,
        height: captured.height,
        rgba: captured.unprocessedRgba ?? captured.rgba,
        ...(captured.depth ? { depth: captured.depth } : {}), ...(captured.depthProjection ? { depthProjection: captured.depthProjection } : {}),
        ...(captured.normalRgba ? { normalRgba: captured.normalRgba } : {}),
        ...(captured.flatColorRgba ? { flatColorRgba: captured.flatColorRgba } : {}),
        ...(captured.shadowRgba ? { shadowRgba: captured.shadowRgba } : {}),
        ...(captured.linearDepth ? { linearDepth: captured.linearDepth,
          linearDepthNearMeters: captured.linearDepthNearMeters, linearDepthFarMeters: captured.linearDepthFarMeters } : {}),
      });
      const rendered = await renderStudioBg3dLtLayersInWorker(
        ltRenderInput,
        resolveEffectiveBg3dLtSettings(ltSettingsSnapshot, captured.depth),
        {
          signal: insertController.signal,
          timeoutMs: STUDIO_BG3D_LT_INSERT_WORKER_TIMEOUT_MS,
        },
      );
      if (!isInsertCurrent() || captureAdapterIsStale()) return reportInterruptedInsert("선·톤 변환", captureAdapterIsStale());
      if (rendered.layers.length === 0) {
        setError("현재 LT 설정에서는 보이는 선화나 톤이 만들어지지 않아요. 선화 또는 톤을 켜 주세요.");
        return;
      }
      if (
        magicSelectionSnapshot &&
        !rendered.layers.some((layer) => layer.role === "color" || layer.role === "tone")
      ) {
        setError("매직 마스크를 붙일 컬러 또는 톤 베이스 레이어가 만들어지지 않았어요. 베이스 출력을 켜고 다시 시도해 주세요.");
        return;
      }

      let magicFilterMask: StudioBackground3DInsertResult["magicFilterMask"];
      if (magicSelectionSnapshot) {
        insertPhase = "magic-object-id";
        const magicCaptureDocument = normalizeStudioBg3dSceneDocument({
          ...adapted.document,
          camera: captureFrameCameraSettings,
        });
        const magicCompatibilityMessage =
          studioBg3dMagicCaptureCompatibilityMessage(magicCaptureDocument);
        if (magicCompatibilityMessage) {
          setError(magicCompatibilityMessage);
          return;
        }
        const magicRuntimeSnapshot = createStudioBg3dRuntimeSnapshot(
          magicCaptureDocument,
          new Map(),
        );
        const babylonEntry = await loadStudioBg3dBabylonSpecialistEntry();
        if (!isInsertCurrent() || captureAdapterIsStale()) return reportInterruptedInsert("매직 도구 준비", captureAdapterIsStale());
        // Magic is a shipped product capture, not a cross-engine diagnostic. It must use exactly
        // the backend the artist selected for BG3D; failure remains visible instead of silently
        // changing the pixels to an independently configured engine.
        const magicBackends: readonly StudioBg3dMagicBabylonBackend[] = [
          engineRuntime.preference,
        ];
        ltMagicCaptureGenerationRef.current += 1;
        const objectIdCapture = await captureStudioBg3dMagicObjectIds({
          snapshot: magicRuntimeSnapshot,
          width: rendered.width,
          height: rendered.height,
          jobId: `magic-${insertSceneEpoch}-${ltMagicCaptureGenerationRef.current}`,
          backends: magicBackends,
          createCanvas: () => document.createElement("canvas"),
          createRuntime: ({ backend, canvas, capabilities, settings }) => {
            if (!(canvas instanceof HTMLCanvasElement)) {
              throw new Error("Magic Layer canvas owner is unavailable.");
            }
            if (capabilities !== STUDIO_BG3D_MAGIC_OBJECT_ID_RUNTIME_CAPABILITIES) {
              throw new Error("Magic Layer runtime capabilities changed unexpectedly.");
            }
            return babylonEntry.createStudioBg3dBabylonSpecialist({
              canvas,
              backend,
              capabilities,
              settings,
            });
          },
          signal: insertController.signal,
        });
        if (!isInsertCurrent() || captureAdapterIsStale()) return reportInterruptedInsert("매직 오브젝트 촬영", captureAdapterIsStale());
        const magicMask = buildStudioBg3dMagicFilterMask({
          width: objectIdCapture.width,
          height: objectIdCapture.height,
          objectIds: objectIdCapture.objectIds,
          legend: objectIdCapture.legend,
          selectedId: magicSelectionSnapshot.selectedId,
        });
        if (magicMask.selectedStableId !== magicSelectionSnapshot.stableId) {
          throw new Error("Magic Layer stable object identity changed.");
        }
        insertPhase = "magic-png";
        const magicMaskPngDataUrl = await encodeStudioBg3dMagicMaskPngDataUrl({
          width: magicMask.width,
          height: magicMask.height,
          data: magicMask.data,
        }, {
          signal: insertController.signal,
          timeoutMs: STUDIO_BG3D_LT_INSERT_WORKER_TIMEOUT_MS,
        });
        if (!isInsertCurrent() || captureAdapterIsStale()) return reportInterruptedInsert("매직 마스크 인코딩", captureAdapterIsStale());
        magicFilterMask = Object.freeze({
          pngDataUrl: magicMaskPngDataUrl,
          width: magicMask.width,
          height: magicMask.height,
          selectedObjectStableId: magicMask.selectedStableId,
        });
      }

      insertPhase = "lt-encode";
      const encoded = encodeStudioBg3dLtLayers(rendered.layers);
      if (!isInsertCurrent() || captureAdapterIsStale()) return reportInterruptedInsert("레이어 인코딩", captureAdapterIsStale());
      // 소실점도 캡처 프레임 기준이어야 한다. 중앙 크롭은 NDC 선형 확대라 카메라 설정을 프레임
      // 배율로 환산하면 잘린 래스터 좌표계에서 렌더러와 정확히 같은 위치가 나온다.
      const perspectiveGuides = deriveStudioBg3dVanishingPoints(
        captureFrameCameraSettings,
        rendered.width,
        rendered.height,
      ).map((point) => ({
        axis: point.axis,
        x: point.x / rendered.width,
        y: point.y / rendered.height,
      }));
      if (!isInsertCurrent() || captureAdapterIsStale()) return reportInterruptedInsert("최종 적용 준비", captureAdapterIsStale());
      const receiptAuthority = verifySharedCharacterCaptureAuthority(
        sharedCharacterAuthorityLease,
        "receipt",
      );
      if (!receiptAuthority?.ok || !heldArtworkCurrent()) {
        setError(SHARED_CHARACTER_CAPTURE_AUTHORITY_ERROR_MESSAGE);
        return;
      }
      assertStudioBg3dCaptureEnvironmentCurrent(captured, expectedEnvironmentFingerprint);
      insertPhase = "commit";
      const linkedCharacterCapture = createStudioBg3dLinkedCharacterCapture(
        receiptAuthority.captureElementIds,
        sharedCharacters,
      );
      if (copy && (h.cutCopy !== copy || copy.source.page !== h.copySource?.page
        || copy.source.bundleId !== h.copySource.bundleId)) {
        setError("촬영 중 목적지가 달라졌어요. 원래 컷은 그대로 두고 복사를 중단했어요.");
        return;
      }
      insertController.update("applying");
      const accepted = await onInsert({
        kind: "separated",
        ...(copy ? { cutCopy: copy } : {}),
        ...(h.cutWorkId ? { cutWorkSignal: insertController.signal } : {}),
        ...(h.cutWorkResources ? { cutWorkResources: h.cutWorkResources } : {}),
        width: rendered.width,
        height: rendered.height,
        layers: encoded.layers,
        compositePngDataUrl: encoded.compositePngDataUrl,
        perspectiveGuides,
        ...(magicFilterMask ? { magicFilterMask } : {}),
        ...(pinnedCut && captured.frozenCastPixels ? {
          frozenVrmSixPassCapture: { sourceHash: pinnedCut.sourceHash, actors: captured.frozenCastPixels },
        } : linkedCharacterCapture ? { linkedCharacterCapture } : {}),
        sharedStageMutation: { kind: pinnedCut ? "background-only" : sharedStageMutationKind },
        materialization: { kind: pinnedCut ? "editable-lt-bundle" : sharedStageMaterializationKind },
        bg3dScene: adapted.document,
      });
      // 원고 저장을 기다리는 동안 다른 컷을 열었으면 이전 응답으로 초안이나 알림을 바꾸지 않는다.
      if (!isInsertCurrent()) return;
      if (copy && accepted !== true) {
        setError("다른 컷에 넣지 못했어요. 원고의 빈 공간과 인물 연결, 레이어 잠금을 확인하고 다시 골라 주세요.");
        return;
      }
      if (accepted === false) {
        setError(
          "편집 문서가 변경되었거나 현재 페이지에 삽입할 수 없어요. 3D 창을 닫고 페이지 잠금·선택 상태를 확인한 뒤 다시 열어 주세요."
        );
        return;
      }
    } catch (insertFailure) {
      const cancelled = insertController.signal.aborted ||
        (insertFailure instanceof Error && insertFailure.name === "AbortError");
      if (cancelled) {
        if (!insertController.cancelledByUser && ownsInsertSession() && (insertPhase !== "commit" || isInsertCurrent())) {
          setError("장면·선택 또는 출력 설정이 변경되어 LT 변환을 취소했어요. 최신 상태에서 다시 추가해 주세요.");
        }
        return;
      }
      if (!isInsertCurrent()) return;
      if (insertFailure instanceof StudioBg3dLtRenderWorkerError) {
        setError(
          insertFailure.code === "worker-unavailable"
            ? "이 브라우저에서 LT 백그라운드 작업을 시작할 수 없고 현재 출력은 안전한 즉시 변환 한도를 넘어요. 출력 해상도를 낮춰 다시 시도해 주세요."
            : insertFailure.code === "timeout"
              ? "LT 변환 시간이 제한을 초과했어요. 출력 해상도나 선화 정밀도를 낮춰 다시 시도해 주세요."
              : "LT 처리 작업을 안전하게 완료하지 못했어요. 잠시 후 다시 시도하거나 출력 해상도를 낮춰 주세요.",
        );
      } else {
        const preferLinkedVrmMessage = Boolean(
          (insertPhase === "commit" || adapted.document.output.sixPassLt) && adapted.document.pinnedVersionedCut?.source.linkedVrm,
        );
        setError(resolveStudioBg3dInsertFailureMessage(insertFailure, insertPhase, preferLinkedVrmMessage));
      }
      return;
    } finally {
      const ownsCurrentInsert = ownsInsertSession();
      if (ownsCurrentInsert) {
        ltInsertAbortRef.current = null;
        ltInsertRestoreLineArtPreviewRef.current = null;
        captureInFlightRef.current = false;
      }
      if (ownsCurrentInsert && componentActiveRef.current) {
        if (insertController.cancelledByUser) {
          h.setLibrarySaveNotice("원고 넣기를 취소했어요. 편집한 장면은 그대로예요.");
        }
        setCaptureBackgroundSnapshot(null);
        setLineArtPreview(previousLineArtPreview);
        setIsCapturing(false);
      }
    }
    setSceneBaseDocument(adapted.document);
    clearStudioBg3dUnappliedDraft(draftScopeKey, openedUnappliedDraft);
    invalidateModalAssetSession();
    onClose();
  }
  h.handleInsert = () => handleInsert();
  h.insertCutCopy = choice => handleInsert(choice);
  h.insertWithOutputLine = (lineOverride: Partial<StudioBg3dSceneDocument["output"]["line"]>) => {
    pendingInsertLineOverride = lineOverride; return handleInsert();
  };
  // 선택된 것이 도형(primitives)인지 커스텀 모델(customModels)인지는 배타적이다 — 둘 다 같은
  // selectedId/primitiveObjectsRef를 공유하므로(§4) "primitives에 있으면 도형, 아니면 모델"로 분기한다.

}
