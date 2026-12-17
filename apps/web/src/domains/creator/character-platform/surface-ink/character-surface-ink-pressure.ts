/**
 * 3D 펜선 가상 필압(G03). 마우스 · 트랙패드 · 손가락은 필압이 없으므로 화면 속도로 필압을 만든다 — 천천히 그을수록
 * 굵고, 빠르게 그을수록 가늘다. 필압을 주는 펜(`pointerType === "pen"` 이고 값이 0 보다 큼)은 실제 값을 그대로 쓴다.
 *
 *   pressure(v) = min + (max − min) · exp(−v / v0)        v: 화면 속도(px/ms)
 *
 * 기본값은 min 0.22 · max 0.9 · v0 0.7 px/ms 라 보통 빠르기(0.7 px/ms 안팎)에서 중간 필압(≈ 0.47)이 된다.
 * 속도는 거리 솎기 전의 포인터 이벤트(clientX/Y · timeStamp)에서 재고, 이벤트 간격이 고르지 않아 생기는 떨림은
 * 기존 붓 입력의 1€ 필터(`brush/studio-stroke-one-euro.ts`)로 거른 뒤 필압으로 바꾼다. 속도 한 값만 거르므로
 * 필터의 y 는 늘 0 이다. 필터 값은 minCutoff 1.2 Hz · β 0.3 · dCutoff 1 Hz 다.
 *
 * 획을 마치면 양끝을 화면 거리 28 px 에 걸쳐 바닥 0.25 까지 부드럽게(smoothstep) 줄여 펜을 대고 떼는 모양을 흉내
 * 낸다(표면점의 `pressure` 에 곱한다).
 *
 * 순수 모듈이다(three · DOM 없음). 상태는 한 획 동안 호출한 쪽이 들고 있다가 다음 표본과 함께 넘긴다.
 */
import {
  createStudioStrokeOneEuroV1State,
  filterStudioStrokeOneEuroV1,
  type StudioStrokeOneEuroV1Options,
  type StudioStrokeOneEuroV1State,
} from "../../brush/studio-stroke-one-euro";

/** 설정 '마우스 필압 흉내'. `auto` 면 필압 없는 포인터에 가상 필압을 쓰고, `off` 면 쓰지 않는다. */
export type CharacterInkPressureMode = "auto" | "off";

export const CHARACTER_INK_DEFAULT_PRESSURE_MODE: CharacterInkPressureMode = "auto";

export interface CharacterInkVirtualPressureOptions {
  readonly minimum: number;
  readonly maximum: number;
  /** 필압의 굵은 쪽 여유가 1/e 로 줄어드는 화면 속도(px/ms). 첫 점도 이 속도로 본다. */
  readonly speedScale: number;
}

export const CHARACTER_INK_VIRTUAL_PRESSURE_DEFAULTS: CharacterInkVirtualPressureOptions = Object.freeze({
  minimum: 0.22,
  maximum: 0.9,
  speedScale: 0.7,
});

/** 화면 속도(px/ms)를 거르는 1€ 필터 값. */
export const CHARACTER_INK_SPEED_FILTER_DEFAULTS: StudioStrokeOneEuroV1Options = Object.freeze({
  minCutoffHz: 1.2,
  beta: 0.3,
  derivativeCutoffHz: 1,
});

/** 거리 솎기 전의 포인터 표본. 화면 좌표(CSS px)와 이벤트 시각(ms). */
export interface CharacterInkPointerSample {
  readonly x: number;
  readonly y: number;
  readonly timeStamp: number;
}

export interface CharacterInkVirtualPressureState {
  /** 속도를 잰 마지막 표본. */
  readonly last: CharacterInkPointerSample;
  /** 화면 속도를 거르는 1€ 필터 상태(x 가 속도). */
  readonly filter: StudioStrokeOneEuroV1State;
  readonly pressure: number;
}

export interface CharacterInkVirtualPressureStep {
  readonly pressure: number;
  /** 다음 표본과 함께 넘길 상태. 아직 쓸 만한 표본이 없으면 null. */
  readonly state: CharacterInkVirtualPressureState | null;
}

export interface CharacterInkVirtualPressureStepOptions {
  readonly pressure?: CharacterInkVirtualPressureOptions;
  readonly filter?: StudioStrokeOneEuroV1Options;
}

function clampUnit(value: number): number {
  return Math.min(1, Math.max(0, value));
}

/** 화면 속도(px/ms)에서 필압. 느릴수록 `maximum`, 빠를수록 `minimum` 에 가깝다. 숫자가 아니거나 음수면 0 으로 본다. */
export function characterInkPressureFromSpeed(
  speed: number,
  options: CharacterInkVirtualPressureOptions = CHARACTER_INK_VIRTUAL_PRESSURE_DEFAULTS,
): number {
  const safe = Number.isFinite(speed) ? Math.max(0, speed) : 0;
  return clampUnit(options.minimum + (options.maximum - options.minimum) * Math.exp(-safe / Math.max(1e-6, options.speedScale)));
}

function isUsableSample(sample: CharacterInkPointerSample): boolean {
  return Number.isFinite(sample.x) && Number.isFinite(sample.y) && Number.isFinite(sample.timeStamp);
}

/**
 * 표본 하나를 받아 그 자리의 가상 필압을 낸다. 첫 표본은 속도를 모르므로 `speedScale` 빠르기로 시작한다.
 * 시각이 같거나 거꾸로 간 표본 · 숫자가 아닌 표본은 건너뛰고 앞 상태와 필압을 그대로 돌려준다(다음 표본이 그 사이
 * 움직임까지 한꺼번에 잰다).
 */
export function stepCharacterInkVirtualPressure(
  previous: CharacterInkVirtualPressureState | null,
  sample: CharacterInkPointerSample,
  options: CharacterInkVirtualPressureStepOptions = {},
): CharacterInkVirtualPressureStep {
  const pressureOptions = options.pressure ?? CHARACTER_INK_VIRTUAL_PRESSURE_DEFAULTS;
  if (!isUsableSample(sample)) {
    return Object.freeze({ pressure: previous?.pressure ?? characterInkPressureFromSpeed(pressureOptions.speedScale, pressureOptions), state: previous });
  }
  const last = Object.freeze({ x: sample.x, y: sample.y, timeStamp: sample.timeStamp });
  if (!previous) {
    const pressure = characterInkPressureFromSpeed(pressureOptions.speedScale, pressureOptions);
    const filter = createStudioStrokeOneEuroV1State({ x: pressureOptions.speedScale, y: 0, timeStamp: sample.timeStamp });
    return Object.freeze({ pressure, state: Object.freeze({ last, filter, pressure }) });
  }
  const elapsedMs = sample.timeStamp - previous.last.timeStamp;
  if (!(elapsedMs > 0)) return Object.freeze({ pressure: previous.pressure, state: previous });
  const speed = Math.hypot(sample.x - previous.last.x, sample.y - previous.last.y) / elapsedMs;
  const filtered = filterStudioStrokeOneEuroV1(previous.filter, { x: speed, y: 0, timeStamp: sample.timeStamp }, options.filter ?? CHARACTER_INK_SPEED_FILTER_DEFAULTS);
  const pressure = characterInkPressureFromSpeed(Math.max(0, filtered.point[0]), pressureOptions);
  return Object.freeze({ pressure, state: Object.freeze({ last, filter: filtered.state, pressure }) });
}

export interface CharacterInkEndTaperOptions {
  /** 이 화면 거리(px)에 걸쳐 바닥에서 1 까지 오른다. */
  readonly rampPixels: number;
  /** 양끝 필압 배율. */
  readonly floor: number;
}

/**
 * 스타일의 길이 비율 가늘기(taperStart · taperEnd)는 이 배율과 따로 리본 폭에 또 곱해진다. 그래서 가상 경사는
 * 화면 28 px 로 짧게 두어 양끝이 겹쳐서 지나치게 가늘어지지 않게 한다.
 */
export const CHARACTER_INK_END_TAPER_DEFAULTS: CharacterInkEndTaperOptions = Object.freeze({ rampPixels: 28, floor: 0.25 });

function smoothstep(edge: number, value: number): number {
  const t = clampUnit(value / Math.max(1e-6, edge));
  return t * t * (3 - 2 * t);
}

/**
 * 획 양끝의 필압 배율. `points` 는 표면점마다의 화면 위치이고, 화면 위 누적 거리로 경사를 잰다. 짧은 획은 양쪽
 * 경사가 겹치며 작은 쪽을 쓴다. 돌려주는 배열 길이는 `points` 와 같다.
 */
export function characterInkEndTaperFactors(
  points: readonly { readonly x: number; readonly y: number }[],
  options: CharacterInkEndTaperOptions = CHARACTER_INK_END_TAPER_DEFAULTS,
): readonly number[] {
  const travelled: number[] = [];
  let distance = 0;
  for (const [index, point] of points.entries()) {
    const before = index > 0 ? points[index - 1] : undefined;
    const step = before ? Math.hypot(point.x - before.x, point.y - before.y) : 0;
    distance += Number.isFinite(step) ? step : 0;
    travelled.push(distance);
  }
  const floor = clampUnit(options.floor);
  return Object.freeze(travelled.map((along) => {
    const ramp = Math.min(smoothstep(options.rampPixels, along), smoothstep(options.rampPixels, distance - along));
    return floor + (1 - floor) * ramp;
  }));
}

/**
 * 표면점(또는 `pressure` 를 가진 무엇이든)의 필압에 양끝 배율을 곱한다. 다른 값은 그대로이고, 배율이 없는 자리는
 * 1 로 본다. 0 ~ 1 밖으로 나가지 않는다. 가상 필압으로 그린 획에만 쓴다.
 */
export function applyCharacterInkEndTaper<T extends { readonly pressure: number }>(
  items: readonly T[],
  points: readonly { readonly x: number; readonly y: number }[],
  options: CharacterInkEndTaperOptions = CHARACTER_INK_END_TAPER_DEFAULTS,
): readonly T[] {
  const factors = characterInkEndTaperFactors(points, options);
  return Object.freeze(items.map((item, index) => {
    const pressure = clampUnit(item.pressure * (factors[index] ?? 1));
    return pressure === item.pressure ? item : { ...item, pressure };
  }));
}

/** 이 포인터가 실제 필압을 주는지. 펜이고 0 보다 큰 값이 와야 한다. */
export function characterInkHasRealPressure(event: Pick<PointerEvent, "pointerType" | "pressure">): boolean {
  return event.pointerType === "pen" && Number.isFinite(event.pressure) && event.pressure > 0;
}

/** 이 획에 가상 필압을 쓸지. 한 획 안에서 섞이지 않게 누르는 순간(pointerdown) 한 번만 정한다. */
export function characterInkUsesVirtualPressure(
  mode: CharacterInkPressureMode,
  event: Pick<PointerEvent, "pointerType" | "pressure">,
): boolean {
  return mode === "auto" && !characterInkHasRealPressure(event);
}
