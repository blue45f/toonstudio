// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import { LearnPage } from "./LearnPage";
import { currentHrefs, openLearnNeighbors, openPageExtras } from "./learn-scene-head.test-support";

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

function learningMenu(): HTMLDetailsElement {
  const menu = document.querySelector<HTMLDetailsElement>(".learn-section-menu");
  if (!menu) throw new Error("학습 메뉴가 없습니다.");
  return menu;
}
function openLearningMenu() {
  const menu = learningMenu();
  const summary = menu.querySelector("summary");
  if (!summary) throw new Error("학습 메뉴 열기 버튼이 없습니다.");
  if (!menu.open) fireEvent.click(summary);
  expect(menu.open).toBe(true);
}

const LEARN_DESTINATIONS = [
  "/learn", "/learn/resources", "/learn/classroom", "/learn/classes", "/learn#learning-paths",
  "/learn/direction", "/learn/trace", "/learn/recipes", "/learn/studio", "/learn/glossary", "/learn/process", "/learn/careers",
  "/learn/contract-checklist", "/learn/education", "/learn/accessibility", "/learn/records", "/research",
];

describe("공통 학습 탐색", () => {
  it("명시적으로 연 학습 메뉴 안의 공용 SectionNav 하나가 모든 목적지를 보존한다", () => {
    render(<MemoryRouter initialEntries={["/learn?view=today"]}><LearnPage /></MemoryRouter>);
    openLearningMenu();
    const navigation = screen.getAllByRole("navigation", { name: "배우기 영역" });
    expect(navigation).toHaveLength(1);
    const menu = within(navigation[0]);
    // 목적지는 기존 자체 내비가 보존하던 13곳에 제작 레시피·계약서 검토·접근성 안내·연출 실습을 더한 17곳이다 —
    // 명시 학습 메뉴 한 곳에 보존한다(편입 사유는 LearnSectionShell 주석).
    expect(menu.getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual(LEARN_DESTINATIONS);
    // 이름은 다른 표면의 정본과 맞춘다(클래스룸·교육 안내 등).
    expect(menu.getByRole("link", { name: /클래스룸/u })).toBeTruthy();
    expect(menu.getByRole("link", { name: /교육 안내/u })).toBeTruthy();
    // 현재 위치는 학습 홈 하나만 표시한다.
    const currents = menu.getAllByRole("link").filter((link) => link.getAttribute("aria-current") === "page");
    expect(currents.map((link) => link.getAttribute("href"))).toEqual(["/learn"]);
  });

  it("학습 경로 상세에서는 학습 경로 항목이 현재 위치가 되고, 앵커 착지는 경로 탭을 연다", async () => {
    render(<MemoryRouter initialEntries={["/learn#learning-paths"]}><LearnPage /></MemoryRouter>);
    // 앵커의 실제 계약: 학습 홈이 경로 탭을 열어 보인다(홈의 앵커 처리가 주소를 ?view=paths로
    // 교체하며 hash를 소비하므로, 내비 현재 표시는 학습 홈으로 settled 된다 — 구 내비와 같은 동작).
    const pathsTab = await screen.findByRole("tab", { name: /학습 경로/u });
    expect(pathsTab.getAttribute("aria-selected")).toBe("true");
    cleanup();

    render(<MemoryRouter initialEntries={["/learn/paths/first-three-panels"]}><LearnPage /></MemoryRouter>);
    expect(currentHrefs(openLearnNeighbors())).toEqual(["/learn#learning-paths"]);
  });

  it("내비로 다른 학습 화면에 이동하면 선택 상태가 따라간다", async () => {
    render(<MemoryRouter initialEntries={["/learn?view=today"]}><LearnPage /></MemoryRouter>);
    openLearningMenu();
    const navigation = screen.getByRole("navigation", { name: "배우기 영역" });
    fireEvent.click(within(navigation).getByRole("link", { name: /따라 그리기/u }));
    expect(screen.getByRole("heading", { level: 1, name: "따라 그리기" })).toBeTruthy();
    // 옮긴 화면은 이름표 하나로 같은 17곳을 고른다. 현재 위치는 하나뿐이다.
    expect(screen.queryByRole("navigation", { name: "배우기 영역" })).toBeNull();
    const neighbors = openLearnNeighbors();
    expect(neighbors.getAllByRole("menuitem").map((item) => item.getAttribute("href"))).toEqual(LEARN_DESTINATIONS);
    expect(currentHrefs(neighbors)).toEqual(["/learn/trace"]);
  });

  it("접근성 안내 화면은 같은 내비에서 현재 위치로 표시되고 학습 진행 스트립은 얹지 않는다", async () => {
    render(<MemoryRouter initialEntries={["/learn/accessibility"]}><LearnPage /></MemoryRouter>);
    const neighbors = openLearnNeighbors();
    expect(currentHrefs(neighbors)).toEqual(["/learn/accessibility"]);
    expect(neighbors.getByRole("menuitem", { name: "접근성 있는 웹툰 만들기" }).getAttribute("aria-current")).toBe("page");
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    expect(screen.getByRole("heading", { level: 1, name: "모두의 웹툰" })).toBeTruthy();
    await openPageExtras();
    // 학습 진도와 무관한 안내라 자체 진행 표시 없는 화면용 스트립을 얹지 않는다.
    expect(screen.queryByRole("region", { name: "내 학습 진행" })).toBeNull();
  });

  it("학습 기록 화면도 같은 내비를 사용하며 백업 기능을 유지한다", () => {
    render(<MemoryRouter initialEntries={["/learn/records"]}><LearnPage /></MemoryRouter>);
    expect(screen.getByRole("heading", { level: 1, name: "학습 기록" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "내 학습 기록 보관", hidden: true })).toBeTruthy();
    expect(currentHrefs(openLearnNeighbors())).toEqual(["/learn/records"]);
  });

  it.each(["/learn/trace", "/learn/process"])("자체 진행 표시가 없는 %s 화면의 진행은 쪽 머리의 소개 단추에서 열어 본다", async (route) => {
    render(<MemoryRouter initialEntries={[route]}><LearnPage /></MemoryRouter>);
    // 닫혀 있는 동안에는 그림 귀퉁이 칸 안에만 있다.
    const panel = document.querySelector<HTMLElement>(".page-extras__panel");
    expect(panel?.dataset.open).toBe("false");
    expect(panel?.contains(screen.getByRole("region", { name: "내 학습 진행" }))).toBe(true);
    await openPageExtras();
    expect(panel?.dataset.open).toBe("true");
    const strip = screen.getByRole("region", { name: "내 학습 진행" });
    expect(within(strip).getByRole("progressbar", { name: "내 학습 진행" })).toBeTruthy();
    expect(within(strip).getByRole("link", { name: "내 학습 기록" }).getAttribute("href")).toBe("/learn/records");
  });

  it("진행을 직접 보여 주는 화면에는 진행 표시를 겹쳐 두지 않는다", async () => {
    render(<MemoryRouter initialEntries={["/learn"]}><LearnPage /></MemoryRouter>);
    expect(screen.queryByRole("region", { name: "내 학습 진행" })).toBeNull();
    cleanup();

    render(<MemoryRouter initialEntries={["/learn/records"]}><LearnPage /></MemoryRouter>);
    await openPageExtras();
    expect(screen.queryByRole("region", { name: "내 학습 진행" })).toBeNull();
  });
});
