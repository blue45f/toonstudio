// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createLayerGroup } from "./layers";

import {
  StudioLayerNavigator,
  type StudioLayerNavigatorAction,
} from "./StudioLayerNavigator";

import type { StudioLayerNavigatorItem } from "./studio-layer-navigator";

const ITEMS: StudioLayerNavigatorItem[] = [
  { id: "back", type: "image", label: "배경 채색", zIndex: 0 },
  { id: "middle", type: "draw", label: "인물 선화", zIndex: 1 },
  { id: "front", type: "bubble", label: "주인공 대사", zIndex: 2 },
];

function dataTransfer(): DataTransfer {
  return {
    effectAllowed: "none",
    dropEffect: "none",
    files: [] as unknown as FileList,
    items: [] as unknown as DataTransferItemList,
    types: [],
    clearData: vi.fn(),
    getData: vi.fn(() => ""),
    setData: vi.fn(),
    setDragImage: vi.fn(),
  } as unknown as DataTransfer;
}

function dragOverAt(target: HTMLElement, transfer: DataTransfer, clientY: number) {
  // jsdom does not expose DragEvent, so Testing Library's convenience constructor may discard
  // MouseEventInit coordinates. Define the two native drag fields explicitly.
  const event = new Event("dragover", { bubbles: true, cancelable: true });
  Object.defineProperties(event, {
    clientY: { configurable: true, value: clientY },
    dataTransfer: { configurable: true, value: transfer },
  });
  fireEvent(target, event);
}

function layerRow(name: RegExp): HTMLElement {
  return screen.getByRole("treeitem", { name });
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
  Reflect.deleteProperty(document, "elementFromPoint");
});

const ROW_RECT = { top: 100, bottom: 140, left: 0, right: 300, width: 300, height: 40, x: 0, y: 100, toJSON: () => ({}) };

function liveAnnouncement(): string {
  return [...document.querySelectorAll('[aria-live="polite"]')].map((node) => node.textContent ?? "").join(" ");
}

function renderNavigator(selectedIds: string[], extra: { onSelectionChange?: (ids: readonly string[]) => void; drawingToolActive?: boolean; items?: StudioLayerNavigatorItem[] } = {}) {
  const actions: StudioLayerNavigatorAction[] = [];
  render(
    <StudioLayerNavigator
      items={extra.items ?? ITEMS}
      groups={[]}
      selectedIds={selectedIds}
      pageKey="reorder-paths"
      localHiddenIds={new Set()}
      onToggleLocalHidden={() => {}}
      drawingToolActive={extra.drawingToolActive}
      onSelectionChange={extra.onSelectionChange ?? (() => {})}
      onAction={(action) => actions.push(action)}
    />
  );
  return actions;
}

describe("StudioLayerNavigator drag workbench", () => {
  it("routes standard and arrow ordering shortcuts through one multi-selection action", () => {
    const actions: StudioLayerNavigatorAction[] = [];
    render(
      <StudioLayerNavigator
        items={ITEMS}
        groups={[]}
        selectedIds={["middle", "front"]}
        pageKey="shortcut-order"
        localHiddenIds={new Set()}
        onToggleLocalHidden={() => {}}
        onSelectionChange={() => {}}
        onAction={(action) => actions.push(action)}
      />
    );

    const target = layerRow(/인물 선화/);
    fireEvent.keyDown(target, { key: "]", code: "BracketRight", metaKey: true });
    fireEvent.keyDown(target, {
      key: "[",
      code: "BracketLeft",
      ctrlKey: true,
      shiftKey: true,
    });
    fireEvent.keyDown(target, { key: "ArrowUp", altKey: true });

    expect(actions).toEqual([
      { type: "reorder-items", ids: ["middle", "front"], direction: "forward" },
      { type: "reorder-items", ids: ["middle", "front"], direction: "back" },
      { type: "reorder-items", ids: ["middle", "front"], direction: "forward" },
    ]);
    expect(target.getAttribute("aria-keyshortcuts")).toContain("Shift+Meta+]");
    expect(target.getAttribute("aria-keyshortcuts")).toContain("Alt+ArrowUp");
  });

  it("emits an arbitrary root drop action and exposes a precise visual insertion line", () => {
    const actions: StudioLayerNavigatorAction[] = [];
    render(
      <StudioLayerNavigator
        items={ITEMS}
        groups={[]}
        selectedIds={["middle"]}
        pageKey="drag-root"
        localHiddenIds={new Set()}
        onToggleLocalHidden={() => {}}
        onSelectionChange={() => {}}
        onAction={(action) => actions.push(action)}
      />
    );

    const transfer = dataTransfer();
    const handle = screen.getByRole("button", { name: "인물 선화 레이어 끌어 순서 변경" });
    fireEvent.dragStart(handle, { dataTransfer: transfer });
    const target = layerRow(/주인공 대사/);
    vi.spyOn(target, "getBoundingClientRect").mockReturnValue({
      top: 100,
      bottom: 140,
      left: 0,
      right: 300,
      width: 300,
      height: 40,
      x: 0,
      y: 100,
      toJSON: () => ({}),
    });
    dragOverAt(target, transfer, 105);
    expect(target.getAttribute("data-studio-layer-drop-side")).toBe("front");
    expect(target.getAttribute("data-studio-layer-drop-zone")).toBe("before");
    expect(target.querySelector('[data-studio-layer-drop-indicator="front"]')).toBeTruthy();
    fireEvent.drop(target, { dataTransfer: transfer, clientY: 105 });

    expect(actions).toContainEqual({
      type: "drop-items",
      ids: ["middle"],
      targetId: "front",
      side: "front",
      mode: "units",
    });
  });

  it("treats the blank space under the list as the very bottom", () => {
    const actions = renderNavigator(["middle"]);
    const transfer = dataTransfer();
    fireEvent.dragStart(screen.getByRole("button", { name: "주인공 대사 레이어 끌어 순서 변경" }), { dataTransfer: transfer });
    const tree = screen.getByRole("tree", { name: "레이어 트리" });
    const last = tree.lastElementChild!.closest<HTMLElement>('[role="treeitem"]') ?? tree.lastElementChild!.querySelector<HTMLElement>('[role="treeitem"]')!;
    const box = { top: 100, bottom: 140, left: 0, right: 300, width: 300, height: 40, x: 0, y: 100, toJSON: () => ({}) };
    vi.spyOn(last, "getBoundingClientRect").mockReturnValue(box);
    vi.spyOn(tree.lastElementChild!, "getBoundingClientRect").mockReturnValue(box);
    dragOverAt(tree, transfer, 120);
    expect(tree.querySelector("[data-studio-layer-drop-indicator]")).toBeNull();
    dragOverAt(tree, transfer, 150);
    expect(last.querySelector('[data-studio-layer-drop-indicator="back"]')).not.toBeNull();
    fireEvent.drop(tree, { dataTransfer: transfer, clientY: 150 });
    expect(actions).toContainEqual({ type: "drop-items", ids: ["front"], targetId: "back", side: "back", mode: "units" });
  });

  it("supports the middle 40% clip-to-target drop zone and keyboard clip toggle fallback", () => {
    const actions: StudioLayerNavigatorAction[] = [];
    render(
      <StudioLayerNavigator
        items={ITEMS}
        groups={[]}
        selectedIds={["middle"]}
        pageKey="drag-clip-zone"
        localHiddenIds={new Set()}
        onToggleLocalHidden={() => {}}
        onSelectionChange={() => {}}
        onAction={(action) => actions.push(action)}
      />
    );

    const transfer = dataTransfer();
    const handle = screen.getByRole("button", { name: "인물 선화 레이어 끌어 순서 변경" });
    fireEvent.dragStart(handle, { dataTransfer: transfer });
    const target = layerRow(/배경 채색/);
    vi.spyOn(target, "getBoundingClientRect").mockReturnValue({
      top: 100,
      bottom: 140,
      left: 0,
      right: 300,
      width: 300,
      height: 40,
      x: 0,
      y: 100,
      toJSON: () => ({}),
    });

    // 중앙 40%(clientY=120 -> relativeY=0.5)는 클리핑 마스크 슬롯
    dragOverAt(target, transfer, 120);
    expect(target.getAttribute("data-studio-layer-drop-zone")).toBe("clip-to-target");
    expect(target.querySelector('[data-studio-layer-drop-indicator="clip-to-target"]')?.textContent).toContain("클리핑 연결");
    fireEvent.drop(target, { dataTransfer: transfer, clientY: 120 });

    expect(actions).toContainEqual({
      type: "clip-items-to-target",
      ids: ["middle"],
      targetId: "back",
      targetGroupId: null,
    });
    expect(liveAnnouncement()).toContain("인물 선화를 배경 채색에 클리핑 마스크로 연결했어요.");

    // 키보드 폴백: Alt+ArrowDown 순서 이동 및 Ctrl/Cmd+Alt+G 클리핑 토글
    const middleRow = layerRow(/인물 선화/);
    fireEvent.keyDown(middleRow, { key: "ArrowDown", altKey: true });
    fireEvent.keyDown(middleRow, { key: "g", code: "KeyG", metaKey: true, altKey: true });
    expect(actions).toContainEqual({ type: "reorder-items", ids: ["middle"], direction: "backward" });
    expect(actions).toContainEqual({ type: "set-item-flag", id: "middle", flag: "clipBelow", value: true });
    expect(middleRow.getAttribute("aria-keyshortcuts")).toContain("Meta+Alt+G");

    // 최하단(zIndex === 0) 레이어는 클리핑 토글을 막는다.
    const bottomRow = layerRow(/배경 채색/);
    const actionCountBefore = actions.length;
    fireEvent.keyDown(bottomRow, { key: "g", code: "KeyG", ctrlKey: true, altKey: true });
    expect(actions).toHaveLength(actionCountBefore);
  });

  it.each([["걸리지 않은 컷에는 새로 걸지 않는다", false, []], ["걸린 컷은 푼다", true, [{ type: "set-item-flag", id: "cut", flag: "clipBelow", value: false }]]] as const)(
    "목록에서 Ctrl+Alt+G를 누르면 %s", (_name, clipBelow, expected) => {
      const actions = renderNavigator(["cut"], {
        items: [{ id: "cut", type: "frame", label: "둘째 컷", zIndex: 1, clipBelow }, { id: "back", type: "image", label: "배경 채색", zIndex: 0 }],
      });
      fireEvent.keyDown(layerRow(/둘째 컷/), { key: "g", code: "KeyG", ctrlKey: true, altKey: true });
      expect(actions).toEqual(expected);
    });

  it("uses the center of a group row as an explicit membership drop target", () => {
    const group = createLayerGroup("character", "캐릭터");
    const items: StudioLayerNavigatorItem[] = [
      { id: "loose", type: "image", label: "그룹 밖 채색", zIndex: 2 },
      { id: "ink", type: "draw", label: "그룹 선화", zIndex: 1, groupId: group.id },
      { id: "color", type: "image", label: "그룹 채색", zIndex: 0, groupId: group.id },
    ];
    const actions: StudioLayerNavigatorAction[] = [];
    render(
      <StudioLayerNavigator
        items={items}
        groups={[group]}
        selectedIds={["loose"]}
        pageKey="drag-group"
        localHiddenIds={new Set()}
        onToggleLocalHidden={() => {}}
        onSelectionChange={() => {}}
        onAction={(action) => actions.push(action)}
      />
    );

    const transfer = dataTransfer();
    const handle = screen.getByRole("button", { name: "그룹 밖 채색 레이어 끌어 순서 변경" });
    fireEvent.dragStart(handle, { dataTransfer: transfer });
    const target = layerRow(/캐릭터, 그룹, 2개 레이어/);
    vi.spyOn(target, "getBoundingClientRect").mockReturnValue({
      top: 100,
      bottom: 140,
      left: 0,
      right: 300,
      width: 300,
      height: 40,
      x: 0,
      y: 100,
      toJSON: () => ({}),
    });
    dragOverAt(target, transfer, 120);
    expect(target.getAttribute("data-studio-layer-group-drop")).toBe("inside");
    fireEvent.drop(target, { dataTransfer: transfer, clientY: 120 });

    expect(actions).toContainEqual({
      type: "assign-items-to-group",
      ids: ["loose"],
      groupId: "character",
    });
  });

  it("offers touch-friendly batch front/back controls and disables reorder while filtered", () => {
    const actions: StudioLayerNavigatorAction[] = [];
    render(
      <StudioLayerNavigator
        items={ITEMS}
        groups={[]}
        selectedIds={["middle"]}
        pageKey="batch-order"
        localHiddenIds={new Set()}
        onToggleLocalHidden={() => {}}
        onSelectionChange={() => {}}
        onAction={(action) => actions.push(action)}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "선택 1개 맨 앞으로" }));
    fireEvent.click(screen.getByRole("button", { name: "선택 1개 맨 뒤로" }));
    expect(actions).toEqual([
      { type: "reorder-items", ids: ["middle"], direction: "front" },
      { type: "reorder-items", ids: ["middle"], direction: "back" },
    ]);

    fireEvent.change(screen.getByRole("searchbox", { name: "레이어 이름, 텍스트, 그룹 검색" }), {
      target: { value: "인물" },
    });
    expect(
      (screen.getByRole("button", { name: "인물 선화 레이어 끌어 순서 변경" }) as HTMLButtonElement)
        .disabled
    ).toBe(true);
    expect(
      (screen.getByRole("button", { name: "선택 1개 맨 앞으로" }) as HTMLButtonElement).disabled
    ).toBe(true);
  });

  it("keeps the list still while dragging an unselected layer and selects it only after it lands", () => {
    // 끌기 시작에 선택을 바꾸면 선택 행·일괄 막대가 커져 목록이 포인터 아래에서 밀려났다(감사 B4).
    const onSelectionChange = vi.fn();
    const actions = renderNavigator(["front"], { onSelectionChange });
    const transfer = dataTransfer();
    fireEvent.dragStart(screen.getByRole("button", { name: "배경 채색 레이어 끌어 순서 변경" }), { dataTransfer: transfer });
    expect(onSelectionChange).not.toHaveBeenCalled();
    const target = layerRow(/주인공 대사/);
    vi.spyOn(target, "getBoundingClientRect").mockReturnValue(ROW_RECT);
    dragOverAt(target, transfer, 105);
    fireEvent.drop(target, { dataTransfer: transfer, clientY: 105 });
    expect(actions).toContainEqual({ type: "drop-items", ids: ["back"], targetId: "front", side: "front", mode: "units" });
    expect(onSelectionChange).toHaveBeenCalledWith(["back"]);
    expect(liveAnnouncement()).toContain("배경 채색의 레이어 순서를 변경했어요.");
  });

  it("펜을 든 채 끌면 차례만 바꾸고 선택과 도구를 건드리지 않는다", () => {
    const onSelectionChange = vi.fn();
    const actions = renderNavigator([], { onSelectionChange, drawingToolActive: true });
    const transfer = dataTransfer();
    fireEvent.dragStart(screen.getByRole("button", { name: "배경 채색 레이어 끌어 순서 변경" }), { dataTransfer: transfer });
    const target = layerRow(/주인공 대사/);
    vi.spyOn(target, "getBoundingClientRect").mockReturnValue(ROW_RECT);
    dragOverAt(target, transfer, 105);
    fireEvent.drop(target, { dataTransfer: transfer, clientY: 105 });
    expect(actions).toEqual([{ type: "drop-items", ids: ["back"], targetId: "front", side: "front", mode: "units" }]);
    expect(onSelectionChange).not.toHaveBeenCalled();
  });

  it("does not select anything when a drag is cancelled", () => {
    const onSelectionChange = vi.fn();
    renderNavigator(["front"], { onSelectionChange });
    const handle = screen.getByRole("button", { name: "배경 채색 레이어 끌어 순서 변경" });
    fireEvent.dragStart(handle, { dataTransfer: dataTransfer() });
    fireEvent.dragEnd(handle);
    expect(onSelectionChange).not.toHaveBeenCalled();
  });

  it("keeps keyboard reordering and reads the result aloud", () => {
    const actions = renderNavigator(["middle"]);
    fireEvent.keyDown(layerRow(/인물 선화/), { key: "ArrowUp", altKey: true });
    expect(actions).toEqual([{ type: "reorder-items", ids: ["middle"], direction: "forward" }]);
    expect(liveAnnouncement()).toMatch(/1개 레이어를 .+ 이동했어요/);
  });

  it("moves a layer up or down from its row menu through the same reorder path", () => {
    const actions = renderNavigator([]);
    fireEvent.click(screen.getByRole("button", { name: "주인공 대사 레이어 작업" }));
    const up = screen.getByRole("button", { name: "주인공 대사 위로 옮기기" }) as HTMLButtonElement;
    const down = screen.getByRole("button", { name: "주인공 대사 아래로 옮기기" }) as HTMLButtonElement;
    expect(up.disabled).toBe(true);
    expect(down.disabled).toBe(false);
    fireEvent.click(down);
    // 한 항목은 예전 '앞으로/뒤로'와 같은 move-item(reorderLayerItem) 의미를 쓴다.
    expect(actions).toEqual([{ type: "move-item", id: "front", direction: "down" }]);
    expect(liveAnnouncement()).toMatch(/1개 레이어를 .+ 이동했어요/);
    // 메뉴는 열린 채로 남아 한 번 더 누를 수 있다.
    expect(screen.getByRole("dialog", { name: "주인공 대사 레이어 작업" })).toBeTruthy();
  });

  function renderGrouped(selectedIds: string[]) {
    // 화면 순서(위→아래): 그룹 밖 대사, [그룹: 선화 · 밑색 · 채색], 그룹 아래 배경
    const group = createLayerGroup("character", "캐릭터");
    const items: StudioLayerNavigatorItem[] = [
      { id: "bg", type: "image", label: "그룹 아래 배경", zIndex: 0 },
      { id: "color", type: "image", label: "그룹 채색", zIndex: 1, groupId: group.id },
      { id: "flat", type: "image", label: "그룹 밑색", zIndex: 2, groupId: group.id },
      { id: "ink", type: "draw", label: "그룹 선화", zIndex: 3, groupId: group.id },
      { id: "talk", type: "bubble", label: "그룹 밖 대사", zIndex: 4 },
    ];
    const actions: StudioLayerNavigatorAction[] = [];
    render(
      <StudioLayerNavigator
        items={items}
        groups={[group]}
        selectedIds={selectedIds}
        pageKey="menu-group-move"
        localHiddenIds={new Set()}
        onToggleLocalHidden={() => {}}
        onSelectionChange={() => {}}
        onAction={(action) => actions.push(action)}
      />
    );
    return actions;
  }

  it("moves a group child one step inside its group from the row menu", () => {
    const actions = renderGrouped(["flat"]);
    fireEvent.click(screen.getByRole("button", { name: "그룹 밑색 레이어 작업" }));
    fireEvent.click(screen.getByRole("button", { name: "그룹 밑색 위로 옮기기" }));
    expect(actions).toEqual([{ type: "move-item", id: "flat", direction: "up" }]);
    expect(liveAnnouncement()).toMatch(/1개 레이어를 .+ 이동했어요/);
  });

  it("disables the menu move at the edge of a group and says why", () => {
    renderGrouped(["ink"]);
    fireEvent.click(screen.getByRole("button", { name: "그룹 선화 레이어 작업" }));
    const up = screen.getByRole("button", { name: "그룹 선화 위로 옮기기" }) as HTMLButtonElement;
    expect(up.disabled).toBe(true);
    expect(up.title).toBe("이미 그룹 맨 위예요");
    expect((screen.getByRole("button", { name: "그룹 선화 아래로 옮기기" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("lets an ungrouped layer below a group move up past the whole group", () => {
    const actions = renderGrouped([]);
    fireEvent.click(screen.getByRole("button", { name: "그룹 아래 배경 레이어 작업" }));
    const up = screen.getByRole("button", { name: "그룹 아래 배경 위로 옮기기" }) as HTMLButtonElement;
    const down = screen.getByRole("button", { name: "그룹 아래 배경 아래로 옮기기" }) as HTMLButtonElement;
    expect(up.disabled).toBe(false);
    expect(down.disabled).toBe(true);
    expect(down.title).toBe("이미 맨 아래예요");
    fireEvent.click(up);
    expect(actions).toEqual([{ type: "move-item", id: "bg", direction: "up" }]);
  });

  it("turns the menu move off when the whole selected group cannot move, instead of claiming it moved", () => {
    // 세 자식을 모두 고르면 선택 단위(그룹 블록)로 움직인다. 그룹이 대사 바로 아래라 위로는 한 칸 갈 수 있고,
    // 대사까지 고르면 맨 위라 더는 못 간다.
    const actions = renderGrouped(["ink", "flat", "color", "talk"]);
    fireEvent.click(screen.getByRole("button", { name: "그룹 밑색 레이어 작업" }));
    const up = screen.getByRole("button", { name: "그룹 밑색 위로 옮기기" }) as HTMLButtonElement;
    expect(up.disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "그룹 밑색 아래로 옮기기" }));
    expect(actions).toEqual([{ type: "reorder-items", ids: ["ink", "flat", "color", "talk"], direction: "backward" }]);
  });

  it("does not announce a move when keyboard reordering cannot change the order", () => {
    const actions = renderNavigator(["front"]);
    fireEvent.keyDown(layerRow(/주인공 대사/), { key: "ArrowUp", altKey: true });
    // 키보드 경로의 액션 계약은 그대로(문서 쪽에서 아무 일도 일어나지 않음), 낭독만 사실대로.
    expect(actions).toEqual([{ type: "reorder-items", ids: ["front"], direction: "forward" }]);
    expect(liveAnnouncement()).toContain("이미 맨 위예요");
    expect(liveAnnouncement()).not.toMatch(/이동했어요/);
  });

  it("lifts a row after a 350ms press and reorders where the finger lets go", () => {
    vi.useFakeTimers();
    const actions = renderNavigator(["front"]);
    const source = layerRow(/배경 채색/);
    const target = layerRow(/주인공 대사/);
    vi.spyOn(target, "getBoundingClientRect").mockReturnValue(ROW_RECT);
    const point = (clientY: number) => [{ identifier: 1, clientX: 20, clientY }];
    fireEvent.touchStart(source, { touches: point(220), changedTouches: point(220) });
    act(() => { vi.advanceTimersByTime(360); });
    expect(source.getAttribute("data-studio-layer-touch-lifted")).toBe("true");
    const elementFromPoint = vi.fn(() => target);
    Object.defineProperty(document, "elementFromPoint", { configurable: true, value: elementFromPoint });
    fireEvent.touchMove(source, { touches: point(105), changedTouches: point(105) });
    expect(target.getAttribute("data-studio-layer-drop-side")).toBe("front");
    fireEvent.touchEnd(source, { touches: [], changedTouches: point(105) });
    expect(actions).toContainEqual({ type: "drop-items", ids: ["back"], targetId: "front", side: "front", mode: "units" });
    expect(source.getAttribute("data-studio-layer-touch-lifted")).toBeNull();
  });

  it("hands a quick vertical move to scrolling instead of lifting the row", () => {
    vi.useFakeTimers();
    const actions = renderNavigator(["front"]);
    const source = layerRow(/배경 채색/);
    const point = (clientY: number) => [{ identifier: 1, clientX: 20, clientY }];
    fireEvent.touchStart(source, { touches: point(220), changedTouches: point(220) });
    fireEvent.touchMove(source, { touches: point(205), changedTouches: point(205) });
    act(() => { vi.advanceTimersByTime(400); });
    expect(source.getAttribute("data-studio-layer-touch-lifted")).toBeNull();
    fireEvent.touchEnd(source, { touches: [], changedTouches: point(205) });
    expect(actions).toEqual([]);
  });
});
