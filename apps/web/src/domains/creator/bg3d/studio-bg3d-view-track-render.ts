import { Color, OrthographicCamera, PerspectiveCamera, Scene, Vector2 } from "three";

import { hasStudioBg3dRenderEffects } from "../contracts/studio-bg3d-render-effects";
import { readStudioBg3dRenderEffects } from "./studio-bg3d-render-effects-registry";
import { renderStudioBg3dStillColor } from "./studio-bg3d-manuscript-ink";
import { studioBg3dDisplayLensDuringCapture } from "./studio-bg3d-capture-frame-view-offset";
import { hideStudioBg3dCaptureHelpers } from "./studio-bg3d-capture-exclusion";
import { placeStudioBg3dViewTrack } from "./studio-bg3d-view-track-geometry";
import { resizeStudioBg3dAuthoredOrthographicFrustum, usesStudioBg3dTrackPixels } from "./studio-bg3d-orthographic-frustum";
import { subscribeStudioBg3dViewportLayoutChange } from "./studio-bg3d-viewport-layout-events";

import type { Camera, Object3D } from "three";
import type { StageActorDetailPreview } from "./studio-bg3d-actor-detail";

import type { StudioBg3dViewPlacement, StudioBg3dViewRect } from "./studio-bg3d-view-track-geometry";

/** View 가 쓰는 렌더러 면. WebGL·WebGPU 렌더러가 함께 갖는 메서드만 요구한다. */
export interface StudioBg3dViewRenderer {
  autoClear: boolean;
  readonly domElement: Pick<HTMLCanvasElement, "getBoundingClientRect"> & Partial<Pick<HTMLCanvasElement, "width" | "height">>;
  readonly isWebGPURenderer?: boolean;
  readonly xr?: { readonly isPresenting: boolean };
  getDrawingBufferSize?(target: Vector2): Vector2;
  getPixelRatio?(): number;
  getRenderTarget?(): unknown;
  setViewport(x: number, y: number, width: number, height: number): void;
  setScissor(x: number, y: number, width: number, height: number): void;
  setScissorTest(enabled: boolean): void;
  getClearColor(target: Color): Color;
  getClearAlpha(): number;
  setClearColor(color: Color, alpha?: number): void;
  clear(color?: boolean, depth?: boolean, stencil?: boolean): void;
  render(scene: Object3D, camera: Camera): void;
}

/** `getBoundingClientRect()` 강제 동기 레이아웃을 프레임/포인터 이동마다 반복하지 않기 위한 캐시. */
export interface StudioBg3dElementRectCache {
  /** 관찰 대상 요소(트랙 또는 캔버스)를 연결하거나 교체한다. */
  observe(
    element: Pick<Element, "getBoundingClientRect"> | null | undefined,
    onResizeObserved?: () => void,
  ): void;
  /** 캐시된 사각형을 반환하며, 더럽거나 미측정이면 지연 측정한다. */
  read(): StudioBg3dViewRect | null;
  /** 이미 측정한 사각형을 외부에서 직접 반영한다. */
  update(rect: StudioBg3dViewRect | null): void;
  /** 다음 read() 에서 다시 재도록 무효화 표시만 남긴다(강제 레이아웃 없음). */
  invalidate(): void;
  /** 등록한 ResizeObserver 와 배치·창 이벤트 리스너를 모두 정리한다. */
  dispose(): void;
}

const PASSIVE_LISTENER: AddEventListenerOptions = { passive: true };
const CAPTURE_PASSIVE_LISTENER: AddEventListenerOptions = { capture: true, passive: true };

/**
 * ResizeObserver 와 passive scroll/resize/pointerdown 무효화로 요소의 사각형을 캐시한다.
 * 테스트 환경처럼 ResizeObserver 가 없으면 안전하게 즉시 측정으로 폴백한다.
 */
export function createStudioBg3dElementRectCache(): StudioBg3dElementRectCache {
  let target: Pick<Element, "getBoundingClientRect"> | null = null;
  let resizeCallback: (() => void) | undefined;
  let cached: StudioBg3dViewRect | null = null;
  let dirty = true;
  let resizeObserver: ResizeObserver | null = null;
  let unsubscribeLayout: (() => void) | undefined;
  let listenersAttached = false;

  const markDirty = () => {
    dirty = true;
  };

  const attachWindowListeners = () => {
    if (listenersAttached || typeof window === "undefined") return;
    window.addEventListener("scroll", markDirty, CAPTURE_PASSIVE_LISTENER);
    window.addEventListener("resize", markDirty, PASSIVE_LISTENER);
    window.addEventListener("pointerdown", markDirty, CAPTURE_PASSIVE_LISTENER);
    listenersAttached = true;
  };

  const detachWindowListeners = () => {
    if (!listenersAttached || typeof window === "undefined") return;
    window.removeEventListener("scroll", markDirty, CAPTURE_PASSIVE_LISTENER);
    window.removeEventListener("resize", markDirty, PASSIVE_LISTENER);
    window.removeEventListener("pointerdown", markDirty, CAPTURE_PASSIVE_LISTENER);
    listenersAttached = false;
  };

  const disconnectObservers = () => {
    resizeObserver?.disconnect();
    resizeObserver = null;
    unsubscribeLayout?.();
    unsubscribeLayout = undefined;
  };

  return {
    observe(element, onResizeObserved) {
      const next = element ?? null;
      if (next === target && onResizeObserved === resizeCallback) return;
      disconnectObservers();
      target = next;
      resizeCallback = onResizeObserved;
      cached = null;
      dirty = true;
      if (!next) {
        detachWindowListeners();
        return;
      }
      attachWindowListeners();
      if (typeof Element === "function" && next instanceof Element) {
        unsubscribeLayout = subscribeStudioBg3dViewportLayoutChange(next, () => {
          dirty = true;
          resizeCallback?.();
        });
      }
      if (typeof ResizeObserver === "function" && typeof Element === "function" && next instanceof Element) {
        resizeObserver = new ResizeObserver(() => {
          dirty = true;
          resizeCallback?.();
        });
        resizeObserver.observe(next);
        if (next.parentElement && next.parentElement !== next) {
          resizeObserver.observe(next.parentElement);
        }
      }
    },
    read() {
      if (!target) return null;
      // ResizeObserver 가 없는 환경에서는 크기 변화를 감지할 수 없으므로 직접 측정으로 안전 폴백한다.
      if (typeof ResizeObserver !== "function") {
        cached = target.getBoundingClientRect();
        dirty = false;
        return cached;
      }
      if (dirty || !cached) {
        cached = target.getBoundingClientRect();
        dirty = false;
      }
      return cached;
    },
    update(rect) {
      cached = rect;
      dirty = rect === null;
    },
    invalidate() {
      dirty = true;
    },
    dispose() {
      disconnectObservers();
      detachWindowListeners();
      target = null;
      resizeCallback = undefined;
      cached = null;
      dirty = true;
    },
  };
}

const scratchColor = new Color();
const bufferSize = new Vector2();

function isOrthographic(camera: Camera): camera is OrthographicCamera & { manual?: boolean } {
  return (camera as OrthographicCamera).isOrthographicCamera === true;
}

/** 트랙을 캔버스 안 어디에 그려야 하는지(캔버스 요소의 사각형 기준). 미리 잰 canvasRect 가 있으면 강제 레이아웃 없이 재사용한다. */
export function placeStudioBg3dViewOnRenderer(
  renderer: StudioBg3dViewRenderer,
  trackRect: StudioBg3dViewRect,
  canvasRect?: StudioBg3dViewRect,
): StudioBg3dViewPlacement {
  const placement = placeStudioBg3dViewTrack(canvasRect ?? renderer.domElement.getBoundingClientRect(), trackRect);
  if (placement.isOffscreen || !renderer.isWebGPURenderer || !renderer.getDrawingBufferSize) return placement;
  // 원고를 다시 열면 CSS와 WebGPU 버퍼가 다른 프레임에 바뀔 수 있다. Three는 가위 영역의 길이만
  // 잘라내므로 시작점까지 버퍼 밖인 경우 길이가 0이어도 명령 전체가 거부된다.
  const size = renderer.getDrawingBufferSize(bufferSize);
  const ratio = renderer.getPixelRatio?.() ?? 1;
  const x = Math.floor(placement.left * ratio), y = Math.floor(placement.bottom * ratio);
  const w = Math.floor(placement.width * ratio), h = Math.floor(placement.height * ratio);
  if (!(size.x > 0 && size.y > 0 && w > 0 && h > 0
    && x < size.x && y < size.y && x + w > 0 && y + h > 0)) {
    return { ...placement, isOffscreen: true };
  }
  return placement;
}

/** 화면은 한 줄만 겹쳐도 그리지만 구도 사진은 주 뷰가 캔버스 전체를 채운 경우에만 복사한다. */
export function canCopyStudioBg3dView(
  renderer: StudioBg3dViewRenderer,
  placement: StudioBg3dViewPlacement,
  canvas: StudioBg3dViewRect,
): boolean {
  if (placement.isOffscreen || renderer.getRenderTarget?.() != null) return false;
  const ratio = renderer.getPixelRatio?.() ?? 1;
  if (!Number.isFinite(ratio) || ratio <= 0) return false;
  const size = renderer.getDrawingBufferSize?.(bufferSize);
  // 주 뷰의 테두리(바깥쪽 CSS 1px)와 확대 배율에 따른 버퍼 반올림(물리 1px)을 구분한다.
  const covers = (start: number, length: number, css: number, source?: number, pixels = source ?? css * ratio) => {
    const tolerance = 1 + 1e-6; // CSS 좌표를 뺀 뒤 배율을 곱하면 1px 경계에 부동소수점 오차가 남는다.
    const first = start * ratio, last = (start + length) * ratio;
    return css > 0 && length > 0 && pixels > 0 && Math.abs(css * ratio - pixels) <= tolerance
      && (source === undefined || (source > 0 && Math.abs(source - pixels) <= 1))
      && first >= -ratio - tolerance && first <= tolerance
      && last >= pixels - tolerance && last <= pixels + ratio + tolerance;
  };
  return covers(placement.left, placement.width, canvas.width, renderer.domElement.width, size?.x)
    && covers(placement.bottom, placement.height, canvas.height, renderer.domElement.height, size?.y);
}

const displayCameras = new WeakMap<object, Camera>();

/** 캡처는 실제 캔버스 픽셀, 트랙은 테두리를 포함한 CSS 크기다. GPU 대기 중에는
 * 촬영용 렌즈를 다시 맞추지 않고 직전 구도의 화면 카메라 한 대를 재사용한다. */
export function syncStudioBg3dViewCamera(camera: Camera, { width, height }: StudioBg3dViewPlacement): Camera {
  const lens = studioBg3dDisplayLensDuringCapture(camera);
  if (lens) {
    let display = displayCameras.get(lens);
    if (!display) {
      const copy = isOrthographic(camera)
        ? new OrthographicCamera().copy(camera, false)
        : new PerspectiveCamera().copy(camera as PerspectiveCamera, false);
      Object.assign(copy, lens);
      copy.updateProjectionMatrix();
      displayCameras.set(lens, copy);
      display = copy;
    }
    return display;
  }
  if (isOrthographic(camera)) {
    if (resizeStudioBg3dAuthoredOrthographicFrustum(camera, { width, height })) {
      // 명시한 월드 높이는 유지하고 현재 트랙의 종횡비만 반영한다.
    } else if (usesStudioBg3dTrackPixels(camera)) {
      if (camera.left !== width / -2 || camera.right !== width / 2
        || camera.top !== height / 2 || camera.bottom !== height / -2) {
        Object.assign(camera, { left: width / -2, right: width / 2, top: height / 2, bottom: height / -2 });
        camera.updateProjectionMatrix();
      }
    } else {
      camera.updateProjectionMatrix();
    }
  } else {
    const perspective = camera as PerspectiveCamera;
    const aspect = width / height;
    if (perspective.aspect !== aspect) {
      perspective.aspect = aspect;
      perspective.updateProjectionMatrix();
    }
  }
  return camera;
}

function applyViewport(renderer: StudioBg3dViewRenderer, { left, bottom, width, height }: StudioBg3dViewPlacement) {
  const previousAutoClear = renderer.autoClear;
  renderer.autoClear = false;
  renderer.setViewport(left, bottom, width, height);
  renderer.setScissor(left, bottom, width, height);
  renderer.setScissorTest(true);
  return previousAutoClear;
}

function finishViewport(renderer: StudioBg3dViewRenderer, previousAutoClear: boolean): void {
  renderer.setScissorTest(false);
  renderer.autoClear = previousAutoClear;
}

// 손에 든 소품만 한 프레임에서 뺀다. 분리한 소품이나 다른 장면의 물체는 건드리지 않는다.
function portraitForeground(scene: Scene, portrait: NonNullable<StageActorDetailPreview["portrait"]>) {
  const objects = portrait.objects.current;
  const actor = objects.get(portrait.actorId);
  if (!actor) return [];
  let parent = actor.parent;
  while (parent && parent !== scene) parent = parent.parent;
  if (!parent) return [];
  return portrait.propIds.flatMap(id => {
    const item = objects.get(id);
    return item?.visible && item.parent === actor ? [item] : [];
  });
}

/** 표시 전용 구도는 원고 삽입 대기 화면으로 재사용하지 않는다. */
export function drawStudioBg3dView(
  renderer: StudioBg3dViewRenderer,
  camera: Camera,
  scene: Object3D,
  placement: StudioBg3dViewPlacement,
  stillInk = false,
  selectionPreview?: (camera: Camera) => Camera | null,
  portrait?: StageActorDetailPreview["portrait"],
): boolean {
  if (placement.isOffscreen) return false;
  const display = syncStudioBg3dViewCamera(camera, placement);
  const live = (stillInk || !!selectionPreview || !!portrait) && display === camera && scene instanceof Scene
    && !scene.overrideMaterial && !renderer.xr?.isPresenting && renderer.getRenderTarget?.() === null;
  const view = live ? selectionPreview?.(camera) ?? display : display;
  if (view.parent !== null && view.parent !== scene) {
    // 공유 씬 직교 카메라는 별도 포털 Scene에 붙어 있어 renderer.render가 월드 행렬을 갱신하지 않는다.
    view.updateWorldMatrix(true, false);
    view.matrixWorldInverse.copy(view.matrixWorld).invert();
  }
  const foreground = live && portrait && view === display ? portraitForeground(scene, portrait) : null;
  const previousAutoClear = applyViewport(renderer, placement);
  let restoreHelpers: (() => void) | undefined;
  try {
    foreground?.forEach(item => { item.visible = false; });
    if (live && view !== display) restoreHelpers = hideStudioBg3dCaptureHelpers(scene, "editor-only");
    // 촬영용 렌즈와 후처리의 깊이·발광 패스에는 표시용 굵기가 넘어가지 않아야 한다.
    if (stillInk && live && !hasStudioBg3dRenderEffects(readStudioBg3dRenderEffects(scene))) {
      const pixels = placement.height * (renderer.getPixelRatio?.() ?? 1);
      renderStudioBg3dStillColor(renderer, scene, view, renderer.isWebGPURenderer ? Math.floor(pixels) : Math.round(pixels));
    } else renderer.render(scene, view);
    return view !== display || Boolean(foreground?.length);
  } finally {
    foreground?.forEach(item => { item.visible = true; });
    restoreHelpers?.();
    finishViewport(renderer, previousAutoClear);
  }
}

/** 트랙 칸만 지운다(숨김·해제 때 마지막 그림이 남지 않게). */
export function clearStudioBg3dView(
  renderer: StudioBg3dViewRenderer,
  _camera: Camera,
  placement: StudioBg3dViewPlacement,
): void {
  if (placement.isOffscreen) return;
  const previousAutoClear = applyViewport(renderer, placement);
  try {
    renderer.getClearColor(scratchColor);
    renderer.setClearColor(scratchColor, renderer.getClearAlpha());
    renderer.clear(true, true);
  } finally {
    finishViewport(renderer, previousAutoClear);
  }
}
