// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ATELIER_ECOSYSTEM_PAGE_HEROES_24 } from "@/shared/audio/atelier-ecosystem-media-packs";

import { AtelierFoldedPageGuide } from "./AtelierFoldedPageGuide";

beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function renderGuide() {
  render(
    <AtelierFoldedPageGuide
      label="작품 찾는 법"
      imageSrc="/hero.webp"
      imageAlt="책상 그림"
      title="장르나 연재 요일로 골라 보세요"
      description="맞는 작품만 모아 보여 줘요."
      audio={{ label: "안내 듣기", src: "/guide.mp3", captionsSrc: "/guide.vtt" }}
      video={{ label: "영상 보기", src: "/guide.mp4", posterSrc: "/poster.webp", captionsSrc: "/video.vtt" }}
    />,
  );
  return screen.getByTestId<HTMLDetailsElement>("atelier-folded-page-guide");
}

function setOpen(details: HTMLDetailsElement, open: boolean) {
  details.open = open;
  fireEvent(details, new Event("toggle"));
}

describe("AtelierFoldedPageGuide", () => {
  it("shows only its name until it is opened", () => {
    const guide = renderGuide();

    expect(guide.open).toBe(false);
    expect(guide.querySelector("summary")?.textContent).toBe("작품 찾는 법");
    expect(guide.querySelector("img, button, audio, video, h2")).toBeNull();
  });

  it("opens the picture and plays one guide at a time", () => {
    const guide = renderGuide();
    setOpen(guide, true);

    expect(screen.getByRole("img", { name: "책상 그림" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "장르나 연재 요일로 골라 보세요" })).toBeTruthy();
    expect(guide.querySelector("audio, video")).toBeNull();
    expect(HTMLMediaElement.prototype.play).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "안내 듣기" }));
    expect(guide.querySelector("audio")?.getAttribute("preload")).toBe("none");
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(1);
    expect(guide.querySelector("audio track")?.getAttribute("src")).toBe("/guide.vtt");

    fireEvent.click(screen.getByRole("button", { name: "영상 보기" }));
    expect(guide.querySelector("audio")).toBeNull();
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(2);
    expect(HTMLMediaElement.prototype.pause).toHaveBeenCalledTimes(1);
    expect(guide.querySelector("video track")?.getAttribute("src")).toBe("/video.vtt");

    fireEvent.click(screen.getByRole("button", { name: "영상 보기" }));
    expect(guide.querySelector("video")).toBeNull();
  });

  it("stops the guide when it is folded again", () => {
    const guide = renderGuide();
    setOpen(guide, true);
    fireEvent.click(screen.getByRole("button", { name: "안내 듣기" }));
    setOpen(guide, false);
    setOpen(guide, true);

    expect(guide.querySelector("audio")).toBeNull();
  });

  it("keeps the start, discover and series guides in plain words", () => {
    const { "create-start": start, "discover-hub": discover, "production-landing": series } = ATELIER_ECOSYSTEM_PAGE_HEROES_24;
    for (const hero of [start, discover, series]) {
      const copy = [hero.eyebrowKo, hero.titleKo, hero.subtitleKo, ...hero.chips.flatMap((chip) => [chip.labelKo, chip.valueKo])].join(" ");
      expect(copy).not.toMatch(/비차단|권위|탐색 축|동선|로컬|아틀리에|프로덕션|대기열|CSV/u);
    }
  });
});
