/** 선택 도구로 고르는 일을, 브라우저가 내는 차례대로 이벤트를 넣은 실제 Konva 무대에서 시험하기 위한 준비. */
import "konva/napi-backend";

import { runStudioSelectElementFromCanvas } from "../cuttoon-edit/studio-host-workspace-helpers";
import { isStudioMarqueeRelease } from "../canvas/studio-marquee-press";
import { studioKonvaRuntime } from "../render/studio-konva-runtime";
import { pressStartsStudioLasso } from "../selection/studio-object-select-shape";
import { elBounds } from "../workspace/element-geometry";
import { currentSelectionIds, planGroupClickSelectionRelease, type GroupSelectionState } from "../workspace/group-selection";

import { createLiveStageStabilityHarness } from "./studio-cuttoon-stage-pointers-stability-fixture";

import type { LayerGroup } from "../layer/layers";
import type { StudioMarqueeArea, StudioMarqueeStart } from "../selection/studio-marquee-selection";
import type { DrawEl, El } from "../studio-element-model";
import type Konva from "konva";

const SIZE = 200;
/** 20px 네모. */
export const box = (id: string, x: number, y: number, extra: Partial<El> = {}): El =>
  ({ id, type: "draw", kind: "rect", points: [x, y, x + 20, y + 20], stroke: "transparent", strokeWidth: 1, fill: "#336699", ...extra }) as El;
/** 페이지를 모두 덮는 바탕. */
export const cover = (id: string, extra: Partial<El> = {}): El => ({ ...(box(id, 0, 0, extra) as DrawEl), points: [0, 0, SIZE, SIZE] }) as El;

export type Press = { readonly pointerType?: "mouse" | "pen" | "touch"; readonly button?: number; readonly shiftKey?: boolean; readonly emitsTouch?: boolean; readonly finger?: number };
export interface Point { readonly x: number; readonly y: number }

/** 편집기처럼 배선한 무대. 요소는 mousedown·tap에서 자신을 고르고, 무대는 pointer 이벤트로 끌기를 다루며 click·tap에서 선택을 좁힌다. */
export function openSelectCanvas(elements: El[], groups: LayerGroup[] = [], host: Record<string, unknown> = {}) {
  const stage = new studioKonvaRuntime.Stage({ width: SIZE, height: SIZE, container: undefined as unknown as HTMLDivElement });
  const layer = new studioKonvaRuntime.Layer();
  stage.add(layer);
  layer.add(new studioKonvaRuntime.Rect({ name: "bg", width: SIZE, height: SIZE, fill: "#ffffff" }));
  let selection: GroupSelectionState = { selectedId: null, marqueeIds: [], activeGroupId: null };
  const refs = { selectedIdRef: { current: null as string | null }, marqueeIdsRef: { current: [] as string[] }, activeGroupIdRef: { current: null as string | null } };
  const apply = (next: GroupSelectionState) => {
    selection = next;
    refs.selectedIdRef.current = next.selectedId;
    refs.marqueeIdsRef.current = next.marqueeIds;
    refs.activeGroupIdRef.current = next.activeGroupId;
  };
  const marqueeStartRef = { current: null as StudioMarqueeStart | null }, pendingMarqueeRectRef = { current: null as StudioMarqueeArea | null };
  const { pointers } = createLiveStageStabilityHarness({
    host: {
      tool: "select", masterEditMode: false, recentColors: [], elements, groups, elementById: new Map(elements.map((element) => [element.id, element])),
      ...refs, marqueeStartRef, pendingMarqueeRectRef, applyGroupSelectionState: apply,
      scheduleMarqueeRect: (area: StudioMarqueeArea) => { pendingMarqueeRectRef.current = area; },
      clearMarqueePreview: () => { pendingMarqueeRectRef.current = null; },
      setSelectedId: (id: string | null) => { apply({ ...selection, selectedId: id }); },
      setMarqueeIds: (ids: string[]) => { apply({ ...selection, marqueeIds: ids }); },
      ...host,
    },
  });
  const selectFromCanvas = (elementId: string, evt: Konva.KonvaEventObject<MouseEvent | TouchEvent>) => {
    runStudioSelectElementFromCanvas({
      elementId, evt, forceGroupEnter: false, elements, groups, ...refs, applyGroupSelectionState: apply, announceDrawingShortcut: () => {},
    });
  };
  for (const element of elements) {
    const { x, y, w, h } = elBounds(element);
    const node = new studioKonvaRuntime.Group();
    node.setAttr("studioElementId", element.id);
    node.add(new studioKonvaRuntime.Rect({ x, y, width: w, height: h, fill: "#000000" }));
    node.on("mousedown tap", (evt) => { selectFromCanvas(element.id, evt as Konva.KonvaEventObject<MouseEvent | TouchEvent>); });
    layer.add(node);
  }
  stage.on("pointerdown", (event) => { pointers.onStageDown(event); });
  stage.on("pointermove", (event) => { pointers.onStageMove(event); });
  stage.on("pointerup", (event) => { pointers.onStageUp(event); });
  stage.on("click tap", (event) => {
    if (isStudioMarqueeRelease(event)) return;
    let node: Konva.Node | null = event.target;
    while (node && typeof node.getAttr("studioElementId") !== "string") node = node.getParent();
    const clickedId: unknown = node?.getAttr("studioElementId");
    if (typeof clickedId !== "string") return;
    if (event.type === "click" && pressStartsStudioLasso(event.evt, clickedId, currentSelectionIds(selection))) { selectFromCanvas(clickedId, event); return; }
    const narrowed = planGroupClickSelectionRelease({ items: elements, groups, clickedId, current: selection, additive: event.evt.shiftKey });
    if (narrowed) apply(narrowed);
  });
  layer.draw();

  /** 브라우저처럼 pointer 이벤트 뒤에 mouse나 touch 이벤트를 낸다. */
  const send = (phase: "down" | "move" | "up", { x, y }: Point, { pointerType = "mouse", button = 0, shiftKey = false, emitsTouch = pointerType === "touch", finger = 0 }: Press) => {
    const shared = { clientX: x, clientY: y, button, buttons: phase === "up" ? 0 : 1, shiftKey, cancelable: false, timeStamp: 0, preventDefault: () => {} };
    const touch = { identifier: 40 + finger, clientX: x, clientY: y };
    const events = [
      { ...shared, type: `pointer${phase}`, pointerId: 1 + finger, isPrimary: finger === 0, pointerType },
      emitsTouch
        ? { ...shared, type: { down: "touchstart", move: "touchmove", up: "touchend" }[phase], touches: phase === "up" ? [] : [touch], changedTouches: [touch] }
        : { ...shared, type: `mouse${phase}` },
    ];
    for (const event of events) stage[`_pointer${phase}`](event as unknown as PointerEvent);
  };
  return {
    marqueeStartRef,
    /** 그리고 있는 선택 상자. */
    preview: () => pendingMarqueeRectRef.current,
    select: apply,
    /** 지금 고른 요소의 ID. */
    selected: (): readonly string[] => (selection.marqueeIds.length > 0 ? selection.marqueeIds : selection.selectedId === null ? [] : [selection.selectedId]),
    press(from: Point, options: Press = {}) { send("down", from, options); },
    move(to: Point, options: Press = {}) { send("move", to, options); },
    release(at: Point, options: Press = {}) { send("up", at, options); },
    drag(from: Point, to: Point, options: Press = {}) {
      send("down", from, options);
      for (const step of [0.25, 0.5, 0.75, 1]) send("move", { x: from.x + (to.x - from.x) * step, y: from.y + (to.y - from.y) * step }, options);
      send("up", to, options);
    },
    /** 점을 차례로 지나며 끈다. */
    trace(points: readonly Point[], options: Press = {}) {
      send("down", points[0]!, options);
      for (let index = 1; index < points.length; index += 1) {
        const [from, to] = [points[index - 1]!, points[index]!];
        for (const step of [0.25, 0.5, 0.75, 1]) send("move", { x: from.x + (to.x - from.x) * step, y: from.y + (to.y - from.y) * step }, options);
      }
      send("up", points.at(-1)!, options);
    },
    /** 들어가 있는 그룹의 ID. */
    insideGroup: () => selection.activeGroupId,
    click(at: Point, options: Press = {}) { send("down", at, options); send("up", at, options); },
  };
}
