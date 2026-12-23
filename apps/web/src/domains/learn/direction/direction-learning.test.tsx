// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DirectionExpressionLab } from "./DirectionExpressionLab";
import { DirectionLearningPage } from "./DirectionLearningPage";
import { DirectionLab } from "./DirectionLab";
import { directionReadingPercent } from "./direction-reading-progress";
import { DIRECTION_LESSONS } from "./direction-course";
import { DIRECTION_MODES, directionLessonLink, directionMode } from "./direction-lab-registry";
import { readDirectionResume, rememberDirectionLesson } from "./direction-resume";
import { LearnPage } from "../LearnPage";
import { currentHrefs, openLearnNeighbors } from "../learn-scene-head.test-support";

afterEach(() => { cleanup(); localStorage.clear(); });

describe("연출 학습 동선", () => {
  it("스크롤 읽기 위치는 과제 완료와 별도로 계산하고 화면 밖·잘못된 크기를 제한한다", () => {
    expect(directionReadingPercent(0, 1600, 800)).toBe(0);
    expect(directionReadingPercent(-400, 1600, 800)).toBe(50);
    expect(directionReadingPercent(-900, 1600, 800)).toBe(100);
    expect(directionReadingPercent(100, 500, 800)).toBe(100);
    expect(directionReadingPercent(600, 500, 800)).toBe(0);
    expect(directionReadingPercent(Number.NaN, 1600, 800)).toBe(0);
  });
  it("14개 강좌가 각각의 실제 실습 주소로 연결되고 분류·검색·초기화가 함께 동작한다", () => {
    render(<MemoryRouter initialEntries={["/learn/direction"]}><DirectionLearningPage /></MemoryRouter>);
    expect(document.querySelectorAll(".direction-course-card")).toHaveLength(14);
    for (const lesson of DIRECTION_LESSONS) {
      const mode = directionMode(lesson.id);
      expect(mode).not.toBeNull();
      if (!mode) throw new Error("연결되지 않은 연출 강좌");
      expect(screen.getByRole("heading", { name: lesson.title }).closest("a")?.getAttribute("href")).toBe(directionLessonLink(mode, true));
    }
    fireEvent.keyDown(screen.getByRole("button", { name: /^전체, / }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "감정과 이야기" }));
    expect(document.querySelectorAll(".direction-course-card")).toHaveLength(5);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "존재하지 않는 검색어" } });
    expect(document.querySelectorAll(".direction-course-card")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "필터 초기화" }));
    expect(document.querySelectorAll(".direction-course-card")).toHaveLength(DIRECTION_MODES.length);
  });

  it("저장한 마지막 공개 강좌만 이어보고 저장소 차단·변조 입력을 안전하게 무시한다", () => {
    expect(rememberDirectionLesson(localStorage, "direction-space")).toBe(true);
    render(<MemoryRouter><DirectionLearningPage /></MemoryRouter>);
    expect(screen.getByRole("link", { name: "이어 하기" }).getAttribute("href")).toBe(directionLessonLink("space", true));
    expect(rememberDirectionLesson(localStorage, "https://example.test/")).toBe(false);
    expect(readDirectionResume({ getItem: () => '{"id":"direction-space"}' })).toBeNull();
    expect(readDirectionResume({ getItem: () => { throw new Error("저장 차단"); } })).toBeNull();
    expect(rememberDirectionLesson({ setItem: () => { throw new Error("용량 초과"); } }, "direction-reading")).toBe(false);
  });

  it("학습 실제 라우트가 새 허브를 렌더하고 셸의 현재 목적지를 표시한다", async () => {
    render(<MemoryRouter initialEntries={["/learn/direction"]}><LearnPage /></MemoryRouter>);
    // 실제 경로에서 시작한 동적 가져오기와 Suspense 렌더가 끝난 뒤 접근성 트리를 검사한다.
    await act(async () => { await vi.dynamicImportSettled(); });
    expect(await screen.findByRole("heading", { level: 1, name: "컷 연출" })).toBeTruthy();
    expect(currentHrefs(openLearnNeighbors())).toEqual(["/learn/direction"]);
  });
});

describe("표현 실습", () => {
  it("명도 슬라이더·조명 선택을 실제 비교 화면에 반영하고 키보드로 마지막 옵션에 갈 수 있다", () => {
    render(<DirectionExpressionLab mode="color" />);
    const slider = screen.getByRole("slider", { name: /명도 비교 경계/u });
    fireEvent.change(slider, { target: { value: "85" } });
    expect(document.querySelector<HTMLElement>(".direction-color-overlay")?.style.clipPath).toMatch(/^inset\(0(?:px)? 15% 0(?:px)? 0(?:px)?\)$/u);
    const bright = screen.getByRole("tab", { name: "밝은 조명" });
    fireEvent.keyDown(bright, { key: "End" });
    expect(screen.getByRole("tab", { name: "어두운 조명" }).getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(screen.getByRole("tab", { name: "어두운 조명" }));
    expect(screen.getByRole("tabpanel", { name: "어두운 조명" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "처음 상태" }));
    expect((slider as HTMLInputElement).value).toBe("50");
    expect(screen.getByRole("tab", { name: "밝은 조명" }).getAttribute("aria-selected")).toBe("true");
  });

  it("효과음을 바꾸면 도식에 반영하고 초기화하면 입력과 선택을 함께 되돌린다", () => {
    render(<DirectionExpressionLab mode="lettering" />);
    fireEvent.click(screen.getByRole("tab", { name: "반복" }));
    fireEvent.change(screen.getByRole("textbox", { name: "내 효과음으로 비교" }), { target: { value: "똑똑" } });
    const preview = screen.getByRole("tabpanel", { name: "반복" });
    expect(within(preview).getAllByText("똑똑")).toHaveLength(3);
    fireEvent.click(screen.getByRole("button", { name: "처음 상태" }));
    expect((screen.getByRole("textbox") as HTMLInputElement).value).toBe("");
    expect(screen.getByRole("tabpanel", { name: "큰 소리" })).toBeTruthy();
  });

  it("실습을 확대한 뒤 닫아도 설정이 유지되고 Escape가 초점과 스크롤 잠금을 복구한다", async () => {
    const view = render(<DirectionLab lessonId="direction-color" />);
    const slider = screen.getByRole("slider", { name: /명도 비교 경계/u });
    fireEvent.change(slider, { target: { value: "78" } });
    const trigger = screen.getByRole("button", { name: "실습 크게 보기" });
    trigger.focus();
    fireEvent.click(trigger);
    expect(screen.getByRole("dialog", { name: "연출 실험실" })).toBeTruthy();
    expect(document.body.style.overflow).toBe("hidden");
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect((slider as HTMLInputElement).value).toBe("78");
    expect(document.activeElement).toBe(trigger);
    expect(document.body.style.overflow).toBe("");
    fireEvent.click(trigger);
    view.rerender(<DirectionLab lessonId="direction-color" active={false} />);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.body.style.overflow).toBe("");
    view.rerender(<DirectionLab lessonId="direction-color" active />);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("확대 중 배경 초점 이동을 막고 닫을 때 기존 배경 접근 상태를 복구한다", async () => {
    render(<><button type="button" style={{ visibility: "visible" }}>강좌 이동</button><div inert><button type="button">원래 비활성</button></div><DirectionLab lessonId="direction-shots" /></>);
    const outside = screen.getByRole("button", { name: "강좌 이동" });
    const inactive = screen.getByText("원래 비활성").parentElement;
    const trigger = screen.getByRole("button", { name: "실습 크게 보기" });
    trigger.focus();
    fireEvent.click(trigger);
    const dialog = screen.getByRole("dialog", { name: "연출 실험실" });
    expect(outside.hasAttribute("inert")).toBe(true);
    expect(outside.style.visibility).toBe("hidden");
    outside.focus();
    expect(document.activeElement).toBe(dialog);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(outside.hasAttribute("inert")).toBe(false);
    expect(outside.style.visibility).toBe("visible");
    expect(inactive?.hasAttribute("inert")).toBe(true);
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });
});
