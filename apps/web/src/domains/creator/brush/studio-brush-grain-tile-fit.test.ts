/** 획 하나에 저장할 수 있는 크기 안에 질감 그림을 맞춘다: 자리가 모자라면 칸 수를 줄이고, 그림은 같은 그림이다. */
import { describe, expect, it } from "vitest";

import { studioCatalogStroke, studioStraightPoints } from "../__fixtures__/studio-catalog-stroke.test-support";
import { STUDIO_CRDT_METADATA_MAX_BYTES } from "../live/studio-crdt-document-constants";
import { studioDrawElementToCrdtStroke } from "../live/studio-crdt-draw-bridge";
import { payloadMetadataByteLength } from "../live/studio-crdt-payload-metadata";
import { studioBrushDynamicsPresetSettings, type StudioBrushDynamicsSettings } from "./studio-brush-dynamics";
import { updateStudioBrushDynamicsGrain, updateStudioBrushDynamicsTip } from "./studio-brush-dynamics-editor";
import { averageStudioGray, encodeStudioBrushGrainPicture } from "./studio-brush-grain-tile-fit";
import { resolveStudioBrushGrainTileTexels, type StudioBrushGrainTile } from "./studio-brush-grain-tile";
import { encodeStudioBrushTipAlphaMapBase64 } from "./studio-brush-tip-stamp";

const noiseAt = (index: number, seed: number) => (Math.imul(Math.imul(index + 1, 2_654_435_761) ^ ((index + seed) >>> 5), 1_274_126_177) >>> 24);
/** 줄무늬 위에 잡음을 얹은 종이. 담을 자리를 끝까지 쓴다. */
const paper = Uint8Array.from({ length: 256 * 160 }, (_, index) => (
  Math.round(110 + 60 * Math.cos((index % 256) / 256 * 16 * Math.PI) + noiseAt(index, 0) * 0.3)
));
const paperTile = encodeStudioBrushGrainPicture(256, 160, paper);

/** 가져온 PNG 촉. 64칸 한 장이 획 하나의 저장 한도에서 5.4KB를 쓴다. */
function pngTip(size: number, seed: number) {
  const bytes = Uint8Array.from({ length: size * size }, (_, index) => noiseAt(index, seed) | 1);
  return { alphaMapBase64: encodeStudioBrushTipAlphaMapBase64(bytes), alphaMapSize: size };
}

const plain = () => studioBrushDynamicsPresetSettings("ink-particle");
/** 겹쳐 쓰는 두 촉을 직접 만든 그림으로 채운 브러시. 첫 촉까지 PNG로 바꾸면 설정이 허용하는 가장 큰 크기다. */
const layered = (): StudioBrushDynamicsSettings => ({
  ...plain(),
  dualBrush: { enabled: true, tip: { shape: "round", ...pngTip(44, 2) } },
  tipLayers: [{ tip: { shape: "round", ...pngTip(44, 3) }, scale: 0.5 }],
});
const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).byteLength;
/** 그린 그림에서 얼마나 멀어졌나: 가장 가까운 칸끼리 어긋난 정도 ÷ 무늬의 세기. */
function lossOf(tile: StudioBrushGrainTile | undefined): number {
  const { width, height, texels } = resolveStudioBrushGrainTileTexels(tile!), mean = paper.reduce((sum, value) => sum + value, 0) / paper.length;
  let lost = 0, power = 0;
  for (const [index, value] of paper.entries()) {
    const column = Math.floor(((index % 256) + 0.5) / 256 * width), row = Math.floor((Math.floor(index / 256) + 0.5) / 160 * height);
    lost += (texels[row * width + column]! - value) ** 2;
    power += (value - mean) ** 2;
  }
  return Math.sqrt(lost / power);
}
/** 가로 256칸, 세로 160칸 그림의 모양이 남았나. */
const expectSameShape = (tile: StudioBrushGrainTile | undefined) => {
  const { width, height } = resolveStudioBrushGrainTileTexels(tile!);
  expect(width / height).toBeGreaterThan(1.6 * 0.98);
  expect(width / height).toBeLessThan(1.6 * 1.02);
};

describe("질감 그림을 획 저장 한도에 맞추기", () => {
  it("넉넉하면 처음 적은 그림을 그대로 쓴다", () => {
    expect(updateStudioBrushDynamicsGrain(plain(), { amount: 0.6, tile: paperTile }).grain.tile).toEqual(paperTile);
  });

  it("직접 만든 촉을 겹쳐 쓰는 브러시에서는 그림의 칸 수를 줄여서, 그은 획이 저장 한도 안에 들어간다", async () => {
    const tipped = updateStudioBrushDynamicsTip(layered(), pngTip(64, 1));
    expect(bytes(tipped)).toBeGreaterThan(12_000);
    const settings = updateStudioBrushDynamicsGrain(tipped, { amount: 0.6, tile: paperTile });
    expectSameShape(settings.grain.tile);
    expect([settings.tip, settings.dualBrush, settings.tipLayers]).toEqual([tipped.tip, tipped.dualBrush, tipped.tipLayers]);

    const stroke = await studioCatalogStroke("ink-particle", { points: studioStraightPoints(0, 0, 80) });
    const { payload } = studioDrawElementToCrdtStroke("page", { ...stroke, brushDynamics: settings });
    expect(payloadMetadataByteLength(payload)).toBeLessThanOrEqual(STUDIO_CRDT_METADATA_MAX_BYTES);
  });

  it("질감을 고른 뒤에 PNG 촉을 넣어도 같은 한도에 맞춘다", () => {
    const textured = updateStudioBrushDynamicsGrain(layered(), { amount: 0.6, tile: paperTile });
    expect(textured.grain.tile).toEqual(paperTile);
    const tipped = updateStudioBrushDynamicsTip(textured, pngTip(64, 1));
    expect(tipped.tip.alphaMapBase64).toBe(pngTip(64, 1).alphaMapBase64);
    expect(bytes(tipped)).toBeLessThanOrEqual(STUDIO_CRDT_METADATA_MAX_BYTES - 2_048);
    expect(tipped.grain.amount).toBe(0.6);
    expectSameShape(tipped.grain.tile);
  });

  it("남은 자리를 끝까지 써서, 자리가 많을수록 그림이 덜 상한다", () => {
    const losses = [20, 28, 36, 44].map((second) => {
      const brush = { ...plain(), tip: { ...plain().tip, ...pngTip(64, 1) }, dualBrush: { enabled: true, tip: { shape: "round", ...pngTip(second, 2) } } } as const;
      const settings = updateStudioBrushDynamicsGrain(brush, { amount: 0.6, tile: paperTile });
      expect(bytes(settings)).toBeLessThanOrEqual(STUDIO_CRDT_METADATA_MAX_BYTES - 2_048);
      if (bytes(settings.grain.tile) < bytes(paperTile)) expect(bytes(settings)).toBeGreaterThan(STUDIO_CRDT_METADATA_MAX_BYTES - 2_048 - 500);
      return lossOf(settings.grain.tile);
    });
    expect(losses).toEqual([...losses].sort((a, b) => a - b));
    expect(losses.at(-1)! - losses[0]!).toBeGreaterThan(0.01);
  });

  it("줄인 그림은 같은 그림이다", () => {
    const { tile } = updateStudioBrushDynamicsGrain(updateStudioBrushDynamicsTip(layered(), pngTip(64, 1)), { amount: 0.6, tile: paperTile }).grain;
    expect(tile).not.toEqual(paperTile);
    expect(lossOf(tile)).toBeLessThan(0.5);
  });

  it("내장 질감은 이름뿐이라 손대지 않는다", () => {
    const tile = { kind: "builtin", id: "paper:kent" } as const;
    expect(updateStudioBrushDynamicsGrain(updateStudioBrushDynamicsTip(layered(), pngTip(64, 1)), { amount: 0.6, tile }).grain.tile).toEqual(tile);
  });
});

describe("그림을 넓이로 평균하기", () => {
  const steps = Float64Array.from({ length: 6 * 4 }, (_, index) => (index % 6) * 10 + Math.floor(index / 6) * 100);

  it("칸 하나가 덮는 넓이의 평균이고, 크기가 같으면 그대로다", () => {
    expect([...averageStudioGray(steps, 6, 4, 6, 4)]).toEqual([...steps]);
    expect([...averageStudioGray(steps, 6, 4, 3, 2)]).toEqual([55, 75, 95, 255, 275, 295]);
    // 한 칸이 그림 1.5칸을 덮으면 걸친 만큼만 센다.
    expect(averageStudioGray(steps, 6, 4, 4, 4)[0]).toBeCloseTo((0 * 1 + 10 * 0.5) / 1.5, 9);
  });

  it("되풀이 횟수를 주면 이어지는 무늬를 그만큼 편다", () => {
    const twice = averageStudioGray(steps, 6, 4, 12, 4, 2, 1);
    expect([...twice.subarray(0, 12)]).toEqual([0, 10, 20, 30, 40, 50, 0, 10, 20, 30, 40, 50]);
    const three = averageStudioGray(steps, 6, 4, 6, 6, 1, 3);
    expect([...three].filter((_, index) => index % 6 === 0)).toEqual([50, 250, 50, 250, 50, 250]);
  });
});
