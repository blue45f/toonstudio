/**
 * 얼굴 파츠 추천(G05) 시험용 합성 표식점. 실제 사진은 쓰지 않는다.
 *
 * 눈 사이 거리 1 인 정면 얼굴을 매개변수로 그린 뒤 닮음 변환(배율 · 회전 · 이동 · 좌우 반전)으로 이미지에 놓고,
 * FaceLandmarker 출력과 같은 0..1 정규화 478점 배열을 만든다. 쓰지 않는 점은 얼굴 가운데로 채운다.
 */
import { MEDIAPIPE_FACE_OVAL, MEDIAPIPE_FACE_POINTS, type FaceMatchNormalizedLandmark } from "./character-face-match-descriptors";

export interface SyntheticFace {
  /** 눈 가로 폭(IOD 비). */
  readonly eyeWidth: number;
  readonly eyeHeight: number;
  /** 바깥 눈꼬리가 올라간 각도(도). */
  readonly eyeTiltDeg: number;
  readonly noseLength: number;
  readonly noseWidth: number;
  readonly mouthWidth: number;
  readonly mouthY: number;
  readonly lipHeight: number;
  /** 벌린 입의 안쪽 틈(IOD 비). */
  readonly mouthGap: number;
  readonly lowerFace: number;
  readonly faceWidth: number;
  /** 턱으로 갈수록 좁아지는 정도(0 = 직사각, 1 = 뾰족). */
  readonly taper: number;
}

export const AVERAGE_PHOTO_FACE: SyntheticFace = Object.freeze({
  eyeWidth: 0.48,
  eyeHeight: 0.16,
  eyeTiltDeg: 4,
  noseLength: 0.72,
  noseWidth: 0.55,
  mouthWidth: 0.8,
  mouthY: 1.15,
  lipHeight: 0.29,
  mouthGap: 0,
  lowerFace: 1.9,
  faceWidth: 2.25,
  taper: 0.55,
});

export interface Placement {
  readonly scale: number;
  readonly rotationDeg: number;
  readonly x: number;
  readonly y: number;
  readonly mirror?: boolean;
  readonly width: number;
  readonly height: number;
}

type Point = { x: number; y: number };

/** 정면 얼굴 좌표(눈 가운데 원점, y 아래쪽, IOD 1)의 점 번호 → 좌표. */
export function syntheticFacePoints(face: SyntheticFace): Map<number, Point> {
  const points = new Map<number, Point>();
  const tilt = (face.eyeTiltDeg * Math.PI) / 180;
  const eye = (side: -1 | 1, ids: { outer: number; inner: number; upper: number; lower: number }) => {
    const cx = side * 0.5;
    const half = face.eyeWidth / 2;
    // 바깥 꼬리는 위(−y)로, 안쪽 꼬리는 아래로 기울인다.
    points.set(ids.outer, { x: cx + side * half * Math.cos(tilt), y: -half * Math.sin(tilt) });
    points.set(ids.inner, { x: cx - side * half * Math.cos(tilt), y: half * Math.sin(tilt) });
    points.set(ids.upper, { x: cx, y: -face.eyeHeight / 2 });
    points.set(ids.lower, { x: cx, y: face.eyeHeight / 2 });
  };
  const ids = MEDIAPIPE_FACE_POINTS;
  eye(-1, ids.rightEye);
  eye(1, ids.leftEye);
  points.set(ids.noseTip, { x: 0, y: face.noseLength });
  points.set(ids.noseWings[0], { x: -face.noseWidth / 2, y: face.noseLength + 0.05 });
  points.set(ids.noseWings[1], { x: face.noseWidth / 2, y: face.noseLength + 0.05 });
  points.set(ids.mouthCorners[0], { x: -face.mouthWidth / 2, y: face.mouthY });
  points.set(ids.mouthCorners[1], { x: face.mouthWidth / 2, y: face.mouthY });
  points.set(ids.lipTop, { x: 0, y: face.mouthY - face.lipHeight / 2 });
  points.set(ids.lipBottom, { x: 0, y: face.mouthY + face.lipHeight / 2 });
  points.set(ids.lipInnerTop, { x: 0, y: face.mouthY - face.mouthGap / 2 });
  points.set(ids.lipInnerBottom, { x: 0, y: face.mouthY + face.mouthGap / 2 });
  // 윤곽: 이마 위(−1.2)에서 턱끝까지 오른쪽 내려가고 왼쪽 올라간다. 턱 쪽은 taper 로 좁힌다.
  const half = MEDIAPIPE_FACE_OVAL.length / 2;
  MEDIAPIPE_FACE_OVAL.forEach((index, order) => {
    const t = order <= half ? order / half : (MEDIAPIPE_FACE_OVAL.length - order) / half;
    const side = order === 0 || order === half ? 0 : order < half ? 1 : -1;
    const y = -1.2 + t * (face.lowerFace + 1.2);
    const below = Math.max(0, y) / face.lowerFace;
    const width = (face.faceWidth / 2) * (1 - face.taper * below ** 1.6) * Math.sqrt(Math.max(0, 1 - ((Math.min(0, y) + 0.0) / 1.25) ** 2));
    points.set(index, { x: side * width, y });
  });
  points.set(ids.chin, { x: 0, y: face.lowerFace });
  return points;
}

export function syntheticLandmarks(face: SyntheticFace, placement: Placement): FaceMatchNormalizedLandmark[] {
  const rad = (placement.rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const place = (point: Point): FaceMatchNormalizedLandmark => {
    const x = (placement.mirror ? -point.x : point.x) * placement.scale;
    const y = point.y * placement.scale;
    return {
      x: (placement.x + x * cos - y * sin) / placement.width,
      y: (placement.y + x * sin + y * cos) / placement.height,
    };
  };
  const points = syntheticFacePoints(face);
  const center = place({ x: 0, y: 0.6 });
  return Array.from({ length: 478 }, (_, index) => {
    const point = points.get(index);
    return point ? place(point) : center;
  });
}
