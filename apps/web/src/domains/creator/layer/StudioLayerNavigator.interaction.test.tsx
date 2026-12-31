// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createLayerGroup } from "./layers";
import { resolveNextArtistLayerName } from "./studio-drawing-layer-name";
import { publishStudioShortcuts } from "../shortcuts/studio-command-shortcut";
import { activateStudioModalSheet } from "../workspace/useStudioModalSheet";

import {
  StudioLayerNavigator,
  type StudioLayerNavigatorAction,
} from "./StudioLayerNavigator";

import type { StudioLayerNavigatorItem } from "./studio-layer-navigator";

const ITEMS: StudioLayerNavigatorItem[] = [
  { id: "back", type: "image", label: "배경 채색", zIndex: 0 },
  { id: "middle", type: "draw", label: "인물 선화", zIndex: 1, locked: true },
  { id: "front", type: "bubble", label: "주인공 대사", zIndex: 2, hidden: true },
];

function Harness({ initial = [] }: { initial?: readonly string[] }) {
  const [selectedIds, setSelectedIds] = useState<readonly string[]>(initial);
  return (
    <StudioLayerNavigator
      items={ITEMS}
      groups={[]}
      selectedIds={selectedIds}
      pageKey="page-1"
      localHiddenIds={new Set()}
      onToggleLocalHidden={() => {}}
      onSelectionChange={setSelectedIds}
      onAction={() => {}}
    />
  );
}

function row(name: RegExp): HTMLElement {
  return screen.getByRole("treeitem", { name });
}

afterEach(cleanup);

describe("StudioLayerNavigator selection interaction", () => {
  it("compacts only idle layer statistics while leaving result status accessible", () => {
    const { container } = render(<Harness />);
    const stats = () => container.querySelector("[data-studio-layer-list-stats]");
    expect(stats()?.getAttribute("data-studio-layer-list-stats")).toBe("idle");
    expect(screen.getByText("결과 3")?.getAttribute("role")).toBe("status");
    const search = screen.getByRole("searchbox", { name: /레이어 이름/u });
    fireEvent.change(search, { target: { value: "인물" } });
    expect(stats()?.getAttribute("data-studio-layer-list-stats")).toBe("active");
    expect(screen.getByText("결과 1").getAttribute("role")).toBe("status");
    fireEvent.change(search, { target: { value: "" } });
    const select = screen.getByRole("button", { name: "다중 선택" });
    fireEvent.click(select);
    expect(stats()?.getAttribute("data-studio-layer-list-stats")).toBe("active");
    fireEvent.click(select);
    expect(stats()?.getAttribute("data-studio-layer-list-stats")).toBe("idle");
    fireEvent.click(screen.getByRole("button", { name: "필터" }));
    expect(stats()?.getAttribute("data-studio-layer-list-stats")).toBe("active");
  });

  it("closes only the layer action popover on the first Escape inside a mobile sheet", () => {
    const dismissSheet = vi.fn();
    const { container } = render(
      <div data-testid="root">
        <aside role="dialog" aria-modal="true" aria-label="작업 패널" tabIndex={-1}>
          <Harness />
        </aside>
      </div>,
    );
    const sheet = screen.getByRole("dialog", { name: "작업 패널" });
    const deactivate = activateStudioModalSheet({
      dialog: sheet, document, root: container, onDismiss: dismissSheet,
    });
    try {
      fireEvent.click(container.querySelector('[data-studio-layer-row-action="menu"]')!);
      const popover = screen.getByRole("dialog", { name: /주인공 대사 레이어 작업/u });
      // jsdom has no layout; expose the already-visible popover before its RAF focus transfer.
      const rectangles = vi.spyOn(popover, "getClientRects").mockReturnValue({ length: 1 } as DOMRectList);
      fireEvent.keyDown(container.querySelector('[data-studio-layer-row-action="menu"]')!, { key: "Escape" });
      rectangles.mockRestore();
      expect(screen.queryByRole("dialog", { name: /주인공 대사 레이어 작업/u })).toBeNull();
      expect(dismissSheet).not.toHaveBeenCalled();
      fireEvent.keyDown(sheet, { key: "Escape" });
      expect(dismissSheet).toHaveBeenCalledOnce();
    } finally {
      deactivate();
    }
  });

  it("routes standard group shortcuts from the shortcut-bounded layer tree", () => {
    const actions: StudioLayerNavigatorAction[] = [];
    render(
      <StudioLayerNavigator
        items={ITEMS}
        groups={[]}
        selectedIds={["middle", "front"]}
        pageKey="page-shortcuts"
        localHiddenIds={new Set()}
        onToggleLocalHidden={() => {}}
        onSelectionChange={() => {}}
        onAction={(action) => actions.push(action)}
      />
    );

    const target = row(/주인공 대사/);
    fireEvent.keyDown(target, {
      key: "g",
      code: "KeyG",
      ctrlKey: true,
    });
    fireEvent.keyDown(target, {
      key: "G",
      code: "KeyG",
      metaKey: true,
      shiftKey: true,
    });

    expect(actions).toEqual([
      { type: "group-selection" },
      { type: "ungroup-selection" },
    ]);
  });

  it("묶기 키를 옮기면 처음 키로는 묶지 않는다", () => {
    const actions: StudioLayerNavigatorAction[] = [];
    const unpublish = publishStudioShortcuts({ "group-layers": "Alt+G" });
    try {
      render(
        <StudioLayerNavigator
          items={ITEMS}
          groups={[]}
          selectedIds={["middle", "front"]}
          pageKey="page-moved-shortcut"
          localHiddenIds={new Set()}
          onToggleLocalHidden={() => {}}
          onSelectionChange={() => {}}
          onAction={(action) => actions.push(action)}
        />
      );
      const target = row(/주인공 대사/);
      fireEvent.keyDown(target, { key: "g", code: "KeyG", ctrlKey: true });
      expect(actions).toEqual([]);
      fireEvent.keyDown(target, { key: "G", code: "KeyG", metaKey: true, shiftKey: true });
      expect(actions).toEqual([{ type: "ungroup-selection" }]);
    } finally {
      unpublish();
    }
  });

  it("disables direct regrouping when the selection already contains grouped layers", () => {
    const group = createLayerGroup("existing", "기존 그룹");
    render(
      <StudioLayerNavigator
        items={[
          {
            id: "grouped",
            type: "draw",
            label: "그룹 선화",
            zIndex: 1,
            groupId: group.id,
          },
          { id: "loose", type: "image", label: "일반 채색", zIndex: 0 },
        ]}
        groups={[group]}
        selectedIds={["grouped", "loose"]}
        pageKey="page-regroup"
        localHiddenIds={new Set()}
        onToggleLocalHidden={() => {}}
        onSelectionChange={() => {}}
        onAction={() => {}}
      />
    );

    const create = screen.getByRole("button", {
      name: /새 레이어 그룹, 사용 불가/,
    });
    expect((create as HTMLButtonElement).disabled).toBe(true);
    expect(create.getAttribute("title")).toContain("먼저 그룹을 해제");
  });

  it.each([{ readOnly: true }, { groupingDisabled: true }])(
    "keeps grouping shortcuts inside the same capability gate as the buttons: %o",
    (capability) => {
      const onAction = vi.fn();
      render(
        <StudioLayerNavigator
          items={ITEMS} groups={[]} selectedIds={["middle", "front"]}
          pageKey="guarded-shortcuts" localHiddenIds={new Set()}
          onToggleLocalHidden={() => {}} onSelectionChange={() => {}}
          onAction={onAction} {...capability}
        />,
      );
      const target = row(/주인공 대사/);
      fireEvent.keyDown(target, { key: "g", code: "KeyG", ctrlKey: true });
      fireEvent.keyDown(target, { key: "G", code: "KeyG", metaKey: true, shiftKey: true });
      expect(onAction).not.toHaveBeenCalled();
      fireEvent.keyDown(target, { key: "ArrowDown" });
      expect(document.activeElement).toBe(row(/인물 선화/));
    },
  );

  it("selects a whole group from its row and exposes one-click group lock and collapse", () => {
    const initialGroup = createLayerGroup("character", "캐릭터");
    const groupedItems: StudioLayerNavigatorItem[] = [
      { id: "ink", type: "draw", label: "선화", zIndex: 1, groupId: initialGroup.id },
      { id: "color", type: "image", label: "채색", zIndex: 0, groupId: initialGroup.id },
    ];

    function GroupHarness() {
      const [selectedIds, setSelectedIds] = useState<readonly string[]>([]);
      const [groups, setGroups] = useState([initialGroup]);
      const handleAction = (action: StudioLayerNavigatorAction) => {
        if (action.type !== "set-group-flag") return;
        setGroups((current) =>
          current.map((group) =>
            group.id === action.groupId
              ? { ...group, [action.flag]: action.value }
              : group
          )
        );
      };
      return (
        <StudioLayerNavigator
          items={groupedItems}
          groups={groups}
          selectedIds={selectedIds}
          pageKey="page-group"
          localHiddenIds={new Set()}
          onToggleLocalHidden={() => {}}
          onSelectionChange={setSelectedIds}
          onAction={handleAction}
        />
      );
    }

    render(<GroupHarness />);

    fireEvent.click(row(/캐릭터, 그룹, 2개 레이어/));
    expect(row(/선화/).getAttribute("aria-selected")).toBe("true");
    expect(row(/채색/).getAttribute("aria-selected")).toBe("true");
    expect(row(/캐릭터, 그룹, 2개 레이어/).getAttribute("aria-selected")).toBe("true");

    fireEvent.click(screen.getByRole("button", { name: "캐릭터 그룹 잠금" }));
    expect(screen.getByRole("button", { name: "캐릭터 그룹 잠금 해제" }).getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(screen.getByRole("button", { name: "캐릭터 그룹 접기" }));
    expect(screen.queryByRole("treeitem", { name: /선화/ })).toBeNull();
    expect(screen.getByRole("button", { name: "캐릭터 그룹 펼치기" })).toBeTruthy();
  });

  it("keeps group rows as atomic units for modifier and mobile multi-selection", () => {
    const character = createLayerGroup("character", "캐릭터");
    const background = createLayerGroup("background", "배경");
    const groupedItems: StudioLayerNavigatorItem[] = [
      { id: "ink", type: "draw", label: "선화", zIndex: 3, groupId: character.id },
      { id: "color", type: "image", label: "채색", zIndex: 2, groupId: character.id },
      { id: "sky", type: "image", label: "하늘", zIndex: 1, groupId: background.id },
      { id: "ground", type: "image", label: "바닥", zIndex: 0, groupId: background.id },
    ];

    function GroupMultiHarness() {
      const [selectedIds, setSelectedIds] = useState<readonly string[]>([]);
      return (
        <StudioLayerNavigator
          items={groupedItems}
          groups={[character, background]}
          selectedIds={selectedIds}
          pageKey="page-group-multi"
          localHiddenIds={new Set()}
          onToggleLocalHidden={() => {}}
          onSelectionChange={setSelectedIds}
          onAction={() => {}}
        />
      );
    }

    render(<GroupMultiHarness />);
    const characterRow = row(/캐릭터, 그룹, 2개 레이어/);
    const backgroundRow = row(/배경, 그룹, 2개 레이어/);

    expect(characterRow.getAttribute("aria-keyshortcuts")).toContain("Control+G");
    expect(characterRow.getAttribute("aria-keyshortcuts")).toContain("Shift+Meta+G");

    fireEvent.click(characterRow);
    expect(row(/선화/).getAttribute("aria-selected")).toBe("true");
    expect(row(/채색/).getAttribute("aria-selected")).toBe("true");

    fireEvent.click(backgroundRow, { ctrlKey: true });
    expect(row(/선화/).getAttribute("aria-selected")).toBe("true");
    expect(row(/채색/).getAttribute("aria-selected")).toBe("true");
    expect(row(/하늘/).getAttribute("aria-selected")).toBe("true");
    expect(row(/바닥/).getAttribute("aria-selected")).toBe("true");

    fireEvent.click(characterRow, { shiftKey: true });
    expect(row(/선화/).getAttribute("aria-selected")).toBe("false");
    expect(row(/채색/).getAttribute("aria-selected")).toBe("false");
    expect(row(/하늘/).getAttribute("aria-selected")).toBe("true");
    expect(row(/바닥/).getAttribute("aria-selected")).toBe("true");

    fireEvent.click(screen.getByRole("button", { name: /다중 선택/ }));
    fireEvent.click(characterRow);
    expect(row(/선화/).getAttribute("aria-selected")).toBe("true");
    expect(row(/채색/).getAttribute("aria-selected")).toBe("true");
    expect(row(/하늘/).getAttribute("aria-selected")).toBe("true");
    expect(row(/바닥/).getAttribute("aria-selected")).toBe("true");
  });

  it("names how a folder is composed in its row and edits it from the group action popover", () => {
    const group = { ...createLayerGroup("shade", "그림자"), compositePath: [{ id: "folder", blendMode: "multiply", opacity: 0.6 }] };
    const onAction = vi.fn<(action: StudioLayerNavigatorAction) => void>();
    render(
      <StudioLayerNavigator
        items={[{ id: "shade-ink", type: "draw", label: "그림자 선", zIndex: 0, groupId: group.id }]}
        groups={[group]} selectedIds={[]} pageKey="page-composite"
        localHiddenIds={new Set()} onToggleLocalHidden={() => {}} onSelectionChange={() => {}} onAction={onAction}
      />,
    );
    expect(row(/그림자, 그룹.*폴더 합성 곱하기 · 60%/u)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "그림자 그룹 작업" }));
    fireEvent.change(screen.getByRole("combobox", { name: /폴더 혼합 모드/u }), { target: { value: "pass-through" } });
    expect(onAction).toHaveBeenCalledExactlyOnceWith({ type: "set-group-composite", groupId: "shade", folderId: "folder", change: null });
  });

  it("labels the group action toggle from its actual selection state", () => {
    const group = createLayerGroup("character-action", "캐릭터 작업");
    const groupedItems: StudioLayerNavigatorItem[] = [
      { id: "action-ink", type: "draw", label: "작업 선화", zIndex: 1, groupId: group.id },
      { id: "action-color", type: "image", label: "작업 채색", zIndex: 0, groupId: group.id },
    ];

    function GroupActionHarness() {
      const [selectedIds, setSelectedIds] = useState<readonly string[]>([]);
      return (
        <StudioLayerNavigator
          items={groupedItems}
          groups={[group]}
          selectedIds={selectedIds}
          pageKey="page-group-action"
          localHiddenIds={new Set()}
          onToggleLocalHidden={() => {}}
          onSelectionChange={setSelectedIds}
          onAction={() => {}}
        />
      );
    }

    render(<GroupActionHarness />);
    fireEvent.click(
      screen.getByRole("button", { name: "캐릭터 작업 그룹 작업" }),
    );

    const selectAll = screen.getByRole("button", {
      name: "캐릭터 작업 그룹 모두 선택",
    });
    expect(selectAll.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(selectAll);

    const clearGroupSelection = screen.getByRole("button", {
      name: "캐릭터 작업 그룹 선택 해제",
    });
    expect(clearGroupSelection.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(clearGroupSelection);
    expect(
      screen.getByRole("button", { name: "캐릭터 작업 그룹 모두 선택" })
        .getAttribute("aria-pressed"),
    ).toBe("false");
  });

  it("keeps click, modifier, range, and keyboard focus as distinct states", () => {
    render(<Harness />);

    fireEvent.click(row(/주인공 대사/));
    expect(row(/주인공 대사/).getAttribute("aria-current")).toBe("true");
    expect(row(/주인공 대사/).dataset.studioLayerSelectionState).toBe("current");
    expect(screen.getByRole("status").textContent).toContain("선택 1");

    fireEvent.click(row(/인물 선화/), { ctrlKey: true });
    expect(row(/주인공 대사/).getAttribute("aria-selected")).toBe("true");
    expect(row(/인물 선화/).getAttribute("aria-selected")).toBe("true");
    expect(row(/주인공 대사/).hasAttribute("aria-current")).toBe(false);
    expect(row(/인물 선화/).hasAttribute("aria-current")).toBe(false);
    expect(screen.getByRole("status").textContent).toContain("선택 2");

    fireEvent.click(row(/배경 채색/), { shiftKey: true });
    expect(row(/주인공 대사/).getAttribute("aria-selected")).toBe("false");
    expect(row(/인물 선화/).getAttribute("aria-selected")).toBe("true");
    expect(row(/배경 채색/).getAttribute("aria-selected")).toBe("true");

    const front = row(/주인공 대사/);
    fireEvent.focus(front);
    fireEvent.keyDown(front, { key: "ArrowDown" });
    expect(document.activeElement).toBe(row(/인물 선화/));
    expect(row(/주인공 대사/).getAttribute("aria-selected")).toBe("false");
    expect(row(/인물 선화/).className).toContain("focus-visible:outline-cool");
  });

  it("selects the exact layer from its name cell even when an unselected row marker is hidden in a narrow panel", () => {
    render(<Harness initial={["front"]} />);
    const target = row(/배경 채색/);
    expect(target.id).toBe("studio-layer-back");
    expect(target.getAttribute("aria-selected")).toBe("false");
    const marker = target.querySelector('[data-studio-layer-selection-marker="none"]');
    expect(marker?.getAttribute("aria-hidden")).toBe("true");
    expect(marker?.className).toContain("@max-[23rem]/layerrow:hidden");

    const nameCell = target.querySelector<HTMLElement>('[data-studio-layer-name-cell="true"]');
    expect(nameCell?.className).toContain("min-w-20");
    expect(nameCell?.className).not.toContain("/layerrow:hidden");
    if (!nameCell) throw new Error("Layer name cell is missing");
    fireEvent.click(nameCell);

    expect(row(/배경 채색/).getAttribute("aria-selected")).toBe("true");
    expect(row(/배경 채색/).getAttribute("aria-current")).toBe("true");
    expect(row(/주인공 대사/).getAttribute("aria-selected")).toBe("false");
    expect(row(/인물 선화/).getAttribute("aria-selected")).toBe("false");
  });

  it("turns touch multi-select into visible per-row checks with 44px targets", () => {
    render(<Harness />);

    fireEvent.click(screen.getByRole("button", { name: /다중 선택/ }));
    fireEvent.click(row(/주인공 대사/));
    fireEvent.click(row(/배경 채색/));

    const front = row(/주인공 대사/);
    const back = row(/배경 채색/);
    expect(front.getAttribute("aria-selected")).toBe("true");
    expect(back.getAttribute("aria-selected")).toBe("true");
    expect(front.querySelector('[data-studio-layer-selection-marker="selected"]')).not.toBeNull();
    expect(back.querySelector('[data-studio-layer-selection-marker="selected"]')).not.toBeNull();
    expect(front.className).toContain("pointer-coarse:min-h-11");
    expect(screen.getByRole("toolbar", { name: "선택 레이어 일괄 작업" }).textContent).toContain("선택 2개");
  });

  it("extends and shrinks a keyboard range around the original anchor", () => {
    render(<Harness />);
    fireEvent.click(row(/주인공 대사/));
    fireEvent.keyDown(row(/주인공 대사/), { key: "ArrowDown", shiftKey: true });
    expect(document.activeElement).toBe(row(/인물 선화/));
    expect(row(/주인공 대사/).getAttribute("aria-selected")).toBe("true");
    expect(row(/인물 선화/).getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(row(/인물 선화/), { key: "End", shiftKey: true });
    expect(row(/배경 채색/).getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(row(/배경 채색/), { key: "ArrowUp", shiftKey: true });
    expect(row(/배경 채색/).getAttribute("aria-selected")).toBe("false");
    expect(row(/주인공 대사/).getAttribute("aria-selected")).toBe("true");
    expect(row(/인물 선화/).getAttribute("aria-selected")).toBe("true");
  });

  it("selects a range with Shift Space after moving focus independently", () => {
    render(<Harness />);
    fireEvent.click(row(/주인공 대사/));
    fireEvent.keyDown(row(/주인공 대사/), { key: "End" });
    expect(row(/배경 채색/).getAttribute("aria-selected")).toBe("false");
    fireEvent.keyDown(row(/배경 채색/), { key: " ", shiftKey: true });
    for (const name of [/주인공 대사/, /인물 선화/, /배경 채색/]) {
      expect(row(name).getAttribute("aria-selected")).toBe("true");
    }
  });

  it("uses typed layer names for focus without changing the selection or editing", () => {
    render(<Harness />);
    fireEvent.click(row(/주인공 대사/));
    fireEvent.keyDown(row(/주인공 대사/), { key: "배" });
    expect(document.activeElement).toBe(row(/배경 채색/));
    fireEvent.keyDown(row(/배경 채색/), { key: "경" });
    expect(document.activeElement).toBe(row(/배경 채색/));
    expect(row(/주인공 대사/).getAttribute("aria-selected")).toBe("true");
    expect(row(/배경 채색/).getAttribute("aria-selected")).toBe("false");
  });

  it("does not consume IME composition as tree navigation", () => {
    render(<Harness />);
    const target = row(/주인공 대사/);
    target.focus();
    expect(fireEvent.keyDown(target, { key: "배", isComposing: true })).toBe(true);
    expect(document.activeElement).toBe(target);
  });

  it("keeps range selection inside filtered rows", () => {
    render(<Harness />);
    fireEvent.change(screen.getByLabelText("레이어 이름, 텍스트, 그룹 검색"), { target: { value: "선화" } });
    fireEvent.keyDown(row(/인물 선화/), { key: "End", shiftKey: true });
    expect(row(/인물 선화/).getAttribute("aria-current")).toBe("true");
    expect(screen.getByRole("status").textContent).toContain("선택 1");
  });

  it("limits expanded folder ranges to traversed children and keeps collapsed folders atomic", () => {
    const initialGroup = createLayerGroup("character-range", "캐릭터 범위");
    const onSelectionChange = vi.fn();
    function GroupRangeHarness() {
      const [selectedIds, setSelectedIds] = useState<readonly string[]>([]);
      const [group, setGroup] = useState(initialGroup);
      return (
        <StudioLayerNavigator
          items={[
            { id: "outside", type: "bubble", label: "대사", zIndex: 3 },
            { id: "ink", type: "draw", label: "선화", zIndex: 2, groupId: group.id },
            { id: "color", type: "image", label: "채색", zIndex: 1, groupId: group.id },
          ]}
          groups={[group]} selectedIds={selectedIds} pageKey="expanded-range"
          localHiddenIds={new Set()} onToggleLocalHidden={() => {}}
          onSelectionChange={(ids) => { onSelectionChange(ids); setSelectedIds(ids); }}
          onAction={(action) => {
            if (action.type === "set-group-flag") {
              setGroup((current) => ({ ...current, [action.flag]: action.value }));
            }
          }}
        />
      );
    }
    render(<GroupRangeHarness />);
    const folder = row(/캐릭터 범위, 그룹/);
    fireEvent.click(row(/대사/));
    fireEvent.keyDown(row(/대사/), { key: "ArrowDown", shiftKey: true });
    expect(document.activeElement).toBe(folder);
    expect(onSelectionChange).toHaveBeenLastCalledWith(["outside"]);
    fireEvent.keyDown(folder, { key: "ArrowDown", shiftKey: true });
    expect(document.activeElement).toBe(row(/선화/));
    expect(onSelectionChange).toHaveBeenLastCalledWith(["outside", "ink"]);
    expect(row(/채색/).getAttribute("aria-selected")).toBe("false");
    fireEvent.keyDown(row(/선화/), { key: "ArrowDown", shiftKey: true });
    expect(onSelectionChange).toHaveBeenLastCalledWith(["outside", "ink", "color"]);
    fireEvent.keyDown(row(/채색/), { key: "ArrowUp", shiftKey: true });
    expect(onSelectionChange).toHaveBeenLastCalledWith(["outside", "ink"]);

    // A direct group click retains its existing whole-group selection contract.
    fireEvent.click(folder);
    expect(onSelectionChange).toHaveBeenLastCalledWith(["ink", "color"]);
    fireEvent.click(screen.getByRole("button", { name: "캐릭터 범위 그룹 접기" }));
    fireEvent.click(row(/대사/));
    fireEvent.keyDown(row(/대사/), { key: "ArrowDown", shiftKey: true });
    expect(onSelectionChange).toHaveBeenLastCalledWith(["outside", "ink", "color"]);
    expect(folder.getAttribute("aria-expanded")).toBe("false");
  });

  it("selects collapsed folder contents with Select All and keyboard ranges", () => {
    const onSelectionChange = vi.fn();
    const group = { ...createLayerGroup("character", "캐릭터"), collapsed: true };
    render(
      <StudioLayerNavigator
        items={[
          { id: "ink", type: "draw", label: "선화", zIndex: 2, groupId: group.id },
          { id: "color", type: "image", label: "채색", zIndex: 1, groupId: group.id },
          { id: "back", type: "image", label: "배경", zIndex: 0 },
        ]}
        groups={[group]} selectedIds={[]} pageKey="collapsed"
        localHiddenIds={new Set()} onToggleLocalHidden={() => {}}
        onSelectionChange={onSelectionChange} onAction={() => {}}
      />,
    );
    const folder = row(/캐릭터, 그룹/);
    fireEvent.keyDown(folder, { key: "a", ctrlKey: true });
    expect(onSelectionChange).toHaveBeenLastCalledWith(["ink", "color", "back"]);
    fireEvent.keyDown(folder, { key: "ArrowDown", shiftKey: true });
    expect(onSelectionChange).toHaveBeenLastCalledWith(["ink", "color", "back"]);
    expect(document.activeElement).toBe(row(/배경/));
    expect(folder.getAttribute("aria-expanded")).toBe("false");
  });

  it("exposes frame-folder bind when the active layer is a frame with extra selection", () => {
    const frameItems: StudioLayerNavigatorItem[] = [
      { id: "frame-1", type: "frame", label: "1컷", zIndex: 0 },
      { id: "ink", type: "draw", label: "선화", zIndex: 1 },
    ];
    render(
      <StudioLayerNavigator
        items={frameItems}
        groups={[]}
        selectedIds={["frame-1", "ink"]}
        pageKey="page-frame-folder"
        localHiddenIds={new Set()}
        onToggleLocalHidden={() => {}}
        onSelectionChange={() => {}}
        onAction={() => {}}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "1컷 레이어 작업" }));
    expect(screen.getByRole("button", { name: /컷 폴더로 묶기/ })).toBeTruthy();
  });

  it("exposes CSP layer solo in the per-layer action panel and toggles aria-pressed", () => {
    function SoloHarness() {
      const [soloLayerId, setSoloLayerId] = useState<string | null>(null);
      return (
        <StudioLayerNavigator
          items={ITEMS}
          groups={[]}
          selectedIds={["front"]}
          pageKey="page-solo"
          localHiddenIds={new Set()}
          onToggleLocalHidden={() => {}}
          soloLayerId={soloLayerId}
          onToggleLayerSolo={(id) => {
            setSoloLayerId((current) => (current === id ? null : id));
          }}
          onSelectionChange={() => {}}
          onAction={() => {}}
        />
      );
    }

    render(<SoloHarness />);

    fireEvent.click(screen.getByRole("button", { name: "주인공 대사 레이어 작업" }));
    const solo = screen.getByRole("button", { name: /이 레이어만 보기/ });
    expect(solo.getAttribute("aria-pressed")).toBe("false");
    expect(solo.getAttribute("title")).toContain("협업 문서에는 반영되지 않");

    fireEvent.click(solo);
    const active = screen.getByRole("button", { name: /이 레이어만 보기 해제/ });
    expect(active.getAttribute("aria-pressed")).toBe("true");
    expect(active.className).toContain("border-accent/40");

    fireEvent.click(screen.getByRole("button", { name: "배경 채색 레이어 작업" }));
    const alphaLock = screen.getByRole("button", { name: /칠한 부분 보호/ });
    expect(alphaLock.className).toContain("min-h-11");
  });

  it("+ 새 레이어 및 아티스트 프리셋 버튼이 활성 그리기 대상 레이어 생성을 요청하고 중복 이름을 자동 구분한다", () => {
    const onAction = vi.fn();
    const existingLine = createLayerGroup("g-line", "선화");
    render(
      <StudioLayerNavigator
        items={[]}
        groups={[existingLine]}
        selectedIds={[]}
        pageKey="artist-quick-create"
        localHiddenIds={new Set()}
        onToggleLocalHidden={() => {}}
        onSelectionChange={() => {}}
        onAction={onAction}
      />,
    );

    const presetsDetails = screen.getByTestId("layer-quick-presets-details") as HTMLDetailsElement;
    expect(presetsDetails.open).toBe(false);
    const helpDetails = screen.getByTestId("layer-navigator-help-details") as HTMLDetailsElement;
    expect(helpDetails.open).toBe(false);

    const quickCreateBtn = screen.getByRole("button", { name: "새 레이어" });
    expect(quickCreateBtn.className).toContain("min-h-11");
    expect(quickCreateBtn.getAttribute("data-studio-layer-quick-create")).toBe("true");
    fireEvent.click(quickCreateBtn);
    expect(onAction).toHaveBeenLastCalledWith({
      type: "create-group",
      seedIds: [],
      name: "레이어 2",
      activateForDrawing: true,
    });

    fireEvent.click(presetsDetails.querySelector("summary")!);
    expect(presetsDetails.open).toBe(true);
    fireEvent.click(helpDetails.querySelector("summary")!);
    expect(helpDetails.open).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "배경 레이어 추가" }));
    expect(onAction).toHaveBeenLastCalledWith({
      type: "create-group",
      seedIds: [],
      name: "배경",
      activateForDrawing: true,
    });

    fireEvent.click(screen.getByRole("button", { name: "선화 레이어 추가" }));
    expect(onAction).toHaveBeenLastCalledWith({
      type: "create-group",
      seedIds: [],
      name: "선화 2",
      activateForDrawing: true,
    });
  });

  it.each([[false, "smooth"], [true, "auto"]] as const)("새 레이어로 만든 줄까지만 목록을 밀고 움직임 줄이기(%s)를 지킨다", (reduced, behavior) => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: reduced && query.includes("reduce"), media: query, addEventListener: () => {}, removeEventListener: () => {} }));
    const scrolled: { label: string | null; options: unknown }[] = [];
    const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollIntoView");
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
      configurable: true,
      value(this: HTMLElement, options: unknown) { scrolled.push({ label: this.getAttribute("aria-label"), options }); },
    });
    try {
      const props = { items: [], selectedIds: [], pageKey: "reveal", localHiddenIds: new Set<string>(), onToggleLocalHidden: () => {}, onSelectionChange: () => {}, onAction: () => {} };
      const first = createLayerGroup("g-1", "레이어 1");
      const view = render(<StudioLayerNavigator {...props} groups={[first]} />);
      // 동료가 만든 줄에는 목록이 움직이지 않는다.
      const peer = createLayerGroup("g-peer", "동료 레이어");
      view.rerender(<StudioLayerNavigator {...props} groups={[first, peer]} />);
      fireEvent.click(screen.getByRole("button", { name: "새 레이어" }));
      expect(scrolled).toEqual([]);
      const named = createLayerGroup("g-2", resolveNextArtistLayerName([first, peer]));
      expect(named.name.startsWith("레이어")).toBe(true);
      view.rerender(<StudioLayerNavigator {...props} groups={[first, peer, named]} />);
      expect(scrolled).toHaveLength(1);
      expect(scrolled[0]?.label).toContain(named.name);
      expect(scrolled[0]?.options).toEqual({ block: "nearest", behavior });
      view.rerender(<StudioLayerNavigator {...props} groups={[first, peer, named]} />);
      expect(scrolled).toHaveLength(1);
    } finally {
      if (original) Object.defineProperty(HTMLElement.prototype, "scrollIntoView", original);
      else Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
      vi.unstubAllGlobals();
    }
  });

  it("그룹 헤더 클릭 시 그리기 대상(activate-group)을 전환하고 활성 배지와 획 개수를 표시한다", () => {
    const onAction = vi.fn();
    const bgGroup = createLayerGroup("g-bg", "배경");
    const inkGroup = createLayerGroup("g-ink", "선화");
    render(
      <StudioLayerNavigator
        items={[
          { id: "stroke-1", type: "draw", label: "펜 획 1", zIndex: 0, groupId: inkGroup.id },
          { id: "stroke-2", type: "draw", label: "펜 획 2", zIndex: 1, groupId: inkGroup.id },
        ]}
        groups={[bgGroup, inkGroup]}
        selectedIds={[]}
        activeGroupId={inkGroup.id}
        pageKey="artist-active-target"
        localHiddenIds={new Set()}
        onToggleLocalHidden={() => {}}
        onSelectionChange={() => {}}
        onAction={onAction}
      />,
    );

    const activeBadge = document.querySelector('[data-studio-layer-drawing-target-badge="true"]');
    expect(activeBadge?.textContent).toBe("그리기 대상");
    expect(row(/선화, 그룹/).textContent).toContain("획 2개");

    fireEvent.click(row(/배경, 그룹/));
    expect(onAction).toHaveBeenCalledWith({
      type: "activate-group",
      groupId: bgGroup.id,
    });
  });

  it("고른 레이어가 잠겨 있으면 펜 대신 자물쇠로 그리기 대상을 알린다", () => {
    const locked = { ...createLayerGroup("g-ink", "선화"), locked: true };
    render(
      <StudioLayerNavigator
        items={[{ id: "stroke-1", type: "draw", label: "펜 획 1", zIndex: 0, groupId: locked.id }]}
        groups={[locked]}
        selectedIds={[]}
        activeGroupId={locked.id}
        pageKey="artist-locked-target"
        localHiddenIds={new Set()}
        onToggleLocalHidden={() => {}}
        onSelectionChange={() => {}}
        onAction={vi.fn()}
      />,
    );
    const badges = document.querySelectorAll("[data-studio-layer-drawing-target-badge]");
    expect(badges).toHaveLength(1);
    expect(badges[0]?.getAttribute("data-studio-layer-drawing-target-badge")).toBe("locked");
    expect(badges[0]?.textContent).toBe("잠긴 그리기 대상");
    expect(row(/선화, 그룹/).getAttribute("aria-label")).toMatch(/그리기 대상.*잠김/u);
  });

  it("검색 입력과 이름 변경 입력 안에서 Backspace·Delete를 눌러도 delete-items가 실행되지 않는다", () => {
    const onAction = vi.fn();
    render(
      <StudioLayerNavigator
        items={ITEMS}
        groups={[]}
        selectedIds={["front"]}
        pageKey="input-delete-guard"
        localHiddenIds={new Set()}
        onToggleLocalHidden={() => {}}
        onSelectionChange={() => {}}
        onAction={onAction}
      />,
    );

    const searchInput = screen.getByRole("searchbox", { name: "레이어 이름, 텍스트, 그룹 검색" });
    fireEvent.keyDown(searchInput, { key: "Backspace" });
    fireEvent.keyDown(searchInput, { key: "Delete" });
    expect(onAction).not.toHaveBeenCalledWith(expect.objectContaining({ type: "delete-items" }));

    fireEvent.doubleClick(row(/주인공 대사/));
    const renameInput = screen.getByRole("textbox", { name: "레이어 이름 편집, 최대 160자" });
    fireEvent.keyDown(renameInput, { key: "Backspace" });
    fireEvent.keyDown(renameInput, { key: "Delete" });
    expect(onAction).not.toHaveBeenCalledWith(expect.objectContaining({ type: "delete-items" }));
  });

  describe("펜을 든 채 레이어 고르기", () => {
    const line = createLayerGroup("g-line", "선화");
    const paint = createLayerGroup("g-paint", "채색");
    const fixed = { ...createLayerGroup("g-fixed", "밑그림"), locked: true };
    const blank = createLayerGroup("g-blank", "새 칸");
    function renderPicker(drawingToolActive: boolean) {
      const onAction = vi.fn();
      const onSelectionChange = vi.fn();
      render(
        <StudioLayerNavigator
          items={[
            { id: "line-1", type: "draw", label: "윤곽", zIndex: 3, groupId: line.id },
            { id: "paint-1", type: "draw", label: "하늘", zIndex: 2, groupId: paint.id },
            { id: "paint-2", type: "draw", label: "바다", zIndex: 1, groupId: paint.id },
            { id: "fixed-1", type: "draw", label: "구도", zIndex: 0, groupId: fixed.id },
          ]}
          groups={[line, paint, fixed, blank]} selectedIds={["line-1"]} activeGroupId={line.id}
          pageKey="pen-pick" localHiddenIds={new Set()} onToggleLocalHidden={() => {}}
          drawingToolActive={drawingToolActive} onSelectionChange={onSelectionChange} onAction={onAction}
        />,
      );
      return { onAction, onSelectionChange };
    }

    it.each(["click", "Enter", " "])("%s: 대상만 옮기고 펜을 둔 채 선택을 비운다", (how) => {
      const { onAction, onSelectionChange } = renderPicker(true);
      for (const [name, id] of [[/채색, 그룹/, paint.id], [/새 칸, 그룹/, blank.id]] as const) {
        onAction.mockClear();
        onSelectionChange.mockClear();
        if (how === "click") fireEvent.click(row(name));
        else fireEvent.keyDown(row(name), { key: how });
        expect(onAction.mock.calls).toEqual([[{ type: "activate-group", groupId: id }]]);
        expect(onSelectionChange.mock.calls).toEqual([[[], { keepTool: true }]]);
      }
    });

    it("선택 도구를 들고 있으면 지금처럼 레이어의 그림을 모두 고른다", () => {
      const { onAction, onSelectionChange } = renderPicker(false);
      fireEvent.click(row(/채색, 그룹/));
      expect(onAction).toHaveBeenCalledWith({ type: "activate-group", groupId: paint.id });
      expect(onSelectionChange.mock.calls).toEqual([[["paint-1", "paint-2"]]]);
      fireEvent.keyDown(row(/채색, 그룹/), { key: "Enter" });
      expect(onAction).toHaveBeenLastCalledWith({ type: "set-group-flag", groupId: paint.id, flag: "collapsed", value: true });
      onSelectionChange.mockClear();
      fireEvent.click(row(/새 칸, 그룹/));
      expect(onSelectionChange).not.toHaveBeenCalled();
    });

    it("그림 행을 누르거나 ⌘로 더하면 펜을 들고 있어도 선택으로 넘어간다", () => {
      const { onSelectionChange } = renderPicker(true);
      fireEvent.click(row(/하늘/));
      expect(onSelectionChange.mock.calls).toEqual([[["paint-1"]]]);
      onSelectionChange.mockClear();
      fireEvent.click(row(/채색, 그룹/), { metaKey: true });
      expect(onSelectionChange.mock.calls).toEqual([[["line-1", "paint-1", "paint-2"]]]);
    });

    it.each(["click", "Enter", " "])("%s: 잠긴 레이어를 고르면 편집기가 이유를 알리게 요청만 하고 펜은 놓지 않는다", (how) => {
      const { onAction, onSelectionChange } = renderPicker(true);
      if (how === "click") fireEvent.click(row(/밑그림, 그룹/));
      else fireEvent.keyDown(row(/밑그림, 그룹/), { key: how });
      // 잠긴 레이어를 대상으로 삼지 않는 판단과 안내는 useSettledStudioLayerOperations.test.tsx가 지킨다.
      expect(onAction.mock.calls).toEqual([[{ type: "activate-group", groupId: expect.any(String) }]]);
      expect(onSelectionChange.mock.calls).toEqual([[[], { keepTool: true }]]);
    });

    it("빈 레이어에는 끌기 손잡이가 없다", () => {
      renderPicker(true);
      expect(row(/새 칸, 그룹/).querySelector("[data-studio-layer-drag-handle]")).toBeNull();
      expect(row(/채색, 그룹/).querySelector('[data-studio-layer-drag-handle="group"]')).not.toBeNull();
    });
  });

  describe("외부 선택 동기화, IME typeahead, 확장 그룹 Shift+Space", () => {
    it("controlled selectedIds가 외부에서 바뀌면 이전 anchor와 키보드 범위를 초기화하고 새 선택에 맞춘다", () => {
      function ControlledHarness({ selectedIds }: { readonly selectedIds: readonly string[] }) {
        const [ids, setIds] = useState(selectedIds);
        return (
          <>
            <button type="button" onClick={() => setIds(["front"])}>
              외부선택
            </button>
            <StudioLayerNavigator
              items={ITEMS}
              groups={[]}
              selectedIds={ids}
              pageKey="ext-sync"
              localHiddenIds={new Set()}
              onToggleLocalHidden={() => {}}
              onSelectionChange={setIds}
              onAction={() => {}}
            />
          </>
        );
      }

      render(<ControlledHarness selectedIds={["back"]} />);
      fireEvent.click(row(/배경 채색/));
      fireEvent.click(screen.getByRole("button", { name: "외부선택" }));
      fireEvent.focus(row(/주인공 대사/));
      fireEvent.keyDown(row(/주인공 대사/), { key: "ArrowDown", shiftKey: true });

      expect(row(/인물 선화/).getAttribute("aria-selected")).toBe("true");
      expect(row(/주인공 대사/).getAttribute("aria-selected")).toBe("true");
      expect(row(/배경 채색/).getAttribute("aria-selected")).toBe("false");
    });

    it("한글 IME Process/compositionend 조합 입력으로 레이어 이름 typeahead 이동이 동작한다", () => {
      render(<Harness initial={[]} />);
      const backRow = row(/배경 채색/);
      backRow.focus();
      fireEvent.keyDown(backRow, { key: "Process" });
      fireEvent.compositionEnd(backRow, { data: "인" });
      expect(document.activeElement).toBe(row(/인물 선화/));
    });

    it("확장된 그룹 헤더를 클릭한 뒤 Shift+Space를 눌러도 전체 그룹 선택이 유지된다", () => {
      const group = createLayerGroup("g-cast", "등장인물");
      const groupItems: StudioLayerNavigatorItem[] = [
        { id: "c1", type: "draw", label: "선화", zIndex: 2, groupId: group.id },
        { id: "c2", type: "draw", label: "채색", zIndex: 1, groupId: group.id },
      ];
      function GroupHarness() {
        const [selectedIds, setSelectedIds] = useState<readonly string[]>([]);
        return (
          <StudioLayerNavigator
            items={groupItems}
            groups={[group]}
            selectedIds={selectedIds}
            pageKey="group-shift-space"
            localHiddenIds={new Set()}
            onToggleLocalHidden={() => {}}
            onSelectionChange={setSelectedIds}
            onAction={() => {}}
          />
        );
      }
      render(<GroupHarness />);
      const header = row(/등장인물, 그룹/);
      fireEvent.click(header);
      expect(row(/선화/).getAttribute("aria-selected")).toBe("true");
      expect(row(/채색/).getAttribute("aria-selected")).toBe("true");

      header.focus();
      fireEvent.keyDown(header, { key: " ", shiftKey: true });
      expect(row(/선화/).getAttribute("aria-selected")).toBe("true");
      expect(row(/채색/).getAttribute("aria-selected")).toBe("true");
    });
  });
});
