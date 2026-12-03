import { describe, expect, it, vi } from "vitest";

import {
  drawStudioSelectionBorder,
  type StudioSelectionBorderDrawIo,
  type StudioSelectionBorderDrawModel,
} from "./studio-selection-border-draw-apply";
import { parseStudioSelectionBorderHexColor } from "./studio-selection-border-draw";

import type { El } from "../studio-element-model";
import type { PixelSelection } from "../studio-selection-tools";

type FakeImage = { readonly naturalWidth: number; readonly naturalHeight: number };

const selection: PixelSelection = { subpaths: [], featherPx: 0, invert: true };

function imageLayer(overrides: Record<string, unknown> = {}): El {
  return { id: "img", type: "image", x: 0, y: 0, width: 40, height: 20, src: "data:image/png;base64,AAA", flipped: true, ...overrides } as El;
}

function model(overrides: Partial<StudioSelectionBorderDrawModel> = {}): StudioSelectionBorderDrawModel {
  const element = imageLayer();
  return {
    selected: element,
    selectedReadableImageSource: element.type === "image" ? element.src : undefined,
    pixelSel: selection,
    elements: [element],
    groups: [],
    masterEditMode: false,
    activeSurfaceReviewLocked: false,
    collaborationDocumentLocked: false,
    commit: vi.fn(() => true),
    resetPixelSelectionState: vi.fn(),
    ...overrides,
  } as StudioSelectionBorderDrawModel;
}

function io(coverage = new Uint8ClampedArray(8).fill(255)) {
  const fake = {
    loadImage: vi.fn(async (): Promise<FakeImage> => ({ naturalWidth: 4, naturalHeight: 2 })),
    coverage: vi.fn(async () => coverage),
    compose: vi.fn(async (_image: FakeImage, _overlay: Uint8ClampedArray<ArrayBuffer>, _signal: AbortSignal) => "data:image/png;base64,NEW"),
    resolveColor: vi.fn(parseStudioSelectionBorderHexColor),
  } satisfies StudioSelectionBorderDrawIo<FakeImage>;
  return fake;
}

const options = { widthPx: 4, placement: "outside", canvasEdge: false, color: "#102030" } as const;

describe("선택 테두리 그리기 반영", () => {
  it("자연 크기·뒤집기로 덮임을 계산해 색을 입혀 굽고 commit 한 번으로 바꾼 뒤 선택 이력을 새로 만든다", async () => {
    const current = model();
    const fake = io();
    await expect(drawStudioSelectionBorder(() => current, options, new AbortController().signal, fake)).resolves.toBe("applied");
    expect(fake.coverage).toHaveBeenCalledWith({
      width: 4, height: 2, widthPx: 4, placement: "outside", canvasEdge: false, selection, flipX: true, flipY: false,
    }, expect.any(AbortSignal));
    const overlay = fake.compose.mock.calls[0]![1];
    expect([...overlay.subarray(0, 4)]).toEqual([16, 32, 48, 255]);
    expect(current.commit).toHaveBeenCalledWith([expect.objectContaining({ id: "img", src: "data:image/png;base64,NEW" })]);
    expect(current.resetPixelSelectionState).toHaveBeenCalledWith(selection);
  });

  it("그릴 테두리가 없거나 그 사이 그림·선택이 바뀌면 반영하지 않는다", async () => {
    const signal = new AbortController().signal;
    const empty = model();
    await expect(drawStudioSelectionBorder(() => empty, options, signal, io(new Uint8ClampedArray(8)))).resolves.toBe("empty");
    expect(empty.commit).not.toHaveBeenCalled();

    const start = model();
    const changedSrc = model({ elements: [imageLayer({ src: "data:image/png;base64,OTHER" })] });
    let reads = 0;
    await expect(drawStudioSelectionBorder(() => (reads++ === 0 ? start : changedSrc), options, signal, io())).resolves.toBe("stale");
    expect(changedSrc.commit).not.toHaveBeenCalled();

    const changedSelection = model({ pixelSel: { ...selection } });
    reads = 0;
    await expect(drawStudioSelectionBorder(() => (reads++ === 0 ? start : changedSelection), options, signal, io())).resolves.toBe("stale");
    expect(changedSelection.commit).not.toHaveBeenCalled();
  });

  it("잠긴 레이어·검토 잠금·거절된 commit·읽을 수 없는 색과 대상은 알맞게 끝낸다", async () => {
    const signal = new AbortController().signal;
    const locked = imageLayer({ locked: true });
    await expect(drawStudioSelectionBorder(() => model({ selected: locked, elements: [locked] }), options, signal, io())).resolves.toBe("locked");
    await expect(drawStudioSelectionBorder(() => model({ activeSurfaceReviewLocked: true }), options, signal, io())).resolves.toBe("locked");
    const lockedLater = model({ collaborationDocumentLocked: true });
    const start = model();
    let reads = 0;
    await expect(drawStudioSelectionBorder(() => (reads++ === 0 ? start : lockedLater), options, signal, io())).resolves.toBe("locked");
    await expect(drawStudioSelectionBorder(() => model({ commit: vi.fn(() => false) }), options, signal, io())).resolves.toBe("refused");
    const noColor = io();
    noColor.resolveColor.mockReturnValue(null);
    await expect(drawStudioSelectionBorder(() => model(), options, signal, noColor)).resolves.toBe("failed");
    await expect(drawStudioSelectionBorder(() => model({ pixelSel: null }), options, signal, io())).resolves.toBe("failed");
    await expect(drawStudioSelectionBorder(() => model({ selected: null }), options, signal, io())).resolves.toBe("failed");
    const broken = io();
    broken.coverage.mockRejectedValue(new Error("Worker 없음"));
    await expect(drawStudioSelectionBorder(() => model(), options, signal, broken)).resolves.toBe("failed");
  });

  it("취소하면 굽거나 반영하지 않는다", async () => {
    const controller = new AbortController();
    const current = model();
    const fake = io();
    fake.coverage.mockImplementation(async () => {
      controller.abort();
      return new Uint8ClampedArray(8).fill(255);
    });
    await expect(drawStudioSelectionBorder(() => current, options, controller.signal, fake)).resolves.toBe("cancelled");
    expect(fake.compose).not.toHaveBeenCalled();
    expect(current.commit).not.toHaveBeenCalled();
  });
});
