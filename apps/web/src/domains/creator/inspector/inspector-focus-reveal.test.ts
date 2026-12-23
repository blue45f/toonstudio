// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { scrollStudioInspectorTargetIntoView } from "./inspector-focus-effect";

const PANEL_TOP = 100;
const HEADING_BOTTOM = 340;

let layoutChanged: () => void = () => undefined;

/** 위쪽 내용의 높이가 바뀌는 스크롤 칸. `above`는 구역 위에 놓인 내용의 높이다. */
function panel({ heading }: { heading: boolean }) {
  document.body.innerHTML = `
    <div data-scroller style="overflow-y:auto">
      ${heading ? '<div data-studio-inspector-sticky-header="true"></div>' : ""}
      <div><p>위쪽 내용</p><section>구역</section></div>
    </div>`;
  const scroller = document.querySelector<HTMLElement>("[data-scroller]")!;
  const section = document.querySelector<HTMLElement>("section")!;
  const state = { above: 900 };
  const box = (top: number, bottom: number) => ({ top, bottom }) as DOMRect;
  scroller.getBoundingClientRect = () => box(PANEL_TOP, 800);
  section.getBoundingClientRect = () => box(PANEL_TOP + state.above - scroller.scrollTop, 2_000);
  const sticky = scroller.querySelector<HTMLElement>("[data-studio-inspector-sticky-header]");
  if (sticky) sticky.getBoundingClientRect = () => box(PANEL_TOP, HEADING_BOTTOM);
  return { scroller, section, state };
}

const topOf = (element: HTMLElement) => element.getBoundingClientRect().top;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => { callback(0); return 1; });
  vi.stubGlobal("ResizeObserver", class {
    #active = true;
    constructor(callback: () => void) { layoutChanged = () => { if (this.#active) callback(); }; }
    observe() {}
    disconnect() { this.#active = false; }
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

describe("검색으로 연 구역 보여 주기", () => {
  it("구역을 스크롤 칸의 맨 위로 올린다", () => {
    const { section } = panel({ heading: false });
    scrollStudioInspectorTargetIntoView(section);
    expect(topOf(section)).toBe(PANEL_TOP);
  });

  it("칸 위쪽에 붙은 머리글에 구역 제목이 가려지지 않는다", () => {
    const { section } = panel({ heading: true });
    scrollStudioInspectorTargetIntoView(section);
    expect(topOf(section)).toBe(HEADING_BOTTOM);
  });

  it("위쪽 내용이 늦게 채워져 구역이 밀려나면 다시 맞춘다", () => {
    const { section, state } = panel({ heading: false });
    scrollStudioInspectorTargetIntoView(section);
    state.above += 280;
    expect(topOf(section)).toBe(PANEL_TOP + 280);
    layoutChanged();
    expect(topOf(section)).toBe(PANEL_TOP);
  });

  it.each(["wheel", "pointerdown", "keydown"])("작가가 움직이면(%s) 더는 스크롤을 건드리지 않는다", (type) => {
    const { scroller, section, state } = panel({ heading: false });
    scrollStudioInspectorTargetIntoView(section);
    scroller.dispatchEvent(new Event(type));
    state.above += 280;
    layoutChanged();
    expect(topOf(section)).toBe(PANEL_TOP + 280);
  });

  it("자리가 잡힐 시간이 지나면 그만둔다", () => {
    const { section, state } = panel({ heading: false });
    scrollStudioInspectorTargetIntoView(section);
    vi.advanceTimersByTime(3_000);
    state.above += 280;
    layoutChanged();
    expect(topOf(section)).toBe(PANEL_TOP + 280);
  });
});
