import { describe, expect, it } from "vitest";

import {
  applyOrientedBboxTransform,
  buildOrientedBoundingBox,
  computeOrientedBoundingBoxFromImage,
  computeOrientedBoundingBoxFromPoints,
  pointInOrientedBoundingBox,
  resetOrientedBoundingBox,
  toLocalObbCoordinates,
  transformOrientedBoundingBox,
} from "./studio-oriented-bbox-transform";

function makeRotatedRectImage(width: number, height: number, angleDeg: number, rectW: number, rectH: number) {
  const data = new Uint8ClampedArray(width * height * 4);
  const cx = width * 0.5;
  const cy = height * 0.5;
  const rad = (angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const u = dx * cos + dy * sin;
      const v = -dx * sin + dy * cos;
      if (Math.abs(u) <= rectW * 0.5 && Math.abs(v) <= rectH * 0.5) {
        const off = (y * width + x) * 4;
        data[off] = u >= 0 ? 220 : 40;
        data[off + 1] = 160;
        data[off + 2] = 90;
        data[off + 3] = 255;
      }
    }
  }
  return { width, height, data };
}

describe("studio-oriented-bbox-transform", () => {
  it("computes minimal oriented bounding box for rotated geometry", () => {
    const sourceBox = buildOrientedBoundingBox({ x: 50, y: 60 }, 40, 12, (35 * Math.PI) / 180);
    const pts = [
      sourceBox.corners.topLeft,
      sourceBox.corners.topRight,
      sourceBox.corners.bottomRight,
      sourceBox.corners.bottomLeft,
    ];
    const fitted = computeOrientedBoundingBoxFromPoints(pts);

    expect(fitted.center.x).toBeCloseTo(50, 3);
    expect(fitted.center.y).toBeCloseTo(60, 3);
    expect(fitted.width * fitted.height).toBeCloseTo(40 * 12, 1);
    expect([35, -55].some((target) => Math.abs(fitted.angleDeg - target) < 0.1)).toBe(true);
  });

  it("extracts tight OBB from RGBA foreground pixels", () => {
    const img = makeRotatedRectImage(96, 96, 30, 44, 14);
    const obb = computeOrientedBoundingBoxFromImage(img);

    expect(obb.center.x).toBeCloseTo(48, 1);
    expect(obb.center.y).toBeCloseTo(48, 1);
    // OBB area is substantially tighter than the axis-aligned bounding box
    const aabb = resetOrientedBoundingBox(obb, "tight-aabb");
    expect(obb.width * obb.height).toBeLessThan(aabb.width * aabb.height * 0.85);
    expect(pointInOrientedBoundingBox({ x: 48, y: 48 }, obb)).toBe(true);
    expect(pointInOrientedBoundingBox({ x: 4, y: 4 }, obb)).toBe(false);
  });

  it("scales along OBB local axes while anchoring pivot corner and supports reset", () => {
    const obb = buildOrientedBoundingBox({ x: 40, y: 40 }, 20, 10, (45 * Math.PI) / 180);
    const anchor = obb.corners.topLeft;
    const stretched = transformOrientedBoundingBox(obb, {
      scaleU: 2,
      scaleV: 1,
      pivot: anchor,
    });

    expect(stretched.width).toBeCloseTo(40, 4);
    expect(stretched.height).toBeCloseTo(10, 4);
    expect(stretched.corners.topLeft.x).toBeCloseTo(anchor.x, 4);
    expect(stretched.corners.topLeft.y).toBeCloseTo(anchor.y, 4);

    const localCenter = toLocalObbCoordinates(stretched.center, obb);
    expect(localCenter.x).toBeCloseTo(10, 4);
    expect(localCenter.y).toBeCloseTo(0, 4);

    const unrotated = resetOrientedBoundingBox(stretched, "unrotate");
    expect(unrotated.angleDeg).toBe(0);
    expect(unrotated.width).toBeCloseTo(40, 4);
  });

  it("resamples raster pixels into transformed OBB without leaking outside bounds", () => {
    const img = makeRotatedRectImage(80, 80, 25, 34, 14);
    const sourceObb = computeOrientedBoundingBoxFromImage(img);
    const targetObb = transformOrientedBoundingBox(sourceObb, {
      scaleU: 1.25,
      deltaAngleDeg: -25,
      translateX: 4,
    });

    const output = applyOrientedBboxTransform(img, sourceObb, targetObb);
    expect(output.width).toBe(80);
    expect(output.height).toBe(80);

    const cx = Math.round(targetObb.center.x);
    const cy = Math.round(targetObb.center.y);
    expect(output.data[(cy * output.width + cx) * 4 + 3]).toBeGreaterThan(200);
    // Corner pixel far from OBB remains transparent
    expect(output.data[3]).toBe(0);
  });
});
