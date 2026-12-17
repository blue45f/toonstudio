// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import type { ReactElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { HomeStartBand } from "./home-bands/HomeStartBand";
import { StudioIntroClosing, StudioIntroFlow } from "./StudioIntroNarrative";

/**
 * 장식 배경 클립은 움직임 최소화를 선호하면 CSS 로 숨기는 데서 그치지 않고 <video> 요소 자체를 만들지 않는다.
 * 숨긴 <video> 도 autoplay·preload="metadata" 라 .mp4 를 계속 내려받기 때문이다.
 * 홈 검증 스크립트(scripts/verify-purpose-first-home.mjs 등)가 reducedMotion 환경에서 같은 계약을 브라우저로 확인한다.
 */
function stubMotionPreference(reduce: boolean): void {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: reduce && query.includes("prefers-reduced-motion"),
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
}

const CLIP_SURFACES: ReadonlyArray<readonly [string, () => ReactElement]> = [
  ["소개 제작 흐름 카드", () => <StudioIntroFlow />],
  ["소개 마무리 밴드", () => <StudioIntroClosing />],
];

describe("장식 배경 클립과 움직임 최소화", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it.each(CLIP_SURFACES)("%s: 움직임 최소화면 <video> 요소를 만들지 않는다", (_name, surface) => {
    stubMotionPreference(true);
    const { container } = render(<MemoryRouter>{surface()}</MemoryRouter>);
    expect(container.querySelectorAll("video")).toHaveLength(0);
  });

  it.each(CLIP_SURFACES)("%s: 움직임 설정과 관계없이 장식 배경 영상·생성형 그림을 붙이지 않는다", (_name, surface) => {
    stubMotionPreference(false);
    const { container } = render(<MemoryRouter>{surface()}</MemoryRouter>);
    expect(container.querySelectorAll("video")).toHaveLength(0);
    expect(container.querySelectorAll("img")).toHaveLength(0);
    expect(container.textContent).not.toContain("생성형 AI 배경 영상");
  });

  it.each([false, true])("홈 장면 컷: 움직임 최소화 %s에서도 원화 장면과 세 갈래 진입을 유지한다", (reduce) => {
    stubMotionPreference(reduce);
    const { container } = render(<MemoryRouter><HomeStartBand motionAllowed={!reduce} /></MemoryRouter>);
    const band = screen.getByRole("region", { name: "장면" });
    expect(band.getAttribute("data-home-motion")).toBe(reduce ? "off" : "on");
    const cuts = within(band).getAllByRole("listitem");
    expect(cuts).toHaveLength(3);
    // 움직임을 줄이면 영상 요소를 만들지 않는다. 장면은 원화 한 장으로 선다.
    if (reduce) expect(container.querySelectorAll("video")).toHaveLength(0);
    for (const cut of cuts) {
      const images = cut.querySelectorAll("img");
      expect(images).toHaveLength(1);
      expect(images[0]?.getAttribute("src")).toMatch(/^\/brand\//u);
      expect(images[0]?.getAttribute("alt")).toBe("");
      expect(images[0]?.getAttribute("loading")).toBe("lazy");
    }
    const links = within(band).getAllByRole("link");
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "#home-try",
      "/create?intent=my-story",
      "/production/projects/sample-project/overview",
    ]);
    for (const link of links) {
      expect(link.tabIndex).toBe(0);
      link.focus();
      expect(document.activeElement).toBe(link);
    }
  });
});
