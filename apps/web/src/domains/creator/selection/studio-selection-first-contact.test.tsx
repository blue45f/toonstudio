// @vitest-environment jsdom
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { runStudioMagicWandSelectOnTarget } from "../cuttoon-edit/studio-host-pixel-selection-helpers";
import { useRasterRetouchGestureSlice, type RasterRetouchGestureSliceDeps } from "../cuttoon-editor/slices/useRasterRetouchGestureSlice";
import type { StudioCuttoonStagePointersApi } from "../studio-cuttoon-editor/studio-cuttoon-stage-pointers-api";
import { bindStudioCuttoonStagePointersDownPixel } from "../studio-cuttoon-editor/studio-cuttoon-stage-pointers-down-pixel";
import type { StudioCuttoonStagePointersHost } from "../studio-cuttoon-editor/studio-cuttoon-stage-pointers-types";
import type { ImageEl } from "../studio-element-model";
import { createPixelSelectionHistory } from "../workspace/pixel-selection-session-history";

const scan = vi.hoisted(() => vi.fn());
vi.mock("../project/page-editor-runtime-loaders", async (original) => ({
  ...await original<object>(),
  loadStudioPixelEditBrushRuntime: async () => ({ magicWandScanFromImage: scan }),
}));
afterEach(() => {
  cleanup();
  scan.mockReset();
});

const image = (id: string, x: number) => ({
  type: "image", id, src: id + ".png", x, y: 10, width: 100, height: 50, rotation: 0,
}) as ImageEl;
const a = image("a", 0);
const b = image("b", 200);
const pos = { x: 220, y: 30 };
const frame = { x: 200, y: 10, width: 100, height: 50, rotation: 0 };

function press(pixelTool: "wand" | "quick-select", selected: ImageEl | null, hit: "target" | "locked" | "none" = "target") {
  const api = {} as StudioCuttoonStagePointersApi;
  const run = vi.fn();
  const select = vi.fn();
  const reset = vi.fn();
  const hint = vi.fn();
  const auto = { current: null as string | null };
  const host = {
    selected, pixelTool, tool: "select", pixelToolGestureArmed: true, pixelToolArmed: Boolean(selected),
    elementById: new Map([[a.id, a], [b.id, b]]), pixelSelectionAutoTargetRef: auto,
    acquirePixelSelectionAutoTarget: () => ({ kind: hit, id: b.id }),
    setMarqueeIds: vi.fn(), setSelectedId: select, setError: hint,
    resetPixelSelectionHistoryState: reset, runMagicWandSelect: run, runQuickSelectionStroke: run,
  };
  bindStudioCuttoonStagePointersDownPixel(host as unknown as StudioCuttoonStagePointersHost, api);
  const target = { getParent: () => null, getStage: () => ({ getRelativePointerPosition: () => pos }) };
  expect(api.tryStageDownPixel({ target }, new PointerEvent("pointerdown"))).toBe(true);
  return { run, select, reset, hint, auto };
}

describe.each(["wand", "quick-select"] as const)("%s 첫 입력", (tool) => {
  it.each([null, a])("포인터가 닿은 그림의 좌표와 원본을 함께 넘긴다 (%j)", (selected) => {
    const { run, select, reset, auto } = press(tool, selected);
    expect(select).toHaveBeenCalledWith(b.id);
    expect(auto.current).toBe(b.id);
    expect(run).toHaveBeenCalledExactlyOnceWith(b, pos, frame);
    expect(reset).toHaveBeenCalledExactlyOnceWith(b.id, null);
    expect(reset.mock.invocationCallOrder[0]).toBeLessThan(run.mock.invocationCallOrder[0]);
  });

  it("같은 그림의 선택은 합치기와 빼기를 위해 유지한다", () => {
    const { run, select, reset } = press(tool, b);
    expect(run).toHaveBeenCalledExactlyOnceWith(b, pos, frame);
    expect(select).not.toHaveBeenCalled();
    expect(reset).not.toHaveBeenCalled();
  });

  it.each([
    [null, "locked"], [a, "locked"], [a, "none"],
  ] as const)("잠긴 그림이나 빈 곳에서 이전 그림의 끝 픽셀을 고르지 않는다 (%j, %s)", (selected, hit) => {
    const { run, select, reset, hint } = press(tool, selected, hit);
    expect(hint).toHaveBeenCalledOnce();
    expect(run).not.toHaveBeenCalled();
    expect(select).not.toHaveBeenCalled();
    expect(reset).not.toHaveBeenCalled();
  });
});

it("자동 획득을 마친 뒤 늦게 도착한 결과도 그때 선택된 그림에만 기록한다", () => {
  const historyRef = { current: createPixelSelectionHistory(a.id) };
  const history = vi.fn();
  const fillSelectionStateSlice = {
    pixelSelectionHistoryRef: historyRef, pixelSelRef: { current: null }, setPixelSelectionHistory: history,
    setPixelSel: vi.fn(), pixelSelectionDocumentHistoryOwnsLatestEditRef: { current: false },
    releasedStrokes: { cancelAll: vi.fn() }, retouchLiveRef: { current: null }, liquifyLiveRef: { current: null },
  };
  const { result, rerender } = renderHook((id: string | null) => useRasterRetouchGestureSlice({
    editorNavigationCrdtSlice: { activePage: { elements: [a, b] } }, workspacePersistenceSlice: { selectedId: id },
    filterBrushStateSlice: {}, fillSelectionStateSlice,
  } as unknown as RasterRetouchGestureSliceDeps), { initialProps: a.id as string | null });
  const original = result.current;
  original.pixelSelectionAutoTargetRef.current = b.id;
  original.resetPixelSelectionHistoryState(b.id, null);
  rerender(b.id);
  original.pixelSelectionAutoTargetRef.current = null;
  expect(original.activePixelSelectionElementId()).toBe(b.id);
  original.commitPixelSelectionState({ subpaths: [], featherPx: 0, invert: true }, "magic-wand");
  expect(historyRef.current.ownerElementId).toBe(b.id);
  expect(historyRef.current.past).toHaveLength(1);
  rerender(null);
  expect(original.activePixelSelectionElementId()).toBeNull();
});

it("회전된 그림에서 마술봉은 보이는 지점을 기준으로 원본의 좌표를 읽는다", async () => {
  const target = { ...b, rotation: 90 };
  scan.mockRejectedValueOnce(new Error("좌표 확인"));
  await runStudioMagicWandSelectOnTarget({
    target, pos: { x: 180, y: 35 }, frame: { ...frame, rotation: 90 },
    activeSurfaceReviewLockedRef: { current: false }, groups: [], wandTolerance: 16, pixelCombine: "replace",
    pixelWandRunIdRef: { current: 0 }, pixelWandActiveRunIdRef: { current: null },
    captureStudioMutationTicket: vi.fn(), canApplyStudioMutation: () => true, activePixelSelectionElementId: () => b.id,
    commitPixelSelectionState: vi.fn(), setPixelBusy: vi.fn(), setError: vi.fn(), pointNotFoundMessage: "없음",
  });
  expect(scan.mock.calls[0][0]).toBe("b.png");
  expect(scan.mock.calls[0][1]).toBeCloseTo(0.25);
  expect(scan.mock.calls[0][2]).toBeCloseTo(0.4);
});
