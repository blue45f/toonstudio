// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { ClassroomProgressVisualHud } from "./ClassroomProgressVisualHud";

afterEach(() => {
  cleanup();
});

describe("ClassroomProgressVisualHud", () => {
  it("주차별 커리큘럼 SVG 블록·달성 도넛 링과 44px 수업 진도 음성 브리핑을 렌더링한다", () => {
    render(
      <ClassroomProgressVisualHud
        templateTitle="웹툰 기초 4주"
        weeks={[
          { week: 1, title: "콘티", summary: "기초", lessonIds: ["l1"], resourceIds: [] },
          { week: 2, title: "선화", summary: "심화", lessonIds: [], resourceIds: [] },
        ]}
        assignments={[
          {
            id: "a1",
            title: "3컷 콘티",
            week: 1,
            lessonId: "l1",
            dueDate: "2026-12-28",
            notes: "",
            completed: true,
          },
          {
            id: "a2",
            title: "선화 제출",
            week: 2,
            lessonId: null,
            dueDate: "",
            notes: "",
            completed: false,
          },
        ]}
      />,
    );

    const hud = screen.getByTestId("classroom-progress-visual-hud");
    expect(hud.textContent).toContain("50%");
    expect(hud.textContent).toContain("과제 완료 1/2");
    expect(hud.querySelector("svg[viewBox='0 0 42 42']")).not.toBeNull();
    expect(hud.querySelector("svg[viewBox='0 0 410 42']")).not.toBeNull();

    const btn = screen.getByTestId("classroom-voice-brief-btn");
    expect(btn.className).toContain("min-h-11");
    expect(btn.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("false");
  });
});
