// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  buildStoryBeats,
  createEmptyNowState,
  getKstDay,
  getMode,
  getThemeForDay,
} from "./now";
import {
  buildNowMissionProgressCsv,
  parseArchiveFilterParam,
  parseSessionPresetParam,
} from "./now-mission-progress-csv";
import { SESSION_PRESETS } from "./now-page/config";
import { NowPage } from "./NowPage";
import { pickMore } from "./scene-test-helpers";

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="now-location">{location.pathname}{location.search}</output>;
}

function renderNow(initialEntry = "/now") {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <NowPage />
      <LocationProbe />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("오늘의 영감 URL 프리셋·필터 동기화 및 CSV 내보내기", () => {
  it("UTF-8 BOM과 수식 주입 방지 처리가 적용된 5컷 미션·아카이브 CSV를 생성한다", () => {
    const day = getKstDay(new Date("2026-09-10T03:00:00.000Z"), 0);
    const baseTheme = getThemeForDay(day);
    const theme = { ...baseTheme, title: "=위험한 수식 제목" };
    const mode = getMode("mystery");
    const storyBeats = buildStoryBeats(theme, mode);
    const state = {
      ...createEmptyNowState(),
      savedDates: [day.iso],
      completedDates: [day.iso],
      progressByDate: { [day.iso]: ["hook" as const, "reference" as const] },
    };

    const csv = buildNowMissionProgressCsv({
      selectedDay: day,
      theme,
      mode,
      sessionPreset: SESSION_PRESETS[2],
      storyBeats,
      selectedProgress: ["hook", "reference"],
      archive: [{ day, theme }],
      state,
      streak: 3,
    });

    expect(csv.startsWith("\uFEFF구분,날짜,항목ID,제목,세부내용,연출모드,세션프리셋,저장여부,완주여부,진행률(%),연속완주(일)\r\n")).toBe(true);
    expect(csv).toContain("'=위험한 수식 제목");
    expect(csv).toContain("40분 딥다이브");
    expect(parseSessionPresetParam("deep")).toBe("deep");
    expect(parseSessionPresetParam("invalid")).toBe("focus");
    expect(parseArchiveFilterParam("saved")).toBe("saved");
    expect(parseArchiveFilterParam("unknown")).toBe("all");
  });

  it("URL의 preset·archiveFilter 쿼리를 복원하고 변경 시 URL에 반영하며 CSV를 다운로드한다", () => {
    const createUrl = vi.fn(() => "blob:now-csv");
    vi.stubGlobal("URL", class extends URL {
      static createObjectURL = createUrl;
      static revokeObjectURL = vi.fn();
    });
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    renderNow("/now?view=plan&preset=deep");
    expect(screen.getByRole("heading", { name: "40분 딥다이브" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /10\s*MIN.*퀵스케치/u }));
    expect(screen.getByTestId("now-location").textContent).toContain("preset=quick");

    fireEvent.click(screen.getByRole("button", { name: /20\s*MIN.*집중 제작/u }));
    expect(screen.getByTestId("now-location").textContent).not.toContain("preset=");

    fireEvent.keyDown(screen.getByRole("button", { name: /^오늘의 영감 작업 영역: /u }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: /지난 장면/u }));
    fireEvent.click(screen.getByRole("button", { name: /완주\s*0/u }));
    expect(screen.getByTestId("now-location").textContent).toContain("archiveFilter=completed");

    const todayIso = getKstDay().iso;
    pickMore("진행 CSV 내보내기");
    expect(createUrl).toHaveBeenCalledTimes(1);
    expect(anchorClick.mock.instances[0]).toHaveProperty("download", `toonstudio-now-mission-${todayIso}.csv`);
  });
});
