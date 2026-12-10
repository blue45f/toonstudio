import { Camera, OrthographicCamera, PerspectiveCamera } from "three";
import type { StudioBg3dRenderEffects } from "../contracts/studio-bg3d-render-effects";
import { StudioBg3dRenderEffectsError } from "./studio-bg3d-render-effects-registry";

export const STUDIO_BG3D_RENDER_EFFECTS_MAX_PIXELS = 4_194_304;

export function studioBg3dEffectFrameHeight(camera: Camera, height: number): number {
  const view = camera instanceof PerspectiveCamera || camera instanceof OrthographicCamera ? camera.view : null;
  return view?.enabled ? height * view.fullHeight / view.height : height;
}
/** 얇은 렌즈의 CoC 반지름. 실제 view camera의 초점거리·센서 높이를 사용한다. */
export function resolveStudioBg3dDofOptics(camera: Camera, settings: StudioBg3dRenderEffects["dof"], height: number) {
  if (!(camera instanceof PerspectiveCamera)) throw new StudioBg3dRenderEffectsError("아웃포커싱은 원근 카메라에서 지원해요. 정투영에서는 심도를 꺼 주세요.");
  const focal = camera.getFocalLength(), sensorHeight = camera.getFilmHeight(), focusMm = settings.focusDistance * 1000;
  const frameHeight = studioBg3dEffectFrameHeight(camera, height);
  if (!Number.isFinite(focal) || !Number.isFinite(sensorHeight) || sensorHeight <= 0 || focal <= 0 || focusMm <= focal
    || !Number.isFinite(camera.near) || !Number.isFinite(camera.far) || camera.near <= 0 || camera.far <= camera.near || !Number.isFinite(frameHeight) || frameHeight <= 0
    || !Number.isFinite(camera.zoom) || camera.zoom <= 0) {
    throw new StudioBg3dRenderEffectsError("초점 위치와 실제 카메라 렌즈·클립 범위를 확인해 주세요.");
  }
  return { near: camera.near, far: camera.far, focusDistance: settings.focusDistance,
    radiusCoefficient: focal * focal * frameHeight * camera.zoom / (2 * settings.fStop * (focusMm - focal) * sensorHeight),
    maxRadius: settings.maxBlurPx * frameHeight / 1080 };
}

export function studioBg3dDofRadiusAtDistance(distance: number, optics: ReturnType<typeof resolveStudioBg3dDofOptics>): number {
  if (!Number.isFinite(distance) || distance <= 0) throw new TypeError("심도 거리는 양수여야 해요.");
  return Math.min(optics.maxRadius, optics.radiusCoefficient * Math.abs(distance - optics.focusDistance) / distance);
}
