export type CameraLabMode = "shots" | "angles" | "framing" | "space";
export type CameraMovement = "pan" | "tilt" | "zoom-in" | "zoom-out";
export type CameraSceneKind = "station" | "garden" | "room";
export type CameraSide = "same" | "opposite" | "aligned";
export type CameraShot = "extreme-long" | "long" | "medium" | "close" | "extreme-close";
export type CameraAngle = "eye" | "high" | "bird" | "low" | "worm";

export function cameraClamp(value: number, min: number, max: number): number {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : min;
}

export function normalizeCameraAngle(angle: number): number {
  return Number.isFinite(angle) ? ((Math.round(angle) % 360) + 360) % 360 : 270;
}

export function cameraSide(angle: number): CameraSide {
  const sine = Math.sin(normalizeCameraAngle(angle) * Math.PI / 180);
  if (Math.abs(sine) < 0.03) return "aligned";
  return sine < 0 ? "same" : "opposite";
}

export function cameraPosition(angle: number): { x: number; y: number } {
  const radians = normalizeCameraAngle(angle) * Math.PI / 180;
  return { x: 220 + Math.cos(radians) * 170, y: 150 - Math.sin(radians) * 112 };
}

/** 무대 양쪽 인물을 카메라의 오른쪽 벡터에 투영한다. 축 위에서는 두 인물이 겹친다. */
export function cameraScreenPositions(angle: number): { a: number; b: number } {
  const rightX = -Math.sin(normalizeCameraAngle(angle) * Math.PI / 180);
  return { a: 220 - 88 * rightX, b: 220 + 88 * rightX };
}

/** 타원형 조작판의 비율을 보정해 포인터가 카메라를 놓은 방향과 일치시킨다. */
export function cameraAngleFromPoint(x: number, y: number): number {
  return normalizeCameraAngle(Math.atan2((150 - y) / 112, (x - 220) / 170) * 180 / Math.PI);
}

export const CAMERA_SHOT_BOXES: Readonly<Record<CameraShot, readonly [number, number, number, number]>> = {
  "extreme-long": [-210, -120, 1060, 662.5],
  long: [115, 100, 410, 256.25],
  medium: [202, 140, 236, 147.5],
  close: [261, 150, 118, 73.75],
  "extreme-close": [287, 167, 66, 41.25],
};

export function cameraMovementBox(kind: CameraMovement, progress: number): readonly [number, number, number, number] {
  const t = cameraClamp(progress, 0, 100) / 100;
  if (kind === "pan") return [20 + 230 * t, 130, 300, 187.5];
  if (kind === "tilt") return [170, 10 + 200 * t, 300, 187.5];
  const zoom = kind === "zoom-in" ? t : 1 - t;
  const width = 640 - zoom * 490;
  const height = width * 0.625;
  return [320 - width / 2, 200 - height * 0.45, width, height];
}

export function cameraBoxString(box: readonly [number, number, number, number]): string {
  return box.map((number) => Number(number.toFixed(2))).join(" ");
}

export function cameraObliqueBox(horizon: number): { left: string; right: string; upper: string; lower: string } {
  const depthLeft = 1.4 * Math.cos(35 * Math.PI / 180);
  const depthRight = 1.4 * Math.sin(35 * Math.PI / 180);
  const corner = (y: number, left: number, right: number) => [
    (190 + 25 * left + 355 * right) / (1 + left + right),
    (y + horizon * (left + right)) / (1 + left + right),
  ];
  const top = [190, 145], bottom = [190, 280];
  const leftTop = corner(145, depthLeft, 0), leftBottom = corner(280, depthLeft, 0);
  const rightTop = corner(145, 0, depthRight), rightBottom = corner(280, 0, depthRight);
  const points = (items: readonly number[][]) => items.map((item) => item.join(",")).join(" ");
  return {
    left: points([top, leftTop, leftBottom, bottom]),
    right: points([top, rightTop, rightBottom, bottom]),
    upper: points([top, leftTop, corner(145, depthLeft, depthRight), rightTop]),
    lower: points([bottom, leftBottom, corner(280, depthLeft, depthRight), rightBottom]),
  };
}
