/** `.clip` 레이어 효과 '오버레이 텍스처'를 결로 쓸 레이어를 고르고, 결을 두 면의 이미지로 칠하는 규칙. */
import { describe, expect, it } from "vitest";
import type { ClipLayer } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import { clipLayerOverlayTexture, type ClipOverlayTexture } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-overlay-texture";
import { clipLayer, clipTextureEffects, clipToneEffects } from "./clip-convert-test-kit";
import { createClipTextures, paintClipTextureSheet } from "./clip-overlay-texture-convert";
import type { ClipPaintedLayer } from "./clip-painted-layer";

const pace = async (): Promise<void> => {};
const CANVAS = { width: 40, height: 20 };
const STILL = { center: { x: 0, y: 0 }, position: { x: 0, y: 0 }, scaleX: 1, scaleY: 1, rotationDegrees: 0 };

describe("createClipTextures", () => {
  const isTexture = (kind: ClipLayer["kind"], partial: Partial<ClipLayer> = clipTextureEffects()): boolean => {
    const layer = clipLayer({ index: 0, kind, ...partial });
    return createClipTextures([layer], CANVAS).textureOf(layer) !== null;
  };

  it("그림으로 옮기는 레이어와 채움과 벡터를 결로 쓰고, 글자와 폴더는 쓰지 않는다", () => {
    expect((["raster", "image-material", "fill", "vector", "text", "folder", "paper"] as const).map((kind) => isTexture(kind))).toEqual([true, true, true, true, false, false, false]);
    expect([isTexture("raster", {}), isTexture("raster", clipToneEffects())]).toEqual([false, false]);
  });

  it("결로 쓰는 레이어는 아래와 섞이는 합성 모드로 바꾸고, 나머지는 그대로 둔다", () => {
    const layers = [clipLayer({ index: 0, kind: "raster", ...clipTextureEffects() }), clipLayer({ index: 1, kind: "raster", compositeMode: "multiply" })];
    const { layers: prepared, notesOf } = createClipTextures(layers, CANVAS);
    expect(prepared[0]).toEqual({ ...layers[0], compositeMode: "linear-light" });
    expect(prepared[1]).toBe(layers[1]);
    expect(notesOf(layers[0]!)).toEqual(["오버레이 텍스처 효과는 어두운 결과 밝은 결의 이미지로 나눠 가져왔어요. 두 이미지의 불투명도로 세기를 바꿀 수 있어요."]);
    expect(notesOf(layers[1]!)).toEqual([]);
  });

  it("합성 모드를 함께 건 결은 일반 합성일 때의 결로 옮기고 알린다", () => {
    const layer = clipLayer({ index: 0, kind: "raster", compositeMode: "multiply", ...clipTextureEffects() });
    const { layers, notesOf } = createClipTextures([layer], CANVAS);
    expect(layers[0]!.compositeMode).toBe("linear-light");
    expect(notesOf(layer)).toHaveLength(2);
    expect(notesOf(layer)[1]).toContain("합성 모드");
  });

  it("결로 옮기지 못하는 그림은 아래를 가리지 않게 숨기고 알린다", () => {
    const hidden = (layers: readonly ClipLayer[], canvas = CANVAS) => {
      const { layers: prepared, textureOf, notesOf } = createClipTextures(layers, canvas);
      const last = prepared.at(-1)!;
      return { visible: last.visible, effectiveVisible: last.effectiveVisible, isTexture: textureOf(last) !== null, notes: notesOf(last) };
    };
    const expected = { visible: false, effectiveVisible: false, isTexture: false, notes: ["오버레이 텍스처 효과를 옮기지 못했어요. 원본에서는 보이지 않는 그림이라 아래를 가리지 않게 숨겨 두었어요."] };
    expect(hidden([clipLayer({ index: 0, kind: "raster", transform: STILL, ...clipTextureEffects() })])).toEqual(expected);
    expect(hidden([clipLayer({ index: 0, kind: "folder", transform: STILL }), clipLayer({ index: 1, kind: "raster", parentIndex: 0, ...clipTextureEffects() })])).toEqual(expected);
    const layer = clipLayer({ index: 0, kind: "raster", ...clipTextureEffects() });
    expect(hidden([layer], { width: 8192, height: 8193 })).toEqual(expected);
    expect(hidden([layer], { width: 8192, height: 8192 }).isTexture).toBe(true);
  });
});

describe("paintClipTextureSheet", () => {
  /** 강도 100%, 평균 농도 100. 짙은 정도에서 100을 뺀 만큼 더한다. */
  const TEXTURE: ClipOverlayTexture = clipLayerOverlayTexture(clipLayer({ index: 0, kind: "raster", ...clipTextureEffects({ effectRate: 100, averageDensity: 100 }) }))!;
  /** 가로 네 화소: 검정, 짙은 정도 100인 회색, 흰색, 투명한 검정. 왼쪽 위는 (1, 0)이다. */
  const picture: ClipPaintedLayer = { extent: { x: 1, y: 0, width: 4, height: 1 }, data: Uint8Array.of(0, 0, 0, 255, 155, 155, 155, 255, 255, 255, 255, 255, 0, 0, 0, 0) };
  const area = { x: 0, y: 0, width: 6, height: 2 };
  const pixels = (sheet: Uint8Array | null): readonly string[] => Array.from({ length: (sheet ?? []).length / 4 }, (_value, at) => sheet!.subarray(at * 4, at * 4 + 4).join(","));

  it("옅은 곳은 뺄 만큼 어두운 불투명한 회색으로, 짙은 곳은 더할 만큼의 알파를 가진 흰색으로 칠한다", async () => {
    const [none, dark] = ["0,0,0,0", "155,155,155,255"];
    // 투명한 화소와 그림의 밖은 짙은 정도가 0이라 100을 뺀다.
    expect(pixels(await paintClipTextureSheet(TEXTURE, "dark", picture, area, false, pace))).toEqual([dark, none, none, dark, dark, dark, ...new Array<string>(6).fill(dark)]);
    expect(pixels(await paintClipTextureSheet(TEXTURE, "bright", picture, area, false, pace))).toEqual([none, "255,255,255,155", ...new Array<string>(10).fill(none)]);
  });

  it("색이 없는 그림은 덮지 않은 곳이 짙다", async () => {
    expect(pixels(await paintClipTextureSheet(TEXTURE, "bright", picture, { x: 0, y: 0, width: 6, height: 1 }, true, pace))).toEqual([
      "255,255,255,155", "0,0,0,0", "0,0,0,0", "0,0,0,0", "255,255,255,155", "255,255,255,155",
    ]);
  });

  it("칠할 것이 없는 면은 null이고, 줄을 옮겨 가며 쉰다", async () => {
    const black: ClipPaintedLayer = { extent: { x: 0, y: 0, width: 1, height: 130 }, data: Uint8Array.from({ length: 520 }, (_value, at) => (at % 4 === 3 ? 255 : 0)) };
    let rests = 0;
    expect(await paintClipTextureSheet(TEXTURE, "dark", black, black.extent, false, async () => { rests += 1; })).toBeNull();
    expect(rests).toBe(3);
  });

  it("아래의 색에 더하고 뺀 결과가 원본의 식과 같다", async () => {
    // 어두운 결은 리니어 번(B + C − 1), 밝은 결은 더하기(발광)(B + α)으로 얹는다.
    const steps = Uint8Array.from({ length: 256 * 4 }, (_value, at) => (at % 4 === 3 ? 255 : 255 - (at >> 2)));
    const ramp: ClipPaintedLayer = { extent: { x: 0, y: 0, width: 256, height: 1 }, data: steps };
    const [dark, bright] = [await paintClipTextureSheet(TEXTURE, "dark", ramp, ramp.extent, false, pace), await paintClipTextureSheet(TEXTURE, "bright", ramp, ramp.extent, false, pace)];
    for (const below of [0, 40, 128, 230, 255]) {
      const laid = Array.from({ length: 256 }, (_value, density) => {
        const at = density * 4;
        const burned = dark![at + 3] === 0 ? below : Math.max(0, below + dark![at]! - 255);
        return Math.min(255, burned + (bright![at]! * bright![at + 3]!) / 255);
      });
      expect(laid).toEqual(Array.from({ length: 256 }, (_value, density) => Math.min(255, Math.max(0, below + density - 100))));
    }
  });
});
