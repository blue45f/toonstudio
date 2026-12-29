import { describe, expect, it } from "vitest";

import { cleanInkInRegion, normalizeCutRegion, stampCrowdOrPropsInRegion } from "./cut-gesture-region-tools";
import { CUT_PSD_FOLDERS, createCutRgbaBuffer } from "./cut-production-types";

function fillRect(buf: ReturnType<typeof createCutRgbaBuffer>, x0: number, y0: number, x1: number, y1: number, r: number, g: number, b: number, a = 255): void {
  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) {
      const idx = (y * buf.width + x) * 4;
      buf.data[idx] = r;
      buf.data[idx + 1] = g;
      buf.data[idx + 2] = b;
      buf.data[idx + 3] = a;
    }
  }
}

function countAlphaInside(buf: ReturnType<typeof createCutRgbaBuffer>, x0: number, y0: number, x1: number, y1: number): number {
  let count = 0;
  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) {
      if (buf.data[(y * buf.width + x) * 4 + 3]! > 0) count += 1;
    }
  }
  return count;
}

describe("cut-gesture-region-tools", () => {
  it("정규화 영역을 0..1로 클램프하고 좌표 순서를 정렬한다", () => {
    expect(normalizeCutRegion({ x0: 1.4, y0: 0.8, x1: -0.2, y1: 0.2 })).toEqual({ x0: 0, y0: 0.2, x1: 1, y1: 0.8 });
    expect(normalizeCutRegion({ x0: Number.NaN, y0: 0.3, x1: 0.5, y1: Number.POSITIVE_INFINITY })).toEqual({ x0: 0, y0: 0, x1: 0.5, y1: 0.3 });
  });

  it("cleanInkInRegion은 영역 내부만 선화로 정리하고 영역 바깥과 입력 버퍼를 보존한다", () => {
    const src = createCutRgbaBuffer(64, 64);
    fillRect(src, 2, 2, 12, 12, 210, 44, 155, 222);
    fillRect(src, 22, 24, 46, 27, 59, 130, 196, 255);
    fillRect(src, 32, 18, 35, 44, 59, 130, 196, 255);
    const snapshot = new Uint8ClampedArray(src.data);

    const res = cleanInkInRegion(src, { x0: 0.25, y0: 0.25, x1: 0.85, y1: 0.85 }, { lineWidth: 1.6, detail: 0.7 });
    expect(src.data).toEqual(snapshot);
    expect(res.cleanedPixelCount).toBeGreaterThan(20);
    const { x0, y0, x1, y1 } = res.pixelBounds;
    for (let y = 0; y < 64; y += 1) {
      for (let x = 0; x < 64; x += 1) {
        if (x >= x0 && x < x1 && y >= y0 && y < y1) continue;
        const i = (y * 64 + x) * 4;
        expect([res.rgba.data[i], res.rgba.data[i + 1], res.rgba.data[i + 2], res.rgba.data[i + 3]])
          .toEqual([snapshot[i], snapshot[i + 1], snapshot[i + 2], snapshot[i + 3]]);
      }
    }
    const inkIdx = (25 * 64 + 33) * 4;
    expect(res.rgba.data[inkIdx]).toBe(0x1e);
    expect(res.rgba.data[inkIdx + 1]).toBe(0x1c);
    expect(res.rgba.data[inkIdx + 2]).toBe(0x24);
    expect(res.rgba.data[inkIdx + 3]).toBeGreaterThan(150);
  });

  it("stampCrowdOrPropsInRegion은 04 배경·군중 폴더 로컬 레이어를 만들고 avoidBoxes 충돌을 회피한다", () => {
    const avoid = { x: 10, y: 10, w: 90, h: 90 };
    const result = stampCrowdOrPropsInRegion({
      width: 160,
      height: 160,
      region: { x0: 0.05, y0: 0.25, x1: 0.95, y1: 0.95 },
      kind: "korean-crowd",
      horizonYRatio: 0.35,
      avoidBoxes: [avoid],
      seed: 19,
    });
    expect(result.layer.role).toBe("background");
    expect(result.layer.folder).toBe(CUT_PSD_FOLDERS.backgroundCrowd);
    expect(result.layer.source).toEqual({ isServerAi: false });
    expect(result.layer.aiProvenance).toBeUndefined();
    expect(result.placedCount).toBeGreaterThan(0);
    expect(result.skippedByCollisionCount).toBeGreaterThan(0);
    expect(countAlphaInside(result.layer.rgba, avoid.x, avoid.y, avoid.x + avoid.w, avoid.y + avoid.h)).toBe(0);
  });

  it("소실선 아래쪽(가까운 위치)의 스탬프가 위쪽(먼 위치)보다 더 크게 그려진다", () => {
    const farStamp = stampCrowdOrPropsInRegion({ width: 180, height: 180, region: { x0: 0.25, y0: 0.32, x1: 0.75, y1: 0.56 }, kind: "cafe-props", horizonYRatio: 0.25, seed: 7 });
    const nearStamp = stampCrowdOrPropsInRegion({ width: 180, height: 180, region: { x0: 0.25, y0: 0.7, x1: 0.75, y1: 0.94 }, kind: "cafe-props", horizonYRatio: 0.25, seed: 7 });
    expect(farStamp.placedCount).toBeGreaterThan(0);
    expect(nearStamp.placedCount).toBeGreaterThan(0);
    expect(countAlphaInside(nearStamp.layer.rgba, 0, 0, 180, 180)).toBeGreaterThan(countAlphaInside(farStamp.layer.rgba, 0, 0, 180, 180));
  });

  it("street-props와 school-props 스탬프도 결정적으로 로컬 RGBA 픽셀을 채운다", () => {
    const street = stampCrowdOrPropsInRegion({ width: 140, height: 140, region: { x0: 0.1, y0: 0.4, x1: 0.9, y1: 0.95 }, kind: "street-props", horizonYRatio: 0.38, seed: 31 });
    const school = stampCrowdOrPropsInRegion({ width: 140, height: 140, region: { x0: 0.1, y0: 0.4, x1: 0.9, y1: 0.95 }, kind: "school-props", horizonYRatio: 0.38, seed: 31 });
    expect(street.placedCount).toBeGreaterThan(0);
    expect(school.placedCount).toBeGreaterThan(0);
    expect(countAlphaInside(street.layer.rgba, 0, 0, 140, 140)).toBeGreaterThan(40);
    expect(countAlphaInside(school.layer.rgba, 0, 0, 140, 140)).toBeGreaterThan(40);
  });
});
