// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import { LearnPage } from "./LearnPage";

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

describe("공통 학습 탐색", () => {
  it("명시적으로 연 학습 메뉴 안의 공용 SectionNav 하나가 모든 목적지를 보존한다", () => {
    render(<MemoryRouter initialEntries={["/learn?view=today"]}><LearnPage /></MemoryRouter>);
    openLearningMenu();
    const navigation = screen.getAllByRole("navigation", { name: "배우기 영역" });
    expect(navigation).toHaveLength(1);
    const menu = within(navigation[0]);
    // 목적지는 기존 자체 내비가 보존하던 13곳에 제작 레시피·계약서 검토·접근성 안내·연출 실습을 더한 17곳이다 —
    // 명시 학습 메뉴 한 곳에 보존한다(편입 사유는 LearnSectionShell 주석).
    expect(menu.getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual([
      "/learn", "/learn/resources", "/learn/classroom", "/learn/classes", "/learn#learning-paths",
      "/learn/direction", "/learn/trace", "/learn/recipes", "/learn/studio", "/learn/glossary", "/learn/process", "/learn/careers",
      "/learn/contract-checklist", "/learn/education", "/learn/accessibility", "/learn/records", "/research",
    ]);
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
    openLearningMenu();
    const detailNavigation = screen.getByRole("navigation", { name: "배우기 영역" });
    const detailCurrents = within(detailNavigation).getAllByRole("link")
      .filter((link) => link.getAttribute("aria-current") === "page");
    expect(detailCurrents.map((link) => link.getAttribute("href"))).toEqual(["/learn#learning-paths"]);
  });

  it("내비로 다른 학습 화면에 이동하면 선택 상태가 따라간다", async () => {
    render(<MemoryRouter initialEntries={["/learn?view=today"]}><LearnPage /></MemoryRouter>);
    openLearningMenu();
    const navigation = screen.getByRole("navigation", { name: "배우기 영역" });
    fireEvent.click(within(navigation).getByRole("link", { name: /따라 그리기/u }));
    expect(screen.getByRole("heading", { name: /참고 이미지는 가이드로/u })).toBeTruthy();
    expect(screen.getAllByRole("navigation", { name: "배우기 영역" })).toHaveLength(1);
    openLearningMenu();
    const currentNavigation = screen.getByRole("navigation", { name: "배우기 영역" });
    expect(within(currentNavigation).getByRole("link", { name: /따라 그리기/u })
      .getAttribute("aria-current")).toBe("page");
    expect(within(currentNavigation).getByRole("link", { name: /학습 홈/u })
      .getAttribute("aria-current")).toBeNull();
  });

  it("접근성 안내 화면은 같은 내비에서 현재 위치로 표시되고 학습 진행 스트립은 얹지 않는다", () => {
    render(<MemoryRouter initialEntries={["/learn/accessibility"]}><LearnPage /></MemoryRouter>);
    openLearningMenu();
    const navigation = screen.getAllByRole("navigation", { name: "배우기 영역" });
    expect(navigation).toHaveLength(1);
    const currents = within(navigation[0]).getAllByRole("link")
      .filter((link) => link.getAttribute("aria-current") === "page");
    expect(currents.map((link) => link.getAttribute("href"))).toEqual(["/learn/accessibility"]);
    expect(currents[0].textContent).toContain("접근성 있는 웹툰 만들기");
    expect(screen.getByRole("heading", { level: 1, name: "접근성 있는 웹툰 만들기" })).toBeTruthy();
    // 학습 진도와 무관한 안내라 자체 진행 표시 없는 화면용 스트립을 얹지 않는다.
    expect(screen.queryByRole("region", { name: "내 학습 진행" })).toBeNull();
  });

  it("학습 기록 화면도 같은 내비를 사용하며 백업 기능을 유지한다", () => {
    render(<MemoryRouter initialEntries={["/learn/records"]}><LearnPage /></MemoryRouter>);
    openLearningMenu();
    expect(screen.getAllByRole("navigation", { name: "배우기 영역" })).toHaveLength(1);
    expect(screen.getByRole("heading", { name: /배운 과정도/u })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "내 학습 기록 보관" })).toBeTruthy();
  });

  it("자체 진행 표시가 없는 하위 화면의 셸 진행은 명시 학습 메뉴에서 열어 본다", async () => {
    const trace = render(<MemoryRouter initialEntries={["/learn/trace"]}><LearnPage /></MemoryRouter>);
    expect(learningMenu().open).toBe(false);
    openLearningMenu();
    const strip = screen.getByRole("region", { name: "내 학습 진행" });
    expect(within(strip).getByRole("progressbar", { name: "내 학습 진행" })).toBeTruthy();
    expect(within(strip).getByRole("link", { name: "내 학습 기록" }).getAttribute("href")).toBe("/learn/records");
    trace.unmount();

    render(<MemoryRouter initialEntries={["/learn/process"]}><LearnPage /></MemoryRouter>);
    const processMenu = learningMenu();
    expect(processMenu.open).toBe(false);
    const heroTitle = screen.getByRole("heading", { name: "기획부터 계약·제작·연재 운영까지" });
    expect(heroTitle.closest("details")).toBeNull();
    openLearningMenu();
    const processStrip = screen.getByRole("region", { name: "내 학습 진행" });
    expect(processStrip.closest("details")).toBe(processMenu);
    expect(within(processStrip).getByRole("progressbar", { name: "내 학습 진행" })).toBeTruthy();
    expect(within(processStrip).getByRole("link", { name: "내 학습 기록" }).getAttribute("href")).toBe("/learn/records");
    cleanup();

    render(<MemoryRouter initialEntries={["/learn"]}><LearnPage /></MemoryRouter>);
    expect(screen.queryByRole("region", { name: "내 학습 진행" })).toBeNull();
    cleanup();

    render(<MemoryRouter initialEntries={["/learn/records"]}><LearnPage /></MemoryRouter>);
    expect(screen.queryByRole("region", { name: "내 학습 진행" })).toBeNull();
  });
});
