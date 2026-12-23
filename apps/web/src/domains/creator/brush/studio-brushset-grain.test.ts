import { describe, expect, it } from "vitest";

import { resolveStudioBrushGrainTileTexels } from "./studio-brush-grain-tile";
import { importStudioProcreateBrushsetBytes } from "./studio-brush-pack-import";
import { grayPng, studioBrushsetBytes, type BrushsetBytesBrush } from "../__fixtures__/studio-brushset-bytes.test-support";
import { STUDIO_CRDT_METADATA_MAX_BYTES } from "../live/studio-crdt-document-constants";

async function importedGrains(...brushes: readonly Omit<BrushsetBytesBrush, "folder">[]) {
  const { brushes: imported } = await importStudioProcreateBrushsetBytes(
    studioBrushsetBytes(brushes.map((brush, index) => ({ folder: `B${index}`, ...brush }))), "paper.brushset",
  );
  return imported.map(({ snapshot }) => snapshot.brushDynamics.grain);
}

/** 왼쪽 위에서 오른쪽 아래로 밝아지는 그림. 가로세로나 줄 차례가 바뀌면 달라진다. */
const slope = (width: number, height: number) => grayPng(width, height, (x, y) => 40 + Math.round(x * 100 / width + y * 90 / height));

describe("프로크리에이트 브러시의 그레인 그림", () => {
  it("파일의 그림을 그대로 질감으로 쓴다", async () => {
    const [grain] = await importedGrains({ settings: { textureDepth: 0.7, textureContrast: 0.2 }, grain: slope(64, 64) });
    expect(grain!.tile).toMatchObject({ kind: "picture", width: 64, height: 64 });
    const { texels } = resolveStudioBrushGrainTileTexels(grain!.tile!);
    expect(Math.max(...texels.map((value, index) => Math.abs(value - 40 - (index % 64) * 100 / 64 - Math.floor(index / 64) * 90 / 64)))).toBeLessThan(6);
    // 대비는 질감을 섞는 자리에서 한 번만 바꾼다.
    expect(grain).toMatchObject({ amount: 0.7, contrast: 0, texture: { depth: 0.7, contrast: 0.2 } });
  });

  it.each([[1, 64], [0.5, 32], [3, 192]])("크기 %d은 그림 1px이 문서에서 그만큼이라는 뜻이라, 폭 64px 그림이 %ipx가 된다", async (textureScale, width) => {
    const [grain] = await importedGrains({ settings: { textureScale }, grain: slope(64, 64) });
    // 타일 한 장의 폭은 `scale`의 32배다.
    expect(grain!.scale * 32).toBeCloseTo(width, 9);
  });

  it("정사각형이 아닌 그림은 읽을 때 덧댄 여백을 빼고 옮긴다", async () => {
    const [wide, tall] = await importedGrains({ settings: {}, grain: slope(48, 20) }, { settings: {}, grain: slope(20, 48) });
    expect(wide!.tile).toMatchObject({ width: 48, height: 20 });
    expect(tall!.tile).toMatchObject({ width: 20, height: 48 });
    for (const grain of [wide!, tall!]) expect(Math.min(...resolveStudioBrushGrainTileTexels(grain.tile!).texels)).toBeGreaterThan(30);
  });

  it("읽을 때 줄인 큰 그림도 문서에서는 원래 폭으로 되풀이된다", async () => {
    const [grain] = await importedGrains({ settings: { textureScale: 0.5 }, grain: slope(2_048, 64) });
    expect(grain!.scale * 32).toBeCloseTo(1_024, 6);
  });

  it("그레인 그림이 없는 브러시는 전처럼 절차적 노이즈로 그린다", async () => {
    const [grain] = await importedGrains({ settings: { textureDepth: 0.4, textureScale: 1.25, textureContrast: 0.2 } });
    expect(grain).not.toHaveProperty("tile");
    expect(grain).toMatchObject({ amount: 0.4, scale: 20, contrast: 0.6 });
  });

  it("촉 그림 둘과 함께 써도 획의 저장 한도를 넘지 않는다", async () => {
    const noise = (x: number, y: number) => Math.imul(x * 5_003 + y + 1, 2_654_435_761) >>> 24;
    const { brushes } = await importStudioProcreateBrushsetBytes(
      studioBrushsetBytes([{ folder: "B0", settings: {}, shape: grayPng(64, 64, noise), grain: grayPng(256, 256, noise) }]), "paper.brushset",
    );
    const dynamics = brushes[0]!.snapshot.brushDynamics;
    expect(dynamics.tip.alphaMapBase64).toBeTruthy();
    expect(dynamics.grain.tile?.kind).toBe("picture");
    expect(new TextEncoder().encode(JSON.stringify(dynamics)).byteLength).toBeLessThanOrEqual(STUDIO_CRDT_METADATA_MAX_BYTES - 2_048);
  });
});
