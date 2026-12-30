"use no memo";
import { studioBg3dCameraForSave } from "./studio-bg3d-camera-navigation-history";
import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";
// React Compiler 옵트아웃: 가변 호스트 백(h) 을 렌더마다 재대입해 공유하는 추출 패턴이라,
// 컴파일러가 h 참조 동일성만 보고 JSX/계산을 캐시하면 첫 렌더에서 UI 가 영구 동결된다
// (탭 전환 등 커밋된 상태 변경이 화면에 반영되지 않음).
import { readStudioBg3dEditorBindings } from "./studio-bg3d-editor-bindings";
import * as R from "./studio-bg3d-editor-runtime-bindings";
import { createStudioBg3dCaptureDocumentEnvironmentFingerprint } from "./studio-bg3d-capture-document-environment";
import { assertStudioBg3dCaptureEnvironmentCurrent } from "./studio-bg3d-capture-environment-receipt";
import { captureStudioBg3dRasterSettled } from "./studio-bg3d-capture-submission";
import { studioBg3dFramingOutput } from "./studio-bg3d-shot-aspect-authoring";
import {
  canCloseTemporaryStudioDraft, hasTemporaryStudioModels, persistTemporaryStudioModels, SESSION_MODEL_STORAGE_NOTICE,
} from "./studio-bg3d-session-model-storage";
import { canDismissStudioBg3dDraft } from "./studio-bg3d-draft-session";
import type { CaptureState, StudioBg3dCaptureAdapter, StudioBg3dSceneDocument } from "./studio-bg3d-editor-runtime-bindings";
import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

const STUDIO_BG3D_SAVE_TO_LIBRARY_COPY_SCOPE = "domains.creator.bg3d.studioBg3dSaveToLibrary";

/** 소재 라이브러리 저장 안내 문구를 현재 로케일로 해소한다 (훅 없이 동작하는 추출 모듈용). */
function studioBg3dSaveToLibraryCopy(ko: string, en: string): string {
  return translateBilingualPair(STUDIO_BG3D_SAVE_TO_LIBRARY_COPY_SCOPE, ko, en);
}

export function attachStudioBg3dEditorCaptureHost(h: StudioBg3dEditorHostBag) {
  const {
    createStudioBg3dAiMethodReferenceCapture, createStudioBg3dCaptureBackgroundSnapshot,
    studioBg3dCaptureBackgroundRequestFromSnapshot, resolveStudioBg3dCaptureFrame,
    applyStudioBg3dCaptureFrameViewOffset, acquireStudioBg3dCaptureAdapterAfterViewTransition,
    captureStudioBg3dRaster, getStudioBg3dCaptureSourceSize, SHARED_CHARACTER_CAPTURE_AUTHORITY_ERROR_MESSAGE,
    waitForStudioBg3dPaintFrame, resolveStudioBg3dLtCaptureSize, isStudioBg3dPhysicsTransientPhase,
    tryAdaptStudioBg3dRuntimeToDocument, onClose, onUseAsAiMethodReference,
    acquireSharedCharacterCaptureAuthority, verifySharedCharacterCaptureAuthority, primitives, lineArtPreview,
    setLineArtPreview, webXrCloseRequestedRef, isCapturing, setIsCapturing, setError, setLibrarySaveNotice,
    measurementActiveRef, customModels, placementSessionRef, modelThumbnailGpuLeaseRef, sceneBaseDocument,
    insertBackgroundIntent, transparentInsert, captureRef, viewportApiRef, surfaceSnapArmedRef,
    attachmentByStorageModelIdRef, componentActiveRef, modalAssetSessionRef, captureInFlightRef,
    invalidateModelThumbnailCaptures, aiMethodReferenceAbortRef, destructiveMutationGuardRef, physicsPhaseRef,
    isModalAssetSessionCurrent, invalidateModalAssetSession, cancelSurfaceSnap,
    disposeCurrentWebXrControllerGeneration, deviceQuality, insertBlocked, cancelMeasurement,
    resetPhysicsPreview, placementActive, setCaptureBackgroundSnapshot,
  } = readStudioBg3dEditorBindings(R, h);

  const onCaptureUpdate = (
    state: CaptureState,
    cleanupAdapter?: StudioBg3dCaptureAdapter | null
  ) => {
    if (cleanupAdapter) {
      if (captureRef.current.adapter === cleanupAdapter) {
        captureRef.current = { adapter: null, camera: null };
      }
    } else {
      captureRef.current = state;
    }
  };
  h.onCaptureUpdate = onCaptureUpdate;
  function requestModalDismiss() {
    if (measurementActiveRef.current) {
      cancelMeasurement("줄자 측정을 취소했어요.");
      return;
    }
    if (surfaceSnapArmedRef.current) {
      cancelSurfaceSnap("표면 붙이기를 취소했어요.");
      return;
    }
    requestUserClose();
  }
  h.requestModalDismiss = requestModalDismiss;
  async function requestUserClose(): Promise<true | void> {
    // The synchronous guard covers header clicks that precede capture/delete state commits.
    const thumbnailLease = modelThumbnailGpuLeaseRef.current;
    if (thumbnailLease) {
      const session = modalAssetSessionRef.current;
      invalidateModelThumbnailCaptures();
      return thumbnailLease.released.then(() => {
        if (session && isModalAssetSessionCurrent(session)) return h.requestUserClose();
      });
    }
    if (captureInFlightRef.current) return;
    if (destructiveMutationGuardRef.current.blocksClose) return;
    if (h.operation === "update" && h.hasUnappliedUpdate?.()) {
      try {
        if (!window.confirm(translateBilingualPair(
          "domains.creator.bg3d.reopenedScene",
          "아직 원고에 반영하지 않은 변경 사항이 있어요. 새 구도와 인물·배경 편집을 버리고 닫을까요?",
          "Changes have not been applied to the page. Discard your new framing, character and background edits and close?",
        ))) return;
      } catch {
        // 브라우저에서 확인 창이 차단되면 편집을 유지한다.
        return;
      }
    }
    let discardConfirmed = false;
    if (h.unappliedDraftEligible && hasTemporaryStudioModels(customModels, attachmentByStorageModelIdRef.current)) {
      const session = modalAssetSessionRef.current;
      if (!session || !isModalAssetSessionCurrent(session)) return;
      captureInFlightRef.current = true;
      setIsCapturing(true);
      try {
        const close = await canCloseTemporaryStudioDraft(
          customModels, attachmentByStorageModelIdRef.current,
          () => isModalAssetSessionCurrent(session), message => window.confirm(message),
        );
        if (!isModalAssetSessionCurrent(session) || destructiveMutationGuardRef.current.blocksClose) return;
        if (!close) { setError(SESSION_MODEL_STORAGE_NOTICE); return; }
        discardConfirmed = hasTemporaryStudioModels(customModels, attachmentByStorageModelIdRef.current);
      } finally {
        if (isModalAssetSessionCurrent(session)) {
          captureInFlightRef.current = false;
          setIsCapturing(false);
        }
      }
    }
    if (isStudioBg3dPhysicsTransientPhase(physicsPhaseRef.current)) {
      resetPhysicsPreview();
    }
    if (measurementActiveRef.current) cancelMeasurement();
    cancelSurfaceSnap();
    if (!discardConfirmed && !canDismissStudioBg3dDraft(h, message => window.confirm(message))) {
      setError("일부 원본이 없어 장면을 저장하지 못했어요. 연결이 끊긴 모델을 확인해 주세요.");
      return;
    }
    webXrCloseRequestedRef.current = true;
    disposeCurrentWebXrControllerGeneration();
    invalidateModalAssetSession();
    onClose();
    return true;
  }
  h.requestUserClose = requestUserClose;
  async function handleSaveToLibrary() {
    if (placementActive || placementSessionRef?.current?.phase === "preview" || h.objectClipboard?.busy || h.objectClipboard?.preview || h.dollyZoom?.isActive()) return;
    if (
      captureInFlightRef.current || isCapturing ||
      destructiveMutationGuardRef.current.blocksClose || insertBlocked ||
      isStudioBg3dPhysicsTransientPhase(physicsPhaseRef.current)
    ) return;
    if (!insertBackgroundIntent.ok) {
      setError(insertBackgroundIntent.reason);
      return;
    }
    const currentCapture = captureRef.current;
    if (!currentCapture.adapter) {
      setError("캡처할 3D 장면이 아직 준비되지 않았어요.");
      return;
    }
    const backgroundSnapshot = createStudioBg3dCaptureBackgroundSnapshot({
      background: sceneBaseDocument.background,
      transparent: transparentInsert,
    });
    const currentView = studioBg3dCameraForSave(sceneBaseDocument.camera, viewportApiRef.current?.readView());
    const output = studioBg3dFramingOutput(sceneBaseDocument.output, h.cutCopy?.previewAspectRatio);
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
      },
    };
    const adaptation = tryAdaptStudioBg3dRuntimeToDocument({
      primitives,
      customModels,
      attachmentByStorageModelId: attachmentByStorageModelIdRef.current,
      baseDocument: currentBaseDocument,
    });
    if (!adaptation.ok) {
      setError("현재 장면이 안전 예산을 초과해 소재 저장을 시작하지 않았어요. 장면을 나누거나 일부 오브젝트를 정리해 주세요.");
      return;
    }
    const adapted = adaptation.value;
    const expectedEnvironmentFingerprint = createStudioBg3dCaptureDocumentEnvironmentFingerprint(adapted.document, deviceQuality.profile);
    if (
      adapted.diagnostics.length > 0 ||
      adapted.omittedDiagnosticCount > 0 ||
      adapted.counts.droppedPrimitives > 0 ||
      adapted.counts.droppedCustomModels > 0 ||
      adapted.counts.emittedPrimitives !== primitives.length ||
      adapted.counts.emittedCustomModels !== customModels.length
    ) {
      setError("장면 원본을 손실 없이 저장할 수 없어 소재 저장을 중단했어요. 문제가 있는 도형이나 모델을 확인해 주세요.");
      return;
    }
    const sharedCharacterAuthorityResult = acquireSharedCharacterCaptureAuthority();
    if (!sharedCharacterAuthorityResult?.ok) {
      setError(SHARED_CHARACTER_CAPTURE_AUTHORITY_ERROR_MESSAGE);
      return;
    }
    const sharedCharacterAuthorityLease = sharedCharacterAuthorityResult.lease;

    setLibrarySaveNotice(null);
    const previousLineArtPreview = lineArtPreview;
    captureInFlightRef.current = true;
    setCaptureBackgroundSnapshot(backgroundSnapshot);
    setLineArtPreview(false);
    setIsCapturing(true);
    try {
      const saved = await persistTemporaryStudioModels(customModels, attachmentByStorageModelIdRef.current);
      if (!componentActiveRef.current) return;
      if (!saved) { setError(SESSION_MODEL_STORAGE_NOTICE); return; }
      // Load the asset writer only on explicit save while the capture guard excludes re-entry.
      const { saveAsset } = await import("../assets/asset-library");
      const captureAdapter = await acquireStudioBg3dCaptureAdapterAfterViewTransition({
        isActive: () => componentActiveRef.current,
        readAdapter: () => captureRef.current.adapter,
        waitForPaintFrame: waitForStudioBg3dPaintFrame,
      });
      if (!captureAdapter) {
        if (componentActiveRef.current) {
          setError("캡처할 단일 3D 시점을 준비하지 못했어요. 잠시 후 다시 시도해 주세요.");
        }
        return;
      }
      const sourceSize = await getStudioBg3dCaptureSourceSize(captureAdapter);
      const captureFrame = resolveStudioBg3dCaptureFrame({
        viewportWidth: sourceSize.width,
        viewportHeight: sourceSize.height,
        aspectRatio: adapted.document.output.exportAspectRatio ?? null,
      });
      if (!captureFrame) {
        throw new Error("Library save capture frame admission failed.");
      }
      const captureSize = resolveStudioBg3dLtCaptureSize({
        sourceWidth: sourceSize.width,
        sourceHeight: sourceSize.height,
        aspectRatio: captureFrame.aspectRatio,
        requestedHeight: Math.min(1_080, Math.max(540, adapted.document.output.exportHeight)),
        maxPixels: Math.min(deviceQuality.maxRenderPixels, 1_048_576),
      });
      if (!captureSize) {
        throw new Error("Library save capture size admission failed.");
      }
      const rasterAuthority = verifySharedCharacterCaptureAuthority(
        sharedCharacterAuthorityLease,
        "raster",
      );
      if (!rasterAuthority?.ok) {
        setError(SHARED_CHARACTER_CAPTURE_AUTHORITY_ERROR_MESSAGE);
        return;
      }

      const releaseCaptureFrameViewOffset = applyStudioBg3dCaptureFrameViewOffset(
        captureRef.current.adapter === captureAdapter ? captureRef.current.camera : null,
        captureFrame,
        sourceSize,
      );
      if (!releaseCaptureFrameViewOffset) {
        throw new Error("Library save capture frame could not be applied.");
      }
      const captured = await captureStudioBg3dRaster(captureAdapter, {
        width: captureSize.width,
        height: captureSize.height,
        background: studioBg3dCaptureBackgroundRequestFromSnapshot(backgroundSnapshot),
        includeDepth: false,
      }, { expectedEnvironmentFingerprint }).finally(releaseCaptureFrameViewOffset);
      if (!componentActiveRef.current || captureRef.current.adapter !== captureAdapter) return;

      const canvas = document.createElement("canvas");
      canvas.width = captured.width;
      canvas.height = captured.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("No 2D context");
      const idata = new ImageData(new Uint8ClampedArray(captured.rgba), captured.width, captured.height);
      ctx.putImageData(idata, 0, 0);
      const dataUrl = canvas.toDataURL("image/png");
      const receiptAuthority = verifySharedCharacterCaptureAuthority(
        sharedCharacterAuthorityLease,
        "receipt",
      );
      if (!receiptAuthority?.ok) {
        setError(SHARED_CHARACTER_CAPTURE_AUTHORITY_ERROR_MESSAGE);
        return;
      }

      assertStudioBg3dCaptureEnvironmentCurrent(captured, expectedEnvironmentFingerprint);
      await saveAsset({
        name: "내 3D 장면",
        dataUrl,
        bg3dScene: adapted.document,
        width: captured.width,
        height: captured.height,
        kind: "bg3d",
      });
      setLibrarySaveNotice(
        studioBg3dSaveToLibraryCopy(
          "현재 장면을 내 소재 라이브러리에 저장했어요.\n화면 좌측 상단의 '소재' 패널에서 언제든 꺼내 쓸 수 있어요.",
          "Saved the current scene to your material library.\nYou can reuse it anytime from the 'Materials' panel at the top-left of the screen.",
        ),
      );
      setError(null);
    } catch (_e) {
      setLibrarySaveNotice(null);
      setError(
        studioBg3dSaveToLibraryCopy(
          "소재 라이브러리 저장 중 오류가 발생했어요.",
          "Something went wrong while saving to the material library.",
        ),
      );
    } finally {
      captureInFlightRef.current = false;
      if (componentActiveRef.current) {
        setCaptureBackgroundSnapshot(null);
        setIsCapturing(false);
        setLineArtPreview(previousLineArtPreview);
      }
    }
  }
  h.handleSaveToLibrary = handleSaveToLibrary;
  async function handleUseAsAiMethodReference() {
    if (
      !onUseAsAiMethodReference ||
      captureInFlightRef.current ||
      isCapturing ||
      destructiveMutationGuardRef.current.blocksClose ||
      insertBlocked
    ) return;
    if (!insertBackgroundIntent.ok) {
      setError(insertBackgroundIntent.reason);
      return;
    }
    const currentCapture = captureRef.current;
    if (!currentCapture.adapter) {
      setError("AI 구도 참조로 캡처할 3D 장면이 아직 준비되지 않았어요.");
      return;
    }
    const session = modalAssetSessionRef.current;
    if (!session || !isModalAssetSessionCurrent(session)) return;

    const backgroundSnapshot = createStudioBg3dCaptureBackgroundSnapshot({
      background: sceneBaseDocument.background,
      transparent: transparentInsert,
    });
    const currentView = studioBg3dCameraForSave(sceneBaseDocument.camera, viewportApiRef.current?.readView());
    const currentBaseDocument: StudioBg3dSceneDocument = {
      ...sceneBaseDocument,
      camera: currentView,
      background: backgroundSnapshot.background,
      output: {
        ...sceneBaseDocument.output,
        transparentBackground: backgroundSnapshot.transparent,
      },
    };
    const adaptation = tryAdaptStudioBg3dRuntimeToDocument({
      primitives,
      customModels,
      attachmentByStorageModelId: attachmentByStorageModelIdRef.current,
      baseDocument: currentBaseDocument,
    });
    if (!adaptation.ok) {
      setError("현재 장면이 안전 예산을 초과해 AI 구도 참조 캡처를 시작하지 않았어요. 장면을 나누거나 일부 오브젝트를 정리해 주세요.");
      return;
    }
    const adapted = adaptation.value;
    const expectedEnvironmentFingerprint = createStudioBg3dCaptureDocumentEnvironmentFingerprint(adapted.document, deviceQuality.profile);
    if (
      adapted.diagnostics.length > 0 ||
      adapted.omittedDiagnosticCount > 0 ||
      adapted.counts.droppedPrimitives > 0 ||
      adapted.counts.droppedCustomModels > 0 ||
      adapted.counts.emittedPrimitives !== primitives.length ||
      adapted.counts.emittedCustomModels !== customModels.length
    ) {
      setError(
        "현재 3D 샷을 손실 없이 고정할 수 없어 AI 구도 참조 캡처를 중단했어요. 문제가 있는 모델을 확인해 주세요.",
      );
      return;
    }
    const sharedCharacterAuthorityResult = acquireSharedCharacterCaptureAuthority();
    if (!sharedCharacterAuthorityResult?.ok) {
      setError(SHARED_CHARACTER_CAPTURE_AUTHORITY_ERROR_MESSAGE);
      return;
    }
    const sharedCharacterAuthorityLease = sharedCharacterAuthorityResult.lease;

    aiMethodReferenceAbortRef.current?.abort();
    const controller = new AbortController();
    aiMethodReferenceAbortRef.current = controller;
    const isCaptureCurrent = () => (
      !controller.signal.aborted &&
      aiMethodReferenceAbortRef.current === controller &&
      isModalAssetSessionCurrent(session)
    );
    const previousLineArtPreview = lineArtPreview;
    captureInFlightRef.current = true;
    setError(null);
    setCaptureBackgroundSnapshot(backgroundSnapshot);
    setLineArtPreview(false);
    setIsCapturing(true);

    try {
      const captureAdapter = await acquireStudioBg3dCaptureAdapterAfterViewTransition({
        isActive: isCaptureCurrent,
        readAdapter: () => captureRef.current.adapter,
        waitForPaintFrame: waitForStudioBg3dPaintFrame,
        signal: controller.signal,
        timeoutMs: 15_000,
      });
      if (!captureAdapter) {
        if (isCaptureCurrent()) {
          setError("AI 구도 참조용 3D 시점을 준비하지 못했어요. 잠시 후 다시 시도해 주세요.");
        }
        return;
      }

      const sourceSize = await getStudioBg3dCaptureSourceSize(captureAdapter);
      const captureFrame = resolveStudioBg3dCaptureFrame({
        viewportWidth: sourceSize.width,
        viewportHeight: sourceSize.height,
        aspectRatio: adapted.document.output.exportAspectRatio ?? null,
      });
      if (!captureFrame) throw new Error("AI reference capture frame admission failed.");

      const captureDensity = Math.min(2, Math.max(1, globalThis.devicePixelRatio || 1));
      const captureSize = resolveStudioBg3dLtCaptureSize({
        sourceWidth: sourceSize.width,
        sourceHeight: sourceSize.height,
        aspectRatio: captureFrame.aspectRatio,
        requestedHeight: Math.min(
          2_048,
          Math.max(640, Math.round(adapted.document.output.exportHeight * captureDensity)),
        ),
        // A provider reference is not a final print render. Keep its worst-case RGBA footprint
        // below the existing 12 MiB single-reference admission before PNG encoding.
        maxPixels: Math.min(deviceQuality.maxRenderPixels, 2_000_000),
      });
      if (!captureSize) throw new Error("AI reference capture size admission failed.");
      const rasterAuthority = verifySharedCharacterCaptureAuthority(
        sharedCharacterAuthorityLease,
        "raster",
      );
      if (!rasterAuthority?.ok) {
        setError(SHARED_CHARACTER_CAPTURE_AUTHORITY_ERROR_MESSAGE);
        return;
      }

      const releaseCaptureFrameViewOffset = applyStudioBg3dCaptureFrameViewOffset(
        captureRef.current.adapter === captureAdapter ? captureRef.current.camera : null,
        captureFrame,
        sourceSize,
      );
      if (!releaseCaptureFrameViewOffset) {
        throw new Error("AI reference capture frame could not be applied.");
      }
      const captured = await captureStudioBg3dRasterSettled(captureAdapter, {
        width: captureSize.width,
        height: captureSize.height,
        background: studioBg3dCaptureBackgroundRequestFromSnapshot(backgroundSnapshot),
        includeDepth: false,
      }, {
        signal: controller.signal,
        timeoutMs: 30_000,
        expectedEnvironmentFingerprint,
      }).finally(releaseCaptureFrameViewOffset);
      if (
        !isCaptureCurrent() ||
        captureRef.current.adapter !== captureAdapter
      ) return;

      const canvas = document.createElement("canvas");
      canvas.width = captured.width;
      canvas.height = captured.height;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("AI reference PNG context unavailable.");
      const imageData = context.createImageData(captured.width, captured.height);
      imageData.data.set(captured.rgba);
      context.putImageData(imageData, 0, 0);
      const receiptAuthority = verifySharedCharacterCaptureAuthority(
        sharedCharacterAuthorityLease,
        "receipt",
      );
      if (!receiptAuthority?.ok) {
        setError(SHARED_CHARACTER_CAPTURE_AUTHORITY_ERROR_MESSAGE);
        return;
      }

      const handoff = createStudioBg3dAiMethodReferenceCapture({
        dataUrl: canvas.toDataURL("image/png").split("#", 1)[0],
        width: captured.width,
        height: captured.height,
        ...(adapted.document.activeShotId
          ? { shotId: adapted.document.activeShotId }
          : {}),
        captureIdentity: {
          backend: captureAdapter.backend,
          engineId: captureAdapter.engineId,
          engineVersion: captureAdapter.engineVersion,
          implementationRevision: captureAdapter.implementationRevision,
          graphicsApi: captureAdapter.graphicsApi,
          profileId: captureAdapter.profileId,
        },
      });
      assertStudioBg3dCaptureEnvironmentCurrent(captured, expectedEnvironmentFingerprint);
      const accepted = await onUseAsAiMethodReference(handoff);
      if (accepted === false && isCaptureCurrent()) {
        setError("현재 3D 샷을 AI 참조 팩에 추가하지 못했어요. 편집 잠금과 저장소 상태를 확인해 주세요.");
      }
    } catch (cause) {
      if (!controller.signal.aborted && isCaptureCurrent()) {
        setError(
          cause instanceof Error && cause.message.includes("크기")
            ? cause.message
            : "현재 3D 샷을 AI 구도 참조로 준비하지 못했어요. 장면을 확인한 뒤 다시 시도해 주세요.",
        );
      }
    } finally {
      const ownsCapture = aiMethodReferenceAbortRef.current === controller;
      if (ownsCapture) {
        aiMethodReferenceAbortRef.current = null;
        captureInFlightRef.current = false;
      }
      if (ownsCapture && componentActiveRef.current) {
        setCaptureBackgroundSnapshot(null);
        setLineArtPreview(previousLineArtPreview);
        setIsCapturing(false);
      }
    }
  }
  h.handleUseAsAiMethodReference = handleUseAsAiMethodReference;
}
