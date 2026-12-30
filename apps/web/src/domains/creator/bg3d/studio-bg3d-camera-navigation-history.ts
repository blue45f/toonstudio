import type { StudioBg3dCameraSettings } from "./studio-bg3d-scene-document";

export const STUDIO_BG3D_CAMERA_HISTORY_CAPACITY = 64;

export function copyStudioBg3dNavigationView(view: StudioBg3dCameraSettings): StudioBg3dCameraSettings {
  return Object.freeze({ ...view, position: Object.freeze([...view.position] as const), target: Object.freeze([...view.target] as const),
    ...(view.up ? { up: Object.freeze([...view.up] as const) } : {}), ...(view.lensShift ? { lensShift: Object.freeze([...view.lensShift] as const) } : {}) });
}

/** 복원 중 카메라의 일부 좌표만 들어온 프레임은 이력에서 제외한다. */
function hasNavigationFrame(view: Partial<StudioBg3dCameraSettings>): view is StudioBg3dCameraSettings {
  return typeof view?.fovDegrees === "number" && Array.isArray(view.position) && view.position.length === 3
    && Array.isArray(view.target) && view.target.length === 3
    && (view.up === undefined || (Array.isArray(view.up) && view.up.length === 3))
    && (view.lensShift === undefined || (Array.isArray(view.lensShift) && view.lensShift.length === 2));
}

/** 점근적으로 감속하는 OrbitControls의 저장 값은 명시적인 허용 오차로 비교한다. */
export function sameStudioBg3dNavigationView(
  a: Partial<StudioBg3dCameraSettings>, b: Partial<StudioBg3dCameraSettings>, epsilon = 1e-6,
): boolean {
  if (!hasNavigationFrame(a) || !hasNavigationFrame(b)) return false;
  const near = (x: number, y: number) => Number.isFinite(x) && Number.isFinite(y) && Math.abs(x - y) <= epsilon;
  const tuple = (x: readonly number[], y: readonly number[]) => x.length === y.length && x.every((value, i) => near(value, y[i]));
  return (a.projection ?? "perspective") === (b.projection ?? "perspective") && tuple(a.position, b.position) && tuple(a.target, b.target)
    && (a.twoPointLocked ?? false) === (b.twoPointLocked ?? false)
    && tuple(a.up ?? [0, 1, 0], b.up ?? [0, 1, 0]) && tuple(a.lensShift ?? [0, 0], b.lensShift ?? [0, 0])
    && near(a.zoom ?? 1, b.zoom ?? 1) && near(a.fovDegrees, b.fovDegrees) && near(a.nearClip ?? 0.1, b.nearClip ?? 0.1)
    && (a.projection !== "orthographic" || near(a.orthographicHeight ?? 10, b.orthographicHeight ?? 10));
}

/**
 * 아무도 움직이지 않은 화면인지 본다. OrbitControls는 멈춰 있어도 프레임마다 좌표를 다시 계산해 끝자리가 바뀌고,
 * 오래 두면 조금씩 쌓인다. 위치와 시선만 그 오차(10억분의 1m)를 허용하고, 렌즈처럼 다시 계산하지 않는 값은 그대로여야 한다.
 */
export function isStillStudioBg3dNavigationView(a: StudioBg3dCameraSettings, b: StudioBg3dCameraSettings): boolean {
  return sameStudioBg3dNavigationView(a, b, 1e-9)
    && sameStudioBg3dNavigationView(a, { ...b, position: a.position, target: a.target }, 0);
}

/** 다른 요소만 고쳐 원고·원본 컷을 다시 저장할 때 가만히 있던 궤도 카메라의 반올림 오차를 누적시키지 않는다. */
export function studioBg3dCameraForSave(
  stored: StudioBg3dCameraSettings, live: StudioBg3dCameraSettings | null | undefined,
): StudioBg3dCameraSettings {
  return !live || isStillStudioBg3dNavigationView(live, stored) ? stored : live;
}

export function isFiniteStudioBg3dNavigationView(view: StudioBg3dCameraSettings): boolean {
  if (!hasNavigationFrame(view)) return false;
  return [...view.position, ...view.target, ...(view.up ?? []), ...(view.lensShift ?? []), view.zoom ?? 1, view.fovDegrees,
    view.nearClip ?? 0.1, view.orthographicHeight ?? 10].every(Number.isFinite)
    && view.position.every(value => Math.abs(value) <= 10_000) && view.target.every(value => Math.abs(value) <= 10_000)
    && (view.twoPointLocked === undefined || typeof view.twoPointLocked === "boolean")
    && (view.zoom ?? 1) > 0 && view.fovDegrees > 0 && view.fovDegrees < 180
    && Math.hypot(...view.position.map((value, i) => value - view.target[i])) >= 0.01;
}

/** 카메라 이력은 현재 편집 세션에만 두고 문서 실행 취소의 기존 계약을 유지한다. */
export class StudioBg3dCameraNavigationHistory {
  private views: StudioBg3dCameraSettings[] = [];
  private cursor = -1;
  get count(): number { return this.views.length; }
  get index(): number { return this.cursor; }
  get current(): StudioBg3dCameraSettings | null { return this.views[this.cursor] ?? null; }
  get canBack(): boolean { return this.cursor > 0; }
  get canForward(): boolean { return this.cursor >= 0 && this.cursor < this.views.length - 1; }
  clear(): void { this.views = []; this.cursor = -1; }
  read(index: number): StudioBg3dCameraSettings | null { return this.views[index] ?? null; }
  record(view: StudioBg3dCameraSettings): boolean {
    if (!isFiniteStudioBg3dNavigationView(view) || (this.current && sameStudioBg3dNavigationView(this.current, view))) return false;
    this.views = [...this.views.slice(0, this.cursor + 1), copyStudioBg3dNavigationView(view)].slice(-STUDIO_BG3D_CAMERA_HISTORY_CAPACITY);
    this.cursor = this.views.length - 1; return true;
  }
  acknowledge(index: number, actual: StudioBg3dCameraSettings): boolean {
    const target = this.read(index);
    if (!target || !sameStudioBg3dNavigationView(target, actual)) return false;
    this.views[index] = copyStudioBg3dNavigationView(actual); this.cursor = index; return true;
  }
}
