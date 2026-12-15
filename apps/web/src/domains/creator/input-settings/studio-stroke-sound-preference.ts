/**
 * 필기음(획 마찰음) 선택을 기기에 기억한다. 처음 쓰는 사람은 꺼진 상태(무음)로 시작한다.
 * 소리 엔진(`studio-live-stroke-foley-bridge`)은 저장소를 직접 만지지 않고 이 모듈만 거친다.
 */
import type { StudioFoleyPresetId } from "../audio/foley-friction-profiles/studio-procedural-foley-audio";

export const STUDIO_STROKE_SOUND_STORAGE_KEY = "toonstudio-studio-stroke-sound";
export const DEFAULT_STUDIO_STROKE_SOUND_PRESET: StudioFoleyPresetId = "silent-focus";

const PRESETS: readonly StudioFoleyPresetId[] = ["silent-focus", "quiet-atelier", "lively-asmr"];

export type StudioStrokeSoundStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

function defaultStorage(): StudioStrokeSoundStorage | null {
  try {
    return typeof globalThis.localStorage === "undefined" ? null : globalThis.localStorage;
  } catch {
    return null;
  }
}

export function readStudioStrokeSoundPreset(
  storage: StudioStrokeSoundStorage | null = defaultStorage(),
): StudioFoleyPresetId {
  try {
    const raw = storage?.getItem(STUDIO_STROKE_SOUND_STORAGE_KEY);
    return PRESETS.find((preset) => preset === raw) ?? DEFAULT_STUDIO_STROKE_SOUND_PRESET;
  } catch {
    return DEFAULT_STUDIO_STROKE_SOUND_PRESET;
  }
}

export function writeStudioStrokeSoundPreset(
  preset: StudioFoleyPresetId,
  storage: StudioStrokeSoundStorage | null = defaultStorage(),
): void {
  if (!PRESETS.includes(preset)) return;
  try {
    storage?.setItem(STUDIO_STROKE_SOUND_STORAGE_KEY, preset);
  } catch {
    // 저장이 막힌 브라우저(사생활 보호 모드 등)에서는 이번 방문에만 적용한다.
  }
}
