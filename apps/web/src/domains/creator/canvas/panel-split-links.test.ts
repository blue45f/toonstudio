import { describe, expect, it, vi } from "vitest";

import { planStudioSplitFrameSelected } from "../cuttoon-edit/studio-host-canvas-element-helpers";
import { bindStudioCuttoonStagePointersUp } from "../studio-cuttoon-editor/studio-cuttoon-stage-pointers-up";

import { relinkStudioSplitPanel } from "./panel-split-links";

import type { StudioCuttoonStagePointersApi } from "../studio-cuttoon-editor/studio-cuttoon-stage-pointers-api";
import type { StudioCuttoonStagePointersHost } from "../studio-cuttoon-editor/studio-cuttoon-stage-pointers-types";
import type { DrawEl, El, FrameEl } from "../studio-element-model";

type Cut = Extract<El, { type: "frame" }>;

const panel: Cut = { id: "panel", type: "frame", x: 0, y: 0, width: 200, height: 200 };
/** 가운데가 (x, y)인 획. */
const at = (id: string, x: number, y: number, link: Pick<DrawEl, "frameClipId"> = { frameClipId: "panel" }): DrawEl => ({
  id, type: "draw", kind: "freehand", points: [x - 10, y - 5, x + 10, y + 5], stroke: "#111111", strokeWidth: 2, ...link,
});
const linksOf = (elements: readonly El[]) => Object.fromEntries(elements.filter(({ type }) => type === "draw").map(({ id, frameClipId }) => [id, frameClipId]));

const cutsOf = (elements: readonly El[]) => elements.filter((element): element is Cut => element.type === "frame").toSorted((a, b) => a.y - b.y || a.x - b.x);

/** 캔버스에 가로줄을 그어 `panel`을 나눈 뒤의 요소들. */
function splitAcrossCanvas(elements: El[], y = 100): El[] {
  const commit = vi.fn((_next: El[]) => true);
  const values: Record<string, unknown> = {
    elements, elementById: new Map(elements.map((element) => [element.id, element])), groups: [], panelGutter: 20, commit,
    panelSplitDragRef: { current: { targetFrameId: "panel", start: { x: -10, y } } },
    panelSplitLastLineRef: { current: { a: { x: -10, y }, b: { x: 210, y } } },
    drawingPointerTransportRef: { current: { getSession: () => null, consumeHandledNativeEnd: () => false } },
    liquifyHandledNativeEndEventsRef: { current: new WeakSet() }, pixelSelectionHandledNativeEndEventsRef: { current: new WeakSet() },
    stopQuickShapeTracking: vi.fn(), flushPanelSplitPreview: vi.fn(), setSelectedId: vi.fn(), setPanelSplitPreview: vi.fn(),
  };
  const host = new Proxy(values, {
    get(target, property: string) {
      if (!(property in target) && property.endsWith("Ref")) target[property] = { current: null };
      return target[property];
    },
  }) as unknown as StudioCuttoonStagePointersHost;
  const api = {} as StudioCuttoonStagePointersApi;
  bindStudioCuttoonStagePointersUp(host, api);
  api.onStageUp({ evt: { pointerId: 1, pointerType: "mouse" }, target: { getStage: () => null } } as unknown as Parameters<typeof api.onStageUp>[0]);
  return commit.mock.calls[0]?.[0] ?? [];
}

/** 비율로 `panel`을 나눈 뒤의 요소들. */
function splitByRatio(elements: El[], orientation: "horizontal" | "vertical" = "horizontal", gutter = 20): El[] | null {
  let count = 0;
  const [cut] = elements.filter((element): element is Cut => element.id === "panel");
  return planStudioSplitFrameSelected({
    frame: cut!, orientation, panelSplitRatio: 50, panelGutter: gutter, elements, groups: [], allocateId: () => `half-${++count}`,
  })?.elements ?? null;
}

const WAYS = [
  { way: "비율로 나누면", split: (elements: El[]) => splitByRatio(elements) ?? [] },
  { way: "줄을 그어 나누면", split: (elements: El[]) => splitAcrossCanvas(elements) },
];

describe("컷을 나눈 뒤의 연결", () => {
  it.each([
    { orientation: "horizontal" as const, elements: [at("first", 100, 30), at("second", 100, 170), at("gap", 100, 66)], links: { first: "half-1", second: "half-2", gap: "half-2" } },
    { orientation: "vertical" as const, elements: [at("first", 30, 100), at("second", 170, 100), at("gap", 57, 100)], links: { first: "half-1", second: "half-2", gap: "half-1" } },
  ])("비율로 나누면($orientation) 가운데가 든 쪽, 여백이면 가까운 쪽에 연결한다", ({ orientation, elements, links }) => {
    let count = 0;
    const split = planStudioSplitFrameSelected({
      frame: panel, orientation, panelSplitRatio: 30, panelGutter: 20, elements: [panel, ...elements, at("free", 100, 30, {}), at("other", 100, 30, { frameClipId: "other-panel" })],
      groups: [], allocateId: () => `half-${++count}`,
    });
    expect(linksOf(split?.elements ?? [])).toEqual({ ...links, free: undefined, other: "other-panel" });
  });

  it("비스듬히 나눈 컷은 두 쪽의 상자가 겹쳐도 실제 모양으로 가른다", () => {
    const upper: FrameEl = { ...panel, id: "upper", points: [0, 0, 200, 0, 0, 200] };
    const lower: FrameEl = { ...panel, id: "lower", points: [200, 0, 200, 200, 0, 200] };
    const elements = [at("in-upper", 60, 60), at("in-lower", 140, 140), at("near-edge", 90, 100), at("outside", 230, 230)];
    expect(linksOf(relinkStudioSplitPanel(elements, "panel", upper, lower))).toEqual({
      "in-upper": "upper", "in-lower": "lower", "near-edge": "upper", outside: "lower",
    });
  });

  it("컷 밖에 있는 요소는 변의 연장선이 아니라 변까지의 거리로 고르고, 거리가 같으면 앞쪽에 연결한다", () => {
    const upper: FrameEl = { ...panel, id: "upper", width: 40, height: 40 };
    const lower: FrameEl = { ...panel, id: "lower", x: 150, y: 60, width: 40, height: 40 };
    // 위쪽 컷의 아랫변을 늘이면 (140, 42)를 지나지만, 가까운 것은 아래쪽 컷이다.
    const elements = [at("beside-line", 140, 42), at("middle", 95, 50)];
    expect(linksOf(relinkStudioSplitPanel(elements, "panel", upper, lower))).toEqual({ "beside-line": "lower", middle: "upper" });
  });

  it("캔버스에 선을 그어 나누면 같은 커밋에서 다시 연결한다", () => {
    const next = splitAcrossCanvas([panel, at("top", 100, 30), at("bottom", 100, 170)]);
    const [upper, lower] = cutsOf(next);
    expect(linksOf(next)).toEqual({ top: upper?.id, bottom: lower?.id });
    expect(upper?.id).not.toBe("panel");
  });
});

describe("컷에 담겨 있던 그림", () => {
  it.each(WAYS)("$way 가운데가 간격에 놓인 그림도 가까운 쪽 컷에 담긴다", ({ split }) => {
    const elements: El[] = [panel, at("centre", 100, 103, {}), at("top", 100, 30, {}), { ...at("open", 100, 100, {}), noClip: true }, at("outside", 100, 260, {})];
    const next = split(elements), [, lower] = cutsOf(next);
    // 자리로 담을 컷을 알 수 있는 그림과, 처음부터 컷에 담기지 않은 그림은 건드리지 않는다.
    expect(linksOf(next)).toEqual({ centre: lower?.id, top: undefined, open: undefined, outside: undefined });
  });

  it.each(WAYS)("$way 컷을 가득 채운 그림도 컷 밖으로 드러나지 않는다", ({ split }) => {
    const cover: DrawEl = { id: "cover", type: "draw", kind: "rect", points: [-40, -10, 240, 230], stroke: "#111111", strokeWidth: 0, fill: "#0000ff" };
    const next = split([panel, cover]), [upper, lower] = cutsOf(next);
    expect([upper?.id, lower?.id]).toContain(linksOf(next).cover);
  });
});

describe("나뉜 컷의 모습", () => {
  it.each(WAYS)("$way 두 컷이 나눈 컷의 순서에 들어가 안의 그림을 가리지 않는다", ({ split }) => {
    const elements: El[] = [at("behind", 100, 30, {}), panel, at("top", 100, 30), at("loose", 100, 170, {})];
    const order = split(elements).map((element) => (element.type === "frame" ? "cut" : element.id));
    expect(order).toEqual(["behind", "cut", "cut", "top", "loose"]);
  });

  it.each(WAYS)("$way 테두리, 바탕, 이름, 이야기 메모와 AI 사용 기록이 남는다", ({ split }) => {
    const look = {
      name: "골목", bg: "data:image/png;base64,AA==", bgColor: "#101010", stroke: "#ff0000", strokeWidth: 6, dashStyle: "dashed", opacity: 0.9,
      storyBeat: { type: "setup", summary: "비가 온다" }, aiProvenance: { provider: "local", model: "m" },
    } as unknown as Partial<Cut>;
    const cuts = cutsOf(split([{ ...panel, ...look }]));
    expect(cuts).toHaveLength(2);
    for (const cut of cuts) expect(cut).toMatchObject(look);
  });

  it.each(WAYS)("$way 기운 컷은 기운 변을 지킨다", ({ split }) => {
    const slanted: Cut = { ...panel, points: [40, 0, 200, 0, 160, 200, 0, 200] };
    const [upper, lower] = cutsOf(split([slanted]));
    expect([upper?.points?.length, lower?.points?.length]).toEqual([8, 8]);
    expect([upper?.x, upper?.width, lower?.x, lower?.width]).toEqual([22, 178, 0, 178]);
    expect([upper?.height, lower?.height]).toEqual([90, 90]);
  });

  it("모서리를 다시 고치는 원본은 전체 모양을 적은 것이라 나뉜 컷에 남기지 않는다", () => {
    const vertices = [[0, 0], [200, 0], [200, 200], [0, 200]].map(([x = 0, y = 0]) => ({ x, y, cornerRadius: 0 }));
    const editable: Cut = { ...panel, points: [0, 0, 200, 0, 200, 200, 0, 200], editableFrame: { version: 1, vertices } };
    for (const { split } of WAYS) for (const cut of cutsOf(split([editable]))) expect("editableFrame" in cut).toBe(false);
  });

  it("나눈 두 컷과 간격을 더하면 나누기 전의 크기다", () => {
    const [upper, lower] = cutsOf(splitByRatio([{ ...panel, height: 201 }]) ?? []);
    expect(lower!.y + lower!.height).toBe(201);
    expect(upper!.height + lower!.height + 20).toBe(201);
  });

  it("간격을 빼면 한쪽이 너무 작아질 때는 나누지 않는다", () => {
    expect(splitByRatio([{ ...panel, height: 100 }], "horizontal", 120)).toBeNull();
    expect(splitByRatio([{ ...panel, width: 60 }], "vertical", 20)).toBeNull();
  });
});
