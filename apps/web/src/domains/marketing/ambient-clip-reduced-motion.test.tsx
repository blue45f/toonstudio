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

  it.each([false, true])("홈 시작 밴드: 움직임 최소화 %s에서도 정적 그림과 세 갈래 진입을 유지한다", (reduce) => {
    stubMotionPreference(reduce);
    const { container } = render(<MemoryRouter><HomeStartBand motionAllowed={!reduce} /></MemoryRouter>);
    const band = screen.getByRole("region", { name: "어떻게 시작할까요?" });
    const cards = within(band.querySelector(".hb-start-grid") as HTMLElement).getAllByRole("listitem");
    expect(cards).toHaveLength(3);
    // 시작 카드는 정적 원고 그림만 쓴다. 영상 요소는 어떤 조건에서도 없다.
    expect(container.querySelectorAll("video")).toHaveLength(0);
    for (const card of cards) {
      const images = card.querySelectorAll("img");
      expect(images).toHaveLength(1);
      expect(images[0]?.getAttribute("src")).toMatch(/^\/brand\/manuscript-cards\/(?:start|story|together)-wide\.svg$/u);
      expect(images[0]?.getAttribute("alt")).toBe("");
      expect(images[0]?.getAttribute("loading")).toBe("lazy");
    }
    const links = within(band).getAllByRole("link");
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "/create",
      "/create?intent=my-story",
      "/production",
      // 시작 카드 아래 고정되는 샘플 회차 3단계 체험 동선.
      "/production/projects/sample-project/overview",
      "/production/projects/sample-project/episodes/episode-12",
      "/production/projects/sample-project/manuscripts",
    ]);
    for (const link of links) {
      expect(link.tabIndex).toBe(0);
      link.focus();
      expect(document.activeElement).toBe(link);
    }
  });
});
