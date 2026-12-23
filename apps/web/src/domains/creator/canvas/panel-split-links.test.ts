import { describe, expect, it, vi } from "vitest";

import { planStudioSplitFrameSelected } from "../cuttoon-edit/studio-host-canvas-element-helpers";
import { bindStudioCuttoonStagePointersUp } from "../studio-cuttoon-editor/studio-cuttoon-stage-pointers-up";

import { relinkStudioSplitPanel } from "./panel-split-links";

import type { StudioCuttoonStagePointersApi } from "../studio-cuttoon-editor/studio-cuttoon-stage-pointers-api";
import type { StudioCuttoonStagePointersHost } from "../studio-cuttoon-editor/studio-cuttoon-stage-pointers-types";
import type { DrawEl, El, FrameEl } from "../studio-element-model";

const panel: FrameEl = { id: "panel", type: "frame", x: 0, y: 0, width: 200, height: 200 };
/** 가운데가 (x, y)인 획. */
const at = (id: string, x: number, y: number, link: Pick<DrawEl, "frameClipId"> = { frameClipId: "panel" }): DrawEl => ({
  id, type: "draw", kind: "freehand", points: [x - 10, y - 5, x + 10, y + 5], stroke: "#111111", strokeWidth: 2, ...link,
});
const linksOf = (elements: readonly El[]) => Object.fromEntries(elements.filter(({ type }) => type === "draw").map(({ id, frameClipId }) => [id, frameClipId]));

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
    expect(linksOf(split.elements)).toEqual({ ...links, free: undefined, other: "other-panel" });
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
    const elements: El[] = [panel, at("top", 100, 30), at("bottom", 100, 170)];
    const commit = vi.fn((_next: El[]) => true);
    const values: Record<string, unknown> = {
      elements, elementById: new Map(elements.map((element) => [element.id, element])), groups: [], panelGutter: 20, commit,
      panelSplitDragRef: { current: { targetFrameId: "panel", start: { x: -10, y: 100 } } },
      panelSplitLastLineRef: { current: { a: { x: -10, y: 100 }, b: { x: 210, y: 100 } } },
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
    const [next = []] = commit.mock.calls[0] ?? [];
    const [upper, lower] = next.filter((element): element is FrameEl => element.type === "frame").toSorted((a, b) => a.y - b.y);
    expect(linksOf(next)).toEqual({ top: upper?.id, bottom: lower?.id });
    expect(upper?.id).not.toBe("panel");
  });
});
