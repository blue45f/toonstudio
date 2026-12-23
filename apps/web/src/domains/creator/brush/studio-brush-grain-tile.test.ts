import { describe, expect, it } from "vitest";

import { normalizeStudioBrushGrainSettings } from "./studio-brush-material-dynamics";
import {
  STUDIO_BRUSH_BUILTIN_GRAIN_TILE_IDS,
  normalizeStudioBrushGrainTile,
  resolveStudioBrushGrainTileTexels,
} from "./studio-brush-grain-tile";
import { encodeStudioBrushGrainPicture } from "./studio-brush-grain-tile-fit";
import { decodeStudioBrushPicture } from "./studio-brush-picture-codec";
import { serializeStudioBrushR8TextureGrainSourceCanonical } from "./studio-brush-r8-grain-asset-contract";

/** 가로 20칸, 세로 12칸 그림. 정사각이 아니어도 된다. */
const PICTURE = encodeStudioBrushGrainPicture(20, 12, Uint8Array.from({ length: 240 }, (_, index) => index));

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
  it("내장 질감은 이름만, 그림은 크기와 작게 적은 글자로 남긴다", () => {
    const builtin = normalizeStudioBrushGrainSettings({ amount: 0.6, tile: { kind: "builtin", id: "pattern:canvas-weave" } });
    expect(builtin).toEqual({ space: "canvas-fixed", amount: 0.6, scale: 8, contrast: 0.35, seed: 1, tile: { kind: "builtin", id: "pattern:canvas-weave" } });
    const drawn = normalizeStudioBrushGrainSettings({ amount: 0.6, tile: PICTURE });
    expect(drawn.tile).toEqual(PICTURE);
    expect(PICTURE).toMatchObject({ kind: "picture", width: 20, height: 12 });
    // 다시 정규화해도 저장 글자가 같다.
    expect(JSON.stringify(normalizeStudioBrushGrainSettings(drawn))).toBe(JSON.stringify(drawn));
  });

  it("타일이 없는 예전 그레인은 저장 글자가 그대로다", () => {
    const old = { space: "stroke-fixed", amount: 0.3, scale: 5.5, contrast: 0.4, seed: 9 } as const;
    expect(JSON.stringify(normalizeStudioBrushGrainSettings(old))).toBe(JSON.stringify(old));
    expect(JSON.stringify(normalizeStudioBrushGrainSettings({ ...old, tile: null }))).toBe(JSON.stringify(old));
  });

  it.each([
    ["모르는 이름", { kind: "builtin", id: "pattern:unknown" }],
    ["모르는 종류", { kind: "file", id: "pattern:noise" }],
    ["크기가 없음", { kind: "picture", data: PICTURE.data }],
    ["정수가 아닌 크기", { ...PICTURE, width: 20.5 }],
    ["0칸", { ...PICTURE, height: 0 }],
    ["한 변이 너무 긺", { ...PICTURE, width: 1_025 }],
    ["칸이 너무 많음", { ...PICTURE, width: 512, height: 129 }],
    ["빈 글자", { ...PICTURE, data: "" }],
    ["base64가 아님", { ...PICTURE, data: "*".repeat(PICTURE.data.length) }],
    ["글자가 너무 긺", { ...PICTURE, data: "A".repeat(16_388) }],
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
    Object.defineProperty(grain, "tile", { enumerable: true, get: () => { reads += 1; return PICTURE; } });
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

  it("그림 타일은 적힌 그림 그대로 풀리고, 그림마다 이름이 다르다", () => {
    const { width, height, texels, key } = resolveStudioBrushGrainTileTexels(PICTURE);
    expect([width, height]).toEqual([20, 12]);
    expect(texels).toEqual(decodeStudioBrushPicture(PICTURE));
    // 같은 그림은 같은 키, 다른 그림은 다른 키. 키는 그림 데이터를 통째로 들고 다니지 않는다.
    expect(resolveStudioBrushGrainTileTexels({ ...PICTURE }).key).toBe(key);
    expect(resolveStudioBrushGrainTileTexels(encodeStudioBrushGrainPicture(20, 12, new Uint8Array(240))).key).not.toBe(key);
    expect(key.length).toBeLessThan(80);
  });

  it("같은 글자라도 크기가 다르면 다른 그림이다", () => {
    const turned = { ...PICTURE, width: 12, height: 20 };
    expect(resolveStudioBrushGrainTileTexels(PICTURE)).toMatchObject({ width: 20, height: 12 });
    expect(resolveStudioBrushGrainTileTexels(turned)).toMatchObject({ width: 12, height: 20 });
  });

  it("가장 큰 그림도 획 하나의 메타데이터 한도 16KiB의 절반을 넘지 않는다", () => {
    const noise = Uint8Array.from({ length: 256 * 256 }, (_, index) => Math.imul(index + 1, 2_654_435_761) >>> 24);
    expect(JSON.stringify(encodeStudioBrushGrainPicture(256, 256, noise)).length).toBeLessThan(6_250);
  });
});
