// @vitest-environment jsdom

import { describe, expect, it } from "vitest";

import { syncScrollClippedControls } from "./studio-scroll-clip-visibility";

function stubRect(el: HTMLElement, rect: Partial<DOMRect>) {
  el.getBoundingClientRect = () => ({
    x: rect.left ?? 0,
    y: rect.top ?? 0,
    left: rect.left ?? 0,
    top: rect.top ?? 0,
    right: rect.right ?? 0,
    bottom: rect.bottom ?? 0,
    width: rect.width ?? (rect.right ?? 0) - (rect.left ?? 0),
    height: rect.height ?? (rect.bottom ?? 0) - (rect.top ?? 0),
    toJSON: () => ({}),
  });
}

describe("syncScrollClippedControls", () => {
  it("marks horizontally overflowed controls and clears visible ones", () => {
    const lane = document.createElement("div");
    const inside = document.createElement("button");
    const clipped = document.createElement("button");
    lane.append(inside, clipped);
    stubRect(lane, { left: 0, right: 300, top: 0, bottom: 44 });
    stubRect(inside, { left: 10, right: 90, top: 0, bottom: 44 });
    stubRect(clipped, { left: 260, right: 340, top: 0, bottom: 44 });

    syncScrollClippedControls(lane, {
      axis: "x",
      mode: "partial",
      attribute: "data-studio-menubar-clipped",
    });

    expect(inside.hasAttribute("data-studio-menubar-clipped")).toBe(false);
    expect(clipped.getAttribute("data-studio-menubar-clipped")).toBe("true");

    stubRect(clipped, { left: 180, right: 260, top: 0, bottom: 44 });
    syncScrollClippedControls(lane, {
      axis: "x",
      mode: "partial",
      attribute: "data-studio-menubar-clipped",
    });
    expect(clipped.hasAttribute("data-studio-menubar-clipped")).toBe(false);
  });

  it("marks vertically clipped controls below a scrollport without hiding when unmeasured", () => {
    const scroll = document.createElement("div");
    const visible = document.createElement("button");
    const halfOut = document.createElement("button");
    const below = document.createElement("button");
    scroll.append(visible, halfOut, below);

    // JSDOM unmeasured (0x0) must not hide anything.
    syncScrollClippedControls(scroll, { axis: "y", mode: "partial" });
    expect(visible.hasAttribute("data-studio-scroll-clipped")).toBe(false);
    expect(halfOut.hasAttribute("data-studio-scroll-clipped")).toBe(false);

    stubRect(scroll, { left: 0, right: 200, top: 100, bottom: 500 });
    stubRect(visible, { left: 8, right: 192, top: 110, bottom: 186 });
    stubRect(halfOut, { left: 8, right: 192, top: 470, bottom: 546 });
    stubRect(below, { left: 8, right: 192, top: 554, bottom: 630 });

    syncScrollClippedControls(scroll, { axis: "y", mode: "partial", epsilonPx: 2 });
    expect(visible.hasAttribute("data-studio-scroll-clipped")).toBe(false);
    expect(halfOut.getAttribute("data-studio-scroll-clipped")).toBe("true");
    expect(below.getAttribute("data-studio-scroll-clipped")).toBe("true");
  });
});
