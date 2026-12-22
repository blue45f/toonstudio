// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LESSONS } from "./learning-content";
import { emptyProgress, type LearningProgress } from "./learning-model";
import { LearningHome } from "./LearningHome";
import { isLearnSceneHome } from "./learn-home-mode";

const state = vi.hoisted(() => ({ progress: { version: 1, lessons: {}, bookmarks: [] } as LearningProgress, warning: "", reset: vi.fn() }));
vi.mock("./use-learning-progress", () => ({ useLearningProgress: () => state }));

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{`${location.pathname}${location.search}`}</output>;
}

function mount(url = "/learn") {
  return render(<MemoryRouter initialEntries={[url]}><LearningHome /><LocationProbe /></MemoryRouter>);
}

function openMenu(name: string) {
  fireEvent.keyDown(screen.getByRole("button", { name }), { key: "Enter" });
}

afterEach(() => {
  cleanup();
  localStorage.clear();
  state.progress = emptyProgress();
  state.warning = "";
});

describe("/learn 장면 첫 화면", () => {
  it("장면 하나·시작 하나·강의 그림 타일만 두고 탭과 설명 문단은 없다", () => {
    mount();
    expect(screen.getByRole("heading", { level: 1, name: "배우기" })).toBeTruthy();
    const start = screen.getByRole("link", { name: "첫 강의 시작" });
    expect(start.getAttribute("href")).toContain(`/learn/lessons/${LESSONS[0]?.id}`);
    expect(screen.queryAllByRole("tab")).toHaveLength(0);
    expect(document.querySelectorAll(".learn-scene-home p")).toHaveLength(0);
    const grid = screen.getByRole("group", { name: "강의 목록" });
    const tiles = within(grid).getAllByRole("link");
    expect(tiles).toHaveLength(Math.min(8, LESSONS.length));
    expect(tiles[0]?.getAttribute("aria-label")).toContain(`약 ${LESSONS[0]?.minutes}분`);
    // 걸리는 시간은 점이 아니라 숫자로 보인다.
    expect(tiles[0]?.querySelector(".picture-tile__note")?.textContent).toBe(`약 ${LESSONS[0]?.minutes}분`);
  });

  it("하는 중인 강의가 있으면 그 강의가 첫 화면이 되고 컷이 채워진 만큼 진행을 그린다", () => {
    const first = LESSONS[0];
    if (!first) throw new Error("강의 없음");
    state.progress.lessons[first.id] = { checks: [0], answer: null, notes: "", completed: false };
    mount();
    expect(screen.getByRole("heading", { level: 1, name: "배우기" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "이어서 배우기" }).getAttribute("href")).toContain(first.id);
    expect(screen.getAllByText(first.title).length).toBeGreaterThan(0);
    const cuts = screen.getByRole("img", { name: /추천 경로 \d+컷 중 0컷 완료/ });
    expect(cuts.querySelector('[data-state="in-progress"]')).toBeTruthy();
  });

  it("거르기 하나로 강의를 고르고, 주소에 남겨 뒤로 가도 그대로다", () => {
    const first = LESSONS[0];
    if (!first) throw new Error("강의 없음");
    state.progress.lessons[first.id] = { checks: [], answer: null, notes: "", completed: true };
    mount();
    openMenu("거르기");
    const done = screen.getByRole("menuitemcheckbox", { name: "끝냄" });
    expect(done.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(done);
    expect(screen.getByTestId("location").textContent).toBe("/learn?show=done");
    openMenu("거르기");
    expect(screen.getByRole("menuitemcheckbox", { name: "끝냄" }).getAttribute("aria-checked")).toBe("true");
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    const tiles = within(screen.getByRole("group", { name: "강의 목록" })).getAllByRole("link");
    expect(tiles).toHaveLength(1);
    expect(tiles[0]?.getAttribute("aria-label")).toContain("완료");
  });

  it("고른 결과가 없으면 그림과 '전체 보기' 하나로 돌아온다", () => {
    mount("/learn?show=doing");
    expect(screen.queryByRole("group", { name: "강의 목록" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "전체 보기" }));
    expect(screen.getByRole("group", { name: "강의 목록" })).toBeTruthy();
  });

  it("학습 메뉴·탭 허브·주소 복사·CSV·기록 지우기는 모두 ⋯ 한 번으로 닿는다", () => {
    mount();
    openMenu("더보기");
    const href = (name: string | RegExp) => screen.getByRole("menuitem", { name }).getAttribute("href");
    expect(href("학습 설정")).toBe("/learn?view=today#learn-plan");
    expect(href("강좌 찾기")).toBe("/learn?view=library");
    expect(href("역량 지도")).toBe("/learn?view=skills");
    expect(href("문장 연습")).toBe("/learn?view=today#learn-practice");
    expect(href("창작 멘토")).toBe("/learn?view=today#learn-mentor");
    expect(href(/계약서 검토/)).toBe("/learn/contract-checklist");
    expect(href(/클래스룸/)).toBe("/learn/classroom");
    expect(href("기록 지우기")).toBe("/learn?view=today#learn-reset");
    expect(screen.getByRole("menuitem", { name: "주소 복사" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "학습 목차 CSV" })).toBeTruthy();
  });

  it("허브 주소로 오면 예전 탭 허브를 그대로 연다", () => {
    expect(isLearnSceneHome("/learn", "", "")).toBe(true);
    expect(isLearnSceneHome("/learn", "?view=today", "")).toBe(false);
    expect(isLearnSceneHome("/learn", "?track=foundation", "")).toBe(false);
    expect(isLearnSceneHome("/learn", "", "#learn-plan")).toBe(false);
    expect(isLearnSceneHome("/learn/lessons/inking", "", "")).toBe(false);
    mount("/learn?view=today#learn-reset");
    expect(screen.getByRole("tab", { name: /오늘의 학습/ }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("group", { name: "학습 기록 초기화 확인" })).toBeTruthy();
  });
});
