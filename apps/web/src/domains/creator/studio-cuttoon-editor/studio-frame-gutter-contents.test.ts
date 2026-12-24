import { describe, expect, it, vi } from "vitest";

import {
  beginStudioGutterDrag,
  runStudioCommitVerticalGapDrag,
  runStudioPreviewSharedGutterDrag,
  runStudioPreviewVerticalGapDrag,
} from "../cuttoon-edit/studio-host-element-layout-helpers";
import { studioDrawElementToCrdtStroke } from "../live/studio-crdt-draw-bridge";
import { studioElementToCrdtSceneElement } from "../live/studio-crdt-page-bridge";
import { planSharedGutterSegments } from "../studio-frame-folder";

import type { El, FrameEl } from "../studio-element-model";

const frame = (id: string, x: number, y: number, width: number, height: number, extra: Partial<FrameEl & El> = {}) =>
  ({ id, type: "frame", x, y, width, height, ...extra }) as FrameEl & El;
const image = (id: string, x: number, y: number, extra: Partial<El> = {}) =>
  ({ id, type: "image", src: "data:image/png;base64,AA==", x, y, width: 100, height: 100, rotation: 0, ...extra }) as El;
const bubble = (id: string, x: number, y: number, extra: Partial<El> = {}) =>
  ({ id, type: "bubble", variant: "speech", text: "여기!", x, y, width: 120, height: 80, fill: "#fff", textFill: "#111", rotation: 0, ...extra }) as El;
const stroke = (id: string, points: number[], extra: Partial<El> = {}) =>
  ({ id, type: "draw", kind: "freehand", points, stroke: "#111111", strokeWidth: 4, ...extra }) as El;

/** 손잡이를 `delta`만큼 끌었을 때 원고에 들어가는 요소. */
function drag(elements: readonly El[], axis: "h" | "v" | "d", delta: number, gap = false) {
  const visible = elements.filter((element): element is FrameEl & El => element.type === "frame" && !element.hidden);
  const segment = planSharedGutterSegments(visible).find((candidate) => candidate.axis === axis)!;
  const commit = vi.fn<(next: El[], key: string) => void>();
  (gap ? runStudioPreviewVerticalGapDrag : runStudioPreviewSharedGutterDrag)(beginStudioGutterDrag(elements, segment, 1000), delta, commit);
  expect(commit).toHaveBeenCalledOnce();
  const next = commit.mock.calls[0]![0];
  return { next, byId: Object.fromEntries(next.map((element) => [element.id, element])) as Record<string, El> };
}

describe("컷 사이 손잡이가 데려가는 것", () => {
  const top = frame("top", 40, 0, 640, 300);
  const bottom = frame("bottom", 40, 340, 640, 300);

  it("위아래 간격을 벌리면 아래 컷 안의 숨긴 그림과 숨긴 획도 함께 내려간다", () => {
    const { byId } = drag([
      top, bottom, image("ink", 100, 400), image("rough", 100, 400, { hidden: true }),
      stroke("rough-line", [120, 420, 160, 480], { hidden: true }), image("above", 100, 100, { hidden: true }),
    ], "h", 60, true);
    expect(byId.ink).toMatchObject({ y: 460 });
    expect(byId.rough).toMatchObject({ y: 460, hidden: true });
    expect(byId["rough-line"]).toMatchObject({ points: [120, 480, 160, 540], hidden: true });
    expect(byId.above).toMatchObject({ y: 100 });
  });

  it("컷 밖에 숨겨 둔 그림과 숨긴 컷도 아래에 있으면 함께 내려간다", () => {
    const { byId } = drag([
      top, bottom, frame("spare", 40, 700, 640, 300, { hidden: true }), image("spare-ink", 100, 800),
      image("note", 100, 1100, { hidden: true }),
    ], "h", 60, true);
    expect(byId.spare).toMatchObject({ y: 760, height: 300, hidden: true });
    expect(byId["spare-ink"]).toMatchObject({ y: 860 });
    expect(byId.note).toMatchObject({ y: 1160 });
  });

  it("말풍선 꼬리를 고정한 점은 그 점이 놓인 컷을 따라간다", () => {
    const { byId } = drag([
      top, bottom,
      bubble("inside", 300, 420, { tailAnchorPoint: { x: 360, y: 560 }, extraTailAnchorPoints: [{ x: 420, y: 600 }, { x: 200, y: 120 }] }),
      bubble("from-above", 300, 100, { tailAnchorPoint: { x: 200, y: 500 } }),
      bubble("to-above", 300, 360, { tailAnchorPoint: { x: 200, y: 200 } }),
    ], "h", 60, true);
    expect(byId.inside).toMatchObject({
      y: 480, tailAnchorPoint: { x: 360, y: 620 }, extraTailAnchorPoints: [{ x: 420, y: 660 }, { x: 200, y: 120 }],
    });
    expect(byId["from-above"]).toMatchObject({ y: 100, tailAnchorPoint: { x: 200, y: 560 } });
    expect(byId["to-above"]).toMatchObject({ y: 420, tailAnchorPoint: { x: 200, y: 200 } });
  });

  it("좌우 간격과 사선 간격도 숨긴 것과 꼬리의 점을 함께 옮긴다", () => {
    const inside = [
      image("rough", 400, 100, { hidden: true }),
      bubble("say", 420, 220, { tailAnchorPoint: { x: 460, y: 340 } }),
    ];
    const across = drag([frame("left", 0, 0, 300, 400), frame("right", 324, 0, 300, 400), ...inside], "v", 20).byId;
    expect(across.rough).toMatchObject({ x: 420, y: 100 });
    expect(across.say).toMatchObject({ x: 440, tailAnchorPoint: { x: 480, y: 340 } });

    const stacked = drag([frame("up", 0, 0, 600, 90), frame("down", 0, 114, 600, 400), ...inside], "h", 20).byId;
    expect(stacked.rough).toMatchObject({ x: 400, y: 120 });
    expect(stacked.say).toMatchObject({ y: 240, tailAnchorPoint: { x: 460, y: 360 } });

    const slanted = drag([
      frame("a", 0, 0, 250, 400, { points: [0, 0, 250, 0, 150, 400, 0, 400] }),
      frame("b", 160, 0, 440, 400, { points: [100, 0, 440, 0, 440, 400, 0, 400] }), ...inside,
    ], "d", 10).byId as Record<string, El & { x: number; y: number; tailAnchorPoint?: { x: number; y: number } }>;
    const moved = { x: slanted.rough!.x - 400, y: slanted.rough!.y - 100 };
    expect(Math.hypot(moved.x, moved.y)).toBeCloseTo(10, 5);
    expect(slanted.say!.tailAnchorPoint!.x).toBeCloseTo(460 + moved.x, 5);
    expect(slanted.say!.tailAnchorPoint!.y).toBeCloseTo(340 + moved.y, 5);
  });

  it("거울로 그린 획은 대칭 축도 함께 옮겨 두 쪽이 벌어지지 않는다", () => {
    const symmetry = { type: "vertical", centerX: 474, centerY: 200 } as const;
    const { byId } = drag([
      frame("left", 0, 0, 300, 400), frame("right", 324, 0, 300, 400), stroke("wings", [400, 100, 440, 160], { symmetry }),
    ], "v", 20);
    expect(byId.wings).toMatchObject({ points: [420, 100, 460, 160], symmetry: { type: "vertical", centerX: 494, centerY: 200 } });
  });

  it("컷에 이어 둔 그림은 가운데가 컷 밖에 있어도 그 컷을 따라간다", () => {
    const { byId } = drag([
      top, bottom, image("linked", 100, 620, { frameClipId: "bottom" }), image("linked-up", 100, 360, { frameClipId: "top" }),
    ], "h", 60, true);
    expect(byId.linked).toMatchObject({ y: 680 });
    expect(byId["linked-up"]).toMatchObject({ y: 360 });
  });

  it("잠근 레이어는 지금처럼 컷과 함께 움직이고 잠긴 채로 남는다", () => {
    const { byId } = drag([top, bottom, image("paint", 100, 400, { locked: true })], "h", 60, true);
    expect(byId.paint).toMatchObject({ y: 460, locked: true });
  });

  it("옮긴 뒤의 요소는 모두 함께 그리는 원고에 저장된다", () => {
    const { next } = drag([
      top, bottom, stroke("line", [120, 420, 160, 480], { hidden: true, pressures: [0.4, 0.9] }),
      bubble("say", 300, 420, { tailAnchorPoint: { x: 360, y: 560 }, extraTailAnchorPoints: [{ x: 420, y: 600 }] }),
    ], "h", 60.25, true);
    for (const element of next) {
      expect(() => (element.type === "draw"
        ? studioDrawElementToCrdtStroke("page", element as Parameters<typeof studioDrawElementToCrdtStroke>[1])
        : studioElementToCrdtSceneElement("page", element as Parameters<typeof studioElementToCrdtSceneElement>[1]))).not.toThrow();
    }
  });
});

describe("간격을 벌려 아래 컷이 페이지 밖으로 나가면", () => {
  /** 손잡이를 놓았을 때 정해지는 페이지 높이. */
  const heightAfter = (bottomY: number, delta: number, pageHeight: number): number => {
    const elements = [frame("top", 40, 0, 640, 300), frame("bottom", 40, bottomY, 640, 300)];
    const commitCoalesced = vi.fn((_next: El[], _key: string, _patch?: { readonly canvasH: number }) => undefined);
    runStudioCommitVerticalGapDrag({
      sessionRef: { current: beginStudioGutterDrag(elements, planSharedGutterSegments(elements).find(({ axis }) => axis === "h")!, pageHeight) },
      delta, commitCoalesced, announceDrawingShortcut: vi.fn(),
    });
    expect(commitCoalesced).toHaveBeenCalledOnce();
    return commitCoalesced.mock.calls[0]![2]?.canvasH ?? pageHeight;
  };

  it("페이지를 정수 높이로 늘리고, 들어맞으면 높이를 그대로 둔다", () => {
    expect(heightAfter(340.4, 100, 700)).toBe(765);
    expect(heightAfter(340.4, 100, 1200.5)).toBe(1200.5);
  });
});
