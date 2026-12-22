// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { WEEK_DAYS } from "@/shared/lib/taxonomy";

import { useToastStore } from "@/shared/lib/toast-store";

import { CalendarPage } from "./CalendarPage";

const resource = vi.hoisted(() => ({ read: vi.fn(), reload: vi.fn() }));
vi.mock("@/platform/use-api-resource", () => ({ useApiResource: resource.read }));

function sampleCard(id: string, title: string, pricing: "free" | "wait-free") {
  return {
    id,
    slug: id,
    title,
    type: "webtoon",
    genres: ["fantasy"],
    tags: [],
    status: "ongoing",
    releaseYear: 2026,
    ageRating: "all",
    cover: ["var(--color-panel)", "var(--color-canvas)"],
    stats: { ratingAvg: 4.8 },
    availability: [{ platformId: "naver-webtoon", pricing }],
  };
}

function sampleCalendar() {
  return {
    todayIdx: 2,
    todayDay: "수",
    todayCount: 2,
    totalScheduled: 3,
    platformCoverage: [],
    days: WEEK_DAYS.map((day, idx) => ({
      day,
      items:
        idx === 0
          ? [sampleCard("mon-wf", "월요 기다무 연재작", "wait-free"), sampleCard("mon-free", "월요 무료 연재작", "free")]
          : idx === 2
            ? [sampleCard("wed-free", "수요 무료 연재작", "free")]
            : [],
    })),
    generatedAt: "2026-10-07T00:00:00.000Z",
  };
}

function LocationProbe() {
  const { pathname, search, hash } = useLocation();
  return <output data-testid="calendar-deeplink-url">{pathname}{search}{hash}</output>;
}

function renderCalendar(entry = "/calendar") {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <LocationProbe />
      <Routes>
        <Route path="/calendar" element={<CalendarPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date("2026-10-07T12:00:00+09:00"));
  resource.read.mockReturnValue({
    data: sampleCalendar(),
    loading: false,
    error: null,
    reload: resource.reload,
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function openMenu(name: string) {
  fireEvent.keyDown(screen.getByRole("button", { name: (spoken) => spoken.endsWith(name) }), { key: "Enter" });
}
function closeMenu() {
  fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
}
/** 이용권·연재 방식 메뉴에서 지금 체크된 이름. */
function pickedPresets() {
  openMenu("이용권·연재 방식");
  const names = screen.getAllByRole("menuitemcheckbox", { hidden: true }).filter((item) => item.getAttribute("aria-checked") === "true").map((item) => item.textContent);
  closeMenu();
  return names;
}
function pickPreset(name: string) {
  openMenu("이용권·연재 방식");
  fireEvent.click(screen.getByRole("menuitemcheckbox", { name }));
}

describe("CalendarPage 요일·BM 딥링크 동기화 및 일정 링크 복사", () => {
  it("?day=mon&bm=wait-free 진입 시 월요일과 기다리면 무료 필터를 동시에 복원한다", () => {
    renderCalendar("/calendar?day=mon&bm=wait-free#weekly");

    expect(screen.getAllByRole("tab")[0]?.getAttribute("aria-selected")).toBe("true");
    expect(pickedPresets()).toEqual(["기다리면 무료"]);
    const panel = screen.getByRole("tabpanel");
    expect(within(panel).getByText("월요 기다무 연재작")).toBeTruthy();
    expect(within(panel).queryByText("월요 무료 연재작")).toBeNull();
  });

  it("BM 프리셋을 전환하면 기존 day·utm 쿼리와 해시를 보존하면서 ?bm= 파라미터를 갱신한다", () => {
    renderCalendar("/calendar?day=mon&utm_source=share#weekly");

    pickPreset("무료 공개");
    const afterFree = new URL(screen.getByTestId("calendar-deeplink-url").textContent ?? "", "http://localhost");
    expect(afterFree.searchParams.get("day")).toBe("mon");
    expect(afterFree.searchParams.get("bm")).toBe("free");
    expect(afterFree.searchParams.get("utm_source")).toBe("share");
    expect(afterFree.hash).toBe("#weekly");

    pickPreset("전체 연재작");
    const afterAll = new URL(screen.getByTestId("calendar-deeplink-url").textContent ?? "", "http://localhost");
    expect(afterAll.searchParams.has("bm")).toBe(false);
    expect(afterAll.searchParams.get("day")).toBe("mon");
  });

  it("더보기의 일정 링크 복사가 현재 요일·필터 URL을 클립보드에 복사한다", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });

    renderCalendar("/calendar?day=mon&bm=wait-free");
    openMenu("더보기");
    fireEvent.click(screen.getByRole("menuitem", { name: "일정 링크 복사" }));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledTimes(1);
    });
    expect(writeText.mock.calls[0]?.[0]).toContain("/calendar?day=mon&bm=wait-free");
    await waitFor(() => expect(useToastStore.getState().toasts.at(-1)).toMatchObject({ message: "일정 링크를 복사했어요", tone: "success" }));
  });
});
