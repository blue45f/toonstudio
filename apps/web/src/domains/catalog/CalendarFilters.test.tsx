// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { EMPTY_TITLE_FILTERS, type TitleFilterState } from "@/shared/lib/title-filters";

import { CalendarFilters } from "./CalendarFilters";

// Keep the 2025–2026 fixture stable regardless of the CI runner’s clock.
// Fake only Date; React and Testing Library still use real timers.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-06-01T00:00:00Z"));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function props(filters: TitleFilterState = EMPTY_TITLE_FILTERS) {
  return {
    filters, onChange: vi.fn(), onPreset: vi.fn(),
    platforms: [
      { id: "naver-webtoon" as const, label: "네이버웹툰", color: "#00aa55", count: 12 },
      { id: "kakao-page" as const, label: "카카오페이지", color: "#ffcc00", count: 8 },
    ],
    savedCount: 3, remember: false, onToggleRemember: vi.fn(),
  };
}

function openMenu(name: string | RegExp) {
  fireEvent.keyDown(screen.getByRole("button", { name }), { key: "Enter" });
}
function closeMenu() {
  fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
}
/** 이용권·연재 방식 메뉴에서 지금 체크된 이름. */
function pickedPresets() {
  openMenu(/이용권·연재 방식/u);
  const names = screen.getAllByRole("menuitemcheckbox", { hidden: true }).filter((item) => item.getAttribute("aria-checked") === "true").map((item) => item.textContent);
  closeMenu();
  return names;
}
function pickPreset(name: string) {
  openMenu(/이용권·연재 방식/u);
  fireEvent.click(screen.getByRole("menuitemcheckbox", { name }));
}
async function openPanel() {
  openMenu(/이용권·연재 방식/u);
  fireEvent.click(screen.getByRole("menuitem", { name: "필터 더 보기" }));
  await screen.findByRole("region", { name: "연재 조건과 플랫폼" });
}

describe("시안 기반 캘린더 조건줄", () => {
  it("다섯 가지 빠른 조건을 메뉴 하나에 모으고 상세 조건은 접어서 시작한다", () => {
    const input = props();
    render(<CalendarFilters {...input} />);
    openMenu(/이용권·연재 방식/u);
    expect(screen.getAllByRole("menuitemcheckbox").map((item) => item.textContent))
      .toEqual(["전체 연재작", "기다리면 무료", "무료 공개", "2025·2026 신작", "완결 정주행"]);
    closeMenu();
    expect(pickedPresets()).toEqual(["전체 연재작"]);
    expect(screen.queryByRole("region", { name: "연재 조건과 플랫폼" })).toBeNull();
    pickPreset("기다리면 무료");
    expect(input.onPreset).toHaveBeenCalledWith("wait-free");
    pickPreset("완결 정주행");
    expect(input.onPreset).toHaveBeenCalledWith("completed");
  });

  it("기억한 조건·수동 혼합 조건·초기화에 따라 선택 표시도 함께 바뀐다", () => {
    const input = props({ ...EMPTY_TITLE_FILTERS, pricing: ["wait-free"], platforms: ["naver-webtoon"] });
    const { rerender } = render(<CalendarFilters {...input} />);
    expect(pickedPresets()).toEqual(["기다리면 무료"]);
    rerender(<CalendarFilters {...input} filters={{ ...input.filters, pricing: ["free", "wait-free"] }} />);
    expect(pickedPresets()).toEqual([]);
    // 플랫폼처럼 이름에 없는 조건은 수로 드러난다.
    expect(screen.getByRole("button", { name: "직접 고른 조건 +1, 이용권·연재 방식, 필터 1개 적용 중" }).textContent).toBe("직접 고른 조건 +1");
    rerender(<CalendarFilters {...input} filters={EMPTY_TITLE_FILTERS} />);
    expect(pickedPresets()).toEqual(["전체 연재작"]);
  });

  it.each([
    { filters: { ...EMPTY_TITLE_FILTERS, status: ["completed" as const] }, value: "완결 정주행" },
    { filters: { ...EMPTY_TITLE_FILTERS, status: ["ongoing" as const], yearRange: [2025, 2026] as [number, number] }, value: "2025·2026 신작" },
  ])("추가 프리셋의 실제 값을 복원한다: $value", ({ filters, value }) => {
    render(<CalendarFilters {...props(filters)} />);
    expect(pickedPresets()).toEqual([value]);
  });

  it("서울 자정에 신작 범위가 바뀌고 이전에 저장한 범위는 직접 고른 조건으로 유지된다", () => {
    vi.setSystemTime(new Date("2026-12-31T14:59:59Z"));
    const input = props({ ...EMPTY_TITLE_FILTERS, status: ["ongoing"], yearRange: [2025, 2026] });
    const { rerender } = render(<CalendarFilters {...input} />);
    expect(pickedPresets()).toEqual(["2025·2026 신작"]);

    vi.setSystemTime(new Date("2026-12-31T15:00:00Z"));
    rerender(<CalendarFilters {...input} />);
    expect(pickedPresets()).toEqual([]);
    expect(screen.getByRole("button", { name: /이용권·연재 방식/u }).textContent).toBe("직접 고른 조건");
    pickPreset("2026·2027 신작");
    expect(input.onPreset).toHaveBeenCalledWith("new");
    expect(input.onChange).not.toHaveBeenCalled();
    rerender(<CalendarFilters {...input} filters={{ ...input.filters, yearRange: [2026, 2027] }} />);
    expect(pickedPresets()).toEqual(["2026·2027 신작"]);
  });

  it("프리셋은 메뉴 한곳에만 두고 플랫폼 변경은 다른 조건을 보존한다", async () => {
    const input = props({ ...EMPTY_TITLE_FILTERS, pricing: ["free"], genres: ["fantasy"], platforms: ["naver-webtoon"] });
    render(<CalendarFilters {...input} />);
    await openPanel();
    const panel = screen.getByRole("region", { name: "연재 조건과 플랫폼" });
    const close = within(panel).getByRole("button", { name: "필터 닫기" });
    expect(document.activeElement).toBe(close);
    // 같은 프리셋을 패널에 되풀이하지 않는다.
    expect(within(panel).queryByRole("button", { name: "2025·2026 신작" })).toBeNull();
    fireEvent.click(within(panel).getByRole("button", { name: /카카오페이지/ }));
    expect(input.onChange).toHaveBeenLastCalledWith({ ...input.filters, platforms: ["naver-webtoon", "kakao-page"] });
    fireEvent.click(within(panel).getByRole("button", { name: /네이버웹툰/ }));
    expect(input.onChange).toHaveBeenLastCalledWith({ ...input.filters, platforms: [] });
    fireEvent.click(within(panel).getByRole("button", { name: "전체 보기" }));
    expect(input.onChange).toHaveBeenLastCalledWith({ ...input.filters, platforms: [] });
    fireEvent.click(close);
    expect(screen.queryByRole("region", { name: "연재 조건과 플랫폼" })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: /이용권·연재 방식/u }));
  });
});
