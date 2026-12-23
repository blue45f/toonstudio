/**
 * 펜 필압이 픽셀 붓(문지르기·닷지/번·혼색·리퀴파이)의 크기와 세기에 하는 일.
 *
 * 붓마다 따로 고르고 브라우저에 기억한다. 필압은 펜에만 있다. 마우스와 손가락으로 그은 점에는 배율을 적지 않으므로 결과가
 * 이 설정과 상관없다.
 */
import { readBrowserPreference, writeBrowserPreference, type StorageResolver } from "@/shared/lib/browser-preferences";

import { studioPressureCurveMap } from "./pressure-curve-graph";

import type { RetouchDabWeights } from "./retouch-dab-path";

export const RETOUCH_PRESSURE_TOOLS = ["smudge", "dodge-burn", "wet-mix", "liquify"] as const;
export type RetouchPressureTool = (typeof RETOUCH_PRESSURE_TOOLS)[number];

export interface RetouchPressureSettings {
  /** 세게 누를수록 붓이 커진다. */
  readonly size: boolean;
  /** 세게 누를수록 효과가 세진다. */
  readonly strength: boolean;
  /** 가장 약하게 눌렀을 때 남는 크기와 세기(%). */
  readonly minimumPercent: number;
}

export const RETOUCH_PRESSURE_MINIMUM_RANGE = { min: 0, max: 100, step: 5 } as const;

export const DEFAULT_RETOUCH_PRESSURE: RetouchPressureSettings = Object.freeze({
  size: false, strength: true, minimumPercent: 30,
});

const STORAGE_KEY = "toonstudio:retouch-pressure:v1";
const STORAGE_VERSION = 1;
const browserStorage: StorageResolver = () => (typeof window === "undefined" ? undefined : window.localStorage);

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalized(value: unknown, fallback: RetouchPressureSettings): RetouchPressureSettings {
  const { size, strength, minimumPercent } = isRecord(value) ? value : {};
  const { min, max } = RETOUCH_PRESSURE_MINIMUM_RANGE;
  return {
    size: typeof size === "boolean" ? size : fallback.size,
    strength: typeof strength === "boolean" ? strength : fallback.strength,
    minimumPercent: typeof minimumPercent === "number" && Number.isFinite(minimumPercent)
      ? Math.min(max, Math.max(min, Math.round(minimumPercent)))
      : fallback.minimumPercent,
  };
}

function readStored(resolveStorage: StorageResolver): Partial<Record<RetouchPressureTool, RetouchPressureSettings>> {
  try {
    const parsed: unknown = JSON.parse(readBrowserPreference(resolveStorage, STORAGE_KEY) ?? "null");
    if (!isRecord(parsed) || parsed.version !== STORAGE_VERSION || !isRecord(parsed.tools)) return {};
    const { tools } = parsed;
    return Object.fromEntries(
      RETOUCH_PRESSURE_TOOLS.filter((tool) => isRecord(tools[tool])).map((tool) => [tool, normalized(tools[tool], DEFAULT_RETOUCH_PRESSURE)]),
    );
  } catch {
    return {}; // 깨진 설정은 없던 것으로 친다.
  }
}

/** resolveStorage 는 시험이 가짜 저장소를 끼우는 자리다. */
export function createRetouchPressureStore(resolveStorage: StorageResolver = browserStorage) {
  let chosen: Partial<Record<RetouchPressureTool, RetouchPressureSettings>> | null = null;
  const listeners = new Set<() => void>();
  const all = () => (chosen ??= readStored(resolveStorage));
  const get = (tool: RetouchPressureTool): RetouchPressureSettings => all()[tool] ?? DEFAULT_RETOUCH_PRESSURE;
  return {
    /** 바뀌기 전까지 같은 객체를 돌려준다(`useSyncExternalStore`). */
    get,
    set(tool: RetouchPressureTool, patch: Partial<RetouchPressureSettings>): void {
      const before = get(tool);
      const next = normalized({ ...before, ...patch }, before);
      if (next.size === before.size && next.strength === before.strength && next.minimumPercent === before.minimumPercent) return;
      chosen = { ...all(), [tool]: next };
      // 저장하지 못해도 이 탭에서는 고른 대로 쓴다.
      writeBrowserPreference(resolveStorage, STORAGE_KEY, JSON.stringify({ version: STORAGE_VERSION, tools: chosen }));
      for (const listener of [...listeners]) listener();
    },
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

const store = createRetouchPressureStore();
export const getRetouchPressure = store.get;
export const setRetouchPressure = store.set;
export const subscribeRetouchPressure = store.subscribe;

/**
 * 필압(0~1)을 배율로 바꾸는 함수. 고른 설정으로 굳으므로, 획을 긋는 사이 설정을 바꿔도 그 획은 달라지지 않는다.
 *
 * 펜으로 보통 힘을 주면 0.3~0.5가 나온다. 거기서 이미 고른 크기와 세기에 가깝도록, 약한 쪽에서 빨리 커지는 곡선을 쓴다.
 * curve 는 작가가 펜에 맞춰 고른 필압 곡선의 지수다(`pressure-curve-graph`).
 */
export function retouchPressureWeights(
  { size, strength, minimumPercent }: RetouchPressureSettings,
  curve = 1,
): (pressure: number | undefined) => RetouchDabWeights {
  if ((!size && !strength) || minimumPercent >= RETOUCH_PRESSURE_MINIMUM_RANGE.max) return () => ({});
  const least = minimumPercent / 100;
  return (pressure) => {
    if (pressure === undefined) return {};
    const pressed = studioPressureCurveMap(pressure, curve);
    const scale = least + (1 - least) * pressed * (2 - pressed);
    return { ...(size ? { size: scale } : {}), ...(strength ? { strength: scale } : {}) };
  };
}
