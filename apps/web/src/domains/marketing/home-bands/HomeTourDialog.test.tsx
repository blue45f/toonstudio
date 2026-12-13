// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";
import { HomeProofBand } from "./HomeProofBand";
import { HomeTourDialog } from "./HomeTourDialog";

const original = useI18n.getState().lang;

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: original });
  vi.restoreAllMocks();
});

function showPlayer(demo?: string) {
  render(demo ? <HomeProofBand motionAllowed={false} /> : <HomeTourDialog />);
  const trigger = screen.getByRole("button", { name: demo ?? /시연 영상 보기|Watch demo/u });
  const modal = document.querySelector("dialog");
  if (!modal) throw new Error("시연 창이 없습니다.");
  expect(document.querySelector("video, track")).toBeNull();
  Object.defineProperty(modal, "showModal", { value: () => modal.setAttribute("open", "") });
  Object.defineProperty(modal, "close", { value: () => {
    modal.removeAttribute("open");
    modal.dispatchEvent(new Event("close"));
  } });
  fireEvent.click(trigger);
  const video = modal.querySelector("video");
  if (!video) throw new Error("선택한 영상이 없습니다.");
  return { trigger, modal, video };
}

describe("시연 영상", () => {
  it("열기 전까지 영상을 받지 않고, 선택한 부분에서 멈추고, 닫으면 초점을 돌려준다", () => {
    const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    const pause = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
    const { trigger, video } = showPlayer();
    expect(video.getAttribute("src")).toMatch(/^\/brand\/toonstudio-product-tour\.mp4/u);
    expect(video.autoplay).toBe(false);
    expect(play).not.toHaveBeenCalled();
    expect(video.querySelector<HTMLTrackElement>('track[srclang="ko"]')?.default).toBe(true);
    expect(screen.getByText(/한국어 합성 음성/u)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /3D 구도/u }));
    expect(play).toHaveBeenCalledOnce();
    expect(video.currentTime).toBe(247);
    video.currentTime = 256;
    fireEvent.timeUpdate(video);
    expect(pause).not.toHaveBeenCalled();
    video.currentTime = 257;
    fireEvent.timeUpdate(video);
    expect(pause).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "영상 닫기" }));
    expect(document.querySelector("video, track")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it.each([
    { label: "원고 그리기 시연 11초", start: 119, end: 130 },
    { label: "팀과 검수하기 시연 9초", start: 449, end: 458 },
    { label: "완성본 내보내기 시연 10초", start: 535, end: 545 },
  ])("$label 그림을 선택하면 해당 장면만 재생한 뒤 누른 그림으로 돌아간다", ({ label, start, end }) => {
    const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    const pause = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
    const { trigger, video } = showPlayer(label);
    expect(play).not.toHaveBeenCalled();
    fireEvent.loadedMetadata(video);
    expect(play).toHaveBeenCalledOnce();
    expect(video.currentTime).toBe(start);
    video.currentTime = end;
    fireEvent.timeUpdate(video);
    expect(pause).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "영상 닫기" }));
    expect(document.activeElement).toBe(trigger);
    expect(document.querySelector("video, track")).toBeNull();
  });

  it.each([
    { index: 0, href: "/studio/assets/characters/new", action: "캐릭터 만들기" },
    { index: 1, href: "/studio/canvas", action: "저장 없이 그려 보기" },
    { index: 2, href: "/studio/comic", action: "웹툰 편집기 열기" },
    { index: 3, href: "/studio/bg3d", action: "3D 배경 열기" },
    { index: 4, href: "/production/projects/sample-project/review", action: "예시 원고 검수하기" },
    { index: 5, href: "/studio/publish", action: "검수·내보내기 열기" },
  ])("선택한 시연이 끝나도 $action 링크를 유지하고 직접 탐색하면 해제한다", ({ index, href, action }) => {
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
    const { video, modal } = showPlayer();
    const list = modal.querySelectorAll<HTMLButtonElement>(".hb-tour-scenes button");
    const chosen = list.item(index);
    expect(screen.getByRole("link", { name: "제작 순서와 도구 보기" }).getAttribute("href")).toBe("/create?section=pipeline");
    fireEvent.click(chosen);
    video.currentTime += 12;
    fireEvent.timeUpdate(video);
    expect(chosen.getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByRole("link", { name: action }).getAttribute("href")).toBe(href);
    expect(modal.querySelector("a[href='/production']") !== null).toBe(href === "/studio/publish");
    video.currentTime = 20;
    fireEvent.seeking(video);
    expect(modal.querySelector("a[href='/production']")).toBeNull();
    expect(screen.getByRole("link", { name: "제작 순서와 도구 보기" })).toBeTruthy();
  });

  it("영상을 읽는 중 다른 장면을 누르면 먼저 누른 그림으로 되감기지 않는다", () => {
    const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    const { video } = showPlayer("팀과 검수하기 시연 9초");
    fireEvent.click(screen.getByRole("button", { name: /3D 구도/u }));
    fireEvent.loadedMetadata(video);
    expect(play).toHaveBeenCalledOnce();
    expect(video.currentTime).toBe(247);
    fireEvent.error(video);
    expect(screen.getByRole("link", { name: "3D 배경 열기" }).getAttribute("href")).toBe("/studio/bg3d");
  });

  it("영어 자막과 불러오기 실패 안내를 제공한다", () => {
    useI18n.setState({ lang: "en" });
    const { video } = showPlayer();
    expect(video.querySelector<HTMLTrackElement>('track[srclang="en"]')?.default).toBe(true);
    fireEvent.error(video);
    expect(screen.getByRole("alert").textContent).toContain("Video unavailable");
    expect(screen.getByRole("link", { name: "Explore steps and tools" }).getAttribute("href")).toBe("/create?section=pipeline");
    expect(screen.queryByRole("group", { name: "Short clips" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Close video" }));
    expect(document.querySelector("video")).toBeNull();
  });
});
