// @vitest-environment jsdom
/** 화면에서 옷을 고르는 동안 여러 접촉이 함께 닿을 때 무엇을 고르는지. */
import { cleanup, render } from "@testing-library/react";
import { PerspectiveCamera, Scene } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { armGarmentRegionPick, getGarmentRegionPickSnapshot } from "./studio-vrm-garment-region-pick";
import { StudioVrmGarmentRegionPicker } from "./StudioVrmGarmentRegionPicker";

import type { VRM } from "@pixiv/three-vrm";

const fiber = vi.hoisted(() => ({ state: {} as unknown }));
vi.mock("@react-three/fiber", () => ({ useThree: (selector: (state: unknown) => unknown) => selector(fiber.state) }));

let canvas: HTMLCanvasElement;
beforeEach(() => {
  canvas = document.createElement("canvas");
  canvas.getBoundingClientRect = () => new DOMRect(0, 0, 100, 100);
  document.body.append(canvas);
  fiber.state = { gl: { domElement: canvas }, camera: new PerspectiveCamera() };
  armGarmentRegionPick(true);
  render(<StudioVrmGarmentRegionPicker vrm={{ scene: new Scene() } as unknown as VRM} />);
});
afterEach(() => {
  cleanup();
  armGarmentRegionPick(false);
  canvas.remove();
});

function send(type: string, pointerId: number, pointerType: "touch" | "pen", isPrimary = true, target: EventTarget = canvas) {
  target.dispatchEvent(new PointerEvent(type, { pointerId, pointerType, isPrimary, button: 0, clientX: 50, clientY: 50, bubbles: true }));
}
/** `run` 동안 옷을 고른 횟수. */
function picks(run: () => void): number {
  const before = getGarmentRegionPickSnapshot().last?.seq ?? 0;
  run();
  return (getGarmentRegionPickSnapshot().last?.seq ?? 0) - before;
}

describe("화면에서 옷 고르기와 함께 닿은 접촉", () => {
  it("한 손가락으로 누르고 떼면 한 번 고른다", () => {
    expect(picks(() => { send("pointerdown", 1, "touch"); send("pointerup", 1, "touch"); })).toBe(1);
  });

  it("펜으로 누르는 동안 닿았다 떨어진 손바닥은 고르지도, 펜의 누름을 지우지도 않는다", () => {
    send("pointerdown", 1, "pen");
    expect(picks(() => { send("pointerdown", 2, "touch"); send("pointerup", 2, "touch"); })).toBe(0);
    expect(picks(() => { send("pointerup", 1, "pen"); })).toBe(1);
  });

  it("두 손가락으로 화면을 움직이면 어느 손가락을 떼도 고르지 않는다", () => {
    expect(picks(() => {
      send("pointerdown", 1, "touch");
      send("pointerdown", 2, "touch", false);
      send("pointerup", 2, "touch", false);
      send("pointerdown", 3, "touch", false);
      send("pointerup", 3, "touch", false);
      send("pointerup", 1, "touch");
    })).toBe(0);
  });

  it.each(["pointercancel", "lostpointercapture"])("%s로 끊긴 누름은 고르지 않고, 다른 손가락의 것은 누름을 지우지 않는다", (type) => {
    expect(picks(() => { send("pointerdown", 1, "pen"); send(type, 1, "pen"); send("pointerup", 1, "pen"); })).toBe(0);
    expect(picks(() => { send("pointerdown", 1, "pen"); send(type, 2, "touch"); send("pointerup", 1, "pen"); })).toBe(1);
  });

  it("화면 밖에서 뗀 펜은 다음 손가락을 막지 않는다", () => {
    send("pointerdown", 1, "pen");
    window.dispatchEvent(new PointerEvent("pointerup", { pointerId: 1, pointerType: "pen", clientX: 400, clientY: 50 }));
    expect(picks(() => { send("pointerdown", 2, "touch"); send("pointerup", 2, "touch"); })).toBe(1);
  });
});
