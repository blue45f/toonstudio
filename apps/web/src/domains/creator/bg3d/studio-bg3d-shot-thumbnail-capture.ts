import { applyStudioBg3dViewportAfterTransition, type BgViewportApi } from "./studio-bg3d-camera-application";
import { acquireStudioBg3dCaptureAdapterAfterViewTransition, captureStudioBg3dRaster, getStudioBg3dCaptureSourceSize, type StudioBg3dCapturedRaster } from "./studio-bg3d-capture-adapter";
import { createStudioBg3dCaptureBackgroundSnapshot, studioBg3dCaptureBackgroundRequestFromSnapshot, type StudioBg3dCaptureBackgroundSnapshot } from "./studio-bg3d-capture-background";
import { createStudioBg3dCaptureDocumentEnvironmentFingerprint } from "./studio-bg3d-capture-document-environment";
import { assertStudioBg3dCaptureEnvironmentCurrent } from "./studio-bg3d-capture-environment-receipt";
import { resolveStudioBg3dCaptureFrame } from "./studio-bg3d-capture-frame-geometry";
import { applyStudioBg3dCaptureFrameViewOffset } from "./studio-bg3d-capture-frame-view-offset";
import { observeStudioBg3dCaptureSettlement } from "./studio-bg3d-capture-submission";
import { resolveStudioBg3dDeviceQuality, type StudioBg3dDeviceSignals } from "./studio-bg3d-device-quality";
import { applyStudioBg3dShot, type StudioBg3dCameraSettings, type StudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import { encodeStudioBg3dShotPngInWorker } from "./studio-bg3d-shot-png-worker-client";
import { freezeStudioBg3dShotAnimationsForBatch, projectStudioBg3dShotVisibilityToRuntime } from "./studio-bg3d-shot-runtime";
import { STUDIO_BG3D_SHOT_THUMBNAIL_MAX_COUNT, STUDIO_BG3D_SHOT_THUMBNAIL_SIZE, type StudioBg3dShotThumbnailArtifact } from "./studio-bg3d-shot-thumbnail-cache";
import type { CaptureState, ModelThumbnailGpuLease } from "./StudioBackground3DTypes";
import type { StudioBg3dCanonicalDocumentMutation, StudioBg3dCanonicalDocumentSnapshot } from "./useStudioBg3dCanonicalDocumentState";
import type { StudioBg3dSharedCharacterCaptureAuthorityLease, StudioBg3dSharedCharacterCaptureAuthorityLeaseResult, StudioBg3dSharedCharacterCaptureAuthorityVerificationResult } from "./studio-bg3d-shared-character-capture-authority";

export interface StudioBg3dShotThumbnailProgress { readonly completed: number; readonly total: number; readonly name: string }
export interface StudioBg3dShotThumbnailPresentation {
  readonly capturing?: boolean;
  readonly lineArtPreview?: boolean;
  readonly background?: StudioBg3dCaptureBackgroundSnapshot | null;
}
export interface StudioBg3dShotThumbnailCapturePorts {
  readonly deviceSignals: StudioBg3dDeviceSignals;
  readonly recoveryCeiling?: boolean;
  readonly originalLineArtPreview: boolean;
  readonly originalBackground: StudioBg3dCaptureBackgroundSnapshot | null;
  readonly pendingCamera: { current: StudioBg3dCameraSettings | null };
  isCurrent(): boolean;
  readScene(): StudioBg3dCanonicalDocumentSnapshot;
  readCanonical(): StudioBg3dSceneDocument | null;
  replaceScene(mutation: StudioBg3dCanonicalDocumentMutation): StudioBg3dCanonicalDocumentSnapshot;
  readViewport(): BgViewportApi | null;
  readCapture(): CaptureState;
  acquireGpuLease(): ModelThumbnailGpuLease | null;
  acquireCharacterAuthority(): StudioBg3dSharedCharacterCaptureAuthorityLeaseResult | null;
  verifyCharacterAuthority(lease: StudioBg3dSharedCharacterCaptureAuthorityLease, checkpoint: "raster" | "receipt"): StudioBg3dSharedCharacterCaptureAuthorityVerificationResult | null;
  setPresentation(value: StudioBg3dShotThumbnailPresentation): void;
  waitForPaintFrame(): Promise<void>;
  encode?(raster: StudioBg3dCapturedRaster, signal: AbortSignal): Promise<Blob>;
}

function aborted(): Error { return Object.assign(new Error("장면 또는 미리보기 요청이 바뀌어 촬영을 중단했어요."), { name: "AbortError" }); }
function sameProjection(a: StudioBg3dCameraSettings, b: StudioBg3dCameraSettings): boolean {
  return (a.projection ?? "perspective") === (b.projection ?? "perspective");
}
export function studioBg3dShotThumbnailSize(aspect: number): { readonly width: number; readonly height: number } {
  if (!Number.isFinite(aspect) || aspect <= 0) throw new Error("미리보기 비율이 올바르지 않아요.");
  return aspect >= 1 ? { width: STUDIO_BG3D_SHOT_THUMBNAIL_SIZE, height: Math.max(1, Math.round(STUDIO_BG3D_SHOT_THUMBNAIL_SIZE / aspect)) }
    : { width: Math.max(1, Math.round(STUDIO_BG3D_SHOT_THUMBNAIL_SIZE * aspect)), height: STUDIO_BG3D_SHOT_THUMBNAIL_SIZE };
}
async function encodeBeauty(raster: StudioBg3dCapturedRaster, signal: AbortSignal): Promise<Blob> {
  return encodeStudioBg3dShotPngInWorker([{ role: "color", width: raster.width, height: raster.height,
    data: new Uint8ClampedArray(raster.rgba) }], { signal });
}

/** 기존 배치와 같은 정본 컷·실제 캡처 경로를 사용하고, 복원 확인 뒤에만 캐시 게시를 허용한다. */
export async function captureStudioBg3dShotThumbnails(input: {
  readonly ports: StudioBg3dShotThumbnailCapturePorts;
  readonly shotIds: readonly string[];
  readonly signal: AbortSignal;
  readonly onProgress: (progress: StudioBg3dShotThumbnailProgress) => void;
  readonly stage: (artifact: StudioBg3dShotThumbnailArtifact) => void;
}): Promise<{ readonly restoredRevision: number; readonly completed: number }> {
  const { ports, signal } = input;
  if (!ports.isCurrent() || signal.aborted) throw aborted();
  if (!input.shotIds.length || input.shotIds.length > STUDIO_BG3D_SHOT_THUMBNAIL_MAX_COUNT || new Set(input.shotIds).size !== input.shotIds.length) {
    throw new Error("미리보기는 서로 다른 컷을 1개부터 64개까지 선택해 주세요.");
  }
  const original = ports.readScene(), source = ports.readCanonical(), initialViewport = ports.readViewport();
  const initialCapture = ports.readCapture(), initialView = initialViewport?.readView();
  if (!source || !initialViewport || !initialView || !initialCapture.camera || initialCapture.adapter?.engineId !== "three") {
    throw new Error("실제 Three 단일 뷰포트가 준비되면 컷 미리보기를 촬영할 수 있어요.");
  }
  const height = initialView.projection === "orthographic" && initialView.orthographicHeight === undefined
    ? initialViewport.readFramingState()?.orthographicFrustumAtZoomOne?.height : undefined;
  const originalView = height === undefined ? initialView : { ...initialView, orthographicHeight: height };
  const shots = input.shotIds.map(id => source.shots?.find(shot => shot.id === id));
  if (shots.some(shot => !shot)) throw new Error("삭제되거나 다른 장면에 속한 컷은 촬영하지 않았어요.");
  const authority = ports.acquireCharacterAuthority();
  if (!authority?.ok) throw new Error("공유 캐릭터의 촬영 권한과 현재 배치를 확인하지 못했어요.");
  const gpuLease = ports.acquireGpuLease();
  if (!gpuLease) throw new Error("다른 3D 촬영이 끝난 뒤 미리보기를 갱신해 주세요.");
  let owned = original, renderedViewport = initialViewport, renderedView = originalView;
  let restoredRevision = original.revision, completed = 0, presentationStarted = false;
  let cameraOwnershipLost = false;
  let failed = false, operationError: unknown, restorationError: Error | null = null;
  const assertOwned = () => {
    if (signal.aborted || !ports.isCurrent() || ports.readScene() !== owned) throw aborted();
  };
  const assertCharacter = (checkpoint: "raster" | "receipt") => {
    if (!ports.verifyCharacterAuthority(authority.lease, checkpoint)?.ok) throw new Error("촬영 중 공유 캐릭터의 권한 또는 배치가 바뀌었어요.");
  };
  try {
    assertOwned(); ports.setPresentation({ capturing: true, lineArtPreview: false }); presentationStarted = true;
    for (const shot of shots) {
      assertOwned(); if (!shot) throw new Error("촬영할 컷을 찾지 못했어요.");
      input.onProgress({ completed, total: shots.length, name: shot.name });
      const appliedShot = applyStudioBg3dShot(source, shot.id), applied = appliedShot && freezeStudioBg3dShotAnimationsForBatch(appliedShot);
      const projected = applied && projectStudioBg3dShotVisibilityToRuntime(original.primitives, original.customModels, applied);
      if (!applied || !projected) throw new Error("컷을 현재 장면 객체에 손실 없이 적용하지 못했어요.");
      const background = createStudioBg3dCaptureBackgroundSnapshot({ background: applied.background, transparent: applied.output.transparentBackground });
      const quality = resolveStudioBg3dDeviceQuality({ document: applied, mode: "capture", signals: ports.deviceSignals, recoveryCeiling: ports.recoveryCeiling });
      const fingerprint = createStudioBg3dCaptureDocumentEnvironmentFingerprint(applied, quality.profile);
      owned = ports.replaceScene({ document: applied, primitives: projected.primitives, customModels: projected.customModels });
      ports.setPresentation({ background });
      const previousViewport = renderedViewport, previousView = renderedView; renderedView = applied.camera;
      const viewport = await applyStudioBg3dViewportAfterTransition({ view: applied.camera, previousApi: previousViewport,
        requireReplacement: !sameProjection(previousView, applied.camera), readApi: ports.readViewport,
        isActive: () => ports.isCurrent() && !signal.aborted && ports.readScene() === owned,
        waitForPaintFrame: ports.waitForPaintFrame, signal, timeoutMs: 15_000 });
      assertOwned(); if (!viewport) throw new Error("컷 카메라 전환을 확인하지 못했어요.");
      renderedViewport = viewport; ports.pendingCamera.current = null;
      const adapter = await acquireStudioBg3dCaptureAdapterAfterViewTransition({ readAdapter: () => ports.readCapture().adapter,
        isActive: () => ports.isCurrent() && !signal.aborted && ports.readScene() === owned,
        waitForPaintFrame: ports.waitForPaintFrame, signal, timeoutMs: 15_000 });
      assertOwned(); const capture = ports.readCapture();
      if (!adapter || adapter.engineId !== "three" || capture.adapter !== adapter || !capture.camera || ports.readViewport() !== viewport) {
        throw new Error("현재 컷의 실제 카메라와 캡처 소유자가 일치하지 않아요.");
      }
      const camera = capture.camera, sourceSize = getStudioBg3dCaptureSourceSize(adapter);
      const frame = resolveStudioBg3dCaptureFrame({ viewportWidth: sourceSize.width, viewportHeight: sourceSize.height, aspectRatio: applied.output.exportAspectRatio });
      if (!frame) throw new Error("컷 미리보기 프레임을 계산하지 못했어요.");
      const size = studioBg3dShotThumbnailSize(frame.aspectRatio);
      const viewportProjection = camera.projectionMatrix.clone();
      const releaseFrame = applyStudioBg3dCaptureFrameViewOffset(camera, frame, sourceSize);
      if (!releaseFrame) throw new Error("출력 구도를 실제 카메라에 적용하지 못했어요.");
      const projection = camera.projectionMatrix.clone(), viewKey = JSON.stringify(viewport.readView());
      const windowKey = JSON.stringify("view" in camera ? camera.view : null);
      const ownsFrame = () => ports.isCurrent() && ports.readScene() === owned && ports.readViewport() === viewport
        && ports.readCapture().adapter === adapter && ports.readCapture().camera === camera
        // 크롭이 없으면 React가 GPU 대기 중 카메라를 원래 CSS 뷰포트 비율로 갱신할 수 있다.
        && (camera.projectionMatrix.equals(projection) || (frame.fit === "exact" && camera.projectionMatrix.equals(viewportProjection)))
        && JSON.stringify(viewport.readView()) === viewKey
        && JSON.stringify("view" in camera ? camera.view : null) === windowKey;
      const submission = observeStudioBg3dCaptureSettlement(adapter);
      let raster: StudioBg3dCapturedRaster;
      try {
        assertOwned(); assertCharacter("raster");
        raster = await captureStudioBg3dRaster(submission.adapter, { ...size, background: studioBg3dCaptureBackgroundRequestFromSnapshot(background), includeDepth: false },
          { signal, timeoutMs: 15_000, expectedEnvironmentFingerprint: fingerprint });
      } finally {
        // UI 대기 취소와 실제 GPU 완료는 다르다. 제출이 끝나야 장면·카메라·잠금을 복원한다.
        await submission.wait();
        if (ownsFrame()) releaseFrame(); else cameraOwnershipLost = true;
      }
      const assertCaptureOwner = () => {
        assertOwned();
        if (cameraOwnershipLost) throw aborted();
        if (ports.readViewport() !== viewport || ports.readCapture().adapter !== adapter || ports.readCapture().camera !== camera) throw aborted();
        const currentSize = getStudioBg3dCaptureSourceSize(adapter);
        if (currentSize.width !== sourceSize.width || currentSize.height !== sourceSize.height) throw new Error("촬영 도중 뷰포트 크기가 바뀌었어요. 다시 갱신해 주세요.");
        assertCharacter("receipt"); assertStudioBg3dCaptureEnvironmentCurrent(raster, fingerprint);
      };
      assertCaptureOwner();
      const blob = await (ports.encode ?? encodeBeauty)(raster, signal);
      assertCaptureOwner(); input.stage({ shotId: shot.id, ...size, blob }); completed += 1;
      input.onProgress({ completed, total: shots.length, name: shot.name });
    }
  } catch (cause) { failed = true; operationError = cause; } finally {
    try {
      if (presentationStarted && ports.isCurrent()) {
        if (cameraOwnershipLost) restorationError = aborted();
        else if (ports.readScene() !== owned) restorationError = new Error("촬영 중 장면이 바뀌어 이전 문서로 덮어쓰지 않았어요. 현재 구도를 확인해 주세요.");
        else {
          owned = ports.replaceScene({ document: original.document, primitives: original.primitives, customModels: original.customModels });
          ports.setPresentation({ background: ports.originalBackground, lineArtPreview: ports.originalLineArtPreview });
          try {
            const restored = await applyStudioBg3dViewportAfterTransition({ view: originalView, previousApi: renderedViewport,
              requireReplacement: !sameProjection(renderedView, originalView), readApi: ports.readViewport,
              isActive: () => ports.isCurrent() && ports.readScene() === owned, waitForPaintFrame: ports.waitForPaintFrame, timeoutMs: 5_000 });
            if (ports.isCurrent() && ports.readScene() === owned) {
              ports.pendingCamera.current = restored ? null : originalView;
              if (restored) restoredRevision = owned.revision;
            }
            if (!restored) restorationError = new Error("촬영 후 원래 카메라를 확인하지 못해 미리보기를 게시하지 않았어요. 현재 장면을 확인해 주세요.");
          } catch {
            if (ports.isCurrent() && ports.readScene() === owned) ports.pendingCamera.current = originalView;
            restorationError = new Error("촬영 후 원래 카메라를 즉시 복원하지 못해 미리보기를 게시하지 않았어요. 뷰포트가 준비되면 구도를 다시 적용해요.");
          }
        }
      }
    } finally {
      gpuLease.release();
      if (presentationStarted && ports.isCurrent()) ports.setPresentation({ capturing: false,
        ...(cameraOwnershipLost ? {} : { background: ports.originalBackground }) });
    }
  }
  if (restorationError) throw restorationError;
  if (failed) throw operationError;
  if (signal.aborted || !ports.isCurrent() || ports.readScene().revision !== restoredRevision) throw aborted();
  assertCharacter("receipt");
  return { restoredRevision, completed };
}
