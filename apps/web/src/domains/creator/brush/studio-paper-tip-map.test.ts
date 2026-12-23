/** 촉에 종이 결을 입힌 자국 그림을 그리는 순간에 만든다. */
import { describe, expect, it } from "vitest";

import { buildStudioBrushTipAlphaMap } from "./studio-brush-tip-stamp";
import { resolveStudioPaperBrushMedium, resolveStudioPaperBrushResponse } from "./studio-paper-brush-response";
import { acquireStudioPaperGranulationTile } from "./studio-paper-granulation-runtime";
import { composeStudioPaperTipAlphaMap } from "./studio-paper-tip-composition";
import { deferStudioPaperTipAlphaMap, studioPaperTipMapSize, type StudioPaperTipMapInput } from "./studio-paper-tip-map";

const MODEL = "contact-tooth-v3" as const;

function dab(brush: string, patch: Partial<StudioPaperTipMapInput> = {}): StudioPaperTipMapInput {
  const medium = resolveStudioPaperBrushMedium(brush)!;
  const response = resolveStudioPaperBrushResponse(brush, undefined, { model: MODEL, medium });
  return {
    tip: buildStudioBrushTipAlphaMap({ shape: "hard", softness: 0.2 }),
    tile: acquireStudioPaperGranulationTile({ kind: "cold-press", seed: 41 }, response, MODEL)!,
    scale: response.scale, medium, pressure: 0.5, gainFloor: 0,
    centerX: 137.25, centerY: 88.5, radiusX: 33, radiusY: 27, angleRadians: 0.6, ...patch,
  };
}

const mean = (values: ArrayLike<number>) => {
  let sum = 0;
  for (let index = 0; index < values.length; index += 1) sum += values[index]!;
  return sum / values.length;
};

describe("종이 결을 입힌 자국 그림", () => {
  it.each(["dry-media", "gouache", "oil", "pencil"])("%s: 예전 계산과 같은 자리에서 같은 결이 나온다", (brush) => {
    const input = dab(brush), size = 128, expected = composeStudioPaperTipAlphaMap(input)!.alphas, made = deferStudioPaperTipAlphaMap(input);
    expect(input.tip.size).toBe(size);
    expect(made.size).toBe(size);
    let gap = 0, worst = 0;
    // 자리마다 구해 둔 높이를 읽어 가장 가까운 칸의 값이 온다. 반 칸 어긋난 곳은 경사가 급한 골짜기뿐이다.
    made.alphas.forEach((alpha, index) => {
      gap += Math.abs(alpha - expected[index]!);
      worst += Math.abs(alpha - expected[index]!) > 0.25 ? 1 : 0;
    });
    expect(gap / expected.length).toBeLessThan(0.02);
    expect(worst / expected.length).toBeLessThan(0.02);
    expect(mean(made.alphas) / mean(expected)).toBeCloseTo(1, 2);
  });

  it("종이는 문서에 붙어 있어, 자리를 옮긴 자국도 같은 곳에서 같은 결을 만난다", () => {
    // 한 칸이 정확히 1px인 곧은 자국 둘. 둘째는 오른쪽으로 8px 옮겼다.
    const flat = { radiusX: 32, radiusY: 32, angleRadians: 0, centerX: 100, centerY: 100, tip: solid(64) };
    const here = deferStudioPaperTipAlphaMap(dab("dry-media", flat)).alphas.slice();
    const there = deferStudioPaperTipAlphaMap(dab("dry-media", { ...flat, centerX: 108 })).alphas;
    for (let row = 0; row < 64; row += 7) for (let column = 8; column < 64; column += 5) {
      expect(there[row * 64 + column - 8]).toBe(here[row * 64 + column]);
    }
  });

  it("마른 재료를 세게 누르면 골짜기까지 칠해진다", () => {
    const inked = (pressure: number) => mean(deferStudioPaperTipAlphaMap(dab("dry-media", { pressure })).alphas);
    expect(inked(0.2)).toBeLessThan(inked(0.5));
    expect(inked(0.5)).toBeLessThan(inked(0.9));
  });

  it("촉이 닿지 않은 칸에는 남기지 않고, 정해 준 만큼은 골짜기에도 남긴다", () => {
    const tip = solid(64, (row) => (row < 32 ? 0.8 : 0)), input = { tip, pressure: 0.1, angleRadians: 0, radiusX: 32, radiusY: 32 };
    const bare = deferStudioPaperTipAlphaMap(dab("dry-media", input)).alphas.slice();
    const floored = deferStudioPaperTipAlphaMap(dab("dry-media", { ...input, gainFloor: 0.35 })).alphas;
    expect(Math.max(...bare.slice(33 * 64))).toBe(0);
    expect(Math.min(...bare.slice(0, 31 * 64))).toBeLessThan(0.8 * 0.1);
    expect(Math.min(...floored.slice(0, 31 * 64))).toBeCloseTo(0.8 * 0.35, 5);
  });

  it("그림을 정하는 값이 같으면 이름이 같고, 하나라도 다르면 다르다", () => {
    const input = dab("dry-media"), name = deferStudioPaperTipAlphaMap(input).revision;
    expect(deferStudioPaperTipAlphaMap({ ...input }).revision).toBe(name);
    for (const patch of [{ pressure: 0.51 }, { centerX: 137.5 }, { radiusX: 33.5 }, { angleRadians: 0.61 }, { gainFloor: 0.35 }]) {
      expect(deferStudioPaperTipAlphaMap({ ...input, ...patch }).revision).not.toBe(name);
    }
  });

  it("문서 1px에 한 칸 이상을 쓰되, 촉보다 고운 그림은 두 칸까지만 만든다", () => {
    expect(studioPaperTipMapSize(64, 31, 8)).toBe(64);
    expect(studioPaperTipMapSize(128, 16, 16)).toBe(64);
    expect(studioPaperTipMapSize(64, 150, 40)).toBe(256);
    expect(studioPaperTipMapSize(128, 2, 2)).toBe(16);
    expect(studioPaperTipMapSize(256, 400, 400)).toBe(256);
  });

  it("아주 큰 자국도 종이의 고르지 않음을 잃지 않는다", () => {
    const { alphas } = deferStudioPaperTipAlphaMap(dab("dry-media", { radiusX: 240, radiusY: 240, tip: solid(64) }));
    const squares = alphas.reduce((sum, alpha) => sum + alpha * alpha, 0) / alphas.length;
    expect(Math.sqrt(squares - mean(alphas) ** 2)).toBeGreaterThan(0.1);
  });
});

function solid(size: number, alphaAt: (row: number) => number = () => 0.8) {
  return {
    size, shape: "hard" as const, softness: 0.2, custom: true, revision: `solid-${size}-${alphaAt(size - 1)}`,
    alphas: Float32Array.from({ length: size * size }, (_, index) => alphaAt(Math.floor(index / size))),
  };
}
