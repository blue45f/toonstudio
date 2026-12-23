// @vitest-environment jsdom
import { act, cleanup, fireEvent, render as renderUi, screen } from "@testing-library/react";
import { createRef } from "react";
import type { ReactElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CREATOR_FILM, CREATOR_FILM_CHAPTER_LINKS, HOME_COPY } from "./creator-home-content";
import { CreatorBrandFilm } from "./CreatorBrandFilm";
import type { CreatorBrandFilmStageController } from "./CreatorBrandFilm";

const render = (ui: ReactElement) => renderUi(<MemoryRouter>{ui}</MemoryRouter>);

beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, "readyState", "get").mockReturnValue(1);
  vi.spyOn(HTMLMediaElement.prototype, "duration", "get").mockReturnValue(24);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("creator brand film interaction", () => {
  it("keeps the video unmounted before activation and offers all three downloads", () => {
    const { container } = render(<CreatorBrandFilm copy={HOME_COPY.ko} locale="ko" />);
    expect(container.querySelector("video")).toBeNull();
    const links = container.querySelectorAll("a[download]");
    expect(links.length).toBe(3);
    expect(Array.from(links).every((link) => link.getAttribute("href")?.startsWith("/brand/"))).toBe(true);
  });
  it("moves focus to native controls then restores it to the poster on close", () => {
    const { container } = render(<CreatorBrandFilm copy={HOME_COPY.ko} locale="ko" />);
    fireEvent.click(screen.getByTestId("creator-film-play"));
    const video = container.querySelector("video");
    expect(video).not.toBeNull();
    expect(document.activeElement).toBe(video);
    expect(video?.controls).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: HOME_COPY.ko.filmReset }));
    expect(container.querySelector("video")).toBeNull();
    expect(document.activeElement).toBe(screen.getByTestId("creator-film-play"));
  });
  it("updates the current chapter from real media time and recovers from an error", () => {
    const { container } = render(<CreatorBrandFilm copy={HOME_COPY.en} locale="en" />);
    fireEvent.click(screen.getByTestId("creator-film-play"));
    const video = container.querySelector("video")!;
    video.currentTime = 13;
    fireEvent.timeUpdate(video);
    expect(screen.getByRole("button", { name: /Stories and spaces/ }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.error(video);
    expect(container.querySelector("video")).toBeNull();
    expect(screen.getByRole("alert").textContent).toContain(HOME_COPY.en.filmError);
    expect(document.activeElement).toBe(screen.getByTestId("creator-film-play"));
    fireEvent.click(screen.getByRole("button", { name: HOME_COPY.en.retry }));
    expect(container.querySelector("video")).not.toBeNull();
  });
});

describe("folded film stage", () => {
  const ERA = /현재 브랜드 색과 달라요/u;

  it("keeps the player folded until a scene is pressed, then plays from that scene and takes focus", () => {
    const { container } = render(<CreatorBrandFilm copy={HOME_COPY.ko} locale="ko" folded />);
    expect(screen.queryByTestId("creator-film-play")).toBeNull();
    expect(screen.queryByText(ERA)).toBeNull();
    expect(container.querySelectorAll("a[download]")).toHaveLength(0);

    const tile = screen.getByRole("button", { name: /이야기와 공간/u });
    tile.focus();
    fireEvent.click(tile);
    const video = container.querySelector("video")!;
    expect(document.activeElement).toBe(video);
    expect(video.currentTime).toBe(CREATOR_FILM.chapters[2]);
    expect(tile.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText(ERA)).toBeTruthy();
    expect(container.querySelectorAll("a[download]")).toHaveLength(3);

    fireEvent.click(screen.getByRole("button", { name: "접기" }));
    // 초점이 돌아간 장면 그림은 짧은 미리보기를 스스로 틀 수 있어 필름만 골라 본다.
    expect(container.querySelector("#creator-brand-video")).toBeNull();
    expect(screen.queryByText(ERA)).toBeNull();
    expect(document.activeElement).toBe(tile);
  });

  it("lets the page play from the start or open the downloads without playing", () => {
    const controller = createRef<CreatorBrandFilmStageController>();
    const { container } = render(<CreatorBrandFilm copy={HOME_COPY.ko} locale="ko" folded controllerRef={controller} />);
    act(() => controller.current?.showDownloads());
    expect(container.querySelector("video")).toBeNull();
    const downloads = container.querySelector<HTMLDetailsElement>(".mk-film__downloads")!;
    expect(downloads.open).toBe(true);
    expect(document.activeElement).toBe(downloads.querySelector("summary"));
    act(() => controller.current?.playFrom(0));
    expect(document.activeElement).toBe(container.querySelector("video"));
  });

  it("ignores the player shortcuts while it is folded", () => {
    const { container } = render(<CreatorBrandFilm copy={HOME_COPY.ko} locale="ko" folded />);
    fireEvent.keyDown(screen.getByRole("button", { name: /아이디어의 시작/u }), { key: "ArrowRight" });
    expect(container.querySelector("video")).toBeNull();
  });
});

describe("creator brand film chapters", () => {
  it("links every scene to the feature it shows", () => {
    const { container } = render(<CreatorBrandFilm copy={HOME_COPY.ko} locale="ko" />);
    const links = Array.from(container.querySelectorAll<HTMLAnchorElement>(".mk-film__feature"));
    expect(CREATOR_FILM_CHAPTER_LINKS).toHaveLength(CREATOR_FILM.chapters.length);
    expect(links.map((link) => link.getAttribute("href"))).toEqual(CREATOR_FILM_CHAPTER_LINKS.map((link) => link.href));
  });

  it("toggles captions and moves between scenes from the keyboard", () => {
    const { container } = render(<CreatorBrandFilm copy={HOME_COPY.en} locale="en" />);
    const captions = screen.getByRole("button", { name: /^(자막|Captions)$/u });
    expect(captions.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(captions);
    expect(captions.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(screen.getByTestId("creator-film-play"));
    const control = container.querySelector<HTMLElement>("#creator-film .mk-key-scope button")!;
    fireEvent.keyDown(control, { key: "ArrowRight" });
    expect(screen.getByRole("button", { name: /The joy of drawing/ }).getAttribute("aria-pressed")).toBe("true");
    expect(container.querySelector("track")?.getAttribute("src")).toBe(CREATOR_FILM.captionsEn);
  });

  it("renders a single link card without embedding a duplicate player in link-card mode", () => {
    const { container } = render(<CreatorBrandFilm copy={HOME_COPY.ko} locale="ko" presentation="link-card" />);
    expect(screen.getByTestId("creator-film-link-card")).toBeTruthy();
    expect(container.querySelector("video")).toBeNull();
    expect(screen.queryByTestId("creator-film-play")).toBeNull();
    expect(screen.getByRole("link", { name: /9분 18초 제품 투어 보기/u }).getAttribute("href")).toBe("/product-tour");
    expect(screen.getByRole("link", { name: /24초 브랜드 필름 보기/u }).getAttribute("href")).toBe("/brand-film");
  });
});

vi.mock("./use-seekable-media-asset", () => ({ useSeekableMediaAsset: (source: string | null) => ({ source, url: source, error: null, loading: false }) }));
