// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { LESSONS } from "./learning-content";
import { emptyProgress, type LearningProgress, type Lesson } from "./learning-model";
import { buildSessionPlan, getPathLessons, recommendLearningPath } from "./learning-paths";
import { DEFAULT_LEARNING_PROFILE, saveLearningProfile } from "./learning-profile";
import { LearnPage as LearnContent } from "./LearnContent";
import { LearningHome } from "./LearningHome";
import { isLearnSceneHome } from "./learn-home-mode";

const state = vi.hoisted(() => ({ progress: { version: 1, lessons: {}, bookmarks: [] } as LearningProgress, warning: "", reset: vi.fn() }));
vi.mock("./use-learning-progress", () => ({ useLearningProgress: () => state }));

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{`${location.pathname}${location.search}`}</output>;
}

function mount(url = "/learn") {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/learn" element={<LearningHome />} />
        <Route path="/learn/*" element={<LearnContent />} />
      </Routes>
      <LocationProbe />
    </MemoryRouter>,
  );
}

function recordChecks(lesson: Lesson, completed = true) {
  state.progress.lessons[lesson.id] = {
    checks: lesson.checks.map((_, index) => index),
    answer: lesson.quiz.answer,
    notes: "",
    completed,
  };
}

function openMenu(name: string) {
  fireEvent.keyDown(screen.getByRole("button", { name }), { key: "Enter" });
}

function countVisibleInteractiveControls(root: ParentNode): number {
  const controls = root.querySelectorAll<HTMLElement>("a[href], button, summary, input, select, textarea");
  return Array.from(controls).filter((element) => {
    const closedDetails = element.closest("details:not([open])");
    if (closedDetails && element.tagName !== "SUMMARY") return false;
    if (element.closest(".page-extras__panel[data-open='false']")) return false;
    return true;
  }).length;
}

afterEach(() => {
  cleanup();
  localStorage.clear();
  state.progress = emptyProgress();
  state.warning = "";
  act(() => useI18n.setState({ lang: "ko" }));
});

describe("/learn 장면 첫 화면", () => {
  it("첫 화면 예산을 지킨다: 주 CTA 1개·강의 카드 3장·컨트롤 9개 이하·문단 0·나머지는 닫힌 단일 details", () => {
    const { container } = mount();
    expect(screen.getByRole("heading", { level: 1, name: "배우기" })).toBeTruthy();
    const start = screen.getByRole("link", { name: "첫 강의 시작" });
    expect(start.getAttribute("href")).toContain(`/learn/lessons/${LESSONS[0]?.id}`);
    expect(container.querySelectorAll(".scene-action:not([data-tone='line'])")).toHaveLength(1);
    expect(screen.queryAllByRole("tab")).toHaveLength(0);
    expect(container.querySelectorAll(".learn-scene-home p")).toHaveLength(0);

    const grid = screen.getByRole("group", { name: "강의 목록" });
    const tiles = within(grid).getAllByRole("link");
    expect(tiles).toHaveLength(Math.min(3, LESSONS.length));
    const [today, ...others] = getPathLessons(recommendLearningPath("first-episode", "starter"));
    expect(container.querySelector(".learn-scene-next__title")?.textContent).toBe(today?.title);
    expect(tiles.map((tile) => tile.getAttribute("href"))).toEqual(
      others.map(({ id }) => `/learn/lessons/${id}?from=first-three-panels`),
    );
    expect(tiles[0]?.getAttribute("aria-label")).toContain(`약 ${others[0]?.minutes}분`);
    expect(tiles[0]?.querySelector(".picture-tile__note")?.textContent).toBe(`약 ${others[0]?.minutes}분`);

    const catalog = screen.getByTestId("learn-scene-catalog-disclosure") as HTMLDetailsElement;
    expect(catalog.open).toBe(false);
    expect(catalog.querySelectorAll("details")).toHaveLength(0);
    expect(catalog.querySelector("summary")?.className).toContain("min-h-11");
    expect(countVisibleInteractiveControls(container.querySelector(".learn-scene-home")!)).toBeLessThanOrEqual(9);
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

  it("앞 강의를 건너뛰면 저장한 계획이 고른 강의의 그림·진도·도착 위치가 일치한다", () => {
    const profile = { ...DEFAULT_LEARNING_PROFILE, goal: "visual", level: "growing", sessionMinutes: 15 } as const;
    expect(saveLearningProfile(localStorage, profile)).toBe(true);
    const path = recommendLearningPath(profile.goal, profile.level);
    const active = getPathLessons(path)[2];
    if (!active) throw new Error("그림 경로의 세 번째 강의가 없습니다.");
    state.progress.lessons[active.id] = { checks: [0], answer: null, notes: "연습 중인 메모", completed: false };
    const [planned] = buildSessionPlan(path, state.progress, profile.sessionMinutes);
    expect(planned?.id).toBe("color-layers");

    const { container } = mount();
    const current = screen.getByRole("link", { name: "이어서 배우기" });
    const href = `/learn/lessons/${active.id}?from=${path.id}`;
    expect(current.getAttribute("href")).toBe(href);
    expect(container.querySelector(".learn-scene-next__title")?.textContent).toBe(planned?.title);
    expect(container.querySelector(".scene-head img")?.getAttribute("src")).toMatch(/\/layer\.webp$/u);
    expect(screen.getByText("3강")).toBeTruthy();
    expect(screen.getByText("자가 확인 25%")).toBeTruthy();
    const cuts = screen.getByRole("img", { name: /추천 경로 4컷 중 0컷 완료/u });
    const steps = Array.from(cuts.querySelectorAll("[data-state]"));
    expect(steps.map((step) => step.hasAttribute("data-next"))).toEqual([false, false, true, false]);
    expect(steps[2]?.querySelector<HTMLElement>(".learn-next-lesson__fill")?.style.inlineSize).toBe("25%");
    expect(screen.queryByText("연습 중인 메모")).toBeNull();

    fireEvent.click(current);
    expect(screen.getByTestId("location").textContent).toBe(href);
    expect(screen.getByRole("heading", { level: 1, name: active.title })).toBeTruthy();
    expect(screen.getByRole("navigation", { name: "수업 단계" }).textContent).toContain("자가 점검 25%");
    expect(screen.getByRole("link", { name: /3\/4 수업/u }).getAttribute("href")).toBe(`/learn/paths/${path.id}`);
  });

  it("메모만 있거나 자가 확인을 마쳐도 직접 완료를 기록하기 전에는 진행 중이다", () => {
    const [first, second] = getPathLessons(recommendLearningPath("first-episode", "starter"));
    if (!first || !second) throw new Error("첫 두 강의가 필요합니다.");
    state.progress.lessons[first.id] = { checks: [], answer: null, notes: "미공개 원고", completed: false };
    recordChecks(second, false);
    mount();
    expect(screen.getByText("실습 메모 있음")).toBeTruthy();
    expect(screen.queryByText("미공개 원고")).toBeNull();
    expect(screen.getByRole("link", { name: "이어서 배우기" }).getAttribute("href")).toContain(first.id);
    expect(screen.getByRole("link", { name: /완료 표시만 남음/u }).getAttribute("href")).toContain(second.id);
    const cuts = screen.getByRole("img", { name: /추천 경로 4컷 중 0컷 완료/u });
    expect(cuts.querySelectorAll('[data-state="in-progress"]')).toHaveLength(2);
    expect(cuts.querySelectorAll("[data-next]")).toHaveLength(1);
    expect(cuts.querySelectorAll('[data-state="completed"]')).toHaveLength(0);
  });

  it("진행 중인 강의가 없으면 남은 강의를 시작하고 경로를 마치면 복습한다", () => {
    const path = recommendLearningPath("first-episode", "starter");
    const [first, ...others] = getPathLessons(path);
    if (!first) throw new Error("첫 강의가 필요합니다.");
    recordChecks(first);
    const { unmount } = mount();
    expect(screen.getByRole("link", { name: "다음 강의 시작" }).getAttribute("href"))
      .toBe(`/learn/lessons/${others[0]?.id}?from=${path.id}`);
    expect(screen.queryByRole("link", { name: "첫 강의 시작" })).toBeNull();
    unmount();
    others.forEach((lesson) => recordChecks(lesson));
    mount();
    expect(screen.getByRole("link", { name: "복습하기" }).getAttribute("href"))
      .toBe(`/learn/lessons/${first.id}?from=${path.id}`);
    const cuts = screen.getByRole("img", { name: /추천 경로 4컷 중 4컷 완료/u });
    expect(cuts.querySelector("[data-next]")).toBeNull();
    expect(cuts.querySelectorAll('[data-state="completed"] svg')).toHaveLength(4);
  });

  it("경로 밖의 강의도 필터에서 열고, 실제 추천 경로에만 돌아갈 주소를 붙인다", () => {
    state.progress.lessons.inking = { checks: [0], answer: null, notes: "", completed: false };
    mount("/learn?show=doing");
    const grid = screen.getByRole("group", { name: "강의 목록" });
    expect(within(grid).getByRole("link").getAttribute("href")).toBe("/learn/lessons/inking");
    expect(screen.getByRole("link", { name: "첫 강의 시작" }).getAttribute("href"))
      .toBe("/learn/lessons/story-board?from=first-three-panels");
  });

  it("닫힌 details 안에서 거르기 하나로 강의를 고르고 Escape로 접으면 summary로 초점이 돌아온다", () => {
    const first = LESSONS[0];
    if (!first) throw new Error("강의 없음");
    recordChecks(first);
    mount();
    const catalog = screen.getByTestId("learn-scene-catalog-disclosure") as HTMLDetailsElement;
    const summary = catalog.querySelector("summary")!;
    expect(catalog.open).toBe(false);
    fireEvent.click(summary);
    expect(catalog.open).toBe(true);

    openMenu("거르기");
    const done = screen.getByRole("menuitemcheckbox", { name: "끝냄" });
    expect(done.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(done);
    expect(screen.getByTestId("location").textContent).toBe("/learn?show=done");

    const filteredCatalog = screen.getByTestId("learn-scene-catalog-disclosure") as HTMLDetailsElement;
    expect(filteredCatalog.open).toBe(true);
    openMenu("거르기");
    expect(screen.getByRole("menuitemcheckbox", { name: "끝냄" }).getAttribute("aria-checked")).toBe("true");
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });

    const tiles = within(screen.getByRole("group", { name: "강의 목록" })).getAllByRole("link");
    expect(tiles).toHaveLength(1);
    expect(tiles[0]?.getAttribute("aria-label")).toContain("완료");

    tiles[0]!.focus();
    fireEvent.keyDown(tiles[0]!, { key: "Escape" });
    expect(filteredCatalog.open).toBe(false);
    expect(document.activeElement).toBe(filteredCatalog.querySelector("summary"));
  });

  it("고른 결과가 없으면 그림과 '전체 보기' 하나로 돌아온다", () => {
    mount("/learn?show=doing");
    expect((screen.getByTestId("learn-scene-catalog-disclosure") as HTMLDetailsElement).open).toBe(true);
    expect(screen.queryByRole("group", { name: "강의 목록" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "전체 보기" }));
    expect(screen.getByRole("group", { name: "강의 목록" })).toBeTruthy();
    expect((screen.getByTestId("learn-scene-catalog-disclosure") as HTMLDetailsElement).open).toBe(false);
  });

  it("학습 메뉴·탭 허브·주소 복사·CSV·기록 지우기는 모두 ⋯ 한 번으로 닿는다", () => {
    mount();
    openMenu("더보기");
    expect([...document.querySelectorAll(".more-menu__group")].map((head) => head.textContent)).toEqual(["오늘의 학습", "배우기", "실습·참고", "내 학습"]);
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

  it("영문 모드에서 첫 화면 조작과 접기 라벨에 한글이 남지 않는다", () => {
    act(() => useI18n.setState({ lang: "en" }));
    const { container } = mount();
    expect(screen.getByRole("heading", { level: 1, name: "Learn" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Start the first lesson" })).toBeTruthy();
    expect(screen.getByText("From one sentence to three panels")).toBeTruthy();
    expect(screen.getByText("Today’s lesson")).toBeTruthy();
    expect(screen.getByText("0/4 done")).toBeTruthy();
    const catalog = screen.getByTestId("learn-scene-catalog-disclosure");
    const summary = catalog.querySelector("summary");
    if (!summary) throw new Error("강의 목록을 열 수 없습니다.");
    expect(summary.textContent).toContain("Browse all lessons & filter");
    expect(summary.textContent).not.toMatch(/[가-힣]/u);
    fireEvent.click(summary);
    for (let page = 0; page < LESSONS.length; page += 1) {
      const more = within(catalog).queryByRole("button", { name: /^Show \d+ more$/u });
      if (!more) break;
      fireEvent.click(more);
    }
    const links = Array.from(container.querySelectorAll<HTMLAnchorElement>('a[href^="/learn/lessons/"]'));
    expect(links.map(({ pathname }) => pathname).sort()).toEqual(
      LESSONS.map(({ id }) => `/learn/lessons/${id}`).sort(),
    );
    for (const link of links) expect(link.textContent).not.toMatch(/[가-힣]/u);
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
