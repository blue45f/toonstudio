// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  reorderAccessibleItems,
  resolveAccessibleReorderDropIndex,
  useAccessibleReorder,
  type AccessibleReorderMoveEvent,
  type AccessibleReorderOrientation,
} from "./use-accessible-reorder";

interface StripItem {
  readonly id: string;
  readonly label: string;
}

const INITIAL_ITEMS: readonly StripItem[] = [
  { id: "cut-1", label: "1번 컷" },
  { id: "cut-2", label: "2번 컷" },
  { id: "cut-3", label: "3번 컷" },
];

function ReorderHarness({
  orientation = "vertical",
  rtl = false,
  disabled = false,
  onReorderSpy,
}: {
  orientation?: AccessibleReorderOrientation;
  rtl?: boolean;
  disabled?: boolean;
  onReorderSpy?: (move: AccessibleReorderMoveEvent<string>) => void;
}) {
  const [items, setItems] = useState<readonly StripItem[]>(INITIAL_ITEMS);
  const reorder = useAccessibleReorder({
    itemIds: items.map((item) => item.id),
    orientation,
    rtl,
    disabled,
    getItemLabel: (id) => items.find((item) => item.id === id)?.label ?? id,
    onReorder: (move) => {
      onReorderSpy?.(move);
      setItems((prev) => reorderAccessibleItems(prev, move.fromIndex, move.toIndex));
    },
  });

  return (
    <div>
      <div data-testid="live-region" {...reorder.liveRegionProps}>
        {reorder.announcement}
      </div>
      <div data-testid="order">{items.map((item) => item.id).join(",")}</div>
      <ul>
        {items.map((item, index) => (
          <li key={item.id}>
            <button type="button" {...reorder.getItemProps(item.id, index)}>
              {item.label}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("reorderAccessibleItems & resolveAccessibleReorderDropIndex", () => {
  it("배열 원소를 불변 방식으로 이동하고 범위 밖 인덱스는 원본 순서로 유지한다", () => {
    expect(reorderAccessibleItems(["a", "b", "c"], 0, 2)).toEqual(["b", "c", "a"]);
    expect(reorderAccessibleItems(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
    expect(reorderAccessibleItems(["a", "b", "c"], 1, 1)).toEqual(["a", "b", "c"]);
    expect(reorderAccessibleItems(["a", "b", "c"], -1, 2)).toEqual(["a", "b", "c"]);
  });

  it("세로·가로·RTL 레이아웃에서 포인터 좌표에 가장 가까운 슬롯 인덱스를 계산한다", () => {
    const verticalRects = [
      { left: 0, top: 0, width: 200, height: 40 },
      { left: 0, top: 44, width: 200, height: 40 },
      { left: 0, top: 88, width: 200, height: 40 },
    ];
    expect(
      resolveAccessibleReorderDropIndex({
        rects: verticalRects,
        clientX: 50,
        clientY: 100,
        orientation: "vertical",
        rtl: false,
        fallbackIndex: 0,
      })
    ).toBe(2);

    const rtlHorizontalRects = [
      { left: 200, top: 0, width: 80, height: 40 },
      { left: 100, top: 0, width: 80, height: 40 },
      { left: 0, top: 0, width: 80, height: 40 },
    ];
    expect(
      resolveAccessibleReorderDropIndex({
        rects: rtlHorizontalRects,
        clientX: 20,
        clientY: 20,
        orientation: "horizontal",
        rtl: true,
        fallbackIndex: 0,
      })
    ).toBe(2);
    expect(
      resolveAccessibleReorderDropIndex({
        rects: rtlHorizontalRects,
        clientX: 270,
        clientY: 20,
        orientation: "horizontal",
        rtl: true,
        fallbackIndex: 2,
      })
    ).toBe(0);
  });
});

describe("useAccessibleReorder", () => {
  it("키보드 Space 집기 → 방향키 이동 → Enter 놓기로 순서를 바꾸고 aria-live=polite 한국어 안내를 출력한다", () => {
    const spy = vi.fn();
    render(<ReorderHarness orientation="vertical" onReorderSpy={spy} />);

    const live = screen.getByTestId("live-region");
    expect(live.getAttribute("aria-live")).toBe("polite");
    expect(live.getAttribute("role")).toBe("status");

    const first = screen.getByRole("button", { name: "1번 컷" });
    expect(first.getAttribute("aria-roledescription")).toBe("순서 이동 가능 항목");
    expect(first.getAttribute("aria-keyshortcuts")).toContain("Space");

    fireEvent.keyDown(first, { key: " " });
    expect(first.getAttribute("data-reorder-state")).toBe("grabbed");
    expect(live.textContent).toContain("1번 컷을(를) 집었어요");

    fireEvent.keyDown(first, { key: "ArrowDown" });
    fireEvent.keyDown(first, { key: "ArrowDown" });
    const third = screen.getByRole("button", { name: "3번 컷" });
    expect(third.getAttribute("data-reorder-state")).toBe("drop-target");
    expect(third.getAttribute("data-reorder-drop-position")).toBe("after");
    expect(live.textContent).toContain("3번 위치로 이동 예정");

    fireEvent.keyDown(first, { key: "Enter" });
    expect(spy).toHaveBeenCalledExactlyOnceWith({
      id: "cut-1",
      fromIndex: 0,
      toIndex: 2,
      mode: "keyboard",
    });
    expect(screen.getByTestId("order").textContent).toBe("cut-2,cut-3,cut-1");
    expect(live.textContent).toContain("3번 위치에 놓았어요");
  });

  it("키보드 Escape 취소와 가로 RTL 방향키(←→)를 정확히 처리한다", () => {
    const spy = vi.fn();
    render(<ReorderHarness orientation="horizontal" rtl onReorderSpy={spy} />);

    const first = screen.getByRole("button", { name: "1번 컷" });
    const live = screen.getByTestId("live-region");

    fireEvent.keyDown(first, { key: " " });
    // RTL에서는 ArrowLeft가 다음 인덱스(0 -> 1)로 이동한다.
    fireEvent.keyDown(first, { key: "ArrowLeft" });
    expect(live.textContent).toContain("2번 위치로 이동 예정");

    fireEvent.keyDown(first, { key: "Escape" });
    expect(spy).not.toHaveBeenCalled();
    expect(first.getAttribute("data-reorder-state")).toBe("idle");
    expect(live.textContent).toContain("순서 이동을 취소했어요");
    expect(screen.getByTestId("order").textContent).toBe("cut-1,cut-2,cut-3");
  });

  it("포인터 드래그 임계 거리를 넘으면 항목을 재배열하고 Escape·pointercancel 시 안전하게 취소한다", () => {
    const spy = vi.fn();
    render(<ReorderHarness orientation="vertical" onReorderSpy={spy} />);

    const first = screen.getByRole("button", { name: "1번 컷" });
    const second = screen.getByRole("button", { name: "2번 컷" });
    const third = screen.getByRole("button", { name: "3번 컷" });
    const mockRect = (top: number): DOMRect =>
      ({ top, bottom: top + 40, left: 0, right: 200, width: 200, height: 40, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;
    vi.spyOn(first, "getBoundingClientRect").mockImplementation(() => mockRect(0));
    vi.spyOn(second, "getBoundingClientRect").mockImplementation(() => mockRect(44));
    vi.spyOn(third, "getBoundingClientRect").mockImplementation(() => mockRect(88));

    fireEvent.pointerDown(first, { pointerId: 3, pointerType: "mouse", isPrimary: true, button: 0, clientX: 40, clientY: 20 });
    // 임계 거리(6px) 미만 이동은 드래그로 시작하지 않는다.
    fireEvent.pointerMove(window, { pointerId: 3, clientX: 40, clientY: 23 });
    expect(first.getAttribute("data-reorder-state")).toBe("idle");

    fireEvent.pointerMove(window, { pointerId: 3, clientX: 40, clientY: 105 });
    expect(first.getAttribute("data-reorder-state")).toBe("dragging");
    expect(third.getAttribute("data-reorder-state")).toBe("drop-target");

    fireEvent.pointerUp(window, { pointerId: 3, clientX: 40, clientY: 105 });
    expect(spy).toHaveBeenCalledExactlyOnceWith({
      id: "cut-1",
      fromIndex: 0,
      toIndex: 2,
      mode: "pointer",
    });
    expect(screen.getByTestId("order").textContent).toBe("cut-2,cut-3,cut-1");

    // 포인터 드래그 중 pointercancel 시 변경하지 않는다.
    const movedFirst = screen.getByRole("button", { name: "2번 컷" });
    fireEvent.pointerDown(movedFirst, { pointerId: 4, pointerType: "touch", isPrimary: true, button: 0, clientX: 40, clientY: 20 });
    fireEvent.pointerMove(window, { pointerId: 4, clientX: 40, clientY: 105 });
    fireEvent.pointerCancel(window, { pointerId: 4, clientX: 40, clientY: 105 });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("live-region").textContent).toContain("순서 이동을 취소했어요");
  });

  it("disabled 상태에서는 키보드·포인터 재배열을 차단한다", () => {
    const spy = vi.fn();
    render(<ReorderHarness disabled onReorderSpy={spy} />);

    const first = screen.getByRole("button", { name: "1번 컷" });
    fireEvent.keyDown(first, { key: " " });
    expect(first.getAttribute("data-reorder-state")).toBe("idle");
    fireEvent.pointerDown(first, { pointerId: 9, pointerType: "mouse", isPrimary: true, button: 0, clientX: 20, clientY: 20 });
    fireEvent.pointerMove(window, { pointerId: 9, clientX: 20, clientY: 120 });
    fireEvent.pointerUp(window, { pointerId: 9, clientX: 20, clientY: 120 });
    expect(spy).not.toHaveBeenCalled();
  });
});
