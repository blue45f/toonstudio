// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { StudioStageLike } from "../canvas/studio-stage-handle-types";
import { runStudioPixelSelectionPointerSessionFinish, type StudioPixelDragSession } from "../studio-cuttoon-edit/studio-host-liquify-and-selection-pointer-helpers";
import type { El, ImageEl } from "../studio-element-model";
import { appendStudioPagesHistorySnapshot } from "../studio-pending-stroke-durability";
import { beginSelectionDrag } from "../studio-selection-tools";
import { applyGapRepairStroke } from "./studio-gap-repair-pen";
import { useStudioGapRepairPen } from "./use-studio-gap-repair-pen";

vi.mock("./studio-gap-repair-pen", () => ({ applyGapRepairStroke: vi.fn() }));
afterEach(() => { cleanup(); vi.resetAllMocks(); });
const original: ImageEl = { id: "ink", type: "image", src: "original", x: 0, y: 0, width: 10, height: 10, rotation: 0 };
function openPen() {
  const current = { current: [original] as El[] };
  let history = [current.current];
  const documentOwnsUndo = { current: false };
  const options = {
    selectedId: original.id, selectedIdRef: { current: original.id }, currentPageId: "page", masterEditMode: false,
    activeElementsRef: current, captureStudioMutationTicket: () => 1, canApplyStudioMutation: () => true,
    isLatestLayerContentMutationLocked: () => false, announceDrawingShortcut: vi.fn(), setError: vi.fn(),
    pixelSelectionDocumentHistoryOwnsLatestEditRef: documentOwnsUndo,
    patchEl: vi.fn((_id: string, patch: Partial<El>) => {
      current.current = [{ ...original, ...patch } as El];
      history = appendStudioPagesHistorySnapshot(history, history.length - 1, current.current).history;
      return true;
    }),
  };
  const { result } = renderHook(() => useStudioGapRepairPen(options));
  act(() => { expect(result.current.arm()).toBe(true); });
  const selectionHistory = vi.fn(() => true);
  const session = (): StudioPixelDragSession => ({
    elId: original.id, frame: original, operation: "subtract", pointerId: 1, magneticField: null,
    drag: beginSelectionDrag("brush", "subtract", { x: 0.2, y: 0.3 }, 0.1),
  });
  const release = (cancelled = false) => {
    const drag = { current: session() as StudioPixelDragSession | null };
    const input = { pointerEvent: { pointerId: 1 } as PointerEvent, cancelled, pixelDragRef: drag,
      stage: { setPointersPositions() {}, getRelativePointerPosition: () => ({ x: 8, y: 6 }) } as unknown as StudioStageLike,
      pixelSelRef: { current: null }, setPixelSel: vi.fn(), releaseCapture: vi.fn(), clearPreview: vi.fn(),
      finishBrushStroke: result.current.finish, commitSelectionState: selectionHistory,
    };
    act(() => {
      expect(runStudioPixelSelectionPointerSessionFinish(input)).toBe(true);
      expect(runStudioPixelSelectionPointerSessionFinish(input)).toBe(false);
    });
  };
  return { release, current, documentOwnsUndo, selectionHistory, options, result, history: () => history };
}
it("포인터를 놓으며 마지막 좌표까지 포함한 한 획을 기록하고 문서 Undo 한 단계로 원본을 복원한다", async () => {
  vi.mocked(applyGapRepairStroke).mockResolvedValue("repaired");
  const pen = openPen();
  pen.release();
  await waitFor(() => expect(pen.options.patchEl).toHaveBeenCalledOnce());
  const stroke = vi.mocked(applyGapRepairStroke).mock.calls[0]![1];
  expect(stroke.subpaths[0]).toMatchObject({ kind: "brush", mode: "add", points: [{ x: 0.2, y: 0.3 }, { x: 0.8, y: 0.6 }] });
  expect(pen.documentOwnsUndo.current).toBe(true);
  expect(pen.selectionHistory).not.toHaveBeenCalled();
  const snapshots = pen.history();
  expect(snapshots).toHaveLength(2);
  expect(snapshots.at(-1)?.[0]).toMatchObject({ src: "repaired" });
  expect(snapshots.at(-2)?.[0]).toEqual(original);
});
it("취소·빈 획·원본이 변경된 비동기 결과는 Undo를 만들지 않는다", async () => {
  const pen = openPen();
  pen.release(true);
  expect(applyGapRepairStroke).not.toHaveBeenCalled();
  vi.mocked(applyGapRepairStroke).mockResolvedValueOnce(null);
  pen.release();
  await waitFor(() => expect(pen.result.current.busy).toBe(false));
  let complete!: (src: string) => void;
  vi.mocked(applyGapRepairStroke).mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
  pen.release();
  await waitFor(() => expect(complete).toBeTypeOf("function"));
  pen.current.current = [{ ...original, src: "new" }];
  await act(async () => complete("stale"));
  expect(pen.options.patchEl).not.toHaveBeenCalled();
  expect(pen.history()).toHaveLength(1);
});
