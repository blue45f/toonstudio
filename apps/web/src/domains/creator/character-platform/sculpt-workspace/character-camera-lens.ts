/**
 * 캐릭터 조형 카메라의 35mm 환산 렌즈 계산(핀홀 모델).
 *
 * 센서 기준은 35mm 풀프레임(36×24mm)을 가로로 든 상태의 **세로 변 24mm**다.
 * - three.js `PerspectiveCamera.fov`는 세로 화각이다. 세로 변으로 환산하면 같은 mm 값이 뷰포트나
 *   출력 파일의 종횡비와 상관없이 늘 같은 화각을 뜻한다. three의 `setFocalLength`는 filmGauge 35mm를
 *   화면의 긴 변에 맞추므로 창 모양이 바뀌면 같은 화각의 mm 값도 달라진다.
 * - 원고 배경 맞춤(`backplate-perspective.ts`)의 35mm 환산 렌즈도 같은 기준이라 두 화면의 mm 값이 맞는다.
 *
 *   세로 화각 = 2·atan(12 / f)    f = 12 / tan(세로 화각 / 2)
 *
 * 슬라이더는 12~200mm(세로 화각 약 90°~6.9°)를 로그 눈금으로 펼쳐 광각 쪽도 망원 쪽만큼 세밀하게
 * 움직인다. 눈금은 사진에서 흔히 쓰는 14·24·35·50·85·135·200mm이고, 끌 때만 가까운 눈금에 붙는다.
 */

export const CHARACTER_LENS_SENSOR_HEIGHT_MM = 24;
export const CHARACTER_LENS_MIN_MM = 12;
export const CHARACTER_LENS_MAX_MM = 200;
export const CHARACTER_LENS_DEFAULT_MM = 50;
/** 사진에서 흔히 쓰는 표준 초점거리(슬라이더 눈금 · 큰 걸음). */
export const CHARACTER_LENS_STANDARD_MM: readonly number[] = Object.freeze([14, 24, 35, 50, 85, 135, 200]);
/** 슬라이더 위치 단위 수(0 = 최소 mm, 이 값 = 최대 mm). */
export const CHARACTER_LENS_SLIDER_STEPS = 1000;
/** 끌기가 눈금에 붙는 거리(슬라이더 전체 길이 대비). 50mm 근처에서는 약 ±3.4%다. */
export const CHARACTER_LENS_SNAP_FRACTION = 0.012;

const HALF_SENSOR_MM = CHARACTER_LENS_SENSOR_HEIGHT_MM / 2;
const LOG_SPAN = Math.log(CHARACTER_LENS_MAX_MM / CHARACTER_LENS_MIN_MM);
const EPSILON = 1e-9;

/** 35mm 환산 초점거리(mm) → 세로 화각(도). */
export function characterLensFocalToFovDeg(focalMm: number): number {
  if (!Number.isFinite(focalMm) || focalMm <= 0) throw new RangeError("초점거리는 0보다 큰 유한한 값이어야 해요.");
  return (2 * Math.atan(HALF_SENSOR_MM / focalMm) * 180) / Math.PI;
}

/** 세로 화각(도) → 35mm 환산 초점거리(mm). */
export function characterLensFovToFocalMm(fovDeg: number): number {
  if (!Number.isFinite(fovDeg) || fovDeg <= 0 || fovDeg >= 180) throw new RangeError("세로 화각은 0°보다 크고 180°보다 작아야 해요.");
  return HALF_SENSOR_MM / Math.tan((fovDeg * Math.PI) / 360);
}

export function clampCharacterLensFocal(focalMm: number): number {
  if (Number.isNaN(focalMm)) return CHARACTER_LENS_DEFAULT_MM;
  return Math.min(CHARACTER_LENS_MAX_MM, Math.max(CHARACTER_LENS_MIN_MM, focalMm));
}

/** 표시·저장용으로 0.1mm 단위에 맞춘다. */
export function roundCharacterLensFocal(focalMm: number): number {
  return Math.round(focalMm * 10) / 10;
}

/**
 * 저장돼 있던 값이나 입력값을 렌즈 범위 안의 mm로 읽는다. 이전 초점거리 선택 상자는 숫자 문자열
 * ("35")을 썼고 "35mm"처럼 단위가 붙은 값도 받는다. 읽을 수 없으면 기본값 50mm를 쓴다.
 */
export function normalizeCharacterLensFocal(value: unknown, fallback = CHARACTER_LENS_DEFAULT_MM): number {
  let parsed = Number.NaN;
  if (typeof value === "number") parsed = value;
  else if (typeof value === "string") {
    const match = /^\s*(\d+(?:\.\d+)?)\s*(?:mm)?\s*$/iu.exec(value);
    if (match) parsed = Number(match[1]);
  }
  if (!Number.isFinite(parsed) || parsed <= 0) return clampCharacterLensFocal(fallback);
  return roundCharacterLensFocal(clampCharacterLensFocal(parsed));
}

/** mm → 로그 슬라이더 위치(0 ~ CHARACTER_LENS_SLIDER_STEPS, 실수). */
export function characterLensSliderPosition(focalMm: number): number {
  const focal = clampCharacterLensFocal(focalMm);
  return (Math.log(focal / CHARACTER_LENS_MIN_MM) / LOG_SPAN) * CHARACTER_LENS_SLIDER_STEPS;
}

/** 로그 슬라이더 위치 → mm. 범위 밖 위치는 양 끝으로 붙인다. */
export function characterLensFocalAtSliderPosition(position: number): number {
  if (!Number.isFinite(position)) return CHARACTER_LENS_DEFAULT_MM;
  const fraction = position / CHARACTER_LENS_SLIDER_STEPS;
  // 양 끝은 지수 계산의 반올림 오차 없이 정확히 범위 끝 값이 되게 한다.
  if (fraction <= 0) return CHARACTER_LENS_MIN_MM;
  if (fraction >= 1) return CHARACTER_LENS_MAX_MM;
  return clampCharacterLensFocal(CHARACTER_LENS_MIN_MM * Math.exp(fraction * LOG_SPAN));
}

/** 끌어서 고른 값이 표준 눈금 가까이면 그 눈금으로 붙인다. 아니면 그대로 둔다. */
export function snapCharacterLensFocal(focalMm: number): number {
  const position = characterLensSliderPosition(focalMm);
  const tolerance = CHARACTER_LENS_SNAP_FRACTION * CHARACTER_LENS_SLIDER_STEPS;
  let best: number | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const standard of CHARACTER_LENS_STANDARD_MM) {
    const distance = Math.abs(characterLensSliderPosition(standard) - position);
    if (distance <= tolerance && distance < bestDistance) {
      best = standard;
      bestDistance = distance;
    }
  }
  return best ?? clampCharacterLensFocal(focalMm);
}

export type CharacterLensStepSize = "fine" | "standard";

/**
 * 키보드 조절 한 걸음. `fine`은 다음 정수 mm(1mm), `standard`는 다음 표준 초점거리로 간다.
 * 표준 눈금이 더 없으면 범위 끝(12mm·200mm)에서 멈춘다.
 */
export function stepCharacterLensFocal(focalMm: number, direction: 1 | -1, size: CharacterLensStepSize = "fine"): number {
  const focal = clampCharacterLensFocal(focalMm);
  if (size === "fine") {
    const next = direction > 0 ? Math.floor(focal + EPSILON) + 1 : Math.ceil(focal - EPSILON) - 1;
    return clampCharacterLensFocal(next);
  }
  if (direction > 0) {
    return CHARACTER_LENS_STANDARD_MM.find((standard) => standard > focal + EPSILON) ?? CHARACTER_LENS_MAX_MM;
  }
  const below = CHARACTER_LENS_STANDARD_MM.filter((standard) => standard < focal - EPSILON);
  return below.at(-1) ?? CHARACTER_LENS_MIN_MM;
}

/** "50mm", "44.8mm"처럼 0.1mm까지 보여 준다. */
export function formatCharacterLensFocal(focalMm: number): string {
  const rounded = roundCharacterLensFocal(focalMm);
  return `${Number.isInteger(rounded) ? rounded.toFixed(0) : rounded.toFixed(1)}mm`;
}

/** "27.0°"처럼 소수 한 자리 도로 보여 준다. */
export function formatCharacterLensFov(fovDeg: number): string {
  return `${fovDeg.toFixed(1)}°`;
}

/** 원근 카메라처럼 `fov`와 `updateProjectionMatrix`를 가진 대상. */
export interface CharacterLensCameraLike {
  fov: number;
  updateProjectionMatrix: () => void;
}

function isLensCamera(value: unknown): value is CharacterLensCameraLike {
  if (typeof value !== "object" || value === null) return false;
  return "fov" in value && typeof value.fov === "number"
    && "updateProjectionMatrix" in value && typeof value.updateProjectionMatrix === "function";
}

/**
 * 카메라 위치는 그대로 두고 화각만 바꾼다(피사체 크기 유지 없이). 원근 카메라가 아니면 아무것도 하지 않고
 * false를 돌려준다.
 */
export function applyCharacterLensFocalToCamera(camera: unknown, focalMm: number): boolean {
  if (!isLensCamera(camera)) return false;
  camera.fov = characterLensFocalToFovDeg(clampCharacterLensFocal(focalMm));
  camera.updateProjectionMatrix();
  return true;
}
