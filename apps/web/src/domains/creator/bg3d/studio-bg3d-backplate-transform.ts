import type { StudioBg3dBackplateSettings } from "../contracts/studio-bg3d-scenery-settings";

export interface StudioBg3dBackplateFrame {
  readonly width: number;
  readonly height: number;
  readonly view?: { readonly enabled: boolean; readonly fullWidth: number; readonly fullHeight: number;
    readonly offsetX: number; readonly offsetY: number; readonly width: number; readonly height: number } | null;
}

/** 입력은 아래가 0인 화면 UV다. 타일·출력 crop을 먼저 전체 프레임 좌표로 되돌린다. */
export function studioBg3dBackplateUv(settings: StudioBg3dBackplateSettings, frame: StudioBg3dBackplateFrame,
  u: number, v: number): readonly [number, number] {
  const view = frame.view?.enabled ? frame.view : null;
  const width = view?.fullWidth ?? frame.width, height = view?.fullHeight ?? frame.height;
  if (![width, height, settings.asset.width, settings.asset.height, settings.scale].every((value) => Number.isFinite(value) && value > 0)
    || (view && ![view.offsetX, view.offsetY, view.width, view.height].every(Number.isFinite))) throw new TypeError("배경 이미지의 화면 좌표를 계산하지 못했어요.");
  const fullU = view ? (view.offsetX + u * view.width) / width : u;
  const fullV = view ? 1 - (view.offsetY + (1 - v) * view.height) / height : v;
  const aspect = width / height, imageAspect = settings.asset.width / settings.asset.height;
  const fittedHeight = Math.min(1, aspect / imageAspect) * settings.scale;
  const x = (fullU - 0.5 - settings.offsetX) * aspect, y = fullV - 0.5 - settings.offsetY;
  const angle = settings.rotationDegrees * Math.PI / 180;
  const localX = Math.cos(angle) * x + Math.sin(angle) * y;
  const localY = -Math.sin(angle) * x + Math.cos(angle) * y;
  const imageU = 0.5 + localX / (fittedHeight * imageAspect) * (settings.flipX ? -1 : 1);
  const imageV = 0.5 + localY / fittedHeight * (settings.flipY ? -1 : 1);
  // 1px 단색 테두리까지 함께 샘플링한다. 이미지 바깥을 가장자리 픽셀로 늘이지 않는다.
  return [(1 + imageU * settings.asset.width) / (settings.asset.width + 2),
    (1 + imageV * settings.asset.height) / (settings.asset.height + 2)];
}

export function studioBg3dBackplateMatrix(settings: StudioBg3dBackplateSettings, frame: StudioBg3dBackplateFrame): readonly [number, number, number, number, number, number, number, number, number] {
  const origin = studioBg3dBackplateUv(settings, frame, 0, 0);
  const x = studioBg3dBackplateUv(settings, frame, 1, 0), y = studioBg3dBackplateUv(settings, frame, 0, 1);
  return [x[0] - origin[0], y[0] - origin[0], origin[0], x[1] - origin[1], y[1] - origin[1], origin[1], 0, 0, 1];
}
