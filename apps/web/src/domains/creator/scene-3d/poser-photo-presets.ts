/**
 * `/studio/poser` 사진형 구도 프리셋 6종 및 세밀 조정 수치 매핑 순수 데이터 모듈.
 *
 * 각 프리셋은 검증된 카메라 화각·렌즈·샷 프레임·3점 조명·시간대 릭·기본 포즈 ID를
 * 하나의 1탭 계약으로 묶어 Three.js/IK 권위를 변경하지 않고 기존 포저 콜백에 연결한다.
 */

import type { LightingMoodId } from "./multi-actor-stage-types";
import type { QuickCameraLensPresetId } from "./studio-3d-tactile-pose-controls";
import type { StudioMannequinTimeOfDay } from "./studio-mannequin-lighting";
import type { PoserCameraLensId, PoserJointSolverId } from "./studio-poser-5lens-staging-bridge";

export type PoserPhotoPresetId =
  | "backlit-silhouette"
  | "dialogue-two-shot"
  | "high-angle"
  | "low-angle-portrait"
  | "front-neutral"
  | "side-walk";

export interface PoserFineTuneValues {
  readonly fovDeg: number;
  readonly cameraXDeg: number;
  readonly cameraYDeg: number;
  readonly cameraZDeg: number;
  readonly jointXDeg: number;
  readonly jointYDeg: number;
  readonly jointZDeg: number;
  readonly lightAzimuthDeg: number;
  readonly lightElevationDeg: number;
}

export interface PoserPhotoPreset {
  readonly id: PoserPhotoPresetId;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly captionKo: string;
  readonly captionEn: string;
  readonly badgeKo: string;
  readonly badgeEn: string;
  readonly cameraLensId: PoserCameraLensId;
  readonly quickCameraLensId: QuickCameraLensPresetId;
  readonly lensMm: 18 | 35 | 85;
  readonly fovDeg: number;
  readonly shotId: string;
  readonly solverId: PoserJointSolverId;
  readonly posePresetId: string;
  readonly lightingMoodId: LightingMoodId;
  readonly mannequinTimeOfDay: StudioMannequinTimeOfDay;
  readonly fineTune: PoserFineTuneValues;
}

export const DEFAULT_POSER_FINE_TUNE_VALUES: PoserFineTuneValues = Object.freeze({
  fovDeg: 64,
  cameraXDeg: 0,
  cameraYDeg: 0,
  cameraZDeg: 0,
  jointXDeg: 0,
  jointYDeg: 0,
  jointZDeg: 0,
  lightAzimuthDeg: 38,
  lightElevationDeg: 42,
});

export const POSER_PHOTO_PRESETS: readonly PoserPhotoPreset[] = Object.freeze([
  {
    id: "backlit-silhouette",
    labelKo: "역광 실루엣",
    labelEn: "Backlit silhouette",
    captionKo: "강한 뒤빛으로 윤곽을 살린 컷",
    captionEn: "Strong rim light framing a clear silhouette",
    badgeKo: "강한 뒤빛",
    badgeEn: "Rim light",
    cameraLensId: "tele-85mm-portrait",
    quickCameraLensId: "tele-85mm",
    lensMm: 85,
    fovDeg: 28,
    shotId: "full",
    solverId: "clavicle-auto-twist",
    posePresetId: "arms-spread",
    lightingMoodId: "sunset-backlight",
    mannequinTimeOfDay: "dusk",
    fineTune: {
      fovDeg: 28,
      cameraXDeg: -6,
      cameraYDeg: 18,
      cameraZDeg: 0,
      jointXDeg: -4,
      jointYDeg: 10,
      jointZDeg: 0,
      lightAzimuthDeg: -162,
      lightElevationDeg: 22,
    },
  },
  {
    id: "dialogue-two-shot",
    labelKo: "대화 투샷 구도",
    labelEn: "Dialogue two-shot",
    captionKo: "두 인물이 마주 보고 대사하는 표준 35mm",
    captionEn: "Standard 35mm framing for two characters talking",
    badgeKo: "눈높이 대화",
    badgeEn: "Eye-level",
    cameraLensId: "standard-35mm-dialogue",
    quickCameraLensId: "dialogue-35mm",
    lensMm: 35,
    fovDeg: 42,
    shotId: "waist",
    solverId: "com-gravity-balance",
    posePresetId: "dialogue-explain",
    lightingMoodId: "morning-sun",
    mannequinTimeOfDay: "noon",
    fineTune: {
      fovDeg: 42,
      cameraXDeg: 0,
      cameraYDeg: 14,
      cameraZDeg: 0,
      jointXDeg: 4,
      jointYDeg: -16,
      jointZDeg: 0,
      lightAzimuthDeg: 38,
      lightElevationDeg: 42,
    },
  },
  {
    id: "high-angle",
    labelKo: "하이앵글",
    labelEn: "High angle",
    captionKo: "위에서 내려다보며 공간감을 넓힌 구도",
    captionEn: "Overhead angle emphasizing space and scale",
    badgeKo: "위에서 내려다봄",
    badgeEn: "Overhead",
    cameraLensId: "standard-35mm-dialogue",
    quickCameraLensId: "birdseye",
    lensMm: 35,
    fovDeg: 48,
    shotId: "full",
    solverId: "com-gravity-balance",
    posePresetId: "kneel",
    lightingMoodId: "night-neon",
    mannequinTimeOfDay: "night",
    fineTune: {
      fovDeg: 48,
      cameraXDeg: 38,
      cameraYDeg: 20,
      cameraZDeg: 0,
      jointXDeg: 12,
      jointYDeg: 0,
      jointZDeg: 0,
      lightAzimuthDeg: -58,
      lightElevationDeg: 54,
    },
  },
  {
    id: "low-angle-portrait",
    labelKo: "로우앵글 인물",
    labelEn: "Low-angle portrait",
    captionKo: "아래에서 올려다봐 인물을 돋보이게 한 18mm",
    captionEn: "18mm low camera giving the subject strong presence",
    badgeKo: "아래서 올려다봄",
    badgeEn: "Low angle",
    cameraLensId: "manga-18mm-foreshorten",
    quickCameraLensId: "low-18mm",
    lensMm: 18,
    fovDeg: 64,
    shotId: "knee",
    solverId: "com-gravity-balance",
    posePresetId: "think",
    lightingMoodId: "sunset-backlight",
    mannequinTimeOfDay: "dawn",
    fineTune: {
      fovDeg: 64,
      cameraXDeg: -26,
      cameraYDeg: -14,
      cameraZDeg: 0,
      jointXDeg: -8,
      jointYDeg: 14,
      jointZDeg: 4,
      lightAzimuthDeg: 142,
      lightElevationDeg: 18,
    },
  },
  {
    id: "front-neutral",
    labelKo: "정면 기준",
    labelEn: "Front neutral",
    captionKo: "눈높이 정면과 균일한 빛의 기본 기준 컷",
    captionEn: "Eye-level front angle with even reference lighting",
    badgeKo: "정면 균일광",
    badgeEn: "Even light",
    cameraLensId: "standard-35mm-dialogue",
    quickCameraLensId: "dialogue-35mm",
    lensMm: 35,
    fovDeg: 38,
    shotId: "bust",
    solverId: "com-gravity-balance",
    posePresetId: "stand",
    lightingMoodId: "indoor-fluorescent",
    mannequinTimeOfDay: "noon",
    fineTune: {
      fovDeg: 38,
      cameraXDeg: 0,
      cameraYDeg: 0,
      cameraZDeg: 0,
      jointXDeg: 0,
      jointYDeg: 0,
      jointZDeg: 0,
      lightAzimuthDeg: 12,
      lightElevationDeg: 58,
    },
  },
  {
    id: "side-walk",
    labelKo: "측면 걷기",
    labelEn: "Side walk",
    captionKo: "옆모습 보행 동선과 팔다리 리듬을 잡는 구도",
    captionEn: "Profile framing showing walking stride and rhythm",
    badgeKo: "옆모습 동선",
    badgeEn: "Side stride",
    cameraLensId: "tele-85mm-portrait",
    quickCameraLensId: "tele-85mm",
    lensMm: 85,
    fovDeg: 30,
    shotId: "full",
    solverId: "clavicle-auto-twist",
    posePresetId: "walk",
    lightingMoodId: "morning-sun",
    mannequinTimeOfDay: "dawn",
    fineTune: {
      fovDeg: 30,
      cameraXDeg: 2,
      cameraYDeg: 86,
      cameraZDeg: 0,
      jointXDeg: 6,
      jointYDeg: 24,
      jointZDeg: 0,
      lightAzimuthDeg: 48,
      lightElevationDeg: 34,
    },
  },
]);

export function resolveCameraLensFromFov(fovDeg: number): PoserCameraLensId {
  if (fovDeg >= 54) return "manga-18mm-foreshorten";
  if (fovDeg <= 28) return "tele-85mm-portrait";
  return "standard-35mm-dialogue";
}

export function resolveQuickCameraLensFromAngle(
  cameraXDeg: number,
  fovDeg: number,
): QuickCameraLensPresetId {
  if (cameraXDeg >= 24) return "birdseye";
  if (cameraXDeg <= -18) return "low-18mm";
  if (fovDeg <= 28) return "tele-85mm";
  return "dialogue-35mm";
}

export function resolveLightingFromCoordinates(
  azimuthDeg: number,
  elevationDeg: number,
): { readonly moodId: LightingMoodId; readonly timeOfDay: StudioMannequinTimeOfDay } {
  const absAzimuth = Math.abs(azimuthDeg);
  if (absAzimuth >= 120) {
    return elevationDeg <= 28
      ? { moodId: "sunset-backlight", timeOfDay: "dusk" }
      : { moodId: "night-neon", timeOfDay: "night" };
  }
  if (elevationDeg >= 52) {
    return { moodId: "indoor-fluorescent", timeOfDay: "noon" };
  }
  if (azimuthDeg < -30) {
    return { moodId: "night-neon", timeOfDay: "night" };
  }
  return elevationDeg <= 26
    ? { moodId: "morning-sun", timeOfDay: "dawn" }
    : { moodId: "morning-sun", timeOfDay: "noon" };
}

export function resolveTimeOfDayFromLightingMood(
  moodId: LightingMoodId,
): StudioMannequinTimeOfDay {
  if (moodId === "sunset-backlight") return "dusk";
  if (moodId === "night-neon") return "night";
  if (moodId === "morning-sun") return "dawn";
  return "noon";
}
