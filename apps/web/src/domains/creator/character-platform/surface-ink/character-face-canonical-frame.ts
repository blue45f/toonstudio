/**
 * 얼굴 표준 좌표(G12) — 얼굴 기준점(두 눈 · 코끝 · 입 · 귀)으로 세운 영역별 좌표계.
 *
 * 펜선을 다른 두상으로 옮길 때 쓴다. 획의 표면점을 "그 영역의 기준점에서 얼마나 떨어졌는가"를 그 영역의 크기로
 * 나눈 값(u, v)으로 적어 두면, 눈이 크거나 입이 넓은 다른 얼굴에서도 같은 자리를 다시 찾을 수 있다.
 * 눈 위쪽은 실제 선(속눈썹 · 아이라인 윗변, 눈썹 아랫변 · 윗변)을 기준점으로 쓴다. 예: 쌍꺼풀 선이 눈꺼풀 선과 눈썹
 * 사이의 40% 높이에 있으면 → 다른 얼굴에서도 그 얼굴의 눈꺼풀 선과 눈썹 사이 40% 높이. 선을 못 잰 모델은 눈 상자
 * 비례로 짐작한다(2026-12-03 실측: 번들 VRoid 두 모델의 아이라인 윗변은 눈 흰자 중심에서 흰자 반높이의 1.06 · 1.65배,
 * 눈썹은 1.7~2.1배 위라 흰자 상자만으로는 눈가 주름과 눈썹을 가를 수 없었다).
 *
 * 좌표는 얼굴 기준점과 같은 **모델 좌표**다(`studio-vrm-adaptive-face-landmarks.ts`). 가로축은
 * 캐릭터 자신의 왼쪽이 + 가 되도록 앞 방향 부호를 곱한다. 그래서 VRM0(−z 정면)과 VRM1(+z 정면) 사이에서도
 * 왼눈 선은 왼눈으로 간다. 깊이는 적지 않는다. 다시 놓을 때 얼굴 앞에서 표면으로 쏜 광선이 정한다.
 *
 * three 를 가져오지 않는 순수 계산이다. 영역 경계 값은 공개 얼굴 비례(눈 사이 = 눈 하나 폭 등)를 바탕으로 한
 * 경험값이다.
 */
import type { CharacterInkFaceRegion, CharacterInkSide } from "../../contracts/character-document/character-surface-ink-part-scope";

export type CharacterFaceVec3 = readonly [number, number, number];

interface CharacterFaceEyeFrame {
  readonly center: CharacterFaceVec3;
  readonly halfWidth: number;
  readonly halfHeight: number;
}

/** 모델 좌표 xy 점. */
export type CharacterFacePoint = readonly [number, number];

export interface CharacterFaceFrame {
  /**
   * 기준점 출처. mesh = 눈 메시 실측, bones = 눈 본 + 피부 표면, estimate · bounds = 머리 본 · 상자 추정.
   * 다른 두상으로 다시 놓는 일은 mesh · bones 일 때만 한다(추정 얼굴에는 놓지 않는다).
   */
  readonly source: "mesh" | "bones" | "estimate" | "bounds";
  /** 얼굴 앞 방향의 z 부호(VRM1 +1, VRM0 −1). */
  readonly frontSign: 1 | -1;
  readonly midX: number;
  /** 두 눈 중심 사이 거리. 영역 크기의 기본 단위다. */
  readonly unit: number;
  readonly eyes: Readonly<Record<CharacterInkSide, CharacterFaceEyeFrame>>;
  readonly nose: CharacterFaceVec3;
  readonly mouth: CharacterFaceVec3;
  readonly mouthHalfWidth: number;
  readonly ears: Readonly<Partial<Record<CharacterInkSide, CharacterFaceVec3>>>;
  /** 속눈썹 · 아이라인 정점(좌우별). 없으면 눈 상자로 짐작한다. */
  readonly lids?: Readonly<Partial<Record<CharacterInkSide, readonly CharacterFacePoint[]>>>;
  /** 눈썹 정점(좌우별). */
  readonly brows?: Readonly<Partial<Record<CharacterInkSide, readonly CharacterFacePoint[]>>>;
}

/** 얼굴 기준점 측정 결과의 구조 타입(three Vector3 와 같은 x · y · z 를 읽는다). */
interface LandmarkPoint { readonly x: number; readonly y: number; readonly z: number }
export interface CharacterFaceLandmarkInput {
  readonly source: CharacterFaceFrame["source"];
  readonly frontSign: 1 | -1;
  readonly midX: number;
  readonly unit: number;
  readonly eyes: readonly { readonly center: LandmarkPoint; readonly side: -1 | 1; readonly halfWidth: number; readonly halfHeight: number }[];
  readonly nose: LandmarkPoint;
  readonly mouth: LandmarkPoint;
  readonly mouthHalfWidth: number;
  readonly ears: readonly { readonly center: LandmarkPoint; readonly side: -1 | 1 }[];
}

interface CharacterFaceRegionHit {
  readonly region: CharacterInkFaceRegion;
  readonly side?: CharacterInkSide;
}

interface RegionBasis {
  readonly origin: readonly [number, number];
  readonly sx: number;
  readonly sy: number;
}

const tuple = (point: LandmarkPoint): CharacterFaceVec3 => [point.x, point.y, point.z];
const finite = (value: number) => Number.isFinite(value);

/** +x 쪽(부호 1)이 캐릭터의 왼쪽인지는 앞 방향 부호로 정해진다. */
function sideOfSign(sign: -1 | 1, frontSign: 1 | -1): CharacterInkSide {
  return sign * frontSign > 0 ? "left" : "right";
}

/** 얼굴 기준점 측정 결과를 표준 좌표계로 바꾼다. 두 눈이 없거나 값이 비정상이면 null. */
export function characterFaceFrameFromLandmarks(landmarks: CharacterFaceLandmarkInput | null | undefined): CharacterFaceFrame | null {
  if (!landmarks || !(landmarks.unit > 1e-4) || landmarks.eyes.length < 2) return null;
  const eyes: Partial<Record<CharacterInkSide, CharacterFaceEyeFrame>> = {};
  for (const eye of landmarks.eyes) {
    const side = sideOfSign(eye.side, landmarks.frontSign);
    if (eyes[side]) continue;
    eyes[side] = Object.freeze({
      center: tuple(eye.center),
      halfWidth: Math.max(landmarks.unit * 0.05, eye.halfWidth),
      halfHeight: Math.max(landmarks.unit * 0.03, eye.halfHeight),
    });
  }
  const { left, right } = eyes;
  if (!left || !right) return null;
  const ears: Partial<Record<CharacterInkSide, CharacterFaceVec3>> = {};
  for (const ear of landmarks.ears) ears[sideOfSign(ear.side, landmarks.frontSign)] = tuple(ear.center);
  const values = [landmarks.midX, ...left.center, ...right.center, landmarks.nose.x, landmarks.nose.y, landmarks.mouth.x, landmarks.mouth.y];
  if (!values.every(finite)) return null;
  return Object.freeze({
    source: landmarks.source,
    frontSign: landmarks.frontSign,
    midX: landmarks.midX,
    unit: landmarks.unit,
    eyes: Object.freeze({ left, right }),
    nose: tuple(landmarks.nose),
    mouth: tuple(landmarks.mouth),
    mouthHalfWidth: Math.max(landmarks.unit * 0.08, landmarks.mouthHalfWidth),
    ears: Object.freeze(ears),
  });
}

/** 다른 두상으로 펜선을 다시 놓을 만큼 믿을 수 있는 기준점인지(실측 눈 메시 · 눈 본). */
export function characterFaceFrameMeasured(frame: CharacterFaceFrame): boolean {
  return frame.source === "mesh" || frame.source === "bones";
}

/** 캐릭터 기준 좌우. 정중선 위는 왼쪽으로 센다. */
export function characterFaceSideAt(frame: CharacterFaceFrame, x: number): CharacterInkSide {
  return (x - frame.midX) * frame.frontSign >= 0 ? "left" : "right";
}

function eyeLineY(frame: CharacterFaceFrame): number {
  return (frame.eyes.left.center[1] + frame.eyes.right.center[1]) / 2;
}

function windowYs(points: readonly CharacterFacePoint[] | undefined, x: number, half: number): number[] {
  if (!points) return [];
  const ys: number[] = [];
  for (const [px, py] of points) if (Math.abs(px - x) <= half) ys.push(py);
  return ys;
}

/** x 에서 위 눈꺼풀 선(속눈썹 · 아이라인 윗변)의 높이. 못 재면 눈 상자 위쪽으로 짐작한다. */
function lidTopAt(frame: CharacterFaceFrame, side: CharacterInkSide, x: number): number {
  const eye = frame.eyes[side];
  const ys = windowYs(frame.lids?.[side], x, Math.max(eye.halfWidth * 0.35, frame.unit * 0.025));
  const top = ys.length > 0 ? Math.max(...ys) : Number.NaN;
  // 눈꼬리 장식처럼 눈 상자에서 크게 벗어난 값은 믿지 않는다.
  return top > eye.center[1] && top < eye.center[1] + eye.halfHeight * 3 ? top : eye.center[1] + eye.halfHeight * 1.15;
}

/** x 에서 눈썹의 아랫변 · 윗변. 못 재면 눈꺼풀 선 위로 짐작한다. */
function browBandAt(frame: CharacterFaceFrame, side: CharacterInkSide, x: number): { readonly bottom: number; readonly top: number } {
  const eye = frame.eyes[side];
  const lid = lidTopAt(frame, side, x);
  const ys = windowYs(frame.brows?.[side], x, Math.max(eye.halfWidth * 0.5, frame.unit * 0.04));
  if (ys.length > 0) {
    const bottom = Math.min(...ys);
    const top = Math.max(...ys);
    if (bottom > lid && top - bottom < frame.unit * 0.6) return { bottom, top };
  }
  const bottom = lid + Math.max(eye.halfHeight * 0.9, frame.unit * 0.12);
  return { bottom, top: bottom + frame.unit * 0.1 };
}

/**
 * 모델 좌표의 점이 얼굴의 어느 영역인지 판정한다. 머리 앞면 범위 밖(뒤통수 · 목 아래 · 어깨)이면 null.
 * 순서가 중요하다: 눈 → 눈가 주름 → 눈썹 → 귀 → 입 → 코 → 볼 → 이마 → 얼굴 윤곽.
 */
export function classifyCharacterFaceRegion(frame: CharacterFaceFrame, point: CharacterFaceVec3): CharacterFaceRegionHit | null {
  const [x, y, z] = point;
  if (![x, y, z].every(finite)) return null;
  const unit = frame.unit;
  const side = characterFaceSideAt(frame, x);
  for (const earSide of ["left", "right"] as const) {
    const ear = frame.ears[earSide];
    if (ear && Math.hypot(x - ear[0], y - ear[1], z - ear[2]) <= unit * 0.5) return { region: "ears", side: earSide };
  }
  const eyeY = eyeLineY(frame);
  const eyeDepth = ((frame.eyes.left.center[2] + frame.eyes.right.center[2]) / 2) * frame.frontSign;
  const lateral = Math.abs(x - frame.midX);
  if (lateral > unit * 1.75 || y > eyeY + unit * 1.9 || y < frame.mouth[1] - unit * 1.1
    || z * frame.frontSign < eyeDepth - unit * 1.6) return null;
  const eye = frame.eyes[side];
  const dx = Math.abs(x - eye.center[0]);
  const lid = lidTopAt(frame, side, x);
  const brow = browBandAt(frame, side, x);
  const browMargin = Math.max((brow.top - brow.bottom) * 0.5, unit * 0.04);
  if (dx <= eye.halfWidth * 1.25 && y >= eye.center[1] - eye.halfHeight * 1.3 && y <= lid) return { region: "eyes", side };
  if (dx <= eye.halfWidth * 1.35 && y > lid && y < brow.bottom) return { region: "eye-creases", side };
  if (dx <= eye.halfWidth * 1.7 && y >= brow.bottom && y <= brow.top + browMargin) return { region: "brows", side };
  const mouthBand = Math.max(unit * 0.18, (frame.nose[1] - frame.mouth[1]) * 0.45);
  if (Math.abs(x - frame.mouth[0]) <= frame.mouthHalfWidth * 1.4 + unit * 0.06 && Math.abs(y - frame.mouth[1]) <= mouthBand) {
    return { region: "mouth" };
  }
  const eyeBottom = Math.min(frame.eyes.left.center[1] - frame.eyes.left.halfHeight, frame.eyes.right.center[1] - frame.eyes.right.halfHeight);
  if (lateral <= unit * 0.24 && y < eyeBottom && y >= frame.mouth[1] + mouthBand) return { region: "nose" };
  if (lateral > unit * 0.24 && y < eye.center[1] - eye.halfHeight * 1.3 && y >= frame.mouth[1] - unit * 0.25) return { region: "cheeks", side };
  if (y > lid && lateral <= unit * 1.1) return { region: "forehead" };
  return { region: "face" };
}

function regionBasis(frame: CharacterFaceFrame, region: CharacterInkFaceRegion, side: CharacterInkSide | undefined): RegionBasis {
  const unit = frame.unit;
  const eye = side ? frame.eyes[side] : null;
  const eyeY = eyeLineY(frame);
  switch (region) {
    case "eyes":
    case "eye-creases":
    case "brows":
      // 세로 기준은 x 마다 다르다(`verticalBasis`). 여기서는 가로 기준만 쓴다.
      if (eye) return { origin: [eye.center[0], eye.center[1]], sx: eye.halfWidth, sy: eye.halfHeight };
      break;
    case "cheeks":
      if (eye) return { origin: [eye.center[0], eye.center[1] - eye.halfHeight], sx: unit, sy: unit };
      break;
    case "ears": {
      if (!side) break;
      const ear = frame.ears[side];
      const fallbackX = frame.eyes[side].center[0] + Math.sign(frame.eyes[side].center[0] - frame.midX || 1) * unit * 0.95;
      return { origin: ear ? [ear[0], ear[1]] : [fallbackX, eyeY], sx: unit, sy: unit };
    }
    case "nose":
      return { origin: [frame.nose[0], frame.nose[1]], sx: unit, sy: unit };
    case "mouth":
      return { origin: [frame.mouth[0], frame.mouth[1]], sx: frame.mouthHalfWidth, sy: unit };
    case "forehead": {
      const top = (frame.eyes.left.center[1] + frame.eyes.left.halfHeight + frame.eyes.right.center[1] + frame.eyes.right.halfHeight) / 2;
      return { origin: [frame.midX, top], sx: unit, sy: unit };
    }
    default:
      break;
  }
  // 좌우를 모르는 좌우 영역과 얼굴 윤곽은 두 눈 사이를 원점으로 눈 간격 단위로 잰다.
  return { origin: [frame.midX, eyeY], sx: unit, sy: unit };
}

/**
 * 눈 · 눈가 주름 · 눈썹의 x 에서의 세로 기준(원점과 크기). 눈 위쪽은 눈꺼풀 선을 1 로, 눈가 주름은 눈꺼풀 선(0)과
 * 눈썹 아랫변(1) 사이, 눈썹은 아랫변(0)과 윗변(1) 사이의 비율이다. 눈 아래쪽은 눈 반높이로 잰다.
 */
function verticalBasis(
  frame: CharacterFaceFrame,
  region: "eyes" | "eye-creases" | "brows",
  side: CharacterInkSide,
  x: number,
  upper: boolean,
): { readonly origin: number; readonly size: number } {
  const eye = frame.eyes[side];
  const lid = lidTopAt(frame, side, x);
  if (region === "eyes") {
    return upper ? { origin: eye.center[1], size: Math.max(lid - eye.center[1], 1e-6) } : { origin: eye.center[1], size: eye.halfHeight };
  }
  const brow = browBandAt(frame, side, x);
  if (region === "eye-creases") return { origin: lid, size: Math.max(brow.bottom - lid, frame.unit * 0.02) };
  return { origin: brow.bottom, size: Math.max(brow.top - brow.bottom, frame.unit * 0.03) };
}

function featureRegion(region: CharacterInkFaceRegion): region is "eyes" | "eye-creases" | "brows" {
  return region === "eyes" || region === "eye-creases" || region === "brows";
}

/** 모델 좌표 → 영역 표준 좌표(u, v). 가로는 캐릭터의 왼쪽이 + 다. */
export function characterFaceToCanonical(
  frame: CharacterFaceFrame,
  region: CharacterInkFaceRegion,
  side: CharacterInkSide | undefined,
  point: CharacterFaceVec3,
): readonly [number, number] {
  const validSide = side === "left" || side === "right" ? side : undefined;
  const basis = regionBasis(frame, region, validSide);
  const u = ((point[0] - basis.origin[0]) * frame.frontSign) / basis.sx;
  if (validSide && featureRegion(region)) {
    const vertical = verticalBasis(frame, region, validSide, point[0], point[1] >= frame.eyes[validSide].center[1]);
    return [u, (point[1] - vertical.origin) / vertical.size];
  }
  return [u, (point[1] - basis.origin[1]) / basis.sy];
}

/** 영역 표준 좌표(u, v) → 모델 좌표의 x · y. 깊이는 호출자가 표면 광선으로 정한다. */
export function characterFaceFromCanonical(
  frame: CharacterFaceFrame,
  region: CharacterInkFaceRegion,
  side: CharacterInkSide | undefined,
  canonical: readonly [number, number],
): readonly [number, number] {
  const validSide = side === "left" || side === "right" ? side : undefined;
  const basis = regionBasis(frame, region, validSide);
  const x = basis.origin[0] + (canonical[0] * basis.sx) * frame.frontSign;
  if (validSide && featureRegion(region)) {
    const vertical = verticalBasis(frame, region, validSide, x, canonical[1] >= 0);
    return [x, vertical.origin + canonical[1] * vertical.size];
  }
  return [x, basis.origin[1] + canonical[1] * basis.sy];
}

/**
 * 다른 두상에 다시 놓은 표면점이 받아들일 만한 깊이인지. 얼굴 앞면에서 눈 간격 1.6배보다 깊으면(뒤통수 ·
 * 머리카락 안쪽) 실패로 본다.
 */
export function characterFaceDepthAcceptable(frame: CharacterFaceFrame, z: number): boolean {
  const eyeDepth = ((frame.eyes.left.center[2] + frame.eyes.right.center[2]) / 2) * frame.frontSign;
  const depth = z * frame.frontSign;
  return Number.isFinite(depth) && depth >= eyeDepth - frame.unit * 1.6 && depth <= eyeDepth + frame.unit * 1.2;
}
