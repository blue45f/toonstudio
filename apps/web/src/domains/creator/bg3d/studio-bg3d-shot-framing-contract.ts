/** 기존 복구 계획은 필드 누락을 유지하고, 새 계획은 컷별 안전 프레임을 명시한다. */
export const STUDIO_STAGE_SHOT_FRAMING_PROFILE = "stage-camera-per-shot";
/** 고정 캔버스에서 화면 맞춤 구도도 찍을 때만 바깥 영역의 비율을 별도로 동결한다. */
export const STUDIO_STAGE_AUTO_FRAMING_PROFILE = "stage-camera-auto-frame";
export const STUDIO_BG3D_SHOT_FRAMING_PROFILE = "safe-frame-per-shot-v1";
export type StudioBg3dShotFramingProfile = typeof STUDIO_BG3D_SHOT_FRAMING_PROFILE
  | typeof STUDIO_STAGE_SHOT_FRAMING_PROFILE | typeof STUDIO_STAGE_AUTO_FRAMING_PROFILE;

export function isStudioBg3dShotFramingProfile(value: unknown): value is StudioBg3dShotFramingProfile {
  return value === STUDIO_BG3D_SHOT_FRAMING_PROFILE || value === STUDIO_STAGE_SHOT_FRAMING_PROFILE
    || value === STUDIO_STAGE_AUTO_FRAMING_PROFILE;
}

export interface StudioBg3dShotFramingOwner {
  readonly framingProfileId?: StudioBg3dShotFramingProfile;
  readonly exportAspectRatio?: number;
}
export interface StudioBg3dShotFramingCapture {
  readonly exportAspectRatio?: number | null;
}

export function isStudioBg3dFrozenShotAspect(value: unknown): value is number | null {
  return value === null || (typeof value === "number" && Number.isFinite(value) && value > 0 && value <= 32);
}

export function hasValidStudioBg3dShotFraming(owner: StudioBg3dShotFramingOwner, capture: StudioBg3dShotFramingCapture): boolean {
  if (owner.framingProfileId === STUDIO_STAGE_AUTO_FRAMING_PROFILE
    && (owner.exportAspectRatio == null || !isStudioBg3dFrozenShotAspect(owner.exportAspectRatio))) return false;
  const hasAspect = Object.prototype.hasOwnProperty.call(capture, "exportAspectRatio");
  return owner.framingProfileId === undefined ? !hasAspect
    : isStudioBg3dShotFramingProfile(owner.framingProfileId) && hasAspect && isStudioBg3dFrozenShotAspect(capture.exportAspectRatio);
}

export function resolveStudioBg3dFrozenShotAspect(owner: StudioBg3dShotFramingOwner, capture: StudioBg3dShotFramingCapture): number | null | undefined {
  if (owner.framingProfileId === STUDIO_STAGE_AUTO_FRAMING_PROFILE) return capture.exportAspectRatio ?? owner.exportAspectRatio;
  return isStudioBg3dShotFramingProfile(owner.framingProfileId) ? capture.exportAspectRatio : owner.exportAspectRatio;
}

export function copyStudioBg3dShotAspect(capture: StudioBg3dShotFramingCapture): StudioBg3dShotFramingCapture {
  return capture.exportAspectRatio === undefined ? {} : { exportAspectRatio: capture.exportAspectRatio };
}

export function freezeStudioBg3dShotFramingOwner<T extends StudioBg3dShotFramingOwner>(owner: T, derivedAspects: ReadonlySet<number>): T | null {
  if (owner.framingProfileId !== undefined || owner.exportAspectRatio !== undefined) return owner;
  if (derivedAspects.size > 1) return null;
  const aspect = derivedAspects.values().next().value;
  return aspect === undefined ? owner : { ...owner, exportAspectRatio: aspect };
}
