// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SHELL_BOOT_IDLE_TIMEOUT_MS } from "./shell-boot-timing";

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
  vi.stubGlobal("requestAnimationFrame", (next: FrameRequestCallback) =>
    window.setTimeout(() => next(performance.now()), 16));
  vi.stubGlobal("cancelAnimationFrame", (id: number) => window.clearTimeout(id));
  window.history.replaceState({}, "", "/");
  document.body.innerHTML = '<div id="root"></div>';
});

afterEach(() => {
  window.dispatchEvent(new Event("pagehide"));
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  document.body.replaceChildren();
});

describe("공개 첫 화면의 보조 기능", () => {
  it.each(["load", "error"])("원화를 읽거나 대체 그림으로 전환한 뒤에만 함께 준비한다 · %s", async (event) => {
    const { afterPublicFirstPaint } = await import("./after-public-first-paint");
    document.body.innerHTML = '<div id="root"><div class="home-reel__stage"><img alt=""></div></div>';
    const photo = document.querySelector("img")!;
    Object.defineProperty(photo, "complete", { value: false });
    const load = vi.fn(async () => "ready");
    const both = Promise.all([afterPublicFirstPaint(load), afterPublicFirstPaint(load)]);
    await vi.advanceTimersByTimeAsync(120);
    expect(load).not.toHaveBeenCalled();
    photo.dispatchEvent(new Event(event));
    await vi.advanceTimersByTimeAsync(35);
    expect(load).toHaveBeenCalledTimes(2);
    await expect(both).resolves.toEqual(["ready", "ready"]);
    window.dispatchEvent(new Event("pointerdown"));
    await vi.runAllTimersAsync();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("탐색의 검색창과 함께 제목이 나타나면 표지를 기다리지 않는다", async () => {
    window.history.replaceState({}, "", "/discover");
    const { afterPublicFirstPaint } = await import("./after-public-first-paint");
    const start = vi.fn(async () => true);
    const result = afterPublicFirstPaint(start);
    const heading = document.createElement("h1");
    heading.id = "discover-title";
    document.getElementById("root")!.appendChild(heading);
    await vi.advanceTimersByTimeAsync(65);
    expect(start).toHaveBeenCalledTimes(1);
    await expect(result).resolves.toBe(true);
  });

  it.each(["keydown", "pointerdown", "offline", "online", "popstate"])("입력이나 연결 변화에 바로 응답한다 · %s", async (name) => {
    const { afterPublicFirstPaint } = await import("./after-public-first-paint");
    const start = vi.fn(async () => true);
    const result = afterPublicFirstPaint(start);
    window.dispatchEvent(new Event(name));
    await Promise.resolve();
    expect(start).toHaveBeenCalledTimes(1);
    await expect(result).resolves.toBe(true);
  });

  it("본문을 그리지 못해도 연결 안내는 시작한다", async () => {
    const { afterPublicFirstPaint } = await import("./after-public-first-paint");
    const start = vi.fn(async () => true);
    const result = afterPublicFirstPaint(start);
    await vi.advanceTimersByTimeAsync(SHELL_BOOT_IDLE_TIMEOUT_MS);
    expect(start).toHaveBeenCalledTimes(1);
    await expect(result).resolves.toBe(true);
  });

  it.each(["/studio", "/create", "/home", "/production", "/#help"])("%s 의 요청은 즉시 시작한다", async (path) => {
    window.history.replaceState({}, "", path);
    const { afterPublicFirstPaint } = await import("./after-public-first-paint");
    const start = vi.fn(async () => "ready");
    const result = afterPublicFirstPaint(start);
    expect(start).toHaveBeenCalledTimes(1);
    await expect(result).resolves.toBe("ready");
  });
});
