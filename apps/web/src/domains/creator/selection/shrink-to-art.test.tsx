// @vitest-environment jsdom

/** «축소 선택»이 지어낸 그림의 숫자를 보이지 않고, 작가의 그림에서 지금 선택을 외곽선에 맞게 줄이는지 지킨다. */

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { hangulOnScreen, showStudioIn } from "../__fixtures__/studio-english-screen.test-support";
import { emptyPixelSelection, pointInSelection, rectSelectionPolygon, type PixelSelection } from "../studio-selection-tools";
import { StudioSelectionToolsPanel } from "../StudioSelectionToolsPanel";
import { StudioSelectionWorkbenchPanel } from "../StudioSelectionWorkbenchPanel";

import { shrinkSelectionToArt } from "./shrink-to-art";

import type { ComponentProps } from "react";

const loadImage = vi.hoisted(() => vi.fn());
vi.mock("../workspace/flood-fill", async (original) => ({ ...await original<object>(), loadFloodFillSourceImage: loadImage }));

const SIZE = 40;
const INK = [20, 20, 20, 255];
/** 흰 종이에 네모 윤곽 둘. 왼쪽 네모의 위 변에는 2픽셀 틈이 있다. */
function paper(): Uint8ClampedArray {
  const data = new Uint8ClampedArray(SIZE * SIZE * 4).fill(255);
  const box = (left: number, gap: boolean) => {
    for (let at = 0; at <= 10; at += 1) {
      if (!gap || at < 5 || at > 6) data.set(INK, (12 * SIZE + left + at) * 4);
      data.set(INK, (22 * SIZE + left + at) * 4);
      data.set(INK, ((12 + at) * SIZE + left) * 4);
      data.set(INK, ((12 + at) * SIZE + left + 10) * 4);
    }
  };
  box(6, true);
  box(24, false);
  return data;
}
const loose = (...boxes: readonly (readonly [number, number, number, number])[]): PixelSelection => ({
  ...emptyPixelSelection(), featherPx: 3,
  subpaths: boxes.map(([left, top, right, bottom]) => ({ mode: "add", points: rectSelectionPolygon({ x: left / SIZE, y: top / SIZE }, { x: right / SIZE, y: bottom / SIZE }) })),
});
const maskOf = (selection: PixelSelection) => {
  const data = new Uint8ClampedArray(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y += 1) for (let x = 0; x < SIZE; x += 1) if (pointInSelection(selection, { x: (x + 0.5) / SIZE, y: (y + 0.5) / SIZE })) data[(y * SIZE + x) * 4 + 3] = 255;
  return data;
};
/** 그림을 먼저, 선택 마스크를 다음에 읽는 캔버스. */
function canvas(picture: Uint8ClampedArray, selection: PixelSelection) {
  const transforms: number[][] = [];
  const reads = [picture, maskOf(selection)];
  const context = new Proxy({}, {
    get: (_target, key) => key === "getImageData" ? () => ({ data: reads.shift()! }) : key === "setTransform" ? (...at: number[]) => { transforms.push(at); } : () => undefined,
    set: () => true,
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as unknown as ReturnType<typeof HTMLCanvasElement.prototype.getContext>);
  return transforms;
}
const shrink = (selection: PixelSelection, picture = paper(), patch: Partial<Parameters<typeof shrinkSelectionToArt>[0]> = {}) => {
  const transforms = canvas(picture, selection);
  return shrinkSelectionToArt({ src: "art.png", selection, closeGapPx: 2, targetMode: "transparent-or-surrounding", ...patch }).then((result) => ({ result, transforms }));
};
const at = (selection: PixelSelection | null, x: number, y: number) => pointInSelection(selection, { x: (x + 0.5) / SIZE, y: (y + 0.5) / SIZE });

const workbench = (props: Partial<ComponentProps<typeof StudioSelectionWorkbenchPanel>> = {}) => {
  const onCommitSelection = vi.fn();
  const view = render(<StudioSelectionWorkbenchPanel selection={loose([2, 8, 20, 26])} operation="replace" imageSource="art.png" scopeKey="art" storage={null} displayWidth={SIZE} displayHeight={SIZE} onCommitSelection={onCommitSelection} {...props} />);
  return { ...view, onCommitSelection };
};
const press = async (name: string) => { await act(async () => { fireEvent.click(screen.getByRole("button", { name })); await vi.dynamicImportSettled(); await new Promise((done) => setTimeout(done, 40)); }); };

beforeEach(() => { loadImage.mockResolvedValue({ naturalWidth: SIZE, naturalHeight: SIZE }); });
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  showStudioIn("ko");
});

describe("선택을 그림 외곽선에 맞게 줄이기", () => {
  it("따로 두른 두 피사체에 저마다 맞추고, 끊긴 선 안쪽과 페더를 지킨다", async () => {
    const { result } = await shrink(loose([2, 8, 20, 26], [21, 8, 38, 26]));
    if (result.kind !== "fitted") throw new Error(result.kind);
    expect([at(result.selection, 4, 10), at(result.selection, 21, 15), at(result.selection, 36, 25)]).toEqual([false, false, false]);
    expect([at(result.selection, 6, 15), at(result.selection, 11, 17), at(result.selection, 24, 15), at(result.selection, 29, 17)]).toEqual([true, true, true, true]);
    expect(result.selection.featherPx).toBe(3);
  });

  it("줄일 배경이 없거나 그림이 없으면 선택을 바꾸지 않고 알린다", async () => {
    // 왼쪽은 빨강, 오른쪽은 파랑이라 테두리에서 배경색을 정할 수 없다.
    const twoColors = Uint8ClampedArray.from({ length: SIZE * SIZE * 4 }, (_, index) => ([(index >> 2) % SIZE < 20 ? 255 : 0, 0, (index >> 2) % SIZE < 20 ? 0 : 255, 255][index % 4]!));
    expect((await shrink(loose([2, 8, 38, 26]), twoColors)).result.kind).toBe("unchanged");
    expect((await shrink(loose([1, 28, 38, 38]))).result.kind).toBe("empty");
  });

  it("뒤집힌 그림은 보이는 방향으로 읽는다", async () => {
    const { transforms } = await shrink(loose([2, 8, 20, 26]), paper(), { flipX: true });
    expect(transforms[0]).toEqual([-1, 0, 0, 1, SIZE, 0]);
  });
});

describe("선택 작업대의 축소 선택", () => {
  it("단추를 누르면 줄인 선택을 한 번에 되돌릴 수 있는 일로 남긴다", async () => {
    const { onCommitSelection } = workbench();
    canvas(paper(), loose([2, 8, 20, 26]));
    await press("외곽선에 맞게 줄이기");
    expect(onCommitSelection).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ featherPx: 3 }), "shrink");
    expect(at(onCommitSelection.mock.calls[0]![0], 4, 10)).toBe(false);
    expect(screen.getByText(/외곽선에 맞게 줄였어요/u)).toBeTruthy();
  });

  it("할 수 없으면 까닭을 말하고 선택을 그대로 둔다", async () => {
    showStudioIn("en");
    const { onCommitSelection, container } = workbench({ selection: loose([1, 28, 38, 38]) });
    canvas(paper(), loose([1, 28, 38, 38]));
    await press("Shrink to fit");
    expect(onCommitSelection).not.toHaveBeenCalled();
    expect(screen.getByText(/Nothing but background/u)).toBeTruthy();
    loadImage.mockRejectedValue(new Error("이미지를 불러오지 못했어요."));
    await press("Shrink to fit");
    expect(screen.getByText(/Couldn't shrink the selection/u)).toBeTruthy();
    expect(hangulOnScreen(container)).toEqual([]);
  });

  it("선택이나 그림이 없으면 누를 수 없고, 지어낸 숫자를 보이는 칸은 없다", () => {
    workbench({ selection: null });
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "외곽선에 맞게 줄이기" }).disabled).toBe(true);
    cleanup();
    workbench({ imageSource: null });
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "외곽선에 맞게 줄이기" }).disabled).toBe(true);
    cleanup();
    const actions = Object.fromEntries(["onPickTool", "onCombineModeChange", "onFeatherChange", "onToggleInvert", "onUndoSubpath", "onClearSelection", "onSelectAll", "onApplyAdjust"].map((name) => [name, vi.fn()]));
    render(<StudioSelectionToolsPanel {...actions as unknown as ComponentProps<typeof StudioSelectionToolsPanel>} selection={loose([2, 8, 20, 26])} activeTool={null} combineMode="add" />);
    expect(document.body.textContent).not.toMatch(/밀착|판정 면적/u);
  });
});
