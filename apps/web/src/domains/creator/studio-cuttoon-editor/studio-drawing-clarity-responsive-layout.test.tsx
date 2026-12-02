// @vitest-environment jsdom

import fs from "node:fs";
import path from "node:path";

import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useIsTablet } from "@/shared/hooks/use-media-query";
import {
  broadcastStudioExclusiveSurfaceOpen,
  subscribeStudioExclusiveSurfaceOpen,
} from "./StudioDrawingClarityContext";

const clarityCss = fs.readFileSync(
  path.resolve(__dirname, "StudioDrawingClarity.css"),
  "utf8",
);
const mobileCss = fs.readFileSync(
  path.resolve(__dirname, "StudioDrawingMobileWorkspace.css"),
  "utf8",
);
const canvasViewportSrc = fs.readFileSync(
  path.resolve(__dirname, "../canvas/StudioCanvasViewport.tsx"),
  "utf8",
);

afterEach(() => {
  vi.restoreAllMocks();
});

describe("useIsTablet media query hook", () => {
  it("matches only real 768px..1023px tablet ranges and rejects blanket matchMedia mocks", () => {
    const stubMatchMedia = (map: Record<string, boolean>) => {
      Object.defineProperty(window, "matchMedia", {
        configurable: true,
        writable: true,
        value: vi.fn((query: string) => ({
          matches: map[query] ?? false,
          media: query,
          onchange: null,
          addListener: vi.fn(),
          removeListener: vi.fn(),
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          dispatchEvent: vi.fn(),
        })),
      });
    };

    stubMatchMedia({
      "(min-width: 768px)": true,
      "(max-width: 1023px)": true,
      "(max-width: 767px)": false,
    });
    expect(renderHook(() => useIsTablet()).result.current).toBe(true);

    stubMatchMedia({
      "(min-width: 768px)": true,
      "(max-width: 1023px)": true,
      "(max-width: 767px)": true,
    });
    expect(renderHook(() => useIsTablet()).result.current).toBe(false);

    stubMatchMedia({
      "(min-width: 768px)": false,
      "(max-width: 1023px)": true,
      "(max-width: 767px)": true,
    });
    expect(renderHook(() => useIsTablet()).result.current).toBe(false);

    stubMatchMedia({
      "(min-width: 768px)": true,
      "(max-width: 1023px)": true,
      "(max-width: 767px)": false,
      "(max-height: 599px)": true,
    });
    expect(renderHook(() => useIsTablet()).result.current).toBe(false);
  });
});

describe("exclusive panel mutex and responsive layout rules", () => {
  it("notifies open surfaces to close other exclusive panels via broadcastStudioExclusiveSurfaceOpen", () => {
    const seen: string[] = [];
    const unsubscribe = subscribeStudioExclusiveSurfaceOpen((owner) => {
      seen.push(owner);
    });
    act(() => {
      broadcastStudioExclusiveSurfaceOpen("brush-studio");
      broadcastStudioExclusiveSurfaceOpen("clarity-panel");
    });
    unsubscribe();
    expect(seen).toEqual(["brush-studio", "clarity-panel"]);
  });

  it("keeps desktop context strip static and reserves right space so 집중, 되돌리기, and 왼손잡이 토글 do not overlap", () => {
    expect(clarityCss).toContain(".studio-drawing-clarity-context-row:not(.studio-drawing-clarity-mobile-context){");
    expect(clarityCss).toContain("position:static;");
    expect(clarityCss).not.toMatch(/@media\s*\(\s*max-width:\s*1480px\s*\)\s*\{[^}]*\[data-studio-handedness-toggle="true"\]/);
    expect(clarityCss).toContain('[data-studio-shell-floating-target="offline-readiness"]');
    expect(clarityCss).toContain("bottom:auto;");
  });

  it("hides floating pills on open mobile/brush sheets, suppresses touch keyboard hints, and removes padding-bottom 1px clamp", () => {
    expect(mobileCss).toContain('[data-studio-mobile-sheet="true"]:not([hidden]):not([aria-hidden="true"])');
    expect(mobileCss).toContain('[data-studio-brush-library="true"][role="dialog"]');
    expect(mobileCss).toContain('[data-studio-brush-studio-dialog="true"]');
    expect(clarityCss).toContain("@media (pointer: coarse), (hover: none), (max-width: 1023px)");
    expect(clarityCss).toContain("[data-studio-layer-keyboard-help=\"true\"]");
    expect(mobileCss).not.toContain("padding-bottom: max(1px");
  });

  it("removes hardcoded <1024px 11rem viewport height cap on StudioCanvasViewport", () => {
    expect(canvasViewportSrc).not.toContain("max-h-[calc(100dvh-11rem)]");
    expect(canvasViewportSrc).toContain("--studio-mobile-dock-measured-height");
  });
});
