// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  DEFAULT_STUDIO_STROKE_SOUND_PRESET,
  readStudioStrokeSoundPreset,
  STUDIO_STROKE_SOUND_STORAGE_KEY,
  writeStudioStrokeSoundPreset,
} from "./studio-stroke-sound-preference";

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
    data,
  };
}

afterEach(() => {
  window.localStorage.removeItem(STUDIO_STROKE_SOUND_STORAGE_KEY);
  vi.resetModules();
});

describe("필기음 선택 기억", () => {
  it("처음 쓰는 사람은 꺼진 상태(무음)로 시작하고, 모르는 값도 무음으로 본다", () => {
    expect(DEFAULT_STUDIO_STROKE_SOUND_PRESET).toBe("silent-focus");
    expect(readStudioStrokeSoundPreset(memoryStorage())).toBe("silent-focus");
    expect(readStudioStrokeSoundPreset(memoryStorage({ [STUDIO_STROKE_SOUND_STORAGE_KEY]: "loud" }))).toBe("silent-focus");
    expect(readStudioStrokeSoundPreset(null)).toBe("silent-focus");
  });

  it("고른 값을 저장하고 다음 방문에 그대로 읽는다", () => {
    const storage = memoryStorage();
    writeStudioStrokeSoundPreset("quiet-atelier", storage);
    expect(readStudioStrokeSoundPreset(storage)).toBe("quiet-atelier");
    writeStudioStrokeSoundPreset("lively-asmr", storage);
    expect(readStudioStrokeSoundPreset(storage)).toBe("lively-asmr");
  });

  it("저장이 막힌 브라우저에서도 예외를 내지 않는다", () => {
    const broken = {
      getItem: () => { throw new Error("blocked"); },
      setItem: () => { throw new Error("blocked"); },
    };
    expect(readStudioStrokeSoundPreset(broken)).toBe("silent-focus");
    expect(() => writeStudioStrokeSoundPreset("quiet-atelier", broken)).not.toThrow();
  });

  it("필기음 엔진 싱글턴은 저장값이 없으면 무음으로 시작하고, 바꾼 값을 기억했다가 새로 불러와도 이어 쓴다", async () => {
    const first = await import("../studio-cuttoon-editor/studio-live-stroke-foley-bridge");
    expect(first.getLiveFoleyState().preset).toBe("silent-focus");
    expect(first.getLiveFoleyState().muted).toBe(true);
    first.toggleLiveFoleyMute();
    expect(window.localStorage.getItem(STUDIO_STROKE_SOUND_STORAGE_KEY)).toBe("quiet-atelier");

    vi.resetModules();
    const reloaded = await import("../studio-cuttoon-editor/studio-live-stroke-foley-bridge");
    expect(reloaded.getLiveFoleyState().preset).toBe("quiet-atelier");
    expect(reloaded.getLiveFoleyState().muted).toBe(false);
  });
});
