/** 올가미와 Shift로 여러 요소를 고르기를, 브라우저가 내는 차례대로 이벤트를 넣은 실제 Konva 무대에서 확인한다. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setStudioObjectSelectShape } from "../selection/studio-object-select-shape";

import { box, cover, openSelectCanvas, type Point } from "./studio-select-canvas.test-support";

beforeEach(() => { vi.stubGlobal("document", { createElement: () => ({}) }); });
afterEach(() => { vi.unstubAllGlobals(); setStudioObjectSelectShape("rect"); });

const around = (x: number, y: number, reach = 16): Point[] => [
  { x: x - reach, y: y - reach }, { x: x + reach, y: y - reach }, { x: x + reach, y: y + reach }, { x: x - reach, y: y + reach }, { x: x - reach, y: y - reach },
];
/** 페이지를 모두 덮는 그림 위에 네모 셋. a와 b는 가운데가 (50, 50)과 (100, 50)이다. */
const PAGE = [cover("picture"), box("a", 40, 40), box("b", 90, 40), box("far", 160, 160)];

describe("올가미로 고르기", () => {
  beforeEach(() => { setStudioObjectSelectShape("lasso"); });

  it.each([["마우스", {}], ["펜", { pointerType: "pen" }], ["touch 이벤트를 내는 펜", { pointerType: "pen", emitsTouch: true }], ["손가락", { pointerType: "touch" }]] as const)(
    "%s로 그림 위에서 끌어도 그림을 옮기지 않고, 둘러싼 것만 고른다", (_how, options) => {
      const canvas = openSelectCanvas(PAGE);
      canvas.trace(around(50, 50), options);
      expect(canvas.selected()).toEqual(["a"]);
      canvas.trace(around(100, 50), options);
      expect(canvas.selected()).toEqual(["b"]);
      expect(canvas.marqueeStartRef.current).toBeNull();
    },
  );

  it("비스듬한 길로 가까운 옆 요소를 피해 고른다", () => {
    const canvas = openSelectCanvas([cover("picture"), box("위", 60, 20), box("아래", 20, 60), box("사이", 60, 60)]);
    // 위와 아래를 잇는 대각선. 사각형으로는 사이까지 잡힌다.
    canvas.trace([{ x: 95, y: 10 }, { x: 55, y: 10 }, { x: 5, y: 60 }, { x: 5, y: 95 }, { x: 45, y: 90 }, { x: 95, y: 45 }]);
    expect(canvas.selected()).toEqual(["위", "아래"]);
  });

  it("끌지 않고 누르기만 하면 뗄 때 그 요소를 고른다", () => {
    const canvas = openSelectCanvas(PAGE);
    canvas.press({ x: 50, y: 50 });
    expect(canvas.selected()).toEqual([]);
    canvas.release({ x: 50, y: 50 });
    expect(canvas.selected()).toEqual(["a"]);
    canvas.click({ x: 100, y: 50 }, { pointerType: "touch" });
    expect(canvas.selected()).toEqual(["b"]);
    // 손이 떨린 만큼만 움직인 것도 누른 것이다.
    canvas.drag({ x: 50, y: 50 }, { x: 52, y: 52 });
    expect(canvas.selected()).toEqual(["a"]);
  });

  it("고른 요소는 끌어서 옮길 수 있게 올가미를 시작하지 않는다", () => {
    const canvas = openSelectCanvas(PAGE);
    canvas.click({ x: 50, y: 50 });
    canvas.press({ x: 50, y: 50 });
    expect(canvas.marqueeStartRef.current).toBeNull();
    expect(canvas.selected()).toEqual(["a"]);
  });

  it("Shift를 누르면 고른 것에 더하고, 누르기만 하면 넣거나 뺀다", () => {
    const canvas = openSelectCanvas(PAGE);
    canvas.trace(around(50, 50));
    canvas.trace(around(100, 50), { shiftKey: true });
    expect(canvas.selected()).toEqual(["a", "b"]);
    canvas.click({ x: 170, y: 170 }, { shiftKey: true });
    expect(canvas.selected()).toEqual(["a", "b", "far"]);
    canvas.click({ x: 50, y: 50 }, { shiftKey: true });
    expect(canvas.selected()).toEqual(["b", "far"]);
  });

  it("아무것도 둘러싸지 않으면 선택을 비운다", () => {
    const canvas = openSelectCanvas(PAGE);
    canvas.click({ x: 50, y: 50 });
    canvas.trace(around(140, 110));
    expect(canvas.selected()).toEqual([]);
  });

  it("레이어 하나에 그린 획 가운데 일부만 고르고, 그 레이어에 들어간 것으로 본다", () => {
    const layer = [{ id: "layer", name: "머리카락" }];
    const strokes = [box("one", 40, 40, { groupId: "layer" }), box("two", 90, 40, { groupId: "layer" }), box("three", 160, 160, { groupId: "layer" })];
    const canvas = openSelectCanvas(strokes, layer);
    canvas.trace([{ x: 30, y: 30 }, { x: 120, y: 30 }, { x: 120, y: 70 }, { x: 30, y: 70 }]);
    expect([canvas.selected(), canvas.insideGroup()]).toEqual([["one", "two"], "layer"]);
    // 고른 것 하나를 눌러도 레이어 전체로 넓어지지 않는다.
    canvas.press({ x: 50, y: 50 });
    expect(canvas.selected()).toEqual(["one", "two"]);
    canvas.release({ x: 50, y: 50 });
    // 모두 둘러싸면 레이어를 한 묶음으로 고른다.
    canvas.trace([{ x: 5, y: 5 }, { x: 195, y: 5 }, { x: 195, y: 195 }, { x: 5, y: 195 }]);
    expect([canvas.selected(), canvas.insideGroup()]).toEqual([["one", "two", "three"], null]);
  });

  it("여러 그룹에서 일부씩 골라도 고른 것만 옮길 수 있게 지킨다", () => {
    const canvas = openSelectCanvas(
      [box("one", 40, 40, { groupId: "left" }), box("rest", 160, 160, { groupId: "left" }), box("two", 90, 40, { groupId: "right" }), box("other", 160, 20, { groupId: "right" })],
      [{ id: "left", name: "왼쪽" }, { id: "right", name: "오른쪽" }],
    );
    canvas.trace([{ x: 30, y: 30 }, { x: 120, y: 30 }, { x: 120, y: 70 }, { x: 30, y: 70 }]);
    expect([canvas.selected(), canvas.insideGroup()]).toEqual([["one", "two"], null]);
    canvas.press({ x: 50, y: 50 });
    expect(canvas.selected()).toEqual(["one", "two"]);
  });

  it("숨긴 요소까지 한 묶음으로 고르고, 잠긴 요소는 빼고 고른다", () => {
    const groups = [{ id: "folder", name: "폴더" }], within = { groupId: "folder" };
    const whole: Point[] = [{ x: 5, y: 5 }, { x: 195, y: 5 }, { x: 195, y: 195 }, { x: 5, y: 195 }];
    const hidden = openSelectCanvas([box("a", 40, 40, within), box("b", 90, 40, { ...within, hidden: true })], groups);
    hidden.trace(whole);
    expect([hidden.selected(), hidden.insideGroup()]).toEqual([["a", "b"], null]);
    const locked = openSelectCanvas([box("a", 40, 40, within), box("b", 90, 40, { ...within, locked: true })], groups);
    locked.trace(whole);
    expect([locked.selected(), locked.insideGroup()]).toEqual([["a"], "folder"]);
    const hiddenLocked = openSelectCanvas([box("a", 40, 40, within), box("b", 90, 40, { ...within, hidden: true, locked: true })], groups);
    hiddenLocked.trace(whole);
    expect([hiddenLocked.selected(), hiddenLocked.insideGroup()]).toEqual([["a"], "folder"]);
  });

  it("둘째 손가락이 더해지면 화면을 키우도록 올가미를 접는다", () => {
    const canvas = openSelectCanvas(PAGE);
    const finger = { pointerType: "touch" } as const;
    canvas.press({ x: 30, y: 30 }, finger);
    canvas.move({ x: 70, y: 30 }, finger);
    canvas.press({ x: 180, y: 180 }, { ...finger, finger: 1 });
    expect(canvas.marqueeStartRef.current).toBeNull();
    canvas.release({ x: 180, y: 180 }, { ...finger, finger: 1 });
    canvas.release({ x: 70, y: 30 }, finger);
    // 두 손가락을 떼는 것은 누름이 아니다. 손가락 아래에 있는 요소를 고르지 않는다.
    expect([canvas.preview(), canvas.selected()]).toEqual([null, []]);
  });

  it("오른쪽 단추는 지금처럼 누른 요소를 바로 고른다", () => {
    const canvas = openSelectCanvas(PAGE);
    canvas.press({ x: 50, y: 50 }, { button: 2 });
    expect([canvas.selected(), canvas.marqueeStartRef.current]).toEqual([["a"], null]);
  });
});

describe("사각형으로 고를 때 Shift", () => {
  const LOOSE = PAGE.slice(1);

  it("빈 곳에서 Shift를 누르고 끌면 고른 것에 더한다", () => {
    const canvas = openSelectCanvas(LOOSE);
    canvas.click({ x: 170, y: 170 });
    canvas.drag({ x: 20, y: 20 }, { x: 70, y: 80 }, { shiftKey: true });
    expect(canvas.selected()).toEqual(["a", "far"]);
    canvas.drag({ x: 80, y: 20 }, { x: 120, y: 80 }, { shiftKey: true });
    expect(canvas.selected()).toEqual(["a", "b", "far"]);
  });

  it("빈 곳을 Shift로 누르기만 해서는 고른 것을 잃지 않고, 그냥 누르면 비운다", () => {
    const canvas = openSelectCanvas(LOOSE);
    canvas.click({ x: 170, y: 170 });
    canvas.click({ x: 50, y: 50 }, { shiftKey: true });
    canvas.click({ x: 20, y: 20 }, { shiftKey: true });
    expect(canvas.selected()).toEqual(["a", "far"]);
    canvas.click({ x: 20, y: 20 });
    expect(canvas.selected()).toEqual([]);
  });
});
