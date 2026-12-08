/**
 * 모션 웹툰 키프레임 보간 코어.
 *
 * 시간축 위의 키프레임(변환 채널 값 + 다음 구간 이징)을 임의 시각에서 샘플링하는
 * 순수 계산 모듈. 채널은 분석(EffectCraft 대조)에서 확정한 5종 —
 * X/Y 이동(%), 스케일, 회전(deg), 불투명도 — 이다.
 *
 * 컷에 사용자 지정 `focusStart`·`focusEnd`가 있으면 해당 포커스 궤적과
 * 무여백 오버스캔 배율을 합성해 라이브 CSS와 오프스크린 내보내기가 일치하게 한다.
 */

import {
  applyFocusPointToTransform,
  hasCustomCameraFocus,
  resolveCutFocusEndpoints,
} from "./motion-webtoon-camera-focus";
import {
  applyMotionEasing,
  DEFAULT_MOTION_EASING_PRESET_ID,
  LINEAR_EASING,
  resolveMotionEasing,
  type MotionEasing,
  type MotionEasingPresetId,
} from "./motion-webtoon-easing";
import {
  clampCutDuration,
  clampIntensity,
  type CutDirection,
} from "./motion-webtoon-model";
import {
  buildLivingPanelPreset,
  evaluateCameraRigAt,
  evaluateTrajectorySpline,
} from "./director-timeline/studio-motion-trajectory-director";

/** 변환 채널 값. x·y는 무대 크기 대비 %(CSS translate %와 동일 의미). */
export interface MotionTransformValues {
  readonly x: number;
  readonly y: number;
  readonly scale: number;
  readonly rotationDeg: number;
  readonly opacity: number;
}

export const IDENTITY_TRANSFORM: MotionTransformValues = {
  x: 0,
  y: 0,
  scale: 1,
  rotationDeg: 0,
  opacity: 1,
};

/** 키프레임 — atSeconds는 트랙(컷) 시작 기준 초. easing은 다음 키프레임까지의 구간 이징. */
export interface MotionKeyframe {
  readonly atSeconds: number;
  readonly easing: MotionEasing;
  readonly values: MotionTransformValues;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpValues(
  from: MotionTransformValues,
  to: MotionTransformValues,
  t: number,
): MotionTransformValues {
  return {
    x: lerp(from.x, to.x, t),
    y: lerp(from.y, to.y, t),
    scale: lerp(from.scale, to.scale, t),
    rotationDeg: lerp(from.rotationDeg, to.rotationDeg, t),
    opacity: lerp(from.opacity, to.opacity, t),
  };
}

/**
 * 키프레임 트랙을 timeSeconds에서 샘플링한다.
 * - 트랙이 비면 항등 변환.
 * - 첫 키프레임 이전이면 첫 값, 마지막 이후면 마지막 값(양끝 클램프).
 * - 구간 안에서는 시작 키프레임의 이징을 적용한 비율로 채널별 선형 보간.
 * - 길이가 0인 구간(같은 시각의 키프레임 중복)에서는 뒤 키프레임 값이 즉시 이긴다.
 */
export function sampleMotionKeyframes(
  keyframes: readonly MotionKeyframe[],
  timeSeconds: number,
): MotionTransformValues {
  if (keyframes.length === 0) return IDENTITY_TRANSFORM;
  const sorted = [...keyframes].sort((a, b) => a.atSeconds - b.atSeconds);
  const first = sorted[0]!;
  const last = sorted[sorted.length - 1]!;
  const t = Number.isFinite(timeSeconds) ? timeSeconds : 0;
  if (t <= first.atSeconds) return first.values;
  if (t >= last.atSeconds) return last.values;

  for (let i = 0; i < sorted.length - 1; i += 1) {
    const from = sorted[i]!;
    const to = sorted[i + 1]!;
    if (t < from.atSeconds || t >= to.atSeconds) continue;
    const span = to.atSeconds - from.atSeconds;
    if (span <= 0) return to.values;
    const local = (t - from.atSeconds) / span;
    return lerpValues(from.values, to.values, applyMotionEasing(from.easing, local));
  }
  return last.values;
}

// ── 카메라 무브 → 키프레임 트랙 ───────────────────────────────────────

export function resolveCutEasing(direction: CutDirection): MotionEasing {
  if (direction.easing) return resolveMotionEasing(direction.easing);
  if (direction.cameraMove === "shake") return LINEAR_EASING;
  return resolveMotionEasing(undefined);
}

export function resolveCutEasingPresetId(direction: CutDirection): MotionEasingPresetId {
  if (direction.easing) return direction.easing;
  return direction.cameraMove === "shake" ? "linear" : DEFAULT_MOTION_EASING_PRESET_ID;
}

function keyframe(
  atSeconds: number,
  easing: MotionEasing,
  values: Partial<MotionTransformValues>,
): MotionKeyframe {
  return { atSeconds, easing, values: { ...IDENTITY_TRANSFORM, ...values } };
}

function buildBaseCameraKeyframes(
  direction: CutDirection,
  duration: number,
  easing: MotionEasing,
): MotionKeyframe[] {
  const intensity = clampIntensity(direction.intensity);
  const zoomScale = 1 + 0.36 * intensity;
  const panScale = 1 + 0.3 * intensity;
  const panOffset = 8 * intensity;
  const shakeGain = 2 * intensity;

  switch (direction.cameraMove) {
    case "static":
      return [keyframe(0, easing, {})];
    case "zoom-in":
      return [keyframe(0, easing, { scale: 1 }), keyframe(duration, easing, { scale: zoomScale })];
    case "zoom-out":
      return [keyframe(0, easing, { scale: zoomScale }), keyframe(duration, easing, { scale: 1 })];
    case "pan-left":
      return [
        keyframe(0, easing, { scale: panScale, x: panOffset }),
        keyframe(duration, easing, { scale: panScale, x: -panOffset }),
      ];
    case "pan-right":
      return [
        keyframe(0, easing, { scale: panScale, x: -panOffset }),
        keyframe(duration, easing, { scale: panScale, x: panOffset }),
      ];
    case "pan-up":
      return [
        keyframe(0, easing, { scale: panScale, y: panOffset }),
        keyframe(duration, easing, { scale: panScale, y: -panOffset }),
      ];
    case "pan-down":
      return [
        keyframe(0, easing, { scale: panScale, y: -panOffset }),
        keyframe(duration, easing, { scale: panScale, y: panOffset }),
      ];
    case "shake": {
      const offsets: readonly (readonly [number, number, number])[] = [
        [0, 0, 0],
        [0.2, -1.2, 0.8],
        [0.4, 1, -1],
        [0.6, -0.8, -0.6],
        [0.8, 1.1, 0.9],
        [1, 0, 0],
      ];
      return offsets.map(([fraction, x, y]) =>
        keyframe(duration * fraction, LINEAR_EASING, { x: x * shakeGain, y: y * shakeGain }),
      );
    }
  }
}

/**
 * 카메라 무브 + 강도 + 선택적 포커스(A→B) → 컷 길이 전체를 덮는 키프레임 트랙.
 */
export function buildCameraKeyframes(direction: CutDirection): MotionKeyframe[] {
  const duration = clampCutDuration(direction.durationSeconds);
  const easing = resolveCutEasing(direction);
  const baseFrames = buildBaseCameraKeyframes(direction, duration, easing);

  if (!hasCustomCameraFocus(direction)) {
    return baseFrames;
  }

  const { start, end } = resolveCutFocusEndpoints(direction);
  const expanded =
    baseFrames.length === 1
      ? [baseFrames[0]!, { ...baseFrames[0]!, atSeconds: duration }]
      : baseFrames;

  return expanded.map((frame) => {
    const progress = duration > 0 ? Math.min(1, Math.max(0, frame.atSeconds / duration)) : 0;
    const focusAtTime = {
      x: lerp(start.x, end.x, progress),
      y: lerp(start.y, end.y, progress),
    };
    const adjusted = applyFocusPointToTransform(frame.values, focusAtTime);
    return {
      ...frame,
      values: {
        ...frame.values,
        x: adjusted.x,
        y: adjusted.y,
        scale: adjusted.scale,
      },
    };
  });
}

/** 컷 안 시각(초)에서 카메라 변환을 샘플링한다 — 내보내기 렌더러·미리보기 공용. */
export function sampleCameraTransform(
  direction: CutDirection,
  cutLocalSeconds: number,
): MotionTransformValues {
  const base = sampleMotionKeyframes(buildCameraKeyframes(direction), cutLocalSeconds);
  if (!direction.livingPreset) return base;
  const duration = clampCutDuration(direction.durationSeconds);
  const clamped = Math.max(0, Math.min(duration, Number.isFinite(cutLocalSeconds) ? cutLocalSeconds : 0));
  const progress01 = duration > 0 ? clamped / duration : 0;
  const preset = buildLivingPanelPreset(direction.livingPreset);
  const rigState = evaluateCameraRigAt(preset.cameraRig, progress01);
  const trajectoryShift = preset.motionBrushes[0];
  // 0~1 정규화 궤적의 사인 파형을 결정론적으로 얹어 Living Panel 호흡·흐름을 재현한다.
  const breath = Math.sin(progress01 * Math.PI * 2);
  const primaryTrajectory = preset.cameraRig.keyframes.length > 0 && direction.livingPreset === "subtle-breath"
    ? evaluateTrajectorySpline(
        {
          id: `living-${direction.livingPreset}`,
          targetLayerId: "active-cut",
          controlPoints: [
            { x: 0.5, y: 0.5 },
            { x: 0.5 + (trajectoryShift?.velocity.x ?? 0) * 0.02, y: 0.5 + (trajectoryShift?.velocity.y ?? 0.06) * 0.04 },
            { x: 0.5, y: 0.5 },
          ],
          easing: "ease-in-out",
          orientToPath: false,
          startTimeRatio: 0,
          endTimeRatio: 1,
        },
        progress01,
      )
    : null;
  const xOffset = rigState.parallaxShift2d.x * 1.4 + (primaryTrajectory ? (primaryTrajectory.x - 0.5) * 18 : 0);
  const yOffset = rigState.parallaxShift2d.y * 1.4 + (trajectoryShift ? breath * trajectoryShift.velocity.y * 1.2 : 0);
  const breathScale = direction.livingPreset === "subtle-breath" ? 1 + breath * 0.012 : 1;
  return {
    x: base.x + xOffset,
    y: base.y + yOffset,
    scale: Math.round(base.scale * breathScale * 10000) / 10000,
    rotationDeg: base.rotationDeg + rigState.rollDeg,
    opacity: base.opacity,
  };
}

/** DOM 인라인 스타일용 변환 문자열. translate %는 요소 크기 기준(CSS 의미 유지). */
export function cameraTransformCss(values: MotionTransformValues): string {
  const round = (n: number): number => Math.round(n * 10000) / 10000;
  return `translate(${round(values.x)}%, ${round(values.y)}%) scale(${round(values.scale)}) rotate(${round(values.rotationDeg)}deg)`;
}
