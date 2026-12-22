/**
 * 펜 떼기 꼬리. 움직이면서 펜을 떼면 선이 마지막 방향으로 조금 더 이어지며 사라지게 할 점들을 계산한다.
 *
 * 공개 근거는 동작 설명뿐이다. CLIP STUDIO PAINT 사용자 안내의 "Taper"(펜을 뗀 뒤에도 선이 펜을 따라가며 가늘어진다,
 * https://help.clip-studio.com/en-us/manual_en/810_subtools/C.htm#1405297)와 "Starting and ending by speed"(천천히 그으면
 * 효과가 약하다, https://help.clip-studio.com/en-us/manual_en/810_subtools/S.htm#1399939)다. 두 쪽 모두 공식·상수·기본값을
 * 밝히지 않으므로 아래 규칙과 숫자는 모두 ToonStudio 가 정했다.
 *
 * 꼬리는 렌더러가 아니라 획의 점으로 저장한다. 그래서 실시간 화면·저장·되돌리기·공동 작업·내보내기가 같은 꼬리를 본다.
 */

export const STUDIO_BRUSH_LIFT_TAIL_TUNING = Object.freeze({
  /** 세기 1 은 넘치는 속도(아래 onset 을 뺀 속도)로 이만큼 더 간 거리다. */
  referenceMs: 100,
  /** 이 속도 이하로 떼면 꼬리가 없다. 빼는 값이라 길이가 0 에서부터 이어진다. */
  onsetSpeedPxPerMs: 0.2,
  /** 더 빠른 속도는 이 값으로 친다. 세기 1 의 최대 길이는 화면 240 px 다. */
  capSpeedPxPerMs: 2.6,
  minLengthPx: 4,
  sampleStepPx: 8,
  minSamples: 2,
  maxSamples: 12,
  /** 마지막 움직임 뒤 이만큼까지 멈춰도 온전한 길이다. */
  dwellFullMs: 24,
  /** 이만큼 멈췄으면 꼬리가 없다. 이보다 오래된 움직임은 떼는 속도로 치지 않는다. */
  dwellZeroMs: 72,
  speedWindowSamples: 3,
  directionLookbackPx: 12,
  /** 방향을 볼 구간에서 곧은 거리 ÷ 걸은 거리. 이보다 작으면 끝이 말려 있어 방향을 정할 수 없다. */
  minChordRatio: 0.8,
  minStartPressure: 0.02,
  minCoordinateScale: 0.01,
  maxCoordinateScale: 64,
});

export type StudioLiftTailSkipReason =
  | "off"
  | "too-few-samples"
  | "invalid-input"
  | "rested"
  | "slow"
  | "too-short"
  | "faint"
  | "ambiguous-direction";

export interface StudioLiftTailSource {
  /** 문서 좌표 x, y 쌍. */
  readonly points: readonly number[];
  /** 점마다 0~1. */
  readonly pressures: readonly number[];
  /** 점마다 화면 CSS px/ms. */
  readonly speeds: readonly number[];
  /** 펜을 댄 뒤 지난 ms. 줄지 않는다. */
  readonly sampleTimeOffsets: readonly number[];
}

export interface StudioLiftTailOptions {
  readonly amount: number;
  /** 문서 1 단위가 화면 몇 CSS px 인지(확대율). */
  readonly coordinateScale: number;
  /** `sampleTimeOffsets` 와 같은 시계로 잰, 펜을 뗀 시각. */
  readonly releaseTimeOffset: number;
}

export type StudioLiftTailPlan =
  | { readonly kind: "tail"; readonly points: readonly number[]; readonly pressures: readonly number[] }
  | { readonly kind: "skip"; readonly reason: StudioLiftTailSkipReason };

/** 정규화 필드. 0 이면 키를 만들지 않아 예전 브러시·획의 정규 JSON 이 그대로다. */
export function studioBrushLiftTailField(value: unknown): { liftTail?: number } {
  const amount = typeof value === "number" && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
  return amount > 0 ? { liftTail: amount } : {};
}

const skip = (reason: StudioLiftTailSkipReason): StudioLiftTailPlan => ({ kind: "skip", reason });

/** 떼기 직전의 속도와 멈춘 시간. 움직임이 없었으면 null, 숫자가 아닌 값을 만나면 NaN 속도다. */
function liftMotion(source: StudioLiftTailSource, releaseTimeOffset: number): { speed: number; dwellMs: number } | null {
  const { speeds, sampleTimeOffsets } = source;
  const { dwellZeroMs, speedWindowSamples } = STUDIO_BRUSH_LIFT_TAIL_TUNING;
  const recent: number[] = [];
  let dwellMs = 0;
  // 0 번 점은 펜을 댄 자리라 속도가 없다. 뗀 시각에 찍힌 점(뗀 자리·보정 끝점)과 제자리 점은 움직임이 아니다.
  for (let index = speeds.length - 1; index >= 1 && recent.length < speedWindowSamples; index -= 1) {
    const elapsed = releaseTimeOffset - sampleTimeOffsets[index]!;
    const speed = speeds[index]!;
    if (!Number.isFinite(elapsed) || !Number.isFinite(speed)) return { speed: Number.NaN, dwellMs: 0 };
    if (elapsed >= dwellZeroMs) break;
    if (elapsed <= 0 || speed <= 0) continue;
    if (recent.length === 0) dwellMs = elapsed;
    recent.push(speed);
  }
  if (recent.length === 0) return null;
  recent.sort((left, right) => left - right);
  // 셋이면 가운데, 둘이면 느린 쪽, 하나면 그 값이다. 한 번 튄 속도가 꼬리를 늘리지 못한다.
  return { speed: recent[Math.floor((recent.length - 1) / 2)]!, dwellMs };
}

/** 끝점에서 `lookback` 만큼 획을 거슬러 간 점에서 끝점으로 향하는 단위 벡터. 정할 수 없으면 null. */
function endDirection(points: readonly number[], lookback: number): { x: number; y: number } | null {
  const last = points.length - 2;
  const endX = points[last]!;
  const endY = points[last + 1]!;
  let walked = 0;
  for (let index = last; index >= 2; index -= 2) {
    const dx = points[index - 2]! - points[index]!;
    const dy = points[index - 1]! - points[index + 1]!;
    const length = Math.sqrt(dx * dx + dy * dy);
    if (length > 0 && walked + length >= lookback) {
      const ratio = (lookback - walked) / length;
      const x = endX - (points[index]! + dx * ratio);
      const y = endY - (points[index + 1]! + dy * ratio);
      const chord = Math.sqrt(x * x + y * y);
      return chord >= STUDIO_BRUSH_LIFT_TAIL_TUNING.minChordRatio * lookback ? { x: x / chord, y: y / chord } : null;
    }
    walked += length;
  }
  return null;
}

/** 획 끝에 이어 붙일 점과 필압. 입력은 바꾸지 않으며, 같은 입력이면 늘 같은 결과다. */
export function planStudioLiftTailSamples(
  source: StudioLiftTailSource,
  options: StudioLiftTailOptions,
): StudioLiftTailPlan {
  const tuning = STUDIO_BRUSH_LIFT_TAIL_TUNING;
  if (!Number.isFinite(options.amount) || options.amount <= 0) return skip("off");
  const { points, pressures, speeds, sampleTimeOffsets } = source;
  if (points.length % 2 !== 0) return skip("invalid-input");
  const count = points.length / 2;
  if (count < 3) return skip("too-few-samples");
  if (pressures.length !== count || speeds.length !== count || sampleTimeOffsets.length !== count) return skip("invalid-input");
  if (!Number.isFinite(options.coordinateScale) || options.coordinateScale <= 0) return skip("invalid-input");
  if (!Number.isFinite(options.releaseTimeOffset)) return skip("invalid-input");
  const scale = Math.min(tuning.maxCoordinateScale, Math.max(tuning.minCoordinateScale, options.coordinateScale));

  const motion = liftMotion(source, options.releaseTimeOffset);
  if (!motion) return skip("rested");
  if (Number.isNaN(motion.speed)) return skip("invalid-input");
  const excessSpeed = Math.min(motion.speed, tuning.capSpeedPxPerMs) - tuning.onsetSpeedPxPerMs;
  if (excessSpeed <= 0) return skip("slow");
  const dwell = Math.max(0, motion.dwellMs - tuning.dwellFullMs) / (tuning.dwellZeroMs - tuning.dwellFullMs);
  const screenLength = Math.min(1, options.amount) * tuning.referenceMs * excessSpeed * (1 - dwell);
  if (screenLength < tuning.minLengthPx) return skip("too-short");

  const startPressure = pressures[count - 1]!;
  if (!Number.isFinite(startPressure)) return skip("invalid-input");
  if (startPressure < tuning.minStartPressure) return skip("faint");
  const endX = points[count * 2 - 2]!;
  const endY = points[count * 2 - 1]!;
  if (!Number.isFinite(endX) || !Number.isFinite(endY)) return skip("invalid-input");
  const direction = endDirection(points, tuning.directionLookbackPx / scale);
  if (!direction) return skip("ambiguous-direction");

  const samples = Math.min(tuning.maxSamples, Math.max(tuning.minSamples, Math.round(screenLength / tuning.sampleStepPx)));
  const step = screenLength / scale / samples;
  const tailPoints: number[] = [];
  const tailPressures: number[] = [];
  for (let index = 1; index <= samples; index += 1) {
    tailPoints.push(endX + direction.x * step * index, endY + direction.y * step * index);
    tailPressures.push((Math.min(1, startPressure) * (samples - index)) / samples);
  }
  return { kind: "tail", points: tailPoints, pressures: tailPressures };
}
