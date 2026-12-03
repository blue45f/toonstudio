// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { STUDIO_FIT_TWEEN_MS, beginStudioFitTween } from "./studio-page-view-controller";

function rect(left: number, top: number, width: number): DOMRect {
  return { left, top, width, height: width * 2, right: left + width, bottom: top + width * 2, x: left, y: top, toJSON: () => ({}) } as DOMRect;
}

function setup() {
  const wrap = document.createElement("div");
  const host = document.createElement("div");
  wrap.append(host);
  document.body.append(wrap);
  const rects = [rect(100, 40, 800), rect(300, 0, 400)];
  host.getBoundingClientRect = () => rects.shift() ?? rect(300, 0, 400);
  const cancel = vi.fn();
  const animation = { cancel, finished: new Promise<void>(() => undefined) };
  const animate = vi.fn(() => animation as unknown as Animation);
  host.animate = animate;
  return { wrap, host, animate, cancel };
}

// 반영 뒤 크기가 잡히는 프레임(ResizeObserver)을 시험에서 직접 흘린다.
const observers = new Set<FakeResizeObserver>();
class FakeResizeObserver {
  private readonly callback: () => void;
  constructor(callback: () => void) { this.callback = callback; }
  observe() { observers.add(this); }
  disconnect() { observers.delete(this); }
  notify() { this.callback(); }
}
const layoutFrame = () => { for (const observer of [...observers]) observer.notify(); };

const reducedMotion = (matches: boolean) => {
  window.matchMedia = vi.fn().mockReturnValue({ matches }) as unknown as typeof window.matchMedia;
};

const press = (type: "pointerdown" | "keydown") => {
  vi.advanceTimersByTime(5);
  window.dispatchEvent(new Event(type));
  vi.advanceTimersByTime(5);
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
  vi.stubGlobal("ResizeObserver", FakeResizeObserver);
  observers.clear();
  reducedMotion(false);
  beginStudioFitTween(null, null); // 입력 감시를 켠다(요소가 없으면 아무것도 하지 않는다)
  press("keydown");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
  document.documentElement.removeAttribute("data-site-experience");
});

describe("맞춤 줌 트윈", () => {
  it("처음 관찰 알림처럼 크기가 그대로면 기다렸다가, 600ms 안에 바뀌지 않으면 그만둔다", () => {
    const { wrap, host, animate } = setup();
    let width = 800;
    host.getBoundingClientRect = () => rect(100, 40, width);
    press("pointerdown");
    beginStudioFitTween(host, wrap);
    layoutFrame();
    expect(animate).not.toHaveBeenCalled();
    expect(observers.size).toBe(1); // 아직 기다린다
    vi.advanceTimersByTime(600);
    expect(observers.size).toBe(0);
    width = 400;
    layoutFrame();
    expect(animate).not.toHaveBeenCalled();
  });

  it("포인터로 누른 맞춤은 새 크기가 잡히는 프레임에 이전 자리에서 180ms transform으로 옮긴다", () => {
    const { wrap, host, animate } = setup();
    press("pointerdown");
    beginStudioFitTween(host, wrap);
    expect(animate).not.toHaveBeenCalled(); // 정착 전에는 아무것도 칠하지 않는다
    layoutFrame();
    expect(animate).toHaveBeenCalledOnce();
    const [keyframes, options] = animate.mock.calls[0] as unknown as [Keyframe[], KeyframeAnimationOptions];
    expect(keyframes[0]?.transform).toBe("translate(-200px, 40px) scale(2)");
    expect(keyframes[1]?.transform).toBe("none");
    expect(options.duration).toBe(STUDIO_FIT_TWEEN_MS);
  });

  it("키보드(⌘0·⌘1)로 시작하면 즉시 정착한다", () => {
    const { wrap, host, animate } = setup();
    press("pointerdown");
    press("keydown");
    beginStudioFitTween(host, wrap);
    layoutFrame();
    expect(animate).not.toHaveBeenCalled();
  });

  it("OS 모션 감소·사이트 '차분히'·편집기 모션 줄이기에서는 즉시 정착한다", () => {
    const first = setup();
    press("pointerdown");
    reducedMotion(true);
    beginStudioFitTween(first.host, first.wrap);
    reducedMotion(false);
    document.documentElement.setAttribute("data-site-experience", "calm");
    beginStudioFitTween(first.host, first.wrap);
    document.documentElement.removeAttribute("data-site-experience");
    first.wrap.setAttribute("data-studio-reduce-motion", "true");
    beginStudioFitTween(first.host, first.wrap);
    layoutFrame();
    expect(first.animate).not.toHaveBeenCalled();
  });

  it("트윈 중 새 휠·포인터가 오면 그 프레임에서 끝낸다", () => {
    const { wrap, host, cancel } = setup();
    press("pointerdown");
    beginStudioFitTween(host, wrap);
    layoutFrame();
    wrap.dispatchEvent(new Event("wheel"));
    expect(cancel).toHaveBeenCalledOnce();
  });
});
