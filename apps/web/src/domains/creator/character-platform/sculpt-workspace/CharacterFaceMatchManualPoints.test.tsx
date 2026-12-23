// @vitest-environment jsdom
/** 얼굴 점을 끄는 동안 둘째 손가락이나 손바닥이 화면에 닿아도 점이 튀지 않는지 확인한다. */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CharacterFaceMatchManualPoints } from "./CharacterFaceMatchManualPoints";

import type { FaceMatchManualPoints } from "./character-face-match-descriptors";

const START: FaceMatchManualPoints = {
  eyeA: { x: 30, y: 30 }, eyeB: { x: 70, y: 30 }, noseTip: { x: 50, y: 50 }, mouthA: { x: 40, y: 70 }, mouthB: { x: 60, y: 70 }, chin: { x: 50, y: 90 },
};
let points = START;

function Editor() {
  const [value, setValue] = useState(START);
  const change = (next: FaceMatchManualPoints) => { points = next; setValue(next); };
  return <CharacterFaceMatchManualPoints file={new Blob()} width={100} height={100} points={value} onChange={change} />;
}

beforeEach(() => {
  // 화면 1px이 그림 1px인 자리에 놓는다.
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 100, 100));
  points = START;
  render(<Editor />);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

/** 화면 배율을 곱하고 나누며 생긴 소수점 아래 차이는 보지 않는다. */
const placed = () => Object.fromEntries(Object.entries(points).map(([id, { x, y }]) => [id, { x: Math.round(x), y: Math.round(y) }]));
const frame = () => screen.getByRole("group", { name: "얼굴 점 찍기 이미지" });
const nose = () => screen.getByRole("button", { name: /^코끝/u });
const at = (pointerId: number, clientX: number, clientY: number) => ({ pointerId, clientX, clientY, button: 0, buttons: 1 });

describe("얼굴 점 끌기", () => {
  it("코끝을 끄는 동안 닿은 손바닥은 점을 옮기지도, 끌기를 끝내지도 않는다", () => {
    fireEvent.pointerDown(nose(), at(1, 50, 50));
    fireEvent.pointerMove(nose(), at(1, 55, 52));
    fireEvent.pointerDown(frame(), at(2, 10, 95));
    fireEvent.pointerMove(frame(), at(2, 12, 96));
    expect(placed().noseTip).toEqual({ x: 55, y: 52 });
    fireEvent.pointerUp(frame(), at(2, 12, 96));
    fireEvent.pointerMove(nose(), at(1, 60, 54));
    expect(placed()).toEqual({ ...START, noseTip: { x: 60, y: 54 } });
  });

  it("끄는 동안 다른 점을 건드려도 처음 잡은 점만 움직이고, 놓으면 다시 고를 수 있다", () => {
    const chin = screen.getByRole("button", { name: /^턱끝/u });
    fireEvent.pointerDown(nose(), at(1, 50, 50));
    fireEvent.pointerDown(chin, at(2, 50, 90));
    fireEvent.pointerMove(chin, at(2, 20, 80));
    fireEvent.pointerUp(chin, at(2, 20, 80));
    fireEvent.pointerMove(nose(), at(1, 58, 53));
    fireEvent.pointerUp(nose(), at(1, 58, 53));
    fireEvent.pointerMove(nose(), at(1, 5, 5));
    expect(placed()).toEqual({ ...START, noseTip: { x: 58, y: 53 } });

    fireEvent.pointerDown(chin, at(3, 50, 90));
    fireEvent.pointerMove(chin, at(3, 48, 88));
    expect(placed().chin).toEqual({ x: 48, y: 88 });
  });

  it("브라우저가 끌기를 거두어 가도 다음 손길을 받는다", () => {
    fireEvent.pointerDown(nose(), at(1, 50, 50));
    fireEvent.lostPointerCapture(nose(), at(1, 50, 50));
    fireEvent.pointerDown(frame(), at(2, 45, 45));
    expect(placed().noseTip).toEqual({ x: 45, y: 45 });
  });
});
