import { describe, expect, it, vi } from "vitest";

import {
  useStudioSelectionTransform as createStudioSelectionTransform,
} from "./studio-selection-transform-controller";

import type { StudioSelectionTransformOptions } from "./studio-selection-transform-controller";
import type { LayerGroup } from "../layer/layers";
import type { El, ImageEl } from "../studio-element-model";

function image(id: string, x: number, overrides: Partial<ImageEl> = {}): ImageEl {
  return {
    id,
    type: "image",
    src: "data:image/png;base64,AA==",
    x,
    y: 0,
    width: 40,
    height: 20,
    rotation: 0,
    ...overrides,
  } as ImageEl;
}

function setup(elements: El[], marqueeIds: string[], groups: LayerGroup[] = []) {
  const commit = vi.fn(() => true);
  const commitCoalesced = vi.fn();
  const patchEl = vi.fn();
  const setError = vi.fn();
  const announceDrawingShortcut = vi.fn();
  const options: StudioSelectionTransformOptions = {
    elements,
    selectedId: null,
    selected: null,
    marqueeIds,
    groups,
    activeGroupIdRef: { current: null },
    canvasW: 720,
    canvasH: 2_000,
    completeSelectedGroupId: () => null,
    commit,
    commitCoalesced,
    patchEl,
    reorderSelectedElements: vi.fn(),
    setError,
    announceDrawingShortcut,
  };
  return {
    transform: createStudioSelectionTransform(options),
    commit,
    commitCoalesced,
    patchEl,
    setError,
    announceDrawingShortcut,
  };
}

const stroke = (id: string, extra: Partial<El> = {}): El =>
  ({ id, type: "draw", kind: "freehand", mode: "pen", brush: "pen", stroke: "#111111", strokeWidth: 4, sampleSpacing: 1, points: [0, 0, 40, 40], opacity: 1, ...extra }) as unknown as El;

describe("선택 불투명도", () => {
  const sketch: LayerGroup = { id: "sketch", name: "밑그림" };
  const inLayer = { groupId: "sketch" };

  it("레이어를 통째로 골랐으면 획은 그대로 두고 레이어 한 장에 건다", () => {
    const elements = [stroke("a", inLayer), stroke("b", inLayer), stroke("다른 레이어")];
    const { transform, commit, announceDrawingShortcut } = setup(elements, ["a", "b"], [sketch]);
    transform.applyFigmaSelectionLayoutPatch({ opacity: 0.3 });
    expect(commit).toHaveBeenCalledExactlyOnceWith(elements, { groups: [{ ...sketch, compositePath: [{ id: "layer:sketch", opacity: 0.3 }] }] });
    expect(announceDrawingShortcut).toHaveBeenCalledWith("밑그림 레이어 · 불투명도 30%");
  });

  it("일부만 골랐으면 획마다 고르게 걸고, 지우개 획은 그대로 둔다", () => {
    const elements = [stroke("a", inLayer), stroke("b", inLayer), stroke("지우개", { ...inLayer, mode: "eraser", brush: undefined }), stroke("c", inLayer)];
    const { transform, commit } = setup(elements, ["a", "b", "지우개"], [sketch]);
    transform.applyFigmaSelectionLayoutPatch({ opacity: 0.3 });
    const dimmed = { opacity: 0.3, paintModel: "layered-flow-v1" };
    expect(commit).toHaveBeenCalledExactlyOnceWith([{ ...elements[0], ...dimmed }, { ...elements[1], ...dimmed }, elements[2], elements[3]], undefined);
  });
});

describe("studio selection transform controller", () => {
  it("refuses numeric transforms that include a hidden member", () => {
    const a = image("a", 0);
    const b = { ...image("b", 60), hidden: true } as El;
    const { transform, commit, setError } = setup([a, b], ["a", "b"]);

    transform.applyFigmaSelectionLayoutPatch({ width: 160 });

    expect(commit).not.toHaveBeenCalled();
    expect(setError).toHaveBeenCalledWith(expect.stringContaining("숨긴 레이어"));
  });

  it("commits one atomic group resize and announces the completed action", () => {
    const a = image("a", 0);
    const b = image("b", 60);
    const { transform, commit, patchEl, setError, announceDrawingShortcut } = setup(
      [a, b],
      ["a", "b"],
    );

    transform.applyFigmaSelectionLayoutPatch({ width: 200, resizeAnchor: "center" });

    expect(commit).toHaveBeenCalledTimes(1);
    expect(patchEl).not.toHaveBeenCalled();
    expect(setError).toHaveBeenLastCalledWith(null);
    expect(announceDrawingShortcut).toHaveBeenCalledWith(
      expect.stringContaining("전체 크기를 조절"),
    );
  });

  it("reports an all-or-nothing failure instead of partially rotating a frame selection", () => {
    const picture = image("a", 0);
    const frame = {
      id: "f",
      type: "frame",
      x: 60,
      y: 0,
      width: 40,
      height: 40,
    } as unknown as El;
    const { transform, commit, setError } = setup([picture, frame], ["a", "f"]);

    transform.applyFigmaSelectionLayoutPatch({ rotation: 30 });

    expect(commit).not.toHaveBeenCalled();
    expect(setError).toHaveBeenCalledWith(expect.stringContaining("원자적으로 적용"));
  });
});
