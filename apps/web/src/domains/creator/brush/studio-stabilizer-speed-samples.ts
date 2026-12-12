import { STABILIZER_MAX } from "../studio-brush";

/** 이 화면 속도(CSS px/ms) 이하는 느린 쪽 보정 강도를 그대로 쓴다. */
export const STUDIO_STABILIZER_SLOW_SPEED_PX_PER_MS = 0.08;
/** 이 화면 속도(CSS px/ms) 이상은 빠른 쪽 보정 강도를 그대로 쓴다. */
export const STUDIO_STABILIZER_FAST_SPEED_PX_PER_MS = 1.8;

export interface StudioStabilizerSpeedSamples {
  readonly slow: number;
  readonly fast: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function clampStrength(value: number): number {
  return clamp(Number.isFinite(value) ? value : 0, 0, STABILIZER_MAX);
}

/** 유한한 느린·빠른 강도가 있을 때만 속도 보간을 켠다. 아니면 요청 강도를 유지한다. */
export function normalizeStudioStabilizerSpeedSamples(
  value: { readonly slow?: unknown; readonly fast?: unknown } | null | undefined,
): StudioStabilizerSpeedSamples | null {
  if (!value || typeof value.slow !== "number" || typeof value.fast !== "number") return null;
  if (!Number.isFinite(value.slow) || !Number.isFinite(value.fast)) return null;
  return { slow: value.slow, fast: value.fast };
}

/**
 * 느린 획의 보정 강도와 빠른 획의 보정 강도를 화면 속도에 따라 잇는다.
 * 느린 기준 이하는 slow, 빠른 기준 이상은 fast, 그 사이는 직선이다.
 */
export function stabilizerStrengthForSpeedSamples(
  samples: StudioStabilizerSpeedSamples,
  speed: number,
): number {
  const slow = clampStrength(samples.slow);
  const fast = clampStrength(samples.fast);
  const safeSpeed = Number.isFinite(speed) ? Math.max(0, speed) : 0;
  const span = STUDIO_STABILIZER_FAST_SPEED_PX_PER_MS - STUDIO_STABILIZER_SLOW_SPEED_PX_PER_MS;
  const progress = span <= 0
    ? 1
    : clamp((safeSpeed - STUDIO_STABILIZER_SLOW_SPEED_PX_PER_MS) / span, 0, 1);
  return slow + (fast - slow) * progress;
}
