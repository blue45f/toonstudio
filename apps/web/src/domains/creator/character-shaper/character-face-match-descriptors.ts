/**
 * 얼굴 파츠 추천(G05) — 2D 얼굴 표식점 → 기하 기술자.
 *
 * 입력은 화면 좌표(픽셀, y 아래쪽) 표식점이다. 출처는 세 가지이고 모두 같은 함수를 지난다.
 *  - 사진 · 그림에서 MediaPipe FaceLandmarker 가 찾은 478점(`faceMatchKeypointsFromLandmarks`)
 *  - 검출이 안 되거나 불확실할 때 사용자가 찍은 6점(두 눈 중심 · 코끝 · 두 입꼬리 · 턱끝)
 *  - 카탈로그 색인: 자체 중립 두상에 프리셋을 적용해 정면 직교 투영한 점(`character-face-match-index-build.ts`)
 *
 * 기술자는 두 눈 중심을 잇는 선을 가로축으로 세우고 눈 사이 거리(IOD)로 나눈 좌표에서 잰다. 그래서 크기 · 위치 ·
 * 화면 안 회전과 좌우 반전에 영향받지 않는다. 눈은 두 눈의 평균, 안쪽 · 바깥 눈꼬리는 정중선까지의 거리로 가른다.
 * 신원은 다루지 않는다. 값은 얼굴형 · 눈 · 코 · 입 프리셋을 고르는 데 필요한 비율과 각도뿐이다.
 */

export interface FaceMatchPoint {
  readonly x: number;
  readonly y: number;
}

export interface FaceMatchEyeKeypoints {
  readonly center: FaceMatchPoint;
  /** 두 눈꼬리(순서 무관). 안쪽 · 바깥은 정중선 거리로 가른다. */
  readonly corners?: readonly [FaceMatchPoint, FaceMatchPoint];
  readonly upper?: FaceMatchPoint;
  readonly lower?: FaceMatchPoint;
}

export type FaceMatchSegment = readonly [FaceMatchPoint, FaceMatchPoint];

export interface FaceMatchKeypoints {
  readonly eyes: readonly [FaceMatchEyeKeypoints, FaceMatchEyeKeypoints];
  readonly noseTip: FaceMatchPoint;
  /** 두 콧방울(순서 무관). */
  readonly noseWings?: readonly [FaceMatchPoint, FaceMatchPoint];
  readonly mouthCorners: readonly [FaceMatchPoint, FaceMatchPoint];
  /** 윗입술 위 끝 · 아랫입술 아래 끝(정중선). */
  readonly lipTop?: FaceMatchPoint;
  readonly lipBottom?: FaceMatchPoint;
  /** 입 안쪽 경계(입 벌림 판단용). */
  readonly lipInnerTop?: FaceMatchPoint;
  readonly lipInnerBottom?: FaceMatchPoint;
  readonly chin: FaceMatchPoint;
  /** 얼굴 윤곽의 선분들(닫힌 다각형 또는 삼각형 변). 가로 주사선으로 폭을 잰다. */
  readonly contour?: readonly FaceMatchSegment[];
}

export type FaceMatchCategory = "face-shape" | "eyes" | "nose" | "mouth";

export const FACE_MATCH_CATEGORIES: readonly FaceMatchCategory[] = Object.freeze(["face-shape", "eyes", "nose", "mouth"]);

export const FACE_MATCH_CATEGORY_LABELS: Readonly<Record<FaceMatchCategory, string>> = Object.freeze({
  "face-shape": "얼굴형",
  eyes: "눈",
  nose: "코",
  mouth: "입",
});

export type FaceMatchDescriptorId =
  | "faceWidth"
  | "jawMid"
  | "jawLower"
  | "chinAngle"
  | "aspect"
  | "lowerFace"
  | "eyeAspect"
  | "eyeTilt"
  | "eyeSize"
  | "eyeSpacing"
  | "noseLength"
  | "noseWidth"
  | "mouthWidth"
  | "lipRatio";

export interface FaceMatchDescriptorMeta {
  readonly category: FaceMatchCategory;
  /** 근거 문구에 쓰는 이름(예: "눈꼬리"). */
  readonly label: string;
  /** deg 는 평균과의 차이를 도(°)로, ratio 는 평균 대비 백분율로 보여 준다. */
  readonly unit: "deg" | "ratio";
  /** 범주 안 가중치. */
  readonly weight: number;
  /** 카탈로그 안에서 이보다 덜 변하면 그 범주의 순위에 쓰지 않는다(구분력 없음). */
  readonly minSpread: number;
}

export const FACE_MATCH_DESCRIPTORS: Readonly<Record<FaceMatchDescriptorId, FaceMatchDescriptorMeta>> = Object.freeze({
  faceWidth: { category: "face-shape", label: "광대 폭", unit: "ratio", weight: 0.75, minSpread: 0.004 },
  jawMid: { category: "face-shape", label: "입 높이 턱 폭", unit: "ratio", weight: 1, minSpread: 0.004 },
  jawLower: { category: "face-shape", label: "아래턱 폭", unit: "ratio", weight: 1, minSpread: 0.004 },
  chinAngle: { category: "face-shape", label: "턱 각", unit: "deg", weight: 0.75, minSpread: 0.3 },
  aspect: { category: "face-shape", label: "얼굴 세로 비", unit: "ratio", weight: 1, minSpread: 0.004 },
  lowerFace: { category: "face-shape", label: "눈~턱 길이", unit: "ratio", weight: 1, minSpread: 0.004 },
  eyeAspect: { category: "eyes", label: "눈 세로 비", unit: "ratio", weight: 1, minSpread: 0.004 },
  eyeTilt: { category: "eyes", label: "눈꼬리", unit: "deg", weight: 1, minSpread: 0.3 },
  eyeSize: { category: "eyes", label: "눈 크기", unit: "ratio", weight: 1, minSpread: 0.004 },
  eyeSpacing: { category: "eyes", label: "눈 사이 간격", unit: "ratio", weight: 1, minSpread: 0.004 },
  noseLength: { category: "nose", label: "코 길이", unit: "ratio", weight: 1, minSpread: 0.004 },
  noseWidth: { category: "nose", label: "코 너비", unit: "ratio", weight: 1, minSpread: 0.004 },
  mouthWidth: { category: "mouth", label: "입 너비", unit: "ratio", weight: 1, minSpread: 0.004 },
  lipRatio: { category: "mouth", label: "입술 두께", unit: "ratio", weight: 1, minSpread: 0.004 },
});

export const FACE_MATCH_DESCRIPTOR_IDS = Object.freeze(Object.keys(FACE_MATCH_DESCRIPTORS) as FaceMatchDescriptorId[]);

export type FaceMatchDescriptorValues = Readonly<Partial<Record<FaceMatchDescriptorId, number>>>;

export function faceMatchDescriptorsOf(category: FaceMatchCategory): readonly FaceMatchDescriptorId[] {
  return FACE_MATCH_DESCRIPTOR_IDS.filter((id) => FACE_MATCH_DESCRIPTORS[id].category === category);
}

/** 윤곽 폭을 재는 높이(눈 선 0 → 턱끝 1). */
export const FACE_MATCH_JAW_HEIGHTS = Object.freeze({ upper: 0.3, mid: 0.6, lower: 0.85 });

/** 추출기 버전. 식이 바뀌면 올리고 색인을 다시 만든다(색인 시험이 어긋남을 잡는다). */
export const FACE_MATCH_EXTRACTOR_VERSION = 1;

/** 눈 사이 거리가 이보다 작으면(픽셀) 기술자를 내지 않는다. */
const MIN_IOD = 1e-6;

export interface FaceMatchFrame {
  readonly origin: FaceMatchPoint;
  readonly axisX: FaceMatchPoint;
  readonly axisY: FaceMatchPoint;
  /** 원래 좌표 단위의 눈 사이 거리. */
  readonly iod: number;
}

/** 두 눈 중심을 가로축으로, 턱이 +y 쪽이 되게 세운 정규화 좌표계. 눈이 겹치면 null. */
export function faceMatchFrame(keypoints: FaceMatchKeypoints): FaceMatchFrame | null {
  const [a, b] = keypoints.eyes;
  const dx = b.center.x - a.center.x;
  const dy = b.center.y - a.center.y;
  const iod = Math.hypot(dx, dy);
  if (!Number.isFinite(iod) || iod < MIN_IOD) return null;
  const origin = { x: (a.center.x + b.center.x) / 2, y: (a.center.y + b.center.y) / 2 };
  const axisX = { x: dx / iod, y: dy / iod };
  let axisY = { x: -axisX.y, y: axisX.x };
  const chinDot = (keypoints.chin.x - origin.x) * axisY.x + (keypoints.chin.y - origin.y) * axisY.y;
  if (chinDot < 0) axisY = { x: -axisY.x, y: -axisY.y };
  return { origin, axisX, axisY, iod };
}

export function toFaceMatchFrame(frame: FaceMatchFrame, point: FaceMatchPoint): FaceMatchPoint {
  const rx = point.x - frame.origin.x;
  const ry = point.y - frame.origin.y;
  return {
    x: (rx * frame.axisX.x + ry * frame.axisX.y) / frame.iod,
    y: (rx * frame.axisY.x + ry * frame.axisY.y) / frame.iod,
  };
}

function distance(a: FaceMatchPoint, b: FaceMatchPoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** 가로선 y 와 선분들의 교점 x 범위. 교점이 둘 미만이면 null. */
export function faceMatchScanline(segments: readonly FaceMatchSegment[], y: number): { readonly min: number; readonly max: number } | null {
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  let hits = 0;
  for (const [a, b] of segments) {
    if (a.y === b.y) continue;
    const low = Math.min(a.y, b.y);
    const high = Math.max(a.y, b.y);
    if (y < low || y > high) continue;
    const x = a.x + ((y - a.y) * (b.x - a.x)) / (b.y - a.y);
    min = Math.min(min, x);
    max = Math.max(max, x);
    hits += 1;
  }
  return hits >= 2 && max > min ? { min, max } : null;
}

function angleBetweenDeg(ax: number, ay: number, bx: number, by: number): number {
  const dot = ax * bx + ay * by;
  const cross = ax * by - ay * bx;
  return (Math.abs(Math.atan2(cross, dot)) * 180) / Math.PI;
}

interface EyeMeasure {
  readonly aspect: number;
  readonly tiltDeg: number;
  readonly width: number;
}

function measureEye(eye: FaceMatchEyeKeypoints, frame: FaceMatchFrame): EyeMeasure | null {
  if (!eye.corners || !eye.upper || !eye.lower) return null;
  const first = toFaceMatchFrame(frame, eye.corners[0]);
  const second = toFaceMatchFrame(frame, eye.corners[1]);
  const [inner, outer] = Math.abs(first.x) <= Math.abs(second.x) ? [first, second] : [second, first];
  const width = distance(inner, outer);
  if (width < 1e-6) return null;
  const height = distance(toFaceMatchFrame(frame, eye.upper), toFaceMatchFrame(frame, eye.lower));
  // y 가 아래로 자라므로 바깥 꼬리가 위(작은 y)에 있으면 +.
  const tiltDeg = (Math.atan2(inner.y - outer.y, Math.abs(outer.x - inner.x)) * 180) / Math.PI;
  return { aspect: height / width, tiltDeg, width };
}

function finite(values: Partial<Record<FaceMatchDescriptorId, number>>): FaceMatchDescriptorValues {
  const out: Partial<Record<FaceMatchDescriptorId, number>> = {};
  for (const id of FACE_MATCH_DESCRIPTOR_IDS) {
    const value = values[id];
    if (typeof value === "number" && Number.isFinite(value)) out[id] = value;
  }
  return Object.freeze(out);
}

/**
 * 표식점 → 기술자. 표식점이 모자란 항목은 빠진다(수동 6점이면 눈~턱 길이 · 눈 사이 간격 · 코 길이 · 입 너비만 나온다).
 * 눈이 겹치는 등 좌표계를 세울 수 없으면 null.
 */
export function extractFaceMatchDescriptors(keypoints: FaceMatchKeypoints): FaceMatchDescriptorValues | null {
  const frame = faceMatchFrame(keypoints);
  if (!frame) return null;
  const at = (point: FaceMatchPoint) => toFaceMatchFrame(frame, point);
  const chin = at(keypoints.chin);
  const values: Partial<Record<FaceMatchDescriptorId, number>> = {};
  if (chin.y <= 0) return null;
  values.lowerFace = chin.y;
  values.eyeSpacing = 1 / chin.y;
  values.noseLength = at(keypoints.noseTip).y;
  values.mouthWidth = distance(at(keypoints.mouthCorners[0]), at(keypoints.mouthCorners[1]));
  if (keypoints.noseWings) values.noseWidth = distance(at(keypoints.noseWings[0]), at(keypoints.noseWings[1]));
  if (keypoints.lipTop && keypoints.lipBottom && values.mouthWidth > 1e-6) {
    values.lipRatio = Math.abs(at(keypoints.lipBottom).y - at(keypoints.lipTop).y) / values.mouthWidth;
  }
  const eyes = keypoints.eyes.map((eye) => measureEye(eye, frame));
  if (eyes[0] && eyes[1]) {
    values.eyeAspect = (eyes[0].aspect + eyes[1].aspect) / 2;
    values.eyeTilt = (eyes[0].tiltDeg + eyes[1].tiltDeg) / 2;
    values.eyeSize = (eyes[0].width + eyes[1].width) / 2;
  }
  if (keypoints.contour && keypoints.contour.length >= 3) {
    const segments = keypoints.contour.map(([a, b]) => [at(a), at(b)] as const);
    const scan = (t: number) => faceMatchScanline(segments, chin.y * t);
    const upper = scan(FACE_MATCH_JAW_HEIGHTS.upper);
    const mid = scan(FACE_MATCH_JAW_HEIGHTS.mid);
    const lower = scan(FACE_MATCH_JAW_HEIGHTS.lower);
    if (upper) {
      const width = upper.max - upper.min;
      values.faceWidth = width;
      values.aspect = chin.y / width;
      if (mid) values.jawMid = (mid.max - mid.min) / width;
      if (lower) values.jawLower = (lower.max - lower.min) / width;
    }
    if (mid) {
      const midY = chin.y * FACE_MATCH_JAW_HEIGHTS.mid;
      values.chinAngle = angleBetweenDeg(mid.min - chin.x, midY - chin.y, mid.max - chin.x, midY - chin.y);
    }
  }
  return finite(values);
}

/* -------------------------------------------------------------------------- */
/* MediaPipe FaceLandmarker 478점 → 표식점                                      */
/* -------------------------------------------------------------------------- */

/** FaceLandmarker 의 얼굴 윤곽 고리(`FaceLandmarker.FACE_LANDMARKS_FACE_OVAL` 순서). */
export const MEDIAPIPE_FACE_OVAL: readonly number[] = Object.freeze([
  10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136,
  172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109,
]);

/** 쓰는 점 번호. 눈은 피사체 기준 오른쪽(33 · 133 · 159 · 145)과 왼쪽(263 · 362 · 386 · 374). */
export const MEDIAPIPE_FACE_POINTS = Object.freeze({
  rightEye: { outer: 33, inner: 133, upper: 159, lower: 145 },
  leftEye: { outer: 263, inner: 362, upper: 386, lower: 374 },
  noseTip: 1,
  noseWings: [129, 358] as const,
  mouthCorners: [61, 291] as const,
  lipTop: 0,
  lipBottom: 17,
  lipInnerTop: 13,
  lipInnerBottom: 14,
  chin: 152,
});

export interface FaceMatchNormalizedLandmark {
  readonly x: number;
  readonly y: number;
}

/** 0..1 정규화 좌표를 이미지 픽셀로 옮겨(가로세로 비 보존) 표식점을 만든다. 점이 모자라면 null. */
export function faceMatchKeypointsFromLandmarks(
  landmarks: readonly FaceMatchNormalizedLandmark[],
  width: number,
  height: number,
): FaceMatchKeypoints | null {
  if (landmarks.length < 468 || !(width > 0) || !(height > 0)) return null;
  const point = (index: number): FaceMatchPoint => {
    const landmark = landmarks[index]!;
    return { x: landmark.x * width, y: landmark.y * height };
  };
  const eye = (ids: { readonly outer: number; readonly inner: number; readonly upper: number; readonly lower: number }): FaceMatchEyeKeypoints => {
    const outer = point(ids.outer);
    const inner = point(ids.inner);
    return {
      center: { x: (outer.x + inner.x) / 2, y: (outer.y + inner.y) / 2 },
      corners: [inner, outer],
      upper: point(ids.upper),
      lower: point(ids.lower),
    };
  };
  const ids = MEDIAPIPE_FACE_POINTS;
  const oval = MEDIAPIPE_FACE_OVAL.map(point);
  const contour = oval.map((start, index) => [start, oval[(index + 1) % oval.length]!] as const);
  return {
    eyes: [eye(ids.rightEye), eye(ids.leftEye)],
    noseTip: point(ids.noseTip),
    noseWings: [point(ids.noseWings[0]), point(ids.noseWings[1])],
    mouthCorners: [point(ids.mouthCorners[0]), point(ids.mouthCorners[1])],
    lipTop: point(ids.lipTop),
    lipBottom: point(ids.lipBottom),
    lipInnerTop: point(ids.lipInnerTop),
    lipInnerBottom: point(ids.lipInnerBottom),
    chin: point(ids.chin),
    contour,
  };
}

/* -------------------------------------------------------------------------- */
/* 수동 6점                                                                     */
/* -------------------------------------------------------------------------- */

export const FACE_MATCH_MANUAL_POINT_IDS = ["eyeA", "eyeB", "noseTip", "mouthA", "mouthB", "chin"] as const;
export type FaceMatchManualPointId = (typeof FACE_MATCH_MANUAL_POINT_IDS)[number];
export type FaceMatchManualPoints = Readonly<Record<FaceMatchManualPointId, FaceMatchPoint>>;

export const FACE_MATCH_MANUAL_POINT_LABELS: Readonly<Record<FaceMatchManualPointId, string>> = Object.freeze({
  eyeA: "화면 왼쪽 눈 중심",
  eyeB: "화면 오른쪽 눈 중심",
  noseTip: "코끝",
  mouthA: "화면 왼쪽 입꼬리",
  mouthB: "화면 오른쪽 입꼬리",
  chin: "턱끝",
});

export function faceMatchKeypointsFromManualPoints(points: FaceMatchManualPoints): FaceMatchKeypoints {
  return {
    eyes: [{ center: points.eyeA }, { center: points.eyeB }],
    noseTip: points.noseTip,
    mouthCorners: [points.mouthA, points.mouthB],
    chin: points.chin,
  };
}

/** 검출 결과를 수동 6점의 시작 위치로 쓴다(사용자가 고치기만 하면 되게). 화면 왼쪽 점이 A다. */
export function faceMatchManualPointsFromKeypoints(keypoints: FaceMatchKeypoints): FaceMatchManualPoints {
  const [eye0, eye1] = keypoints.eyes;
  const [eyeA, eyeB] = eye0.center.x <= eye1.center.x ? [eye0.center, eye1.center] : [eye1.center, eye0.center];
  const [m0, m1] = keypoints.mouthCorners;
  const [mouthA, mouthB] = m0.x <= m1.x ? [m0, m1] : [m1, m0];
  return { eyeA, eyeB, noseTip: keypoints.noseTip, mouthA, mouthB, chin: keypoints.chin };
}

/** 이미지 크기에 맞춘 평균 얼굴 위치. 검출 결과가 없을 때 수동 6점의 시작 위치다. */
export function defaultFaceMatchManualPoints(width: number, height: number): FaceMatchManualPoints {
  const at = (x: number, y: number): FaceMatchPoint => ({ x: x * width, y: y * height });
  return {
    eyeA: at(0.38, 0.42),
    eyeB: at(0.62, 0.42),
    noseTip: at(0.5, 0.55),
    mouthA: at(0.42, 0.65),
    mouthB: at(0.58, 0.65),
    chin: at(0.5, 0.8),
  };
}
