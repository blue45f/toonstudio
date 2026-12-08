import { describe, expect, it } from "vitest";

import type { WorkbenchRasterLayer } from "./layered-stage-canvas-engine";
import { sampleLayerThumbnail } from "./layered-stage-thumbnail";

const raster = (width: number, height: number, rgba: Uint8Array): WorkbenchRasterLayer => ({
  kind: "raster", characterId: null, commercialRights: null, id: "actual-layer", name: "원고", parentId: null, stage: "lineart",
  x: 0, y: 0, visible: true, opacity: 1, blendMode: "normal", width, height, rgba,
});

describe("actual layer thumbnail", () => {
  it("retains source pixels and alpha without scaling small artwork or mutating it", () => {
    const bytes = new Uint8Array([255, 0, 0, 255, 0, 24, 255, 80]);
    const thumbnail = sampleLayerThumbnail(raster(2, 1, bytes));
    expect(thumbnail).toMatchObject({ width: 2, height: 1 });
    expect(Array.from(thumbnail.rgba)).toEqual(Array.from(bytes));
    thumbnail.rgba[0] = 0;
    expect(bytes[0]).toBe(255);
  });

  it("bounds a tall manuscript thumbnail while sampling actual row colors", () => {
    const bytes = new Uint8Array(100 * 200 * 4);
    for (let y = 0; y < 200; y += 1) {
      for (let x = 0; x < 100; x += 1) bytes.set([x, y, 96, 255], (y * 100 + x) * 4);
    }
    const thumbnail = sampleLayerThumbnail(raster(100, 200, bytes));
    expect(thumbnail).toMatchObject({ width: 24, height: 48 });
    expect(Array.from(thumbnail.rgba.subarray(0, 4))).toEqual([2, 2, 96, 255]);
    expect(Array.from(thumbnail.rgba.slice(-4))).toEqual([97, 197, 96, 255]);
  });
});
