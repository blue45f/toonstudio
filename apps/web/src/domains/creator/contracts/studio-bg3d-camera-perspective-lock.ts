import type { StudioBg3dCameraSettings, StudioBg3dShotCameraOverride } from "../bg3d/studio-bg3d-scene-document-types";

/** 부재는 기존 카메라 계약이다. 새 컷의 명시적 false와 구분한다. */
export function readStudioBg3dPerspectiveLockField(value: Readonly<Record<string, unknown>>): { readonly twoPointLocked?: boolean } {
  const descriptor = Object.getOwnPropertyDescriptor(value, "twoPointLocked");
  if (!descriptor) return {};
  if (!Object.hasOwn(descriptor, "value") || typeof descriptor.value !== "boolean") throw new TypeError("2점 투시 잠금은 켜기 또는 끄기로 저장해 주세요.");
  return { twoPointLocked: descriptor.value };
}

/** 실제 Orbit에 넘길 완전한 카메라는 이미 수평이고 세계 Y축을 위로 삼아야 한다. */
export function isStudioBg3dPerspectiveLockViewValid(view: StudioBg3dCameraSettings): boolean {
  if (view.twoPointLocked !== undefined && typeof view.twoPointLocked !== "boolean") return false;
  if (!view.twoPointLocked) return true;
  const up = view.up ?? [0, 1, 0];
  return view.projection !== "orthographic" && Math.abs(view.position[1] - view.target[1]) <= 1e-6
    && Math.hypot(view.position[0] - view.target[0], view.position[2] - view.target[2]) >= 0.01
    && Math.abs(up[0]) <= 1e-6 && Math.abs(up[1] - 1) <= 1e-6 && Math.abs(up[2]) <= 1e-6;
}

/** 명시적 카메라 편집에서 잠금을 지킨다. 저장 파서는 이 수정을 대신 수행하지 않는다. */
export function constrainStudioBg3dPerspectiveCameraForEdit(view: StudioBg3dCameraSettings): StudioBg3dCameraSettings {
  if (!view.twoPointLocked) return view;
  if (view.projection === "orthographic") return { ...view, twoPointLocked: false };
  return {
    ...view,
    target: Math.abs(view.position[1] - view.target[1]) <= 1e-6
      ? view.target : [view.target[0], view.position[1], view.target[2]],
    up: [0, 1, 0],
  };
}

/** 부분 컷의 누락 값은 상속하지만 명시한 값끼리 모순되는 잠금은 저장하지 않는다. */
export function assertStudioBg3dPerspectiveLockOverride(view: StudioBg3dShotCameraOverride): void {
  if (!view.twoPointLocked) return;
  const up = view.up ?? [0, 1, 0];
  if (view.projection === "orthographic" || up.some((value, i) => Math.abs(value - (i === 1 ? 1 : 0)) > 1e-6)
    || (view.position && view.target && !isStudioBg3dPerspectiveLockViewValid({ ...view, position: view.position, target: view.target, fovDegrees: view.fovDegrees ?? 50 }))) {
    throw new TypeError("2점 투시 컷은 수평 원근 카메라로 저장해 주세요.");
  }
}
