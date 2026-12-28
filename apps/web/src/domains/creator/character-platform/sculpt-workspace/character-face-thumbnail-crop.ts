/**
 * 얼굴 파츠 카드(G11)의 카드 종류별 크롭 — three.js 없는 순수 수치.
 *
 * 좌표는 정규화 머리 본 로컬(두상 실측 `studio-vrm-head-fit` 과 같은 규약)이다. 기준점은 머리 복제본에서 잰다.
 *  - 두상 실측(`measureStudioVrmHeadFit`): 두개골 중심 · 가로 반경 · 얼굴 앞면 · 얼굴 방향 부호, 프로필 띠의 위아래 끝
 *    (정수리 · 턱 끝).
 *  - 눈 영역: 흰자 · 홍채처럼 "eye" 로 분류되는 메시 정점의 상자. 그런 메시가 없으면 실측 눈 중심과 두상 폭으로 근사한다.
 * 크롭은 카드 슬롯의 기준 상태 머리로 고정한다. 그래서 같은 슬롯의 카드끼리 같은 틀에서 크기 · 위치 차이가 보인다.
 * 얼굴 방향 부호(frontSign)를 곱해 얼굴이 −z 인 VRM0 도 +z 인 VRM1 과 같은 방향(화면 정면, 귀는 왼쪽 옆모습)으로 찍힌다.
 */
import type { CharacterFaceRenderKind } from "./character-face-render-plan";
import type { StudioVrmHeadFit, StudioVrmHeadProfile } from "../../vrm/studio-vrm-head-fit";

export type CharacterFaceVec3 = readonly [number, number, number];

export interface CharacterFaceLandmarks {
  readonly frontSign: 1 | -1;
  /** 두 눈 영역의 중심(머리 본 로컬). */
  readonly eyeCenter: CharacterFaceVec3;
  /** 두 눈 영역의 반 너비(바깥 눈꼬리까지)와 반 높이. */
  readonly eyeHalfWidth: number;
  readonly eyeHalfHeight: number;
  /** 머리 스킨 정점의 가장 낮은 높이(턱 끝 근처)와 가장 높은 높이(정수리). */
  readonly chinY: number;
  readonly crownY: number;
  /** 두개골 타원체 중심과 가로 반경. */
  readonly headCenter: CharacterFaceVec3;
  readonly headHalfWidth: number;
  /** 이마 · 눈썹 높이의 얼굴 앞면 깊이(d = frontSign·z, 두상 실측). 코 크롭의 깊이 기준이다. */
  readonly faceFront: number;
}

export interface CharacterFaceEyeBox {
  readonly min: CharacterFaceVec3;
  readonly max: CharacterFaceVec3;
}

/** 카메라가 볼 틀(머리 본 로컬). `viewDirection` 은 화면 중심에서 카메라 쪽 단위 벡터다. */
export interface CharacterFaceCrop {
  readonly target: CharacterFaceVec3;
  readonly viewDirection: CharacterFaceVec3;
  readonly up: CharacterFaceVec3;
  readonly halfWidth: number;
  readonly halfHeight: number;
  /** 피사체 깊이 반경. 근 · 원 평면을 정한다. */
  readonly depthRadius: number;
}

/** 카드 렌더 크기(카드 미리보기와 같은 4:5). */
export const CHARACTER_FACE_THUMBNAIL_SIZE = Object.freeze({ width: 240, height: 300 });
export const CHARACTER_FACE_THUMBNAIL_ASPECT = CHARACTER_FACE_THUMBNAIL_SIZE.width / CHARACTER_FACE_THUMBNAIL_SIZE.height;

interface CropRule {
  /** 화면 오른쪽으로 도는 각도(0 = 정면, 90 = 옆모습). */
  readonly yawDeg: number;
  /** 위로 드는 각도. */
  readonly pitchDeg: number;
  readonly frame: (landmarks: CharacterFaceLandmarks) => {
    readonly target: CharacterFaceVec3;
    /** 너비 또는 높이 가운데 하나를 정하면 나머지는 화면 비율로 맞춘다. */
    readonly halfWidth?: number;
    readonly halfHeight?: number;
    readonly depthRadius: number;
  };
}

function span(landmarks: CharacterFaceLandmarks): { readonly face: number; readonly eyeToChin: number } {
  const face = Math.max(1e-4, landmarks.crownY - landmarks.chinY);
  return { face, eyeToChin: Math.max(face * 0.2, landmarks.eyeCenter[1] - landmarks.chinY) };
}

/**
 * 카드 종류별 틀. 카드 선반은 4:5 이미지를 정사각형에 가깝게 잘라 보이기도 하므로(도해와 같은 규칙: 피사체는 세로
 * 10~90% 안), 피사체는 틀 너비만큼의 가운데 정사각형 안에 담는다. 얼굴형은 머리 전체를 살짝 비스듬히(가장 큰 카드 배율도
 * 들어오게 여유), 눈은 두 눈을 정면으로
 * 꽉 차게, 눈동자는 화면 오른쪽 눈 하나를 가까이, 코는 얼굴 앞면을 겨눈 3/4 각도로, 입은 입 주변을, 귀는 왼쪽
 * 옆모습으로 담는다.
 */
const CROP_RULES: Readonly<Record<CharacterFaceRenderKind, CropRule>> = Object.freeze({
  "face-shape": {
    yawDeg: 16,
    pitchDeg: 4,
    frame: (l) => {
      const { face } = span(l);
      return {
        // 턱 끝부터 가장 긴 카드(+16%)의 정수리까지가 가운데 정사각형(아래 설명) 안에 들어오게 잡는다.
        target: [l.headCenter[0], l.chinY + face * 0.53, l.headCenter[2]],
        halfWidth: Math.max(face * 0.62, l.headHalfWidth * 1.25),
        depthRadius: l.headHalfWidth * 1.6,
      };
    },
  },
  eyes: {
    yawDeg: 0,
    pitchDeg: 0,
    frame: (l) => ({
      target: [l.eyeCenter[0], l.eyeCenter[1] - l.eyeHalfHeight * 0.1, l.eyeCenter[2]],
      halfWidth: l.eyeHalfWidth * 1.12,
      depthRadius: l.headHalfWidth,
    }),
  },
  irises: {
    yawDeg: 0,
    pitchDeg: 0,
    frame: (l) => ({
      target: [l.eyeCenter[0] + l.frontSign * l.eyeHalfWidth * 0.62, l.eyeCenter[1], l.eyeCenter[2]],
      halfWidth: l.eyeHalfWidth * 0.5,
      depthRadius: l.headHalfWidth,
    }),
  },
  nose: {
    yawDeg: 22,
    pitchDeg: 0,
    frame: (l) => {
      const { eyeToChin } = span(l);
      // 코끝은 눈 영역보다 앞에 있다. 얼굴 앞면 깊이를 겨눠야 3/4 각도에서도 코가 틀 가운데에 온다. 아래 눈꺼풀부터
      // 윗입술까지 얼굴 가운데를 담아 코가 작은 모델에서도 위치를 읽을 수 있게 한다.
      const depth = Math.max(l.frontSign * l.eyeCenter[2], l.faceFront);
      return {
        target: [l.eyeCenter[0], l.eyeCenter[1] - eyeToChin * 0.38, l.frontSign * depth],
        halfHeight: eyeToChin * 0.5,
        depthRadius: l.headHalfWidth,
      };
    },
  },
  mouth: {
    yawDeg: 12,
    pitchDeg: 0,
    frame: (l) => {
      const { eyeToChin } = span(l);
      return {
        target: [l.eyeCenter[0], l.eyeCenter[1] - eyeToChin * 0.66, l.eyeCenter[2]],
        halfWidth: l.eyeHalfWidth * 0.56,
        depthRadius: l.headHalfWidth,
      };
    },
  },
  ears: {
    yawDeg: 80,
    pitchDeg: 0,
    frame: (l) => {
      const { eyeToChin } = span(l);
      return {
        target: [l.headCenter[0] + l.frontSign * l.headHalfWidth * 0.95, l.eyeCenter[1] - eyeToChin * 0.2, l.headCenter[2]],
        halfHeight: eyeToChin * 0.95,
        depthRadius: l.headHalfWidth * 1.6,
      };
    },
  },
  expression: {
    yawDeg: 0,
    pitchDeg: 0,
    frame: (l) => {
      const { face, eyeToChin } = span(l);
      // 앞머리를 제외한 눈썹부터 턱까지를 정사각형 안에 담는다. 윙크도 양쪽 눈을 같은 거리에서 본다.
      const brow = l.eyeCenter[1] + Math.max(l.eyeHalfHeight * 1.95, face * 0.145);
      const chin = l.chinY - eyeToChin * 0.04;
      return {
        target: [l.eyeCenter[0], (brow + chin) / 2, l.eyeCenter[2]],
        halfWidth: Math.max(l.eyeHalfWidth * 1.2, (brow - chin) * 0.54, l.headHalfWidth * 0.75),
        depthRadius: l.headHalfWidth * 1.5,
      };
    },
  },
});

function normalize(vector: CharacterFaceVec3): CharacterFaceVec3 {
  const length = Math.hypot(vector[0], vector[1], vector[2]);
  return length > 1e-9 ? [vector[0] / length, vector[1] / length, vector[2] / length] : [0, 0, 1];
}

/** 보는 방향(머리 본 로컬). 앞 = (0,0,s), 화면 오른쪽 = (s,0,0), 위 = (0,1,0). */
export function characterFaceViewDirection(frontSign: 1 | -1, yawDeg: number, pitchDeg: number): CharacterFaceVec3 {
  const yaw = (yawDeg * Math.PI) / 180;
  const pitch = (pitchDeg * Math.PI) / 180;
  const horizontal = Math.cos(pitch);
  return normalize([
    frontSign * Math.sin(yaw) * horizontal,
    Math.sin(pitch),
    frontSign * Math.cos(yaw) * horizontal,
  ]);
}

/** 카드 종류별 크롭. `aspect` 는 너비/높이(기본 카드 4:5). */
export function characterFaceCrop(
  kind: CharacterFaceRenderKind,
  landmarks: CharacterFaceLandmarks,
  aspect: number = CHARACTER_FACE_THUMBNAIL_ASPECT,
): CharacterFaceCrop {
  const rule = CROP_RULES[kind];
  const frame = rule.frame(landmarks);
  const safeAspect = Number.isFinite(aspect) && aspect > 0 ? aspect : CHARACTER_FACE_THUMBNAIL_ASPECT;
  const halfHeight = frame.halfHeight ?? (frame.halfWidth ?? 0.05) / safeAspect;
  const halfWidth = frame.halfWidth ?? halfHeight * safeAspect;
  return Object.freeze({
    target: frame.target,
    viewDirection: characterFaceViewDirection(landmarks.frontSign, rule.yawDeg, rule.pitchDeg),
    up: [0, 1, 0] as const,
    halfWidth: Math.max(halfWidth, halfHeight * safeAspect),
    halfHeight: Math.max(halfHeight, halfWidth / safeAspect),
    depthRadius: Math.max(1e-3, frame.depthRadius),
  });
}

function finiteBox(box: CharacterFaceEyeBox | null): box is CharacterFaceEyeBox {
  return Boolean(box && [...box.min, ...box.max].every(Number.isFinite) && box.max[0] - box.min[0] > 1e-4);
}

/**
 * 두상 실측 · 프로필 · 눈 영역 상자에서 크롭 기준점을 만든다. 프로필이 없으면(실측 부족) 실측 타원체로 위아래 끝을
 * 근사하고, 눈 메시가 없으면 실측 눈 중심과 두상 가로 반경(눈 간격 ≈ 두상 폭/2.75)으로 눈 영역을 근사한다.
 */
export function deriveCharacterFaceLandmarks(
  fit: StudioVrmHeadFit,
  profile: StudioVrmHeadProfile | null,
  eyeBox: CharacterFaceEyeBox | null,
): CharacterFaceLandmarks {
  const filled = profile?.slabs.filter((slab) => slab.count > 0) ?? [];
  const chinY = filled.length > 0 ? Math.min(...filled.map((slab) => slab.y0)) : fit.center[1] - fit.radiusY * 1.45;
  const crownY = filled.length > 0 ? Math.max(...filled.map((slab) => slab.y1)) : fit.center[1] + fit.radiusY;
  const eyes = finiteBox(eyeBox)
    ? {
        center: [
          (eyeBox.min[0] + eyeBox.max[0]) / 2,
          (eyeBox.min[1] + eyeBox.max[1]) / 2,
          (eyeBox.min[2] + eyeBox.max[2]) / 2,
        ] as const,
        halfWidth: (eyeBox.max[0] - eyeBox.min[0]) / 2,
        halfHeight: Math.max(1e-4, (eyeBox.max[1] - eyeBox.min[1]) / 2),
      }
    : {
        center: [fit.eyeCenter[0], fit.eyeCenter[1], fit.frontSign * fit.faceFront] as const,
        halfWidth: fit.radiusX * 0.72,
        halfHeight: fit.radiusX * 0.2,
      };
  return Object.freeze({
    frontSign: fit.frontSign,
    eyeCenter: eyes.center,
    eyeHalfWidth: eyes.halfWidth,
    eyeHalfHeight: eyes.halfHeight,
    chinY: Math.min(chinY, eyes.center[1] - eyes.halfHeight),
    crownY: Math.max(crownY, eyes.center[1] + eyes.halfHeight),
    headCenter: fit.center,
    headHalfWidth: Math.max(fit.radiusX, eyes.halfWidth),
    faceFront: fit.faceFront,
  });
}
