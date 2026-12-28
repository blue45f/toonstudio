import { OrthographicCamera, PerspectiveCamera } from "three";

import { constrainStudioBg3dPerspectiveCameraForEdit } from "../contracts/studio-bg3d-camera-perspective-lock";
import { applyStudioBg3dViewToThreeCamera, type BgViewportApi } from "./studio-bg3d-camera-application";
import {
  acquireStudioBg3dCaptureAdapterAfterViewTransition, getStudioBg3dCaptureSourceSize, waitForStudioBg3dCapturePhase,
} from "./studio-bg3d-capture-adapter";
import { createStudioBg3dCaptureBackgroundSnapshot, studioBg3dCaptureBackgroundRequestFromSnapshot } from "./studio-bg3d-capture-background";
import { createStudioBg3dCaptureDocumentEnvironmentFingerprint } from "./studio-bg3d-capture-document-environment";
import { assertStudioBg3dCaptureEnvironmentCurrent } from "./studio-bg3d-capture-environment-receipt";
import { resolveStudioBg3dCaptureFrame } from "./studio-bg3d-capture-frame-geometry";
import { applyStudioBg3dCaptureFrameViewOffset } from "./studio-bg3d-capture-frame-view-offset";
import { stageFramingViewport, type StageFramingTrack } from "./studio-stage-framing-viewport";
import { captureStudioBg3dRasterSettled } from "./studio-bg3d-capture-submission";
import { resolveStudioBg3dDeviceQuality } from "./studio-bg3d-device-quality";
import { encodeStudioBg3dShotPngInWorker } from "./studio-bg3d-shot-png-worker-client";
import { studioBg3dShotThumbnailSize, type StudioBg3dShotThumbnailCapturePorts } from "./studio-bg3d-shot-thumbnail-capture";
import type { StudioBg3dShotThumbnailCache } from "./studio-bg3d-shot-thumbnail-cache";
import type { StudioBg3dSceneDocument, StudioBg3dShot } from "./studio-bg3d-scene-document";
import type { CaptureState } from "./StudioBackground3DTypes";

export interface StageFramingPhotoRequest {
  readonly ids: readonly string[];
  /** 한 장을 다시 찍을 때만 사용자가 본 사진의 URL을 지정한다. */
  readonly replaceUrl?: string;
  readonly controller: AbortController;
  readonly isReady: (shot: StudioBg3dShot) => boolean;
  readonly onProgress: (count: number) => void;
}

interface CaptureInput extends Pick<StudioBg3dShotThumbnailCapturePorts,
  "deviceSignals" | "recoveryCeiling" | "waitForPaintFrame" | "encode"> {
  readonly request: StageFramingPhotoRequest;
  readonly scene: StudioBg3dSceneDocument;
  readonly capture: CaptureState;
  readonly viewport: BgViewportApi;
  readonly cache: StudioBg3dShotThumbnailCache;
  readonly shots: readonly { shot: StudioBg3dShot; key: string; aspectRatio: number | null }[];
  readonly readTrack: () => StageFramingTrack | null;
  readonly isCurrent: () => boolean;
  readonly verifyCast: (checkpoint: "raster" | "receipt") => boolean;
}

function stopped() {
  return new DOMException("장면이나 구도가 바뀌어 사진 만들기를 중단했어요.", "AbortError");
}

/** 현재 장면에 저장된 카메라만 별도로 적용한다. 편집용 카메라·컨트롤·문서는 건드리지 않는다. */
export async function captureStageFramingPhotos(input: CaptureInput): Promise<number> {
  const { request, capture, viewport, scene, cache } = input;
  const { signal } = request.controller;
  const { adapter, camera, createFramingAdapter } = capture;
  const track = input.readTrack();
  if (!adapter || !camera || !createFramingAdapter || !track || !(track.width > 0 && track.height > 0)) throw stopped();
  const view = viewport.readView();
  const viewKey = JSON.stringify(view);
  const size = getStudioBg3dCaptureSourceSize(adapter);
  const current = () => {
    if (signal.aborted || !input.isCurrent()) return false;
    const now = input.readTrack(), pixels = getStudioBg3dCaptureSourceSize(adapter);
    return now?.width === track.width && now.height === track.height && now.automaticAspectRatio === track.automaticAspectRatio
      && pixels.width === size.width && pixels.height === size.height
      && JSON.stringify(viewport.readView()) === viewKey;
  };
  const settled = await acquireStudioBg3dCaptureAdapterAfterViewTransition({
    readAdapter: () => adapter, isActive: current, waitForPaintFrame: input.waitForPaintFrame, signal, timeoutMs: 15_000,
  });
  if (settled !== adapter || !current()) throw stopped();
  const quality = resolveStudioBg3dDeviceQuality({ document: scene, mode: "capture", signals: input.deviceSignals, recoveryCeiling: input.recoveryCeiling });
  const fingerprint = createStudioBg3dCaptureDocumentEnvironmentFingerprint(scene, quality.profile);
  const background = studioBg3dCaptureBackgroundRequestFromSnapshot(createStudioBg3dCaptureBackgroundSnapshot({
    background: scene.background, transparent: scene.output.transparentBackground || scene.background.mode === "transparent",
  }));
  let completed = 0;
  for (const { shot, key, aspectRatio } of input.shots) {
    const verify = (stage: "raster" | "receipt") => {
      if (!current() || !request.isReady(shot) || !input.verifyCast(stage)) throw stopped();
    };
    verify("raster");
    if (cache.getSnapshot().find(image => image.shotId === key)?.url !== request.replaceUrl) continue;
    const target = constrainStudioBg3dPerspectiveCameraForEdit({ ...view, ...shot.camera });
    // 높이를 지정하지 않은 평행 카메라는 실제 트랙의 CSS 크기를 줌 1의 절두체로 쓴다.
    const photo = target.projection === "orthographic"
      ? new OrthographicCamera(-track.width / 2, track.width / 2, track.height / 2, -track.height / 2)
      : new PerspectiveCamera(target.fovDegrees, track.width / track.height);
    photo.coordinateSystem = camera.coordinateSystem;
    photo.layers.mask = camera.layers.mask;
    const output = stageFramingViewport(aspectRatio ?? track.automaticAspectRatio, size);
    const frame = resolveStudioBg3dCaptureFrame({ viewportWidth: output.width, viewportHeight: output.height, aspectRatio: null });
    if (!frame || !applyStudioBg3dViewToThreeCamera(photo, null, target, track)) throw stopped();
    const dimensions = studioBg3dShotThumbnailSize(frame.aspectRatio);
    const restore = applyStudioBg3dCaptureFrameViewOffset(photo, frame, output);
    if (!restore) throw stopped();
    const token = cache.begin();
    try {
      const borrowed = createFramingAdapter(photo);
      if (borrowed === adapter) throw stopped();
      try {
        if (borrowed.backend !== adapter.backend) throw stopped();
        const raster = await captureStudioBg3dRasterSettled(borrowed, { ...dimensions, background, includeDepth: false },
          { signal, timeoutMs: 15_000, expectedEnvironmentFingerprint: fingerprint });
        verify("receipt");
        assertStudioBg3dCaptureEnvironmentCurrent(raster, fingerprint);
        const blob = input.encode ? await input.encode(raster, signal) : await encodeStudioBg3dShotPngInWorker([
          { role: "color", ...dimensions, data: new Uint8ClampedArray(raster.rgba) },
        ], { signal });
        // 겹쳐 보기의 기준 사진을 바꾸기 전 새 PNG가 실제로 열리는지 확인한다.
        if (request.replaceUrl !== undefined) {
          const decoded = createImageBitmap(blob).then(bitmap => {
            const matches = bitmap.width === dimensions.width && bitmap.height === dimensions.height;
            bitmap.close();
            if (!matches) throw stopped();
          });
          await waitForStudioBg3dCapturePhase(decoded, { signal, timeoutMs: 8_000 });
        }
        verify("receipt");
        assertStudioBg3dCaptureEnvironmentCurrent(raster, fingerprint);
        const artifact = { shotId: key, ...dimensions, blob };
        if (request.replaceUrl !== undefined) cache.replace(token, artifact, request.replaceUrl);
        else {
          cache.stage(token, artifact);
          cache.commit(token, 0);
        }
        request.onProgress(++completed);
      } finally { borrowed.dispose?.(); }
    } finally {
      restore();
      cache.discard(token);
    }
  }
  return completed;
}
