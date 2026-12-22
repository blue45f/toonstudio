import { describe, expect, it } from "vitest";

import {
  removeSpriteSheetSolidBackground,
  stabilizeSpriteSheetCellAlignment,
} from "./studio-virtual-space-sprite-pixel-tools";

function setPixel(
  buf: Uint8ClampedArray,
  width: number,
  x: number,
  y: number,
  r: number,
  g: number,
  b: number,
  a = 255,
): void {
  const idx = (y * width + x) * 4;
  buf[idx] = r;
  buf[idx + 1] = g;
  buf[idx + 2] = b;
  buf[idx + 3] = a;
}

function getAlpha(buf: Uint8ClampedArray, width: number, x: number, y: number): number {
  return buf[(y * width + x) * 4 + 3] ?? 0;
}

describe("studio-virtual-space-sprite-pixel-tools", () => {
  it("외곽과 연결된 단색 흰 배경만 투명화하고 캐릭터 내부의 흰색 눈 하이라이트는 100% 보존한다", () => {
    const w = 16;
    const h = 16;
    const rgba = new Uint8ClampedArray(w * h * 4);
    // 전체를 흰색 배경(#ffffff)으로 채움
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        setPixel(rgba, w, x, y, 255, 255, 255, 255);
      }
    }
    // 5..10 x 5..10 영역에 어두운 외곽선 캐릭터 실루엣을 그림
    for (let y = 5; y <= 10; y += 1) {
      for (let x = 5; x <= 10; x += 1) {
        setPixel(rgba, w, x, y, 28, 36, 48, 255);
      }
    }
    // 캐릭터 내부(7,7)~(8,8)에 배경과 동일한 순백색(#ffffff) 안구 하이라이트 배치
    setPixel(rgba, w, 7, 7, 255, 255, 255, 255);
    setPixel(rgba, w, 8, 8, 255, 255, 255, 255);

    const res = removeSpriteSheetSolidBackground(rgba, w, h, 16, 16);
    expect(res.removedPixels).toBeGreaterThan(150);
    expect(res.detectedHex).toBe("#ffffff");
    // 바깥 배경 코너는 투명화됨
    expect(getAlpha(res.pixels, w, 0, 0)).toBe(0);
    expect(getAlpha(res.pixels, w, 15, 15)).toBe(0);
    // 외곽선 안쪽에 닫혀 있는 순백색 눈 하이라이트는 그대로 불투명(255) 유지!
    expect(getAlpha(res.pixels, w, 7, 7)).toBe(255);
    expect(getAlpha(res.pixels, w, 8, 8)).toBe(255);
  });

  it("2톤 체커보드 배경도 외곽에서 감지해 깔끔하게 제거한다", () => {
    const w = 16;
    const h = 16;
    const rgba = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const light = ((x >> 1) + (y >> 1)) % 2 === 0;
        const v = light ? 238 : 204;
        setPixel(rgba, w, x, y, v, v, v, 255);
      }
    }
    for (let y = 6; y <= 9; y += 1) {
      for (let x = 6; x <= 9; x += 1) {
        setPixel(rgba, w, x, y, 18, 120, 110, 255);
      }
    }
    const res = removeSpriteSheetSolidBackground(rgba, w, h, 16, 16);
    expect(getAlpha(res.pixels, w, 0, 0)).toBe(0);
    expect(getAlpha(res.pixels, w, 2, 0)).toBe(0);
    expect(getAlpha(res.pixels, w, 7, 7)).toBe(255);
  });

  it("이미 투명한 스프라이트 시트는 불필요하게 변형하지 않는다", () => {
    const w = 16;
    const h = 16;
    const rgba = new Uint8ClampedArray(w * h * 4);
    setPixel(rgba, w, 7, 7, 240, 120, 60, 255);
    const res = removeSpriteSheetSolidBackground(rgba, w, h, 16, 16);
    expect(res.removedPixels).toBe(0);
    expect(res.detectedHex).toBeNull();
    expect(getAlpha(res.pixels, w, 7, 7)).toBe(255);
  });

  it("프레임 간 좌우 중심 흔들림과 발끝 부양 오차를 셀 클리핑 없이 중앙값으로 정렬한다", () => {
    // 1행 × 3프레임 (각 셀 16×16, 전체 48×16)
    const cellW = 16;
    const cellH = 16;
    const w = cellW * 3;
    const h = cellH;
    const rgba = new Uint8ClampedArray(w * h * 4);

    const drawBlock = (col: number, leftX: number, bottomY: number) => {
      for (let y = bottomY - 5; y <= bottomY; y += 1) {
        for (let x = leftX; x <= leftX + 3; x += 1) {
          setPixel(rgba, w, col * cellW + x, y, 20, 160, 140, 255);
        }
      }
    };

    // 프레임 0: 정상 중앙(x=6..9, bottom=13)
    drawBlock(0, 6, 13);
    // 프레임 1: 오른쪽으로 3px 튀고 위로 4px 붕 뜬 오차 프레임(x=9..12, bottom=9)
    drawBlock(1, 9, 9);
    // 프레임 2: 정상 중앙(x=6..9, bottom=13)
    drawBlock(2, 6, 13);

    const res = stabilizeSpriteSheetCellAlignment(rgba, w, h, cellW, cellH, 1, 3);
    expect(res.adjustedCells).toBe(1);
    expect(res.maxShiftX).toBe(3);
    expect(res.maxShiftY).toBeGreaterThanOrEqual(3);

    // 보정 후 프레임 1의 중심 픽셀이 프레임 0과 동일한 x=7 근처로 이동했는지 검증
    expect(getAlpha(res.pixels, w, cellW + 7, 11)).toBe(255);
    expect(getAlpha(res.pixels, w, cellW + 12, 9)).toBe(0);
  });
});
