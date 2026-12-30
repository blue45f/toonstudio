// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";
import { DEFAULT_STUDIO_QUICK_ACCESS_STATE, createStudioQuickAccessSet, type StudioQuickAccessState } from "../studio-quick-access";
import { buildStudioQuickAccessCommandCatalog } from "../studio-quick-access-integration";
import { StudioSearchQuickPin } from "./StudioSearchQuickPin";
import { useStudioSearchQuickPin, type StudioSearchQuickPinSource } from "./use-studio-search-quick-pin";

const originalLanguage = useI18n.getState().lang;
afterEach(() => {
  cleanup();
  act(() => useI18n.setState({ lang: originalLanguage }));
});

const ink = createStudioQuickAccessSet(DEFAULT_STUDIO_QUICK_ACCESS_STATE, "선화", () => "ink");

function source(overrides: Partial<StudioSearchQuickPinSource> = {}): StudioSearchQuickPinSource {
  return {
    state: ink, busy: false, readOnly: false, availability: { eraser: true, delete: true },
    catalog: buildStudioQuickAccessCommandCatalog({ eraser: true, delete: true }),
    prepare: vi.fn(async () => true), persist: vi.fn(async () => "persisted" as const),
    ...overrides,
  };
}

function Owner({ value, scope = "guest" }: { value: StudioSearchQuickPinSource; scope?: string }) {
  useStudioSearchQuickPin(scope, value);
  return null;
}

const button = <StudioSearchQuickPin commandId="tool.eraser" label="지우개" />;
const pin = () => screen.getByRole("button", { name: /빠른 액세스에 고정/u });

describe("명령 검색의 빠른 액세스 고정", () => {
  it("하나의 편집기에만 연결하며, 선택한 세트에 한 번만 추가하고 원래 세트를 보존한다", async () => {
    const value = source();
    const { rerender } = render(<>{button}</>);
    expect(screen.queryByRole("button")).toBeNull();
    rerender(<><Owner value={value} /><Owner value={source()} />{button}</>);
    expect(screen.queryByRole("button")).toBeNull();
    rerender(<><Owner value={value} />{button}</>);
    const action = pin();
    expect(action.getAttribute("title")).toContain("선화");
    action.focus();
    fireEvent.click(action);
    fireEvent.click(action);
    await waitFor(() => expect(action.getAttribute("aria-busy")).toBe("false"));
    expect(value.prepare).not.toHaveBeenCalled();
    expect(value.persist).toHaveBeenCalledOnce();
    expect(value.persist).toHaveBeenCalledWith({
      ...ink, sets: [...DEFAULT_STUDIO_QUICK_ACCESS_STATE.sets, { id: "ink", name: "선화", commandIds: ["eraser"] }],
    });
    expect(document.activeElement).toBe(action);
  });

  it("고정할 때만 처음 읽고, 다른 기기에서 바꾼 활성 세트의 동기화까지 기다린다", async () => {
    const cold = source({ state: null, catalog: [] });
    const { rerender } = render(<><Owner value={cold} />{button}</>);
    expect(cold.prepare).not.toHaveBeenCalled();
    fireEvent.click(pin());
    expect(cold.prepare).toHaveBeenCalledOnce();
    const pending = source({ state: DEFAULT_STUDIO_QUICK_ACCESS_STATE, busy: true });
    rerender(<><Owner value={pending} />{button}</>);
    expect(screen.getByRole("button").getAttribute("aria-busy")).toBe("true");
    const latest = source();
    rerender(<><Owner value={latest} />{button}</>);
    await waitFor(() => expect(latest.persist).toHaveBeenCalledOnce());
    expect(latest.persist).toHaveBeenCalledWith(expect.objectContaining({ activeSetId: "ink" }));
    expect(cold.persist).not.toHaveBeenCalled();
    expect(pending.persist).not.toHaveBeenCalled();
  });

  it.each(["계정 변경", "닫기", "잠금", "중복", "다른 명령"])("설정을 읽는 동안 %s 상황이 생기면 덮어쓰지 않는다", async (reason) => {
    const cold = source({ state: null, catalog: [] });
    const { rerender } = render(<><Owner value={cold} />{button}</>);
    fireEvent.click(pin());
    const next = source({
      state: reason === "중복" ? DEFAULT_STUDIO_QUICK_ACCESS_STATE : ink,
      availability: { eraser: reason !== "잠금", delete: true },
    });
    await act(async () => {
      rerender(<>
        <Owner value={next} scope={reason === "계정 변경" ? "owner-0123456789abcdef" : "guest"} />
        {reason === "닫기" ? null : reason === "다른 명령"
          ? <StudioSearchQuickPin commandId="edit.delete-selection" label="선택 삭제" /> : button}
      </>);
    });
    expect(next.persist).not.toHaveBeenCalled();
    expect(cold.persist).not.toHaveBeenCalled();
  });

  it("첫 고정 도중 메뉴가 잠겼다가 풀려도 취소한 요청을 다시 실행하지 않는다", async () => {
    const cold = source({ state: null, catalog: [] });
    const { rerender } = render(<><Owner value={cold} />{button}</>);
    fireEvent.click(pin());
    rerender(<><Owner value={cold} /><StudioSearchQuickPin commandId="tool.eraser" label="지우개" menuDisabled /></>);
    const ready = source();
    await act(async () => { rerender(<><Owner value={ready} />{button}</>); });
    expect(ready.persist).not.toHaveBeenCalled();
    expect(pin().getAttribute("aria-disabled")).toBe("false");
    fireEvent.click(pin());
    await waitFor(() => expect(ready.persist).toHaveBeenCalledOnce());
  });

  it("읽기 실패는 재시도할 수 있고, 설정을 덮어쓰거나 도구를 실행하지 않는다", async () => {
    const value = source({ state: null, catalog: [], prepare: vi.fn(async () => false) });
    render(<><Owner value={value} />{button}</>);
    fireEvent.click(pin());
    fireEvent.click(await screen.findByRole("button", { name: /다시 고정하기/u }));
    await screen.findByRole("button", { name: /다시 고정하기/u });
    expect(value.prepare).toHaveBeenCalledTimes(2);
    expect(value.persist).not.toHaveBeenCalled();
  });

  it("로컬 저장에 실패하면 세션에서만 고정됐다고 알리고 중복 클릭을 막는다", async () => {
    const save = vi.fn();
    function LiveOwner() {
      const [current, setCurrent] = useState(ink);
      useStudioSearchQuickPin("guest", source({
        state: current,
        persist: async (next: StudioQuickAccessState) => {
          save(next);
          setCurrent(next);
          return "write-failed";
        },
      }));
      return null;
    }
    render(<><LiveOwner />{button}</>);
    fireEvent.click(pin());
    const saved = await screen.findByRole("button", { name: /이번에만 고정됨/u });
    expect(saved.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(saved);
    expect(save).toHaveBeenCalledOnce();
  });

  it("이미 고정한 도구는 저장을 반복하지 않고 열기에 성공할 때만 검색을 닫는다", async () => {
    const prepare = vi.fn(async () => true).mockResolvedValueOnce(false);
    const value = source({ state: DEFAULT_STUDIO_QUICK_ACCESS_STATE, prepare });
    const onOpened = vi.fn();
    render(<><Owner value={value} /><StudioSearchQuickPin commandId="tool.eraser" label="지우개" onPaletteOpened={onOpened} /></>);
    const open = screen.getByRole("button", { name: "빠른 액세스 열기" });
    await act(async () => { fireEvent.click(open); });
    expect(onOpened).not.toHaveBeenCalled();
    await act(async () => { fireEvent.click(open); });
    expect(prepare).toHaveBeenLastCalledWith(true, "eraser");
    expect(value.persist).not.toHaveBeenCalled();
    expect(onOpened).toHaveBeenCalledOnce();
  });

  it("영어로도 고정 상태를 읽고 이미 고정한 항목은 삭제하지 않는다", () => {
    act(() => useI18n.setState({ lang: "en" }));
    const value = source({ state: DEFAULT_STUDIO_QUICK_ACCESS_STATE });
    render(<><Owner value={value} /><StudioSearchQuickPin commandId="tool.eraser" label="Eraser" /></>);
    const saved = screen.getByRole("button", { name: "Eraser · Pinned to Quick Access" });
    expect(saved.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(saved);
    expect(value.persist).not.toHaveBeenCalled();
  });
});
