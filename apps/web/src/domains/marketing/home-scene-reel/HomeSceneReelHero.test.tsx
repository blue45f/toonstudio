// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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
    // 첫 방문의 두 작업 경로와 별도로 단편은 요청한 뒤에만 재생한다.
    expect(cover()?.querySelectorAll("a")).toHaveLength(2);
    expect(cover()?.querySelectorAll("button")).toHaveLength(1);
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

  it("베타·결제 상태와 단편의 길이·소리 여부를 재생 전에 안내한다", () => {
    mount();
    expect(cover()?.querySelectorAll(".home-cover__detail, .home-cover__meta")).toHaveLength(2);
    expect(screen.getByText("베타 운영 중 · 지금은 결제 없음 · 1인 개발")).toBeTruthy();
    expect(screen.getByRole("button", { name: /8초 단편 보기.*소리 포함/u })).toBeTruthy();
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

  it.each(["ko", "en"] as const)("단편은 한 번 누르면 소리와 %s 자막으로 열리고 닫으면 정지하고 초점을 돌려준다", async (lang) => {
    useI18n.setState({ lang });
    const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    const pause = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
    mount();
    expect(play).not.toHaveBeenCalled();
    const open = screen.getByRole("button", { name: /8초 단편|Watch 8s film/u });
    open.focus();
    fireEvent.click(open);
    const dialog = screen.getByRole("dialog", { name: /종이 밖으로|Off the Page/u });
    expect(play).toHaveBeenCalledTimes(1);
    const video = dialog.querySelector("video");
    expect(video?.getAttribute("src")).toBe("/brand/ink-tide/films/seagull.mp4");
    expect(video?.muted).toBe(false);
    expect(video?.controls).toBe(true);
    expect(video?.querySelectorAll('track[kind="captions"]')).toHaveLength(2);
    expect(video?.querySelector("track[default]")?.getAttribute("srclang")).toBe(lang);
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    fireEvent(document, new Event("visibilitychange"));
    expect(pause).toHaveBeenCalledTimes(1);
    hidden.mockReturnValue(false);
    fireEvent(document, new Event("visibilitychange"));
    expect(play).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(pause).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(document.activeElement).toBe(open));
  });

  it("세로 화면에 맞춰 고른 영상과 자막은 시청 중 회전해도 바뀌지 않는다", () => {
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
    const original = window.matchMedia;
    const match = vi.spyOn(window, "matchMedia");
    match.mockImplementation((query) => ({ ...original(query), matches: query.includes("orientation: portrait") }));
    const view = mount();
    fireEvent.click(screen.getByRole("button", { name: /8초 단편 보기/u }));
    const video = screen.getByLabelText("종이 밖으로", { selector: "video" });
    expect(video.getAttribute("src")).toBe("/brand/ink-tide/films/seagull-portrait.mp4");
    expect(video.querySelector("track[default]")?.getAttribute("src")).toBe("/brand/ink-tide/films/seagull-portrait.ko.vtt");
    match.mockImplementation(original);
    view.rerender(<MemoryRouter><HomeSceneReelHero /><LocationProbe /></MemoryRouter>);
    expect(screen.getByLabelText("종이 밖으로", { selector: "video" })).toBe(video);
    expect(video.getAttribute("src")).toBe("/brand/ink-tide/films/seagull-portrait.mp4");
  });

  it("브라우저가 재생을 막으면 안내하고, 불러오기 실패는 다시 시도할 수 있다", async () => {
    const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockRejectedValueOnce(new DOMException("Blocked", "NotAllowedError")).mockResolvedValue(undefined);
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
    mount();
    fireEvent.click(screen.getByRole("button", { name: /8초 단편 보기/u }));
    expect(await screen.findByText(/재생 버튼을 눌러 주세요/u)).toBeTruthy();
    const video = screen.getByLabelText("종이 밖으로", { selector: "video" });
    fireEvent.error(video);
    expect(screen.getByRole("alert").textContent).toContain("영상을 불러오지 못했어요");
    fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(play).toHaveBeenCalledTimes(2);
    expect(document.activeElement?.tagName).toBe("VIDEO");
  });

  it("가로 화면과 세로 화면 모두 다음 선택을 볼 수 있도록 표지를 제한한다", () => {
    const css = readFileSync(COVER_CSS, "utf8");
    expect(css).toContain("--home-cover-art-height: clamp(10rem, 35svh, 21rem)");
    expect(css).toContain("min-block-size: clamp(29rem, 56svh, 42rem)");
    expect(css).toContain("@media (forced-colors: active)");
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\s*\(/u);
  });
});
