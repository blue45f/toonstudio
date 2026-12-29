// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import { ProductionManuscriptWall } from "./ProductionManuscriptWall";
import {
  columnOf, exampleWall, isLate, loadPlacement, stageFromEpisodeState, stageFromProcessKey, wallFromTasks, weekDays,
  type WallPage,
} from "./manuscript-wall-model";

const THURSDAY = new Date(2026, 11, 17, 10);

afterEach(() => { cleanup(); window.localStorage.clear(); });

describe("원고 벽 모델", () => {
  it("월요일부터 일요일까지 칸을 만들고 주 밖의 원고는 끝 칸에 건다", () => {
    const days = weekDays(THURSDAY);
    expect(days).toEqual(["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19", "2026-12-20"]);
    expect(columnOf("2026-12-01", days)).toBe(0);
    expect(columnOf("2026-12-31", days)).toBe(6);
    expect(columnOf("2026-12-18", days)).toBe(4);
  });

  it("채워진 정도는 회차 상태와 지금 공정에서 나온다", () => {
    expect(stageFromEpisodeState("story-drafting")).toBe("blank");
    expect(stageFromEpisodeState("thumbnailing")).toBe("pencil");
    expect(stageFromEpisodeState("final-art-production")).toBe("color");
    expect(stageFromEpisodeState("published")).toBe("stamp");
    expect(stageFromEpisodeState("paused-health")).toBe("blank");
    expect(stageFromProcessKey("line-art")).toBe("pencil");
    expect(stageFromProcessKey("color")).toBe("color");
    expect(stageFromProcessKey("final-proof")).toBe("stamp");
  });

  it("도장이 없는데 마감이 지난 원고만 늦었다", () => {
    expect(isLate({ day: "2026-12-16", stage: "color" }, "2026-12-17")).toBe(true);
    expect(isLate({ day: "2026-12-16", stage: "stamp" }, "2026-12-17")).toBe(false);
    expect(isLate({ day: "2026-12-17", stage: "blank" }, "2026-12-17")).toBe(false);
  });

  it("한 회차의 여러 일은 가장 이른 마감과 가장 덜 채워진 공정으로 한 장이 된다", () => {
    const base = { bucket: "inProgress", projectId: "p", projectTitle: "연재", status: "in-progress", estimateHours: 1, episodeId: "episode-4" } as const;
    const pages = wallFromTasks([
      { ...base, taskId: "a", taskTitle: "채색", processKey: "color", dueAt: "2026-12-19T03:00:00.000Z" },
      { ...base, taskId: "b", taskTitle: "선화", processKey: "line-art", dueAt: "2026-12-18T03:00:00.000Z" },
      { ...base, taskId: "c", taskTitle: "마감 없음", processKey: "tone", dueAt: null, episodeId: "episode-5" },
    ], "ko");
    expect(pages).toHaveLength(1);
    expect(pages[0]).toMatchObject({ label: "4화", stage: "pencil", day: "2026-12-18", href: "/production/projects/p/episodes/episode-4" });
  });

  it("예시 벽은 예시 팀의 회차만 쓴다", () => {
    const pages = exampleWall([
      { episodeId: "episode-11", state: "published", openBlockerCount: 0 },
      { episodeId: "episode-12", state: "art-clarification", openBlockerCount: 1 },
    ], "밤의 우편배달부", THURSDAY, "en");
    expect(pages.map((page) => [page.label, page.stage, page.day])).toEqual([["Ep 11", "stamp", "2026-12-14"], ["Ep 12", "pencil", "2026-12-16"]]);
  });
});

const PAGES: readonly WallPage[] = [
  { id: "p:episode-4", label: "4화", projectTitle: "연재", day: "2026-12-17", stage: "pencil", href: "/production/projects/p/episodes/episode-4" },
];

function renderWall(owner: string | null = "user-1") {
  return render(<MemoryRouter><ProductionManuscriptWall pages={PAGES} today={THURSDAY} owner={owner} /></MemoryRouter>);
}

describe("원고 벽", () => {
  it("오늘 칸을 모양으로도 표시하고 단계 그림의 이름표를 둔다", () => {
    renderWall();
    const today = document.querySelector("[data-today='true']");
    expect(today?.getAttribute("data-wall-day")).toBe("2026-12-17");
    expect(within(screen.getByRole("list", { name: "진행 단계" })).getAllByRole("listitem").map((item) => item.textContent))
      .toEqual(["시작", "선", "색", "완료"]);
  });

  it("날짜 칸은 aria-label 대신 화면 밖 글자로 요일·날짜·오늘을 전한다", () => {
    renderWall();
    const dates = document.querySelectorAll(".manuscript-wall__date");
    expect(dates).toHaveLength(7);
    dates.forEach((date) => {
      expect(date.hasAttribute("aria-label")).toBe(false);
      expect(date.querySelector(":scope > .sr-only")).not.toBeNull();
      expect(date.querySelectorAll(":scope > [aria-hidden='true']")).toHaveLength(2);
    });
    expect(dates[0]?.querySelector(".sr-only")?.textContent).toBe("월요일 14일");
    const today = document.querySelector("[data-today='true'] .manuscript-wall__date");
    expect(today?.hasAttribute("aria-label")).toBe(false);
    expect(today?.querySelector(".sr-only")?.textContent).toBe("목요일 17일 오늘");
  });

  it("날짜가 바뀌어도 같은 원고에 초점을 두고, 마지막 되돌리기 뒤에도 다시 옮길 수 있다", () => {
    renderWall(null);
    const page = () => screen.getByRole("link", { name: /연재 4화/u });
    page().focus();
    for (const day of ["2026-12-18", "2026-12-19"]) {
      fireEvent.keyDown(page(), { key: "ArrowRight", altKey: true });
      expect(document.activeElement).toBe(page());
      expect(page().closest("[data-wall-day]")?.getAttribute("data-wall-day")).toBe(day);
    }
    const undo = screen.getByRole("button", { name: "되돌리기" });
    undo.focus();
    fireEvent.click(undo);
    expect(document.activeElement).toBe(undo);
    fireEvent.click(undo);
    expect(document.activeElement).toBe(page());
    expect(page().closest("[data-wall-day]")?.getAttribute("data-wall-day")).toBe("2026-12-17");
  });

  it("키보드로 다른 날로 옮기고, 되돌리기로 돌아오며, 옮긴 자리를 기억한다", () => {
    renderWall();
    const page = screen.getByRole("link", { name: /연재 4화/u });
    fireEvent.keyDown(page, { key: "ArrowRight", altKey: true });
    expect(screen.getByRole("link", { name: /연재 4화/u }).closest("[data-wall-day]")?.getAttribute("data-wall-day")).toBe("2026-12-18");
    expect(screen.getByRole("status").textContent).toBe("4화, 금요일로 옮겼어요");
    expect(loadPlacement("user-1")).toEqual({ "p:episode-4": "2026-12-18" });

    fireEvent.click(screen.getByRole("button", { name: "되돌리기" }));
    expect(screen.getByRole("link", { name: /연재 4화/u }).closest("[data-wall-day]")?.getAttribute("data-wall-day")).toBe("2026-12-17");
    expect(loadPlacement("user-1")).toEqual({});
    expect(screen.queryByRole("button", { name: "되돌리기" })).toBeNull();
  });

  it("Alt 없는 화살표는 원고를 옮기지 않는다", () => {
    renderWall(null);
    const page = screen.getByRole("link", { name: /연재 4화/u });
    fireEvent.keyDown(page, { key: "ArrowRight" });
    expect(page.closest("[data-wall-day]")?.getAttribute("data-wall-day")).toBe("2026-12-17");
    expect(window.localStorage.length).toBe(0);
  });
});
