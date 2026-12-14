// @vitest-environment jsdom

import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useTheme } from "@/shared/lib/theme";

import { AmbientExperienceHost } from "./AmbientExperienceHost";
import {
  AMBIENT_STORAGE_KEYS,
  readAmbientPreferences,
  writeAmbientEffect,
  writeAmbientIntensity,
} from "./ambient-preferences";

const imports = vi.hoisted(() => {
  let finish = () => {};
  const ready = new Promise<void>((resolve) => { finish = () => resolve(); });
  return {
    ready,
    holdBackdrop: false,
    release: () => finish(),
    backdrop: vi.fn(),
    engine: vi.fn(),
    layers: vi.fn(),
    renderer: vi.fn(),
    weather: vi.fn(),
  };
});

// 네트워크로 청크를 읽는 동안 설정이 바뀌는 상황도 실제 lazy 경계에서 검증한다.
vi.mock("./AmbientBackdrop", async (importOriginal) => {
  imports.backdrop();
  if (imports.holdBackdrop) await imports.ready;
  return importOriginal<typeof import("./AmbientBackdrop")>();
});
vi.mock("./ambient-engine", async (importOriginal) => {
  imports.engine();
  return importOriginal<typeof import("./ambient-engine")>();
});
vi.mock("./ambient-layers", async (importOriginal) => {
  imports.layers();
  return importOriginal<typeof import("./ambient-layers")>();
});
vi.mock("./ambient-renderer", async (importOriginal) => {
  imports.renderer();
  return importOriginal<typeof import("./ambient-renderer")>();
});
vi.mock("./ambient-weather", async (importOriginal) => {
  imports.weather();
  return importOriginal<typeof import("./ambient-weather")>();
});
vi.mock("@/shared/lib/i18n", () => ({
  useI18n: (selector: (state: { lang: string }) => string) => selector({ lang: "ko-KR" }),
}));

const originalMatchMedia = window.matchMedia;
const originalTheme = useTheme.getState();
const motionListeners = new Set<() => void>();
let reducedMotion = false;

function changeReducedMotion(next: boolean) {
  reducedMotion = next;
  for (const listener of motionListeners) listener();
}

async function expectUnloaded() {
  // 의도 없는 동적 prefetch도 완료까지 관찰해 초기 로드 회귀를 놓치지 않는다.
  await act(async () => { await vi.dynamicImportSettled(); });
  expect(imports.backdrop).not.toHaveBeenCalled();
  expect(imports.engine).not.toHaveBeenCalled();
  expect(imports.layers).not.toHaveBeenCalled();
  expect(imports.renderer).not.toHaveBeenCalled();
  expect(imports.weather).not.toHaveBeenCalled();
}

beforeEach(() => {
  localStorage.clear();
  useTheme.setState({ theme: "light", resolvedTheme: "light", systemContrast: false });
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      get matches() { return query === "(prefers-reduced-motion: reduce)" && reducedMotion; },
      media: query,
      addEventListener: (_event: string, listener: () => void) => {
        if (query === "(prefers-reduced-motion: reduce)") motionListeners.add(listener);
      },
      removeEventListener: (_event: string, listener: () => void) => {
        motionListeners.delete(listener);
      },
    }),
  });
  vi.stubGlobal("fetch", vi.fn());
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});

afterEach(() => {
  cleanup();
  imports.release();
  useTheme.setState(originalTheme);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Object.defineProperty(window, "matchMedia", { configurable: true, writable: true, value: originalMatchMedia });
  motionListeners.clear();
});

describe("AmbientExperienceHost 로딩 경계", () => {
  it("표시할 수 있을 때만 엔진을 읽고 로딩 중 취소·탭 동기화·접근성 설정을 따른다", async () => {
    const { container } = render(<AmbientExperienceHost />);
    expect(container.querySelector("canvas")).toBeNull();
    await expectUnloaded();

    act(() => {
      changeReducedMotion(true);
      writeAmbientEffect("rain");
      writeAmbientIntensity("subtle");
    });
    await expectUnloaded();

    act(() => {
      useTheme.setState({ resolvedTheme: "contrast" });
      changeReducedMotion(false);
    });
    await expectUnloaded();

    act(() => useTheme.setState({ resolvedTheme: "light", systemContrast: true }));
    await expectUnloaded();

    act(() => {
      writeAmbientIntensity("off");
      useTheme.setState({ systemContrast: false });
    });
    await expectUnloaded();

    imports.holdBackdrop = true;
    act(() => writeAmbientIntensity("subtle"));
    await waitFor(() => expect(imports.backdrop).toHaveBeenCalledTimes(1));
    expect(container.querySelector("canvas")).toBeNull();

    // 청크를 기다리다 끄면 완료 후에도 배경·날씨 작업을 마운트하지 않는다.
    act(() => {
      writeAmbientIntensity("off");
      writeAmbientEffect("petals");
    });
    await act(async () => {
      imports.release();
      await vi.dynamicImportSettled();
    });
    expect(container.querySelector("canvas")).toBeNull();
    expect(HTMLCanvasElement.prototype.getContext).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();

    // 다른 탭에서 켜도 새로고침 없이 최신 저장 설정으로 시작한다.
    act(() => {
      localStorage.setItem(AMBIENT_STORAGE_KEYS.intensity, "vivid");
      window.dispatchEvent(new StorageEvent("storage", { key: AMBIENT_STORAGE_KEYS.intensity, newValue: "vivid" }));
    });
    await waitFor(() => expect(container.querySelector("canvas")?.getAttribute("data-ambient-scene")).toBe("petals"));
    expect(container.querySelector("canvas")?.getAttribute("aria-hidden")).toBe("true");
    expect(container.children).toHaveLength(1);

    act(() => writeAmbientEffect("rain"));
    expect(container.querySelector("canvas")?.getAttribute("data-ambient-scene")).toBe("rain");

    act(() => changeReducedMotion(true));
    expect(container.querySelector("canvas")).toBeNull();
    expect(readAmbientPreferences().intensity).toBe("vivid");
    act(() => changeReducedMotion(false));
    expect(container.querySelector("canvas")).toBeTruthy();

    act(() => useTheme.setState({ resolvedTheme: "contrast" }));
    expect(container.querySelector("canvas")).toBeNull();
    act(() => useTheme.setState({ resolvedTheme: "light" }));
    expect(container.querySelector("canvas")).toBeTruthy();

    act(() => {
      localStorage.setItem(AMBIENT_STORAGE_KEYS.intensity, "off");
      window.dispatchEvent(new StorageEvent("storage", { key: AMBIENT_STORAGE_KEYS.intensity, newValue: "off" }));
    });
    expect(container.querySelector("canvas")).toBeNull();
    expect(readAmbientPreferences()).toEqual({ intensity: "off", effect: "rain", location: null });
    expect(imports.backdrop).toHaveBeenCalledTimes(1);
    expect(imports.engine).toHaveBeenCalledTimes(1);
    expect(imports.layers).toHaveBeenCalledTimes(1);
    expect(imports.renderer).toHaveBeenCalledTimes(1);
    expect(imports.weather).toHaveBeenCalledTimes(1);
    expect(fetch).not.toHaveBeenCalled();
  });
});
