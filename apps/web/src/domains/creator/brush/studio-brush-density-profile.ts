/**
 * 거리 농도 곡선 — 획의 시작·중간·끝 농도를 정해 두고 그은 거리에 따라 부드럽게 잇는다.
 *
 * 공개 문서만 근거로 한 독자 구현이다.
 * - ibisPaint 강좌 "브러시 파라미터 상세"는 시작·중간·끝의 흐려짐 정도와, 흐려짐을 무작위로 만들되
 *   그만큼 덜 흐려지게 하는 흔들림을 설명한다. 이 모듈은 그중 농도만 다룬다.
 *   https://ibispaint.com/lecture/index.jsp?no=118
 * - 세 점을 잇는 식은 F. N. Fritsch, R. E. Carlson, "Monotone Piecewise Cubic Interpolation",
 *   SIAM J. Numer. Anal. 17(2), 1980 의 단조 3차 보간이다.
 *
 * 공개 문서가 정하지 않아 ToonStudio 가 정한 것
 * - 거리는 브러시 크기의 배수로 잰다. 크기를 바꿔도 같은 모양으로 늘고 줄며 화면 확대와 무관하다.
 * - 중간 지점은 끝 지점까지 거리의 비율이고, 끝 지점을 지나면 끝 농도를 유지한다.
 * - 곡선은 꺾이지 않고, 두 점 사이에서 두 점의 농도를 벗어나지 않는다.
 * - 흔들림은 덜 흐려지는 쪽으로만 움직인다. 곡선보다 흐린 도장은 나오지 않는다.
 * - 농도는 도장 하나가 아니라 겹쳐 찍힌 획이 보이는 진하기다. 겹치는 만큼 도장 농도를 더 낮춘다.
 * - 기본값과 범위.
 *
 * 계약
 * - 꺼져 있고 손대지 않은 설정은 정규화 결과에서 키 자체가 빠진다. 기존 문서·프리셋의 정본 JSON 과
 *   도장 계획이 바이트 단위로 같다. 값을 바꾼 뒤 끄면 값이 남아 다시 켤 때 그대로 돌아온다.
 * - 도장 농도 = 필압·속도·기울기 농도 × 테이퍼 × (획 진행 감쇠 × 겹침을 셈한 거리 농도). 곡선이 없거나
 *   꺼져 있으면 획 진행 감쇠 값을 그대로 돌려준다. 크기·위치·간격·흐름·색은 바꾸지 않는다.
 * - 거리·획 시드·도장 번호와 그 도장의 모양·간격·방향만으로 정해진다(Math.random·시각 없음). 라이브·재생·
 *   내보내기·협업이 같은 값을 쓴다. 겹침 보정의 pow·sin 은 브라우저마다 마지막 자리 반올림만 다를 수 있다.
 */
import {
  studioBrushStampOverlap,
  type StudioBrushOverlapStamp,
  type StudioBrushStampOverlapSettings,
} from "./studio-brush-stamp-overlap";
import { studioBrushStrokeFalloffOpacity } from "./studio-brush-stroke-falloff";

/** 저장·편집 입력. 빠진 값은 기본값이 된다. */
export interface StudioBrushDensityProfileSettings {
  readonly enabled?: boolean;
  /** 거리 0의 농도(0..1). */
  readonly start?: number;
  /** 중간 지점의 농도(0..1). */
  readonly middle?: number;
  /** 끝 지점과 그 뒤의 농도(0..1). */
  readonly end?: number;
  /** 중간 지점의 자리 — 끝 지점까지 거리의 비율. */
  readonly middlePosition?: number;
  /** 끝 지점까지의 거리 — 브러시 크기의 배수. */
  readonly endDistance?: number;
  /** 도장마다 농도를 덜 흐린 쪽으로 흔드는 정도(0..1). */
  readonly jitter?: number;
}

/** 정규화 결과. 일곱 키가 언제나 이 순서로 모두 있다. */
export interface NormalizedStudioBrushDensityProfile {
  readonly enabled: boolean;
  readonly start: number;
  readonly middle: number;
  readonly end: number;
  readonly middlePosition: number;
  readonly endDistance: number;
  readonly jitter: number;
}

export const STUDIO_BRUSH_DENSITY_PROFILE_LIMITS = Object.freeze({
  density: Object.freeze({ min: 0, max: 1, step: 0.01 }),
  middlePosition: Object.freeze({ min: 0.05, max: 0.95, step: 0.01 }),
  endDistance: Object.freeze({ min: 1, max: 200, step: 1 }),
  jitter: Object.freeze({ min: 0, max: 1, step: 0.01 }),
});

/** 처음 켰을 때의 값이기도 하다. */
export const STUDIO_BRUSH_DENSITY_PROFILE_DEFAULTS: NormalizedStudioBrushDensityProfile = Object.freeze({
  enabled: false,
  start: 1,
  middle: 0.6,
  end: 0.2,
  middlePosition: 0.5,
  endDistance: 20,
  jitter: 0,
});

/** `STUDIO_BRUSH_DYNAMICS_PROPERTY_LIMITS.width.min` 과 같은 값. 순환 import 를 피하려고 여기 다시 적는다. */
const MIN_AXIS_WIDTH = 0.05;
/** 다른 소금과 겹치지 않는 농도 흔들림 전용 영역(크기·산포·뒤집기 무작위와 상관이 없어야 한다). */
const DENSITY_JITTER_SALT = 0x1d87_2b41;

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function clampedOr(
  value: unknown,
  fallback: number,
  { min, max }: { readonly min: number; readonly max: number },
): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

/** 어떤 값이 와도 범위 안의 완전한 설정으로 만든다. */
export function normalizeStudioBrushDensityProfile(value: unknown): NormalizedStudioBrushDensityProfile {
  const source = isRecord(value) ? value : {};
  const limits = STUDIO_BRUSH_DENSITY_PROFILE_LIMITS;
  const defaults = STUDIO_BRUSH_DENSITY_PROFILE_DEFAULTS;
  return {
    enabled: source.enabled === true,
    start: clampedOr(source.start, defaults.start, limits.density),
    middle: clampedOr(source.middle, defaults.middle, limits.density),
    end: clampedOr(source.end, defaults.end, limits.density),
    middlePosition: clampedOr(source.middlePosition, defaults.middlePosition, limits.middlePosition),
    endDistance: clampedOr(source.endDistance, defaults.endDistance, limits.endDistance),
    jitter: clampedOr(source.jitter, defaults.jitter, limits.jitter),
  };
}

function isUntouchedOff(profile: NormalizedStudioBrushDensityProfile): boolean {
  const defaults = STUDIO_BRUSH_DENSITY_PROFILE_DEFAULTS;
  return !profile.enabled
    && profile.start === defaults.start
    && profile.middle === defaults.middle
    && profile.end === defaults.end
    && profile.middlePosition === defaults.middlePosition
    && profile.endDistance === defaults.endDistance
    && profile.jitter === defaults.jitter;
}

/** 동역학 정규화가 펼쳐 넣는 칸. 꺼져 있고 손대지 않았으면 빈 객체라 예전 정본 JSON 이 바뀌지 않는다. */
export function studioBrushDensityProfileField(
  value: unknown,
): { densityProfile?: NormalizedStudioBrushDensityProfile } {
  if (!isRecord(value)) return {};
  const densityProfile = normalizeStudioBrushDensityProfile(value);
  return isUntouchedOff(densityProfile) ? {} : { densityProfile };
}

/** 구간 안 비율 `t`(0..1)의 3차 에르미트 값. `m0`·`m1`은 양 끝 기울기, `h`는 구간 길이다. */
function hermite(y0: number, y1: number, m0: number, m1: number, h: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return y0 + (y1 - y0) * (3 * t2 - 2 * t3) + h * (m0 * (t3 - 2 * t2 + t) + m1 * (t3 - t2));
}

/**
 * 획 시작에서 `brushSizes`(브러시 크기의 배수)만큼 떨어진 곳의 곡선 값. 세 점에서는 정확히 그 농도다.
 */
export function studioBrushDensityProfileAt(
  profile: NormalizedStudioBrushDensityProfile,
  brushSizes: number,
): number {
  const { start, middle, end, middlePosition, endDistance } = profile;
  if (!(brushSizes > 0)) return start;
  if (brushSizes >= endDistance) return end;
  // 두 구간 길이는 범위 제한 덕분에 언제나 0.05 이상이다.
  const h0 = middlePosition * endDistance;
  const h1 = endDistance - h0;
  const d0 = (middle - start) / h0;
  const d1 = (end - middle) / h1;
  // 두 구간이 같은 방향일 때만 기울기를 잇는다(길이 가중 조화 평균). 방향이 바뀌는 점은 평평하게 둔다.
  const slope = d0 * d1 > 0 ? (3 * (h0 + h1)) / ((2 * h1 + h0) / d0 + (h1 + 2 * h0) / d1) : 0;
  const value = brushSizes < h0
    ? hermite(start, middle, 0, slope, h0, brushSizes / h0)
    : hermite(middle, end, slope, 0, h1, (brushSizes - h0) / h1);
  return Math.min(1, Math.max(0, value));
}

/** 시드·도장 번호·소금으로 정해지는 [0, 1) 값. 정수 해시(lowbias32 계열)라 플랫폼과 무관하다. */
function seededUnit(seed: number, key: number, salt: number): number {
  let value = (seed ^ Math.imul((key + 1) >>> 0, 0x9e37_79b1) ^ salt) >>> 0;
  value ^= value >>> 16;
  value = Math.imul(value, 0x7feb_352d);
  value ^= value >>> 15;
  value = Math.imul(value, 0x846c_a68b);
  value ^= value >>> 16;
  return (value >>> 0) / 0x1_0000_0000;
}

/** 도장 하나의 농도. 흔들림은 곡선 값과 1 사이에서만 움직이므로 진한 곳은 그대로 진하다. */
export function studioBrushDensityProfileForDab(
  profile: NormalizedStudioBrushDensityProfile,
  brushSizes: number,
  seed: number,
  dabIndex: number,
): number {
  const curve = studioBrushDensityProfileAt(profile, brushSizes);
  if (curve >= 1 || profile.jitter <= 0) return curve;
  const unit = seededUnit(seed >>> 0, Math.max(0, Math.trunc(dabIndex)), DENSITY_JITTER_SALT);
  return curve + (1 - curve) * profile.jitter * unit;
}

/** 정규화한 동역학 설정에서 이 모듈이 읽는 부분. 타입 파일을 가져오지 않으려고 구조로만 적는다. */
export interface StudioBrushStrokeDistanceOpacitySettings extends StudioBrushStampOverlapSettings {
  readonly strokeFalloff?: number;
  readonly densityProfile?: NormalizedStudioBrushDensityProfile;
  readonly seed: number;
  readonly width: { readonly base: number };
}

/**
 * 획이 원래 농도의 `density`배로 보이게 하는 도장 하나의 농도 배수.
 *
 * 간격이 좁은 브러시는 같은 곳에 도장이 여러 번 겹친다. 도장 농도만 낮추면 겹친 만큼 다시 진해져서, 끝 농도를
 * 20%로 맞춘 펜촉이 84%로 보였다. 겹침 수 n과 도장 농도 a로 원래 농도 1-(1-a)^n을 구하고, 그 `density`배가
 * 되는 도장 농도를 거꾸로 푼다. 도장이 겹치지 않거나 아주 옅으면 결과는 `density` 그대로다.
 */
export function studioBrushDensityStampScale(density: number, alpha: number, overlap: number): number {
  if (!(density > 0 && density < 1) || !(alpha > 0) || !(overlap > 1)) return density;
  const visible = 1 - Math.pow(1 - Math.min(1, alpha), overlap);
  return (1 - Math.pow(1 - density * visible, 1 / overlap)) / alpha;
}

/** 획 시작부터의 거리로 정해지는 농도 배수(획 진행 감쇠 × 거리 농도 곡선). 두 도장 계획기가 함께 쓴다. */
export function studioBrushStrokeDistanceOpacity(
  settings: StudioBrushStrokeDistanceOpacitySettings,
  distance: number,
  dabIndex: number,
  stamp: StudioBrushOverlapStamp,
  direction: number,
  gap?: number,
): number {
  const falloff = studioBrushStrokeFalloffOpacity(settings.strokeFalloff, distance);
  const profile = settings.densityProfile;
  if (profile === undefined || !profile.enabled) return falloff;
  const brushSizes = (distance > 0 ? distance : 0) / Math.max(MIN_AXIS_WIDTH, settings.width.base);
  const density = studioBrushDensityProfileForDab(profile, brushSizes, settings.seed, dabIndex);
  const overlap = studioBrushStampOverlap(settings, stamp, direction, gap);
  return falloff * studioBrushDensityStampScale(density, stamp.opacity * stamp.flow, overlap);
}
