/**
 * 스캐터 개수 — 한 간격 위치에 찍는 도장 수와 그 수의 결정론적 지터.
 *
 * 공개 문서만 근거로 한 독자 구현이다.
 * - Procreate Handbook, Brush Studio Settings › Shape: Count는 "각 지점에서 모양을 한 번보다 많이,
 *   한 번에 최대 16개" 찍고, Count Jitter는 100%일 때 "1과 최대 Count 사이"에서 지점마다 달라진다.
 *   https://help.procreate.com/procreate/handbook/brushes/brush-studio-settings
 * - CLIP STUDIO PAINT 도구 설정 › 살포 효과: 입자 밀도는 브러시 끝에서 뿌리는 패턴 수, 입자 방향은
 *   입자 하나하나의 각도다.
 *   https://www.clip-studio.com/site/gd_en/csp/toolguide/csp_toolguide/100_reference/Brushshape_Sprayingeffect.htm
 * - ibisPaint 강좌 "브러시 파라미터 상세"의 입자 밀도(Particle Density).
 *   https://ibispaint.com/lecture/index.jsp?no=118
 *
 * 계약
 * - 기본값(개수 1·지터 0)은 정규화 결과에서 키 자체가 빠진다. 기존 스냅샷의 정본 JSON과 모든 dab
 *   계획이 바이트 단위로 같다(`studio-brush-scatter-count.test.ts`가 변경 전 지문으로 고정한다).
 * - 위치마다 첫 도장은 예전 dab 그대로이고, 나머지 도장은 그 뒤 인덱스를 차례로 소비한다. 각 도장은
 *   자기 인덱스로 산포 오프셋·크기·각도 지터를 따로 뽑으므로 입자 방향(각도 지터)도 도장마다 다르다.
 *   인덱스가 실제 dab 수와 일치하므로 상한·접두 영수증·라이브와 재생의 예산 계산이 그대로 맞는다.
 * - 지터는 획 시드와 위치 첫 도장 인덱스만으로 정해진다(Math.random 없음). 재생·협업·내보내기가 같다.
 */

export const STUDIO_BRUSH_SCATTER_COUNT_LIMITS = Object.freeze({
  count: Object.freeze({ min: 1, max: 16 }),
  jitter: Object.freeze({ min: 0, max: 1 }),
});

/** 정규화 전후 공통 입력. 정규화 결과에서 각 키는 기본값이면 생략된다. */
export interface StudioBrushScatterCountFields {
  readonly stampsPerPosition?: unknown;
  readonly stampsPerPositionJitter?: unknown;
  readonly scatterLateral?: unknown;
  readonly scatterLinear?: unknown;
  /** Procreate Shape › Flip X·Y / Photoshop Flip Jitter: 도장마다 팁을 가로·세로로 뒤집을 확률(0..1, 1=항상). */
  readonly tipFlipX?: unknown;
  readonly tipFlipY?: unknown;
}

export interface NormalizedStudioBrushScatterCountFields {
  stampsPerPosition?: number;
  stampsPerPositionJitter?: number;
  scatterLateral?: number;
  scatterLinear?: number;
  tipFlipX?: number;
  tipFlipY?: number;
}

/** 다른 소금과 겹치지 않는 개수 지터 전용 영역(크기·산포 등 속성 지터와 상관이 없어야 한다). */
const SCATTER_COUNT_JITTER_SALT = 0x2f8f_5c3b;
/** 팁 뒤집기 무작위 전용 영역(가로·세로가 서로, 그리고 다른 지터와 상관이 없어야 한다). */
const TIP_FLIP_X_SALT = 0x5bd1_e995, TIP_FLIP_Y_SALT = 0x27d4_eb2f;

function finiteOr(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** 시드·위치·소금으로 정해지는 [0, 1) 값. 정수 해시(lowbias32 계열)라 플랫폼과 무관하다. */
function seededUnit(seed: number, key: number, salt: number): number {
  let value = (seed ^ Math.imul((key + 1) >>> 0, 0x9e37_79b1) ^ salt) >>> 0;
  value ^= value >>> 16;
  value = Math.imul(value, 0x7feb_352d);
  value ^= value >>> 15;
  value = Math.imul(value, 0x846c_a68b);
  value ^= value >>> 16;
  return (value >>> 0) / 0x1_0000_0000;
}

/** 위치당 최대 도장 수(1..16, 정수). 키가 없거나 손상되면 1. */
export function studioBrushScatterCountOf(settings: StudioBrushScatterCountFields): number {
  const { min, max } = STUDIO_BRUSH_SCATTER_COUNT_LIMITS.count;
  return Math.round(clamp(finiteOr(settings.stampsPerPosition, min), min, max));
}

/** 개수 지터(0..1). 키가 없거나 손상되면 0. */
export function studioBrushScatterCountJitterOf(settings: StudioBrushScatterCountFields): number {
  const { min, max } = STUDIO_BRUSH_SCATTER_COUNT_LIMITS.jitter;
  return clamp(finiteOr(settings.stampsPerPositionJitter, min), min, max);
}

/**
 * Procreate Stroke path › Jitter Lateral·Linear: 산포 반경 안 흩어짐의 옆(획에 수직)·진행 방향 몫(0..1).
 * 키가 없거나 손상되면 1(예전 둥근 원).
 */
export function studioBrushScatterAxisOf(
  settings: StudioBrushScatterCountFields,
  axis: "scatterLateral" | "scatterLinear",
): number {
  return clamp(finiteOr(settings[axis], 1), 0, 1);
}

/** 산포 오프셋을 진행 방향(도) 기준 진행·옆 성분으로 나눠 몫을 곱한다. 두 몫이 1 이면 그대로다. */
export function studioBrushScatterAxisOffset(
  settings: StudioBrushScatterCountFields,
  offsetX: number,
  offsetY: number,
  directionDegrees: number | undefined,
): readonly [number, number] {
  const lateral = studioBrushScatterAxisOf(settings, "scatterLateral");
  const linear = studioBrushScatterAxisOf(settings, "scatterLinear");
  if (lateral === 1 && linear === 1) return [offsetX, offsetY];
  const radians = (finiteOr(directionDegrees, 0) * Math.PI) / 180, cos = Math.cos(radians), sin = Math.sin(radians);
  const along = (offsetX * cos + offsetY * sin) * linear, across = (offsetY * cos - offsetX * sin) * lateral;
  return [along * cos - across * sin, along * sin + across * cos];
}

/** 팁을 뒤집을 확률(0..1). 키가 없거나 손상되면 0(뒤집지 않음). */
export function studioBrushTipFlipChanceOf(settings: StudioBrushScatterCountFields, axis: "tipFlipX" | "tipFlipY"): number {
  return clamp(finiteOr(settings[axis], 0), 0, 1);
}

const NO_TIP_FLIP = Object.freeze({});

/**
 * 인덱스 `dabIndex` 도장의 뒤집기. 확률 1 은 항상(Procreate Flip X·Y 켬), 그 사이는 시드·인덱스 해시로 정한다(Photoshop Flip
 * Jitter 는 0.5). 둘 다 0 이면 빈 객체라 dab 에 키가 생기지 않는다.
 */
export function studioBrushTipFlipFor(
  settings: StudioBrushScatterCountFields & { readonly seed: number },
  dabIndex: number,
): { readonly flipX?: true; readonly flipY?: true } {
  const chanceX = studioBrushTipFlipChanceOf(settings, "tipFlipX"), chanceY = studioBrushTipFlipChanceOf(settings, "tipFlipY");
  if (chanceX <= 0 && chanceY <= 0) return NO_TIP_FLIP;
  const key = Math.max(0, Math.trunc(dabIndex)), seed = settings.seed >>> 0;
  const flipX = chanceX >= 1 || (chanceX > 0 && seededUnit(seed, key, TIP_FLIP_X_SALT) < chanceX);
  const flipY = chanceY >= 1 || (chanceY > 0 && seededUnit(seed, key, TIP_FLIP_Y_SALT) < chanceY);
  return flipX || flipY ? { ...(flipX ? { flipX: true } : {}), ...(flipY ? { flipY: true } : {}) } : NO_TIP_FLIP;
}

/** 개수가 1이면 지터와 상관없이 항상 한 위치에 한 도장이다. */
export function studioBrushScatterCountIsIdentity(settings: StudioBrushScatterCountFields): boolean {
  return studioBrushScatterCountOf(settings) <= 1;
}

/**
 * 정규화 결과. 기본값 키를 생략해 개수 도입 전 스냅샷의 정본 직렬화를 바꾸지 않는다. 지터는 개수가
 * 1인 동안에도 보존한다(사용자가 개수보다 지터를 먼저 고를 수 있다). 출력은 다시 넣어도 같은 고정점이다.
 */
export function normalizeStudioBrushScatterCountFields(
  source: StudioBrushScatterCountFields,
): NormalizedStudioBrushScatterCountFields {
  const count = studioBrushScatterCountOf(source);
  const jitter = studioBrushScatterCountJitterOf(source);
  const lateral = studioBrushScatterAxisOf(source, "scatterLateral"), linear = studioBrushScatterAxisOf(source, "scatterLinear");
  const flipX = studioBrushTipFlipChanceOf(source, "tipFlipX"), flipY = studioBrushTipFlipChanceOf(source, "tipFlipY");
  return {
    ...(count > 1 ? { stampsPerPosition: count } : {}),
    ...(jitter > 0 ? { stampsPerPositionJitter: jitter } : {}),
    ...(lateral < 1 ? { scatterLateral: lateral } : {}),
    ...(linear < 1 ? { scatterLinear: linear } : {}),
    ...(flipX > 0 ? { tipFlipX: flipX } : {}),
    ...(flipY > 0 ? { tipFlipY: flipY } : {}),
  };
}

/**
 * 첫 도장 인덱스가 `positionIndex`인 위치에 찍을 도장 수(1..개수).
 *
 * 지터 j에서 개수 N을 최대 ⌊u·j·N⌋만큼 줄인다(u는 시드 해시). j=1이면 1..N이 고르게 나오고 j=0이면
 * 항상 N이다 — Procreate Handbook의 Count Jitter 설명과 같은 범위다.
 */
export function resolveStudioBrushScatterStampCount(
  settings: StudioBrushScatterCountFields & { readonly seed: number },
  positionIndex: number,
): number {
  const count = studioBrushScatterCountOf(settings);
  if (count <= 1) return 1;
  const jitter = studioBrushScatterCountJitterOf(settings);
  if (jitter <= 0) return count;
  const unit = seededUnit(settings.seed >>> 0, Math.max(0, Math.trunc(positionIndex)), SCATTER_COUNT_JITTER_SALT);
  return Math.max(1, count - Math.floor(unit * jitter * count));
}

/**
 * 한 위치의 나머지 도장을 `[firstIndex, endIndex)` 인덱스로 만든다. `stampAt`은 같은 위치·표본에서
 * 주어진 인덱스의 dab을 계산하고, 직전 도장을 받아 세그먼트 영수증을 이어 붙인다. 하나라도 유한하지
 * 않으면 null — 호출자는 기존 실패 경로(`numeric-overflow`)로 닫는다.
 */
export function planStudioBrushScatterExtraStamps<Dab>(
  primary: Dab,
  firstIndex: number,
  endIndex: number,
  stampAt: (index: number, previous: Dab) => Dab | null,
): Dab[] | null {
  const stamps: Dab[] = [];
  let previous = primary;
  for (let index = firstIndex; index < endIndex; index += 1) {
    const stamp = stampAt(index, previous);
    if (stamp === null) return null;
    stamps.push(stamp);
    previous = stamp;
  }
  return stamps;
}

/**
 * 엔진 믹스의 "산포" 구획을 옮길 때 쓰는 명시 패치. 원본에 개수가 없으면 1·0으로 덮어써 현재 브러시의
 * 개수를 지우고, 정규화가 기본값 키를 다시 생략한다.
 */
export function studioBrushScatterCountSectionOf(
  source: StudioBrushScatterCountFields,
): { stampsPerPosition: number; stampsPerPositionJitter: number; scatterLateral: number; scatterLinear: number } {
  return {
    stampsPerPosition: studioBrushScatterCountOf(source),
    stampsPerPositionJitter: studioBrushScatterCountJitterOf(source),
    scatterLateral: studioBrushScatterAxisOf(source, "scatterLateral"),
    scatterLinear: studioBrushScatterAxisOf(source, "scatterLinear"),
  };
}
