// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FootageLoop } from "./FootageLoop";
import { footageCoordinatorSnapshot, resetFootageCoordinator } from "./footage-coordinator";

const clipFile = {
  src720: "/brand/footage/editor-pen-stroke/test-d-720.mp4",
  poster: "/brand/footage/editor-pen-stroke/test-d.poster.webp",
  width: 720,
  height: 450,
  bytes: 1,
};
const clipVariant = { d: clipFile };
const editorPenStroke = {
  id: "editor-pen-stroke",
  durationSec: 4.5,
  label: { ko: "원고 그리기 녹화", en: "Drawing a page" },
  beats: [
    { at: 0, label: { ko: "펜", en: "Pen" } },
    { at: 0.9, label: { ko: "한 획", en: "Stroke" } },
    { at: 3.5, label: { ko: "이 기기에 저장됨", en: "Saved to this device" } },
  ],
  variants: { "ink-ko": clipVariant, "ink-en": clipVariant, "paper-ko": clipVariant, "paper-en": clipVariant },
};

type Callback = (entries: Array<{ isIntersecting: boolean; intersectionRatio: number }>) => void;
let callbacks: Callback[] = [];

beforeEach(() => {
  callbacks = [];
  resetFootageCoordinator();
  Object.defineProperty(globalThis, "IntersectionObserver", {
    configurable: true,
    writable: true,
    value: class {
      constructor(callback: Callback) { callbacks.push(callback); }
      observe = vi.fn();
      disconnect = vi.fn();
      unobserve = vi.fn();
    },
  });
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: vi.fn((query: string) => ({ matches: false, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
  });
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const enterView = () => act(() => { for (const callback of callbacks) callback([{ isIntersecting: true, intersectionRatio: 1 }]); });

describe("FootageLoop", () => {
  it("포스터가 먼저, 박자 띠는 장식이고 박자 <ol> 은 figcaption 에 있다", () => {
    const { container } = render(<FootageLoop clip={editorPenStroke} label={editorPenStroke.label} plate="vermilion" lang="ko" />);
    expect(container.querySelector("video")).toBeNull();
    const poster = container.querySelector("img.footage-poster");
    expect(poster?.getAttribute("src")).toMatch(/^\/brand\/footage\/editor-pen-stroke\/.+\.poster\.webp$/u);
    expect(poster?.getAttribute("loading")).toBe("lazy");
    expect(container.querySelector(".footage-beats")?.getAttribute("aria-hidden")).toBe("true");
    expect([...container.querySelectorAll("figcaption ol li")].map((item) => item.textContent))
      .toEqual(["0.0 펜", "0.9 한 획", "3.5 이 기기에 저장됨"]);
    expect(screen.getByRole("figure", { name: "원고 그리기 녹화" })).toBeTruthy();
  });

  it("priority 포스터는 먼저 받는다", () => {
    const { container } = render(<FootageLoop clip={editorPenStroke} label={editorPenStroke.label} plate="vermilion" priority />);
    const poster = container.querySelector("img.footage-poster");
    expect(poster?.getAttribute("loading")).toBe("eager");
    expect(poster?.getAttribute("fetchpriority")).toBe("high");
  });

  it("첫 화면 칸(after-input)은 화면에 들어도 첫 입력 전에는 <video> 0", () => {
    const { container } = render(<FootageLoop clip={editorPenStroke} label={editorPenStroke.label} plate="vermilion" mountPolicy="after-input" />);
    enterView();
    expect(container.querySelector("video")).toBeNull();
    act(() => { fireEvent.keyDown(window, { key: "Tab" }); });
    enterView();
    const video = container.querySelector("video");
    expect(video).not.toBeNull();
    expect(video?.hasAttribute("loop")).toBe(false);
    expect(video?.hasAttribute("autoplay")).toBe(false);
  });

  it("셋째 영상이 붙으면 붙은 수는 둘을 넘지 않는다", () => {
    render(<>
      {["a", "b", "c"].map((name) => <FootageLoop key={name} clip={editorPenStroke} label={editorPenStroke.label} plate="vermilion" />)}
    </>);
    enterView();
    expect(footageCoordinatorSnapshot().mounted).toBeLessThanOrEqual(2);
  });
  it("keeps time marks at their exact time and places the captions in a separate flow", () => {
    const { container } = render(<FootageLoop clip={editorPenStroke} label={editorPenStroke.label} plate="vermilion" lang="en" />);
    const marks = container.querySelector<HTMLElement>(".footage-beats__marks");
    expect(marks?.style.getPropertyValue("--footage-cols").match(/minmax/g)).toHaveLength(3);
    expect([...container.querySelectorAll<HTMLElement>(".footage-beats__tick")].map((node) =>
      Number(node.style.getPropertyValue("--footage-at")))).toEqual([0, 0.9 / 4.5, 3.5 / 4.5]);
    expect([...container.querySelectorAll(".footage-beats__mark")].map((node) => [node.getAttribute("data-align"), node.textContent]))
      .toEqual([["start", "Pen"], ["start", "Stroke"], ["end", "Saved to this device"]]);
    expect([...container.querySelectorAll("figcaption ol li")].map((node) => node.textContent))
      .toEqual(["0.0 Pen", "0.9 Stroke", "3.5 Saved to this device"]);
    expect(container.querySelector(".footage-plate")?.parentElement).toBe(container.querySelector(".footage-media")?.parentElement);
  });

});
