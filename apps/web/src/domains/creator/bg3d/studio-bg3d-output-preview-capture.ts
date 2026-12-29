import { copyStudioBg3dNavigationView, isStillStudioBg3dNavigationView } from "./studio-bg3d-camera-navigation-history";
import { acquireStudioBg3dCaptureAdapterAfterViewTransition, captureStudioBg3dRaster, getStudioBg3dCaptureSourceSize } from "./studio-bg3d-capture-adapter";
import { createStudioBg3dCaptureBackgroundSnapshot, studioBg3dCaptureBackgroundRequestFromSnapshot } from "./studio-bg3d-capture-background";
import { createStudioBg3dCaptureDocumentEnvironmentFingerprint } from "./studio-bg3d-capture-document-environment";
import { assertStudioBg3dCaptureEnvironmentCurrent } from "./studio-bg3d-capture-environment-receipt";
import { observeStudioBg3dCaptureSettlement } from "./studio-bg3d-capture-submission";
import { resolveStudioBg3dCaptureFrame } from "./studio-bg3d-capture-frame-geometry";
import { applyStudioBg3dCaptureFrameViewOffset } from "./studio-bg3d-capture-frame-view-offset";
import { createStudioBg3dDepthRasterLayer } from "./studio-bg3d-depth-pass";
import { resolveStudioBg3dDeviceQuality } from "./studio-bg3d-device-quality";
import { studioBg3dLtInputFromCapture } from "./studio-bg3d-lt-capture-input";
import { renderStudioBg3dLtLayersInWorker } from "./studio-bg3d-lt-render-worker-client";
import { createStudioBg3dNormalRasterLayer } from "./studio-bg3d-normal-pass";
import { studioBg3dOutputPreviewSize, type StudioBg3dOutputPreviewResult, type StudioBg3dOutputPreviewPass } from "./studio-bg3d-output-preview";
import { studioBg3dFramingOutput } from "./studio-bg3d-shot-aspect-authoring";
import { STUDIO_BG3D_SHOT_BATCH_PASSES, type StudioBg3dShotBatchPass } from "./studio-bg3d-shot-batch-pass-catalog";
import { selectStudioBg3dShotPassLayers } from "./studio-bg3d-shot-pass-layers";
import type { StudioBg3dShotThumbnailCapturePorts } from "./studio-bg3d-shot-thumbnail-capture";
import type { StudioBg3dLtRenderSettings } from "./studio-bg3d-lt-render";
import type { Camera } from "three";

export type StudioBg3dOutputPreviewCapturePorts = Pick<StudioBg3dShotThumbnailCapturePorts,
  "deviceSignals" | "recoveryCeiling" | "originalLineArtPreview" | "originalBackground" | "isCurrent" | "readScene" | "readCanonical"
  | "readViewport" | "readCapture" | "acquireGpuLease" | "acquireCharacterAuthority" | "verifyCharacterAuthority"
  | "setPresentation" | "waitForPaintFrame"> & {
    readonly isSceneReady: () => boolean;
    readonly readDestinationAspectRatio: () => number | null | undefined;
    readonly isBundledActor: (elementId: string) => boolean;
  };

export function studioBg3dOutputPreviewAborted(): Error {
  return Object.assign(new Error("장면이나 미리보기 요청이 바뀌어 결과를 표시하지 않았어요."), { name: "AbortError" });
}

function cameraWindowKey(camera: Camera): string {
  const view = "view" in camera ? camera.view : null;
  const enabled = view && typeof view === "object" && "enabled" in view && view.enabled === true ? view : null;
  return JSON.stringify([camera.projectionMatrix.elements, enabled]);
}

/** 현재 구도 하나를 촬영한다. 컷 적용·문서 교체·history 명령 없이 출력과 같은 패스를 만든다. */
export async function captureStudioBg3dOutputPreview(input: {
  readonly ports: StudioBg3dOutputPreviewCapturePorts;
  readonly signal: AbortSignal;
  readonly styleRequest?: boolean;
}): Promise<StudioBg3dOutputPreviewResult> {
  const { ports, signal } = input;
  if (signal.aborted || !ports.isCurrent()) throw studioBg3dOutputPreviewAborted();
  if (!ports.isSceneReady()) throw new Error("장면의 모델과 캐릭터가 준비되면 미리볼 수 있어요.");
  const original = ports.readScene(), document = ports.readCanonical(), viewport = ports.readViewport();
  const view = viewport && copyStudioBg3dNavigationView(viewport.readView());
  if (!document || !viewport || !view || !ports.readCapture().camera) throw new Error("현재 장면과 카메라가 준비되면 미리볼 수 있어요.");
  if (ports.readCapture().adapter?.backend !== "three-webgl") throw new Error("출력 미리보기는 Three WebGL2 단일 뷰포트에서 사용할 수 있어요.");
  const destinationAspectRatio = input.styleRequest ? ports.readDestinationAspectRatio() : undefined;
  const output = studioBg3dFramingOutput(document.output, destinationAspectRatio);
  if (!output) throw new Error("미리보기 출력 구도를 계산하지 못했어요.");
  const authority = ports.acquireCharacterAuthority();
  if (!authority?.ok) throw new Error("공유 캐릭터의 출력 권한과 현재 배치를 확인하지 못했어요.");
  const lease = ports.acquireGpuLease();
  if (!lease) throw new Error("다른 3D 캡처가 끝난 뒤 미리보기를 열어 주세요.");
  // 멈춘 OrbitControls의 좌표 끝자리만 허용한다. 매번 직전 프레임과 비교하면 느린 이동을 놓친다.
  let expectedView = view, ownsWindow = () => true;
  let compared = original;
  let acceptsSelection: ((before: typeof original, after: typeof original) => boolean) | null = null;
  const sameScene = () => {
    const next = ports.readScene();
    if (next === compared) return true;
    if (!acceptsSelection?.(compared, next)) return false;
    compared = next;
    return true;
  };
  const owned = () => ports.isCurrent() && ports.isSceneReady() && sameScene() && ports.readViewport() === viewport
    && (!input.styleRequest || ports.readDestinationAspectRatio() === destinationAspectRatio)
    && isStillStudioBg3dNavigationView(expectedView, viewport.readView()) && ownsWindow();
  const assertOwned = () => { if (signal.aborted || !owned()) throw studioBg3dOutputPreviewAborted(); };
  const assertCharacters = (checkpoint: "raster" | "receipt") => {
    const verified = ports.verifyCharacterAuthority(authority.lease, checkpoint);
    if (!verified?.ok) throw new Error("미리보기 중 공유 캐릭터의 출력 권한이나 배치가 바뀌었어요.");
    return verified.captureElementIds;
  };
  let restoreFrame: (() => void) | null = null;
  let waitForSubmission = () => Promise.resolve();
  let presentationStarted = false;
  let finishPreview: (() => Promise<StudioBg3dOutputPreviewResult>) | null = null;
  let result: StudioBg3dOutputPreviewResult | null = null;
  let styleSource: { image: ReturnType<typeof studioBg3dLtInputFromCapture>; settings: StudioBg3dLtRenderSettings } | undefined;
  let failed = false, failure: unknown;
  try {
    assertOwned();
    const background = createStudioBg3dCaptureBackgroundSnapshot({ background: document.background,
      transparent: document.output.transparentBackground || document.background.mode === "transparent" });
    const quality = resolveStudioBg3dDeviceQuality({ document, mode: "capture", signals: ports.deviceSignals, recoveryCeiling: ports.recoveryCeiling });
    const fingerprint = createStudioBg3dCaptureDocumentEnvironmentFingerprint(document, quality.profile);
    presentationStarted = true;
    ports.setPresentation({ capturing: true, lineArtPreview: false, background });
    const adapter = await acquireStudioBg3dCaptureAdapterAfterViewTransition({ readAdapter: () => ports.readCapture().adapter,
      isActive: () => !signal.aborted && owned(), waitForPaintFrame: ports.waitForPaintFrame, signal, timeoutMs: 15_000 });
    assertOwned();
    const camera = ports.readCapture().camera;
    if (!adapter || adapter.backend !== "three-webgl" || !camera || ports.readCapture().adapter !== adapter) {
      throw new Error("현재 뷰포트의 WebGL2 캡처를 준비하지 못했어요.");
    }
    const source = getStudioBg3dCaptureSourceSize(adapter);
    const frame = resolveStudioBg3dCaptureFrame({ viewportWidth: source.width, viewportHeight: source.height, aspectRatio: output.exportAspectRatio });
    if (!frame) throw new Error("미리보기 출력 구도를 계산하지 못했어요.");
    const size = studioBg3dOutputPreviewSize(frame.aspectRatio);
    const originalWindow = cameraWindowKey(camera);
    const releaseFrame = applyStudioBg3dCaptureFrameViewOffset(camera, frame, source);
    if (!releaseFrame) throw new Error("현재 카메라에 미리보기 출력 구도를 적용할 수 없어요.");
    let expectedWindow = cameraWindowKey(camera);
    expectedView = copyStudioBg3dNavigationView(viewport.readView());
    ownsWindow = () => {
      const currentWindow = cameraWindowKey(camera);
      // 크롭이 없으면 GPU 대기 중 원래 CSS 뷰포트 비율로 돌아갈 수 있다.
      return currentWindow === expectedWindow || (frame.fit === "exact" && currentWindow === originalWindow);
    };
    restoreFrame = () => {
      if (!ownsWindow()) throw new Error("촬영 중 카메라 출력 창이 바뀌어 이전 창으로 덮어쓰지 않았어요. 현재 구도를 확인해 주세요.");
      releaseFrame(); expectedWindow = originalWindow; expectedView = view;
    };
    const { line, tone, sixPassLt } = document.output;
    const settings: StudioBg3dLtRenderSettings = { line: structuredClone(line), tone: structuredClone(tone),
      ...(sixPassLt ? { sixPassLt: { ...sixPassLt } } : {}) };
    const observed = observeStudioBg3dCaptureSettlement(adapter); waitForSubmission = observed.wait;
    assertOwned();
    const captureIds = assertCharacters("raster");
    const manuscriptCastInk = input.styleRequest && !sixPassLt && captureIds.some(ports.isBundledActor);
    const captured = await captureStudioBg3dRaster(observed.adapter, { ...size,
      background: studioBg3dCaptureBackgroundRequestFromSnapshot(background), includeDepth: true,
      // 일반 작화 카드는 깊이 외곽선만 쓴다. 6패스와 개별 레이어 확인 때만 법선을 촬영한다.
      ...(adapter.normalProfile && (!input.styleRequest || sixPassLt) ? { includeNormals: true } : {}),
      ...(sixPassLt ? { includeSixPass: true } : {}),
      ...(manuscriptCastInk ? { manuscriptCastInk: true } : {}),
    }, { signal, timeoutMs: 15_000, expectedEnvironmentFingerprint: fingerprint });
    await waitForSubmission(); assertOwned(); restoreFrame(); restoreFrame = null;
    const assertOwnerAndEnvironment = () => {
      if (!owned() || ports.readCapture().adapter !== adapter || ports.readCapture().camera !== camera) throw studioBg3dOutputPreviewAborted();
      assertCharacters("receipt"); assertStudioBg3dCaptureEnvironmentCurrent(captured, fingerprint);
    };
    const assertCapture = () => {
      assertOwnerAndEnvironment();
      const currentSize = getStudioBg3dCaptureSourceSize(adapter);
      if (currentSize.width !== source.width || currentSize.height !== source.height) throw studioBg3dOutputPreviewAborted();
    };
    assertOwned(); assertCapture();
    const image = studioBg3dLtInputFromCapture(captured);
    const passes = new Map<StudioBg3dShotBatchPass, StudioBg3dOutputPreviewPass>();
    if (input.styleRequest) {
      styleSource = { image, settings };
    } else {
      const rendered = await renderStudioBg3dLtLayersInWorker(image, settings, { signal, timeoutMs: 20_000 });
      assertOwned(); assertCapture();
      for (const pass of STUDIO_BG3D_SHOT_BATCH_PASSES) {
        const result = selectStudioBg3dShotPassLayers(pass, captured, rendered, settings, createStudioBg3dDepthRasterLayer, createStudioBg3dNormalRasterLayer);
        passes.set(pass, result.layers ? { layers: result.layers } : { layers: null, reason: result.skipReason });
      }
    }
    finishPreview = async () => {
      const restored = await acquireStudioBg3dCaptureAdapterAfterViewTransition({ readAdapter: () => ports.readCapture().adapter,
        isActive: () => !signal.aborted && owned(), waitForPaintFrame: ports.waitForPaintFrame, signal, timeoutMs: 5_000 });
      assertOwned(); assertOwnerAndEnvironment();
      if (restored !== adapter) throw studioBg3dOutputPreviewAborted();
      // 일반 편집 DPR 상한은 캡처 DPR보다 작을 수 있다. 복원된 편집 크기로 이후 cache를 검사한다.
      const editSize = getStudioBg3dCaptureSourceSize(adapter);
      return { ...size, passes, isCurrent: () => {
        try {
          assertOwnerAndEnvironment(); const currentSize = getStudioBg3dCaptureSourceSize(adapter);
          return currentSize.width === editSize.width && currentSize.height === editSize.height;
        } catch { return false; }
      } };
    };
  } catch (cause) { failed = true; failure = cause;
  } finally {
    // AbortSignal은 UI 대기만 끝낼 수 있다. 실제 GPU 제출이 끝나기 전에 다음 촬영에 잠금을 넘기지 않는다.
    try { await waitForSubmission(); restoreFrame?.(); }
    finally {
      try {
        if (presentationStarted && ports.isCurrent()) ports.setPresentation({ capturing: false,
          lineArtPreview: ports.originalLineArtPreview, background: ports.originalBackground });
        if (!failed && finishPreview) result = await finishPreview();
      } finally { lease.release(); await lease.released; }
    }
  }
  if (failed) throw failure;
  if (!result || signal.aborted || !ports.isCurrent()) throw studioBg3dOutputPreviewAborted();
  if (!styleSource) return result;
  // 편집 화면과 GPU 임대를 돌려준 뒤에만 같은 축소본으로 네 가지 작화를 합성한다.
  const { renderStudioBg3dStylePlates, isStudioBg3dPlateSelection } = await import("./studio-bg3d-output-style-plates");
  if (signal.aborted || !result.isCurrent()) throw studioBg3dOutputPreviewAborted();
  const stylePlates = await renderStudioBg3dStylePlates(styleSource.image, styleSource.settings, signal);
  if (signal.aborted || !result.isCurrent()) throw studioBg3dOutputPreviewAborted();
  // GPU 촬영과 모든 합성이 끝난 뒤에만 이미 만들어 둔 카드 간 전환을 허용한다.
  acceptsSelection = isStudioBg3dPlateSelection;
  const capturedDuringPlayback = document.nodes.some(node => node.kind === "model" && node.animation?.playing);
  return { ...result, stylePlates, capturedDuringPlayback };
}
