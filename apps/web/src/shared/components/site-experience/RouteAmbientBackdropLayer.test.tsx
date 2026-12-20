// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import SiteRouteAmbientVideo from "./RouteAmbientBackdropLayer";

let isPortrait = false;
let isReducedMotion = false;

beforeEach(() => {
  isPortrait = false;
  isReducedMotion = false;
  vi.stubGlobal("IntersectionObserver", class {
    constructor(private readonly callback: IntersectionObserverCallback) {}
    observe() {
      this.callback(
        [{ isIntersecting: true } as IntersectionObserverEntry],
        this as unknown as IntersectionObserver,
      );
    }
    disconnect() {}
  });
  vi.stubGlobal("matchMedia", (query: string) => ({
    media: query,
    get matches() {
      if (query.includes("prefers-reduced-motion")) return isReducedMotion;
      if (query.includes("orientation: portrait")) return isPortrait;
      return false;
    },
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("SiteRouteAmbientVideo responsive orientation & motion", () => {
  it("데스크톱 가로 화면에서는 16:9 포스터와 일치하는 가로 배경 영상을 사용한다", () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/discover"]}>
        <SiteRouteAmbientVideo />
      </MemoryRouter>,
    );
    const host = container.querySelector<HTMLElement>(".site-route-ambient");
    const poster = container.querySelector<HTMLImageElement>(".site-route-ambient__poster");
    const video = container.querySelector<HTMLVideoElement>(".site-route-ambient__video");
    expect(host?.dataset.routeAmbient).toBe("discover");
    expect(host?.dataset.orientation).toBe("landscape");
    expect(poster?.getAttribute("src")).toBe("/brand/atelier-editorial/home-daylight-desk.webp");
    expect(video?.getAttribute("src")).toBe("/brand/route-ambient/discover.mp4");
    expect(video?.getAttribute("poster")).toBe("/brand/atelier-editorial/home-daylight-desk.webp");
  });

  it("모바일 세로 화면에서는 9:16 세로 포스터와 세로 배경 영상으로 자동 전환한다", () => {
    isPortrait = true;
    const { container } = render(
      <MemoryRouter initialEntries={["/studio/bg3d"]}>
        <SiteRouteAmbientVideo />
      </MemoryRouter>,
    );
    const host = container.querySelector<HTMLElement>(".site-route-ambient");
    const poster = container.querySelector<HTMLImageElement>(".site-route-ambient__poster");
    const video = container.querySelector<HTMLVideoElement>(".site-route-ambient__video");
    expect(host?.dataset.routeAmbient).toBe("spatial");
    expect(host?.dataset.orientation).toBe("portrait");
    expect(poster?.getAttribute("src")).toBe("/brand/route-ambient/spatial-portrait.webp");
    expect(video?.getAttribute("src")).toBe("/brand/route-ambient/spatial-portrait.mp4");
    expect(video?.getAttribute("poster")).toBe("/brand/route-ambient/spatial-portrait.webp");
  });

  it("모션 감소 설정에서는 비디오를 렌더하지 않고 정지 포스터만 유지한다", () => {
    isPortrait = true;
    isReducedMotion = true;
    const { container } = render(
      <MemoryRouter initialEntries={["/"]}>
        <SiteRouteAmbientVideo />
      </MemoryRouter>,
    );
    const host = container.querySelector<HTMLElement>(".site-route-ambient");
    expect(host?.dataset.motion).toBe("static");
    expect(container.querySelector(".site-route-ambient__video")).toBeNull();
    expect(container.querySelector<HTMLImageElement>(".site-route-ambient__poster")?.getAttribute("src")).toBe("/brand/route-ambient/workflow-portrait.webp");
  });
});
