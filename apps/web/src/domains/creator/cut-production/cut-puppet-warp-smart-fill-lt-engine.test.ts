import { describe, expect, it } from "vitest";

import { CUT_PSD_FOLDERS, createCutRgbaBuffer, type CutRgbaBuffer } from "./cut-production-types";
import {
  applyPuppetWarpToRgba,
  convertRgbaToLinesAndScreentones,
  fillFromReferenceLineartWithGapClose,
  SCREENTONE_PATTERN_IDS,
  SCREENTONE_PATTERN_LABELS,
} from "./cut-puppet-warp-smart-fill-lt-engine";

function paintRect(buf: CutRgbaBuffer, x0: number, y0: number, x1: number, y1: number, r: number, g: number, b: number, a = 255): void {
  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) {
      const i = (y * buf.width + x) * 4;
      buf.data[i] = r; buf.data[i + 1] = g; buf.data[i + 2] = b; buf.data[i + 3] = a;
    }
  }
}

function alphaAt(buf: CutRgbaBuffer, x: number, y: number): number {
  return buf.data[(y * buf.width + x) * 4 + 3] ?? 0;
}

function countNonZeroAlpha(buf: CutRgbaBuffer): number {
  let count = 0;
  for (let i = 3; i < buf.data.length; i += 4) if ((buf.data[i] ?? 0) > 0) count += 1;
  return count;
}

function createBoxWithBottomGap(gapWidth: number): CutRgbaBuffer {
  const buf = createCutRgbaBuffer(48, 48);
  paintRect(buf, 10, 10, 38, 12, 24, 22, 30, 255);
  paintRect(buf, 10, 10, 12, 38, 24, 22, 30, 255);
  paintRect(buf, 36, 10, 38, 38, 24, 22, 30, 255);
  paintRect(buf, 10, 36, 38, 38, 24, 22, 30, 255);
  paintRect(buf, 22, 36, 22 + gapWidth, 38, 0, 0, 0, 0);
  return buf;
}

describe("cut-puppet-warp-smart-fill-lt-engine", () => {
  it("applyPuppetWarpToRgba는 핀이 없을 때 입력을 변경하지 않고 정확한 복제본을 반환한다", () => {
    const src = createCutRgbaBuffer(32, 32);
    paintRect(src, 10, 10, 18, 18, 220, 80, 60, 255);
    const snapshot = new Uint8ClampedArray(src.data);

    const res = applyPuppetWarpToRgba(src, []);
    expect(src.data).toEqual(snapshot);
    expect(res.rgba.data).toEqual(snapshot);
    expect(res.rgba.data).not.toBe(src.data);
    expect(res.movedPinCount).toBe(0);
    expect(res.warpedLayer.source).toEqual({ isServerAi: false });
  });

  it("applyPuppetWarpToRgba는 핀 변위에 따라 픽셀을 이동시키고 비정상 좌표·강성도 안전하게 클램프한다", () => {
    const src = createCutRgbaBuffer(64, 64);
    paintRect(src, 8, 28, 16, 36, 40, 120, 230, 255);
    paintRect(src, 28, 28, 36, 36, 230, 60, 60, 255);
    const snapshot = new Uint8ClampedArray(src.data);

    const res = applyPuppetWarpToRgba(src, [
      { id: "anchor", fromX: 0.18, fromY: 0.5, toX: 0.18, toY: 0.5, stiffness: 3 },
      { id: "pull", fromX: 0.5, fromY: 0.5, toX: 0.75, toY: 0.5, stiffness: 1.5 },
    ]);
    expect(src.data).toEqual(snapshot);
    expect(res.movedPinCount).toBe(1);
    expect(res.warpedLayer.source).toEqual({ isServerAi: false });
    expect(res.rgba.data[(32 * 64 + 48) * 4] ?? 0).toBeGreaterThan(200);
    expect(alphaAt(res.rgba, 48, 32)).toBeGreaterThan(200);
    expect(res.rgba.data[(32 * 64 + 12) * 4 + 2] ?? 0).toBeGreaterThan(190);
    expect(alphaAt(res.rgba, 12, 32)).toBeGreaterThan(200);

    const extreme = applyPuppetWarpToRgba(src, [
      { id: "nan", fromX: Number.NaN, fromY: -5, toX: 4, toY: Number.POSITIVE_INFINITY, stiffness: -2 },
    ]);
    expect(extreme.warpedLayer.source).toEqual({ isServerAi: false });
    expect(extreme.rgba.data.every((v) => Number.isFinite(v))).toBe(true);
  });

  it("fillFromReferenceLineartWithGapClose는 4px 틈새를 gapClosePx=4로 막고 gapClosePx=0에서 누수하며 선화 밑으로 트랩 확장한다", () => {
    const lineart = createBoxWithBottomGap(4);
    const seed = { xRatio: 0.5, yRatio: 0.5, colorHex: "#4A8FE7" };

    const closed = fillFromReferenceLineartWithGapClose({ lineartRgba: lineart, seeds: [seed], gapClosePx: 4, expandTrapPx: 1 });
    const leaked = fillFromReferenceLineartWithGapClose({ lineartRgba: lineart, seeds: [seed], gapClosePx: 0, expandTrapPx: 0 });
    const clamped = fillFromReferenceLineartWithGapClose({ lineartRgba: lineart, seeds: [seed], gapClosePx: 25, expandTrapPx: 9 });

    expect(closed.closedGapPx).toBe(4);
    expect(clamped.closedGapPx).toBe(8);
    expect(closed.fillLayer.role).toBe("base-color");
    expect(closed.fillLayer.folder).toBe(CUT_PSD_FOLDERS.characterColor);
    expect(closed.fillLayer.source).toEqual({ isServerAi: false });
    expect(alphaAt(closed.fillLayer.rgba, 24, 24)).toBe(255);
    expect(alphaAt(closed.fillLayer.rgba, 2, 2)).toBe(0);
    expect(alphaAt(closed.fillLayer.rgba, 24, 44)).toBe(0);
    expect(alphaAt(closed.fillLayer.rgba, 11, 24)).toBe(255);
    expect(alphaAt(closed.fillLayer.rgba, 9, 24)).toBe(0);
    expect(alphaAt(leaked.fillLayer.rgba, 2, 2)).toBe(255);
    expect(leaked.filledPixelCount).toBeGreaterThan(closed.filledPixelCount);
  });

  it("fillFromReferenceLineartWithGapClose는 다중 시드 분리 채우기와 빈 시드 입력을 안전하게 처리한다", () => {
    const lineart = createCutRgbaBuffer(48, 48);
    paintRect(lineart, 23, 0, 25, 48, 20, 20, 24, 255);
    const multi = fillFromReferenceLineartWithGapClose({
      lineartRgba: lineart,
      seeds: [
        { xRatio: 0.2, yRatio: 0.5, colorHex: "#E05A47" },
        { xRatio: 0.8, yRatio: 0.5, colorHex: "#3C9D6D" },
      ],
      gapClosePx: 2,
      expandTrapPx: 1,
    });
    expect(multi.fillLayer.rgba.data[(24 * 48 + 8) * 4]).toBe(0xe0);
    expect(multi.fillLayer.rgba.data[(24 * 48 + 40) * 4 + 1]).toBe(0x9d);

    const empty = fillFromReferenceLineartWithGapClose({ lineartRgba: lineart, seeds: [], gapClosePx: 4, expandTrapPx: 1 });
    expect(empty.filledPixelCount).toBe(0);
    expect(empty.fillLayer.source).toEqual({ isServerAi: false });

    const whitePaper = createCutRgbaBuffer(48, 48);
    paintRect(whitePaper, 0, 0, 48, 48, 255, 255, 255, 255);
    paintRect(whitePaper, 10, 10, 38, 12, 24, 22, 30, 255);
    paintRect(whitePaper, 10, 10, 12, 38, 24, 22, 30, 255);
    paintRect(whitePaper, 36, 10, 38, 38, 24, 22, 30, 255);
    paintRect(whitePaper, 10, 36, 38, 38, 24, 22, 30, 255);
    const whiteFilled = fillFromReferenceLineartWithGapClose({
      lineartRgba: whitePaper,
      seeds: [{ xRatio: 0.5, yRatio: 0.5, colorHex: "#6AA4D9" }],
      gapClosePx: 2,
      expandTrapPx: 1,
    });
    expect(alphaAt(whiteFilled.fillLayer.rgba, 24, 24)).toBe(255);
    expect(alphaAt(whiteFilled.fillLayer.rgba, 2, 2)).toBe(0);
  });

  it("convertRgbaToLinesAndScreentones는 선화와 4종 회전 스크린톤을 아래→위 Z순서로 생성한다", () => {
    const src = createCutRgbaBuffer(64, 64);
    paintRect(src, 4, 4, 60, 60, 238, 238, 238, 255);
    paintRect(src, 10, 12, 54, 52, 152, 152, 152, 255);
    paintRect(src, 18, 20, 46, 46, 56, 56, 56, 255);
    const snapshot = new Uint8ClampedArray(src.data);

    const buffersByPattern: Uint8ClampedArray[] = [];
    for (const pattern of SCREENTONE_PATTERN_IDS) {
      expect(SCREENTONE_PATTERN_LABELS[pattern].length).toBeGreaterThan(0);
      const res = convertRgbaToLinesAndScreentones({ rgba: src, pattern, lpi: 60, angleDeg: 45, toneLevels: 3 });
      expect(src.data).toEqual(snapshot);
      expect(res.inkPixelCount).toBeGreaterThan(80);
      expect(res.tonePixelCount).toBeGreaterThan(120);
      expect(res.midtoneLayer).toBeDefined();
      if (!res.midtoneLayer) throw new Error("3단계 톤 변환에서는 midtoneLayer가 있어야 합니다.");
      expect(countNonZeroAlpha(res.midtoneLayer.rgba)).toBeGreaterThan(40);
      expect(countNonZeroAlpha(res.shadowToneLayer.rgba)).toBeGreaterThan(40);
      expect(res.layers).toEqual([res.midtoneLayer, res.shadowToneLayer, res.lineartLayer]);
      for (const layer of res.layers) expect(layer.source).toEqual({ isServerAi: false });
      buffersByPattern.push(res.shadowToneLayer.rgba.data);
    }

    for (let a = 0; a < buffersByPattern.length; a += 1) {
      for (let b = a + 1; b < buffersByPattern.length; b += 1) {
        expect(buffersByPattern[a]).not.toEqual(buffersByPattern[b]);
      }
    }

    const twoLevel = convertRgbaToLinesAndScreentones({ rgba: src, pattern: "line", lpi: 45, angleDeg: 0, toneLevels: 2 });
    const rotated = convertRgbaToLinesAndScreentones({ rgba: src, pattern: "line", lpi: 45, angleDeg: 60, toneLevels: 2 });
    expect(twoLevel.midtoneLayer).toBeUndefined();
    expect(twoLevel.layers).toEqual([twoLevel.shadowToneLayer, twoLevel.lineartLayer]);
    expect(twoLevel.shadowToneLayer.rgba.data).not.toEqual(rotated.shadowToneLayer.rgba.data);
  });
});
