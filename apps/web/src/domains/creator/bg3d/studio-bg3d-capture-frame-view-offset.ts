/**
 * Renderer-neutral application boundary for a capture frame's camera view window.
 *
 * The camera contract is structural so Three's current camera and future renderer adapters can use
 * the same safe-frame application and exact restoration policy without importing a renderer.
 */

import {
  resolveStudioBg3dCaptureViewOffset,
  type StudioBg3dCaptureFrame,
} from "./studio-bg3d-capture-frame-geometry";

export interface StudioBg3dCaptureFrameCameraView {
  readonly enabled: boolean;
  readonly fullWidth: number;
  readonly fullHeight: number;
  readonly offsetX: number;
  readonly offsetY: number;
  readonly width: number;
  readonly height: number;
}

export interface StudioBg3dCaptureFrameViewCamera {
  readonly isCamera: boolean;
  /**
   * Three PerspectiveCamera mutates this value to fullWidth/fullHeight inside setViewOffset().
   * Keep it writable so the capture wrapper can preserve the live viewport projection.
   */
  aspect?: number;
  left?: number;
  right?: number;
  top?: number;
  bottom?: number;
  readonly view?: StudioBg3dCaptureFrameCameraView | null;
  setViewOffset?: (
    fullWidth: number,
    fullHeight: number,
    x: number,
    y: number,
    width: number,
    height: number,
  ) => void;
  clearViewOffset?: () => void;
  updateProjectionMatrix?: () => void;
  readonly projectionMatrix?: { readonly elements: ArrayLike<number> };
}

function readCaptureCameraWindowState(camera: StudioBg3dCaptureFrameViewCamera) {
  const view = camera.view;
  const projection = camera.projectionMatrix;
  return [
    camera.aspect, camera.left, camera.right, camera.top, camera.bottom,
    Boolean(view), view?.enabled, view?.fullWidth, view?.fullHeight,
    view?.offsetX, view?.offsetY, view?.width, view?.height,
    Boolean(projection), ...(projection ? Array.from(projection.elements) : []),
  ];
}

export class StudioBg3dCaptureFrameChangedError extends Error {
  constructor() {
    super("촬영 중 구도가 바뀌어 원고를 변경하지 않았어요. 화면 비율과 구도를 확인하고 다시 시도해 주세요.");
    this.name = "StudioBg3dCaptureFrameChangedError";
  }
}

/** 카메라 객체를 재사용하면서 같은 화면의 크기나 렌즈만 바뀐 경우도 구별한다. */
export function createStudioBg3dCaptureWindowMatcher(camera: StudioBg3dCaptureFrameViewCamera) {
  const applied = readCaptureCameraWindowState(camera);
  return () => {
    const current = readCaptureCameraWindowState(camera);
    return current.length === applied.length && current.every((value, index) => Object.is(value, applied[index]));
  };
}

/** 렌더러가 촬영 직전의 화면 구도를 그릴 수 있도록 카메라별로 렌즈 설정만 빌려준다. */
function displayLens(camera: StudioBg3dCaptureFrameViewCamera) {
  const { aspect, left, right, top, bottom, view } = camera;
  return {
    ...(typeof aspect === "number" ? { aspect } : { left, right, top, bottom }),
    view: view ? { ...view } : null,
  };
}

type DisplayLens = ReturnType<typeof displayLens>;
const captureWindows = new WeakMap<StudioBg3dCaptureFrameViewCamera, {
  readonly lens: DisplayLens;
  readonly matches: () => boolean;
}>();

export function studioBg3dDisplayLensDuringCapture(camera: StudioBg3dCaptureFrameViewCamera) {
  const current = captureWindows.get(camera);
  return current?.matches() ? current.lens : null;
}

/** GPU 대기 중 같은 카메라가 새 구도로 바뀌면 오래된 프레임으로 덮어쓰지 않는다. */
function restoreOwnedCaptureWindow(
  camera: StudioBg3dCaptureFrameViewCamera,
  lens: DisplayLens,
  restore: () => void,
): () => void {
  const matches = createStudioBg3dCaptureWindowMatcher(camera);
  const window = { lens, matches };
  captureWindows.set(camera, window);
  return () => {
    if (captureWindows.get(camera) !== window) return;
    captureWindows.delete(camera);
    if (matches()) restore();
  };
}

function readViewportAspect(viewport: {
  readonly width: number;
  readonly height: number;
}): number | null {
  if (
    !Number.isFinite(viewport.width) ||
    !Number.isFinite(viewport.height) ||
    viewport.width <= 0 ||
    viewport.height <= 0
  ) {
    return null;
  }
  const aspect = viewport.width / viewport.height;
  return Number.isFinite(aspect) && aspect > 0 ? aspect : null;
}

export function hasStudioBg3dCaptureProjection(camera: StudioBg3dCaptureFrameViewCamera | null) {
  return camera?.isCamera === true && typeof camera.updateProjectionMatrix === "function" &&
    ((typeof camera.aspect === "number" && Number.isFinite(camera.aspect) && camera.aspect > 0)
      || readOrthoHorizontalBounds(camera) !== null);
}

function readOrthoHorizontalBounds(camera: StudioBg3dCaptureFrameViewCamera): {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
  readonly aspect: number;
} | null {
  if (
    typeof camera.left !== "number" ||
    typeof camera.right !== "number" ||
    typeof camera.top !== "number" ||
    typeof camera.bottom !== "number"
  ) {
    return null;
  }
  if (
    !Number.isFinite(camera.left) ||
    !Number.isFinite(camera.right) ||
    !Number.isFinite(camera.top) ||
    !Number.isFinite(camera.bottom)
  ) {
    return null;
  }
  const width = camera.right - camera.left;
  const height = camera.top - camera.bottom;
  if (width <= 0 || height <= 0) return null;
  return {
    left: camera.left,
    right: camera.right,
    top: camera.top,
    bottom: camera.bottom,
    aspect: width / height,
  };
}

/**
 * 캡처 프레임을 카메라의 view 창으로 잡고, 되돌리는 함수를 돌려준다. 크롭을 적용할 수 없으면
 * null을 돌려준다 — 호출자는 늘어난 래스터를 삽입하는 대신 트랜잭션을 실패시켜야 한다.
 *
 * 뷰포트와 같은 프레임(자동/일치)이라도 4분할 전환·리사이즈 직후 카메라 종횡비가 실제 캡처
 * 뷰포트와 어긋났다면 캡처 동안만 뷰포트 종횡비에 맞춘 뒤 원래 값으로 정확히 복원한다.
 * 복원은 적용 직후의 렌즈 창·투영이 그대로 남아 있을 때 한 번만 실행한다.
 */
export function applyStudioBg3dCaptureFrameViewOffset(
  camera: StudioBg3dCaptureFrameViewCamera | null,
  frame: StudioBg3dCaptureFrame,
  viewport: { readonly width: number; readonly height: number },
): (() => void) | null {
  const target = camera;
  const viewportAspect = readViewportAspect(viewport);
  const previousAspect =
    target &&
    typeof target.aspect === "number" &&
    Number.isFinite(target.aspect) &&
    target.aspect > 0
      ? target.aspect
      : null;
  const previousOrtho = target && previousAspect === null ? readOrthoHorizontalBounds(target) : null;

  if (frame.fit === "exact") {
    if (!target || viewportAspect === null || typeof target.updateProjectionMatrix !== "function") {
      return () => {};
    }
    if (previousAspect !== null && Math.abs(previousAspect - viewportAspect) > 1e-6) {
      const lens = displayLens(target);
      target.aspect = viewportAspect;
      target.updateProjectionMatrix();
      return restoreOwnedCaptureWindow(target, lens, () => {
        target.aspect = previousAspect;
        target.updateProjectionMatrix?.();
      });
    }
    if (previousOrtho !== null && Math.abs(previousOrtho.aspect - viewportAspect) > 1e-6) {
      const lens = displayLens(target);
      const centerX = (previousOrtho.left + previousOrtho.right) * 0.5;
      const halfWidth = (previousOrtho.top - previousOrtho.bottom) * viewportAspect * 0.5;
      target.left = centerX - halfWidth;
      target.right = centerX + halfWidth;
      target.updateProjectionMatrix();
      return restoreOwnedCaptureWindow(target, lens, () => {
        target.left = previousOrtho.left;
        target.right = previousOrtho.right;
        target.updateProjectionMatrix?.();
      });
    }
    return () => {};
  }

  if (
    !target ||
    typeof target.setViewOffset !== "function" ||
    typeof target.clearViewOffset !== "function"
  ) {
    return null;
  }
  // PerspectiveCamera.setViewOffset() overwrites `aspect` with fullWidth/fullHeight. The capture
  // geometry intentionally uses a square normalized coordinate system, so failing to restore the
  // live viewport aspect would apply the crop twice. A perspective-like camera without a
  // projection refresh hook therefore cannot be used safely.
  if (previousAspect !== null && typeof target.updateProjectionMatrix !== "function") {
    return null;
  }
  const previous = target.view && target.view.enabled ? { ...target.view } : null;
  const offset = resolveStudioBg3dCaptureViewOffset({
    frame,
    viewportWidth: viewport.width,
    viewportHeight: viewport.height,
    baseWindow: previous && previous.fullWidth > 0 && previous.fullHeight > 0
      ? {
          offsetX: previous.offsetX / previous.fullWidth,
          offsetY: previous.offsetY / previous.fullHeight,
          width: previous.width / previous.fullWidth,
          height: previous.height / previous.fullHeight,
        }
      : null,
  });
  if (!offset) return null;
  const lens = displayLens(target);
  const orthoSynced =
    previousOrtho !== null &&
    viewportAspect !== null &&
    Math.abs(previousOrtho.aspect - viewportAspect) > 1e-6 &&
    typeof target.updateProjectionMatrix === "function";
  if (orthoSynced && previousOrtho && viewportAspect !== null) {
    const centerX = (previousOrtho.left + previousOrtho.right) * 0.5;
    const halfWidth = (previousOrtho.top - previousOrtho.bottom) * viewportAspect * 0.5;
    target.left = centerX - halfWidth;
    target.right = centerX + halfWidth;
  }
  target.setViewOffset(
    offset.fullWidth,
    offset.fullHeight,
    offset.offsetX,
    offset.offsetY,
    offset.width,
    offset.height,
  );
  if (previousAspect !== null) {
    target.aspect = viewportAspect ?? previousAspect;
    target.updateProjectionMatrix?.();
  } else if (orthoSynced) {
    target.updateProjectionMatrix?.();
  }
  return restoreOwnedCaptureWindow(target, lens, () => {
    if (orthoSynced && previousOrtho) {
      target.left = previousOrtho.left;
      target.right = previousOrtho.right;
    }
    if (previous) {
      target.setViewOffset?.(
        previous.fullWidth,
        previous.fullHeight,
        previous.offsetX,
        previous.offsetY,
        previous.width,
        previous.height,
      );
    } else {
      target.clearViewOffset?.();
    }
    if (previousAspect !== null) {
      target.aspect = previousAspect;
      target.updateProjectionMatrix?.();
    } else if (orthoSynced) {
      target.updateProjectionMatrix?.();
    }
  });
}
