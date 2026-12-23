// @vitest-environment jsdom

/** 문지르기·닷지/번·혼색 획이 펜을 대고, 긋고, 떼는 동안 무엇을 어떤 차례로 부르는지 실제 포인터 경로로 본다. */
import { afterEach, describe, expect, it } from "vitest";

import { createLiveStageStabilityHarness, createTestStagePointerEvent } from "./studio-cuttoon-stage-pointers-stability-fixture";

import type { StudioRetouchDragSession } from "../cuttoon-edit/studio-host-pixel-stroke-helpers";
import type { ImageEl } from "../studio-element-model";

const picture = { id: "pic", type: "image", src: "data:,", x: 10, y: 20, width: 200, height: 100, rotation: 0 } as ImageEl;
const TOOLS = [
  { tool: "smudge", armed: "smudgeArmed", drag: "smudgeDragRef", radius: "smudgeRadius", apply: "applySmudgeStroke", least: 2 },
  { tool: "dodge-burn", armed: "dodgeBurnArmed", drag: "dodgeBurnDragRef", radius: "dodgeBurnRadius", apply: "applyDodgeBurnStroke", least: 1 },
  { tool: "wet-mix", armed: "wetMixArmed", drag: "wetMixDragRef", radius: "wetMixRadius", apply: "applyWetMixStroke", least: 1 },
] as const;

type Harness = ReturnType<typeof createLiveStageStabilityHarness>;
let open: Harness | null = null;
afterEach(() => { open?.transport.dispose(); open = null; });

/** 도구 하나를 든 편집기. 부른 일을 차례대로 적는다. */
function openWith(entry: (typeof TOOLS)[number], selected: ImageEl | null = picture) {
  const calls: unknown[][] = [];
  const dragRef: { current: StudioRetouchDragSession | null } = { current: null };
  const h = createLiveStageStabilityHarness({
    host: {
      tool: "select", recentColors: [], selected, [entry.armed]: true, [entry.radius]: 20, [entry.drag]: dragRef,
      beginRetouchStroke: (tool: string, session: StudioRetouchDragSession) => { calls.push(["대기", tool, session === dragRef.current, session.points.length]); },
      schedulePaintRetouchStrokePreview: (session: StudioRetouchDragSession) => { calls.push(["긋기", session === dragRef.current, session.points.length]); },
      clearPaintRetouchStrokePreview: () => { calls.push(["자취 지우기"]); },
      [entry.apply]: (elId: string, points: readonly unknown[], session: StudioRetouchDragSession) => {
        calls.push(["저장", elId, points.length, session?.elId, session?.points.length]);
        return Promise.resolve();
      },
    },
  });
  open = h;
  const send = (type: "pointerdown" | "pointermove" | "pointerup", x: number, y: number, more: Partial<Parameters<typeof createTestStagePointerEvent>[1]> = {}) => {
    const event = createTestStagePointerEvent(type, { pointerId: 1, pointerType: "mouse", clientX: x, clientY: y, pressure: 0.5, timeStamp: 1000, ...more });
    h.stage.setPointersPositions(event);
    if (type === "pointerdown") h.pointers.onStageDown(h.stageEvent(event));
    else if (type === "pointermove") h.pointers.onStageMove(h.stageEvent(event));
    else h.pointers.onStageUp(h.stageEvent(event));
  };
  return { send, calls, dragRef };
}

describe.each(TOOLS)("$tool 획의 포인터 경로", (entry) => {
  it("펜을 대면 그림 안의 자리와 붓 크기로 획을 열고 화면 표시를 시작한다", () => {
    const { send, calls, dragRef } = openWith(entry);
    send("pointerdown", 110, 70);
    expect(dragRef.current).toEqual({
      elId: "pic", frame: { x: 10, y: 20, width: 200, height: 100, rotation: 0 }, points: [{ x: 0.5, y: 0.5 }], radiusNorm: 0.1,
    });
    expect(calls).toEqual([["대기", entry.tool, true, 1]]);
  });

  // 표시를 먼저 지우면 보이던 그림을 버리고 처음부터 다시 계산하게 되고, 그동안 획이 사라졌다 나타난다.
  it("떼면 보이던 획을 넘겨 저장을 시작한 다음에 표시를 지운다", () => {
    const { send, calls, dragRef } = openWith(entry);
    send("pointerdown", 40, 70);
    send("pointermove", 80, 70);
    send("pointermove", 120, 70);
    send("pointerup", 120, 70);
    expect(calls).toEqual([
      ["대기", entry.tool, true, 1], ["긋기", true, 2], ["긋기", true, 3], ["저장", "pic", 3, "pic", 3], ["자취 지우기"],
    ]);
    expect(dragRef.current).toBeNull();
  });

  it(`점이 ${entry.least}개보다 적으면 저장하지 않고 표시만 지운다`, () => {
    const { send, calls } = openWith(entry);
    send("pointerdown", 40, 70);
    send("pointerup", 40, 70);
    expect(calls.slice(1)).toEqual(entry.least > 1 ? [["자취 지우기"]] : [["저장", "pic", 1, "pic", 1], ["자취 지우기"]]);
  });

  it("펜이 보낸 필압을 점마다 적는다. 마우스와 손가락은 적지 않는다", () => {
    const { send, dragRef } = openWith(entry);
    send("pointerdown", 40, 70, { pointerType: "pen", pressure: 0.25 });
    send("pointermove", 80, 70, { pointerType: "pen", pressure: 0.75 });
    expect(dragRef.current!.points).toEqual([{ x: 0.15, y: 0.5, pressure: 0.25 }, { x: 0.35, y: 0.5, pressure: 0.75 }]);
    open!.transport.dispose();
    for (const pointerType of ["mouse", "touch"] as const) {
      const other = openWith(entry);
      other.send("pointerdown", 40, 70, { pointerType });
      other.send("pointermove", 80, 70, { pointerType });
      expect(other.dragRef.current!.points, pointerType).toEqual([{ x: 0.15, y: 0.5 }, { x: 0.35, y: 0.5 }]);
      open!.transport.dispose();
    }
  });

  // 화면은 1초에 60번 그리지만 펜은 그 사이에도 자리를 보낸다. 그것을 버리면 빠르게 돌린 획이 각진다.
  it("한 화면 사이에 펜이 지나간 자리를 모두 잇는다", () => {
    const { send, dragRef } = openWith(entry);
    const at = (x: number, y: number, pressure: number) =>
      createTestStagePointerEvent("pointermove", { pointerId: 1, pointerType: "pen", clientX: x, clientY: y, pressure, timeStamp: 1000 });
    send("pointerdown", 40, 70, { pointerType: "pen", pressure: 0.2 });
    send("pointermove", 120, 70, { pointerType: "pen", pressure: 0.8, coalesced: [at(60, 40, 0.4), at(90, 40, 0.6), at(120, 70, 0.8)] });
    expect(dragRef.current!.points).toEqual([
      { x: 0.15, y: 0.5, pressure: 0.2 }, { x: 0.25, y: 0.2, pressure: 0.4 }, { x: 0.4, y: 0.2, pressure: 0.6 }, { x: 0.55, y: 0.5, pressure: 0.8 },
    ]);
  });

  it("고른 그림이 없으면 획을 열지 않는다", () => {
    const { send, calls, dragRef } = openWith(entry, null);
    send("pointerdown", 40, 70);
    expect(calls).toEqual([]);
    expect(dragRef.current).toBeNull();
  });
});

/** 긋고 있는 획을 담는 ref 와 그 붓의 크기를 보여 주는 원. */
const CIRCLES = [
  ["문지르기", "smudgeDragRef", "smudgeCursorRef"], ["닷지/번", "dodgeBurnDragRef", "smudgeCursorRef"],
  ["혼색", "wetMixDragRef", "smudgeCursorRef"], ["리퀴파이", "liquifyDragRef", "smudgeCursorRef"],
  ["퀵 마스크", "quickMaskDragRef", "layerMaskCursorRef"], ["레이어 마스크", "layerMaskDragRef", "layerMaskCursorRef"],
  ["필터 마스크", "filterMaskDragRef", "filterMaskCursorRef"],
] as const;

it.each(CIRCLES)("%s: 긋는 동안 붓 크기 원이 펜을 따라온다", (_name, drag, circle) => {
  const at: { x: number; y: number }[] = [];
  let shown = false;
  const node = {
    position: (next: { x: number; y: number }) => { at.push({ ...next }); },
    visible: (next?: boolean) => (next === undefined ? shown : (shown = next)),
    getLayer: () => ({ batchDraw: () => undefined }),
  };
  const session = {
    elId: "pic", frame: { x: 10, y: 20, width: 200, height: 100, rotation: 0 }, points: [{ x: 0.1, y: 0.5 }], radiusNorm: 0.1,
    pointerId: 1, pointerType: "mouse", mode: "push",
  };
  const h = createLiveStageStabilityHarness({
    host: {
      tool: "select", recentColors: [], selected: picture, [drag]: { current: session }, [circle]: { current: node },
      liquifyRadius: 20, quickMaskRadius: 20, layerMaskRadius: 20, filterMaskRadius: 20,
      schedulePaintRetouchStrokePreview: () => undefined, scheduleLiquifyLivePreview: () => undefined,
      scheduleQuickMaskDragPreview: () => undefined, scheduleLayerMaskDragPreview: () => undefined, scheduleFilterMaskDragPreview: () => undefined,
    },
  });
  open = h;
  for (const x of [80, 120]) {
    const event = createTestStagePointerEvent("pointermove", { pointerId: 1, pointerType: "mouse", clientX: x, clientY: 70, pressure: 0.5, timeStamp: 1000 + x });
    h.stage.setPointersPositions(event);
    h.pointers.onStageMove(h.stageEvent(event));
  }
  expect(at).toEqual([{ x: 80, y: 70 }, { x: 120, y: 70 }]);
  expect(shown).toBe(true);
});

const FOLLOWING = [
  ["리퀴파이", "liquifyDragRef"], ["퀵 마스크", "quickMaskDragRef"], ["레이어 마스크", "layerMaskDragRef"],
  ["필터 마스크", "filterMaskDragRef"], ["복구", "healCloneDragRef"], ["히스토리", "historyBrushDragRef"],
] as const;

it.each(FOLLOWING)("%s: 한 화면 사이에 펜이 지나간 자리를 모두 잇는다", (_name, drag) => {
  const at = (x: number, y: number) =>
    createTestStagePointerEvent("pointermove", { pointerId: 1, pointerType: "pen", clientX: x, clientY: y, pressure: 0.5, timeStamp: 1000 });
  const session = {
    elId: "pic", frame: { x: 10, y: 20, width: 200, height: 100, rotation: 0 }, points: [{ x: 0.1, y: 0.5 }], radiusNorm: 0.05,
    pointerId: 1, pointerType: "pen", mode: "push", offset: { x: 0, y: 0 },
  };
  let previews = 0;
  const preview = () => { previews += 1; };
  const h = createLiveStageStabilityHarness({
    host: {
      tool: "select", recentColors: [], selected: picture, [drag]: { current: session },
      liquifyRadius: 10, quickMaskRadius: 10, layerMaskRadius: 10, filterMaskRadius: 10,
      schedulePaintRetouchStrokePreview: preview, scheduleLiquifyLivePreview: () => undefined, scheduleQuickMaskDragPreview: preview,
      scheduleLayerMaskDragPreview: preview, scheduleFilterMaskDragPreview: preview, scheduleHealCloneDragPreview: preview, scheduleHistoryBrushDragPreview: preview,
    },
  });
  open = h;
  const event = createTestStagePointerEvent("pointermove", {
    pointerId: 1, pointerType: "pen", clientX: 120, clientY: 70, pressure: 0.5, timeStamp: 1000, coalesced: [at(60, 40), at(90, 40), at(120, 70)],
  });
  h.stage.setPointersPositions(event);
  h.pointers.onStageMove(h.stageEvent(event));
  expect(session.points.map(({ x, y }) => [x, y])).toEqual([[0.1, 0.5], [0.25, 0.2], [0.4, 0.2], [0.55, 0.5]]);
  expect(previews).toBe(1);
});
