import { describe, expect, it } from "vitest";

import { CUT_LIGHTING_MOODS, createCutRgbaBuffer, type CutRgbaBuffer } from "./cut-production-types";
import {
  CUT_LIGHTING_PROFILES,
  decomposeAiColoredImageToWebtoonLayers,
  generateLocalCutLayeredColoring,
} from "./cut-layered-coloring-engine";

function drawBoxWithGap(gapPx: number): CutRgbaBuffer {
  const buf = createCutRgbaBuffer(64, 64);
  const put = (x: number, y: number): void => {
    const i = (y * 64 + x) * 4;
    buf.data[i] = 30;
    buf.data[i + 1] = 28;
    buf.data[i + 2] = 36;
    buf.data[i + 3] = 255;
  };
  for (let x = 14; x <= 50; x += 1) {
    put(x, 14);
    put(x, 50);
  }
  for (let y = 14; y <= 50; y += 1) {
    put(14, y);
    if (gapPx > 0 && y >= 31 && y < 31 + gapPx) continue;
    put(50, y);
  }
  return buf;
}

function countOpaque(buf: CutRgbaBuffer): number {
  let count = 0;
  for (let i = 3; i < buf.data.length; i += 4) if (buf.data[i]! > 0) count += 1;
  return count;
}

describe("cut-layered-coloring-engine", () => {
  it("갭 클로징으로 열린 틈을 막아 밑색·셀 명암·하이라이트 3층을 분리 생성한다", () => {
    const gappedLine = drawBoxWithGap(2);
    const leaked = generateLocalCutLayeredColoring(gappedLine, { gapCloseRadius: 0 });
    expect(leaked.closedRegionCount).toBe(0);

    const closed = generateLocalCutLayeredColoring(gappedLine, {
      gapCloseRadius: 2,
      mood: "neutral-day",
      palette: {
        hair: "#112233",
        skin: "#F4CEB8",
        primaryOutfit: "#4466AA",
        secondaryOutfit: "#223344",
        accent: "#EE5566",
      },
    });
    expect(closed.closedRegionCount).toBe(1);
    expect(closed.exteriorPixelCount).toBeGreaterThan(1500);
    expect(closed.baseColorLayer).toMatchObject({
      name: "밑색",
      blendMode: "normal",
      clipBelow: false,
      source: { isServerAi: false },
    });
    expect(closed.celShadowLayer).toMatchObject({
      name: "셀 명암",
      blendMode: "multiply",
      clipBelow: true,
      source: { isServerAi: false },
    });
    expect(closed.highlightLayer).toMatchObject({
      name: "하이라이트",
      blendMode: "screen",
      clipBelow: true,
      source: { isServerAi: false },
    });
    expect(countOpaque(closed.baseColorLayer.rgba)).toBeGreaterThan(1000);
    expect(countOpaque(closed.celShadowLayer.rgba)).toBeGreaterThan(60);
    expect(countOpaque(closed.highlightLayer.rgba)).toBeGreaterThan(40);
    // 외부 모서리(0,0)는 투명해야 함
    expect(closed.baseColorLayer.rgba.data[3]).toBe(0);
    // 내부 중앙(32,32)은 primaryOutfit(#4466AA)로 칠해져야 함(avgY ≈ 32 → yRatio = 0.5)
    const midIdx = (32 * 64 + 32) * 4;
    expect([
      closed.baseColorLayer.rgba.data[midIdx],
      closed.baseColorLayer.rgba.data[midIdx + 1],
      closed.baseColorLayer.rgba.data[midIdx + 2],
    ]).toEqual([0x44, 0x66, 0xaa]);
  });

  it("5종 조명 무드가 각각 다른 명암·하이라이트 틴트를 반영한다", () => {
    const box = drawBoxWithGap(0);
    const seenShadows = new Set<string>();
    const seenHighlights = new Set<string>();
    for (const mood of CUT_LIGHTING_MOODS) {
      const res = generateLocalCutLayeredColoring(box, { mood });
      const p = CUT_LIGHTING_PROFILES[mood];
      seenShadows.add(`${p.shadowTint.r},${p.shadowTint.g},${p.shadowTint.b}`);
      seenHighlights.add(`${p.highlightTint.r},${p.highlightTint.g},${p.highlightTint.b}`);
      expect(countOpaque(res.celShadowLayer.rgba)).toBeGreaterThan(0);
      expect(countOpaque(res.highlightLayer.rgba)).toBeGreaterThan(0);
    }
    expect(seenShadows.size).toBe(CUT_LIGHTING_MOODS.length);
    expect(seenHighlights.size).toBe(CUT_LIGHTING_MOODS.length);
  });

  it("AI 단일 채색 이미지를 선화·밑색·셀 명암·하이라이트 4층으로 역분해한다", () => {
    const img = createCutRgbaBuffer(48, 48);
    for (let y = 0; y < 48; y += 1) {
      for (let x = 0; x < 48; x += 1) {
        const i = (y * 48 + x) * 4;
        if (x === 8 || x === 40 || y === 8 || y === 40) {
          // 외곽 잉크 에지
          img.data[i] = 20; img.data[i + 1] = 20; img.data[i + 2] = 24; img.data[i + 3] = 255;
        } else if (x > 8 && x < 40 && y > 8 && y < 40) {
          if (x < 16) {
            // 어두운 셀 명암 영역
            img.data[i] = 45; img.data[i + 1] = 55; img.data[i + 2] = 75; img.data[i + 3] = 255;
          } else if (x > 33) {
            // 밝은 하이라이트 영역
            img.data[i] = 245; img.data[i + 1] = 238; img.data[i + 2] = 230; img.data[i + 3] = 255;
          } else {
            // 중간톤 밑색
            img.data[i] = 160; img.data[i + 1] = 128; img.data[i + 2] = 116; img.data[i + 3] = 255;
          }
        }
      }
    }
    const decomposed = decomposeAiColoredImageToWebtoonLayers(img, {
      mood: "warm-sunset",
      source: { isServerAi: true, provider: "cloudflare", model: "flux-color", transport: "server" },
    });
    expect(countOpaque(decomposed.lineartLayer.rgba)).toBeGreaterThan(50);
    expect(countOpaque(decomposed.baseColorLayer.rgba)).toBeGreaterThan(500);
    expect(countOpaque(decomposed.celShadowLayer.rgba)).toBeGreaterThan(100);
    expect(countOpaque(decomposed.highlightLayer.rgba)).toBeGreaterThan(100);
    expect(decomposed.celShadowLayer).toMatchObject({ blendMode: "multiply", clipBelow: true });
    expect(decomposed.highlightLayer).toMatchObject({ blendMode: "screen", clipBelow: true });
    expect(decomposed.lineartLayer.source.isServerAi).toBe(true);
  });

  it("shadowLuminance 0 및 NaN 임계값에서도 0 나눗셈이나 NaN 없이 역분해한다", () => {
    const img = createCutRgbaBuffer(16, 16);
    for (let i = 0; i < img.data.length; i += 4) {
      img.data[i] = 0;
      img.data[i + 1] = 0;
      img.data[i + 2] = 0;
      img.data[i + 3] = 255;
    }
    const zeroShadow = decomposeAiColoredImageToWebtoonLayers(img, {
      shadowLuminance: 0,
      edgeThreshold: Number.NaN,
      highlightLuminance: Number.NaN,
    });
    for (const layer of zeroShadow.layers) {
      for (const value of layer.rgba.data) {
        expect(Number.isFinite(value)).toBe(true);
      }
    }
    expect(zeroShadow.celShadowLayer.rgba.data[3]).toBe(0);

    const nanShadow = decomposeAiColoredImageToWebtoonLayers(img, {
      shadowLuminance: Number.NaN,
    });
    expect(nanShadow.celShadowLayer.rgba.data[3]).toBeGreaterThan(0);
  });
});
