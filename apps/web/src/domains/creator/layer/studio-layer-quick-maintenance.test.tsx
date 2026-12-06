// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createDefaultLayerEffect } from "./studio-layer-effects-stack";
import { StudioLayerEffectsStackPanel } from "./StudioLayerEffectsStackPanel";
import { StudioLayerNavigator, type StudioLayerNavigatorAction } from "./StudioLayerNavigator";
import { StudioLayerNavigatorBatchBar } from "./StudioLayerNavigatorBatchBar";
import {
  EMPTY_STUDIO_LAYER_SOLO_STATE,
  STUDIO_LAYER_BLEND_MODE_OPTIONS,
  applyLayerSoloToggle,
  beginLayerBlendHoverPreview,
  commitLayerBlendHoverSelection,
  createLayerBlendHoverPreviewState,
  createRecentlyDeletedLedger,
  findEmptyLayerIds,
  isStudioLayerEmpty,
  planDeleteEmptyLayers,
  purgeRecentlyDeletedEntry,
  recordRecentlyDeletedEntry,
  resolveStudioLayerMaintenanceView,
  restoreRecentlyDeletedEntry,
  revertLayerBlendHoverPreview,
  type LayerMaintenanceItem,
} from "./studio-layer-quick-maintenance";

afterEach(() => {
  cleanup();
});

const SAMPLE_ITEMS: readonly LayerMaintenanceItem[] = [
  { id: "bg", type: "image", label: "배경 채색", zIndex: 1, pixelCount: 2400 },
  { id: "line", type: "draw", label: "선화", zIndex: 2, strokeCount: 14 },
  { id: "empty-draw", type: "draw", label: "빈 드로잉", zIndex: 3, strokeCount: 0 },
  { id: "empty-text", type: "text", label: "빈 말풍선", zIndex: 4, textContent: "   " },
  { id: "locked-empty", type: "draw", label: "잠긴 빈 레이어", zIndex: 5, strokeCount: 0, locked: true },
  { id: "frame-cut", type: "frame", label: "컷 프레임", zIndex: 6, boundsArea: 0 },
];

describe("studio-layer-quick-maintenance pure helpers", () => {
  it("transitions blend hover preview, reverts on leave, and commits selection", () => {
    const initial = createLayerBlendHoverPreviewState(["line"], "source-over");
    const hovered = beginLayerBlendHoverPreview(initial, "multiply");
    expect(hovered.previewMode).toBe("multiply");
    expect(hovered.committedMode).toBe("source-over");

    const reverted = revertLayerBlendHoverPreview(hovered);
    expect(reverted.previewMode).toBeNull();
    expect(reverted.committedMode).toBe("source-over");

    const committed = commitLayerBlendHoverSelection(hovered, "screen");
    expect(committed.changed).toBe(true);
    expect(committed.nextState.committedMode).toBe("screen");
    expect(committed.nextState.previewMode).toBeNull();
  });

  it("detects empty layers excluding locked items and frames", () => {
    expect(isStudioLayerEmpty({ id: "a", label: "A", zIndex: 1, isEmpty: true })).toBe(true);
    expect(findEmptyLayerIds(SAMPLE_ITEMS)).toEqual(["empty-draw", "empty-text"]);
    const plan = planDeleteEmptyLayers(SAMPLE_ITEMS);
    expect(plan.emptyIds).toEqual(["empty-draw", "empty-text"]);
    expect(plan.emptyItems.map((i) => i.label)).toEqual(["빈 드로잉", "빈 말풍선"]);
  });

  it("toggles solo mode on and off while preserving local-hidden snapshot", () => {
    const first = applyLayerSoloToggle(EMPTY_STUDIO_LAYER_SOLO_STATE, "line", SAMPLE_ITEMS, new Set(["bg"]));
    expect(first.state.soloId).toBe("line");
    expect(first.localHiddenIds.has("line")).toBe(false);
    expect(first.localHiddenIds.has("empty-draw")).toBe(true);

    const exited = applyLayerSoloToggle(first.state, "line", SAMPLE_ITEMS, first.localHiddenIds);
    expect(exited.state.soloId).toBeNull();
    expect([...exited.localHiddenIds]).toEqual(["bg"]);
  });

  it("records, restores, and purges recently deleted layers and manuscripts", () => {
    let ledger = createRecentlyDeletedLedger([], 10);
    ledger = recordRecentlyDeletedEntry(ledger, {
      kind: "layer",
      pageKey: "page-1",
      items: [SAMPLE_ITEMS[2]!],
      deletedAtIso: "2026-12-06T12:00:00.000Z",
    });
    ledger = recordRecentlyDeletedEntry(ledger, {
      kind: "manuscript",
      pageKey: "page-2",
      items: [],
      label: "2화 콘티 원고 백업",
      deletedAtIso: "2026-12-06T12:05:00.000Z",
    });
    expect(ledger.entries).toHaveLength(2);
    expect(ledger.entries[0]!.kind).toBe("manuscript");

    const { nextLedger, restored } = restoreRecentlyDeletedEntry(ledger, ledger.entries[1]!.entryId);
    expect(restored?.label).toBe("빈 드로잉");
    expect(nextLedger.entries).toHaveLength(1);

    const purged = purgeRecentlyDeletedEntry(nextLedger);
    expect(purged.entries).toHaveLength(0);
  });

  it("resolves derived maintenance view consistently", () => {
    const view = resolveStudioLayerMaintenanceView({
      items: SAMPLE_ITEMS,
      soloLayerId: null,
      internalSoloState: { soloId: "line", snapshotLocalHidden: new Set() },
      internalSoloHiddenIds: new Set(["bg"]),
      localHiddenIds: new Set(),
      hasExternalSolo: false,
      primarySelectedId: "line",
      previewedBlendMode: "overlay",
      blendModeById: { line: "multiply" },
      localBlendById: {},
    });
    expect(view.effectiveSoloLayerId).toBe("line");
    expect(view.effectiveLocalHiddenIds.has("bg")).toBe(true);
    expect(view.emptyLayerIds).toEqual(["empty-draw", "empty-text"]);
    expect(view.activeBlendMode).toBe("overlay");
  });
});

describe("Layer workflow UI components", () => {
  it("supports blend hover preview/revert and effect/manuscript recovery in StudioLayerEffectsStackPanel", () => {
    const onChange = vi.fn();
    const onPreviewBlendMode = vi.fn();
    const onCommitBlendMode = vi.fn();
    const onRestoreTrashEntry = vi.fn();
    const glow = createDefaultLayerEffect("glow", "fx-glow-1");

    const { container, rerender } = render(
      <StudioLayerEffectsStackPanel
        stack={{ effects: [glow] }}
        onChange={onChange}
        blendMode="source-over"
        onPreviewBlendMode={onPreviewBlendMode}
        onCommitBlendMode={onCommitBlendMode}
        deletedTrashEntries={[
          {
            entryId: "trash-ms-1",
            kind: "manuscript",
            pageKey: "page-1",
            label: "1화 스케치 원고",
            deletedAtIso: "2026-12-06T12:00:00.000Z",
            items: [],
          },
        ]}
        onRestoreTrashEntry={onRestoreTrashEntry}
      />,
    );

    const addBtn = screen.getByRole("button", { name: "발광 효과 추가" });
    expect(addBtn.className).toContain("min-h-11");

    // Delete existing effect so it lands in internal effect recovery trash
    fireEvent.click(screen.getByRole("button", { name: "효과 삭제" }));
    expect(onChange).toHaveBeenCalledWith({ effects: [] });
    rerender(
      <StudioLayerEffectsStackPanel
        stack={{ effects: [] }}
        onChange={onChange}
        blendMode="source-over"
        onPreviewBlendMode={onPreviewBlendMode}
        onCommitBlendMode={onCommitBlendMode}
        deletedTrashEntries={[
          {
            entryId: "trash-ms-1",
            kind: "manuscript",
            pageKey: "page-1",
            label: "1화 스케치 원고",
            deletedAtIso: "2026-12-06T12:00:00.000Z",
            items: [],
          },
        ]}
        onRestoreTrashEntry={onRestoreTrashEntry}
      />,
    );

    const details = container.querySelector<HTMLDetailsElement>('[data-studio-effects-blend-and-trash="true"]');
    expect(details).not.toBeNull();
    details!.open = true;

    const multiplyBtn = container.querySelector<HTMLButtonElement>('[data-studio-effects-blend-option="multiply"]')!;
    fireEvent.mouseEnter(multiplyBtn);
    expect(onPreviewBlendMode).toHaveBeenCalledWith("multiply");
    fireEvent.mouseLeave(multiplyBtn.parentElement!);
    expect(onPreviewBlendMode).toHaveBeenCalledWith(null);
    fireEvent.click(multiplyBtn);
    expect(onCommitBlendMode).toHaveBeenCalledWith("multiply");

    fireEvent.click(screen.getByRole("button", { name: "효과 복구" }));
    expect(onChange).toHaveBeenLastCalledWith({ effects: [glow] });

    fireEvent.click(screen.getByRole("button", { name: "원고 복구" }));
    expect(onRestoreTrashEntry).toHaveBeenCalledWith("trash-ms-1");
  });

  it("renders 44px maintenance drawer in StudioLayerNavigatorBatchBar", () => {
    const onDeleteEmptyLayers = vi.fn();
    const onToggleLayerSolo = vi.fn();
    const onPreviewBlendMode = vi.fn();
    const onCommitBlendMode = vi.fn();
    const onRestoreDeletedEntry = vi.fn();

    const { container } = render(
      <StudioLayerNavigatorBatchBar
        selectedIds={["line"]}
        outsideSelectionCount={0}
        batchSelectedIds={["line"]}
        batchShowIds={["line"]}
        batchUnlockIds={["line"]}
        batchShowBlockedCount={0}
        batchUnlockBlockedCount={0}
        mutationDisabled={false}
        readOnly={false}
        reorderDisabled={false}
        reorderUnavailableReason={undefined}
        batchMergeFallbackNote={null}
        flattenVisibleFallbackNote={null}
        mergeFallbackNoteId="m"
        flattenFallbackNoteId="f"
        actionPopoverId="pop"
        actionTargetKind={null}
        onAction={vi.fn()}
        onOpenActionMenu={vi.fn()}
        emptyLayerCount={2}
        onDeleteEmptyLayers={onDeleteEmptyLayers}
        soloLayerId={null}
        onToggleLayerSolo={onToggleLayerSolo}
        activeBlendMode="source-over"
        onPreviewBlendMode={onPreviewBlendMode}
        onCommitBlendMode={onCommitBlendMode}
        recentlyDeletedEntries={[
          {
            entryId: "trash-layer-1",
            kind: "layer",
            pageKey: "page-1",
            label: "지워진 톤",
            deletedAtIso: "2026-12-06T12:00:00.000Z",
            items: [],
          },
        ]}
        onRestoreDeletedEntry={onRestoreDeletedEntry}
      />,
    );

    const deleteEmptyBtn = container.querySelector<HTMLButtonElement>('[data-studio-layer-delete-empty-btn="true"]')!;
    expect(deleteEmptyBtn.className).toContain("min-h-11");
    fireEvent.click(deleteEmptyBtn);
    expect(onDeleteEmptyLayers).toHaveBeenCalledTimes(1);

    const soloBtn = container.querySelector<HTMLButtonElement>('[data-studio-layer-batch-solo-btn="true"]')!;
    expect(soloBtn.className).toContain("min-h-11");
    fireEvent.click(soloBtn);
    expect(onToggleLayerSolo).toHaveBeenCalledWith("line");

    const screenOption = container.querySelector<HTMLButtonElement>(`[data-studio-blend-hover-option="${STUDIO_LAYER_BLEND_MODE_OPTIONS[2]!.id}"]`)!;
    fireEvent.mouseEnter(screenOption);
    expect(onPreviewBlendMode).toHaveBeenCalledWith(STUDIO_LAYER_BLEND_MODE_OPTIONS[2]!.id);
    fireEvent.click(screenOption);
    expect(onCommitBlendMode).toHaveBeenCalledWith(STUDIO_LAYER_BLEND_MODE_OPTIONS[2]!.id);

    fireEvent.click(screen.getByRole("button", { name: "복구" }));
    expect(onRestoreDeletedEntry).toHaveBeenCalledWith("trash-layer-1");
  });

  it("integrates Alt+Click solo, Delete Empty Layers, and Trash Recovery in StudioLayerNavigator", () => {
    const actions: StudioLayerNavigatorAction[] = [];
    const { container } = render(
      <StudioLayerNavigator
        items={SAMPLE_ITEMS}
        groups={[]}
        selectedIds={["line"]}
        pageKey="page-1"
        localHiddenIds={new Set()}
        onToggleLocalHidden={vi.fn()}
        onSelectionChange={vi.fn()}
        onAction={(action) => actions.push(action)}
      />,
    );

    // 1. Alt+Click toggles local solo mode
    const rows = Array.from(container.querySelectorAll<HTMLElement>('[data-studio-layer-row="true"]'));
    const lineRow = rows.find((el) => el.textContent?.includes("선화"))!;
    const bgRow = rows.find((el) => el.textContent?.includes("배경 채색"))!;
    fireEvent.click(lineRow, { altKey: true });
    expect(lineRow.getAttribute("data-studio-layer-local-hidden")).toBe("false");
    expect(bgRow.getAttribute("data-studio-layer-local-hidden")).toBe("true");

    // Alt+Click again exits solo mode
    fireEvent.click(lineRow, { altKey: true });
    expect(bgRow.getAttribute("data-studio-layer-local-hidden")).toBe("false");

    // 2. Delete empty layers records into recently deleted trash and emits delete-items
    const maintenanceDetails = screen.getByTestId("layer-navigator-maintenance-details") as HTMLDetailsElement;
    maintenanceDetails.open = true;
    const deleteEmptyBtn = screen.getByRole("button", { name: /빈 레이어 일괄 삭제 \(2\)/u });
    expect(deleteEmptyBtn.className).toContain("min-h-11");
    fireEvent.click(deleteEmptyBtn);

    expect(actions[0]).toEqual({ type: "delete-items", ids: ["empty-text", "empty-draw"] });
    expect(screen.getAllByText(/빈 레이어 2개/u).length).toBeGreaterThanOrEqual(1);

    // 3. Restoring from trash emits fallback restore action and removes entry from trash
    const restoreBtn = screen.getAllByRole("button", { name: /복구/u })[0]!;
    fireEvent.click(restoreBtn);
    expect(actions[1]).toEqual({
      type: "create-group",
      seedIds: [],
      name: "빈 레이어 2개",
      activateForDrawing: true,
    });
  });
});
