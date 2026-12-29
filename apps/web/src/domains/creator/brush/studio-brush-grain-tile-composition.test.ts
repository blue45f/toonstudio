import { describe, expect, it } from "vitest";

import {
  clearStudioBrushGrainCompositionCache,
  deferStudioBrushGrainTileAlphaMap,
  studioBrushDabMapSize,
  studioBrushGrainCompositionCacheStats,
} from "./studio-brush-grain-tile-composition";
import {
  STUDIO_BRUSH_GRAIN_TILE_CELLS,
  resolveStudioBrushGrainTileTexels,
  type StudioBrushGrainTile,
} from "./studio-brush-grain-tile";
import { encodeStudioBrushGrainPicture } from "./studio-brush-grain-tile-fit";
import { normalizeStudioBrushGrainSettings, type StudioBrushGrainSettings } from "./studio-brush-material-dynamics";
import { applyStudioBrushTextureV1 } from "./studio-brush-texture-combine";
import { rasterizeStudioBrushTextureMaskRgba, studioBrushTextureAlphaMapIsValid } from "./studio-brush-textured-stamp";
import { buildStudioBrushTipAlphaMap, normalizeStudioBrushTipSettings, type StudioBrushTipAlphaMap } from "./studio-brush-tip-stamp";

const WEAVE: StudioBrushGrainTile = { kind: "builtin", id: "pattern:canvas-weave" };
const tipOf = (settings: object): StudioBrushTipAlphaMap => buildStudioBrushTipAlphaMap(normalizeStudioBrushTipSettings(settings));
/** 온통 칠하는 촉이라 자국의 알파가 곧 질감이다. */
const SOLID: StudioBrushTipAlphaMap = { size: 64, alphas: new Float32Array(64 * 64).fill(1), shape: "hard", softness: 0, custom: true, revision: "solid" };

type Dab = Partial<Parameters<typeof deferStudioBrushGrainTileAlphaMap>[0]>;

function mapOf(grain: StudioBrushGrainSettings, dab: Dab = {}) {
  const settings = normalizeStudioBrushGrainSettings({ amount: 0.8, scale: 8, contrast: 0.2, tile: WEAVE, ...grain });
  return deferStudioBrushGrainTileAlphaMap({
    tip: SOLID, tile: resolveStudioBrushGrainTileTexels(settings.tile!), grain: settings,
    centerX: 40, centerY: 25, radiusX: 8, radiusY: 8, angleRadians: 0,
    strokeOriginX: 3, strokeOriginY: 5, strokeSeed: 77, erasing: false, ...dab,
  });
}

/** 문서 좌표의 무늬 값 — 구현과 따로 적은 기준: 되풀이되는 타일을 네 점 보간으로 읽고 대비를 건다. */
function patternAt(tile: StudioBrushGrainTile, scale: number, contrast: number, x: number, y: number): number {
  const { width, height, texels } = resolveStudioBrushGrainTileTexels(tile);
  const texel = (column: number, row: number) => texels[((row % height) + height) % height * width + ((column % width) + width) % width]! / 255;
  const texelsPerPixel = width / (scale * STUDIO_BRUSH_GRAIN_TILE_CELLS), u = x * texelsPerPixel - 0.5, v = y * texelsPerPixel - 0.5;
  const left = Math.floor(u), top = Math.floor(v), tx = u - left, ty = v - top;
  const value = (texel(left, top) * (1 - tx) + texel(left + 1, top) * tx) * (1 - ty)
    + (texel(left, top + 1) * (1 - tx) + texel(left + 1, top + 1) * tx) * ty;
  return Math.min(1, Math.max(0, (value - 0.5) * (1 + contrast * 4) + 0.5));
}

function documentPoint(map: StudioBrushTipAlphaMap, column: number, row: number, dab: { x: number; y: number; rx: number; ry: number; angle: number }) {
  const localX = ((column + 0.5) / map.size * 2 - 1) * dab.rx, localY = ((row + 0.5) / map.size * 2 - 1) * dab.ry;
  return {
    x: dab.x + localX * Math.cos(dab.angle) - localY * Math.sin(dab.angle),
    y: dab.y + localX * Math.sin(dab.angle) + localY * Math.cos(dab.angle),
  };
}

describe("질감 타일을 입힌 도장", () => {
  it("도장 안의 점마다 문서 좌표의 무늬로 칠한다", () => {
    const map = mapOf({}, { radiusX: 9, radiusY: 6, angleRadians: 0.7 });
    let compared = 0;
    for (let row = 0; row < map.size; row += 3) {
      for (let column = 0; column < map.size; column += 3) {
        const { x, y } = documentPoint(map, column, row, { x: 40, y: 25, rx: 9, ry: 6, angle: 0.7 });
        const expected = 1 - 0.8 * (1 - patternAt(WEAVE, 8, 0.2, x, y));
        expect(map.alphas[row * map.size + column]).toBeCloseTo(expected, 5);
        compared += 1;
      }
    }
    expect(compared).toBeGreaterThan(100);
  });

  it.each(["multiply", "height", "linear-height", "subtract", "overlay"])("섞는 방식 %s 는 질감 섹션의 계산을 그대로 쓴다", (mode) => {
    const texture = { mode, depth: 0.6, invert: true, invertForEraser: true } as const;
    for (const erasing of [false, true]) {
      const map = mapOf({ amount: 0.6, texture }, { erasing });
      const section = normalizeStudioBrushGrainSettings({ amount: 0.6, texture }).texture!;
      for (const [column, row] of [[1, 2], [15, 9], [20, 30]] as const) {
        const { x, y } = documentPoint(map, column, row, { x: 40, y: 25, rx: 8, ry: 8, angle: 0 });
        expect(map.alphas[row * map.size + column]).toBeCloseTo(
          applyStudioBrushTextureV1(section, 1, patternAt(WEAVE, 8, 0.2, x, y), 77, 0, null, erasing), 5,
        );
      }
    }
  });

  it("캔버스에 고정한 질감은 획이 달라도 같은 자리에 같은 무늬가 온다", () => {
    const first = mapOf({}), second = mapOf({ seed: 9 }, { strokeSeed: 4_001, strokeOriginX: 90, strokeOriginY: -12 });
    expect(second.alphas).toEqual(first.alphas);
    expect(second.revision).toBe(first.revision);
  });

  it("획에 고정한 질감은 획의 시작점을 따라간다", () => {
    const grain = { space: "stroke-fixed" } as const;
    const first = mapOf(grain), moved = mapOf(grain, { centerX: 47.3, centerY: 31.1, strokeOriginX: 10.3, strokeOriginY: 11.1 });
    moved.alphas.forEach((alpha, index) => expect(alpha).toBeCloseTo(first.alphas[index]!, 4));
    expect(mapOf(grain, { strokeOriginX: 6 }).alphas).not.toEqual(first.alphas);
  });

  it("굴러가는 질감은 도장을 따라 움직인다", () => {
    const rolling = { movement: 1 } as const;
    expect(mapOf(rolling, { centerX: 90 }).alphas).toEqual(mapOf(rolling).alphas);
    expect(mapOf({}, { centerX: 93 }).alphas).not.toEqual(mapOf({}).alphas);
  });

  it.each([[24, 9], [9, 24], [16, 16]])("가로 %i칸, 세로 %i칸 그림은 칸의 가로세로를 같게 두고 제 폭과 높이로 되풀이한다", (width, height) => {
    const tile = encodeStudioBrushGrainPicture(width, height, Uint8Array.from({ length: width * height }, (_, index) => (
      (index % width) * 7 + Math.floor(index / width) * 11
    )));
    const map = mapOf({ tile, amount: 1, contrast: 0, scale: 0.5 });
    for (let row = 0; row < map.size; row += 1) {
      for (let column = 0; column < map.size; column += 1) {
        const { x, y } = documentPoint(map, column, row, { x: 40, y: 25, rx: 8, ry: 8, angle: 0 });
        expect(map.alphas[row * map.size + column]).toBeCloseTo(patternAt(tile, 0.5, 0, x, y), 5);
      }
    }
    expect(new Set(map.alphas).size).toBeGreaterThan(100);
  });

  it("획에 고정한 그림은 가로와 세로 모두 제 크기 안에서 시작 자리를 고른다", () => {
    const tile = encodeStudioBrushGrainPicture(64, 8, Uint8Array.from({ length: 512 }, (_, index) => Math.floor(index / 64) * 30));
    // 가로 64칸 = 32px, 세로 8칸 = 4px. 세로로 한 바퀴 옮긴 획은 같은 무늬를 만난다.
    const grain = { tile, space: "stroke-fixed", scale: 1, contrast: 0 } as const;
    const here = mapOf(grain), lower = mapOf(grain, { centerY: 29 });
    lower.alphas.forEach((alpha, index) => expect(alpha).toBeCloseTo(here.alphas[index]!, 4));
    expect(mapOf(grain, { centerY: 27 }).alphas).not.toEqual(here.alphas);
  });
});

describe("도장 크기에 맞춘 해상도", () => {
  it("문서 1px 에 두 칸 이상을 쓰되 256칸을 넘지 않는다", () => {
    expect(studioBrushDabMapSize(8, 5)).toBe(32);
    expect(studioBrushDabMapSize(8.1, 5)).toBe(64);
    expect(studioBrushDabMapSize(0.5, 0.5)).toBe(16);
    expect(studioBrushDabMapSize(30, 64)).toBe(256);
    expect(studioBrushDabMapSize(250, 250)).toBe(256);
  });

  it.each([
    ["부드러운 촉 128칸", { shape: "soft", softness: 0.5 }],
    ["단단한 촉 128칸", { shape: "hard", softness: 0.05 }],
    ["알갱이 촉 64칸", { shape: "grain", alphaMapSize: 64 }],
  ])("촉을 줄이거나 늘려도 농도와 모양의 무게가 남는다: %s", (_name, settings) => {
    const tip = tipOf(settings);
    const mean = (values: Float32Array) => values.reduce((sum, value) => sum + value, 0) / values.length;
    for (const radius of [3, 8, 20, 90]) {
      const map = mapOf({ tile: encodeStudioBrushGrainPicture(16, 16, new Uint8Array(256).fill(255)) }, { tip, radiusX: radius, radiusY: radius });
      expect(map.size).toBe(studioBrushDabMapSize(radius, radius));
      expect(mean(map.alphas)).toBeCloseTo(mean(tip.alphas), 2);
      expect(Math.max(...map.alphas)).toBeLessThanOrEqual(1);
    }
  });
});

describe("그릴 때 만드는 자국", () => {
  it("계획만으로는 촉을 읽지 않고, 읽을 때 만든다", () => {
    let reads = 0;
    const tip: StudioBrushTipAlphaMap = { ...SOLID, get alphas() { reads += 1; return SOLID.alphas; } };
    const maps = Array.from({ length: 4_000 }, (_, index) => mapOf({}, { tip, centerX: index }));
    expect(maps.every(studioBrushTextureAlphaMapIsValid)).toBe(true);
    expect(reads).toBe(0);
    const pixels = rasterizeStudioBrushTextureMaskRgba(maps[7]!)!;
    expect(reads).toBeGreaterThan(0);
    expect(pixels).toHaveLength(32 * 32 * 4);
    expect(pixels[3]).toBe(Math.round(mapOf({}, { centerX: 7 }).alphas[0]! * 255));
  });

  it("두 자국을 번갈아 읽어도 서로의 값을 덮어쓰지 않는다", () => {
    const first = mapOf({}), second = mapOf({}, { centerX: 93 });
    const before = first.alphas, copy = [...before];
    expect(second.alphas).not.toEqual(before);
    expect([...before]).toEqual(copy);
    expect([...first.alphas]).toEqual(copy);
  });

  it("그림이 달라지는 입력마다 이름이 다르다", () => {
    const other = encodeStudioBrushGrainPicture(16, 16, Uint8Array.from({ length: 256 }, (_, index) => index));
    const names = [
      mapOf({}), mapOf({}, { centerX: 41 }), mapOf({}, { centerY: 26 }), mapOf({}, { radiusX: 9 }), mapOf({}, { radiusY: 7 }),
      mapOf({}, { angleRadians: 0.1 }), mapOf({}, { tip: { ...SOLID, revision: "other" } }), mapOf({}, { erasing: true }),
      mapOf({ amount: 0.7 }), mapOf({ scale: 9 }), mapOf({ contrast: 0.3 }), mapOf({ tile: other }), mapOf({ movement: 0.5 }),
      mapOf({ texture: { mode: "height", depth: 0.8 } }), mapOf({ texture: { mode: "height", depth: 0.7 } }), mapOf({ space: "stroke-fixed" }),
      mapOf({ space: "stroke-fixed" }, { strokeOriginX: 4 }), mapOf({ space: "stroke-fixed" }, { strokeSeed: 78 }),
    ].map((map) => map.revision);
    expect(new Set(names).size).toBe(names.length);
    expect(mapOf({}).revision).toBe(names[0]);
  });

  it("이름이 없는 촉(편집 중인 그림)은 자국에도 이름을 붙이지 않는다", () => {
    const { revision: _revision, ...editable } = SOLID;
    expect(mapOf({}, { tip: editable }).revision).toBeUndefined();
  });

  it("겉만 동결된 texture의 중첩 필드가 바뀌면 이전 캐시 키를 재사용하지 않는다", () => {
    const depthControl = { source: "pressure" as const, strength: 0.25, curve: 1, invert: false };
    const shallowTexture = Object.freeze({
      version: 1 as const,
      mode: "height" as const,
      depth: 0.6,
      depthJitter: 0,
      minimumDepth: 0,
      brightness: 0,
      contrast: 0,
      invert: false,
      invertForEraser: false,
      depthControl,
    });
    const settings = normalizeStudioBrushGrainSettings({ amount: 0.8, scale: 8, contrast: 0.2, tile: WEAVE });
    const grain = { ...settings, texture: shallowTexture };
    const firstRev = deferStudioBrushGrainTileAlphaMap({
      tip: SOLID, tile: resolveStudioBrushGrainTileTexels(settings.tile!), grain,
      centerX: 40, centerY: 25, radiusX: 8, radiusY: 8, angleRadians: 0,
      strokeOriginX: 3, strokeOriginY: 5, strokeSeed: 77, erasing: false,
    }).revision;
    depthControl.strength = 0.9;
    const secondRev = deferStudioBrushGrainTileAlphaMap({
      tip: SOLID, tile: resolveStudioBrushGrainTileTexels(settings.tile!), grain,
      centerX: 40, centerY: 25, radiusX: 8, radiusY: 8, angleRadians: 0,
      strokeOriginX: 3, strokeOriginY: 5, strokeSeed: 77, erasing: false,
    }).revision;
    expect(secondRev).not.toBe(firstRev);
  });

  it("캔버스 고정·획 고정 굴리기(movement=1)는 시드 충돌 없이 99%+ 캐시 적중하고 서로 다른 획 시드를 분리한다", () => {
    clearStudioBrushGrainCompositionCache();
    let baseline: Float32Array | null = null;
    for (let i = 0; i < 200; i += 1) {
      const map = mapOf({ movement: 1 }, { centerX: 20 + i * 3.25, centerY: 18 + i * 1.5 });
      const alphas = map.alphas;
      if (!baseline) baseline = new Float32Array(alphas);
      else expect(alphas).toEqual(baseline);
    }
    const stats = studioBrushGrainCompositionCacheStats();
    expect(stats.hits).toBe(199);
    expect(stats.misses).toBe(1);
    expect(stats.bufferAllocations).toBe(1);

    // MAJOR #1 회귀: stroke-fixed + movement >= 1 + texture 미지정에서도 strokeSeed가 다르면 키·픽셀이 충돌하지 않는다.
    const sfA1 = mapOf({ space: "stroke-fixed", movement: 1 }, { strokeSeed: 101, centerX: 12, centerY: 18 });
    const sfA2 = mapOf({ space: "stroke-fixed", movement: 1 }, { strokeSeed: 101, centerX: 94, centerY: 61 });
    const sfB = mapOf({ space: "stroke-fixed", movement: 1 }, { strokeSeed: 202, centerX: 12, centerY: 18 });
    expect(sfA2.revision).toBe(sfA1.revision);
    expect(sfA2.alphas).toBe(sfA1.alphas);
    expect(sfB.revision).not.toBe(sfA1.revision);
    expect(sfB.alphas).not.toEqual(sfA1.alphas);
  });

  it("LRU 캐시가 64개를 넘어 퇴출돼도 호출자가 보관한 Float32Array를 덮어쓰지 않고 주기 반복 위상은 적중한다", () => {
    clearStudioBrushGrainCompositionCache();
    const retained: Array<{ ref: Float32Array; snapshot: Float32Array }> = [];
    for (let i = 0; i < 80; i += 1) {
      const map = mapOf({}, { centerX: 10 + i * 1.37, centerY: 22 + (i % 7) * 0.91 });
      const ref = map.alphas;
      expect(ref.length).toBe(32 * 32);
      retained.push({ ref, snapshot: new Float32Array(ref) });
    }
    const stats = studioBrushGrainCompositionCacheStats();
    expect(stats.entries).toBeLessThanOrEqual(64);
    expect(stats.bufferAllocations).toBe(80);

    // 퇴출된 앞쪽 16개를 포함해 보관된 80개 버퍼가 단 1바이트도 훼손(앨리어싱)되지 않았다.
    for (const { ref, snapshot } of retained) {
      expect(ref).toEqual(snapshot);
    }

    // 타일 한 주기만큼 이동한 좌표는 같은 감긴 위상으로 캐시에 즉시 적중한다.
    const beforeHits = studioBrushGrainCompositionCacheStats().hits;
    const last = mapOf({}, { centerX: 10 + 79 * 1.37, centerY: 22 + (79 % 7) * 0.91 });
    const wrapped = mapOf({}, { centerX: 10 + 79 * 1.37 + 8 * STUDIO_BRUSH_GRAIN_TILE_CELLS, centerY: 22 + (79 % 7) * 0.91 });
    expect(wrapped.revision).toBe(last.revision);
    expect(wrapped.alphas).toBe(last.alphas);
    expect(studioBrushGrainCompositionCacheStats().hits).toBeGreaterThan(beforeHits);

    // 캐시된 값과 초기화 직후 재계산 값이 완전히 일치한다.
    const cachedCopy = new Float32Array(last.alphas);
    clearStudioBrushGrainCompositionCache();
    const fresh = mapOf({}, { centerX: 10 + 79 * 1.37, centerY: 22 + (79 % 7) * 0.91 });
    expect(fresh.alphas).toEqual(cachedCopy);
  });

  it("고주파 질감을 작은 도장으로 다운샘플링할 때 밉맵 프리필터가 서브픽셀 깜빡임 없이 부드러운 평균 농도를 유지한다", () => {
    clearStudioBrushGrainCompositionCache();
    // 64×64 고주파 1px 체커보드 타일
    const checker = new Uint8Array(64 * 64);
    for (let y = 0; y < 64; y += 1) {
      for (let x = 0; x < 64; x += 1) checker[y * 64 + x] = ((x + y) & 1) === 0 ? 255 : 0;
    }
    const tile = encodeStudioBrushGrainPicture(64, 64, checker);
    // scale=0.25 -> footprintTexels가 > 2이므로 밉맵 프리필터 경로가 활성화된다.
    const means: number[] = [];
    for (let step = 0; step < 8; step += 1) {
      const map = mapOf({ tile, amount: 1, contrast: 0, scale: 0.25 }, {
        centerX: 10 + step * 0.31, centerY: 12 + step * 0.19, radiusX: 4, radiusY: 4,
      });
      let sum = 0;
      for (let k = 0; k < map.alphas.length; k += 1) {
        const v = map.alphas[k]!;
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
        sum += v;
      }
      means.push(sum / map.alphas.length);
    }
    const spread = Math.max(...means) - Math.min(...means);
    expect(spread).toBeLessThan(0.08);
    expect(means[0]!).toBeCloseTo(0.5, 1);
  });
});
