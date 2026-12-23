// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { PlayPage } from "./PlayPage";
import { useI18n } from "@/shared/lib/i18n";

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
});

/** 분류와 검색은 '놀이 찾기'를 눌러야 펼쳐진다. */
async function openFinder() {
  const more = screen.getByRole("button", { name: "더보기" });
  expect(screen.queryByRole("group", { name: "콘텐츠 분류" })).toBeNull();
  fireEvent.keyDown(more, { key: "Enter" });
  const find = screen.getByRole("menuitemcheckbox", { name: "놀이 찾기" });
  expect(find.getAttribute("aria-checked")).toBe("false");
  fireEvent.click(find);
  expect(await screen.findByRole("group", { name: "콘텐츠 분류" })).toBeTruthy();
}

describe("PlayPage (GAP-R4-05 Round 5 filter chip touch target & group role accessibility)", () => {
  it("콘텐츠 분류 필터 바(.play-filter-tabs)에 role='group', aria-label='콘텐츠 분류', 8px 간격, 44px 터치 타깃 및 긴 한국어 줄바꿈 보호를 적용한다", async () => {
    render(
      <MemoryRouter initialEntries={["/play"]}>
        <PlayPage />
      </MemoryRouter>,
    );
    await openFinder();

    const filterGroup = screen.getByRole("group", { name: "콘텐츠 분류" });
    expect(filterGroup).toBeTruthy();
    expect(filterGroup.getAttribute("data-testid")).toBe("play-filter-tabs");
    expect(filterGroup.style.gap).toBe("8px");

    const chips = within(filterGroup).getAllByRole("button");
    expect(chips).toHaveLength(6);

    for (const chip of chips) {
      expect(chip.className).toContain("min-h-11");
      expect(chip.className).toContain("min-w-11");
      expect(chip.className).toContain("focus-visible:outline");
      expect(chip.className).toContain("[overflow-wrap:anywhere]");
      expect(chip.style.minHeight).toBe("44px");
      expect(chip.style.minWidth).toBe("44px");
    }

    const searchBox = screen.getByRole("searchbox");
    expect(searchBox.style.minHeight).toBe("44px");
  });

  it("분류 필터 칩 클릭 시 aria-pressed·data-state 선택 상태와 필터링 결과가 즉시 반영된다", async () => {
    render(
      <MemoryRouter initialEntries={["/play"]}>
        <PlayPage />
      </MemoryRouter>,
    );
    await openFinder();

    const allChip = screen.getByTestId("play-filter-chip-all");
    const drawChip = screen.getByTestId("play-filter-chip-draw");
    const favoritesChip = screen.getByTestId("play-filter-chip-favorites");

    expect(allChip.getAttribute("aria-pressed")).toBe("true");
    expect(allChip.getAttribute("data-state")).toBe("active");
    expect(drawChip.getAttribute("aria-pressed")).toBe("false");
    expect(drawChip.getAttribute("data-state")).toBe("inactive");

    fireEvent.click(drawChip);
    expect(drawChip.getAttribute("aria-pressed")).toBe("true");
    expect(drawChip.getAttribute("data-state")).toBe("active");
    expect(allChip.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(favoritesChip);
    expect(favoritesChip.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText(/좋아하는 콘텐츠를 모아 보세요|No favorite items yet/i)).toBeTruthy();
  });

  it("콘텐츠 분류 필터 그룹 내에서 키보드 화살표(ArrowRight/ArrowLeft/Home/End)로 칩 포커스가 순환 이동한다", async () => {
    render(
      <MemoryRouter initialEntries={["/play"]}>
        <PlayPage />
      </MemoryRouter>,
    );
    await openFinder();

    const allChip = screen.getByTestId("play-filter-chip-all");
    const drawChip = screen.getByTestId("play-filter-chip-draw");
    const favoritesChip = screen.getByTestId("play-filter-chip-favorites");

    allChip.focus();
    expect(document.activeElement).toBe(allChip);

    fireEvent.keyDown(allChip, { key: "ArrowRight" });
    expect(document.activeElement).toBe(drawChip);

    fireEvent.keyDown(drawChip, { key: "End" });
    expect(document.activeElement).toBe(favoritesChip);

    fireEvent.keyDown(favoritesChip, { key: "ArrowRight" });
    expect(document.activeElement).toBe(allChip);

    fireEvent.keyDown(allChip, { key: "ArrowLeft" });
    expect(document.activeElement).toBe(favoritesChip);

    fireEvent.keyDown(favoritesChip, { key: "Home" });
    expect(document.activeElement).toBe(allChip);
  });

  it("긴 한국어 검색어 입력 시 레이아웃 오류 없이 빈 상태 및 전체 복구 동선이 동작한다", async () => {
    render(
      <MemoryRouter initialEntries={["/play"]}>
        <PlayPage />
      </MemoryRouter>,
    );
    await openFinder();

    const searchBox = screen.getByRole("searchbox");
    fireEvent.change(searchBox, {
      target: { value: "초장문한국어검색어_존재하지않는창작놀이터미니게임카테고리테스트" },
    });

    const resetBtn = screen.getByRole("button", { name: "전체 콘텐츠 보기" });
    expect(resetBtn).toBeTruthy();
    fireEvent.click(resetBtn);
    expect(screen.getByTestId("play-filter-chip-all").getAttribute("aria-pressed")).toBe("true");
  });

  it("초기 마운트 시 h1에 강제 포커스를 주지 않고, 검색어 지우기(X) 버튼으로 즉시 초기화할 수 있다", async () => {
    render(
      <MemoryRouter initialEntries={["/play"]}>
        <PlayPage />
      </MemoryRouter>,
    );
    await openFinder();

    const heading = screen.getByRole("heading", { level: 1 });
    expect(document.activeElement).not.toBe(heading);

    const searchBox = screen.getByRole("searchbox") as HTMLInputElement;
    expect(screen.queryByTestId("play-search-clear")).toBeNull();
    fireEvent.change(searchBox, { target: { value: "퀴즈" } });
    const clearBtn = screen.getByTestId("play-search-clear");
    expect(clearBtn).toBeTruthy();
    fireEvent.click(clearBtn);
    expect(searchBox.value).toBe("");
  });

  it("놀이터 첫 화면은 채움 단추가 '시작' 하나이고, 카드 장식 번호·중복 배지·운세 문구가 없다", () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/play"]}>
        <PlayPage />
      </MemoryRouter>,
    );
    // 첫 화면의 채움 단추는 머리의 '시작' 하나뿐이다.
    const filled = Array.from(container.querySelectorAll('[data-tone="fill"], .play-button.primary'));
    expect(filled.map((element) => element.textContent?.trim())).toEqual(["시작"]);
    expect(container.querySelector(".play-card-index")).toBeNull();
    expect(container.querySelector(".play-local-badge")).toBeNull();
    expect(container.querySelector("#play-title em")).toBeNull();
    expect(container.textContent).not.toContain("운세를 읽던 캐릭터");
    expect(container.querySelectorAll("h1")).toHaveLength(1);
    // 캐릭터 고르기는 접힌 칸 안에 그대로 있다.
    const guide = screen.getByLabelText("캐릭터와 함께하는 창작 놀이터");
    expect(guide.closest("details")?.open).toBe(false);
    expect(within(guide).getAllByRole("link", { hidden: true }).map((link) => link.getAttribute("href"))).toContain("/studio");
  });

  it("분류 선택 표시는 강조색 채움이 아닌 중립 면이고, 히어로 뒤 격자는 없다", () => {
    const css = readFileSync(resolve(process.cwd(), "apps/web/src/domains/play/play-lab.css"), "utf8");
    const pressed = css.match(/\.play-chip\[aria-pressed="true"\] \{([^}]*)\}/u)?.[1] ?? "";
    expect(pressed).not.toContain("--color-accent");
    expect(pressed).toContain("var(--color-raised)");
    expect(css).not.toContain(".play-hero::before");
    expect(css).not.toContain("background-size: 40px 40px");
  });
});

describe("놀이 화면의 새 문구", () => {
  afterEach(() => useI18n.getState().setLang("ko"));

  it("빈 즐겨찾기는 카드에 없는 하트 대신 놀이 안의 단추를 알려 준다", () => {
    render(<MemoryRouter initialEntries={["/play?tab=favorites"]}><PlayPage /></MemoryRouter>);
    expect(screen.getByText("놀이를 열고 즐겨찾기를 누르면 여기에 모여요.")).toBeTruthy();
  });

  it("영어로 바꾸면 머리와 접기 제목도 영어로 나온다", () => {
    useI18n.getState().setLang("en");
    render(<MemoryRouter initialEntries={["/play"]}><PlayPage /></MemoryRouter>);
    expect(screen.getByRole("heading", { level: 1, name: "Play" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: "Choose a game" })).toBeTruthy();
    expect(screen.getByText("One-minute warm-up")).toBeTruthy();
  });
});
