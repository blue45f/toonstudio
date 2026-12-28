// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createLayerGroup } from "./layers";
import {
  STUDIO_LAYER_STATUS_CLASSES,
  STUDIO_LAYER_THUMBNAIL_FRAME_CLASS,
} from "./studio-layer-navigator-row-ui";
import { StudioLayerNavigator } from "./StudioLayerNavigator";
import {
  StudioLayerNavigatorItemRow,
  type LayerNavigatorRowHandlers,
  type StudioLayerNavigatorItemRowProps,
} from "./StudioLayerNavigatorItemRow";

import type { StudioLayerNavigatorItem } from "./studio-layer-navigator";

function makeHandlers(
  overrides: Partial<LayerNavigatorRowHandlers> = {},
): LayerNavigatorRowHandlers {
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
    registerRowRef: vi.fn(),
    ...overrides,
  };
}

function makeRowProps(
  overrides: Partial<StudioLayerNavigatorItemRowProps> = {},
): StudioLayerNavigatorItemRowProps {
  const item: StudioLayerNavigatorItem = {
    id: "shade",
    type: "image",
    label: "명암 채색",
    zIndex: 2,
    opacity: 0.65,
    ...overrides.item,
  };
  return {
    item,
    rowKey: `item:${item.id}`,
    level: 1,
    kind: "image",
    groupName: null,
    effectivelyHidden: false,
    locallyHidden: false,
    effectivelyLocked: false,
    statusLabel: "",
    selected: false,
    current: false,
    selectionCount: 0,
    tabStop: false,
    renameInput: null,
    mobileMultiSelect: false,
    readOnly: false,
    hiddenByGroup: false,
    lockedByGroup: false,
    actionOpen: false,
    actionPopoverId: "layer-actions",
    stableHandlers: makeHandlers(),
    ...overrides,
  };
}

afterEach(cleanup);

describe("StudioLayerNavigator depth, hairline, and tabular-nums contracts", () => {
  it("renders warm paper luminance layers, crisp 1px hairlines, and folder/clipping depth rails", () => {
    const group = createLayerGroup("hero", "주인공 폴더");
    const items: StudioLayerNavigatorItem[] = [
      { id: "bg", type: "image", label: "배경 밑색", zIndex: 0, opacity: 1 },
      { id: "root-clip", type: "image", label: "배경 그림자", zIndex: 1, clipBelow: true, opacity: 0.55 },
      { id: "base", type: "draw", label: "인물 선화", zIndex: 2, groupId: group.id, opacity: 1 },
      { id: "nested-clip", type: "image", label: "인물 명암", zIndex: 3, groupId: group.id, clipBelow: true, opacity: 0.72 },
    ];

    const { container } = render(
      <StudioLayerNavigator
        items={items}
        groups={[group]}
        selectedIds={["base", "nested-clip"]}
        activeGroupId={group.id}
        pageKey="page-depth"
        localHiddenIds={new Set()}
        onToggleLocalHidden={() => {}}
        onSelectionChange={() => {}}
        onAction={() => {}}
      />,
    );

    const panel = container.querySelector('[data-studio-layer-panel="true"]');
    expect(panel).not.toBeNull();
    expect(panel?.className).toContain("bg-panel/85");

    const folderList = container.querySelector('ul[role="group"][data-studio-layer-depth-rail="folder"]');
    expect(folderList).not.toBeNull();
    expect(folderList?.className).toContain("border-t");
    expect(folderList?.className).toContain("before:w-px");
    expect(folderList?.className).toContain("before:bg-accent/70");

    const bgRow = screen.getByRole("treeitem", { name: /배경 밑색/ });
    expect(bgRow.getAttribute("data-studio-layer-depth")).toBe("1");
    expect(bgRow.getAttribute("data-studio-layer-clipped")).toBe("false");
    expect(bgRow.className).toContain("border-b-line/75");
    expect(bgRow.className).toContain("bg-card/80");
    expect(bgRow.querySelector("[data-studio-layer-depth-rail]")).toBeNull();
    expect(bgRow.querySelector("[data-studio-layer-clip-indicator]")).toBeNull();

    const rootClipRow = screen.getByRole("treeitem", { name: /배경 그림자/ });
    expect(rootClipRow.getAttribute("data-studio-layer-depth")).toBe("1");
    expect(rootClipRow.getAttribute("data-studio-layer-clipped")).toBe("true");
    expect(rootClipRow.className).toContain("bg-raised/45");
    expect(rootClipRow.className).toContain("pl-3.5");
    expect(rootClipRow.querySelector('[data-studio-layer-depth-rail="clip"]')).not.toBeNull();
    expect(rootClipRow.querySelector('[data-studio-layer-clip-indicator="true"]')).not.toBeNull();

    const nestedRow = screen.getByRole("treeitem", { name: /인물 선화/ });
    expect(nestedRow.getAttribute("data-studio-layer-depth")).toBe("2");
    expect(nestedRow.getAttribute("data-studio-layer-clipped")).toBe("false");
    expect(nestedRow.querySelector('[data-studio-layer-depth-rail="folder"]')).not.toBeNull();

    const nestedClipRow = screen.getByRole("treeitem", { name: /인물 명암/ });
    expect(nestedClipRow.getAttribute("data-studio-layer-depth")).toBe("2");
    expect(nestedClipRow.getAttribute("data-studio-layer-clipped")).toBe("true");
    expect(nestedClipRow.className).toContain("pl-4");
    const dualRail = nestedClipRow.querySelector('[data-studio-layer-depth-rail="folder-clip"]');
    expect(dualRail).not.toBeNull();
    expect(dualRail?.querySelector('[data-studio-layer-depth-rail-segment="folder"]')).not.toBeNull();
    expect(dualRail?.querySelector('[data-studio-layer-depth-rail-segment="clip"]')).not.toBeNull();
    expect(nestedClipRow.querySelector('[data-studio-layer-clip-indicator="true"]')).not.toBeNull();
  });

  it("unifies layer and folder thumbnail previews with the 1px inset hairline outline contract", () => {
    const group = createLayerGroup("props", "소품 폴더");
    const items: StudioLayerNavigatorItem[] = [
      { id: "prop-a", type: "image", label: "책상", zIndex: 0, groupId: group.id },
      { id: "prop-b", type: "draw", label: "창틀", zIndex: 1 },
    ];

    const { container } = render(
      <StudioLayerNavigator
        items={items}
        groups={[group]}
        selectedIds={[]}
        pageKey="page-thumbs"
        localHiddenIds={new Set()}
        onToggleLocalHidden={() => {}}
        onSelectionChange={() => {}}
        onAction={() => {}}
      />,
    );

    const thumbnails = container.querySelectorAll(
      '[data-studio-layer-thumbnail="true"], [data-studio-layer-folder-thumbnail="true"]',
    );
    expect(thumbnails.length).toBe(3);
    for (const thumb of thumbnails) {
      expect(thumb.className).toContain("outline-1");
      expect(thumb.className).toContain("-outline-offset-1");
      expect(thumb.className).toContain("outline-black/10");
      expect(thumb.className).toContain("dark:outline-white/10");
      expect(thumb.className).toContain("[[data-design-theme=contrast]_&]:outline-line-strong");
      expect(thumb.className).toContain("forced-colors:outline-[CanvasText]");
    }
    expect(STUDIO_LAYER_THUMBNAIL_FRAME_CLASS).toContain("outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10");
  });

  it("applies tabular-nums across opacity percentages, header totals, filter ratios, and batch counts", () => {
    const group = createLayerGroup("chars", "등장인물");
    const items: StudioLayerNavigatorItem[] = [
      { id: "a", type: "image", label: "배경", zIndex: 0, opacity: 0.45 },
      { id: "b", type: "draw", label: "선화", zIndex: 1, groupId: group.id, opacity: 0.8 },
      { id: "c", type: "image", label: "채색", zIndex: 2, groupId: group.id, opacity: 1 },
    ];

    const { container } = render(
      <StudioLayerNavigator
        items={items}
        groups={[group]}
        selectedIds={["b", "c"]}
        pageKey="page-tabular"
        localHiddenIds={new Set()}
        onToggleLocalHidden={() => {}}
        onSelectionChange={() => {}}
        onAction={() => {}}
      />,
    );

    const heading = screen.getByRole("heading", { name: "레이어 3" });
    expect(heading.className).toContain("tabular-nums");

    const summary = screen.getByText(/표시 3 · 숨김 0 · 잠금 0/);
    expect(summary.className).toContain("tabular-nums");

    const groupCount = container.querySelector('[data-studio-layer-group-count="true"]');
    expect(groupCount?.className).toContain("tabular-nums");

    const batchCount = container.querySelector('[data-studio-layer-batch-count="true"]');
    expect(batchCount?.className).toContain("tabular-nums");

    const opacityScrubber = screen.getByRole("slider", { name: "배경 불투명도" });
    expect(opacityScrubber.className).toContain("tabular-nums");
    const opacityValue = opacityScrubber.querySelector('[data-studio-layer-opacity-value="true"]');
    expect(opacityValue?.textContent).toBe("45%");
    expect(opacityValue?.className).toContain("tabular-nums");

    fireEvent.change(screen.getByRole("searchbox", { name: /레이어 이름/ }), {
      target: { value: "선화" },
    });
    const ratio = screen.getByText("1/3");
    expect(ratio.className).toContain("tabular-nums");
  });

  it("preserves >=4.5:1 semantic text contrast and 44px touch targets on hidden and locked rows", () => {
    render(
      <ul role="tree">
        <StudioLayerNavigatorItemRow
          {...makeRowProps({
            item: { id: "hidden-locked", type: "image", label: "잠긴 숨김 원화", zIndex: 1, hidden: true, locked: true, opacity: 0.7 },
            level: 2,
            effectivelyHidden: true,
            effectivelyLocked: true,
            lockedByGroup: true,
            hiddenByGroup: true,
          })}
        />
      </ul>,
    );

    const row = screen.getByRole("treeitem", { name: /잠긴 숨김 원화/ });
    expect(row.getAttribute("data-studio-layer-hidden")).toBe("true");
    expect(row.getAttribute("data-studio-layer-locked")).toBe("true");
    expect(row.className).toContain("min-h-11");
    expect(row.innerHTML).not.toContain("opacity-55");

    const nameEl = screen.getByText("잠긴 숨김 원화");
    expect(nameEl.className).toContain("text-fg-2");
    expect(nameEl.className).not.toContain("text-fg-3");
    expect(nameEl.className).toContain("line-through");

    const visBtn = row.querySelector<HTMLButtonElement>('[data-studio-layer-row-action="visibility"]')!;
    const lockBtn = row.querySelector<HTMLButtonElement>('[data-studio-layer-row-action="lock"]')!;
    const opacityBtn = row.querySelector<HTMLElement>('[data-studio-layer-row-action="opacity"]')!;
    const menuBtn = row.querySelector<HTMLButtonElement>('[data-studio-layer-row-action="menu"]')!;

    for (const control of [visBtn, lockBtn, opacityBtn, menuBtn]) {
      expect(control.className).toContain("min-h-11");
      expect(control.className).toContain("min-w-11");
    }
    expect(visBtn.className).not.toContain("disabled:opacity-35");
    expect(lockBtn.className).toContain("text-accent");
    expect(lockBtn.className).not.toContain("disabled:opacity-35");
    expect(opacityBtn.className).toContain("opacity-75");
    expect(opacityBtn.className).not.toContain("opacity-40");

    expect(STUDIO_LAYER_STATUS_CLASSES.hidden).toContain("text-fg-2");
    expect(STUDIO_LAYER_STATUS_CLASSES["mask-disabled"]).toContain("text-fg-2");
    expect(STUDIO_LAYER_STATUS_CLASSES.clipping).not.toContain("312");
  });

  it("keeps studio-layer-navigator-depth.css layered cleanly inside @layer components, protects ul group background, and stays free of slop", () => {
    const css = readFileSync(
      resolve(process.cwd(), "apps/web/src/domains/creator/layer/studio-layer-navigator-depth.css"),
      "utf8",
    );
    expect(css).not.toMatch(/backdrop-filter|backdrop-blur/iu);
    expect(css).not.toMatch(/transition(?:-property)?\s*:\s*all/iu);
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(/iu);
    expect(css).toContain("@layer components");
    expect(css).toContain(':not([data-studio-layer-lifted="true"]):not([data-studio-layer-touch-lifted="true"]):not([data-studio-layer-drop-zone="clip-to-target"])');
    expect(css).toContain('ul[data-studio-layer-depth-rail="folder"]::before');
    expect(css).toContain('span[data-studio-layer-depth-rail="folder"]');
    expect(css).toContain('[data-studio-layer-depth-rail-segment="folder"]');
    expect(css).toContain('span[data-studio-layer-depth-rail="clip"]');
    expect(css).toContain('[data-studio-layer-depth-rail-segment="clip"]');
    // ul 컨테이너 자체를 단색 배경으로 칠하는 무접두 [data-studio-layer-depth-rail="folder"] 규칙이 없어야 한다.
    expect(css).not.toMatch(/(?<![a-z])\[data-studio-layer-depth-rail="folder"\]/u);
    expect(css).toContain(':root[data-theme="light"]');
    expect(css).toContain(':root[data-theme="dark"]');
    expect(css).toContain(':root[data-design-theme="contrast"]');
    expect(css).toContain("@media (forced-colors: active)");
    expect(css).toContain("@media (prefers-reduced-motion: reduce)");
  });
});
