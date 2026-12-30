// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioCommandSearchHost } from "../StudioCommandSearchHost";
import { DrawingClarityContext } from "../studio-cuttoon-editor/StudioDrawingClarityContext";
import { useStudioSearchQuickPin } from "../workspace/use-studio-search-quick-pin";
import { DEFAULT_STUDIO_QUICK_ACCESS_STATE } from "../studio-quick-access";
import {
  deferStudioCommandSearchAction,
  hasDeferredStudioCommandSearchAction,
  hasStudioCommandSearchHost,
  requestStudioCommandSearch,
  takeDeferredStudioCommandSearchAction,
} from "../studio-help-center-channel";

import {
  requestStudioCommandSearchFromAppShell,
  resetStudioCommandSearchBridgeForTests,
  studioCommandSearchBridgeListenerCount,
} from "@/shared/lib/studio-command-search-bridge";

afterEach(() => {
  cleanup();
  resetStudioCommandSearchBridgeForTests();
  takeDeferredStudioCommandSearchAction();
  vi.useRealTimers();
});

const pressF1 = () => fireEvent.keyDown(window, { key: "F1" });

describe("검색에서 전문 도구로 이어가기", () => {
  it("휴대폰에서는 검색어를 기존 더보기 창으로 넘기고 별도 서랍을 띄우지 않는다", async () => {
    const launch = vi.fn(() => true);
    render(
      <DrawingClarityContext.Provider value={{
        active: true, available: true, panel: null, mobileProSearch: { current: launch },
        open: vi.fn(), reveal: vi.fn(), close: vi.fn(), chooseSimple: vi.fn(), showSavedLayout: vi.fn(),
      }}>
        <StudioCommandSearchHost standby hideTrigger />
      </DrawingClarityContext.Provider>,
    );
    pressF1();
    const input = await screen.findByRole("combobox", {}, { timeout: 30_000 });
    fireEvent.change(input, { target: { value: " 휴대폰 한 화면 " } });
    fireEvent.click(screen.getByRole("button", { name: /휴대폰 한 화면 보기/u }));
    expect(launch).toHaveBeenCalledExactlyOnceWith("휴대폰 한 화면");
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.queryByTestId("studio-expanded-tools-backdrop")).toBeNull();
  });

  it("Enter로 검색어를 넘기고 도구를 실행하지 않은 채 닫으면 시작점으로 돌아간다", async () => {
    render(<><button type="button">원고로</button><StudioCommandSearchHost standby hideTrigger /></>);
    const origin = screen.getByText("원고로");
    origin.focus();
    pressF1();
    const input = await screen.findByRole("combobox", {}, { timeout: 30_000 });
    await waitFor(() => expect(document.activeElement).toBe(input));
    fireEvent.change(input, { target: { value: " 휴대폰 한 화면 " } });
    const link = screen.getByRole("button", { name: /휴대폰 한 화면 보기/u });
    expect(link.textContent).toContain("작업 패널");
    expect(screen.queryByText(/맞는 기능을 찾지 못했어요/u)).toBeNull();
    fireEvent.keyDown(input, { key: "Enter", isComposing: true });
    expect(screen.queryByTestId("studio-expanded-tools-drawer")).toBeNull();
    fireEvent.keyDown(input, { key: "Enter" });
    const drawer = await screen.findByTestId("studio-expanded-tools-drawer");
    const search = screen.getByRole("searchbox");
    expect(search).toHaveProperty("value", "휴대폰 한 화면");
    expect(document.activeElement).toBe(search);
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(drawer.getAttribute("data-active-tool-id")).toBe("");
    expect(screen.getByTestId("expanded-tool-card-eco.view.webtoon-view-area")).toBeTruthy();
    fireEvent.keyDown(search, { key: "Escape" });
    await waitFor(() => expect(document.activeElement).toBe(origin));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("범위가 전체나 명령일 때만 전문 도구 결과를 표시하고 예시와 패널을 구분한다", async () => {
    render(<StudioCommandSearchHost standby hideTrigger />);
    pressF1();
    const input = await screen.findByRole("combobox");
    expect(document.querySelector("[data-studio-pro-search]")).toBeNull();
    fireEvent.change(input, { target: { value: "휴대폰 한 화면" } });
    for (const name of ["현재 패널", "도움말"]) {
      fireEvent.click(screen.getByText(name));
      expect(document.querySelector("[data-studio-pro-search]")).toBeNull();
    }
    fireEvent.click(screen.getByText("명령"));
    expect(screen.getByRole("button", { name: /휴대폰 한 화면 보기/u })).toBeTruthy();
    fireEvent.change(input, { target: { value: "검색결과없음-83XW" } });
    expect(document.querySelector("[data-studio-pro-search]")).toBeNull();
    expect(screen.getByText(/맞는 항목이 없어요/u)).toBeTruthy();
    fireEvent.change(input, { target: { value: ".clip" } });
    const importPanel = document.querySelector("[data-studio-pro-search]");
    expect(importPanel?.textContent).toContain("작업 패널");
    expect(importPanel?.textContent).not.toContain("예시");
    fireEvent.click(screen.getByText(/전문 도구에서 보기/u));
    await screen.findByTestId("studio-expanded-tools-drawer");
    expect(screen.getByRole("searchbox")).toHaveProperty("value", ".clip");
  });
});

describe("StudioCommandSearchHost 대기 호스트(간단 그리기 화면)", () => {
  it("화면에 아무것도 그리지 않지만 F1·⌘K 브리지를 받아 원고 명령 검색을 연다", async () => {
    const { container } = render(<StudioCommandSearchHost standby hideTrigger />);
    expect(container.childElementCount).toBe(0);
    expect(hasStudioCommandSearchHost()).toBe(true);
    // 전역 팔레트가 F1을 가로채지 않도록 앱 셸 브리지 구독자로 잡힌다.
    expect(studioCommandSearchBridgeListenerCount()).toBe(1);

    pressF1();
    const dialog = await screen.findByRole("dialog", { name: "기능·설정 찾기" }, { timeout: 30_000 });
    // 열리면 입력에 바로 초점이 간다(B-16: F1 직후 입력 초점 없음).
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("combobox")));
    expect(dialog).toBeTruthy();
  });

  it("⌘K(앱 셸 브리지) 요청도 같은 에디터 검색으로 받는다", async () => {
    render(<StudioCommandSearchHost standby hideTrigger />);
    let accepted = false;
    act(() => {
      accepted = requestStudioCommandSearchFromAppShell({ scope: "all" });
    });
    expect(accepted).toBe(true);
    expect(await screen.findByRole("dialog", { name: "기능·설정 찾기" }, { timeout: 30_000 })).toBeTruthy();
  });

  it("인스펙터 호스트가 붙으면 요청을 양보해 검색창이 하나만 뜬다", async () => {
    render(<>
      <StudioCommandSearchHost standby hideTrigger />
      <StudioCommandSearchHost hideTrigger />
    </>);
    pressF1();
    await screen.findByRole("dialog", { name: "기능·설정 찾기" }, { timeout: 30_000 });
    expect(screen.getAllByRole("dialog", { name: "기능·설정 찾기" })).toHaveLength(1);

    fireEvent.keyDown(window, { key: "Escape" });
    act(() => {
      requestStudioCommandSearch({ scope: "all" });
    });
    expect(await screen.findAllByRole("dialog", { name: "기능·설정 찾기" }, { timeout: 30_000 })).toHaveLength(1);
  });

  it("대기 호스트에서 고른 인스펙터 이동은 인스펙터 호스트가 마운트되며 이어 간다", () => {
    const onNavigateInspector = vi.fn();
    deferStudioCommandSearchAction({ type: "inspector", route: { primary: "layers" } });
    render(<StudioCommandSearchHost hideTrigger onNavigateInspector={onNavigateInspector} />);
    expect(onNavigateInspector).toHaveBeenCalledWith({ primary: "layers" });
    expect(takeDeferredStudioCommandSearchAction()).toBeNull();
  });

  it("대기 호스트가 창을 연 뒤 인스펙터가 붙고, 그 창에서 고른 이동은 인스펙터가 바로 이어 간다", async () => {
    // 행1 '검색' 버튼 첫 사용: 대기 호스트만 있을 때 요청이 와서 대기 호스트가 창을 연다.
    const onNavigateInspector = vi.fn();
    const standby = (
      <StudioCommandSearchHost
        standby
        hideTrigger
        onNavigateInspector={(route, focusTarget) =>
          deferStudioCommandSearchAction(
            focusTarget ? { type: "inspector", route, focusTarget } : { type: "inspector", route },
          )}
      />
    );
    const { rerender } = render(<>{standby}</>);
    act(() => {
      requestStudioCommandSearch({ scope: "all" });
    });
    await screen.findByRole("dialog", { name: "기능·설정 찾기" }, { timeout: 30_000 });

    // 창이 열려 있는 동안 레이어 패널(인스펙터 호스트)이 마운트된다. 마운트 시점엔 맡긴 이동이 없다.
    rerender(<>{standby}<StudioCommandSearchHost hideTrigger onNavigateInspector={onNavigateInspector} /></>);
    expect(onNavigateInspector).not.toHaveBeenCalled();
    expect(screen.getAllByRole("dialog", { name: "기능·설정 찾기" })).toHaveLength(1);

    fireEvent.change(screen.getByRole("combobox"), { target: { value: "위치 크기" } });
    fireEvent.click(await screen.findByText("위치·크기"));
    expect(onNavigateInspector).toHaveBeenCalledWith({ primary: "properties" }, "selection.geometry");
    expect(takeDeferredStudioCommandSearchAction()).toBeNull();
  });

  it("대기 호스트 자신은 맡겨 둔 이동을 꺼내지 않는다", () => {
    const onNavigateInspector = vi.fn();
    deferStudioCommandSearchAction({ type: "palette", paletteId: "tool-properties" });
    render(<StudioCommandSearchHost standby hideTrigger onNavigateInspector={onNavigateInspector} />);
    expect(onNavigateInspector).not.toHaveBeenCalled();
    expect(takeDeferredStudioCommandSearchAction()).toEqual({ type: "palette", paletteId: "tool-properties" });
  });

  it("오래된 이동은 버린다(나중에 레이어를 열었을 때 유령 이동 방지)", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-03T00:00:00Z"));
    deferStudioCommandSearchAction({ type: "inspector", route: { primary: "properties" } });
    vi.setSystemTime(new Date("2026-12-03T00:01:00Z"));
    expect(takeDeferredStudioCommandSearchAction()).toBeNull();
  });

  it("맡긴 이동은 유효한지 보기만 해서는 꺼내지 않고, 꺼내 가거나 15초가 지나면 없다고 본다", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-17T00:00:00Z"));
    expect(hasDeferredStudioCommandSearchAction()).toBe(false);
    deferStudioCommandSearchAction({ type: "palette", paletteId: "sub-tools" });
    expect(hasDeferredStudioCommandSearchAction()).toBe(true);
    expect(hasDeferredStudioCommandSearchAction()).toBe(true);
    expect(takeDeferredStudioCommandSearchAction()).toEqual({ type: "palette", paletteId: "sub-tools" });
    expect(hasDeferredStudioCommandSearchAction()).toBe(false);
    deferStudioCommandSearchAction({ type: "inspector", route: { primary: "properties" } });
    vi.setSystemTime(new Date("2026-12-17T00:00:15Z"));
    expect(hasDeferredStudioCommandSearchAction()).toBe(true);
    vi.setSystemTime(new Date("2026-12-17T00:00:15.001Z"));
    expect(hasDeferredStudioCommandSearchAction()).toBe(false);
    expect(takeDeferredStudioCommandSearchAction()).toBeNull();
  });

  it("대기 호스트 창이 열린 채 인스펙터 호스트가 붙으면, 다음 ⌘K·메뉴 요청도 열린 창이 받아 창이 겹치지 않는다", async () => {
    const standby = <StudioCommandSearchHost standby hideTrigger />;
    const { rerender } = render(<>{standby}</>);
    act(() => {
      requestStudioCommandSearch({ scope: "all" });
    });
    await screen.findByRole("dialog", { name: "기능·설정 찾기" }, { timeout: 30_000 });

    rerender(<>{standby}<StudioCommandSearchHost hideTrigger /></>);
    act(() => {
      expect(requestStudioCommandSearchFromAppShell({ scope: "all" })).toBe(true);
    });
    act(() => {
      requestStudioCommandSearch({ scope: "command" });
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
    expect(screen.getAllByRole("dialog", { name: "기능·설정 찾기" })).toHaveLength(1);
  });

  it("다른 호스트의 창이 열려 있으면 넘겨받은 요청은 창을 겹쳐 열지 않고 처리됨으로 돌려준다", async () => {
    const onRequestHandled = vi.fn();
    const standby = <StudioCommandSearchHost standby hideTrigger />;
    const { rerender } = render(<>{standby}</>);
    act(() => {
      requestStudioCommandSearch({ scope: "all" });
    });
    await screen.findByRole("dialog", { name: "기능·설정 찾기" }, { timeout: 30_000 });

    rerender(<>{standby}<StudioCommandSearchHost hideTrigger pendingRequest={{ scope: "inspector" }} onRequestHandled={onRequestHandled} /></>);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
    expect(screen.getAllByRole("dialog", { name: "기능·설정 찾기" })).toHaveLength(1);
    expect(onRequestHandled).toHaveBeenCalledOnce();
  });

  it("새로 연 검색창은 아직 이어 받지 못한 이동을 버려, 나중에 붙는 인스펙터 호스트가 뒤에서 실행하지 않는다", async () => {
    const onNavigateInspector = vi.fn();
    // 대기 창에서 인스펙터 이동을 골랐지만 이어 받을 인스펙터 호스트가 아직 없다.
    deferStudioCommandSearchAction({ type: "inspector", route: { primary: "properties" } });
    const standby = <StudioCommandSearchHost standby hideTrigger />;
    const { rerender } = render(<>{standby}</>);
    act(() => {
      requestStudioCommandSearch({ scope: "all" });
    });
    await screen.findByRole("dialog", { name: "기능·설정 찾기" }, { timeout: 30_000 });

    rerender(<>{standby}<StudioCommandSearchHost hideTrigger onNavigateInspector={onNavigateInspector} /></>);
    expect(onNavigateInspector).not.toHaveBeenCalled();
    expect(takeDeferredStudioCommandSearchAction()).toBeNull();
    expect(screen.getAllByRole("dialog", { name: "기능·설정 찾기" })).toHaveLength(1);
  });
});

it("간단 화면에서도 검색으로 선택 삭제를 고정할 수 있고 삭제나 도움말을 실행하지 않는다", async () => {
  const persist = vi.fn(async () => "persisted" as const), onOpenHelp = vi.fn();
  renderHook(() => useStudioSearchQuickPin("guest", {
    state: DEFAULT_STUDIO_QUICK_ACCESS_STATE, busy: false, readOnly: false,
    availability: { delete: true }, catalog: [{ id: "delete", label: "선택 삭제", available: true }],
    prepare: vi.fn(), persist,
  }));
  render(<StudioCommandSearchHost standby hideTrigger onOpenHelp={onOpenHelp} />);
  pressF1();
  const input = await screen.findByRole("combobox", {}, { timeout: 30_000 });
  fireEvent.change(input, { target: { value: "선택 삭제" } });
  const pin = screen.getByRole("button", { name: /선택 삭제 · 빠른 액세스에 고정/u });
  fireEvent.click(pin);
  await waitFor(() => expect(pin.getAttribute("aria-busy")).toBe("false"));
  expect(persist).toHaveBeenCalledWith(expect.objectContaining({
    sets: [expect.objectContaining({ commandIds: expect.arrayContaining(["delete"]) })],
  }));
  expect(onOpenHelp).not.toHaveBeenCalled();
  expect(screen.getAllByRole("dialog")).toHaveLength(1);
  expect(takeDeferredStudioCommandSearchAction()).toBeNull();
});
