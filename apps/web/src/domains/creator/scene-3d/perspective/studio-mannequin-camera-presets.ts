import type { StudioMannequinVec3 } from "../studio-mannequin-model";

export type StudioMannequinCameraPreset =
  | "home"
  | "front"
  | "side"
  | "back"
  | "top"
  | "high"
  | "low";

/** 구도 프리셋의 X는 위아래 고도, Y는 정면(+Z)에서 측면(+X)으로 도는 방위다. */
export interface StudioMannequinCameraOrbit {
  readonly cameraXDeg: number;
  readonly cameraYDeg: number;
  readonly focus?: "face";
}

export interface StudioMannequinCameraFrame {
  readonly target: StudioMannequinVec3;
  readonly position: StudioMannequinVec3;
}

export const CAMERA_REFERENCE_HEIGHT_M = 1.65;
const CAMERA_REFERENCE_OFFSETS: Readonly<Record<StudioMannequinCameraPreset, StudioMannequinVec3>> = {
  home: [1.55, 0.53, 3.1],
  front: [0, 0.18, 3.4],
  side: [3.4, 0.18, 0],
  back: [0, 0.18, -3.4],
  top: [0, 2.88, 0.01],
  high: [1.8, 2.28, 2.6],
  low: [1.4, -0.72, 2.8],
};

/** 마주 보는 인물은 옆에서, 나란히 선 인물은 앞에서 보아 두 얼굴이 겹치지 않게 한다. */
export function dialogueCameraAngle(offset?: StudioMannequinVec3): "front" | "side" {
  return offset && Math.abs(offset[2]) > Math.abs(offset[0]) ? "side" : "front";
}

/** 타깃에서 카메라를 향하는 방향. 실제 거리는 인형의 경계와 현재 화각으로 정한다. */
export function cameraPresetDirection(preset: StudioMannequinCameraPreset | StudioMannequinCameraOrbit): StudioMannequinVec3 {
  if (typeof preset === "string") return CAMERA_REFERENCE_OFFSETS[preset];
  const { cameraXDeg, cameraYDeg } = preset;
  if (!Number.isFinite(cameraXDeg) || !Number.isFinite(cameraYDeg)) return CAMERA_REFERENCE_OFFSETS.home;
  const elevation = Math.max(-82.8, Math.min(90, cameraXDeg)) * Math.PI / 180;
  const azimuth = (cameraYDeg % 360) * Math.PI / 180;
  const horizontal = Math.cos(elevation);
  return [horizontal * Math.sin(azimuth), Math.sin(elevation), horizontal * Math.cos(azimuth)];
}

export interface StudioMannequinCameraPresetUi {
  readonly labelKo: string;
  readonly labelEn: string;
  readonly descriptionKo: string;
  readonly descriptionEn: string;
  readonly tooltipKo: string;
  readonly tooltipEn: string;
  readonly icon: "home" | "user" | "users" | "video" | "arrow-down-to-line" | "arrow-up-from-line" | "arrow-down-from-line";
}

/** 카메라 앵글 프리셋 UI 메타데이터(ko/en, 아이콘+한줄설명+툴팁). */
export const STUDIO_MANNEQUIN_CAMERA_PRESET_UI: Readonly<
  Record<StudioMannequinCameraPreset, StudioMannequinCameraPresetUi>
> = Object.freeze({
  home: Object.freeze({
    labelKo: "기본",
    labelEn: "Home",
    descriptionKo: "전신이 다 들어오는 처음 시점.",
    descriptionEn: "Default view framing the whole figure.",
    tooltipKo: "전신이 들어오는 처음 카메라로 되돌려요.",
    tooltipEn: "Home — return to the default full-figure camera.",
    icon: "home",
  }),
  front: Object.freeze({
    labelKo: "정면",
    labelEn: "Front",
    descriptionKo: "얼굴, 표정, 의상 앞면을 확인하는 정면 샷.",
    descriptionEn: "Straight-on shot for face, expression and outfit.",
    tooltipKo: "캐릭터를 정면에서 봐요. 표정과 의상을 확인할 때 좋아요.",
    tooltipEn: "Front — camera straight ahead. Best for faces and outfits.",
    icon: "user",
  }),
  side: Object.freeze({
    labelKo: "측면",
    labelEn: "Side",
    descriptionKo: "옆모습 실루엣과 자세 균형을 보는 측면 샷.",
    descriptionEn: "Profile shot for silhouette and pose balance.",
    tooltipKo: "옆에서 본 실루엣이에요. 자세 균형과 옆선을 확인할 때 좋아요.",
    tooltipEn: "Side — profile view for silhouette and pose balance.",
    icon: "users",
  }),
  back: Object.freeze({
    labelKo: "후면",
    labelEn: "Back",
    descriptionKo: "등·뒷모습 디테일을 확인하는 후면 샷.",
    descriptionEn: "Rear shot for back and costume-back details.",
    tooltipKo: "뒤에서 봐요. 등과 뒷모습을 확인할 때 좋아요.",
    tooltipEn: "Back — view from behind. Check back details.",
    icon: "video",
  }),
  top: Object.freeze({
    labelKo: "탑뷰",
    labelEn: "Top",
    descriptionKo: "위에서 수직으로 내려다보는 배치 확인용.",
    descriptionEn: "Straight-down view for layout checks.",
    tooltipKo: "위에서 수직으로 내려다봐요. 배치와 동선을 확인할 때 좋아요.",
    tooltipEn: "Top — straight down. For layout and staging checks.",
    icon: "arrow-down-to-line",
  }),
  high: Object.freeze({
    labelKo: "하이앵글",
    labelEn: "High angle",
    descriptionKo: "위에서 내려다봐 작고 위축된 인상을 주는 앵글.",
    descriptionEn: "Looking down — makes the subject feel small.",
    tooltipKo: "위에서 내려다봐요. 위축되거나 고립된 느낌을 낼 때 써요.",
    tooltipEn: "High angle — looking down. Lonely or vulnerable mood.",
    icon: "arrow-down-from-line",
  }),
  low: Object.freeze({
    labelKo: "로우앵글",
    labelEn: "Low angle",
    descriptionKo: "아래에서 올려다봐 웅장하고 강한 인상을 주는 앵글.",
    descriptionEn: "Looking up — makes the subject feel heroic.",
    tooltipKo: "아래에서 올려다봐요. 위압감이나 영웅다운 느낌을 낼 때 써요.",
    tooltipEn: "Low angle — looking up. Heroic, imposing mood.",
    icon: "arrow-up-from-line",
  }),
});

/** 120–200cm 체형을 같은 화면 여유로 담는 결정적 카메라 프레임. */
export function resolveStudioMannequinCameraFrame(
  heightM: number,
  preset: StudioMannequinCameraPreset = "home",
): StudioMannequinCameraFrame {
  const safeHeight = Number.isFinite(heightM)
    ? Math.min(3, Math.max(0.5, heightM))
    : CAMERA_REFERENCE_HEIGHT_M;
  const scale = safeHeight / CAMERA_REFERENCE_HEIGHT_M;
  const target: StudioMannequinVec3 = [0, safeHeight / 2, 0];
  const offset = CAMERA_REFERENCE_OFFSETS[preset];
  return {
    target,
    position: [
      target[0] + offset[0] * scale,
      target[1] + offset[1] * scale,
      target[2] + offset[2] * scale,
    ],
  };
}
