import { Color, OrthographicCamera, PerspectiveCamera } from "three";

import { studioBg3dDisplayLensDuringCapture } from "./studio-bg3d-capture-frame-view-offset";
import { placeStudioBg3dViewTrack } from "./studio-bg3d-view-track-geometry";
import { resizeStudioBg3dAuthoredOrthographicFrustum } from "./studio-bg3d-orthographic-frustum";

import type { Camera, Object3D } from "three";

import type { StudioBg3dViewPlacement } from "./studio-bg3d-view-track-geometry";

/** View 가 쓰는 렌더러 면. WebGL·WebGPU 렌더러가 함께 갖는 메서드만 요구한다. */
export interface StudioBg3dViewRenderer {
  autoClear: boolean;
  readonly domElement: Pick<HTMLCanvasElement, "getBoundingClientRect">;
  setViewport(x: number, y: number, width: number, height: number): void;
  setScissor(x: number, y: number, width: number, height: number): void;
  setScissorTest(enabled: boolean): void;
  getClearColor(target: Color): Color;
  getClearAlpha(): number;
  setClearColor(color: Color, alpha?: number): void;
  clear(color?: boolean, depth?: boolean, stencil?: boolean): void;
  render(scene: Object3D, camera: Camera): void;
}

const scratchColor = new Color();

function isOrthographic(camera: Camera): camera is OrthographicCamera & { manual?: boolean } {
  return (camera as OrthographicCamera).isOrthographicCamera === true;
}

/** 트랙을 캔버스 안 어디에 그려야 하는지(캔버스 요소의 지금 사각형 기준). */
export function placeStudioBg3dViewOnRenderer(
  renderer: StudioBg3dViewRenderer,
  trackRect: DOMRect,
): StudioBg3dViewPlacement {
  return placeStudioBg3dViewTrack(renderer.domElement.getBoundingClientRect(), trackRect);
}

const displayCameras = new WeakMap<object, Camera>();

/** 캡처는 실제 캔버스 픽셀, 트랙은 테두리를 포함한 CSS 크기다. GPU 대기 중에는
 * 촬영용 렌즈를 다시 맞추지 않고 직전 구도의 화면 카메라 한 대를 재사용한다. */
function trackCamera(camera: Camera, { width, height }: StudioBg3dViewPlacement): Camera {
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
    } else if (!camera.manual) {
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

/** 트랙 칸 하나에 장면을 그린다. 호출자가 화면 밖이 아님을 이미 확인했다. */
export function drawStudioBg3dView(
  renderer: StudioBg3dViewRenderer,
  camera: Camera,
  scene: Object3D,
  placement: StudioBg3dViewPlacement,
): void {
  const display = trackCamera(camera, placement);
  const previousAutoClear = applyViewport(renderer, placement);
  renderer.render(scene, display);
  finishViewport(renderer, previousAutoClear);
}

/** 트랙 칸만 지운다(숨김·해제 때 마지막 그림이 남지 않게). */
export function clearStudioBg3dView(
  renderer: StudioBg3dViewRenderer,
  _camera: Camera,
  placement: StudioBg3dViewPlacement,
): void {
  const previousAutoClear = applyViewport(renderer, placement);
  renderer.getClearColor(scratchColor);
  renderer.setClearColor(scratchColor, renderer.getClearAlpha());
  renderer.clear(true, true);
  finishViewport(renderer, previousAutoClear);
}
