// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CommandPalette } from "./command-palette";

import * as searchClient from "@/platform/search-client";
import { useI18n } from "@/shared/lib/i18n";
import { useApp } from "@/shared/lib/store";

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

const mockPush = vi.fn();
const originalScrollIntoView = Object.getOwnPropertyDescriptor(Element.prototype, "scrollIntoView");
vi.mock("@/shared/navigation/navigation", () => ({ useRouter: () => ({ push: mockPush }) }));
vi.mock("@toonstudio/core/fx", () => ({
  playSfx: vi.fn(),
  getAudioState: () => ({ sfxEnabled: true, bgmEnabled: false, muted: false, volume: 0.55, bgmVolume: 0.48 }),
  setSfxEnabled: vi.fn(),
  setBgmEnabled: vi.fn(),
}));
vi.mock("./unified-search-providers", () => ({
  searchUnifiedLocal: () => ({ sections: [] }),
  searchUnavailableStudioFeaturesForDocument: (query: string) => query === "레이어" ? [{
    id: "layer-disabled", label: "현재 문서 레이어", location: "원고 편집기 · 레이어",
    reason: "현재 문서는 제작 관리 화면입니다.", requiredMode: "원고 문서에서 사용할 수 있습니다.",
    primaryHref: "/studio/canvas", primaryActionLabel: "원고 편집기 열기",
    secondaryHref: "/learn/layers", secondaryActionLabel: "레이어 사용법 보기",
  }] : [],
}));

function expectAccessibleResults() {
  const list = screen.getByRole("listbox", { name: "검색 결과" });
  expect(screen.getByRole("combobox").getAttribute("aria-controls")).toBe(list.id);
  expect(list.querySelector('button, a[href], input, select, textarea, [role="alert"], [role="status"], [tabindex="0"]')).toBeNull();
  expect(list.querySelector('[role="option"] [role="option"]')).toBeNull();
  return list;
}

async function selectWithArrows(input: HTMLElement, option: HTMLElement) {
  const options = Array.from(screen.getByRole("listbox").querySelectorAll('[role="option"]'));
  const targetIndex = options.indexOf(option);
  expect(targetIndex).toBeGreaterThanOrEqual(0);
  fireEvent.keyDown(input, { key: "Home" });
  for (let index = 0; index < targetIndex; index += 1) fireEvent.keyDown(input, { key: "ArrowDown" });
  await waitFor(() => expect(option.getAttribute("aria-selected")).toBe("true"));
}

describe("검색 팔레트 접근성 및 독립 동작", () => {
  beforeEach(() => {
    vi.stubGlobal("ResizeObserver", ResizeObserverStub);
    Object.defineProperty(Element.prototype, "scrollIntoView", { configurable: true, value: vi.fn() });
    mockPush.mockReset();
    useI18n.setState({ lang: "ko" });
    useApp.setState({ recentSearches: [], recentlyViewed: [] });
    window.history.replaceState({}, "", "/studio");
    vi.spyOn(searchClient, "fetchSearchResponse")
      .mockResolvedValue({ items: [], typeCount: { webtoon: 0, webnovel: 0 }, topTags: [] });
  });

  afterEach(() => {
    cleanup();
    useApp.setState({ recentSearches: [], recentlyViewed: [] });
    window.history.replaceState({}, "", "/");
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    if (originalScrollIntoView) Object.defineProperty(Element.prototype, "scrollIntoView", originalScrollIntoView);
    else Reflect.deleteProperty(Element.prototype, "scrollIntoView");
  });

  it("초기 안내·AI 빠른 실행·기록 관리 버튼을 listbox 밖에 둔다", () => {
    useApp.setState({ recentSearches: ["첫 검색"] });
    render(<CommandPalette open onOpenChange={vi.fn()} />);
    const list = expectAccessibleResults();
    const quick = screen.getByTestId("command-palette-ai-quick-workflows");
    const clear = screen.getByRole("button", { name: "최근 검색 기록 전체 삭제" });
    expect(list.contains(quick)).toBe(false);
    expect(list.contains(clear)).toBe(false);
    expect(quick.closest("[data-command-palette-controls]")?.parentElement).toBe(list.parentElement);
  });

  it("최근 검색 삭제 option을 방향키와 Enter로 실행하고 검색·탐색을 잘못 실행하지 않는다", async () => {
    useApp.setState({ recentSearches: ["첫 검색", "둘째 검색"] });
    const onOpenChange = vi.fn();
    render(<CommandPalette open onOpenChange={onOpenChange} />);
    const input = screen.getByRole("combobox");
    const remove = screen.getByRole("option", { name: "첫 검색 검색어 삭제" });
    await selectWithArrows(input, remove);
    expect(screen.getByRole("dialog").querySelector(".command-palette-preview button")).toBeNull();
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(useApp.getState().recentSearches).toEqual(["둘째 검색"]));
    expect(input.getAttribute("value")).toBe("");
    expect(mockPush).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("option", { name: "둘째 검색 검색어 삭제" }));
    expect(useApp.getState().recentSearches).toEqual([]);
    expect(input.getAttribute("value")).toBe("");
    expectAccessibleResults();
  });

  it("최근 검색 선택의 Enter는 해당 검색어와 작품 범위를 유지한다", async () => {
    useApp.setState({ recentSearches: ["첫 검색", "둘째 검색"] });
    render(<CommandPalette open onOpenChange={vi.fn()} />);
    const input = screen.getByRole("combobox");
    await selectWithArrows(input, screen.getByRole("option", { name: "둘째 검색" }));
    fireEvent.keyDown(input, { key: "Enter" });
    expect(input.getAttribute("value")).toBe("둘째 검색");
    expect(screen.getByRole("tab", { name: /작품/ }).getAttribute("aria-selected")).toBe("true");
    expect(useApp.getState().recentSearches).toEqual(["첫 검색", "둘째 검색"]);
    expect(mockPush).not.toHaveBeenCalled();
  });

  it("전체 기록 삭제 버튼의 Enter가 선택된 검색 결과를 함께 실행하지 않는다", async () => {
    useApp.setState({ recentSearches: ["첫 검색", "둘째 검색"] });
    render(<CommandPalette open onOpenChange={vi.fn()} />);
    const input = screen.getByRole("combobox");
    await selectWithArrows(input, screen.getByRole("option", { name: "첫 검색" }));
    const clear = screen.getByRole("button", { name: "최근 검색 기록 전체 삭제" });
    clear.focus();
    fireEvent.keyDown(clear, { key: "Enter" });
    expect(useApp.getState().recentSearches).toEqual([]);
    expect(input.getAttribute("value")).toBe("");
    expect(mockPush).not.toHaveBeenCalled();
  });

  it("AI 빠른 실행 버튼에 초점을 두고 Enter를 누르면 해당 작업만 한 번 실행한다", () => {
    const onOpenChange = vi.fn();
    render(<CommandPalette open onOpenChange={onOpenChange} />);
    const quick = screen.getByTestId("command-palette-quick-workflow-soundproof-focus-booth");
    quick.focus();
    fireEvent.keyDown(quick, { key: "Enter" });
    expect(mockPush).toHaveBeenCalledExactlyOnceWith("/studio/space?zone=desk");
    expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
  });

  it.each([
    ["unavailable-studio-layer-disabled", "/studio/canvas"],
    ["unavailable-studio-layer-disabled-secondary", "/learn/layers"],
  ])("사용 불가 안내의 %s 행동은 독립 option이며 방향키·Enter로 해당 경로만 연다", async (value, href) => {
    const onOpenChange = vi.fn();
    render(<CommandPalette open onOpenChange={onOpenChange} />);
    const input = screen.getByRole("combobox");
    fireEvent.change(input, { target: { value: "레이어" } });
    await screen.findByRole("option", { name: "현재 문서 레이어: 레이어 사용법 보기" });
    const list = expectAccessibleResults();
    const option = list.querySelector<HTMLElement>(`[data-value="${value}"]`)!;
    await selectWithArrows(input, option);
    expect(screen.getByRole("dialog").querySelector(".command-palette-preview button")).toBeNull();
    fireEvent.keyDown(input, { key: "Enter" });
    expect(mockPush).toHaveBeenCalledExactlyOnceWith(href);
    expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
  });

  it("오류 알림과 재시도 버튼을 listbox 밖에 두고 Enter로 같은 검색어를 재시도한다", async () => {
    const search = vi.mocked(searchClient.fetchSearchResponse);
    search.mockRejectedValueOnce(new Error("offline"));
    render(<CommandPalette open onOpenChange={vi.fn()} />);
    const input = screen.getByRole("combobox");
    fireEvent.change(input, { target: { value: "@복구확인" } });
    const alert = await screen.findByRole("alert");
    const list = expectAccessibleResults();
    expect(list.contains(alert)).toBe(false);
    const retry = screen.getByRole("button", { name: "다시 검색" });
    retry.focus();
    fireEvent.keyDown(retry, { key: "Enter" });
    await waitFor(() => {
      expect(search).toHaveBeenCalledTimes(2);
      expect(screen.queryByRole("alert")).toBeNull();
    });
    expect(search.mock.calls[0]?.[0]).toBe(search.mock.calls[1]?.[0]);
    expect(input.getAttribute("value")).toBe("@복구확인");
    expect(mockPush).not.toHaveBeenCalled();
  });

  it("헤더의 검색어 지우기·닫기 버튼을 Enter로 실행해도 선택 결과가 실행되지 않는다", async () => {
    const onOpenChange = vi.fn();
    render(<CommandPalette open onOpenChange={onOpenChange} />);
    const input = screen.getByRole("combobox");
    fireEvent.change(input, { target: { value: "가상 스튜디오 팀 회의실 들어가기" } });
    await waitFor(() => expect(screen.getByTestId("command-palette-ai-intent-virtual-studio-meeting").getAttribute("aria-selected")).toBe("true"));
    const clear = screen.getByRole("button", { name: "검색어 지우기" });
    clear.focus();
    fireEvent.keyDown(clear, { key: "Enter" });
    expect(input.getAttribute("value")).toBe("");
    expect(document.activeElement).toBe(input);
    expect(mockPush).not.toHaveBeenCalled();
    const close = screen.getByRole("button", { name: "닫기" });
    close.focus();
    fireEvent.keyDown(close, { key: "Enter" });
    expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
    expect(mockPush).not.toHaveBeenCalled();
  });

  it("탭의 Enter·Home·End·좌우 이동과 Tab·Esc 이벤트 계약을 유지한다", async () => {
    const onOpenChange = vi.fn();
    render(<CommandPalette open onOpenChange={onOpenChange} />);
    const all = screen.getByRole("tab", { name: "전체" });
    all.focus();
    fireEvent.keyDown(all, { key: "Enter" });
    expect(all.getAttribute("aria-selected")).toBe("true");
    expect(mockPush).not.toHaveBeenCalled();
    fireEvent.keyDown(all, { key: "End" });
    const shortcuts = screen.getByRole("tab", { name: /단축키/ });
    await waitFor(() => expect(document.activeElement).toBe(shortcuts));
    fireEvent.keyDown(shortcuts, { key: "Home" });
    await waitFor(() => expect(document.activeElement).toBe(all));
    fireEvent.keyDown(all, { key: "ArrowRight" });
    const titles = screen.getByRole("tab", { name: /작품/ });
    await waitFor(() => expect(document.activeElement).toBe(titles));
    fireEvent.keyDown(titles, { key: "ArrowLeft" });
    await waitFor(() => expect(document.activeElement).toBe(all));
    const tab = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
    fireEvent(all, tab);
    expect(tab.defaultPrevented).toBe(false);
    fireEvent.keyDown(all, { key: "Escape" });
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(mockPush).not.toHaveBeenCalled();
  });
});
