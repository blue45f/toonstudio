/** `.clip` 레이어 효과 '수채 경계'를 걸 레이어와 칸을 고르고, 레이어의 그림에 거는 규칙. */
import { describe, expect, it } from "vitest";
import type { ClipLayer } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import { clipLayerWaterEdge, paintClipWaterEdge, type ClipWaterEdge } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-water-edge-paint";
import { clipLayer, clipToneEffects, clipWaterEdgeEffects } from "./clip-convert-test-kit";
import { clipShownPixels } from "./clip-layer-color";
import { clipRimmedFillArea, clipShownWaterEdge, paintClipPictureWaterEdge } from "./clip-water-edge-convert";

const pace = async (): Promise<void> => {};
const CANVAS = { width: 40, height: 20 };
const STILL = { center: { x: 0, y: 0 }, position: { x: 0, y: 0 }, scaleX: 1, scaleY: 1, rotationDegrees: 0 };

describe("clipShownWaterEdge", () => {
  const isEdged = (layer: ClipLayer, canvas = CANVAS): boolean => clipShownWaterEdge([layer], layer, canvas) !== null;

  it("그림으로 옮기는 레이어와 채움과 벡터에 걸고, 글자와 폴더에는 걸지 않는다", () => {
    const kinds = ["raster", "keyframe", "image-material", "fill", "vector", "text", "folder", "paper"] as const;
    expect(kinds.map((kind) => isEdged(clipLayer({ index: 0, kind, ...clipWaterEdgeEffects() })))).toEqual([true, true, true, true, true, false, false, false]);
    expect(isEdged(clipLayer({ index: 0, kind: "raster", ...clipToneEffects() }))).toBe(false);
  });

  it("새로 칠하는 레이어는 키프레임으로 옮긴 것이거나 캔버스가 너무 크면 걸지 않는다", () => {
    expect(isEdged(clipLayer({ index: 0, kind: "vector", transform: STILL, ...clipWaterEdgeEffects() }))).toBe(false);
    expect(isEdged(clipLayer({ index: 0, kind: "fill", ...clipWaterEdgeEffects() }), { width: 8192, height: 8193 })).toBe(false);
  });
});

describe("clipRimmedFillArea", () => {
  const SOLID = Uint8Array.of(1, 2, 3, 255);
  const WHOLE = { x: 0, y: 0, width: 40, height: 20 };
  const masked = (extent: { readonly x: number; readonly y: number; readonly width: number; readonly height: number }, partial: Partial<ClipLayer> = {}, defaultValue = 0): ClipLayer =>
    clipLayer({ index: 0, kind: "fill", masksBeforeEffects: true, mask: { extent, defaultValue, values: null, storedBlocks: 1, enabled: true }, ...partial });

  it("빈틈없이 칠한 채움에는 둘레가 없다. 색에 투명한 곳이 있으면 캔버스 전체를 칠한다", () => {
    const plain = clipLayer({ index: 0, kind: "fill" });
    expect(clipRimmedFillArea(plain, SOLID, CANVAS)).toBeNull();
    expect(clipRimmedFillArea(plain, Uint8Array.of(...SOLID, 1, 2, 3, 254), CANVAS)).toEqual(WHOLE);
  });

  it("먼저 거는 마스크가 있으면 마스크가 드러낼 수 있는 곳만 칠한다", () => {
    expect(clipRimmedFillArea(masked({ x: -4, y: 5, width: 20, height: 30 }), SOLID, CANVAS)).toEqual({ x: 0, y: 5, width: 16, height: 15 });
    expect(clipRimmedFillArea(masked({ x: 39, y: 19, width: 20, height: 20 }), SOLID, CANVAS)).toEqual({ x: 39, y: 19, width: 1, height: 1 });
    expect(clipRimmedFillArea(masked({ x: 40, y: 0, width: 20, height: 20 }), SOLID, CANVAS)).toBeNull();
    expect(clipRimmedFillArea(masked({ x: 5, y: 5, width: 4, height: 4 }, {}, 255), SOLID, CANVAS)).toEqual(WHOLE);
    expect(clipRimmedFillArea(masked({ x: 5, y: 5, width: 4, height: 4 }, { maskTransform: STILL }), SOLID, CANVAS)).toEqual(WHOLE);
  });

  it("효과를 걸고 나서 자르는 마스크와 꺼 둔 마스크는 둘레를 만들지 않는다", () => {
    const extent = { x: 5, y: 5, width: 4, height: 4 };
    expect(clipRimmedFillArea(masked(extent, { masksBeforeEffects: false }), SOLID, CANVAS)).toBeNull();
    const layer = masked(extent);
    expect(clipRimmedFillArea({ ...layer, mask: { ...layer.mask!, enabled: false } }, SOLID, CANVAS)).toBeNull();
  });
});

describe("paintClipPictureWaterEdge", () => {
  const edgeOf = (settings: Parameters<typeof clipWaterEdgeEffects>[0] = {}): ClipWaterEdge => clipLayerWaterEdge(clipLayer({ index: 0, kind: "raster", ...clipWaterEdgeEffects(settings) }))!;
  const PLAIN = { previewColor: null, opacity: 1 };
  const extent = { x: 10, y: 0, width: 8, height: 8 };
  const data = Uint8Array.from({ length: 8 * 8 * 4 }, (_value, at) => [200, 80, 60, 90][at % 4]!);

  it("캔버스의 가장자리는 둘레로 치지 않는다", async () => {
    const painted = await paintClipPictureWaterEdge(edgeOf(), PLAIN, { extent, data, transforms: [] }, CANVAS, pace);
    expect(painted).toEqual({
      extent,
      data: (await paintClipWaterEdge({ width: 8, height: 8, data }, edgeOf(), { scale: 1, canvas: { x: -10, y: 0, width: 40, height: 20 } }, pace)).data,
    });
    const alphaAt = (x: number, y: number): number => painted.data[(y * 8 + x) * 4 + 3]!;
    expect([alphaAt(4, 0) - 90, alphaAt(4, 7) - 90, alphaAt(0, 0) - 90].map((added) => added > 20)).toEqual([false, true, true]);
  });

  it("흐린 경계가 번진 만큼 칸이 넓어진다", async () => {
    const painted = await paintClipPictureWaterEdge(edgeOf({ blurWidth: 4 }), PLAIN, { extent, data, transforms: [] }, CANVAS, pace);
    expect(painted.extent).toEqual({ x: 6, y: 0, width: 16, height: 12 });
    expect(painted.data).toHaveLength(16 * 12 * 4);
  });

  it("변환이 걸리는 그림에서는 거리를 그림의 화소로 바꾸고 그림의 밖을 모두 투명하게 본다", async () => {
    const twice = { ...STILL, scaleX: 2, scaleY: -2 };
    const painted = await paintClipPictureWaterEdge(edgeOf({ radius: 6 }), PLAIN, { extent, data, transforms: [twice] }, CANVAS, pace);
    expect(painted.data).toEqual((await paintClipWaterEdge({ width: 8, height: 8, data }, edgeOf({ radius: 3 }), { scale: 1, canvas: null }, pace)).data);
    const flat = await paintClipPictureWaterEdge(edgeOf(), PLAIN, { extent, data, transforms: [{ ...twice, scaleX: 0 }] }, CANVAS, pace);
    expect(flat.data).toEqual(data);
  });

  it("표현색 미리보기를 따르는 수채 경계는 회색으로 바꾼 그림에 건다. 흑백 미리보기여도 회색이다", async () => {
    const previewColor = { mode: "monochrome", black: true, white: true, colorToAlpha: false, applyOpacity: false, imageThreshold: 128, alphaThreshold: 128 } as const;
    const layer = { previewColor, opacity: 1 };
    const picture = { extent, data, transforms: [] };
    const gray = clipShownPixels({ previewColor: { ...previewColor, mode: "gray" }, opacity: 1 }, data);
    const followed = await paintClipPictureWaterEdge({ ...edgeOf(), followsPreviewColor: true }, layer, picture, CANVAS, pace);
    expect(followed).toEqual(await paintClipPictureWaterEdge(edgeOf(), PLAIN, { ...picture, data: gray }, CANVAS, pace));
    expect(await paintClipPictureWaterEdge(edgeOf(), layer, picture, CANVAS, pace)).toEqual(await paintClipPictureWaterEdge(edgeOf(), PLAIN, picture, CANVAS, pace));
  });
});
