// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  EMPTY_STUDIO_SAVED_SELECTION_LIBRARY,
  encodeStudioSavedSelectionLibrary,
  STUDIO_SAVED_SELECTION_MAX_SERIALIZED_LENGTH,
  type StudioSavedSelectionLibrary,
  upsertStudioSavedSelection,
} from "../workspace/saved-selections";
import { StudioSelectionWorkbenchPanel } from "../StudioSelectionWorkbenchPanel";
import { emptyPixelSelection, rectSelectionPolygon, type PixelSelection } from "../studio-selection-tools";

const worker = vi.hoisted(() => ({ run: vi.fn(), dispose: vi.fn() }));
vi.mock("../color/color-range-worker-client", () => ({ createStudioColorRangeWorkerSession: () => worker }));
const selection: PixelSelection = {
  ...emptyPixelSelection(),
  subpaths: [{ mode: "add", points: rectSelectionPolygon({ x: 0.2, y: 0.2 }, { x: 0.8, y: 0.8 }) }],
};
const result: PixelSelection = { ...selection, featherPx: 4 };
const base = { selection, operation: "replace" as const, imageSource: null, scopeKey: "image", storage: null, displayWidth: 2560, displayHeight: 1280 };
let resolveJob: (value: { execution: "worker"; selection: PixelSelection | null }) => void;

beforeEach(() => {
  worker.run.mockReset();
  worker.dispose.mockReset();
  worker.run.mockImplementation(() => new Promise((resolve) => { resolveJob = resolve; }));
});
afterEach(cleanup);

const apply = () => fireEvent.click(screen.getByRole("button", { name: "선택 영역을 테두리로 바꾸기" }));

describe("selection border workbench interaction", () => {
  it("프로젝트 재열기 한도를 넘는 선택 추가를 거절하고 이전 저장 목록과 현재 선택을 유지한다", () => {
    const largeSelection: PixelSelection = { ...emptyPixelSelection(), subpaths: [{ mode: "add", points:
      Array.from({ length: 40_000 }, (_, index) => ({
        x: 0.5 + 0.4 * Math.cos(index / 40_000 * Math.PI * 2),
        y: 0.5 + 0.4 * Math.sin(index / 40_000 * Math.PI * 2),
      })),
    }] };
    const first = upsertStudioSavedSelection(EMPTY_STUDIO_SAVED_SELECTION_LIBRARY, {
      id: "first", name: "보관", selection: largeSelection, now: 1,
    }).items[0];
    if (!first) throw new Error("유효한 원본 선택 fixture 없음");
    const library = { version: 1 as const, items: Array.from({ length: 8 }, (_, index) => ({
      ...first, id: `saved-${index}`, name: `보관 ${index}`,
    })) };
    const before = encodeStudioSavedSelectionLibrary(library);
    expect(before.length).toBeLessThan(STUDIO_SAVED_SELECTION_MAX_SERIALIZED_LENGTH);
    const save = vi.fn();
    const commit = vi.fn();
    render(<StudioSelectionWorkbenchPanel {...base} selection={largeSelection} savedSelections={library} onSaveSelections={save} onCommitSelection={commit} />);
    fireEvent.click(screen.getByRole("button", { name: "현재 픽셀 선택 저장" }));
    expect(save).not.toHaveBeenCalled();
    expect(commit).not.toHaveBeenCalled();
    expect(screen.getByText("저장한 선택 데이터가 허용 크기를 넘었어요. 기존에 저장한 선택을 정리한 뒤 다시 저장해 주세요.")).toBeTruthy();
    expect(screen.getByText("이 이미지 · 이 작품 · 8개")).toBeTruthy();
    expect(encodeStudioSavedSelectionLibrary(library)).toBe(before);
    fireEvent.click(screen.getByRole("button", { name: "보관 0 선택 불러오기" }));
    expect(commit).toHaveBeenCalledWith(first.selection, "restore-saved");
  });

  it("기기 저장소 없이 작품에 선택을 저장하고 다시 연 패널에서 복원한다", () => {
    const save = vi.fn<(library: StudioSavedSelectionLibrary) => void>();
    const commit = vi.fn();
    const view = render(<StudioSelectionWorkbenchPanel {...base} savedSelections={EMPTY_STUDIO_SAVED_SELECTION_LIBRARY} onSaveSelections={save} onCommitSelection={commit} />);
    fireEvent.click(screen.getByRole("button", { name: "현재 픽셀 선택 저장" }));
    expect(save).toHaveBeenCalledOnce();
    expect(screen.getByText("“선택 1” 선택을 이 작품에 추가했어요.")).toBeTruthy();
    const library = save.mock.calls[0]?.[0];
    if (!library) throw new Error("작품에 반영할 선택 목록이 없습니다.");
    view.unmount();
    render(<StudioSelectionWorkbenchPanel {...base} selection={null} savedSelections={library} onSaveSelections={save} onCommitSelection={commit} />);
    fireEvent.click(screen.getByRole("button", { name: "선택 1 선택 불러오기" }));
    expect(commit).toHaveBeenCalledExactlyOnceWith(selection, "restore-saved");
    expect(screen.getByText("이 이미지 · 이 작품 · 1개")).toBeTruthy();
  });

  it("기기에만 저장한 선택은 같은 이미지에서 다시 열어 불러온다", () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => { values.set(key, value); },
    };
    const commit = vi.fn();
    const props = { ...base, storage, onCommitSelection: commit };
    const view = render(<StudioSelectionWorkbenchPanel {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "현재 픽셀 선택 저장" }));
    expect(screen.getByText("“선택 1” 선택을 이 기기에 저장했어요.")).toBeTruthy();
    view.unmount();
    const other = render(<StudioSelectionWorkbenchPanel {...props} selection={null} scopeKey="other" />);
    expect(screen.queryByRole("button", { name: "선택 1 선택 불러오기" })).toBeNull();
    other.unmount();
    render(<StudioSelectionWorkbenchPanel {...props} selection={null} />);
    expect(screen.getByText("이 이미지 · 이 기기 · 1개")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "선택 1 선택 불러오기" }));
    expect(commit).toHaveBeenCalledExactlyOnceWith(selection, "restore-saved");
  });

  it("한글 조합 확정과 키 반복은 건너뛰고 다음 Enter로 한 번만 추가한다", () => {
    const save = vi.fn();
    render(<StudioSelectionWorkbenchPanel {...base} onSaveSelections={save} onCommitSelection={vi.fn()} />);
    const input = screen.getByRole("textbox", { name: "저장할 선택 이름" });
    fireEvent.compositionStart(input);
    fireEvent.change(input, { target: { value: "우비" } });
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.compositionEnd(input);
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.keyDown(input, { key: "Enter", isComposing: true });
    fireEvent.keyDown(input, { key: "Enter", keyCode: 229 });
    expect(save).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.keyDown(input, { key: "Enter", repeat: true });
    expect(save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      items: [expect.objectContaining({ name: "우비", selection })],
    }));
  });

  it.each(["", "   "])("선택 이름이 %j이면 저장 버튼과 Enter 모두 작동하지 않는다", (value) => {
    const save = vi.fn();
    render(<StudioSelectionWorkbenchPanel {...base} onSaveSelections={save} onCommitSelection={vi.fn()} />);
    const input = screen.getByRole("textbox", { name: "저장할 선택 이름" });
    fireEvent.change(input, { target: { value } });
    const button = screen.getByRole("button", { name: "현재 픽셀 선택 저장" });
    expect(button).toHaveProperty("disabled", true);
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.click(button);
    expect(save).not.toHaveBeenCalled();
    expect(screen.queryByText("저장할 선택 이름을 입력하세요.")).toBeNull();
  });

  it("작품에 추가하지 못해도 기기 저장으로 돌리지 않고 입력한 이름을 유지한다", () => {
    const save = vi.fn(() => { throw new Error("저장 불가"); });
    const storage = { getItem: () => null, setItem: vi.fn() };
    render(<StudioSelectionWorkbenchPanel {...base} storage={storage} onSaveSelections={save} onCommitSelection={vi.fn()} />);
    const input = screen.getByRole("textbox", { name: "저장할 선택 이름" });
    fireEvent.change(input, { target: { value: "눈동자" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(save).toHaveBeenCalledOnce();
    expect(storage.setItem).not.toHaveBeenCalled();
    expect(input).toHaveProperty("value", "눈동자");
    expect(screen.getByText(/작품에 선택을 저장하지 못했어요/)).toBeTruthy();
  });

  it("submits displayed width/placement, remains independent from image source, then commits one history intent", async () => {
    const commit = vi.fn();
    render(<StudioSelectionWorkbenchPanel {...base} onCommitSelection={commit} />);
    fireEvent.click(screen.getByRole("button", { name: "선택 테두리 중앙" }));
    fireEvent.change(screen.getByRole("spinbutton", { name: "테두리 두께 (px)" }), { target: { value: "12" } });
    apply();
    expect(worker.run).toHaveBeenCalledWith(expect.objectContaining({ kind: "selection-border", width: 2560, height: 1280, widthPx: 12, placement: "center", displayWidth: 2560, displayHeight: 1280 }), expect.objectContaining({ signal: expect.any(AbortSignal) }));
    expect((screen.getByRole("button", { name: "선택 영역을 테두리로 바꾸기" }) as HTMLButtonElement).disabled).toBe(true);
    await act(async () => resolveJob({ execution: "worker", selection: result }));
    expect(commit).toHaveBeenCalledExactlyOnceWith(result, "border");
    expect(worker.dispose).toHaveBeenCalledOnce();
    expect(screen.getByText(/중앙 테두리 12px를 선택했어요/)).toBeTruthy();
  });

  it.each(["selection", "source", "geometry", "lock", "scope"])("aborts and rejects a late result when %s changes", async (change) => {
    const commit = vi.fn();
    const view = render(<StudioSelectionWorkbenchPanel {...base} onCommitSelection={commit} />);
    apply();
    const signal = worker.run.mock.calls[0]![1].signal as AbortSignal;
    const next = {
      ...base,
      ...(change === "selection" ? { selection: result } : {}),
      ...(change === "source" ? { imageSource: "changed.png" } : {}),
      ...(change === "geometry" ? { displayWidth: 1280, displayHeight: 640 } : {}),
      ...(change === "lock" ? { busy: true } : {}),
      ...(change === "scope" ? { scopeKey: "another-image" } : {}),
    };
    view.rerender(<StudioSelectionWorkbenchPanel {...next} onCommitSelection={commit} />);
    expect(signal.aborted).toBe(true);
    await act(async () => resolveJob({ execution: "worker", selection: result }));
    expect(commit).not.toHaveBeenCalled();
    expect(worker.dispose).toHaveBeenCalledOnce();
  });

  it("cancels on unmount and preserves the selection if the worker fails", async () => {
    const commit = vi.fn();
    const view = render(<StudioSelectionWorkbenchPanel {...base} onCommitSelection={commit} />);
    apply();
    const signal = worker.run.mock.calls[0]![1].signal as AbortSignal;
    view.unmount();
    expect(signal.aborted).toBe(true);
    await act(async () => resolveJob({ execution: "worker", selection: result }));
    expect(commit).not.toHaveBeenCalled();
    worker.run.mockRejectedValueOnce(new Error("테두리 계산 실패"));
    render(<StudioSelectionWorkbenchPanel {...base} onCommitSelection={commit} />);
    await act(async () => apply());
    expect(commit).not.toHaveBeenCalled();
    expect(screen.getByText("테두리 계산 실패")).toBeTruthy();
  });

  it.each([0, -1, NaN, Infinity])("disables invalid image geometry without crashing the other selection tools (%s)", (width) => {
    render(<StudioSelectionWorkbenchPanel {...base} displayWidth={width} onCommitSelection={vi.fn()} />);
    expect((screen.getByRole("button", { name: "선택 영역을 테두리로 바꾸기" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("이미지의 너비와 높이를 정한 뒤 테두리를 선택할 수 있어요.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "현재 픽셀 선택 저장" })).toBeTruthy();
  });
});
