import { describe, expect, it, vi } from "vitest";

import { smudgeBrushWeight, smudgeStroke } from "./smudge";
import type { SmudgePixelPoint } from "./smudge-path";

// ---------------------------------------------------------------------------
// 테스트 픽스처 — studio-magic-wand.test.ts 의 imageDataFromGrid 와 동일한 기법(색 그리드 → RGBA 버퍼).
// ---------------------------------------------------------------------------

/** w*h RGBA 버퍼를 좌표 기반 색상 함수로 만든다(2색 하드 에지 등 임의 패턴에 쓰기 편함). */
function makeImageData(
  w: number,
  h: number,
  colorAt: (x: number, y: number) => readonly [number, number, number, number],
): Uint8ClampedArray {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [r, g, b, a] = colorAt(x, y);
      const idx = (y * w + x) * 4;
      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = b;
      data[idx + 3] = a;
    }
  }
  return data;
}

function pixelAt(data: Uint8ClampedArray, w: number, x: number, y: number): [number, number, number, number] {
  const idx = (y * w + x) * 4;
  return [data[idx]!, data[idx + 1]!, data[idx + 2]!, data[idx + 3]!];
}

// ---------------------------------------------------------------------------
// smudgeBrushWeight
// ---------------------------------------------------------------------------

describe("smudgeBrushWeight", () => {
  it("is 1 at the center", () => {
    expect(smudgeBrushWeight(0, 0, 10)).toBe(1);
  });

  it("is 0 exactly at the radius and beyond", () => {
    expect(smudgeBrushWeight(10, 0, 10)).toBe(0);
    expect(smudgeBrushWeight(11, 0, 10)).toBe(0);
    expect(smudgeBrushWeight(0, 20, 10)).toBe(0);
  });

  it("is monotonically non-increasing as distance grows along a radius", () => {
    const distances = [0, 2, 4, 6, 8, 9.9];
    const weights = distances.map((d) => smudgeBrushWeight(d, 0, 10));
    for (let i = 1; i < weights.length; i++) {
      expect(weights[i]!).toBeLessThanOrEqual(weights[i - 1]!);
    }
  });
});

// ---------------------------------------------------------------------------
// smudgeStroke
// ---------------------------------------------------------------------------

describe("smudgeStroke", () => {
  const W = 20;
  const H = 10;
  const RED: [number, number, number, number] = [255, 0, 0, 255];
  const BLUE: [number, number, number, number] = [0, 0, 255, 255];

  function hardEdgeImage(): Uint8ClampedArray {
    return makeImageData(W, H, (x) => (x < 10 ? RED : BLUE));
  }

  it("points.length < 2 returns the input unchanged (same reference)", () => {
    const data = hardEdgeImage();
    const result = smudgeStroke(data, W, H, [{ x: 5, y: 5 }], 5, 0.5);
    expect(result).toBe(data);
    expect(pixelAt(data, W, 5, 5)).toEqual(RED);
  });

  it("strength = 0 returns the input unchanged (same reference)", () => {
    const data = hardEdgeImage();
    const points: SmudgePixelPoint[] = [
      { x: 4, y: 5 },
      { x: 16, y: 5 },
    ];
    const result = smudgeStroke(data, W, H, points, 5, 0);
    expect(result).toBe(data);
    expect(pixelAt(data, W, 11, 5)).toEqual(BLUE);
  });

  it("빈 곳으로 아주 옅게 끌려간 색도 어두워지지 않는다", () => {
    const w = 120, h = 60;
    const data = makeImageData(w, h, (x) => (x < 40 ? [200, 120, 40, 255] : [0, 0, 0, 0]));
    for (let stroke = 0; stroke < 3; stroke += 1) smudgeStroke(data, w, h, [{ x: 20, y: 30 }, { x: 100, y: 30 }], 20, 0.1);
    const faint = Array.from({ length: w * h }, (_, at) => pixelAt(data, w, at % w, Math.floor(at / w))).filter(([, , , a]) => a > 0 && a < 8);
    expect(faint.length).toBeGreaterThan(20);
    for (const [r, g, b] of faint) {
      expect(Math.abs(r - 200)).toBeLessThanOrEqual(3);
      expect(Math.abs(g - 120)).toBeLessThanOrEqual(3);
      expect(Math.abs(b - 40)).toBeLessThanOrEqual(3);
    }
  });

  it("flat-color image is unchanged after smudge (no-op sanity check)", () => {
    const flat = makeImageData(W, H, () => [123, 45, 67, 200]);
    const before = flat.slice();
    const points: SmudgePixelPoint[] = [
      { x: 4, y: 5 },
      { x: 16, y: 5 },
    ];
    smudgeStroke(flat, W, H, points, 5, 0.8);
    expect(flat).toEqual(before);
  });

  it("blends the leading (blue) side toward red near a crossed hard edge, and leaves far pixels untouched", () => {
    const data = hardEdgeImage();
    const points: SmudgePixelPoint[] = [
      { x: 4, y: 5 },
      { x: 16, y: 5 },
    ];
    smudgeStroke(data, W, H, points, 3, 0.9);

    // 경계 바로 오른쪽(파랑 쪽)이 빨강 방향으로 섞여야 한다.
    const [r, g, b, a] = pixelAt(data, W, 11, 5);
    expect(r).toBeGreaterThan(0);
    expect(b).toBeLessThan(255);
    expect(g).toBe(0); // 빨강/파랑 둘 다 G=0 이므로 블렌드해도 G 는 변하지 않는다.
    expect(a).toBe(255); // 양쪽 다 불투명이므로 알파는 그대로.

    // 스트로크 반경 밖(수직으로 멀리 떨어진, 또는 스트로크 범위 밖 모서리)은 영향받지 않는다.
    expect(pixelAt(data, W, 11, 9)).toEqual(BLUE); // dy=4 > radius=3
    expect(pixelAt(data, W, 0, 0)).toEqual(RED); // 스트로크에서 멀리 떨어진 모서리
  });

  it("stroke starting at/near x=0,y=0 does not crash and clamps sampling to image bounds", () => {
    const data = makeImageData(W, H, (x, y) => [x * 10, y * 20, 100, 255]);
    const points: SmudgePixelPoint[] = [
      { x: 0, y: 0 },
      { x: 5, y: 5 },
    ];
    expect(() => smudgeStroke(data, W, H, points, 5, 0.7)).not.toThrow();
    for (let i = 0; i < data.length; i++) {
      expect(Number.isFinite(data[i])).toBe(true);
      expect(data[i]!).toBeGreaterThanOrEqual(0);
      expect(data[i]!).toBeLessThanOrEqual(255);
    }
  });

  it("dragging from an opaque region into a fully transparent region raises alpha partway", () => {
    const OPAQUE: [number, number, number, number] = [200, 50, 50, 255];
    const TRANSPARENT: [number, number, number, number] = [0, 0, 0, 0];
    const data = makeImageData(W, H, (x) => (x < 10 ? OPAQUE : TRANSPARENT));
    const points: SmudgePixelPoint[] = [
      { x: 4, y: 5 },
      { x: 16, y: 5 },
    ];
    smudgeStroke(data, W, H, points, 4, 0.9);

    const [, , , a] = pixelAt(data, W, 11, 5);
    expect(a).toBeGreaterThan(0);
    expect(a).toBeLessThan(255);

    /*
     * 번져 나간 자락은 옅어질 뿐 어두워지지 않는다.
     *
     * getImageData 의 straight RGBA 를 그대로 보간하면 투명 픽셀의 의미 없는 (0,0,0) 이 섞여
     * 색이 알파와 같은 비율로 끌려 내려간다 — 합성에서 알파가 이미 한 번 옅게 만드는데 색까지
     * 어두워지므로 자락이 탁한 회갈색이 된다. 실측(원본 200,50,50): 알파 55 인 픽셀이
     * (43,12,12) 로 읽혔다. 프리멀티플라이드로 섞으면 같은 픽셀이 (200,50,50) 을 유지한다.
     */
    for (let x = 0; x < W; x += 1) {
      const [r, g, b, alpha] = pixelAt(data, W, x, 5);
      if (alpha <= 0) continue;
      expect(r).toBeGreaterThan(190);
      expect(g).toBeGreaterThan(40);
      expect(g).toBeLessThan(60);
      expect(b).toBeLessThan(60);
    }

    // 반경 밖(수직으로 멀리 떨어진 지점)은 알파가 그대로 0.
    expect(pixelAt(data, W, 11, 9)[3]).toBe(0);
  });

  it("an opaque-on-opaque smudge is unchanged by premultiplication", () => {
    const LEFT: [number, number, number, number] = [200, 50, 50, 255];
    const RIGHT: [number, number, number, number] = [20, 180, 90, 255];
    const data = makeImageData(W, H, (x) => (x < 10 ? LEFT : RIGHT));
    smudgeStroke(data, W, H, [{ x: 4, y: 5 }, { x: 16, y: 5 }], 4, 0.9);

    // 양쪽이 불투명하면 프리멀티플라이드 식은 straight 보간과 같은 값이라, 기존 결과가
    // 한 비트도 움직이지 않아야 한다 — 알파는 255 로 남고 색은 두 색 사이에 머문다.
    for (let x = 0; x < W; x += 1) {
      const [r, g, b, alpha] = pixelAt(data, W, x, 5);
      expect(alpha).toBe(255);
      expect(r).toBeGreaterThanOrEqual(Math.min(LEFT[0], RIGHT[0]) - 1);
      expect(r).toBeLessThanOrEqual(Math.max(LEFT[0], RIGHT[0]) + 1);
      expect(g).toBeGreaterThanOrEqual(Math.min(LEFT[1], RIGHT[1]) - 1);
      expect(g).toBeLessThanOrEqual(Math.max(LEFT[1], RIGHT[1]) + 1);
      expect(b).toBeGreaterThanOrEqual(Math.min(LEFT[2], RIGHT[2]) - 1);
      expect(b).toBeLessThanOrEqual(Math.max(LEFT[2], RIGHT[2]) + 1);
    }
  });

  it("supports hardness control in smudgeBrushWeight and smudgeStroke", () => {
    expect(smudgeBrushWeight(5, 0, 10, 1)).toBe(1); // inside coreRatio = 0.8 * 10 = 8
    expect(smudgeBrushWeight(5, 0, 10, 0)).toBeCloseTo(0.25, 5); // quadratic falloff from center
  });

  it("fingerPaintColor injects foreground pigment at stroke start and decays along the stroke", () => {
    const WHITE: [number, number, number, number] = [255, 255, 255, 255];
    const data = makeImageData(W, H, () => WHITE);
    smudgeStroke(
      data,
      W,
      H,
      [
        { x: 2, y: 5 },
        { x: 17, y: 5 },
      ],
      3,
      0.85,
      {
        fingerPaintColor: { r: 220, g: 20, b: 40 },
        fingerPaintAmount: 0.9,
        fingerPaintDecay: 0.35,
      },
    );

    // Early along the stroke (x=4), red fingertip pigment is strongly deposited (green/blue lowered)
    const early = pixelAt(data, W, 4, 5);
    expect(early[1]).toBeLessThan(200);
    expect(early[2]).toBeLessThan(200);

    // Late along the stroke (x=16), fingertip pigment has decayed toward the white canvas
    const late = pixelAt(data, W, 16, 5);
    expect(late[1]).toBeGreaterThan(early[1]);
  });

  it("allocates lazy 64x64 Int8Array residual tiles only for touched tiles on a sparse stroke", () => {
    const dim = 512;
    const data = new Uint8ClampedArray(dim * dim * 4);
    for (let y = 0; y < 80; y += 1) {
      for (let x = 0; x < 80; x += 1) {
        const idx = (y * dim + x) * 4;
        data[idx] = (x * 3) & 255;
        data[idx + 1] = (y * 3) & 255;
        data[idx + 2] = 120;
        data[idx + 3] = 255;
      }
    }
    const OrigInt8Array = globalThis.Int8Array;
    const allocatedLengths: number[] = [];
    const TrackingInt8Array = new Proxy(OrigInt8Array, {
      construct(target, args, newTarget) {
        const instance = Reflect.construct(target, args, newTarget) as Int8Array;
        allocatedLengths.push(instance.length);
        return instance;
      },
    });
    vi.stubGlobal("Int8Array", TrackingInt8Array);
    try {
      smudgeStroke(
        data,
        dim,
        dim,
        [
          { x: 10, y: 12 },
          { x: 24, y: 18 },
        ],
        8,
        0.35,
      );
    } finally {
      vi.unstubAllGlobals();
    }
    expect(allocatedLengths.length).toBeGreaterThanOrEqual(1);
    expect(allocatedLengths.length).toBeLessThanOrEqual(4);
    expect(allocatedLengths.every((len) => len === 64 * 64 * 4)).toBe(true);
    expect(allocatedLengths.reduce((sum, len) => sum + len, 0)).toBeLessThan(dim * dim * 4);
  });

  it("preserves sub-LSB residual accumulation identically across 64x64 tile boundaries", () => {
    const w = 136;
    const h = 136;
    const init = () =>
      makeImageData(w, h, (x, y) => [
        Math.min(255, Math.floor(x * 1.8)),
        Math.min(255, Math.floor(y * 1.8)),
        120,
        255,
      ]);
    const original = init();
    const tiled = init();
    // Repeated low-strength drag across x=63..64 and y=63..64 tile seams:
    // without sub-LSB residuals, 1/256 rounding stops moving gentle gradients.
    const pts: SmudgePixelPoint[] = [
      { x: 52, y: 63 },
      { x: 76, y: 64 },
      { x: 63, y: 74 },
      { x: 64, y: 52 },
    ];
    smudgeStroke(tiled, w, h, pts, 12, 0.08);
    // Pixels outside the stroke must remain untouched
    expect(pixelAt(tiled, w, 120, 120)).toEqual(pixelAt(original, w, 120, 120));
    expect(pixelAt(tiled, w, 10, 10)).toEqual(pixelAt(original, w, 10, 10));
    // Verify subtle gradient inside stroke across all 4 tiles around (63..64, 63..64) actually shifted
    let seamDiffs = 0;
    for (let y = 60; y <= 67; y += 1) {
      for (let x = 60; x <= 67; x += 1) {
        if (pixelAt(tiled, w, x, y).join(",") !== pixelAt(original, w, x, y).join(",")) {
          seamDiffs += 1;
        }
      }
    }
    expect(seamDiffs).toBeGreaterThan(0);
    // Determinism across repeated runs
    const rerun = init();
    smudgeStroke(rerun, w, h, pts, 12, 0.08);
    expect(tiled).toEqual(rerun);
  });
});
