// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StrictMode, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioCommandSearchHost, type StudioCommandSearchHostProps } from "../StudioCommandSearchHost";
import {
  deferStudioCommandSearchAction,
  requestStudioCommandSearch,
  takeDeferredStudioCommandSearchAction,
} from "../studio-help-center-channel";
import { useStudioDeferredCommandSearch } from "./useStudioDeferredCommandSearch";

import {
  requestStudioCommandSearchFromAppShell,
  resetStudioCommandSearchBridgeForTests,
} from "@/shared/lib/studio-command-search-bridge";

afterEach(() => {
  cleanup();
  resetStudioCommandSearchBridgeForTests();
  takeDeferredStudioCommandSearchAction();
  vi.useRealTimers();
});

vi.mock("../StudioCommandSearchDialog", () => ({
  StudioCommandSearchDialog: ({ initialScope, onClose }: {
    initialScope: string;
    onClose: () => void;
  }) => <div role="dialog" aria-label={initialScope}><button onClick={onClose}>close search</button></div>,
}));

function MobileInspector({ loaded, onNavigateInspector }: {
  loaded: boolean;
  onNavigateInspector?: StudioCommandSearchHostProps["onNavigateInspector"];
}) {
  const [open, setOpen] = useState(false);
  const search = useStudioDeferredCommandSearch(true, open, () => setOpen(true));
  return <>
    <button onClick={() => setOpen(true)}>open inspector</button>
    <button onClick={() => setOpen(false)}>close inspector</button>
    <input aria-label="editing" />
    <output>{open ? "inspector open" : "inspector closed"}</output>
    {open && loaded ? <StudioCommandSearchHost hideTrigger pendingRequest={search.request} onRequestHandled={search.handled} onReadyChange={search.onHostReadyChange} onNavigateInspector={onNavigateInspector} /> : null}
  </>;
}

/** 대기 호스트(StudioInspectorFirstDisplay)와 시트 안 인스펙터 호스트가 함께 있어도 창은 하나여야 한다. 태블릿 간단 화면은 이제 시트 대신 옆 칸을 쓴다. */
function TabletEditor({ standby = true, standbyFirst = true, loaded, onNavigateInspector }: {
  standby?: boolean;
  standbyFirst?: boolean;
  loaded: boolean;
  onNavigateInspector?: StudioCommandSearchHostProps["onNavigateInspector"];
}) {
  const standbyHost = standby ? <StudioCommandSearchHost standby hideTrigger /> : null;
  return <>
    {standbyFirst ? standbyHost : null}
    <MobileInspector loaded={loaded} onNavigateInspector={onNavigateInspector} />
    {standbyFirst ? null : standbyHost}
  </>;
}

const dialogNames = () => screen.getAllByRole("dialog").map((dialog) => dialog.getAttribute("aria-label"));

describe("mobile command search before its lazy inspector mounts", () => {
  it("holds a menu request after the inspector opens but before its host loads", async () => {
    const view = render(<MobileInspector loaded={false} />);
    fireEvent.click(screen.getByText("open inspector"));
    act(() => { expect(requestStudioCommandSearch({ scope: "inspector" })).toBe(true); });
    expect(screen.queryByRole("dialog")).toBeNull();
    view.rerender(<MobileInspector loaded />);
    expect(await screen.findByRole("dialog", { name: "inspector" })).toBeTruthy();
  });

  it("keeps the latest scope when another request arrives during the lazy load", async () => {
    const view = render(<MobileInspector loaded={false} />);
    act(() => { expect(requestStudioCommandSearch({ scope: "inspector" })).toBe(true); });
    act(() => { expect(requestStudioCommandSearch({ scope: "all" })).toBe(true); });
    view.rerender(<MobileInspector loaded />);
    expect(await screen.findByRole("dialog", { name: "all" })).toBeTruthy();
    expect(screen.queryByRole("dialog", { name: "inspector" })).toBeNull();
  });

  it("resumes deferred requests when closing the inspector unmounts the ready host", async () => {
    render(<MobileInspector loaded />);
    fireEvent.click(screen.getByText("open inspector"));
    fireEvent.click(screen.getByText("close inspector"));
    act(() => { expect(requestStudioCommandSearch({ scope: "inspector" })).toBe(true); });
    expect(await screen.findByRole("dialog", { name: "inspector" })).toBeTruthy();
    fireEvent.click(screen.getByText("close search"));
    fireEvent.click(screen.getByText("close inspector"));
    fireEvent.click(screen.getByText("open inspector"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("accepts F1 during loading and lets only the mounted host toggle it afterward", async () => {
    const view = render(<MobileInspector loaded={false} />);
    fireEvent.click(screen.getByText("open inspector"));
    const pendingF1 = new KeyboardEvent("keydown", { key: "F1", cancelable: true });
    fireEvent(window, pendingF1);
    expect(pendingF1.defaultPrevented).toBe(true);
    view.rerender(<MobileInspector loaded />);
    expect(await screen.findByRole("dialog", { name: "all" })).toBeTruthy();
    fireEvent.keyDown(window, { key: "F1" });
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.keyDown(window, { key: "F1" });
    expect(await screen.findByRole("dialog", { name: "all" })).toBeTruthy();
  });

  it("preserves editing and an already handled F1 while the open inspector loads", async () => {
    const view = render(<MobileInspector loaded={false} />);
    fireEvent.click(screen.getByText("open inspector"));
    const editingF1 = new KeyboardEvent("keydown", { key: "F1", bubbles: true, cancelable: true });
    fireEvent(screen.getByRole("textbox"), editingF1);
    expect(editingF1.defaultPrevented).toBe(false);
    const handledF1 = new KeyboardEvent("keydown", { key: "F1", cancelable: true });
    handledF1.preventDefault();
    fireEvent(window, handledF1);
    await act(async () => { view.rerender(<MobileInspector loaded />); });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("delivers the requested scope after loading and consumes it once", async () => {
    const view = render(<MobileInspector loaded={false} />);
    act(() => { expect(requestStudioCommandSearch({ scope: "inspector" })).toBe(true); });
    expect(screen.getByText("inspector open")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    view.rerender(<MobileInspector loaded />);
    expect(await screen.findByRole("dialog", { name: "inspector" })).toBeTruthy();
    fireEvent.click(screen.getByText("close search"));
    fireEvent.click(screen.getByText("close inspector"));
    fireEvent.click(screen.getByText("open inspector"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("cancels an unhandled request when the inspector closes during loading", async () => {
    const view = render(<MobileInspector loaded={false} />);
    act(() => { requestStudioCommandSearch(); });
    fireEvent.click(screen.getByText("close inspector"));
    view.rerender(<MobileInspector loaded />);
    fireEvent.click(screen.getByText("open inspector"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("opens from F1 on the canvas, leaves text editing alone, and releases its listener", async () => {
    const view = render(<MobileInspector loaded />);
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "F1" });
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.keyDown(window, { key: "F1" });
    expect(await screen.findByRole("dialog", { name: "all" })).toBeTruthy();
    view.unmount();
    expect(requestStudioCommandSearch()).toBe(false);
  });
});

describe("태블릿 간단 화면: 대기 검색 호스트가 이미 붙어 있을 때", () => {
  it("시트가 닫혀 있으면 메뉴 요청과 ⌘K 브리지는 대기 호스트 창 하나만 열고 시트는 열지 않는다", async () => {
    render(<TabletEditor loaded />);
    act(() => { expect(requestStudioCommandSearch({ scope: "inspector" })).toBe(true); });
    await screen.findAllByRole("dialog");
    await act(async () => {});
    expect(dialogNames()).toEqual(["inspector"]);
    expect(screen.getByText("inspector closed")).toBeTruthy();
    fireEvent.click(screen.getByText("close search"));

    act(() => { expect(requestStudioCommandSearchFromAppShell({ scope: "command" })).toBe(true); });
    await screen.findAllByRole("dialog");
    await act(async () => {});
    expect(dialogNames()).toEqual(["command"]);
    expect(screen.getByText("inspector closed")).toBeTruthy();
  });

  it("F1 은 지연 훅의 키 처리기가 먼저 등록돼 있어도 대기 호스트가 받고 시트는 열지 않는다", async () => {
    render(<TabletEditor loaded standbyFirst={false} />);
    const f1 = new KeyboardEvent("keydown", { key: "F1", cancelable: true });
    fireEvent(window, f1);
    expect(f1.defaultPrevented).toBe(true);
    await screen.findAllByRole("dialog");
    await act(async () => {});
    expect(dialogNames()).toEqual(["all"]);
    expect(screen.getByText("inspector closed")).toBeTruthy();
  });

  it("대기 호스트가 맡긴 인스펙터 이동은 시트를 열어 시트 안 호스트가 한 번 이어 받는다", async () => {
    const onNavigateInspector = vi.fn();
    render(<TabletEditor loaded onNavigateInspector={onNavigateInspector} />);
    act(() => {
      deferStudioCommandSearchAction({ type: "inspector", route: { primary: "properties" }, focusTarget: "selection.geometry" });
    });
    expect(screen.getByText("inspector open")).toBeTruthy();
    await waitFor(() => expect(onNavigateInspector).toHaveBeenCalledExactlyOnceWith({ primary: "properties" }, "selection.geometry"));
    expect(takeDeferredStudioCommandSearchAction()).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("레이어를 처음 열어 인스펙터 열이 맡김보다 늦게 붙어도 시트를 열어 이어 받는다", async () => {
    const onNavigateInspector = vi.fn();
    deferStudioCommandSearchAction({ type: "inspector", route: { primary: "layers" } });
    render(<TabletEditor loaded onNavigateInspector={onNavigateInspector} />);
    expect(screen.getByText("inspector open")).toBeTruthy();
    await waitFor(() => expect(onNavigateInspector).toHaveBeenCalledExactlyOnceWith({ primary: "layers" }));
  });

  it("StrictMode 의 이중 효과에서도 맡긴 이동은 한 번만 실행된다", async () => {
    const onNavigateInspector = vi.fn();
    render(<StrictMode><TabletEditor loaded onNavigateInspector={onNavigateInspector} /></StrictMode>);
    act(() => { deferStudioCommandSearchAction({ type: "inspector", route: { primary: "properties" } }); });
    await waitFor(() => expect(onNavigateInspector).toHaveBeenCalledOnce());
    await act(async () => {});
    expect(onNavigateInspector).toHaveBeenCalledExactlyOnceWith({ primary: "properties" });
  });

  it("지연 로드 중 사용자가 닫은 시트를 남은 맡김이 다시 열지 않는다", () => {
    const view = render(<TabletEditor loaded={false} />);
    act(() => { deferStudioCommandSearchAction({ type: "inspector", route: { primary: "properties" } }); });
    expect(screen.getByText("inspector open")).toBeTruthy();
    fireEvent.click(screen.getByText("close inspector"));
    // 인스펙터 열은 렌더마다 새 openInspector 를 넘긴다. 다시 그려져도 시트를 다시 열면 안 된다.
    view.rerender(<TabletEditor loaded={false} />);
    view.rerender(<TabletEditor loaded={false} />);
    expect(screen.getByText("inspector closed")).toBeTruthy();
  });

  it("15초가 지난 맡김은 시트를 열지 않는다", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-17T00:00:00Z"));
    deferStudioCommandSearchAction({ type: "inspector", route: { primary: "properties" } });
    vi.setSystemTime(new Date("2026-12-17T00:00:16Z"));
    render(<TabletEditor loaded />);
    expect(screen.getByText("inspector closed")).toBeTruthy();
  });

  it("대기 호스트보다 먼저 맡아 둔 요청은 대기 호스트가 붙은 뒤 온 요청에 밀려 창이 하나만 뜬다", async () => {
    const view = render(<TabletEditor standby={false} loaded={false} />);
    act(() => { expect(requestStudioCommandSearch({ scope: "inspector" })).toBe(true); });
    expect(screen.getByText("inspector open")).toBeTruthy();
    view.rerender(<TabletEditor loaded={false} />);
    act(() => { expect(requestStudioCommandSearch({ scope: "command" })).toBe(true); });
    await screen.findAllByRole("dialog");
    view.rerender(<TabletEditor loaded />);
    await act(async () => {});
    expect(dialogNames()).toEqual(["command"]);
  });

  it("대기 호스트가 붙기 전에 맡아 둔 요청은 대기 호스트가 F1 로 직접 연 창 위에 겹쳐 열리지 않는다", async () => {
    const view = render(<TabletEditor standby={false} loaded={false} />);
    act(() => { expect(requestStudioCommandSearch({ scope: "inspector" })).toBe(true); });
    expect(screen.getByText("inspector open")).toBeTruthy();
    // 대기 호스트 자신의 F1 처리기가 받으면 채널을 거치지 않아, 지연 훅은 맡아 둔 요청을 버릴 기회가 없다.
    view.rerender(<TabletEditor standbyFirst={false} loaded={false} />);
    const f1 = new KeyboardEvent("keydown", { key: "F1", cancelable: true });
    fireEvent(window, f1);
    expect(f1.defaultPrevented).toBe(true);
    await screen.findAllByRole("dialog");
    view.rerender(<TabletEditor standbyFirst={false} loaded />);
    await act(async () => {});
    expect(dialogNames()).toEqual(["all"]);
  });

  it("시트가 열리는 동안 새로 온 요청은 아직 꺼내지 않은 인스펙터 이동을 대신한다", async () => {
    const onNavigateInspector = vi.fn();
    const view = render(<TabletEditor loaded={false} onNavigateInspector={onNavigateInspector} />);
    act(() => { deferStudioCommandSearchAction({ type: "inspector", route: { primary: "properties" } }); });
    expect(screen.getByText("inspector open")).toBeTruthy();
    act(() => { expect(requestStudioCommandSearch({ scope: "command" })).toBe(true); });
    await screen.findAllByRole("dialog");
    view.rerender(<TabletEditor loaded onNavigateInspector={onNavigateInspector} />);
    await act(async () => {});
    expect(dialogNames()).toEqual(["command"]);
    expect(onNavigateInspector).not.toHaveBeenCalled();
  });

  it("대기 호스트에 밀려난 요청은 대기 호스트 창을 닫은 뒤 늦게 붙은 시트 호스트도 다시 열지 않는다", async () => {
    const view = render(<TabletEditor standby={false} loaded={false} />);
    act(() => { expect(requestStudioCommandSearch({ scope: "inspector" })).toBe(true); });
    expect(screen.getByText("inspector open")).toBeTruthy();
    view.rerender(<TabletEditor loaded={false} />);
    act(() => { expect(requestStudioCommandSearch({ scope: "command" })).toBe(true); });
    await screen.findAllByRole("dialog");
    // 시트 호스트가 늦게 붙기 전에 사용자가 대기 호스트 창을 닫아도, 앞서 맡아 둔 요청이 유령 창으로 뜨면 안 된다.
    fireEvent.click(screen.getByText("close search"));
    view.rerender(<TabletEditor loaded />);
    await act(async () => {});
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("대기 호스트 창이 열린 채 시트 호스트가 붙어도 다음 요청은 열린 창이 받아 범위를 바꾼다", async () => {
    render(<TabletEditor loaded />);
    act(() => { expect(requestStudioCommandSearch({ scope: "inspector" })).toBe(true); });
    await screen.findAllByRole("dialog");
    fireEvent.click(screen.getByText("open inspector"));
    await act(async () => {});
    act(() => { expect(requestStudioCommandSearchFromAppShell({ scope: "command" })).toBe(true); });
    await act(async () => {});
    expect(dialogNames()).toEqual(["command"]);
  });
});
