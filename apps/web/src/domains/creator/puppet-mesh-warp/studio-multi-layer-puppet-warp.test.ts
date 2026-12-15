import { describe, expect, it } from "vitest";
import {
  bakeMlsRigidPuppetWarpToCanvas,
  computePuppetSubRect,
  createPresetPuppetPins,
  resolvePuppetWarpTargetElements,
} from "./studio-multi-layer-puppet-warp";
import type { ImageEl } from "../studio-element-model";
import type { LayerGroup } from "../layer/layers";
import { isPuppetWarpNoop, rotatePuppetPin, togglePuppetPinLock } from "../workspace/puppet-warp";

function makeImg(id: string, x: number, y: number, w = 100, h = 100, groupId?: string, locked = false): ImageEl {
  return {
    id,
    type: "image",
    src: `data:image/png;base64,${id}`,
    x,
    y,
    width: w,
    height: h,
    rotation: 0,
    ...(groupId ? { groupId } : {}),
    ...(locked ? { locked: true } : {}),
  };
}

describe("CSP 4.0 multi-layer puppet warp & rigid MLS pins", () => {
  it("resolves multi-selected image layers and group siblings with union cage", () => {
    const a = makeImg("img-a", 10, 20, 80, 100, "char-1");
    const b = makeImg("img-b", 60, 40, 90, 120, "char-1");
    const c = makeImg("img-c", 200, 10, 50, 50, "bg-1");
    const groups: LayerGroup[] = [{ id: "char-1", name: "캐릭터" }, { id: "bg-1", name: "배경" }];

    const multi = resolvePuppetWarpTargetElements({
      selected: a,
      marqueeIds: ["img-a", "img-b"],
      elements: [a, b, c],
      groups,
    });
    expect(multi?.isMultiLayer).toBe(true);
    expect(multi?.targets.map((t) => t.id)).toEqual(["img-a", "img-b"]);
    expect(multi?.unionFrame).toEqual({ x: 10, y: 20, width: 140, height: 140, rotation: 0 });
    const subA = computePuppetSubRect(a, multi!.unionFrame);
    expect(subA.u0).toBeCloseTo(0);
    expect(subA.u1).toBeCloseTo(80 / 140);

    const groupMode = resolvePuppetWarpTargetElements({
      selected: a,
      marqueeIds: [],
      elements: [a, b, c],
      groups,
      includeGroupSiblings: true,
    });
    expect(groupMode?.targets.map((t) => t.id)).toEqual(["img-a", "img-b"]);
  });

  it("supports pin lock, pin rotation, preset pins, and MLS canvas rendering", () => {
    const preset = createPresetPuppetPins("head-nod");
    expect(preset.length).toBeGreaterThanOrEqual(3);
    expect(isPuppetWarpNoop(preset)).toBe(false);

    const locked = togglePuppetPinLock(preset, preset[0]!.id);
    expect(locked[0]!.locked).toBe(true);
    const rotated = rotatePuppetPin(preset, preset[0]!.id, 25);
    expect(rotated[0]!.rotationDeg).toBe(35);

    const drawCalls: number[] = [];
    const fakeCtx = {
      save() {},
      restore() {},
      beginPath() {},
      moveTo() {},
      lineTo() {},
      closePath() {},
      clip() {},
      transform() {},
      fillRect() {},
      drawImage() {
        drawCalls.push(1);
      },
      clearRect() {},
      getImageData: () => ({ data: new Uint8ClampedArray(16) }),
      putImageData() {},
    };
    const out = bakeMlsRigidPuppetWarpToCanvas(
      { naturalWidth: 64, naturalHeight: 64 } as unknown as CanvasImageSource,
      64,
      64,
      preset,
      (w: number, h: number) => ({ width: w, height: h, getContext: () => fakeCtx }),
    );
    expect(out).not.toBeNull();
    expect(drawCalls.length).toBeGreaterThan(100);

    let translated = 0;
    const pairCanvas = { width: 64, height: 64 };
    const pairCtx = {
      ...fakeCtx,
      translate() {
        translated += 1;
      },
      scale() {},
    };
    const pairOut = bakeMlsRigidPuppetWarpToCanvas(
      { naturalWidth: 64, naturalHeight: 64 } as unknown as CanvasImageSource,
      64,
      64,
      preset,
      () => ({ canvas: pairCanvas, ctx: pairCtx }),
      { flipX: true },
    );
    expect(pairOut).toBe(pairCanvas);
    expect(translated).toBe(1);
  });
});
