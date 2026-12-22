// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { HomeSceneReelHero } from "./HomeSceneReelHero";

// 작품을 만드는 코드는 누른 뒤에 따로 받는다. 여기서는 그 모듈을 대역으로 바꿔 첫 컷의 연결만 본다.
const launcher = vi.hoisted(() => ({ startStudioQuickStartInBrowser: vi.fn<(id: string) => string>() }));
vi.mock("@/domains/creator/studio-shell/studio-quick-start-launch", () => launcher);

const initialLanguage = useI18n.getState().lang;
const COVER_CSS = "apps/web/src/domains/marketing/home-scene-reel/home-cover.css";

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  launcher.startStudioQuickStartInBrowser.mockReset();
  useI18n.setState({ lang: "ko" });
  vi.stubGlobal("matchMedia", (_query: string) => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: initialLanguage });
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function LocationProbe() {
  const location = useLocation();
  return <output aria-label="location">{location.pathname}{location.search}</output>;
}
const mount = () => render(<MemoryRouter><HomeSceneReelHero /><LocationProbe /></MemoryRouter>);
const cover = () => document.querySelector<HTMLElement>("[data-home-cover]");
const startLink = () => screen.getByRole("link", { name: "그리기" });
const settleQuickDraw = async () => {
  await act(async () => {
    await vi.dynamicImportSettled();
  });
};

describe("홈 첫 컷", () => {
  it("그리기를 유일한 채운 단추로 두고 팀 검수로도 이동할 수 있다", () => {
    mount();
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("첫 컷부터 연재까지.");
    // 첫 방문에는 두 진입점만 제공하고 그리기를 주 행동으로 유지한다.
    expect(cover()?.querySelectorAll("a, button")).toHaveLength(2);
    expect(screen.getByRole("link", { name: "팀 협업·승인 시작" }).getAttribute("href")).toBe("/production");
    expect(startLink().getAttribute("data-tone")).toBe("fill");
    expect(startLink().getAttribute("href")).toBe("/create");
    expect(cover()?.querySelectorAll('[data-tone="fill"]')).toHaveLength(1);
  });

  it("홈 표지는 뷰포트에 맞는 원본 한 장만 받고 장식이라 낭독하지 않는다", () => {
    mount();
    const images = cover()?.querySelectorAll("img") ?? [];
    expect(images).toHaveLength(1);
    expect(images[0]?.getAttribute("src")).toMatch(/^data:image\/gif;/u);
    const desktop = cover()?.querySelector("picture source:not([media])");
    expect(desktop?.getAttribute("srcset")).toContain("courier-cover-1280.webp 1280w");
    expect(desktop?.getAttribute("srcset")).toContain("courier-cover-2720.webp 2720w");
    expect(images[0]?.getAttribute("fetchpriority")).toBe("high");
    const mobile = cover()?.querySelector('picture source[media="(width < 768px)"]');
    expect(mobile?.getAttribute("srcset")).toContain("courier-cover-portrait-450.webp 450w");
    expect(mobile?.getAttribute("srcset")).toContain("courier-cover-portrait-1422.webp 1422w");
    expect(images[0]?.getAttribute("alt")).toBe("");
    expect(images[0]?.getAttribute("aria-hidden")).toBe("true");
    expect(cover()?.querySelector("video")).toBeNull();
  });

  it("베타와 결제 상태를 알리되 재생 단추나 도구막대를 두지 않는다", () => {
    mount();
    expect(cover()?.querySelectorAll(".home-cover__detail, .home-cover__meta")).toHaveLength(2);
    expect(screen.getByText("베타 운영 중 · 지금은 결제 없음 · 1인 개발")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /재생/u })).toBeNull();
    expect(screen.queryByRole("toolbar")).toBeNull();
    expect(document.querySelector(".home-cover__narration")?.firstElementChild?.tagName).toBe("H1");
  });

  it("영어 화면에는 한글이 남지 않는다", () => {
    useI18n.setState({ lang: "en" });
    mount();
    const labels = [...(cover()?.querySelectorAll("[aria-label]") ?? [])].map((node) => node.getAttribute("aria-label")).join(" ");
    expect(`${cover()?.textContent ?? ""} ${labels}`).not.toMatch(/[가-힣]/u);
    expect(screen.getByRole("link", { name: "Draw" }).getAttribute("href")).toBe("/create");
  });

  it("'그리기'는 마법사를 거치지 않고 새 웹툰 원고를 만들어 그 캔버스로 간다", async () => {
    launcher.startStudioQuickStartInBrowser.mockReturnValue("/studio/p/p1/d/d1?workspace=comic&uiMode=basic&startTool=draw");
    mount();
    fireEvent.click(startLink());
    await settleQuickDraw();
    expect(launcher.startStudioQuickStartInBrowser).toHaveBeenCalledExactlyOnceWith("webtoon");
    expect(screen.getByLabelText("location").textContent).toBe("/studio/p/p1/d/d1?workspace=comic&uiMode=basic&startTool=draw");
  });

  it("새 탭으로 여는 클릭에서는 작품을 만들지 않는다", async () => {
    mount();
    fireEvent.click(startLink(), { metaKey: true });
    await settleQuickDraw();
    expect(launcher.startStudioQuickStartInBrowser).not.toHaveBeenCalled();
  });

  it("새 작품을 저장하지 못하면 이유와 저장 없이 그리는 길을 단추 곁에 알린다", async () => {
    launcher.startStudioQuickStartInBrowser.mockImplementation(() => {
      throw new DOMException("Blocked test storage", "QuotaExceededError");
    });
    mount();
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.click(startLink());
    await settleQuickDraw();
    const notice = screen.getByRole("alert");
    expect(notice.textContent).toContain("새 작품을 저장하지 못했어요");
    expect(startLink().getAttribute("aria-describedby")).toBe(notice.id);
    expect(screen.getByRole("link", { name: "저장 없이 그려 보기" }).getAttribute("href")).toBe("/studio/canvas");
    expect(screen.getByLabelText("location").textContent).toBe("/");
  });

  it("폰에서는 탭 막대 위까지 채우고 PC에서는 다음 작업 카드가 보이는 높이로 제한한다", () => {
    const css = readFileSync(COVER_CSS, "utf8");
    expect(css).toMatch(/\.home-cover \{[^}]*min-block-size: max\(30rem, calc\(100svh/u);
    expect(css).toContain("min-block-size: clamp(34rem, 74svh, 46rem)");
    expect(css).toContain("@media (forced-colors: active)");
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\s*\(/u);
  });
});
