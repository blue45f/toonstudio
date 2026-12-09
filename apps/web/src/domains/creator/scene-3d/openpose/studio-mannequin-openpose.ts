import type { StudioMannequinVec3 } from "../studio-mannequin-model";

/** COCO 18 순서. 좌우는 인물의 해부학적 좌우이며 화면 좌우와 다를 수 있다. */
export const STUDIO_OPENPOSE_JOINTS = [
  "nose", "neck", "rightShoulder", "rightElbow", "rightWrist",
  "leftShoulder", "leftElbow", "leftWrist", "rightHip", "rightKnee", "rightAnkle",
  "leftHip", "leftKnee", "leftAnkle", "rightEye", "leftEye", "rightEar", "leftEar",
] as const;
export type StudioOpenPoseJoint = (typeof STUDIO_OPENPOSE_JOINTS)[number];
export type StudioOpenPosePoint = readonly [number, number, number, number];
export interface StudioOpenPoseSnapshot {
  readonly width: number;
  readonly height: number;
  readonly people: readonly (readonly StudioOpenPosePoint[])[];
}
export const STUDIO_OPENPOSE_COLORS: readonly (readonly [number, number, number])[] = [
  [255, 0, 0], [255, 85, 0], [255, 170, 0], [255, 255, 0], [170, 255, 0], [85, 255, 0],
  [0, 255, 0], [0, 255, 85], [0, 255, 170], [0, 255, 255], [0, 170, 255], [0, 85, 255],
  [0, 0, 255], [85, 0, 255], [170, 0, 255], [255, 0, 255], [255, 0, 170], [255, 0, 85],
];
export const STUDIO_OPENPOSE_LIMBS: readonly (readonly [number, number])[] = [
  [1, 2], [1, 5], [2, 3], [3, 4], [5, 6], [6, 7], [1, 8], [8, 9], [9, 10],
  [1, 11], [11, 12], [12, 13], [1, 0], [0, 14], [14, 16], [0, 15], [15, 17],
];
const CLIP_EPSILON = 1e-7;

/** Three.js 열 우선 view-projection 행렬을 복사해 원근 나눗셈 전 좌표를 만든다. */
export function projectStudioOpenPosePoint(world: StudioMannequinVec3, matrix: readonly number[]): StudioOpenPosePoint {
  if (matrix.length !== 16 || !matrix.every(Number.isFinite) || !world.every(Number.isFinite)) {
    throw new TypeError("Invalid OpenPose projection");
  }
  const [x, y, z] = world;
  const component = (row: number) => (matrix[row] ?? 0) * x + (matrix[row + 4] ?? 0) * y + (matrix[row + 8] ?? 0) * z + (matrix[row + 12] ?? 0);
  return [component(0), component(1), component(2), component(3)];
}

function planeDistances(p: StudioOpenPosePoint): readonly number[] {
  return [p[3] - CLIP_EPSILON, p[3] + p[0], p[3] - p[0], p[3] + p[1], p[3] - p[1], p[3] + p[2], p[3] - p[2]];
}

export function visibleStudioOpenPosePoint(p: StudioOpenPosePoint): boolean {
  return p.every(Number.isFinite) && planeDistances(p).every((d) => d >= 0);
}

/** 카메라 뒤·near/far와 화면 경계에서 선분을 자른다. 점을 가장자리로 밀어 넣지 않는다. */
export function clipStudioOpenPoseLimb(a: StudioOpenPosePoint, b: StudioOpenPosePoint): readonly [StudioOpenPosePoint, StudioOpenPosePoint] | null {
  if (!a.every(Number.isFinite) || !b.every(Number.isFinite)) return null;
  let start = 0;
  let end = 1;
  const aDistances = planeDistances(a);
  const bDistances = planeDistances(b);
  for (let i = 0; i < aDistances.length; i += 1) {
    const da = aDistances[i];
    const db = bDistances[i];
    if (da === undefined || db === undefined || (da < 0 && db < 0)) return null;
    if (da < 0) start = Math.max(start, da / (da - db));
    if (db < 0) end = Math.min(end, da / (da - db));
  }
  if (start > end) return null;
  const lerp = (t: number): StudioOpenPosePoint => [
    a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t, a[3] + (b[3] - a[3]) * t,
  ];
  return [lerp(start), lerp(end)];
}

function pixel(p: StudioOpenPosePoint, width: number, height: number): readonly [number, number] {
  return [(p[0] / p[3] + 1) * (width - 1) / 2, (1 - p[1] / p[3]) * (height - 1) / 2];
}

/** 검은 불투명 배경 위에 COCO 색상 선과 점만 그린다. 인물·가이드·조명은 합성하지 않는다. */
export function renderStudioOpenPoseRgba(snapshot: StudioOpenPoseSnapshot, maxPixels: number): Uint8ClampedArray {
  const { width, height, people } = snapshot;
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1 ||
      !Number.isFinite(maxPixels) || width * height > maxPixels || people.length < 1 || people.length > 2 ||
      people.some((points) => points.length !== 18 || points.some((point) => !point.every(Number.isFinite)))) {
    throw new RangeError("Invalid OpenPose raster dimensions or points");
  }
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let i = 3; i < rgba.length; i += 4) rgba[i] = 255;
  const jointRadius = Math.max(2, Math.min(width, height) / 128);
  const boneRadius = Math.max(1, jointRadius / 2);
  const stroke = (a: readonly [number, number], b: readonly [number, number], radius: number, color: readonly [number, number, number], opacity: number) => {
    const minX = Math.max(0, Math.floor(Math.min(a[0], b[0]) - radius));
    const maxX = Math.min(width - 1, Math.ceil(Math.max(a[0], b[0]) + radius));
    const minY = Math.max(0, Math.floor(Math.min(a[1], b[1]) - radius));
    const maxY = Math.min(height - 1, Math.ceil(Math.max(a[1], b[1]) + radius));
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const lengthSquared = dx * dx + dy * dy;
    // 무한 직선의 반경 띠가 캡슐을 포함하므로 각 행의 좁은 구간만 검사한다.
    // 수평선은 높이가 반경에 제한돼 원래 bbox가 이미 작다. ±1은 부동소수 경계 여유다.
    const narrow = Math.abs(dy) > 1e-7;
    const halfStrip = narrow ? radius * Math.sqrt(lengthSquared) / Math.abs(dy) : 0;
    for (let y = minY; y <= maxY; y += 1) {
      const center = narrow ? a[0] + (y - a[1]) * dx / dy : 0;
      const rowMin = narrow ? Math.max(minX, Math.floor(center - halfStrip) - 1) : minX;
      const rowMax = narrow ? Math.min(maxX, Math.ceil(center + halfStrip) + 1) : maxX;
      for (let x = rowMin; x <= rowMax; x += 1) {
        const t = lengthSquared > 0 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / lengthSquared)) : 0;
        if ((x - a[0] - t * dx) ** 2 + (y - a[1] - t * dy) ** 2 > radius * radius) continue;
        const offset = (y * width + x) * 4;
        rgba[offset] = Math.round(color[0] * opacity);
        rgba[offset + 1] = Math.round(color[1] * opacity);
        rgba[offset + 2] = Math.round(color[2] * opacity);
      }
    }
  };
  for (const points of people) {
    STUDIO_OPENPOSE_LIMBS.forEach(([from, to], index) => {
      const a = points[from];
      const b = points[to];
      const color = STUDIO_OPENPOSE_COLORS[index];
      const clipped = a && b ? clipStudioOpenPoseLimb(a, b) : null;
      if (clipped && color) stroke(pixel(clipped[0], width, height), pixel(clipped[1], width, height), boneRadius, color, 0.6);
    });
    points.forEach((point, index) => {
      const color = STUDIO_OPENPOSE_COLORS[index];
      if (color && visibleStudioOpenPosePoint(point)) {
        const center = pixel(point, width, height);
        stroke(center, center, jointRadius, color, 1);
      }
    });
  }
  return rgba;
}
