/** 획 하나에 저장할 수 있는 크기 안에 질감 타일을 맞춘다: 넘치면 타일이 작아지고, 그림은 같은 그림이다. */
import { describe, expect, it } from "vitest";

import { studioCatalogStroke, studioStraightPoints } from "../__fixtures__/studio-catalog-stroke.test-support";
import { STUDIO_CRDT_METADATA_MAX_BYTES } from "../live/studio-crdt-document-constants";
import { studioDrawElementToCrdtStroke } from "../live/studio-crdt-draw-bridge";
import { payloadMetadataByteLength } from "../live/studio-crdt-payload-metadata";
import { studioBrushDynamicsPresetSettings, type StudioBrushDynamicsSettings } from "./studio-brush-dynamics";
import { updateStudioBrushDynamicsGrain, updateStudioBrushDynamicsTip } from "./studio-brush-dynamics-editor";
import { encodeStudioBrushGrayTile, resolveStudioBrushGrainTileTexels } from "./studio-brush-grain-tile";
import { encodeStudioBrushTipAlphaMapBase64 } from "./studio-brush-tip-stamp";

/** 가로로 세 번 되풀이되는 물결. 어떤 크기로 줄여도 같은 식으로 견줄 수 있다. */
const wave = (size: number) => Uint8Array.from({ length: size * size }, (_, index) => (
  Math.round(127.5 + 110 * Math.cos((2 * Math.PI * 3 * ((index % size) + 0.5)) / size))
));
const waveTile = encodeStudioBrushGrayTile(96, wave(96));

/** 가져온 PNG 촉. 64칸 한 장이 획 하나의 저장 한도에서 5.4KB를 쓴다. */
function pngTip(size: number, seed: number) {
  const bytes = Uint8Array.from({ length: size * size }, (_, index) => (Math.imul(index + 1, 2_654_435_761 + seed) >>> 24) | 1);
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

describe("질감 타일을 획 저장 한도에 맞추기", () => {
  it("넉넉하면 고른 크기를 그대로 쓴다", () => {
    expect(updateStudioBrushDynamicsGrain(plain(), { amount: 0.6, tile: waveTile }).grain.tile).toEqual(waveTile);
  });

  it("직접 만든 촉을 겹쳐 쓰는 브러시에서는 타일을 줄여서, 그은 획이 저장 한도 안에 들어간다", async () => {
    const tipped = updateStudioBrushDynamicsTip(layered(), pngTip(64, 1));
    expect(bytes(tipped)).toBeGreaterThan(12_000);
    const settings = updateStudioBrushDynamicsGrain(tipped, { amount: 0.6, tile: waveTile });
    expect(settings.grain.tile).toMatchObject({ kind: "gray4", size: 32 });
    expect([settings.tip, settings.dualBrush, settings.tipLayers]).toEqual([tipped.tip, tipped.dualBrush, tipped.tipLayers]);

    const stroke = await studioCatalogStroke("ink-particle", { points: studioStraightPoints(0, 0, 80) });
    const { payload } = studioDrawElementToCrdtStroke("page", { ...stroke, brushDynamics: settings });
    expect(payloadMetadataByteLength(payload)).toBeLessThanOrEqual(STUDIO_CRDT_METADATA_MAX_BYTES);
  });

  it("질감을 고른 뒤에 PNG 촉을 넣어도 같은 한도에 맞춘다", () => {
    const textured = updateStudioBrushDynamicsGrain(layered(), { amount: 0.6, tile: waveTile });
    expect(textured.grain.tile).toEqual(waveTile);
    const tipped = updateStudioBrushDynamicsTip(textured, pngTip(64, 1));
    expect(tipped.tip.alphaMapBase64).toBe(pngTip(64, 1).alphaMapBase64);
    expect(tipped.grain.tile).toMatchObject({ kind: "gray4", size: 32 });
    expect(tipped.grain).toMatchObject({ amount: 0.6 });
  });

  it("남은 자리에 들어가는 가장 큰 크기로 줄인다", () => {
    const sizes = [20, 28, 36, 44].map((second) => {
      const brush = { ...plain(), tip: { ...plain().tip, ...pngTip(64, 1) }, dualBrush: { enabled: true, tip: { shape: "round", ...pngTip(second, 2) } } } as const;
      const settings = updateStudioBrushDynamicsGrain(brush, { amount: 0.6, tile: waveTile });
      const { tile } = settings.grain;
      if (tile?.kind !== "gray4") throw new Error("타일이 사라졌다");
      const larger = [96, 80, 64, 48, 32, 16].findLast((size) => size > tile.size);
      if (larger) {
        const grown = { ...settings, grain: { ...settings.grain, tile: encodeStudioBrushGrayTile(larger, wave(larger)) } };
        expect(bytes(grown)).toBeGreaterThan(STUDIO_CRDT_METADATA_MAX_BYTES - 2_048);
      }
      expect(bytes(settings)).toBeLessThanOrEqual(STUDIO_CRDT_METADATA_MAX_BYTES - 2_048);
      return tile.size;
    });
    expect(sizes).toEqual([...sizes].sort((a, b) => b - a));
    expect(new Set(sizes).size).toBeGreaterThan(1);
  });

  it("줄인 타일은 같은 그림이다", () => {
    const { tile } = updateStudioBrushDynamicsGrain(updateStudioBrushDynamicsTip(layered(), pngTip(64, 1)), { amount: 0.6, tile: waveTile }).grain;
    const { size, texels } = resolveStudioBrushGrainTileTexels(tile!);
    expect(size).toBe(32);
    const expected = wave(size);
    // 4비트로 두 번 적느라 생기는 어긋남(한 단계 17의 절반씩)과 넓이 평균으로 낮아지는 물결 높이만 다르다.
    expect(Math.max(...texels.map((value, index) => Math.abs(value - expected[index]!)))).toBeLessThanOrEqual(20);
  });

  it("내장 질감은 이름뿐이라 손대지 않는다", () => {
    const tile = { kind: "builtin", id: "paper:kent" } as const;
    expect(updateStudioBrushDynamicsGrain(updateStudioBrushDynamicsTip(layered(), pngTip(64, 1)), { amount: 0.6, tile }).grain.tile).toEqual(tile);
  });
});
