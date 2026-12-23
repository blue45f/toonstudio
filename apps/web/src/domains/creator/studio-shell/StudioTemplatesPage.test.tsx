// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MemoryRouter } from "react-router-dom";

import { STUDIO_TEMPLATE_CATEGORIES } from "../project/template-catalog";
import { StudioTemplatesPage } from "./StudioTemplatesPage";

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

const renderPage = (entry = "/studio/templates") => render(<MemoryRouter initialEntries={[entry]}><StudioTemplatesPage /></MemoryRouter>);
const openMenu = (name: RegExp) => fireEvent.keyDown(screen.getByRole("button", { name }), { key: "Enter" });
const chooseMenu = (name: RegExp, role: "menuitem" | "menuitemcheckbox", item: RegExp) => {
  openMenu(name);
  fireEvent.click(screen.getByRole(role, { name: item }));
};
const MORE = /^더보기$|^More$/u;
const KIND = /종류 고르기|Choose a kind/u;
const SIZE = /크기 고르기|Choose a size/u;
const START = /이 템플릿으로 시작|Start with this template/u;
const grid = () => screen.getByRole("group", { name: /^템플릿 \d+개$|^\d+ templates$/u });
const tile = (name: RegExp) => within(grid()).getByRole("button", { name });
const PREVIEW = { name: /선택한 템플릿 구성|Selected template structure/u };

describe("StudioTemplatesPage", () => {
  it("검색 결과가 없으면 시작 행동이 없고 전체 보기로 복구한다", () => {
    renderPage("/studio/templates?q=%EC%9D%BC%EC%B9%98%ED%95%98%EC%A7%80%EC%95%8A%EB%8A%94%EA%B2%80%EC%83%89%EC%96%B4");
    expect(screen.getByRole("searchbox")).toHaveProperty("value", "일치하지않는검색어");
    expect(screen.getByRole("heading", { name: /조건에 맞는 템플릿이 없어요|No matching templates/u })).toBeTruthy();
    expect(screen.queryByRole("complementary", PREVIEW)).toBeNull();
    expect(screen.queryByRole("link", { name: START })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /전체 템플릿 보기|Show all templates/u }));
    expect(screen.queryByRole("searchbox")).toBeNull();
    fireEvent.click(tile(/세로 웹툰 기본 원고|Vertical webtoon episode/u));
    expect(within(screen.getByRole("complementary", PREVIEW)).getByRole("link", { name: START }).getAttribute("href"))
      .toContain("template=webtoon-vertical-episode");
  });

  it("빈 즐겨찾기에는 시작 행동이 없고 검색하면 일치하는 템플릿만 남는다", async () => {
    renderPage();
    chooseMenu(MORE, "menuitemcheckbox", /즐겨찾기만|Favorites only/u);
    expect(screen.queryByRole("link", { name: START })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /전체 템플릿 보기|Show all templates/u }));

    chooseMenu(MORE, "menuitem", /템플릿 찾기|Find a template/u);
    fireEvent.change(await screen.findByRole("searchbox"), { target: { value: "피칭" } });
    expect(within(grid()).queryByText(/4컷·컷툰|Four-panel comic/u)).toBeNull();
    fireEvent.click(tile(/웹툰 피칭 자료|Webtoon pitch deck/u));
    const preview = screen.getByRole("complementary", PREVIEW);
    expect(within(preview).getByRole("heading", { name: /웹툰 피칭 자료|Webtoon pitch deck/u })).toBeTruthy();
    expect(screen.getAllByRole("link", { name: START })).toHaveLength(1);
    expect(within(preview).getByRole("link", { name: START }).getAttribute("href")).toContain("template=presentation-webtoon-pitch");
  });

  it("빈 캔버스가 머리 단추이고, 작품 시작하기로 돌아가는 길은 더보기에 있다", () => {
    renderPage();
    expect(screen.getByRole("heading", { level: 1, name: /^템플릿$|^Templates$/u })).toBeTruthy();
    expect(screen.getByRole("link", { name: /빈 캔버스로 시작|Start blank/u }).getAttribute("href")).toBe("/studio/new?lane=blank");
    openMenu(MORE);
    expect(screen.getByRole("menuitem", { name: /작품 시작하기로|Back to start a work/u }).getAttribute("href")).toBe("/create");
  });

  it("처음에는 몇 장만 보이고 더 보기로 모든 템플릿이 나온다", () => {
    renderPage();
    const total = Number(/\d+/u.exec(grid().getAttribute("aria-label") ?? "")?.[0]);
    expect(within(grid()).getAllByRole("button")).toHaveLength(8);
    expect(total).toBeGreaterThan(8);
    fireEvent.click(screen.getByRole("button", { name: /\d+개 더|\d+ more/u }));
    expect(within(grid()).getAllByRole("button")).toHaveLength(total);
  });

  it("persists favorites without creating another template library", () => {
    renderPage();
    fireEvent.click(tile(/세로 웹툰 기본 원고|Vertical webtoon episode/u));
    const favorite = screen.getByRole("button", { name: /즐겨찾기 전환|Toggle favorite/u });
    fireEvent.click(favorite);
    expect(favorite.getAttribute("aria-pressed")).toBe("true");
    expect(window.localStorage.getItem("toonspectrum:studio-template-favorites:v1"))
      .toContain("webtoon-vertical-episode");
    fireEvent.click(screen.getByRole("button", { name: /^닫기$|^Close$/u }));

    chooseMenu(MORE, "menuitemcheckbox", /즐겨찾기만|Favorites only/u);
    expect(within(grid()).getAllByRole("button")).toHaveLength(1);
    expect(tile(/세로 웹툰 기본 원고|Vertical webtoon episode/u)).toBeTruthy();
  });

  it("종류와 크기를 이름표 두 개로 고르고, 구성 안내에 기본 레이어가 나온다", () => {
    renderPage();
    openMenu(KIND);
    expect(screen.getAllByRole("menuitemcheckbox")).toHaveLength(STUDIO_TEMPLATE_CATEGORIES.length);
    expect(STUDIO_TEMPLATE_CATEGORIES.length).toBe(6);
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: /^웹툰$|^Webtoon$/u }));
    openMenu(KIND);
    expect(screen.getByRole("menuitemcheckbox", { name: /^웹툰$|^Webtoon$/u }).getAttribute("aria-checked")).toBe("true");
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });

    openMenu(SIZE);
    expect(screen.getAllByRole("menuitemcheckbox")).toHaveLength(5);
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: /세로 스크롤 800px|Vertical 800px/u }));
    expect(tile(/세로 웹툰 기본 원고|Vertical webtoon episode/u)).toBeTruthy();
    expect(within(grid()).queryByRole("button", { name: /4컷·컷툰|Four-panel comic/u })).toBeNull();
    chooseMenu(SIZE, "menuitemcheckbox", /정사각 1:1|Square 1:1/u);
    fireEvent.click(tile(/4컷·컷툰|Four-panel comic/u));
    expect(screen.getByText(/콘티 \+ 선화 \+ 밑색 \+ 말풍선 레이어 기본 포함|Includes storyboard \+ line \+ flat color \+ balloon layers/u)).toBeTruthy();
  });

  it("표지·배너 작업대는 접혀 있고 더보기에서 바로 펼친다", async () => {
    renderPage();
    const fold = screen.getByTestId("studio-templates-design-workbench-disclosure").querySelector("details");
    expect(fold?.open).toBe(false);
    chooseMenu(MORE, "menuitem", /표지·배너 여러 장|Batch covers & banners/u);
    await waitFor(() => expect(fold?.open).toBe(true));
  });
});
