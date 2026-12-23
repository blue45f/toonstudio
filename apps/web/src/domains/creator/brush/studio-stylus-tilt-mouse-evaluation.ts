/** 펜의 기울기 곡선과 마우스의 필압 대체 값을 계산한다. 설정의 저장과 읽기는 `studio-stylus-tilt-mouse-policy.ts`에 있다. */

import {
  DEFAULT_STUDIO_STYLUS_PRESSURE_PROFILE,
  normalizeHardwareStylusPacket,
  studioStylusPressureProfileMap,
  type StudioStylusPressureProfile,
} from "./studio-stylus-pressure-profile";
import { clamp, clamp01, DEFAULT_STUDIO_STYLUS_TILT_MOUSE_POLICY, finiteOr, type StudioStylusTiltMousePolicy } from "./studio-stylus-tilt-mouse-policy";

export interface StudioTiltCurveEvaluation {
  readonly normalizedTilt: number;
  readonly curvedTilt: number;
  readonly broadeningFactor: number;
  readonly inkFlowScale: number;
}

export function evaluateStudioStylusTiltCurve(
  tiltMagnitudeDeg: number,
  policy: StudioStylusTiltMousePolicy = DEFAULT_STUDIO_STYLUS_TILT_MOUSE_POLICY,
): StudioTiltCurveEvaluation {
  if (!policy.tiltEnabled) {
    return Object.freeze({
      normalizedTilt: 0,
      curvedTilt: 0,
      broadeningFactor: 1,
      inkFlowScale: 1,
    });
  }
  const safeDeg = clamp(finiteOr(tiltMagnitudeDeg, 0), 0, 89);
  const span = Math.max(8, policy.tiltSaturationDeg - policy.tiltDeadZoneDeg);
  const normalizedTilt = clamp01((safeDeg - policy.tiltDeadZoneDeg) / span);
  const curvedTilt = clamp01(Math.pow(normalizedTilt, policy.tiltExponent));
  const broadeningFactor = 1 + curvedTilt * Math.max(0, policy.maxTiltBroadening - 1);
  const inkFlowScale = clamp(1 - curvedTilt * 0.28, 0.45, 1);
  return Object.freeze({
    normalizedTilt: Number(normalizedTilt.toFixed(4)),
    curvedTilt: Number(curvedTilt.toFixed(4)),
    broadeningFactor: Number(broadeningFactor.toFixed(4)),
    inkFlowScale: Number(inkFlowScale.toFixed(4)),
  });
}

function smoothstep01(t: number): number {
  const u = clamp01(t);
  return u * u * (3 - 2 * u);
}

export function evaluateStudioMousePressureFallback(input: {
  readonly velocityPxPerMs?: number;
  readonly strokeProgress01?: number;
  readonly policy?: StudioStylusTiltMousePolicy;
}): number {
  const policy = input.policy ?? DEFAULT_STUDIO_STYLUS_TILT_MOUSE_POLICY;
  const nominal = policy.mouseNominalPressure;
  if (policy.mouseFallbackMode === "fixed") {
    return nominal;
  }
  if (policy.mouseFallbackMode === "taper-ends") {
    const p = clamp01(finiteOr(input.strokeProgress01, 0.5));
    const entry = smoothstep01(p / 0.2);
    const exit = smoothstep01((1 - p) / 0.2);
    const envelope = Math.min(entry, exit);
    const floor = clamp(nominal * (1 - policy.mouseSensitivity * 0.8), 0.08, nominal);
    return Number(clamp01(floor + (nominal - floor) * envelope).toFixed(4));
  }
  const velocity = Math.max(0, finiteOr(input.velocityPxPerMs, 0));
  const velocityRatio = clamp01(velocity / 1.8);
  const attenuated = nominal * (1 - policy.mouseSensitivity * 0.82 * velocityRatio);
  return Number(clamp(attenuated, 0.12, 1).toFixed(4));
}

export interface StudioLiveStylusSampleEvaluation {
  readonly pointerSource: "hardware-stylus" | "mouse-fallback";
  readonly rawPressure: number;
  readonly mappedPressure: number;
  readonly tiltDeg: number;
  readonly broadeningFactor: number;
  readonly velocityPxPerMs: number;
}

export function evaluateStudioLiveStylusOrMouseSample(input: {
  readonly rawEvent: unknown;
  readonly velocityPxPerMs?: number;
  readonly strokeProgress01?: number;
  readonly pressureProfile?: StudioStylusPressureProfile;
  readonly tiltMousePolicy?: StudioStylusTiltMousePolicy;
}): StudioLiveStylusSampleEvaluation {
  const packet = normalizeHardwareStylusPacket(input.rawEvent);
  const pressureProfile = input.pressureProfile ?? DEFAULT_STUDIO_STYLUS_PRESSURE_PROFILE;
  const tiltMousePolicy = input.tiltMousePolicy ?? DEFAULT_STUDIO_STYLUS_TILT_MOUSE_POLICY;
  const velocity = Math.max(0, finiteOr(input.velocityPxPerMs, 0));
  const hasHardware =
    packet.pointerType === "pen" ||
    (packet.pointerType === "touch" && packet.pressure !== 0.5 && packet.pressure > 0);
  const rawPressure = hasHardware
    ? packet.pressure
    : evaluateStudioMousePressureFallback({
        velocityPxPerMs: velocity,
        strokeProgress01: input.strokeProgress01,
        policy: tiltMousePolicy,
      });
  const mappedPressure = studioStylusPressureProfileMap(rawPressure, pressureProfile);
  const tiltEval = hasHardware
    ? evaluateStudioStylusTiltCurve(packet.tiltMagnitudeDeg, tiltMousePolicy)
    : { broadeningFactor: 1 };
  return Object.freeze({
    pointerSource: hasHardware ? "hardware-stylus" : "mouse-fallback",
    rawPressure: Number(rawPressure.toFixed(4)),
    mappedPressure: Number(mappedPressure.toFixed(4)),
    tiltDeg: hasHardware ? packet.tiltMagnitudeDeg : 0,
    broadeningFactor: tiltEval.broadeningFactor,
    velocityPxPerMs: Number(velocity.toFixed(3)),
  });
}
