import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  GARMENT_PATTERN_TILE_METERS,
  chooseGarmentPatternProjection,
  composeGarmentImagePattern,
  garmentPatternRepeat,
  generateGarmentPatternTile,
  type GarmentPatternRaster,
} from "./studio-vrm-garment-pattern";
import { FALLBACK_WARDROBE_METRICS, buildGarmentParts } from "./studio-vrm-wardrobe";

import type { GarmentPattern, GarmentPatternKind } from "../contracts/character-document-v3/character-garment-look";

const BASE = "#2b3a5e";
const pattern = (kind: GarmentPatternKind, colors: string[] = ["#f8fafc", "#b91c1c"]): GarmentPattern => ({
  kind, colors, scale: 1, rotation: 0, offset: [0, 0], projection: "auto", density: 0.5,
});
const KINDS = ["stripes", "check", "tartan", "dots", "houndstooth"] as const;

function pixel(raster: GarmentPatternRaster, x: number, y: number): string {
  const i = (y * raster.width + x) * 4;
  return Array.from(raster.rgba.subarray(i, i + 4)).join(",");
}

/** 방향별 순서 없는 이웃 쌍(경계를 어느 쪽에서 넘든 같은 경계다). */
function pair(axis: string, a: string, b: string): string {
  return `${axis}${[a, b].sort().join("|")}`;
}

function sha(raster: GarmentPatternRaster): string {
  return createHash("sha256").update(raster.rgba).digest("hex");
}

describe("G09 무늬 생성기", () => {
  it("같은 입력은 언제나 같은 픽셀을 낸다(난수 없음)", () => {
    for (const kind of KINDS) {
      expect(sha(generateGarmentPatternTile(pattern(kind), BASE)), kind).toBe(sha(generateGarmentPatternTile(pattern(kind), BASE)));
    }
    // 고정 지문: 생성 규칙이 바뀌면 저장된 문서의 무늬가 달라 보인다 — 바꿀 때는 의도적으로 갱신한다.
    expect(pixel(generateGarmentPatternTile(pattern("stripes"), BASE), 0, 0)).toBe("248,250,252,255");
    expect(pixel(generateGarmentPatternTile(pattern("stripes"), BASE), 0, 40)).toBe("43,58,94,255");
  });

  it("타일 이음매: 가장자리를 넘는 이웃 색 쌍은 모두 타일 안에도 나오는 경계다(없던 줄 · 단차가 생기지 않는다)", () => {
    for (const kind of KINDS) {
      for (const colors of [["#f8fafc"], ["#f8fafc", "#b91c1c"]]) {
        const tile = generateGarmentPatternTile(pattern(kind, colors), BASE);
        const size = tile.width;
        const inside = new Set<string>();
        for (let y = 0; y < size; y += 1) {
          for (let x = 0; x < size - 1; x += 1) inside.add(pair("h", pixel(tile, x, y), pixel(tile, x + 1, y)));
        }
        for (let x = 0; x < size; x += 1) {
          for (let y = 0; y < size - 1; y += 1) inside.add(pair("v", pixel(tile, x, y), pixel(tile, x, y + 1)));
        }
        for (let y = 0; y < size; y += 1) {
          expect(inside.has(pair("h", pixel(tile, size - 1, y), pixel(tile, 0, y))), `${kind} row ${y}`).toBe(true);
        }
        for (let x = 0; x < size; x += 1) {
          expect(inside.has(pair("v", pixel(tile, x, size - 1), pixel(tile, x, 0))), `${kind} col ${x}`).toBe(true);
        }
      }
    }
  });

  it("하운드투스는 4올-4올 두 색 2/2 능직이다(두 색만, 한 타일에 이빨 두 줄)", () => {
    const tile = generateGarmentPatternTile(pattern("houndstooth", ["#111827"]), "#f8fafc");
    const colors = new Set<string>();
    for (let i = 0; i < tile.rgba.length; i += 4) colors.add(Array.from(tile.rgba.subarray(i, i + 3)).join(","));
    expect(colors).toEqual(new Set(["17,24,39", "248,250,252"]));
    // 4올-4올 2/2 능직은 두 색이 정확히 반반이고, 모든 줄 · 모든 열에 두 색이 다 나온다.
    let dark = 0;
    for (let i = 0; i < tile.rgba.length; i += 4) if (tile.rgba[i] === 17) dark += 1;
    expect(dark).toBe(64 * 64 / 2);
    for (let line = 0; line < 64; line += 1) {
      expect(new Set(Array.from({ length: 64 }, (_, i) => pixel(tile, i, line))).size).toBe(2);
      expect(new Set(Array.from({ length: 64 }, (_, i) => pixel(tile, line, i))).size).toBe(2);
    }
  });

  it("타탄은 바탕 · 무늬 색 두 개를 모두 쓰고 날실 · 씨실 배열이 같다(대각 대칭)", () => {
    const tile = generateGarmentPatternTile(pattern("tartan"), BASE);
    const colors = new Set<string>();
    for (let i = 0; i < tile.rgba.length; i += 4) colors.add(Array.from(tile.rgba.subarray(i, i + 3)).join(","));
    expect(colors.size).toBe(3);
    // 날실 · 씨실이 같은 배열이면 대각선 (x, x) 는 그 실 색이다. 두 실의 색이 같은 자리(대각 색이 같은 x, y)는
    // 어느 실이 위에 오든 같은 색이라 (x, y) 와 (y, x) 가 같다.
    for (let y = 0; y < 64; y += 1) {
      for (let x = 0; x < 64; x += 1) {
        if (pixel(tile, x, x) === pixel(tile, y, y)) expect(pixel(tile, x, y), `${x},${y}`).toBe(pixel(tile, x, x));
      }
    }
  });

  it("사용자 이미지: 타일은 이미지를 그대로, 데칼은 가장자리를 바탕색으로 둔다", () => {
    const image: GarmentPatternRaster = { width: 2, height: 2, rgba: new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 0]) };
    const tile = composeGarmentImagePattern(image, "tile", BASE, 4);
    expect(pixel(tile, 0, 0)).toBe("255,0,0,255");
    expect(pixel(tile, 3, 0)).toBe("0,255,0,255");
    expect(pixel(tile, 3, 3)).toBe("43,58,94,255"); // 투명 픽셀은 바탕색
    const decal = composeGarmentImagePattern(image, "decal", BASE, 64);
    for (let i = 0; i < 64; i += 1) {
      expect(pixel(decal, i, 0)).toBe("43,58,94,255");
      expect(pixel(decal, 63, i)).toBe("43,58,94,255");
    }
    expect(pixel(decal, 20, 20)).toBe("255,0,0,255");
  });
});

describe("G09 투영 선택 · 반복", () => {
  const parts = (itemId: string) => buildGarmentParts(itemId, FALLBACK_WARDROBE_METRICS, 1);

  it("구 · 상자는 삼평면, 고른 원통 · 몸판은 UV, 많이 퍼진 치마는 삼평면, 천 물리 치마는 UV", () => {
    const hoodie = parts("hoodie");
    expect(chooseGarmentPatternProjection(hoodie.find((part) => part.colorRegion === "hood")!)).toBe("triplanar");
    expect(chooseGarmentPatternProjection(parts("labcoat").find((part) => part.colorRegion === "pocket")!)).toBe("triplanar");
    expect(chooseGarmentPatternProjection(hoodie.find((part) => part.colorRegion === "sleeve")!)).toBe("uv");
    expect(chooseGarmentPatternProjection(hoodie.find((part) => part.colorRegion === "body")!)).toBe("uv");
    const dressSkirt = parts("dress").find((part) => part.bone === "hips" && part.shape.kind === "lathe")!;
    expect(chooseGarmentPatternProjection(dressSkirt)).toBe("triplanar");
    expect(chooseGarmentPatternProjection(null)).toBe("uv");
    expect(chooseGarmentPatternProjection(hoodie[0]!, "triplanar")).toBe("triplanar");
  });

  it("UV 반복 횟수는 조각 둘레 · 높이에 비례해 몸판과 소매의 무늬 크기가 같다", () => {
    const shirt = parts("shirt");
    const sleeve = shirt.find((part) => part.colorRegion === "sleeve" && part.shape.kind === "cylinder")!;
    if (sleeve.shape.kind !== "cylinder") throw new Error("sleeve");
    const [around, along] = garmentPatternRepeat(sleeve, "uv", 1);
    expect(around).toBeCloseTo((2 * Math.PI * (sleeve.shape.rTop + sleeve.shape.rBottom) / 2) / GARMENT_PATTERN_TILE_METERS, 1);
    expect(along).toBeCloseTo(sleeve.shape.h / GARMENT_PATTERN_TILE_METERS, 5);
    expect(garmentPatternRepeat(sleeve, "uv", 2)[1]).toBeCloseTo(along / 2, 5);
    expect(garmentPatternRepeat(sleeve, "triplanar", 1)).toEqual([1 / GARMENT_PATTERN_TILE_METERS, 1 / GARMENT_PATTERN_TILE_METERS]);
  });
});
