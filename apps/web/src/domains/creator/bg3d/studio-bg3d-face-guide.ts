/**
 * 얼굴 영역 가이드 — 표면 그리기 패널의 눈·코·입 랜드마크 참고 오버레이.
 *
 * Clip Studio 5.2의 얼굴 영역 가이드(Show guides)에 대응하는 참고 표시다.
 * 위치는 표준 정면 얼굴 배치(얼굴 기준틀 0..1)를 기준으로 한 근사값이며,
 * 모델마다 얼굴 위치가 달라 실제 3D 모델에 투영된 위치는 아니다 — 그 점은
 * 안내 문구(`STUDIO_BG3D_FACE_GUIDE_NOTE`)에 함께 적는다. 가이드는 화면에만
 * 뜨고 그린 텍스처(정본 획)는 절대 바꾸지 않는다.
 */

export type StudioBg3dFaceGuideLandmarkKind = "eye" | "nose" | "mouth";

export interface StudioBg3dFaceGuideLandmark {
  readonly id: string;
  readonly labelKo: string;
  readonly kind: StudioBg3dFaceGuideLandmarkKind;
  /** 얼굴 기준틀 안의 위치. x: 왼쪽 0 → 오른쪽 1, y: 위 0 → 아래 1. */
  readonly x: number;
  readonly y: number;
}

/** 표준 정면 얼굴 배치 기준 랜드마크. 양쪽 눈은 x=0.5 기준으로 대칭이다. */
export const STUDIO_BG3D_FACE_GUIDE_LANDMARKS: readonly StudioBg3dFaceGuideLandmark[] =
  Object.freeze([
    { id: "eye-left", labelKo: "왼쪽 눈", kind: "eye", x: 0.35, y: 0.38 },
    { id: "eye-right", labelKo: "오른쪽 눈", kind: "eye", x: 0.65, y: 0.38 },
    { id: "nose-bridge", labelKo: "코등", kind: "nose", x: 0.5, y: 0.44 },
    { id: "nose-tip", labelKo: "코끝", kind: "nose", x: 0.5, y: 0.56 },
    { id: "mouth-left", labelKo: "입 왼쪽 끝", kind: "mouth", x: 0.42, y: 0.72 },
    { id: "mouth-right", labelKo: "입 오른쪽 끝", kind: "mouth", x: 0.58, y: 0.72 },
    { id: "mouth-center", labelKo: "입 중심", kind: "mouth", x: 0.5, y: 0.72 },
  ]);

/** 가이드 오버레이 아래에 함께 보이는 정직한 안내. */
export const STUDIO_BG3D_FACE_GUIDE_NOTE =
  "표준 정면 얼굴 배치를 기준으로 한 참고 가이드예요. 모델마다 얼굴 위치가 달라 실제 모델에 투영된 위치는 아니에요. 가이드를 켜도 그린 텍스처는 바뀌지 않아요.";

/** 가이드 SVG의 기준틀 크기(px). 패널 오버레이는 이 비율을 유지한다. */
export const STUDIO_BG3D_FACE_GUIDE_VIEWBOX = Object.freeze({ width: 200, height: 240 });

export interface StudioBg3dFaceGuidePoint {
  readonly id: string;
  readonly labelKo: string;
  readonly kind: StudioBg3dFaceGuideLandmarkKind;
  readonly x: number;
  readonly y: number;
}

/** 기준틀(0..1) 좌표를 SVG 픽셀 좌표로 바꾼다. 범위를 벗어난 값은 틀 안에 가둔다. */
export function studioBg3dFaceGuidePoint(
  landmark: StudioBg3dFaceGuideLandmark,
): StudioBg3dFaceGuidePoint {
  const clamp = (value: number): number => Math.min(1, Math.max(0, value));
  return {
    id: landmark.id,
    labelKo: landmark.labelKo,
    kind: landmark.kind,
    x: clamp(landmark.x) * STUDIO_BG3D_FACE_GUIDE_VIEWBOX.width,
    y: clamp(landmark.y) * STUDIO_BG3D_FACE_GUIDE_VIEWBOX.height,
  };
}

export function listStudioBg3dFaceGuideLandmarks(
  kind?: StudioBg3dFaceGuideLandmarkKind,
): readonly StudioBg3dFaceGuideLandmark[] {
  if (!kind) return STUDIO_BG3D_FACE_GUIDE_LANDMARKS;
  return STUDIO_BG3D_FACE_GUIDE_LANDMARKS.filter((landmark) => landmark.kind === kind);
}
