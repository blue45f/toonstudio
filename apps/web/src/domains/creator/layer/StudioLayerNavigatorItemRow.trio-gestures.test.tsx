// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioLayerNavigatorItemRow } from "./StudioLayerNavigatorItemRow";
import type { StudioLayerNavigatorItem } from "./studio-layer-navigator";
import type { LayerNavigatorRowHandlers } from "./StudioLayerNavigatorItemRow";

const BASE_ITEM: StudioLayerNavigatorItem = {
  id: "ink-layer",
  type: "draw",
  label: "펜선 레이어",
  zIndex: 2,
  opacity: 0.8,
  clipBelow: false,
  alphaLocked: false,
  fillReference: false,
};

function makeHandlers(overrides: Partial<LayerNavigatorRowHandlers> = {}): LayerNavigatorRowHandlers {
  return {
    onRowFocus: vi.fn(),
    onRowKeyDown: vi.fn(),
    onRowClick: vi.fn(),
    onRowDoubleClick: vi.fn(),
    onToggleItemHidden: vi.fn(),
    onToggleItemLocked: vi.fn(),
    onSetItemOpacity: vi.fn(),
    onPreviewItemOpacity: vi.fn(),
    onOpenItemActionMenu: vi.fn(),
    onToggleItemClipBelow: vi.fn(),
    onToggleItemAlphaLock: vi.fn(),
    onToggleItemReference: vi.fn(),
    onToggleItemMultiSelect: vi.fn(),
    onPinchMergeItem: vi.fn(),
    registerRowRef: vi.fn(),
    ...overrides,
  };
}

function renderItemRow(
  handlers: LayerNavigatorRowHandlers,
  item: StudioLayerNavigatorItem = BASE_ITEM,
  extra: { canClipBelow?: boolean; effectivelyLocked?: boolean; current?: boolean; selected?: boolean } = {},
) {
  return render(
    <ul role="tree">
      <StudioLayerNavigatorItemRow
        item={item}
        rowKey={`item:${item.id}`}
        level={1}
        kind="draw"
        groupName={null}
        effectivelyHidden={false}
        locallyHidden={false}
        effectivelyLocked={extra.effectivelyLocked ?? false}
        statusLabel=""
        selected={extra.selected ?? false}
        current={extra.current ?? true}
        selectionCount={1}
        tabStop
        renameInput={null}
        mobileMultiSelect={false}
        readOnly={false}
        hiddenByGroup={false}
        lockedByGroup={false}
        actionOpen={false}
        actionPopoverId="popover"
        stableHandlers={handlers}
        canClipBelow={extra.canClipBelow}
      />
    </ul>,
  );
}

describe("StudioLayerNavigatorItemRow T9 Layer Trio & Touch Gestures", () => {
  afterEach(cleanup);

  it("toggles Clipping Mask, Alpha Lock, and Reference via trio controls and blocks clipping on bottom layer", () => {
    const handlers = makeHandlers();
    const { rerender } = renderItemRow(handlers, { ...BASE_ITEM, type: "image" });

    fireEvent.click(screen.getByRole("button", { name: /펜선 레이어.*클리핑 마스크/ }));
    expect(handlers.onToggleItemClipBelow).toHaveBeenCalledWith("ink-layer", true);

    fireEvent.click(screen.getByRole("button", { name: /펜선 레이어.*알파 잠금/ }));
    expect(handlers.onToggleItemAlphaLock).toHaveBeenCalledWith("ink-layer", true);

    fireEvent.click(screen.getByRole("button", { name: /펜선 레이어.*참조 레이어/ }));
    expect(handlers.onToggleItemReference).toHaveBeenCalledWith("ink-layer", true);

    // Bottom layer (zIndex=0, canClipBelow=false) disables clipping mask
    rerender(
      <ul role="tree">
        <StudioLayerNavigatorItemRow
          item={{ ...BASE_ITEM, zIndex: 0 }}
          rowKey="item:ink-layer"
          level={1}
          kind="draw"
          groupName={null}
          effectivelyHidden={false}
          locallyHidden={false}
          effectivelyLocked={false}
          statusLabel=""
          selected={false}
          current
          selectionCount={1}
          tabStop
          renameInput={null}
          mobileMultiSelect={false}
          readOnly={false}
          hiddenByGroup={false}
          lockedByGroup={false}
          actionOpen={false}
          actionPopoverId="popover"
          stableHandlers={handlers}
          canClipBelow={false}
        />
      </ul>,
    );
    expect(
      (screen.getByRole("button", { name: /펜선 레이어.*클리핑 마스크/ }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it("컷에는 클리핑을 새로 걸 수 없고 까닭을 알리지만, 걸려 있으면 어디에 있든 풀 수 있다", () => {
    const handlers = makeHandlers();
    const button = () => screen.getByRole<HTMLButtonElement>("button", { name: /펜선 레이어.*클리핑 마스크/ });
    const { unmount } = renderItemRow(handlers, { ...BASE_ITEM, type: "frame" });
    expect(button().disabled).toBe(true);
    expect(button().title).toContain("컷은 다른 레이어를 담는 틀");
    unmount();
    for (const canClipBelow of [true, false]) {
      const { unmount: close } = renderItemRow(handlers, { ...BASE_ITEM, type: "frame", clipBelow: true }, { canClipBelow });
      expect(button().getAttribute("aria-pressed")).toBe("true");
      fireEvent.click(button());
      expect(handlers.onToggleItemClipBelow).toHaveBeenLastCalledWith("ink-layer", false);
      close();
    }
    expect(handlers.onToggleItemClipBelow).toHaveBeenCalledTimes(2);
  });

  it.each(["draw", "text", "bubble", "sticker", "frame", "focusLines", "speedLines", "adjustment"] as const)(
    "%s 레이어에는 칠한 픽셀이 없으므로 알파 잠금과 참조를 켤 수 없고 까닭을 알린다", (type) => {
      const handlers = makeHandlers();
      renderItemRow(handlers, { ...BASE_ITEM, type });
      for (const name of [/펜선 레이어.*알파 잠금/, /펜선 레이어.*참조 레이어/]) {
        const button = screen.getByRole<HTMLButtonElement>("button", { name });
        expect(button.disabled).toBe(true);
        expect(button.title).toContain("이미지 레이어");
        fireEvent.click(button);
      }
      expect(handlers.onToggleItemAlphaLock).not.toHaveBeenCalled();
      expect(handlers.onToggleItemReference).not.toHaveBeenCalled();
    });

  it("가져온 글자 레이어에 이미 걸린 알파 잠금은 풀 수 있다", () => {
    const handlers = makeHandlers();
    renderItemRow(handlers, { ...BASE_ITEM, type: "text", alphaLocked: true });
    fireEvent.click(screen.getByRole("button", { name: /펜선 레이어.*알파 잠금/ }));
    expect(handlers.onToggleItemAlphaLock).toHaveBeenCalledWith("ink-layer", false);
  });

  it("handles left-swipe lock, right-swipe multi-select, 2-finger opacity slide, and pinch merge gestures", () => {
    const handlers = makeHandlers();
    renderItemRow(handlers);
    const row = screen.getByRole("treeitem");

    // Left swipe -> lock toggle
    fireEvent.touchStart(row, { touches: [{ identifier: 1, clientX: 200, clientY: 40 }] });
    fireEvent.touchEnd(row, {
      touches: [],
      changedTouches: [{ identifier: 1, clientX: 120, clientY: 42 }],
    });
    expect(handlers.onToggleItemLocked).toHaveBeenCalledWith("ink-layer", true);

    // Right swipe -> multi-select toggle
    fireEvent.touchStart(row, { touches: [{ identifier: 2, clientX: 100, clientY: 40 }] });
    fireEvent.touchEnd(row, {
      touches: [],
      changedTouches: [{ identifier: 2, clientX: 180, clientY: 44 }],
    });
    expect(handlers.onToggleItemMultiSelect).toHaveBeenCalledWith("ink-layer");

    // 2-finger horizontal slide -> live opacity preview + commit
    fireEvent.touchStart(row, {
      touches: [
        { identifier: 3, clientX: 100, clientY: 30 },
        { identifier: 4, clientX: 100, clientY: 70 },
      ],
    });
    fireEvent.touchMove(row, {
      touches: [
        { identifier: 3, clientX: 60, clientY: 30 },
        { identifier: 4, clientX: 60, clientY: 70 },
      ],
    });
    expect(handlers.onPreviewItemOpacity).toHaveBeenCalledWith("ink-layer", 0.6);
    fireEvent.touchEnd(row, {
      touches: [],
      changedTouches: [{ identifier: 3, clientX: 60, clientY: 30 }],
    });
    expect(handlers.onSetItemOpacity).toHaveBeenCalledWith("ink-layer", 0.6);

    // 2-finger pinch inward -> pinch merge
    fireEvent.touchStart(row, {
      touches: [
        { identifier: 5, clientX: 100, clientY: 20 },
        { identifier: 6, clientX: 100, clientY: 120 },
      ],
    });
    fireEvent.touchMove(row, {
      touches: [
        { identifier: 5, clientX: 100, clientY: 55 },
        { identifier: 6, clientX: 100, clientY: 85 },
      ],
    });
    expect(handlers.onPinchMergeItem).toHaveBeenCalledWith("ink-layer");
  });

  it("separates layer trio controls into a 2nd-row bar so primary mobile actions never overflow", () => {
    const handlers = makeHandlers();
    renderItemRow(handlers, BASE_ITEM, { current: true, selected: false });

    const row = screen.getByRole("treeitem");
    const primaryRow = row.querySelector<HTMLElement>('[data-studio-layer-row-primary="true"]');
    const trioBar = row.querySelector<HTMLElement>('[data-studio-layer-trio-bar="true"]');
    expect(primaryRow).not.toBeNull();
    expect(trioBar).not.toBeNull();

    // Primary row exclusively owns the 4 core actions and never inlines trio controls.
    expect(
      [...primaryRow!.querySelectorAll("[data-studio-layer-row-action]")].map((el) =>
        el.getAttribute("data-studio-layer-row-action"),
      ),
    ).toEqual(["visibility", "lock", "opacity", "menu"]);
    expect(primaryRow!.querySelector('[data-studio-layer-trio-controls="true"]')).toBeNull();

    // 2nd-row bar hosts trio controls with flex-wrap, 44px coarse targets, and clear Korean labels.
    expect(trioBar!.className).toContain("flex-wrap");
    const trioButtons = [...trioBar!.querySelectorAll<HTMLButtonElement>("[data-studio-layer-trio-action]")];
    expect(trioButtons.map((btn) => btn.getAttribute("data-studio-layer-trio-action"))).toEqual([
      "clippingMask",
      "alphaLock",
      "reference",
    ]);
    expect(trioButtons.map((btn) => btn.textContent?.trim())).toEqual(["클리핑", "알파 잠금", "참조"]);
    for (const btn of trioButtons) {
      expect(btn.tabIndex).toBe(-1);
      expect(btn.className).toContain("max-lg:min-h-11");
      expect(btn.className).toContain("pointer-coarse:min-h-11");
    }
  });

  it("collapses the 2nd-row trio bar on unselected rows to keep mobile lists uncluttered", () => {
    const handlers = makeHandlers();
    renderItemRow(handlers, BASE_ITEM, { current: false, selected: false });

    const row = screen.getByRole("treeitem");
    expect(row.querySelector('[data-studio-layer-trio-bar="true"]')).toBeNull();
    expect(row.querySelector('[data-studio-layer-trio-controls="true"]')).toBeNull();
    expect(row.querySelectorAll("[data-layer-row-control]")).toHaveLength(5);
  });
});
