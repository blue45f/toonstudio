// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";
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

function showPlayer() {
  render(<HomeTourDialog />);
  const trigger = screen.getByRole("button", { name: /시연 영상 보기|Watch demo/u });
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

  it("영어 자막과 불러오기 실패 안내를 제공한다", () => {
    useI18n.setState({ lang: "en" });
    const { video } = showPlayer();
    expect(video.querySelector<HTMLTrackElement>('track[srclang="en"]')?.default).toBe(true);
    fireEvent.error(video);
    expect(screen.getByRole("alert").textContent).toContain("Video unavailable");
    expect(screen.queryByRole("group", { name: "Short clips" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Close video" }));
    expect(document.querySelector("video")).toBeNull();
  });
});
