import { afterEach, describe, expect, it, vi } from "vitest";

import { runStudioSaveElementAsEmeresLibraryItem } from "../cuttoon-edit/studio-host-project-save-export-helpers";
import { alignStudioSelection, type StudioAlignMode } from "./studio-align-selected";

import type { BubbleEl, DrawEl, El, FrameEl } from "../studio-element-model";

const [WIDTH, HEIGHT] = [720, 1080];
/** 왼쪽 아래로 꼬리까지 한 번에 그린 선. 대사 상자보다 사방으로 넓다. */
const DRAWN = [120, 200, 220, 150, 330, 190, 320, 300, 210, 340, 130, 380, 150, 320, 110, 260];

const line = (id = "line", dx = 0): DrawEl => ({
  id, type: "draw", kind: "freehand", mode: "pen", points: DRAWN.map((value, index) => value + (index % 2 === 0 ? dx : 0)), stroke: "#111111", strokeWidth: 3,
});
/** 같은 선을 테두리로 쓰는 말풍선. 상자는 대사가 놓일 안쪽만 가리킨다. */
const balloon = (id = "balloon", dx = 0): BubbleEl => ({
  id, type: "bubble", variant: "speech", text: "대사", x: 140 + dx, y: 200, width: 130, height: 100, fill: "#ffffff", textFill: "#111111", rotation: 0, tail: "none",
  customShapePoints: DRAWN.map((value, index) => value - (index % 2 === 0 ? 140 : 200)),
});
/** 화면에 그려지는 선의 점. */
const drawn = (element: El): number[] => (element.type === "draw" ? element.points
  : (element as BubbleEl).customShapePoints!.map((value, index) => value + (index % 2 === 0 ? (element as BubbleEl).x : (element as BubbleEl).y)));

/** 편집기의 정렬을 그대로 불러 바뀐 원고를 돌려준다. */
function align(mode: StudioAlignMode, elements: El[], { together = false, group = null as string | null } = {}): El[] {
  let next = elements;
  alignStudioSelection(mode, {
    elements, marqueeIds: together ? elements.filter(({ type }) => type !== "frame").map(({ id }) => id) : [],
    selected: elements.find(({ type }) => type !== "frame"), groups: [], activeGroupIdRef: { current: null }, canvasW: WIDTH, canvasH: HEIGHT,
    completeSelectedGroupId: () => group, commit: (changed) => { next = changed; }, setError: (message) => { throw new Error(message); },
    patchEl: (id, patch) => { next = next.map((element) => (element.id === id ? { ...element, ...patch } as El : element)); },
  });
  return next;
}

describe("직접 만든 윤곽의 말풍선 정렬", () => {
  const modes = ["left", "hcenter", "right", "top", "vcenter", "bottom"] as const;

  it.each(modes)("말풍선으로 바꾸기 전의 획과 같은 자리에 맞는다: %s", (mode) => {
    expect(drawn(align(mode, [balloon()])[0]!)).toEqual(drawn(align(mode, [line()])[0]!));
  });

  it.each(modes)("컷 안에서도, 여럿이나 그룹을 함께 고를 때도 획과 같다: %s", (mode) => {
    const cut = { id: "cut", type: "frame", x: 60, y: 120, width: 400, height: 420, stroke: "#111111", strokeWidth: 2 } as unknown as FrameEl;
    expect(drawn(align(mode, [cut, balloon()])[1]!)).toEqual(drawn(align(mode, [cut, line()])[1]!));
    for (const group of [null, "group"]) {
      const [first, second] = [align(mode, [balloon("a"), balloon("b", 260)], { together: true, group }), align(mode, [line("a"), line("b", 260)], { together: true, group })];
      expect(first.map(drawn), String(group)).toEqual(second.map(drawn));
    }
  });

  it("담길 컷은 대사 상자로 정한다. 테두리가 옆 컷으로 넘어가도 원래 컷에 맞춘다", () => {
    const cut = (id: string, x: number, width: number) => ({ id, type: "frame", x, y: 100, width, height: 300, stroke: "#111111", strokeWidth: 2 }) as unknown as FrameEl;
    const [, , moved] = align("right", [cut("near", 140, 160), cut("far", 300, 300), balloon()]);
    expect(Math.max(...drawn(moved!).filter((_, index) => index % 2 === 0))).toBe(300);
  });
});

describe("이메레스로 저장", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("직접 만든 말풍선은 대사 상자가 아니라 그린 테두리까지 담는다", async () => {
    vi.stubGlobal("prompt", () => "내 틀");
    const toDataURL = vi.fn((_area: Record<string, number>) => "data:image/png;base64,AA==");
    const saveEmeresItem = vi.fn(async (_item: { width: number; height: number }) => undefined);
    await runStudioSaveElementAsEmeresLibraryItem({
      elId: "balloon", elementById: new Map<string, El>([["balloon", balloon()]]), stageRef: { current: { toDataURL, draw: () => undefined } as never }, effScale: 0.5,
      revokeStudioRasterHandoffRef: { current: () => undefined }, readStageInDocumentView: (_stage, read) => read(), setSelectedId: () => undefined,
      hideContextMenu: () => undefined, saveEmeresItem: saveEmeresItem as never, setError: (message) => { throw new Error(String(message)); },
      groupBlockedMessage: "", saveFailedMessage: "",
    });
    expect(toDataURL.mock.calls[0]![0]).toMatchObject({ x: 55, y: 75, width: 110, height: 115 });
    expect(saveEmeresItem.mock.calls[0]![0]).toMatchObject({ width: 220, height: 230 });
  });
});
