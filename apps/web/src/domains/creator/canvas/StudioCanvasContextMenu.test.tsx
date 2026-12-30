// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { STUDIO_Z } from "../workspace/z-index";

import {
  StudioCanvasContextMenu,
  type StudioCanvasContextMenuProps,
} from "./StudioCanvasContextMenu";

afterEach(cleanup);

function createProps(
  overrides: Partial<StudioCanvasContextMenuProps> = {}
): StudioCanvasContextMenuProps {
  return {
    open: true,
    x: 120,
    y: 240,
    hasElement: true,
    locked: false,
    onPreloadBackground3d: vi.fn(),
    onSaveAsEmeres: vi.fn(),
    onDuplicate: vi.fn(),
    onReorder: vi.fn(),
    onToggleLock: vi.fn(),
    onDelete: vi.fn(),
    onSelectPen: vi.fn(),
    onAddSpeechBubble: vi.fn(),
    onAddText: vi.fn(),
    onAddPage: vi.fn(),
    onEnableQuickShape: vi.fn(),
    onClose: vi.fn(),
    ...overrides,
  };
}

describe("여기 겹친 레이어", () => {
  const layersHere = [
    { elementId: "said", name: "말풍선 1", kind: "bubble" as const, locked: false, selected: true },
    { elementId: "ink", name: "선화", kind: "group" as const, locked: true, selected: false },
  ];

  it("겹친 레이어를 위에서부터 보여 주고, 누르면 그 레이어를 고른 다음 메뉴를 닫는다", () => {
    const order: string[] = [];
    render(<StudioCanvasContextMenu {...createProps({ layersHere, onPickLayer: (id) => order.push(id), onClose: () => order.push("닫음") })} />);
    const rows = screen.getAllByRole("menuitemradio");
    expect(rows.map((row) => [row.textContent, row.getAttribute("aria-checked")])).toEqual([["말풍선 1", "true"], ["선화", "false"]]);
    expect(rows[1]!.querySelector("[aria-label='잠김']")).not.toBeNull();
    fireEvent.click(rows[1]!);
    expect(order).toEqual(["ink", "닫음"]);
  });

  it("하나뿐이면 나오지 않는다", () => {
    render(<StudioCanvasContextMenu {...createProps({ layersHere: layersHere.slice(0, 1), onPickLayer: vi.fn() })} />);
    expect(screen.queryByRole("group", { name: "여기 겹친 레이어" })).toBeNull();
  });
});

describe("StudioCanvasContextMenu", () => {
  it("키보드로 메뉴를 이동하고 닫으면 원래 캔버스로 포커스가 돌아간다", () => {
    const canvas = document.createElement("button");
    document.body.append(canvas);
    canvas.focus();
    const props = createProps();
    const mounted = render(<StudioCanvasContextMenu {...props} />);
    const items = screen.getAllByRole("menuitem");
    expect(document.activeElement).toBe(items[0]);
    fireEvent.keyDown(items[0]!, { key: "End" });
    expect(document.activeElement).toBe(items.at(-1));
    fireEvent.keyDown(items.at(-1)!, { key: "ArrowDown" });
    expect(document.activeElement).toBe(items[0]);
    fireEvent.keyDown(items[0]!, { key: "Escape" });
    expect(props.onClose).toHaveBeenCalledOnce();
    mounted.unmount();
    expect(document.activeElement).toBe(canvas);
    canvas.remove();
  });

  it("페이지에 배치한 같은 캐릭터의 컷을 갱신한 다음 메뉴를 닫는다", () => {
    const order: string[] = [];
    const props = createProps({ onRefreshLinkedCuts: () => order.push("refresh"), onClose: () => order.push("close") });
    render(<StudioCanvasContextMenu {...props} />);
    fireEvent.click(screen.getByRole("menuitem", { name: /이 페이지의 같은 캐릭터 컷 갱신|Refresh this character/ }));
    expect(order).toEqual(["refresh", "close"]);
  });

  it("전체 컷 갱신 다음에 키보드로 머리만 갱신할 수 있고 선택한 범위를 전달한다", () => {
    const order: string[] = [];
    const props = createProps({ onRefreshLinkedCuts: scope => order.push(scope ?? "appearance"), onClose: () => order.push("close") });
    render(<StudioCanvasContextMenu {...props} />);
    const all = screen.getByRole("menuitem", { name: /같은 캐릭터 컷 갱신|Refresh this character/ });
    const hair = screen.getByRole("menuitem", { name: /머리 모양·색만 갱신|hair style and color/ });
    all.focus();
    fireEvent.keyDown(all, { key: "ArrowDown" });
    expect(document.activeElement).toBe(hair);
    fireEvent.click(hair);
    expect(order).toEqual(["hair", "close"]);
  });

  it("키보드로 머리 다음 의상을 선택해도 옷과 신발만 갱신한 후 닫는다", () => {
    const order: string[] = [];
    const props = createProps({ onRefreshLinkedCuts: scope => order.push(scope ?? "appearance"), onClose: () => order.push("close") });
    render(<StudioCanvasContextMenu {...props} />);
    const hair = screen.getByRole("menuitem", { name: /머리 모양·색만 갱신|hair style and color/ });
    const outfit = screen.getByRole("menuitem", { name: /의상·신발만 갱신|outfit and shoes/ });
    hair.focus();
    fireEvent.keyDown(hair, { key: "ArrowDown" });
    expect(document.activeElement).toBe(outfit);
    fireEvent.click(outfit);
    expect(order).toEqual(["outfit", "close"]);
  });

  it("renders nothing while closed", () => {
    render(<StudioCanvasContextMenu {...createProps({ open: false })} />);
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("runs element commands before closing the menu", () => {
    const order: string[] = [];
    const props = createProps({
      onDuplicate: vi.fn(() => order.push("duplicate")),
      onClose: vi.fn(() => order.push("close")),
    });

    render(<StudioCanvasContextMenu {...props} />);
    fireEvent.click(screen.getByRole("menuitem", { name: "복제하기 (⌘J)" }));

    expect(order).toEqual(["duplicate", "close"]);
  });

  it("does not generically close the menu when saving to Emeres", () => {
    const props = createProps();

    render(<StudioCanvasContextMenu {...props} />);
    fireEvent.click(screen.getByRole("menuitem", { name: "내 틀 보관함에 저장(이메레스)" }));

    expect(props.onSaveAsEmeres).toHaveBeenCalledOnce();
    expect(props.onClose).not.toHaveBeenCalled();
  });

  it("preloads and opens the optional 3D editors through semantic callbacks", () => {
    const order: string[] = [];
    const props = createProps({
      onEditVrm: vi.fn(() => order.push("vrm")),
      onEditBackground3d: vi.fn(() => order.push("background")),
      onClose: vi.fn(() => order.push("close")),
    });

    render(<StudioCanvasContextMenu {...props} />);
    fireEvent.click(screen.getByRole("menuitem", { name: "3D 캐릭터 편집" }));
    expect(order).toEqual(["vrm", "close"]);

    order.length = 0;
    const backgroundButton = screen.getByRole("menuitem", { name: "3D 배경 편집" });
    fireEvent.pointerEnter(backgroundButton);
    fireEvent.pointerDown(backgroundButton);
    fireEvent.focus(backgroundButton);
    fireEvent.click(backgroundButton);

    expect(props.onPreloadBackground3d).toHaveBeenCalledTimes(3);
    expect(order).toEqual(["background", "close"]);
  });

  it("preserves layer ordering directions and lock wording", () => {
    const props = createProps({ locked: true });

    render(<StudioCanvasContextMenu {...props} />);
    fireEvent.click(screen.getByRole("menuitem", { name: "맨 앞으로" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "한 단계 앞으로" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "한 단계 뒤로" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "맨 뒤로" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "잠금 해제" }));

    expect(props.onReorder).toHaveBeenNthCalledWith(1, "front");
    expect(props.onReorder).toHaveBeenNthCalledWith(2, "forward");
    expect(props.onReorder).toHaveBeenNthCalledWith(3, "backward");
    expect(props.onReorder).toHaveBeenNthCalledWith(4, "back");
    expect(props.onToggleLock).toHaveBeenCalledOnce();
    expect(props.onClose).toHaveBeenCalledTimes(5);
  });

  it("routes blank-canvas commands without owning editor state", () => {
    const props = createProps({ hasElement: false });

    render(<StudioCanvasContextMenu {...props} />);
    fireEvent.click(screen.getByRole("menuitem", { name: "펜으로 그리기" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "말풍선 추가" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "텍스트 추가" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "새 페이지 추가" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "스마트 도형 켜기" }));

    expect(props.onSelectPen).toHaveBeenCalledOnce();
    expect(props.onAddSpeechBubble).toHaveBeenCalledOnce();
    expect(props.onAddText).toHaveBeenCalledOnce();
    expect(props.onAddPage).toHaveBeenCalledOnce();
    expect(props.onEnableQuickShape).toHaveBeenCalledOnce();
    expect(props.onClose).toHaveBeenCalledTimes(5);
  });

  it("positions the menu and stops the global outside-click bubble", () => {
    const parentClick = vi.fn();
    render(<StudioCanvasContextMenu {...createProps()} />);
    document.body.addEventListener("click", parentClick);
    const menu = screen.getByRole("menu", {name: "캔버스 작업"});
    expect(menu.parentElement).toBe(document.body);
    expect(menu.style.zIndex).toBe(String(STUDIO_Z.toolPopover));

    expect(menu?.style.top).toBe("240px");
    expect(menu?.style.left).toBe("120px");
    fireEvent.click(menu);
    expect(parentClick).not.toHaveBeenCalled();
    document.body.removeEventListener("click", parentClick);
  });

  it("전체화면 원고에서는 메뉴를 그 화면에 포털한다", () => {
    const root = document.body.appendChild(document.createElement("main"));
    const original = Object.getOwnPropertyDescriptor(document, "fullscreenElement");
    Object.defineProperty(document, "fullscreenElement", {configurable: true, value: root});
    try {
      render(<StudioCanvasContextMenu {...createProps()} />);
      expect(screen.getByRole("menu").parentElement).toBe(root);
    } finally {
      cleanup();
      if (original) Object.defineProperty(document, "fullscreenElement", original);
      else Reflect.deleteProperty(document, "fullscreenElement");
      root.remove();
    }
  });

  it("renders quick canvas control strip when undo/redo/flip/zoom callbacks are provided", () => {
    const onUndo = vi.fn();
    const onRedo = vi.fn();
    const onFlipHorizontal = vi.fn();
    const onZoomReset = vi.fn();
    const onClose = vi.fn();
    render(
      <StudioCanvasContextMenu
        {...createProps({
          onUndo,
          onRedo,
          onFlipHorizontal,
          onZoomReset,
          onClose,
        })}
      />
    );

    expect(screen.getByTestId("canvas-context-quick-strip")).toBeTruthy();
    fireEvent.click(screen.getByRole("menuitem", { name: "실행 취소 (⌘Z)" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "다시 실행 (⇧⌘Z)" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "캔버스 좌우 반전(보기만 바뀜)" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "보기 배율 초기화" }));

    expect(onUndo).toHaveBeenCalledOnce();
    expect(onRedo).toHaveBeenCalledOnce();
    expect(onFlipHorizontal).toHaveBeenCalledOnce();
    expect(onZoomReset).toHaveBeenCalledOnce();
    expect(onClose).toHaveBeenCalledTimes(4);
  });
});

