/**
 * 3D 펜선 가상 필압(G03). 마우스 · 트랙패드 · 손가락은 필압이 없으므로 화면 속도로 필압을 만든다 — 천천히 그을수록
 * 굵고, 빠르게 그을수록 가늘다. 펜(`pointerType === "pen"`)은 실제 필압을 그대로 쓴다.
 *
 *   raw(v) = min + (max − min) · exp(−v / v0)        v: 화면 속도(px/ms)
 *
 * 기본값은 min 0.22 · max 0.9 · v0 0.7 px/ms 라 보통 빠르기(0.7 px/ms 안팎)에서 중간 필압(≈ 0.47)이 된다.
 * 포인터 이벤트 간격이 고르지 않아 생기는 떨림은 1€ 필터(Casiez · Roussel · Vogel, CHI 2012)로 거른다:
 *
 *   α(fc, dt) = 1 / (1 + τ / dt), τ = 1 / (2π · fc)
 *   fc = minCutoff + β · |ẋ|   (ẋ 는 dCutoff 로 거른 변화율)
 *
 * 필터 값은 minCutoff 1.2 Hz · β 0.3 · dCutoff 1 Hz 다. 획을 마치면 양끝을 화면 거리 28 px 에 걸쳐 바닥 0.25 까지
 * 부드럽게(smoothstep) 줄여 펜을 대고 떼는 모양을 흉내 낸다. 스타일의 길이 비율 테이퍼와는 따로 곱해진다.
 */

export interface CharacterInkOneEuroOptions {
  /** 최소 차단 주파수(Hz). 낮을수록 느린 움직임의 떨림을 더 거른다. */
  readonly minCutoff: number;
  /** 속도 계수. 클수록 빠른 변화에 늦지 않게 따라간다. */
  readonly beta: number;
  /** 변화율을 거르는 차단 주파수(Hz). */
  readonly derivativeCutoff: number;
}

export const CHARACTER_INK_ONE_EURO_DEFAULTS: CharacterInkOneEuroOptions = Object.freeze({
  minCutoff: 1.2,
  beta: 0.3,
  derivativeCutoff: 1,
});

export interface CharacterInkOneEuroFilter {
  /** `timestampMs` 는 단조 증가해야 한다. 같거나 거꾸로 가면 1 ms 로 본다. */
  readonly filter: (value: number, timestampMs: number) => number;
  readonly reset: () => void;
}

function smoothingFactor(cutoff: number, seconds: number): number {
  const tau = 1 / (2 * Math.PI * Math.max(1e-6, cutoff));
  return 1 / (1 + tau / seconds);
}

export function createCharacterInkOneEuroFilter(
  options: CharacterInkOneEuroOptions = CHARACTER_INK_ONE_EURO_DEFAULTS,
): CharacterInkOneEuroFilter {
  let previous: { value: number; derivative: number; time: number } | null = null;
  return Object.freeze({
    filter(value: number, timestampMs: number): number {
      if (!Number.isFinite(value)) return previous?.value ?? 0;
      if (!previous || !Number.isFinite(timestampMs)) {
        previous = { value, derivative: 0, time: Number.isFinite(timestampMs) ? timestampMs : 0 };
        return value;
      }
      const seconds = Math.max(0.001, (timestampMs - previous.time) / 1000);
      const rawDerivative = (value - previous.value) / seconds;
      const derivative = previous.derivative + smoothingFactor(options.derivativeCutoff, seconds) * (rawDerivative - previous.derivative);
      const cutoff = options.minCutoff + options.beta * Math.abs(derivative);
      const filtered = previous.value + smoothingFactor(cutoff, seconds) * (value - previous.value);
      previous = { value: filtered, derivative, time: Math.max(previous.time + 1, timestampMs) };
      return filtered;
    },
    reset() { previous = null; },
  });
}

export interface CharacterInkVirtualPressureOptions {
  readonly minimum: number;
  readonly maximum: number;
  /** 필압이 1/e 로 줄어드는 화면 속도(px/ms). */
  readonly speedScale: number;
}

export const CHARACTER_INK_VIRTUAL_PRESSURE_DEFAULTS: CharacterInkVirtualPressureOptions = Object.freeze({
  minimum: 0.22,
  maximum: 0.9,
  speedScale: 0.7,
});

/** 화면 속도(px/ms)에서 거르기 전 필압. 느릴수록 1 에 가깝다. */
export function characterInkPressureFromSpeed(
  speed: number,
  options: CharacterInkVirtualPressureOptions = CHARACTER_INK_VIRTUAL_PRESSURE_DEFAULTS,
): number {
  const safe = Number.isFinite(speed) ? Math.max(0, speed) : 0;
  const value = options.minimum + (options.maximum - options.minimum) * Math.exp(-safe / Math.max(1e-6, options.speedScale));
  return Math.min(1, Math.max(0, value));
}

export interface CharacterInkPointerSample {
  readonly x: number;
  readonly y: number;
  readonly timeMs: number;
}

export interface CharacterInkVirtualPressureTracker {
  /** 새 포인터 위치의 필압(0~1). 첫 점은 속도를 모르므로 중간 필압에서 시작한다. */
  readonly sample: (sample: CharacterInkPointerSample) => number;
  readonly reset: () => void;
}

export function createCharacterInkVirtualPressure(
  pressure: CharacterInkVirtualPressureOptions = CHARACTER_INK_VIRTUAL_PRESSURE_DEFAULTS,
  smoothing: CharacterInkOneEuroOptions = CHARACTER_INK_ONE_EURO_DEFAULTS,
): CharacterInkVirtualPressureTracker {
  const filter = createCharacterInkOneEuroFilter(smoothing);
  let last: CharacterInkPointerSample | null = null;
  return Object.freeze({
    sample(next: CharacterInkPointerSample): number {
      const speed = last ? Math.hypot(next.x - last.x, next.y - last.y) / Math.max(1, next.timeMs - last.timeMs) : pressure.speedScale;
      last = next;
      return Math.min(1, Math.max(0, filter.filter(characterInkPressureFromSpeed(speed, pressure), next.timeMs)));
    },
    reset() { last = null; filter.reset(); },
  });
}

export interface CharacterInkEndTaperOptions {
  /** 이 화면 거리(px)에 걸쳐 바닥에서 1 까지 오른다. */
  readonly rampPixels: number;
  /** 양끝 필압 배율. */
  readonly floor: number;
}

export const CHARACTER_INK_END_TAPER_DEFAULTS: CharacterInkEndTaperOptions = Object.freeze({ rampPixels: 28, floor: 0.25 });

function smoothstep(edge: number, value: number): number {
  const t = Math.min(1, Math.max(0, value / Math.max(1e-6, edge)));
  return t * t * (3 - 2 * t);
}

/**
 * 획 양끝의 필압 배율. `points` 는 표면점마다의 화면 위치다. 짧은 획은 양쪽 경사가 겹치며 작은 쪽을 쓴다.
 * 반환 배열 길이는 `points` 와 같다.
 */
export function characterInkEndTaperFactors(
  points: readonly { readonly x: number; readonly y: number }[],
  options: CharacterInkEndTaperOptions = CHARACTER_INK_END_TAPER_DEFAULTS,
): readonly number[] {
  if (points.length === 0) return Object.freeze([]);
  const travelled: number[] = [0];
  for (let index = 1; index < points.length; index += 1) {
    const before = points[index - 1];
    const here = points[index];
    const step = before && here ? Math.hypot(here.x - before.x, here.y - before.y) : 0;
    travelled.push((travelled[index - 1] ?? 0) + (Number.isFinite(step) ? step : 0));
  }
  const total = travelled.at(-1) ?? 0;
  return Object.freeze(travelled.map((distance) => {
    const ramp = Math.min(smoothstep(options.rampPixels, distance), smoothstep(options.rampPixels, total - distance));
    return options.floor + (1 - options.floor) * ramp;
  }));
}

/** 필압에 양끝 배율을 곱한다. 0~1 밖으로 나가지 않는다. */
export function applyCharacterInkEndTaper(
  pressures: readonly number[],
  points: readonly { readonly x: number; readonly y: number }[],
  options: CharacterInkEndTaperOptions = CHARACTER_INK_END_TAPER_DEFAULTS,
): readonly number[] {
  const factors = characterInkEndTaperFactors(points, options);
  return Object.freeze(pressures.map((pressure, index) => Math.min(1, Math.max(0, pressure * (factors[index] ?? 1)))));
}

/** 이 포인터가 실제 필압을 주는지. 펜이고 0 보다 큰 값이 와야 한다. */
export function characterInkHasRealPressure(event: Pick<PointerEvent, "pointerType" | "pressure">): boolean {
  return event.pointerType === "pen" && Number.isFinite(event.pressure) && event.pressure > 0;
}
