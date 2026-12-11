export interface StudioBg3dAtmosphereSun {
  readonly azimuthDeg: number;
  readonly elevationDeg: number;
}
export const STUDIO_BG3D_ATMOSPHERE_COMPASS_SIZE = 104;
export const STUDIO_BG3D_ATMOSPHERE_COMPASS_CENTER = 52;
export const STUDIO_BG3D_ATMOSPHERE_COMPASS_RADIUS = 38;

/** 중심은 천정(+90°), 중간 원은 수평(0°), 바깥 원은 아래쪽(-90°)이다. */
export function projectStudioBg3dAtmosphereSun(sun: StudioBg3dAtmosphereSun) {
  const azimuth = sun.azimuthDeg * Math.PI / 180;
  const distance = STUDIO_BG3D_ATMOSPHERE_COMPASS_RADIUS * (90 - sun.elevationDeg) / 180;
  return {
    x: STUDIO_BG3D_ATMOSPHERE_COMPASS_CENTER + Math.sin(azimuth) * distance,
    y: STUDIO_BG3D_ATMOSPHERE_COMPASS_CENTER - Math.cos(azimuth) * distance,
  };
}

/** 표시와 같은 좌표계의 역변환이다. 중심에서는 방위각을 유지하고 원 밖은 -90°로 제한한다. */
export function readStudioBg3dAtmosphereCompass(
  point: { readonly x: number; readonly y: number }, previousAzimuth: number,
): StudioBg3dAtmosphereSun | null {
  if (![point.x, point.y, previousAzimuth].every(Number.isFinite)) return null;
  const dx = point.x - STUDIO_BG3D_ATMOSPHERE_COMPASS_CENTER;
  const dy = point.y - STUDIO_BG3D_ATMOSPHERE_COMPASS_CENTER;
  const distance = Math.hypot(dx, dy);
  return {
    azimuthDeg: distance < 1e-9 ? previousAzimuth : (Math.atan2(dx, -dy) * 180 / Math.PI + 360) % 360,
    elevationDeg: 90 - 180 * Math.min(1, distance / STUDIO_BG3D_ATMOSPHERE_COMPASS_RADIUS),
  };
}

/** 입력 왕복의 부동소수 오차와 같은 방향인 0/360°를 변경으로 기록하지 않는다. */
export function studioBg3dAtmosphereSunsEqual(left: StudioBg3dAtmosphereSun, right: StudioBg3dAtmosphereSun): boolean {
  if (Math.abs(left.elevationDeg - right.elevationDeg) > 1e-9) return false;
  if (Math.abs(Math.abs(left.elevationDeg) - 90) < 1e-9) return true;
  const delta = Math.abs(left.azimuthDeg - right.azimuthDeg) % 360;
  return Math.min(delta, 360 - delta) < 1e-9;
}
