// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NowPage } from "./NowPage";
import { closeMore, lastToast, moreItem, pickMore } from "./scene-test-helpers";
import {
  createEmptyNowState,
  DAILY_THEMES,
  getKstDay,
  getThemeForDay,
  NOW_PROGRESS_STEPS,
  NOW_STORAGE_KEY,
  parseNowState,
} from "./now";

const clipboardWrite = vi.fn(async (_text: string): Promise<void> => undefined);

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{location.pathname}{location.search}</output>;
}

function renderPage(initialEntry = "/now") {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <NowPage />
      <LocationProbe />
    </MemoryRouter>,
  );
}

/** 오늘의 영감은 "미션·연출·변주·지난 장면" 영역으로 나뉘고, 단추 하나로 고른다. */
function openTab(name: RegExp) {
  fireEvent.keyDown(screen.getByRole("button", { name: /^오늘의 영감 작업 영역: /u }), { key: "Enter" });
  fireEvent.click(screen.getByRole("menuitemcheckbox", { name }));
}

/** 지금 열린 작업 영역의 이름이 적힌 단추. */
const areaMenu = (current: string) => screen.getByRole("button", { name: `오늘의 영감 작업 영역: ${current}` });


beforeEach(() => {
  localStorage.clear();
  clipboardWrite.mockReset().mockResolvedValue(undefined);
  vi.stubGlobal(
    "navigator",
    Object.assign(Object.create(navigator), {
      clipboard: { writeText: clipboardWrite },
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("daily inspiration dashboard", () => {
  it("renders today's full creation loop and opens a recent archived prompt", () => {
    const today = getKstDay();
    const yesterday = getKstDay(new Date(), 1);
    renderPage();

    expect(screen.getByRole("heading", { name: getThemeForDay(today).title })).toBeTruthy();
    // 첫 탭(오늘 미션): 5컷 미션·진행률과 장면 재료, 자료 찾기.
    expect(areaMenu("미션")).toBeTruthy();
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("0");
    expect(screen.getByRole("heading", { name: "5컷 미션" })).toBeTruthy();
    expect(screen.getByRole("link", { name: /리서치 데스크 열기/u }).getAttribute("href")).toBe("/research");
    // 연출 탭: 연출 방식을 고르면 그 방식의 5컷 비트 보드와 집중 타이머가 함께 있다.
    openTab(/^연출$/u);
    expect(screen.getByRole("group", { name: "연출 모드" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: /5컷 비트 보드/u })).toBeTruthy();

    openTab(/지난 장면/u);
    const archive = within(screen.getByLabelText("최근 14일 영감"));
    expect(archive.getAllByRole("button")).toHaveLength(DAILY_THEMES.length);
    fireEvent.click(archive.getAllByRole("button")[1]!);

    expect(screen.getByRole("heading", { name: getThemeForDay(yesterday).title })).toBeTruthy();
    expect(moreItem("오늘로 돌아가기")).toBeTruthy();
    closeMore();
    expect(screen.getByText(`기준일: ${yesterday.iso}`, { exact: false })).toBeTruthy();
  });

  it("opens a dated inspiration from the URL and copies a stable share link", async () => {
    const archivedDay = getKstDay(new Date(), 4);
    renderPage(`/now?day=${archivedDay.iso}`);

    expect(screen.getByRole("heading", { name: getThemeForDay(archivedDay).title })).toBeTruthy();
    pickMore("링크 복사");

    await waitFor(() => expect(clipboardWrite).toHaveBeenCalledTimes(1));
    expect(clipboardWrite.mock.calls[0]![0]).toContain(`day=${archivedDay.iso}`);
    await waitFor(() => expect(lastToast()).toEqual({ message: "영감 링크를 복사했어요.", tone: "success" }));
  });

  it("filters the editorial archive by saved and completed status", async () => {
    renderPage();
    expect(moreItem("영감 저장").getAttribute("aria-checked")).toBe("false");
    pickMore("영감 저장");

    await waitFor(() => {
      expect(parseNowState(localStorage.getItem(NOW_STORAGE_KEY)).savedDates).toContain(getKstDay().iso);
    });

    openTab(/지난 장면/u);
    fireEvent.click(screen.getByRole("button", { name: /저장됨\s*1/u }));
    expect(within(screen.getByLabelText("최근 14일 영감")).getAllByRole("button")).toHaveLength(1);

    fireEvent.click(screen.getByRole("button", { name: /완주\s*0/u }));
    expect(screen.getByText("이 조건에 맞는 영감이 아직 없어요.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "전체 아카이브 보기" }));
    expect(within(screen.getByLabelText("최근 14일 영감")).getAllByRole("button")).toHaveLength(DAILY_THEMES.length);
  });

  it("persists explicit directing preferences and saved prompts", async () => {
    const { unmount } = renderPage();
    openTab(/^연출$/u);
    const emotionMode = screen.getByRole("button", { name: /감정선/u });
    fireEvent.click(emotionMode);
    expect(moreItem("영감 저장").getAttribute("aria-checked")).toBe("false");
    pickMore("영감 저장");

    await waitFor(() => {
      const stored = parseNowState(localStorage.getItem(NOW_STORAGE_KEY));
      expect(stored.mode).toBe("emotion");
      expect(stored.savedDates).toContain(getKstDay().iso);
    });

    unmount();
    renderPage("/now?view=plan");
    expect(screen.getByRole("button", { name: /감정선/u }).getAttribute("aria-pressed")).toBe("true");
    expect(moreItem("영감 저장").getAttribute("aria-checked")).toBe("true");
  });

  it("records all five workflow checks, completion, and streak", async () => {
    renderPage();
    const progressArticle = screen.getByRole("heading", { name: "진행률" }).closest("article")!;
    // 지금 할 단계 하나만 밖에 있고, 끝내면 같은 자리에 다음 단계가 온다. 전체 단계는 접힌 칸에 있다.
    const allSteps = screen.getByText("전체 단계").closest("details")!;
    expect(allSteps.open).toBe(false);
    const checks = within(allSteps).getAllByRole("checkbox", { hidden: true });
    expect(checks).toHaveLength(NOW_PROGRESS_STEPS.length);
    for (const step of NOW_PROGRESS_STEPS) {
      expect(within(progressArticle).getAllByRole("checkbox")).toHaveLength(1);
      fireEvent.click(within(progressArticle).getByRole("checkbox", { name: `${step.label}: ${step.detail}` }));
    }
    expect(within(progressArticle).queryByRole("checkbox")).toBeNull();
    for (const checkbox of checks) expect((checkbox as HTMLInputElement).checked).toBe(true);

    await waitFor(() => {
      expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("100");
      const stored = parseNowState(localStorage.getItem(NOW_STORAGE_KEY));
      expect(stored.completedDates).toContain(getKstDay().iso);
      expect(stored.progressByDate[getKstDay().iso]).toHaveLength(5);
    });

    expect(within(screen.getByLabelText("이번 주 창작 페이스")).getByText("1일")).toBeTruthy();
    expect(screen.getByText("오늘의 루프를 완주했어요.", { exact: false })).toBeTruthy();
    fireEvent.click(checks[0]!);
    await waitFor(() => expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("80"));
    expect(parseNowState(localStorage.getItem(NOW_STORAGE_KEY)).completedDates).not.toContain(getKstDay().iso);
  });

  it("switches between bounded creation sessions and operates the focus timer", () => {
    vi.useFakeTimers();
    renderPage();
    openTab(/^연출$/u);

    expect(screen.getByText("20:00")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /10\s*MIN.*퀵스케치/u }));
    expect(screen.getByRole("heading", { name: "10분 퀵스케치" })).toBeTruthy();
    expect(screen.getByText("10:00")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "집중 시작" }));
    act(() => vi.advanceTimersByTime(1000));
    expect(screen.getByText("09:59")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "일시정지" }));
    act(() => vi.advanceTimersByTime(5000));
    expect(screen.getByText("09:59")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "타이머 초기화" }));
    expect(screen.getByText("10:00")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /40\s*MIN.*딥다이브/u }));
    expect(screen.getByRole("heading", { name: "40분 딥다이브" })).toBeTruthy();
    expect(screen.getByText("40:00")).toBeTruthy();
  });

  it("copies a structured brief from either creation entry point", async () => {
    renderPage();

    pickMore("브리프 복사");
    await waitFor(() => expect(clipboardWrite).toHaveBeenCalledTimes(1));
    expect(clipboardWrite.mock.calls[0]![0]).toContain("5컷 미션:");
    await waitFor(() => expect(lastToast()).toEqual({ message: "브리프를 복사했어요.", tone: "success" }));

    openTab(/^연출$/u);
    fireEvent.click(screen.getByRole("button", { name: "5컷 포함 브리프 복사" }));
    await waitFor(() => expect(clipboardWrite).toHaveBeenCalledTimes(2));
  });

  it("syncs safe state from another tab and recovers from unavailable clipboard access", async () => {
    clipboardWrite.mockRejectedValueOnce(new Error("blocked"));
    renderPage("/now?view=plan");

    const incoming = { ...createEmptyNowState(), mode: "mystery" as const, savedDates: [getKstDay().iso] };
    act(() => {
      window.dispatchEvent(
        new StorageEvent("storage", {
          key: NOW_STORAGE_KEY,
          newValue: JSON.stringify(incoming),
        }),
      );
    });
    expect(screen.getByRole("button", { name: /미스터리/u }).getAttribute("aria-pressed")).toBe("true");
    expect(moreItem("영감 저장").getAttribute("aria-checked")).toBe("true");

    pickMore("브리프 복사");
    await waitFor(() => expect(lastToast()?.message).toContain("클립보드에 복사하지 못했어요"));
    expect(lastToast()?.tone).toBe("error");
  });

  it("keeps every section one tab away and routes old anchors and the next-step action to their tab", async () => {
    renderPage("/now#variation-lab");
    await waitFor(() => expect(areaMenu("변주")).toBeTruthy());
    expect(screen.getByRole("heading", { name: "오늘의 변주 랩" })).toBeTruthy();
    expect(screen.getByTestId("location").textContent).toBe("/now?view=variation");

    // 5컷 비트 보드 앵커(#storyboard)는 연출 탭으로 열린다.
    cleanup();
    renderPage("/now#storyboard");
    await waitFor(() => expect(areaMenu("연출")).toBeTruthy());
    cleanup();
    renderPage("/now#variation-lab");
    await waitFor(() => expect(areaMenu("변주")).toBeTruthy());

    // 더보기의 "다음 단계"는 어느 탭에서든 오늘 미션의 진행률 카드로 이어진다.
    pickMore(/다음 단계/u);
    expect(areaMenu("미션")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "진행률" })).toBeTruthy();
    expect(screen.getByTestId("location").textContent).toBe("/now");

    // 한 번 연 탭은 숨김만 바뀌어 변주 메모 입력이 탭 전환으로 사라지지 않는다.
    const variationPanel = screen.getByRole("heading", { name: "오늘의 변주 랩", hidden: true }).closest("[role=tabpanel]");
    expect(variationPanel?.hasAttribute("hidden")).toBe(true);

    // 날짜를 바꿔도 열린 탭은 주소에 그대로 남는다.
    openTab(/지난 장면/u);
    const archiveButtons = within(screen.getByLabelText("최근 14일 영감")).getAllByRole("button");
    expect(archiveButtons.length).toBeGreaterThan(2);
    fireEvent.click(archiveButtons.slice(2, 3)[0] ?? document.body);
    expect(screen.getByTestId("location").textContent).toContain("view=archive");
    expect(screen.getByTestId("location").textContent).toContain(`day=${getKstDay(new Date(), 2).iso}`);
  });

  it("refreshes the KST day and archive automatically across KST midnight and on resume", () => {
    vi.useFakeTimers();
    const beforeMidnight = new Date("2026-12-27T14:59:55.000Z"); // KST 2026-12-27 23:59:55
    vi.setSystemTime(beforeMidnight);
    const dayBefore = getKstDay(beforeMidnight);
    renderPage();

    expect(screen.getByRole("heading", { name: getThemeForDay(dayBefore).title })).toBeTruthy();
    expect(screen.getByText(`기준일: ${dayBefore.iso}`, { exact: false })).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(6_000);
    });
    const dayAfterMidnight = getKstDay(new Date("2026-12-27T15:00:01.000Z")); // KST 2026-12-28 00:00:01
    expect(dayAfterMidnight.iso).toBe("2026-12-28");
    expect(screen.getByRole("heading", { name: getThemeForDay(dayAfterMidnight).title })).toBeTruthy();
    expect(screen.getByText(`기준일: ${dayAfterMidnight.iso}`, { exact: false })).toBeTruthy();

    const nextDayFocus = new Date("2026-12-28T15:05:00.000Z"); // KST 2026-12-29 00:05:00
    vi.setSystemTime(nextDayFocus);
    act(() => {
      window.dispatchEvent(new Event("focus"));
    });
    const dayAfterFocus = getKstDay(nextDayFocus);
    expect(dayAfterFocus.iso).toBe("2026-12-29");
    expect(screen.getByRole("heading", { name: getThemeForDay(dayAfterFocus).title })).toBeTruthy();
    expect(screen.getByText(`기준일: ${dayAfterFocus.iso}`, { exact: false })).toBeTruthy();
  });
});
