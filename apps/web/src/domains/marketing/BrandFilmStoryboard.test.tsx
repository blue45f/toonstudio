// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { BRAND_FILM_SCENE_TILES } from "./brand-film-scene-tiles";
import { BrandFilmStoryboard } from "./BrandFilmStoryboard";
import { CREATOR_FILM, HOME_COPY } from "./creator-home-content";

const TITLES = HOME_COPY.ko.chapterLabels;

describe("BrandFilmStoryboard 장면 그림", () => {
  beforeEach(() => {
    act(() => {
      useI18n.getState().setLang("ko");
    });
  });
  afterEach(cleanup);

  it("필름의 장면마다 그림 하나를 두고, 누르면 그 장면의 시작 시각을 넘긴다", () => {
    const onPlay = vi.fn();
    render(<BrandFilmStoryboard label="영상 장면" titles={TITLES} activeChapter={null} onPlay={onPlay} />);

    expect(BRAND_FILM_SCENE_TILES).toHaveLength(CREATOR_FILM.chapters.length);
    const tiles = screen.getAllByRole("button");
    expect(screen.getByRole("list", { name: "영상 장면" }).contains(tiles[0]!)).toBe(true);
    for (const [index, tile] of tiles.entries()) {
      // 짧은 이름표 대신 전체 장면 제목이 화면 낭독기에 읽힌다.
      expect(tile.getAttribute("aria-label")).toContain(TITLES[index]);
      expect(tile.hasAttribute("aria-pressed")).toBe(false);
      fireEvent.click(tile);
    }
    expect(onPlay.mock.calls.map(([seconds]) => seconds)).toEqual([...CREATOR_FILM.chapters]);
  });

  it("재생 중인 장면만 눌린 상태로 알린다", () => {
    render(<BrandFilmStoryboard label="영상 장면" titles={TITLES} activeChapter={1} onPlay={vi.fn()} />);
    expect(screen.getAllByRole("button").map((tile) => tile.getAttribute("aria-pressed"))).toEqual(["false", "true", "false", "false"]);
  });

  it("움직이는 배경 영상을 스스로 틀지 않는다", () => {
    const { container } = render(<BrandFilmStoryboard label="영상 장면" titles={TITLES} activeChapter={null} onPlay={vi.fn()} />);
    expect(container.querySelector("video[autoplay]")).toBeNull();
    expect(container.querySelector("video")).toBeNull();
  });
});
