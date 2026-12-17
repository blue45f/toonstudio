/**
 * 선택 범위 안쪽 플래시의 설정 값 표(범위·간격·기본값)와 검증.
 *
 * 조절기 화면, Worker 요청 검증, 계산 코어가 같은 표를 쓰도록 한곳에 둔다. 범위와 기본값은 ToonStudio 가
 * 정한 값이다. 무작위 모양 번호(seed)는 슬라이더가 아니라 "다른 모양" 단추로만 바꾼다.
 */
import { EXACT_SELECTION_MAX_AXIS, EXACT_SELECTION_MAX_PIXELS } from "./studio-selection-exact-mask";

export interface StudioSelectionInnerFlashOptions {
  /** 선 길이: 경계에서 그 자리의 가운데(가장 깊은 곳)까지 거리의 몇 %인지. */
  readonly lengthPercent: number;
  /** 선마다 길이를 짧게 흔드는 정도(%). */
  readonly lengthJitter: number;
  /** 가장 굵은 곳의 선 굵기(px). */
  readonly lineWidthPx: number;
  /** 경계 100px 당 선 수. */
  readonly density: number;
  /** 선 사이 간격을 흔드는 정도(%). */
  readonly densityJitter: number;
  /** 선 시작점을 경계에서 안쪽으로 미는 정도(%). */
  readonly offsetJitter: number;
  /** 가장 굵은 곳의 위치(0 은 경계 쪽 끝, 100 은 안쪽 끝). */
  readonly taperPosition: number;
  /** 무작위 모양 번호(0 이상 2^32 미만 정수). 같은 번호와 같은 설정은 늘 같은 모양을 만든다. */
  readonly seed: number;
}

export type StudioSelectionInnerFlashSliderKey = Exclude<keyof StudioSelectionInnerFlashOptions, "seed">;

export interface StudioSelectionInnerFlashRange {
  readonly min: number;
  readonly max: number;
  readonly step: number;
}

/** 크기와 함께 Worker 로 보내는 계산 입력. */
export interface StudioSelectionInnerFlashGeometry {
  readonly width: number;
  readonly height: number;
  readonly flash: StudioSelectionInnerFlashOptions;
}

const range = (min: number, max: number, step: number): StudioSelectionInnerFlashRange => Object.freeze({ min, max, step });

/** 조절기에 보이는 순서. */
export const STUDIO_SELECTION_INNER_FLASH_SLIDER_KEYS: readonly StudioSelectionInnerFlashSliderKey[] = Object.freeze([
  "lengthPercent",
  "lengthJitter",
  "lineWidthPx",
  "density",
  "densityJitter",
  "offsetJitter",
  "taperPosition",
]);

export const STUDIO_SELECTION_INNER_FLASH_RANGES: Readonly<Record<StudioSelectionInnerFlashSliderKey, StudioSelectionInnerFlashRange>> = Object.freeze({
  lengthPercent: range(5, 100, 1),
  lengthJitter: range(0, 100, 1),
  lineWidthPx: range(0.5, 32, 0.5),
  density: range(1, 50, 1),
  densityJitter: range(0, 100, 1),
  offsetJitter: range(0, 100, 1),
  taperPosition: range(0, 100, 1),
});

export const STUDIO_SELECTION_INNER_FLASH_MAX_SEED = 0xffff_ffff;

export const STUDIO_SELECTION_INNER_FLASH_DEFAULTS: StudioSelectionInnerFlashOptions = Object.freeze({
  lengthPercent: 45,
  lengthJitter: 35,
  lineWidthPx: 3,
  density: 12,
  densityJitter: 25,
  offsetJitter: 0,
  taperPosition: 10,
  seed: 1,
});

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return value !== null && typeof value === "object";
}

/** 슬라이더 값은 모두 범위 안의 유한한 수, 모양 번호는 범위 안의 정수여야 한다. 다른 키는 보지 않는다. */
export function isStudioSelectionInnerFlashOptions(value: unknown): value is StudioSelectionInnerFlashOptions {
  if (!isRecord(value)) return false;
  for (const key of STUDIO_SELECTION_INNER_FLASH_SLIDER_KEYS) {
    const field = value[key];
    const { min, max } = STUDIO_SELECTION_INNER_FLASH_RANGES[key];
    if (typeof field !== "number" || !Number.isFinite(field) || field < min || field > max) return false;
  }
  const seed = value.seed;
  return typeof seed === "number" && Number.isInteger(seed) && seed >= 0 && seed <= STUDIO_SELECTION_INNER_FLASH_MAX_SEED;
}

/** 슬라이더 값을 범위 안으로 맞춘다. 수가 아니면 기본값을 쓴다. */
export function clampStudioSelectionInnerFlashSlider(key: StudioSelectionInnerFlashSliderKey, value: number): number {
  if (!Number.isFinite(value)) return STUDIO_SELECTION_INNER_FLASH_DEFAULTS[key];
  const { min, max } = STUDIO_SELECTION_INNER_FLASH_RANGES[key];
  return Math.min(max, Math.max(min, value));
}

/** "다른 모양"이 고르는 다음 모양 번호. 끝 번호 다음은 0 으로 돌아간다. */
export function nextStudioSelectionInnerFlashSeed(seed: number): number {
  return (seed + 1) >>> 0;
}

/** 크기는 정확 선택 마스크 한도 안의 정수, 설정은 위 검증을 지나야 한다. */
export function isStudioSelectionInnerFlashGeometry(value: StudioSelectionInnerFlashGeometry): boolean {
  if (!Number.isSafeInteger(value.width) || !Number.isSafeInteger(value.height) || value.width < 1 || value.height < 1) return false;
  if (value.width > EXACT_SELECTION_MAX_AXIS || value.height > EXACT_SELECTION_MAX_AXIS) return false;
  return value.width * value.height <= EXACT_SELECTION_MAX_PIXELS && isStudioSelectionInnerFlashOptions(value.flash);
}
