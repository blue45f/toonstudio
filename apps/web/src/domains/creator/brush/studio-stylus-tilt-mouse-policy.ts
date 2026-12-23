/**
 * 필압·기울기 곡선 및 마우스 대체 동작(속도 감응·양끝 테이퍼·고정 두께) 순수 정책 및 로컬 스토어.
 *
 * 스타일러스 하드웨어가 있는 경우 기울기 각도(0°~85°)를 비선형 곡선으로 매핑해 브러시 번짐 배율과
 * 잉크 흐름을 제어하고, 마우스 입력(압력/기울기 미지원)에서는 인과적 속도 기반 가상 필압 또는
 * 양끝 테이퍼 대체 동작을 일관되게 제공한다.
 */

export const STUDIO_STYLUS_TILT_MOUSE_POLICY_VERSION = 1 as const;
export const STUDIO_STYLUS_TILT_MOUSE_STORAGE_KEY =
  "toonstudio:stylus-tilt-mouse-policy:v1";

export type StudioStylusTiltPresetId = "linear" | "pencil-shade" | "calligraphy";
export type StudioMousePressureFallbackMode = "velocity" | "taper-ends" | "fixed";

export interface StudioStylusTiltMousePolicy {
  readonly version: typeof STUDIO_STYLUS_TILT_MOUSE_POLICY_VERSION;
  readonly tiltEnabled: boolean;
  readonly tiltPresetId: StudioStylusTiltPresetId;
  readonly tiltDeadZoneDeg: number;
  readonly tiltSaturationDeg: number;
  readonly tiltExponent: number;
  readonly maxTiltBroadening: number;
  readonly mouseFallbackMode: StudioMousePressureFallbackMode;
  readonly mouseSensitivity: number;
  readonly mouseNominalPressure: number;
  /** 오른손·왼손 차이를 메우는 기울기 보정(도). */
  readonly tiltOffsetXDeg: number;
  readonly tiltOffsetYDeg: number;
  /** 펜이 기울기를 보고하지 않을 때 쓰는 기본 기울기(도). */
  readonly defaultTiltXDeg: number;
  readonly defaultTiltYDeg: number;
}

export const DEFAULT_STUDIO_STYLUS_TILT_MOUSE_POLICY: StudioStylusTiltMousePolicy =
  Object.freeze({
    version: STUDIO_STYLUS_TILT_MOUSE_POLICY_VERSION,
    tiltEnabled: true,
    tiltPresetId: "linear",
    tiltDeadZoneDeg: 15,
    tiltSaturationDeg: 80,
    tiltExponent: 1,
    maxTiltBroadening: 2.35,
    mouseFallbackMode: "velocity",
    mouseSensitivity: 0.65,
    mouseNominalPressure: 0.72,
    tiltOffsetXDeg: 0,
    tiltOffsetYDeg: 0,
    defaultTiltXDeg: 0,
    defaultTiltYDeg: 0,
  });

const TILT_PRESETS: Readonly<
  Record<
    StudioStylusTiltPresetId,
    Pick<
      StudioStylusTiltMousePolicy,
      "tiltPresetId" | "tiltDeadZoneDeg" | "tiltSaturationDeg" | "tiltExponent" | "maxTiltBroadening"
    >
  >
> = Object.freeze({
  linear: Object.freeze({
    tiltPresetId: "linear",
    tiltDeadZoneDeg: 15,
    tiltSaturationDeg: 80,
    tiltExponent: 1,
    maxTiltBroadening: 2.35,
  }),
  "pencil-shade": Object.freeze({
    tiltPresetId: "pencil-shade",
    tiltDeadZoneDeg: 10,
    tiltSaturationDeg: 72,
    tiltExponent: 0.68,
    maxTiltBroadening: 2.8,
  }),
  calligraphy: Object.freeze({
    tiltPresetId: "calligraphy",
    tiltDeadZoneDeg: 20,
    tiltSaturationDeg: 82,
    tiltExponent: 1.55,
    maxTiltBroadening: 2.1,
  }),
});

export function finiteOr(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function clamp01(value: number): number {
  return clamp(value, 0, 1);
}

export function normalizeStudioStylusTiltMousePolicy(
  raw: unknown,
): StudioStylusTiltMousePolicy {
  const src =
    raw && typeof raw === "object"
      ? (raw as Partial<StudioStylusTiltMousePolicy>)
      : {};
  const defaults = DEFAULT_STUDIO_STYLUS_TILT_MOUSE_POLICY;
  const tiltPresetId: StudioStylusTiltPresetId =
    src.tiltPresetId === "pencil-shade" || src.tiltPresetId === "calligraphy"
      ? src.tiltPresetId
      : "linear";
  const mouseFallbackMode: StudioMousePressureFallbackMode =
    src.mouseFallbackMode === "taper-ends" || src.mouseFallbackMode === "fixed"
      ? src.mouseFallbackMode
      : "velocity";
  const tiltDeadZoneDeg = Number(
    clamp(finiteOr(src.tiltDeadZoneDeg, defaults.tiltDeadZoneDeg), 0, 45).toFixed(1),
  );
  const tiltSaturationDeg = Number(
    clamp(
      finiteOr(src.tiltSaturationDeg, defaults.tiltSaturationDeg),
      Math.max(35, tiltDeadZoneDeg + 10),
      88,
    ).toFixed(1),
  );
  return Object.freeze({
    version: STUDIO_STYLUS_TILT_MOUSE_POLICY_VERSION,
    tiltEnabled: src.tiltEnabled !== false,
    tiltPresetId,
    tiltDeadZoneDeg,
    tiltSaturationDeg,
    tiltExponent: Number(
      clamp(finiteOr(src.tiltExponent, defaults.tiltExponent), 0.35, 2.6).toFixed(2),
    ),
    maxTiltBroadening: Number(
      clamp(finiteOr(src.maxTiltBroadening, defaults.maxTiltBroadening), 1, 3).toFixed(2),
    ),
    mouseFallbackMode,
    mouseSensitivity: Number(
      clamp01(finiteOr(src.mouseSensitivity, defaults.mouseSensitivity)).toFixed(2),
    ),
    mouseNominalPressure: Number(
      clamp(finiteOr(src.mouseNominalPressure, defaults.mouseNominalPressure), 0.15, 1).toFixed(2),
    ),
    tiltOffsetXDeg: Number(clamp(finiteOr(src.tiltOffsetXDeg, defaults.tiltOffsetXDeg), -45, 45).toFixed(1)),
    tiltOffsetYDeg: Number(clamp(finiteOr(src.tiltOffsetYDeg, defaults.tiltOffsetYDeg), -45, 45).toFixed(1)),
    defaultTiltXDeg: Number(clamp(finiteOr(src.defaultTiltXDeg, defaults.defaultTiltXDeg), -60, 60).toFixed(1)),
    defaultTiltYDeg: Number(clamp(finiteOr(src.defaultTiltYDeg, defaults.defaultTiltYDeg), -60, 60).toFixed(1)),
  });
}

export function applyStudioStylusTiltPreset(
  policy: StudioStylusTiltMousePolicy,
  presetId: StudioStylusTiltPresetId,
): StudioStylusTiltMousePolicy {
  const preset = TILT_PRESETS[presetId] ?? TILT_PRESETS.linear;
  return normalizeStudioStylusTiltMousePolicy({
    ...policy,
    ...preset,
    tiltEnabled: true,
  });
}

export function isStudioStylusTiltMousePolicyDefault(
  policy: StudioStylusTiltMousePolicy,
): boolean {
  const d = DEFAULT_STUDIO_STYLUS_TILT_MOUSE_POLICY;
  return (
    policy.tiltEnabled === d.tiltEnabled &&
    policy.tiltPresetId === d.tiltPresetId &&
    policy.tiltDeadZoneDeg === d.tiltDeadZoneDeg &&
    policy.tiltSaturationDeg === d.tiltSaturationDeg &&
    policy.tiltExponent === d.tiltExponent &&
    policy.maxTiltBroadening === d.maxTiltBroadening &&
    policy.mouseFallbackMode === d.mouseFallbackMode &&
    policy.mouseSensitivity === d.mouseSensitivity &&
    policy.mouseNominalPressure === d.mouseNominalPressure &&
    policy.tiltOffsetXDeg === d.tiltOffsetXDeg &&
    policy.tiltOffsetYDeg === d.tiltOffsetYDeg &&
    policy.defaultTiltXDeg === d.defaultTiltXDeg &&
    policy.defaultTiltYDeg === d.defaultTiltYDeg
  );
}

export interface StudioStylusTiltSample {
  readonly pointerType: string;
  readonly tiltX: number;
  readonly tiltY: number;
  readonly twist: number;
  readonly hasTilt: boolean;
}

/** 펜 기울기에 손 보정을 더하고, 기울기가 없으면 기본 기울기를 넣는다. */
export function applyStudioStylusTiltHandedness<T extends StudioStylusTiltSample>(
  sample: T,
  policy: StudioStylusTiltMousePolicy = getStudioStylusTiltMousePolicySnapshot(),
): T {
  if (sample.pointerType !== "pen" || !policy.tiltEnabled) return sample;
  const offsetX = policy.tiltOffsetXDeg;
  const offsetY = policy.tiltOffsetYDeg;
  const fallbackX = policy.defaultTiltXDeg;
  const fallbackY = policy.defaultTiltYDeg;
  if (offsetX === 0 && offsetY === 0 && fallbackX === 0 && fallbackY === 0) return sample;
  const useFallback = !sample.hasTilt && (fallbackX !== 0 || fallbackY !== 0);
  const tiltX = clamp(useFallback ? fallbackX : sample.tiltX + offsetX, -90, 90);
  const tiltY = clamp(useFallback ? fallbackY : sample.tiltY + offsetY, -90, 90);
  return {
    ...sample,
    tiltX,
    tiltY,
    hasTilt: Math.hypot(tiltX, tiltY) > Number.EPSILON,
  };
}

let activePolicy: StudioStylusTiltMousePolicy = DEFAULT_STUDIO_STYLUS_TILT_MOUSE_POLICY;
let hydrated = false;
const listeners = new Set<() => void>();

function storage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function ensureHydrated(): void {
  if (hydrated) return;
  hydrated = true;
  const store = storage();
  if (!store) return;
  try {
    const raw = store.getItem(STUDIO_STYLUS_TILT_MOUSE_STORAGE_KEY);
    if (raw) activePolicy = normalizeStudioStylusTiltMousePolicy(JSON.parse(raw));
  } catch {
    activePolicy = DEFAULT_STUDIO_STYLUS_TILT_MOUSE_POLICY;
  }
}

function emit(next: StudioStylusTiltMousePolicy): void {
  activePolicy = next;
  for (const listener of listeners) listener();
}

export function getStudioStylusTiltMousePolicySnapshot(): StudioStylusTiltMousePolicy {
  ensureHydrated();
  return activePolicy;
}

export function getStudioStylusTiltMousePolicyServerSnapshot(): StudioStylusTiltMousePolicy {
  return DEFAULT_STUDIO_STYLUS_TILT_MOUSE_POLICY;
}

export function setStudioStylusTiltMousePolicy(
  value: unknown,
  options: Readonly<{ persist?: boolean }> = {},
): StudioStylusTiltMousePolicy {
  const next = normalizeStudioStylusTiltMousePolicy(value);
  if (options.persist !== false) {
    try {
      storage()?.setItem(STUDIO_STYLUS_TILT_MOUSE_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // 로컬 스토리지 불가 시 메모리 상태만 유지한다.
    }
  }
  hydrated = true;
  emit(next);
  return next;
}

export function resetStudioStylusTiltMousePolicy(
  options: Readonly<{ persist?: boolean }> = {},
): StudioStylusTiltMousePolicy {
  if (options.persist !== false) {
    try {
      storage()?.removeItem(STUDIO_STYLUS_TILT_MOUSE_STORAGE_KEY);
    } catch {
      // 로컬 스토리지 불가 시 메모리 초기화만 수행한다.
    }
  }
  hydrated = true;
  emit(DEFAULT_STUDIO_STYLUS_TILT_MOUSE_POLICY);
  return activePolicy;
}

export function subscribeStudioStylusTiltMousePolicy(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
