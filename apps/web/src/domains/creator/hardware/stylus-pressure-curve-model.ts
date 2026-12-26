import {
  normalizeStudioStylusPressureProfile,
  resolveStudioStylusPressureInput,
  studioStylusPressureProfileMap,
  type StudioStylusPressurePoint,
  type StudioStylusPressurePresetId,
  type StudioStylusPressureProfile,
} from "../brush/studio-stylus-pressure-profile";

export const CURVE_W = 260;
export const CURVE_H = 132;
export const CURVE_PAD = 10;
export const TEST_W = 320;
export const TEST_H = 76;
export const TEST_POINT_LIMIT = 220;
export const MIN_POINT_GAP = 0.025;

export interface TestPoint {
  readonly x: number;
  readonly y: number;
  readonly rawPressure: number;
  readonly mappedPressure: number;
  readonly clientX: number;
  readonly clientY: number;
  readonly timeStamp: number;
}

export interface InputHealth {
  readonly deliveries: number;
  readonly sampleCount: number;
  readonly coalescedSampleCount: number;
  readonly duplicateCount: number;
  readonly timeRegressionCount: number;
  readonly maximumGapPx: number;
  readonly totalDeliveryDelayMs: number;
  readonly delayedSampleCount: number;
  readonly pointerType: string;
}

export const EMPTY_INPUT_HEALTH: InputHealth = Object.freeze({
  deliveries: 0,
  sampleCount: 0,
  coalescedSampleCount: 0,
  duplicateCount: 0,
  timeRegressionCount: 0,
  maximumGapPx: 0,
  totalDeliveryDelayMs: 0,
  delayedSampleCount: 0,
  pointerType: "대기",
});

export const PRESETS: readonly Readonly<{
  id: StudioStylusPressurePresetId;
  label: readonly [ko: string, en: string];
  description: readonly [ko: string, en: string];
}>[] = Object.freeze([
  { id: "linear", label: ["선형", "Linear"], description: ["장치 입력을 그대로 사용", "Uses the device pressure as it is"] },
  { id: "light-touch", label: ["가벼운 터치", "Light touch"], description: ["약한 압력을 빠르게 살림", "Picks up light pressure quickly"] },
  { id: "firm-touch", label: ["단단한 터치", "Firm touch"], description: ["중·고압 중심의 단단한 반응", "Responds mostly to medium and hard pressure"] },
  { id: "inking", label: ["잉킹", "Inking"], description: ["초입 제어와 중압 표현을 함께 확보", "Controlled starts and expressive medium pressure"] },
]);

type CoalescedPointerEvent = PointerEvent & {
  getCoalescedEvents?: () => readonly PointerEvent[];
};

export function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

export function clamp01(value: number): number {
  return clamp(value, 0, 1);
}

export function pressurePercent(value: number): string {
  return `${Math.round(clamp01(value) * 100)}%`;
}

export function profilePointRawInput(
  profile: StudioStylusPressureProfile,
  point: StudioStylusPressurePoint,
): number {
  return profile.deadZone + point.input * (profile.saturation - profile.deadZone);
}

export function graphX(rawInput: number): number {
  return CURVE_PAD + clamp01(rawInput) * (CURVE_W - CURVE_PAD * 2);
}

export function graphY(output: number): number {
  return CURVE_H - CURVE_PAD - clamp01(output) * (CURVE_H - CURVE_PAD * 2);
}

export function profileCurvePath(profile: StudioStylusPressureProfile): string {
  return Array.from({ length: 65 }, (_, index) => {
    const raw = index / 64;
    const x = graphX(raw);
    const y = graphY(studioStylusPressureProfileMap(raw, profile));
    return `${index === 0 ? "M" : "L"}${x.toFixed(2)} ${y.toFixed(2)}`;
  }).join(" ");
}

export function safeCoalescedPointerEvents(event: PointerEvent): readonly PointerEvent[] {
  const method = (event as CoalescedPointerEvent).getCoalescedEvents;
  if (typeof method !== "function") return [event];
  try {
    const samples = method.call(event);
    return samples.length > 0 ? samples : [event];
  } catch {
    return [event];
  }
}

function normalizedPressure(event: PointerEvent): number {
  const pressure = Number.isFinite(event.pressure) ? event.pressure : 0;
  if (pressure > 0) return clamp01(pressure);
  return event.pointerType === "mouse" || event.pointerType === "touch" ? 0.5 : 0;
}

export function normalizedTestPoint(
  event: PointerEvent,
  rect: DOMRect,
  profile: StudioStylusPressureProfile,
): TestPoint | null {
  if (!(rect.width > 0) || !(rect.height > 0)) return null;
  const rawPressure = normalizedPressure(event);
  const mappedPressure = resolveStudioStylusPressureInput(
    event.pointerType,
    rawPressure,
    profile,
  );
  return {
    x: clamp(((event.clientX - rect.left) / rect.width) * TEST_W, 0, TEST_W),
    y: clamp(((event.clientY - rect.top) / rect.height) * TEST_H, 0, TEST_H),
    rawPressure,
    mappedPressure: typeof mappedPressure === "number" ? mappedPressure : rawPressure,
    clientX: event.clientX,
    clientY: event.clientY,
    timeStamp: Number.isFinite(event.timeStamp) ? event.timeStamp : 0,
  };
}

export function averageDeliveryDelay(health: InputHealth): number {
  return health.delayedSampleCount > 0
    ? health.totalDeliveryDelayMs / health.delayedSampleCount
    : 0;
}

export function healthGrade(health: InputHealth): Readonly<{ label: readonly [ko: string, en: string]; detail: readonly [ko: string, en: string] }> {
  if (health.sampleCount === 0) {
    return { label: ["입력 대기", "Waiting"], detail: ["시험선을 그리면 장치 입력 품질을 진단해요.", "Draw a test stroke to check your device."] };
  }
  const delay = averageDeliveryDelay(health);
  if (health.timeRegressionCount > 0 || health.maximumGapPx > 26 || delay > 30) {
    return {
      label: ["점검 권장", "Check setup"],
      detail: ["브라우저·태블릿 드라이버·절전 설정을 확인하세요.", "Check your browser, tablet driver, and power-saving settings."],
    };
  }
  if (delay <= 12 && health.maximumGapPx <= 10 && health.duplicateCount === 0) {
    return { label: ["최상", "Excellent"], detail: ["연속 샘플과 이벤트 전달 상태가 안정적이에요.", "Pen input arrives steadily."] };
  }
  return { label: ["양호", "Good"], detail: ["일반적인 드로잉에 충분한 입력 품질이에요.", "Good enough for regular drawing."] };
}

export function profileWithPoint(
  profile: StudioStylusPressureProfile,
  pointIndex: number,
  nextPoint: StudioStylusPressurePoint,
): StudioStylusPressureProfile {
  const points = profile.points.map((point, index) => index === pointIndex ? nextPoint : point);
  return normalizeStudioStylusPressureProfile({ ...profile, points });
}

export function removeProfilePoint(
  profile: StudioStylusPressureProfile,
  pointIndex: number,
): StudioStylusPressureProfile {
  if (pointIndex <= 0 || pointIndex >= profile.points.length - 1) return profile;
  return normalizeStudioStylusPressureProfile({
    ...profile,
    points: profile.points.filter((_, index) => index !== pointIndex),
  });
}
