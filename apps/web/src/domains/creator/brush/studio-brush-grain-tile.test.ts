import { describe, expect, it } from "vitest";

import { normalizeStudioBrushGrainSettings } from "./studio-brush-material-dynamics";
import {
  STUDIO_BRUSH_BUILTIN_GRAIN_TILE_IDS,
  encodeStudioBrushGrayTile,
  normalizeStudioBrushGrainTile,
  resolveStudioBrushGrainTileTexels,
  type StudioBrushGrainTile,
} from "./studio-brush-grain-tile";
import { serializeStudioBrushR8TextureGrainSourceCanonical } from "./studio-brush-r8-grain-asset-contract";

const GRAY = encodeStudioBrushGrayTile(16, Uint8Array.from({ length: 256 }, (_, index) => index));

/** 예전 편집기와 가져오기가 그레인에 적어 두던 파일 참조. */
function fileSource(assetId: string) {
  return {
    kind: "r8-texture-v1",
    asset: {
      assetId,
      encodedSha256: `sha256:${"e".repeat(64)}`,
      decodedSha256: `sha256:${"d".repeat(64)}`,
      byteLength: 65_878,
      mediaType: "image/png",
      width: 256,
      height: 256,
      channel: "luminance",
      encoding: "r8-unorm",
    },
  } as const;
}

describe("그레인 정규화의 질감 타일", () => {
  it("내장 질감은 이름만, 내 그림은 4비트 회색 타일로 남긴다", () => {
    const builtin = normalizeStudioBrushGrainSettings({ amount: 0.6, tile: { kind: "builtin", id: "pattern:canvas-weave" } });
    expect(builtin).toEqual({ space: "canvas-fixed", amount: 0.6, scale: 8, contrast: 0.35, seed: 1, tile: { kind: "builtin", id: "pattern:canvas-weave" } });
    const gray = normalizeStudioBrushGrainSettings({ amount: 0.6, tile: GRAY });
    expect(gray.tile).toEqual(GRAY);
    // 다시 정규화해도 저장 글자가 같다.
    expect(JSON.stringify(normalizeStudioBrushGrainSettings(gray))).toBe(JSON.stringify(gray));
  });

  it("타일이 없는 예전 그레인은 저장 글자가 그대로다", () => {
    const old = { space: "stroke-fixed", amount: 0.3, scale: 5.5, contrast: 0.4, seed: 9 } as const;
    expect(JSON.stringify(normalizeStudioBrushGrainSettings(old))).toBe(JSON.stringify(old));
    expect(JSON.stringify(normalizeStudioBrushGrainSettings({ ...old, tile: null }))).toBe(JSON.stringify(old));
  });

  it.each([
    ["모르는 이름", { kind: "builtin", id: "pattern:unknown" }],
    ["모르는 종류", { kind: "file", id: "pattern:noise" }],
    ["크기와 데이터가 어긋남", { ...GRAY, size: 32 }],
    ["허용하지 않는 크기", { kind: "gray4", size: 7, data: "AAAA" }],
    ["base64가 아님", { ...GRAY, data: "*".repeat(GRAY.data.length) }],
    ["글자", "pattern:noise"],
  ])("알 수 없는 타일은 다른 질감으로 바꾸지 않고 끈다: %s", (_name, tile) => {
    expect(normalizeStudioBrushGrainTile(tile)).toBeNull();
    const grain = normalizeStudioBrushGrainSettings({ amount: 0.6, tile });
    expect(grain.amount).toBe(0);
    expect(grain.tile).toBeUndefined();
  });

  it("접근자로 숨긴 타일은 읽지 않고 끈다", () => {
    let reads = 0;
    const grain = { amount: 0.6 } as Record<string, unknown>;
    Object.defineProperty(grain, "tile", { enumerable: true, get: () => { reads += 1; return GRAY; } });
    expect(normalizeStudioBrushGrainSettings(grain).amount).toBe(0);
    expect(reads).toBe(0);
  });

  it("예전 브러시가 파일 참조로 적어 둔 내장 질감은 이름으로 바꾼다", () => {
    for (const id of STUDIO_BRUSH_BUILTIN_GRAIN_TILE_IDS) {
      const [family, name] = id.split(":");
      const assetId = `${family === "paper" ? "studio-paper-media-v1" : "studio-brush-pattern-v1"}.${name}.256`;
      const grain = normalizeStudioBrushGrainSettings({ amount: 0.6, scale: 5.5, source: fileSource(assetId) });
      expect(grain.source).toBeUndefined();
      expect(grain.tile).toEqual({ kind: "builtin", id });
      expect(grain.amount).toBe(0.6);
      // 편집기는 고를 때 크기를 건드리지 않았으므로 5.5 는 무늬 한 칸의 크기다.
      expect(grain.scale).toBe(5.5);
    }
  });

  it("«타일 한 장의 크기»로 적힌 값은 무늬 한 칸의 크기로 옮긴다", () => {
    const source = fileSource("studio-brush-pattern-v1.halftone-dots.256");
    expect(normalizeStudioBrushGrainSettings({ amount: 0.6, scale: 256, source }).scale).toBe(8);
  });

  it("작품에 저장된 파일 참조는 그대로 둔다", () => {
    const source = fileSource("work.paper.kent");
    const grain = normalizeStudioBrushGrainSettings({ amount: 0.6, scale: 256, source });
    expect(serializeStudioBrushR8TextureGrainSourceCanonical(grain.source)).toBe(serializeStudioBrushR8TextureGrainSourceCanonical(source));
    expect(grain.scale).toBe(256);
    expect(grain.tile).toBeUndefined();
  });
});

describe("타일의 텍셀", () => {
  it("같은 타일은 다시 굽지 않고, 다른 타일은 이름이 다르다", () => {
    const weave = resolveStudioBrushGrainTileTexels({ kind: "builtin", id: "pattern:canvas-weave" });
    expect(resolveStudioBrushGrainTileTexels({ kind: "builtin", id: "pattern:canvas-weave" })).toBe(weave);
    expect(resolveStudioBrushGrainTileTexels({ kind: "builtin", id: "paper:canvas-weave" }).key).not.toBe(weave.key);
  });

  it("4비트 타일은 가장 가까운 열여섯 단계로 돌아온다", () => {
    const { size, texels, key } = resolveStudioBrushGrainTileTexels(GRAY);
    expect(size).toBe(16);
    expect(texels).toHaveLength(256);
    texels.forEach((texel, index) => {
      expect(texel % 17).toBe(0);
      expect(Math.abs(texel - index)).toBeLessThanOrEqual(8.5);
    });
    // 같은 그림은 같은 키, 다른 그림은 다른 키. 키는 그림 데이터를 통째로 들고 다니지 않는다.
    expect(resolveStudioBrushGrainTileTexels({ ...GRAY } as StudioBrushGrainTile).key).toBe(key);
    expect(resolveStudioBrushGrainTileTexels(encodeStudioBrushGrayTile(16, new Uint8Array(256))).key).not.toBe(key);
    expect(key.length).toBeLessThan(80);
  });

  it("96칸 그림은 획 하나의 메타데이터 한도 16KiB 안에서 가장 큰 브러시와 함께 들어간다", () => {
    const tile = encodeStudioBrushGrayTile(96, new Uint8Array(96 * 96));
    expect(JSON.stringify(tile).length).toBeLessThan(6_250);
  });
});
