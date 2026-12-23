/**
 * 도장마다 질감이 다른 획은 SVG에 그림 한 장으로 들어간다.
 *
 * 예전에는 도장 수만큼 질감 PNG를 붙였다. 16px 분필 640px이 16MB가 됐고, 조금 더 길거나 굵으면 용량 한도에 걸려 SVG
 * 저장도, SVG를 거치는 채우기·페이지 필터·픽셀 선택도 되지 않았다. 여기서는 내보낸 SVG를 실제로 그려, 자국을 하나씩 겹친
 * 결과와 칸마다 비교한다.
 */
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";

import { beforeAll, describe, expect, it } from "vitest";

import { studioCatalogStroke, studioCommittedMarks, studioStraightPoints } from "../__fixtures__/studio-catalog-stroke.test-support";
import { studioDottedTip } from "../__fixtures__/studio-imported-tip.test-support";
import { normalizeStudioBrushDynamicsSettings } from "../brush/studio-brush-dynamics";
import { toStudioBrushEraseStroke } from "../brush/studio-brush-erase-stroke";
import { studioHardCenterTip } from "../brush/studio-brush-hard-center-tip";
import { linearizeStudioBrushSoftFalloffCoverageAlpha } from "../brush/studio-brush-soft-falloff-stamp";
import { encodeStudioBrushTip } from "../brush/studio-brush-tip-picture-encoder";
import { sampleStudioBrushTipAlphaMap, type StudioBrushTipAlphaMap } from "../brush/studio-brush-tip-stamp";
import { STUDIO_VECTOR_REFERENCE_MAX_SVG_BYTES } from "../drawing/vector-fill-reference";

import { exportPageToSvg } from "./studio-svg-export";
import { compositeStudioTexturedMarks } from "./studio-svg-export-textured-stroke";
import { collectStudioSvgExportReferencedR8GrainSources } from "./studio-svg-export-worker-protocol";

import type { StudioBrushGrainTile } from "../brush/studio-brush-grain-tile";
import type { DrawEl } from "../studio-element-model";
import type { StudioDynamicBrushCoverageMark } from "../studio-dynamic-brush-coverage-renderer";

const WIDTH = 240, HEIGHT = 120;
/** 내보낸 그림이 문서 1px에 쓰는 칸 수. 이 배율로 그리면 화소 하나가 칸 하나다. */
const CELLS = 2;
const WEAVE: StudioBrushGrainTile = { kind: "builtin", id: "pattern:canvas-weave" };
const WOVEN = { amount: 0.7, tile: WEAVE } as const;

let resvg: typeof import("@resvg/resvg-wasm");
beforeAll(async () => {
  resvg = await import("@resvg/resvg-wasm");
  await resvg.initWasm(await readFile(createRequire(import.meta.url).resolve("@resvg/resvg-wasm/index_bg.wasm")));
});

function exported(elements: DrawEl[], width = WIDTH, height = HEIGHT): string {
  const { svg, skipped } = exportPageToSvg({ width, height, bg: "#ffffff", transparentBg: true, elements });
  expect(skipped).toEqual([]);
  return svg;
}

function draw(svg: string): (column: number, row: number) => readonly [red: number, green: number, blue: number, alpha: number] {
  const renderer = new resvg.Resvg(svg, { fitTo: { mode: "width", value: WIDTH * CELLS }, font: { loadSystemFonts: false } });
  const image = renderer.render();
  const { pixels, width } = image;
  image.free();
  renderer.free();
  return (column, row) => {
    const offset = (row * width + column) * 4;
    return [pixels[offset]!, pixels[offset + 1]!, pixels[offset + 2]!, pixels[offset + 3]!];
  };
}

/** 도장 안의 한 점(가운데 0, 가장자리 ±1)이 받는 잉크. 그림으로 찍는 촉, 가장자리가 옅어지는 촉, 꽉 찬 타원 세 가지다. */
function coverOf({ texture, falloff }: StudioDynamicBrushCoverageMark): (across: number, down: number) => number {
  if (texture) {
    const { size, alphas } = texture.alphaMap, snapshot = { ...texture.alphaMap, size, alphas };
    return (across, down) => sampleStudioBrushTipAlphaMap(snapshot, (across + 1) / 2 * size - 0.5, (down + 1) / 2 * size - 0.5);
  }
  return (across, down) => {
    const away = Math.hypot(across, down);
    if (away >= 1) return 0;
    const cover = falloff ? (1 - away) ** falloff.exponent : 1;
    return falloff?.tone ? linearizeStudioBrushSoftFalloffCoverageAlpha(cover) : cover;
  };
}

/**
 * 칸마다 남는 잉크: 자국을 그린 순서대로 겹친다. 도장 하나가 칸을 덮는 만큼은 칸 안의 64점에서 읽어 평균한다. 느리지만
 * 어림이 없는 기준이다.
 */
function inkOf(marks: readonly StudioDynamicBrushCoverageMark[]): Float64Array {
  const ink = new Float64Array(WIDTH * CELLS * HEIGHT * CELLS), points = 8;
  for (const stamp of marks) {
    const { x, y, radiusX, radiusY, angleRadians, alpha } = stamp;
    const cosine = Math.cos(angleRadians), sine = Math.sin(angleRadians), reach = Math.hypot(radiusX, radiusY), coverAt = coverOf(stamp);
    for (let row = Math.floor((y - reach) * CELLS); row <= (y + reach) * CELLS; row += 1) {
      for (let column = Math.floor((x - reach) * CELLS); column <= (x + reach) * CELLS; column += 1) {
        let cover = 0;
        for (let point = 0; point < points * points; point += 1) {
          const dx = (column + (point % points + 0.5) / points) / CELLS - x;
          const dy = (row + (Math.floor(point / points) + 0.5) / points) / CELLS - y;
          const across = (dx * cosine + dy * sine) / radiusX, down = (dy * cosine - dx * sine) / radiusY;
          if (Math.abs(across) >= 1 || Math.abs(down) >= 1) continue;
          cover += coverAt(across, down);
        }
        const cell = row * WIDTH * CELLS + column;
        ink[cell] = ink[cell]! + (1 - ink[cell]!) * cover / (points * points) * alpha;
      }
    }
  }
  return ink;
}

/**
 * 내보낸 그림의 칸마다 남은 잉크가 기준과 같은지 본다. 획 한 장으로 겹친 그림은 `average` 1 안에 든다. 도장마다 `<use>`로 싣는
 * 획은 SVG를 그리는 쪽이 그림을 줄이고 가장자리를 다듬으므로 조금 더 다르다.
 */
function expectSameInk(element: DrawEl, svg: string, opacity: number, { average = 1, most = 24 } = {}): void {
  const ink = inkOf(studioCommittedMarks(element)), pixel = draw(svg);
  let inked = 0, difference = 0, worst = 0;
  for (const [cell, expected] of ink.entries()) {
    const actual = pixel(cell % (WIDTH * CELLS), Math.floor(cell / (WIDTH * CELLS)))[3];
    if (expected > 0.004) inked += 1;
    difference += Math.abs(255 * opacity * expected - actual);
    worst = Math.max(worst, Math.abs(255 * opacity * expected - actual));
  }
  expect(inked).toBeGreaterThan(3_000);
  expect(difference / inked).toBeLessThan(average);
  expect(worst).toBeLessThan(most);
}

function map(size: number, alphaAt: (column: number, row: number) => number): StudioBrushTipAlphaMap {
  const alphas = Float32Array.from({ length: size * size }, (_, index) => alphaAt(index % size, Math.floor(index / size)));
  return { size, shape: "round", softness: 0, custom: true, alphas };
}

function mark(input: Partial<StudioDynamicBrushCoverageMark> & { alphaMap: StudioBrushTipAlphaMap }): StudioDynamicBrushCoverageMark {
  const { alphaMap, ...rest } = input;
  return { x: 20, y: 20, radiusX: 8, radiusY: 8, angleRadians: 0, alpha: 1, color: "#000000", texture: { kind: "alpha-map", alphaMap }, ...rest };
}

describe("질감이 든 획의 SVG", () => {
  it.each(["chalk", "charcoal", "airbrush", "crayon"])("%s: 획 하나가 그림 한 장이고, 칸마다 화면과 같은 잉크가 남는다", async (brush) => {
    const element = await studioCatalogStroke(brush, { points: studioStraightPoints(40, 60, 160), grain: WOVEN, opacity: 0.8 });
    const svg = exported([element]);
    expect(svg.match(/<image /gu)).toHaveLength(1);
    expect(svg).toContain('data-brush-coverage="textured-stroke"');
    expect(svg).not.toContain("<symbol");
    expectSameInk(element, svg, 0.8);
  });

  it("한 번에 계획하는 예전 방식의 브러시도 같다", async () => {
    const { brushDynamics, ...rest } = await studioCatalogStroke("airbrush", { points: studioStraightPoints(40, 60, 160), grain: WOVEN, opacity: 0.8 });
    const { depositPipeline: _pipeline, ...dynamics } = brushDynamics!;
    const legacy: DrawEl = { ...rest, brushDynamics: normalizeStudioBrushDynamicsSettings(dynamics) };
    const svg = exported([legacy]);
    expect(svg.match(/data-brush-coverage="textured-stroke"/gu)).toHaveLength(1);
    expectSameInk(legacy, svg, 0.8);
  });

  it("질감 파일을 찾아 달라고 하지 않는다", async () => {
    const element = await studioCatalogStroke("chalk", { points: studioStraightPoints(40, 60, 160), grain: WOVEN });
    expect(collectStudioSvgExportReferencedR8GrainSources({ width: WIDTH, height: HEIGHT, bg: "#ffffff", elements: [element] })).toEqual([]);
  });

  it("굵거나 긴 획도 용량 한도에 걸리지 않는다", async () => {
    const wide = await studioCatalogStroke("chalk", { id: "wide", points: studioStraightPoints(40, 100, 640), strokeWidth: 60, grain: WOVEN });
    const rows = Array.from({ length: 8 }, (_, row) => studioStraightPoints(40, 200 + row * 40, 640)).flat();
    const long = await studioCatalogStroke("crayon", { id: "long", points: rows, grain: WOVEN });
    const svg = exported([wide, long], 720, 1_080);
    expect(svg.match(/<image /gu)).toHaveLength(2);
    expect(svg.length).toBeLessThan(3_000_000);
  });

  it("그린 색을 그대로 담고, 획 안에서 색이 바뀌면 자국마다 제 색을 남긴다", async () => {
    const one = draw(exported([await studioCatalogStroke("chalk", { points: studioStraightPoints(40, 60, 160), grain: WOVEN, stroke: "#c81e5a" })]));
    const [red, green, blue, alpha] = one(120 * CELLS, 60 * CELLS);
    expect(alpha).toBeGreaterThan(20);
    for (const [channel, wanted] of [[red, 0xc8], [green, 0x1e], [blue, 0x5a]] as const) expect(Math.abs(channel / alpha * 255 - wanted)).toBeLessThan(8);

    const full = map(16, () => 1);
    const image = compositeStudioTexturedMarks([
      mark({ alphaMap: full, color: "#ff0000" }), mark({ alphaMap: full, color: "#0000ff", x: 28, alpha: 0.5 }),
    ], 1);
    const at = (x: number, y: number) => {
      const offset = (Math.floor((y - image!.y) * CELLS) * image!.width + Math.floor((x - image!.x) * CELLS)) * 4;
      return [...image!.cells.subarray(offset, offset + 4)];
    };
    expect(at(14, 20)).toEqual([255, 0, 0, 255]);
    expect(at(34, 20)).toEqual([0, 0, 255, 128]);
    // 겹친 자리는 파랑이 절반 덮는다.
    expect(at(24, 20)).toEqual([128, 0, 128, 255]);
  });

  it("브러시로 지운 획은 남은 잉크만큼 아래 그림을 지운다", async () => {
    const painted = await studioCatalogStroke("chalk", { points: studioStraightPoints(40, 60, 160), grain: WOVEN, opacity: 1 });
    const erasing = toStudioBrushEraseStroke(painted);
    const sheet: DrawEl = { id: "sheet", type: "draw", kind: "rect", points: [0, 0, WIDTH, HEIGHT], stroke: "#ff0000", strokeWidth: 0, fill: "#ff0000" };
    const pixel = draw(exported([sheet, erasing])), ink = inkOf(studioCommittedMarks(erasing));
    let erased = 0, difference = 0;
    for (const [cell, taken] of ink.entries()) {
      if (taken > 0.5) erased += 1;
      difference += Math.abs(255 * (1 - taken) - pixel(cell % (WIDTH * CELLS), Math.floor(cell / (WIDTH * CELLS)))[3]);
    }
    expect(erased).toBeGreaterThan(300);
    expect(difference / ink.length).toBeLessThan(0.5);
  });
});

describe("질감을 입히지 않는 도장 브러시의 SVG", () => {
  const points = studioStraightPoints(60, 60, 120);

  it.each([["web-multi-agent", 40], ["web-soft-cloud", 40], ["web-rainbow-flow", 30], ["web-cel-flat", 10]] as const)(
    "%s %dpx: 화면과 같은 크기의 도장으로 같은 잉크가 남는다", async (brush, strokeWidth) => {
      const element = await studioCatalogStroke(brush, { points, strokeWidth, opacity: 0.8 });
      expectSameInk(element, exported([element]), 0.8, { average: 4, most: 64 });
    },
  );

  it.each([
    ["둥근 단단한 촉", studioHardCenterTip(1)], ["둥근 부드러운 촉", studioHardCenterTip(0.3)],
    ["가져온 큰 촉", { shape: "round", softness: 0, ...encodeStudioBrushTip(studioDottedTip(256), 256) }],
  ] as const)("%s: 내 브러시로 그은 획도 같다", async (_name, tip) => {
    const element = await studioCatalogStroke("web-cel-flat", { points, strokeWidth: 44, opacity: 0.8 });
    const imported: DrawEl = { ...element, brush: "ink-particle", brushCatalogId: undefined, brushDynamics: normalizeStudioBrushDynamicsSettings({ tip, spacingRatio: 0.25, width: { base: 44, mappings: [] } }) };
    expectSameInk(imported, exported([imported]), 0.8, { average: 4, most: 64 });
  });

  it("큰 촉으로 찍은 작은 도장에는 그만큼 작은 그림을 싣는다", async () => {
    const tip = { shape: "round", softness: 0, ...encodeStudioBrushTip(studioDottedTip(256), 256) } as const;
    const exportedAt = async (strokeWidth: number) => {
      const element = await studioCatalogStroke("web-cel-flat", { points, strokeWidth });
      const svg = exported([{ ...element, brush: "ink-particle", brushCatalogId: undefined, brushDynamics: normalizeStudioBrushDynamicsSettings({ tip, spacingRatio: 0.25, width: { base: strokeWidth, mappings: [] } }) }]);
      return { sizes: [...svg.matchAll(/viewBox="0 0 (\d+) \1"/gu)].map((found) => Number(found[1])), characters: svg.length };
    };
    expect((await exportedAt(12)).sizes).toEqual([32]);
    expect((await exportedAt(50)).sizes).toEqual([128]);
    const large = await exportedAt(90);
    expect(large.sizes).toEqual([256]);
    // 압축하지 않은 256칸 그림은 혼자 35만 자다.
    expect(large.characters).toBeLessThan(60_000);
  });
});

describe("도장끼리 나눠 쓰는 질감이 많은 획", () => {
  const symbols = (svg: string) => svg.match(/<symbol /gu)?.length ?? 0;
  const images = (svg: string) => svg.match(/data-brush-coverage="textured-stroke"/gu)?.length ?? 0;
  const row = (y: number, length = 640) => studioStraightPoints(40, y, length);

  it("가는 획은 예전처럼 질감을 나눠 쓴다", async () => {
    const svg = exported([await studioCatalogStroke("chalk", { points: row(100) })], 720, 1_080);
    expect(symbols(svg)).toBeGreaterThan(0);
    expect(images(svg)).toBe(0);
  });

  it("굵은 기본 분필 두 획은 한 획에 그림 한 장이고, 채우기가 받는 크기에 한참 못 미친다", async () => {
    const strokes = await Promise.all([200, 400].map((y) => studioCatalogStroke("chalk", { id: `wide-${y}`, points: row(y), strokeWidth: 60 })));
    const svg = exported(strokes, 720, 1_080);
    expect(images(svg)).toBe(2);
    expect(symbols(svg)).toBe(0);
    expect(svg.length).toBeLessThan(STUDIO_VECTOR_REFERENCE_MAX_SVG_BYTES / 16);
  });

  it("그림 한 장으로 바뀐 기본 질감 획도 칸마다 화면과 같은 잉크가 남는다", async () => {
    const twice = [...studioStraightPoints(60, 60, 120), ...studioStraightPoints(60, 60, 120).reverse().flatMap((_, index, all) => (index % 2 ? [] : [all[index + 1]!, all[index]!]))];
    const element = await studioCatalogStroke("chalk", { points: twice, strokeWidth: 60, opacity: 0.8 });
    const svg = exported([element]);
    expect(images(svg)).toBe(1);
    expectSameInk(element, svg, 0.8);
  });

  it("한도 안의 획은 그대로 두고, 질감이 쌓여 한도를 넘게 하는 획부터 그림 한 장이 된다", async () => {
    const strokes = await Promise.all([100, 200, 300].map((y) => studioCatalogStroke("chalk", { id: `middle-${y}`, points: row(y), strokeWidth: 32 })));
    const alone = exported(strokes.slice(0, 1), 720, 1_080), together = exported(strokes, 720, 1_080);
    expect(symbols(alone)).toBeGreaterThan(20);
    expect(images(alone)).toBe(0);
    expect(symbols(together)).toBe(symbols(alone));
    expect(images(together)).toBe(2);
  });

  it("칸에 섞을 수 없는 색 표기는 예전 방식으로 내보내고 획을 빠뜨리지 않는다", async () => {
    const svg = exported([await studioCatalogStroke("chalk", { points: row(200), strokeWidth: 60, stroke: "rgb(34, 51, 74)" })], 720, 1_080);
    expect(images(svg)).toBe(0);
    expect(symbols(svg)).toBeGreaterThan(0);
  });
});

describe("자국을 겹쳐 만드는 그림", () => {
  it("돌아간 도장은 화면처럼 시계 방향으로 돌아간 자리에 찍힌다", () => {
    const leftHalf = map(16, (column) => (column < 8 ? 1 : 0));
    const image = compositeStudioTexturedMarks([mark({ alphaMap: leftHalf, angleRadians: Math.PI / 2 })], 1)!;
    const alphaAt = (x: number, y: number) => image.cells[Math.floor((y - image.y) * CELLS) * image.width + Math.floor((x - image.x) * CELLS)];
    expect(alphaAt(20, 14)).toBe(255);
    expect(alphaAt(20, 26)).toBe(0);
  });

  it("작은 도장에 큰 그림이 실려도 사이를 건너뛰지 않고 고르게 줄인다", () => {
    const checks = map(256, (column, row) => ((column + row) % 2 === 0 ? 1 : 0));
    const image = compositeStudioTexturedMarks([mark({ alphaMap: checks, radiusX: 4, radiusY: 4 })], 1)!;
    const inside = Array.from({ length: 36 }, (_, index) => (
      image.cells[(Math.floor((17 - image.y) * CELLS) + Math.floor(index / 6)) * image.width + Math.floor((17 - image.x) * CELLS) + index % 6]!
    ));
    for (const alpha of inside) expect(Math.abs(alpha - 128)).toBeLessThan(3);
  });

  it("아주 큰 획은 칸을 넓혀 메모리를 지키고, 자리는 그대로다", () => {
    const image = compositeStudioTexturedMarks([mark({ alphaMap: map(16, () => 1), x: 0, y: 0, radiusX: 4_000, radiusY: 2_000 })], 1)!;
    expect(image.width * image.height).toBeLessThanOrEqual(2 ** 23 + 20_000);
    expect(Math.abs(image.width * image.cellSize - 8_000)).toBeLessThan(8);
    expect(Math.abs(image.height * image.cellSize - 4_000)).toBeLessThan(8);
    expect(image.cells[Math.floor(image.height / 2) * image.width + Math.floor(image.width / 2)]).toBe(255);
  });
});
