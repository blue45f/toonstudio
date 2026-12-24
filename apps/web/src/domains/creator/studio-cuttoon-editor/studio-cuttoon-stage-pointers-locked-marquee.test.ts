/** 잠긴 요소 위에서 끌어 고르기를, 브라우저가 내는 차례대로 이벤트를 넣은 실제 Konva 무대에서 확인한다. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { box, cover, openSelectCanvas, type Point, type Press } from "./studio-select-canvas.test-support";

import type { LayerGroup } from "../layer/layers";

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
    const canvas = openSelectCanvas(PAGE);
    canvas.drag(from, to, options);
    expect(canvas.selected()).toEqual(["a", "b"]);
    expect(canvas.marqueeStartRef.current).toBeNull();
  });

  it("끌지 않고 누르기만 하면 잠긴 요소를 고른다", () => {
    const canvas = openSelectCanvas(PAGE);
    canvas.click(OUTSIDE);
    expect(canvas.selected()).toEqual(["paper"]);
    canvas.click(OUTSIDE, { pointerType: "pen", emitsTouch: true });
    expect(canvas.selected()).toEqual(["paper"]);
    // 손이 떨린 만큼만 움직인 것도 누른 것이다.
    canvas.drag(OUTSIDE, { x: 22, y: 22 });
    expect(canvas.selected()).toEqual(["paper"]);
  });

  it("선택 상자에 아무것도 들지 않으면 선택을 비운다", () => {
    const canvas = openSelectCanvas(PAGE);
    canvas.drag({ x: 5, y: 150 }, { x: 30, y: 190 });
    expect(canvas.selected()).toEqual([]);
  });

  it("폴더를 잠가 함께 잠긴 요소에서도 시작한다", () => {
    const canvas = openSelectCanvas([cover("sketch", { groupId: "folder" }), ...PAGE.slice(1)], [{ id: "folder", name: "밑그림", locked: true }]);
    canvas.drag(OUTSIDE, INSIDE);
    expect(canvas.selected()).toEqual(["a", "b"]);
  });

  it("고른 폴더에 누른 요소가 들어 있어도, 놓을 때 그 폴더 하나로 좁아지지 않는다", () => {
    const groups: LayerGroup[] = [{ id: "folder", name: "폴더" }];
    const canvas = openSelectCanvas([cover("backdrop", { locked: true, groupId: "folder" }), box("a", 40, 40, { groupId: "folder" }), box("b", 90, 40)], groups);
    canvas.drag(OUTSIDE, INSIDE);
    expect(canvas.selected()).toEqual(["backdrop", "a", "b"]);
    // 다음에 누르기만 하면 다시 폴더 하나로 좁아진다. 손이 떨린 만큼 움직인 것도 누른 것이다.
    canvas.drag(OUTSIDE, { x: 22, y: 22 });
    expect(canvas.selected()).toEqual(["backdrop", "a"]);
  });

  it("숨긴 요소, 잠긴 요소, 잠근 폴더의 요소는 고르지 않는다", () => {
    const canvas = openSelectCanvas(
      [LOCKED, box("a", 40, 40), box("hidden", 60, 40, { hidden: true }), box("fixed", 90, 40, { locked: true }), box("sealed", 90, 65, { groupId: "folder" })],
      [{ id: "folder", name: "잠근 폴더", locked: true }],
    );
    canvas.drag(OUTSIDE, INSIDE);
    expect(canvas.selected()).toEqual(["a"]);
  });

  it("빈 곳에서 시작한 선택 상자도 잠긴 요소를 뺀다", () => {
    const canvas = openSelectCanvas([box("fixed", 40, 40, { locked: true }), box("a", 90, 40)]);
    canvas.drag(INSIDE, OUTSIDE);
    expect(canvas.selected()).toEqual(["a"]);
  });
});

describe("빈 곳에서 시작한 선택 상자에 둘째 손가락이 더해지면", () => {
  const FINGER = { pointerType: "touch" } as const, SECOND = { ...FINGER, finger: 1 } as const;
  const EMPTY = [box("a", 40, 40), box("b", 90, 40)];

  it("화면을 키우고 옮기도록 선택 상자를 접고, 손을 떼어도 고르지 않는다", () => {
    const canvas = openSelectCanvas(EMPTY);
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
    const canvas = openSelectCanvas(EMPTY);
    canvas.marqueeStartRef.current = { x: 190, y: 190 };
    canvas.drag(OUTSIDE, INSIDE, FINGER);
    expect(canvas.selected()).toEqual(["a", "b"]);
  });

  it("한 손가락이면 지금처럼 고른다", () => {
    const canvas = openSelectCanvas(EMPTY);
    canvas.drag(OUTSIDE, INSIDE, FINGER);
    expect(canvas.selected()).toEqual(["a", "b"]);
  });
});

describe("선택 상자를 시작하지 않는 누름", () => {
  it("잠기지 않은 요소는 끌면 움직여야 하므로 시작하지 않는다", () => {
    const canvas = openSelectCanvas([cover("picture"), box("a", 40, 40)]);
    canvas.press(OUTSIDE);
    expect(canvas.marqueeStartRef.current).toBeNull();
    expect(canvas.selected()).toEqual(["picture"]);
  });

  it("Shift를 누른 채면 누른 요소만 선택에 더하고, 끌어도 고른 것을 잃지 않는다", () => {
    const canvas = openSelectCanvas(PAGE);
    canvas.click({ x: 170, y: 170 });
    canvas.drag(OUTSIDE, INSIDE, { shiftKey: true });
    expect(canvas.selected()).toEqual(["paper", "far"]);
  });

  it("손가락이면 시작하지 않는다. 이어서 둘째 손가락으로 화면을 키울 수 있어야 한다", () => {
    const canvas = openSelectCanvas(PAGE);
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
    const canvas = openSelectCanvas(PAGE, [], host);
    canvas.press(OUTSIDE, options);
    expect(canvas.marqueeStartRef.current).toBeNull();
  });
});
