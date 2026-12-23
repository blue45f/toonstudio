/** 잠긴 요소 위에서 끌어 고르기를, 브라우저가 내는 차례대로 이벤트를 넣은 실제 Konva 무대에서 확인한다. */
import "konva/napi-backend";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { runStudioSelectElementFromCanvas } from "../cuttoon-edit/studio-host-workspace-helpers";
import { isStudioMarqueeRelease } from "../canvas/studio-marquee-press";
import { studioKonvaRuntime } from "../render/studio-konva-runtime";
import { elBounds } from "../workspace/element-geometry";
import { planGroupClickSelectionRelease, type GroupSelectionState } from "../workspace/group-selection";

import { createLiveStageStabilityHarness } from "./studio-cuttoon-stage-pointers-stability-fixture";

import type { LayerGroup } from "../layer/layers";
import type { DrawEl, El } from "../studio-element-model";
import type { Rect } from "../selection/selection";
import type Konva from "konva";

const SIZE = 200;
const box = (id: string, x: number, y: number, extra: Partial<El> = {}): El =>
  ({ id, type: "draw", kind: "rect", points: [x, y, x + 20, y + 20], stroke: "transparent", strokeWidth: 1, fill: "#336699", ...extra }) as El;
/** 페이지를 모두 덮는 바탕. */
const cover = (id: string, extra: Partial<El> = {}): El => ({ ...(box(id, 0, 0, extra) as DrawEl), points: [0, 0, SIZE, SIZE] }) as El;

type Press = { readonly pointerType?: "mouse" | "pen" | "touch"; readonly button?: number; readonly shiftKey?: boolean; readonly emitsTouch?: boolean; readonly finger?: number };
interface Point { readonly x: number; readonly y: number }

/** 편집기처럼 배선한 무대. 요소는 mousedown·tap에서 자신을 고르고, 무대는 pointer 이벤트로 끌기를 다루며 click·tap에서 선택을 좁힌다. */
function openCanvas(elements: El[], groups: LayerGroup[] = [], host: Record<string, unknown> = {}) {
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
  const marqueeStartRef = { current: null as Point | null }, pendingMarqueeRectRef = { current: null as Rect | null };
  const { pointers } = createLiveStageStabilityHarness({
    host: {
      tool: "select", masterEditMode: false, recentColors: [], elements, groups, elementById: new Map(elements.map((element) => [element.id, element])),
      activeGroupIdRef: refs.activeGroupIdRef, marqueeStartRef, pendingMarqueeRectRef, applyGroupSelectionState: apply,
      scheduleMarqueeRect: (rect: Rect) => { pendingMarqueeRectRef.current = rect; },
      clearMarqueePreview: () => { pendingMarqueeRectRef.current = null; },
      setSelectedId: (id: string | null) => { apply({ ...selection, selectedId: id }); },
      setMarqueeIds: (ids: string[]) => { apply({ ...selection, marqueeIds: ids }); },
      ...host,
    },
  });
  for (const element of elements) {
    const { x, y, w, h } = elBounds(element);
    const node = new studioKonvaRuntime.Group();
    node.setAttr("studioElementId", element.id);
    node.add(new studioKonvaRuntime.Rect({ x, y, width: w, height: h, fill: "#000000" }));
    node.on("mousedown tap", (evt) => {
      runStudioSelectElementFromCanvas({
        elementId: element.id, evt: evt as Konva.KonvaEventObject<MouseEvent | TouchEvent>, forceGroupEnter: false, elements, groups, ...refs, applyGroupSelectionState: apply, announceDrawingShortcut: () => {},
      });
    });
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
    click(at: Point, options: Press = {}) { send("down", at, options); send("up", at, options); },
  };
}

beforeEach(() => { vi.stubGlobal("document", { createElement: () => ({}) }); });
afterEach(() => { vi.unstubAllGlobals(); });

const LOCKED = cover("paper", { locked: true });
const PAGE = [LOCKED, box("a", 40, 40), box("b", 90, 40), box("far", 160, 160)];
const OUTSIDE = { x: 20, y: 20 }, INSIDE = { x: 130, y: 90 };

describe("잠긴 요소 위에서 끌어 고르기", () => {
  it.each<readonly [string, Point, Point, Press]>([
    ["마우스로 오른쪽 아래로", OUTSIDE, INSIDE, {}],
    ["마우스로 왼쪽 위로", INSIDE, OUTSIDE, {}],
    ["펜으로", OUTSIDE, INSIDE, { pointerType: "pen" }],
    // iPad는 펜에도 touch 이벤트를 내서, 놓은 뒤에 tap이 온다.
    ["touch 이벤트를 내는 펜으로", OUTSIDE, INSIDE, { pointerType: "pen", emitsTouch: true }],
  ])("%s 끌면 안에 든 요소를 고르고, 잠긴 요소는 뺀다", (_how, from, to, options) => {
    const canvas = openCanvas(PAGE);
    canvas.drag(from, to, options);
    expect(canvas.selected()).toEqual(["a", "b"]);
    expect(canvas.marqueeStartRef.current).toBeNull();
  });

  it("끌지 않고 누르기만 하면 잠긴 요소를 고른다", () => {
    const canvas = openCanvas(PAGE);
    canvas.click(OUTSIDE);
    expect(canvas.selected()).toEqual(["paper"]);
    canvas.click(OUTSIDE, { pointerType: "pen", emitsTouch: true });
    expect(canvas.selected()).toEqual(["paper"]);
    // 손이 떨린 만큼만 움직인 것도 누른 것이다.
    canvas.drag(OUTSIDE, { x: 22, y: 22 });
    expect(canvas.selected()).toEqual(["paper"]);
  });

  it("선택 상자에 아무것도 들지 않으면 선택을 비운다", () => {
    const canvas = openCanvas(PAGE);
    canvas.drag({ x: 5, y: 150 }, { x: 30, y: 190 });
    expect(canvas.selected()).toEqual([]);
  });

  it("폴더를 잠가 함께 잠긴 요소에서도 시작한다", () => {
    const canvas = openCanvas([cover("sketch", { groupId: "folder" }), ...PAGE.slice(1)], [{ id: "folder", name: "밑그림", locked: true }]);
    canvas.drag(OUTSIDE, INSIDE);
    expect(canvas.selected()).toEqual(["a", "b"]);
  });

  it("고른 폴더에 누른 요소가 들어 있어도, 놓을 때 그 폴더 하나로 좁아지지 않는다", () => {
    const groups: LayerGroup[] = [{ id: "folder", name: "폴더" }];
    const canvas = openCanvas([cover("backdrop", { locked: true, groupId: "folder" }), box("a", 40, 40, { groupId: "folder" }), box("b", 90, 40)], groups);
    canvas.drag(OUTSIDE, INSIDE);
    expect(canvas.selected()).toEqual(["backdrop", "a", "b"]);
    // 다음에 누르기만 하면 다시 폴더 하나로 좁아진다. 손이 떨린 만큼 움직인 것도 누른 것이다.
    canvas.drag(OUTSIDE, { x: 22, y: 22 });
    expect(canvas.selected()).toEqual(["backdrop", "a"]);
  });

  it("숨긴 요소, 잠긴 요소, 잠근 폴더의 요소는 고르지 않는다", () => {
    const canvas = openCanvas(
      [LOCKED, box("a", 40, 40), box("hidden", 60, 40, { hidden: true }), box("fixed", 90, 40, { locked: true }), box("sealed", 90, 65, { groupId: "folder" })],
      [{ id: "folder", name: "잠근 폴더", locked: true }],
    );
    canvas.drag(OUTSIDE, INSIDE);
    expect(canvas.selected()).toEqual(["a"]);
  });

  it("빈 곳에서 시작한 선택 상자도 잠긴 요소를 뺀다", () => {
    const canvas = openCanvas([box("fixed", 40, 40, { locked: true }), box("a", 90, 40)]);
    canvas.drag(INSIDE, OUTSIDE);
    expect(canvas.selected()).toEqual(["a"]);
  });
});

describe("빈 곳에서 시작한 선택 상자에 둘째 손가락이 더해지면", () => {
  const FINGER = { pointerType: "touch" } as const, SECOND = { ...FINGER, finger: 1 } as const;
  const EMPTY = [box("a", 40, 40), box("b", 90, 40)];

  it("화면을 키우고 옮기도록 선택 상자를 접고, 손을 떼어도 고르지 않는다", () => {
    const canvas = openCanvas(EMPTY);
    canvas.press(OUTSIDE, FINGER);
    canvas.move(INSIDE, FINGER);
    expect(canvas.preview()).toEqual({ x: OUTSIDE.x, y: OUTSIDE.y, w: INSIDE.x - OUTSIDE.x, h: INSIDE.y - OUTSIDE.y });
    canvas.press({ x: 180, y: 180 }, SECOND);
    expect(canvas.marqueeStartRef.current).toBeNull();
    expect(canvas.preview()).toBeNull();
    canvas.move(INSIDE, FINGER);
    canvas.release({ x: 180, y: 180 }, SECOND);
    canvas.release(INSIDE, FINGER);
    expect(canvas.selected()).toEqual([]);
  });

  it("떼는 신호를 놓쳐 선택 상자가 남아 있어도, 새로 댄 한 손가락은 처음부터 다시 고른다", () => {
    const canvas = openCanvas(EMPTY);
    canvas.marqueeStartRef.current = { x: 190, y: 190 };
    canvas.drag(OUTSIDE, INSIDE, FINGER);
    expect(canvas.selected()).toEqual(["a", "b"]);
  });

  it("한 손가락이면 지금처럼 고른다", () => {
    const canvas = openCanvas(EMPTY);
    canvas.drag(OUTSIDE, INSIDE, FINGER);
    expect(canvas.selected()).toEqual(["a", "b"]);
  });
});

describe("선택 상자를 시작하지 않는 누름", () => {
  it("잠기지 않은 요소는 끌면 움직여야 하므로 시작하지 않는다", () => {
    const canvas = openCanvas([cover("picture"), box("a", 40, 40)]);
    canvas.press(OUTSIDE);
    expect(canvas.marqueeStartRef.current).toBeNull();
    expect(canvas.selected()).toEqual(["picture"]);
  });

  it("Shift를 누른 채면 누른 요소만 선택에 더하고, 끌어도 고른 것을 잃지 않는다", () => {
    const canvas = openCanvas(PAGE);
    canvas.click({ x: 170, y: 170 });
    canvas.drag(OUTSIDE, INSIDE, { shiftKey: true });
    expect(canvas.selected()).toEqual(["paper", "far"]);
  });

  it("손가락이면 시작하지 않는다. 이어서 둘째 손가락으로 화면을 키울 수 있어야 한다", () => {
    const canvas = openCanvas(PAGE);
    canvas.press(OUTSIDE, { pointerType: "touch" });
    expect(canvas.marqueeStartRef.current).toBeNull();
    canvas.click(OUTSIDE, { pointerType: "touch" });
    expect(canvas.selected()).toEqual(["paper"]);
  });

  it.each<readonly [string, Press, Record<string, unknown>]>([
    ["오른쪽 단추", { button: 2 }, {}],
    ["스페이스를 누른 채 화면 옮기기", {}, { isSpacePressed: true }],
    ["다른 도구", {}, { tool: "hand" }],
  ])("%s", (_name, options, host) => {
    const canvas = openCanvas(PAGE, [], host);
    canvas.press(OUTSIDE, options);
    expect(canvas.marqueeStartRef.current).toBeNull();
  });
});
