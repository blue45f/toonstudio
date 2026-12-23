import { describe, expect, it } from "vitest";
import type { ClipExtent, ClipLayer } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import type { ClipTimelineTransform } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-keyframe";
import type { ClipLayerMaterial } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-material";
import { convertClipDocumentToStudioElements } from "./clip-convert";
import { clipDocument, clipIds, clipLayer, clipMaterial } from "./clip-convert-test-kit";
import { createClipPictures, type ClipLayerPicture, type ClipPictureSource } from "./clip-layer-picture";

const still: ClipTimelineTransform = { center: { x: 0, y: 0 }, position: { x: 0, y: 0 }, scaleX: 1, scaleY: 1, rotationDegrees: 0 };
const TILE = { across: true, down: true, fold: false, flip: null } as const;
const MONOCHROME = { mode: "monochrome", black: true, white: true, colorToAlpha: true, applyOpacity: true, imageThreshold: 128, alphaThreshold: 128 } as const;

/** 화소마다 빨강이 `x + 10y + 1`인 불투명한 그림. */
const numbered = (width: number, height: number): Uint8Array => Uint8Array.from({ length: width * height * 4 }, (_value, at) => (at % 4 === 0 ? ((at >> 2) % width) + 10 * Math.floor((at >> 2) / width) + 1 : at % 4 === 3 ? 255 : 0));

/** 레이어 화소 좌표의 (0, 0)에 제 크기로 놓인 3×2 소재. */
const material = (partial: Partial<ClipLayerMaterial> = {}): ClipLayerMaterial =>
  clipMaterial({ width: 3, height: 2, original: { origin: { x: 1, y: 1 }, placement: { ...still, center: { x: 1, y: 1 }, position: { x: 1, y: 1 } } }, ...partial });
/** 레이어 오프셋이 (1, 1)인 소재 레이어. */
const materialLayer = (own: Partial<ClipLayerMaterial> = {}, partial: Partial<ClipLayer> = {}): ClipLayer => {
  const layer = clipLayer({ index: 0, kind: "image-material", extent: { x: 1, y: 1, width: 3, height: 2 }, pixels: numbered(3, 2), storedBlocks: 1, material: material(own), ...partial });
  return { ...layer, placement: { ...layer.placement, layerOffsetX: 1, layerOffsetY: 1 } };
};

const pictureOf = (layer: ClipLayer, source: Partial<ClipPictureSource> = {}): Promise<ClipLayerPicture | null> =>
  createClipPictures({ layers: [layer], canvas: { width: 6, height: 4 }, mediaByLayerIndex: new Map(), needsCanvas: () => false, pace: async () => {}, ...source }).pictureOf(layer);
/** 그림의 줄마다 빨강 값. 투명한 칸은 "."이다. */
const reds = ({ extent, data }: ClipLayerPicture): string[] =>
  Array.from({ length: extent.height }, (_row, y) => Array.from({ length: extent.width }, (_cell, x) => (data[(y * extent.width + x) * 4 + 3] === 0 ? "." : `${data[(y * extent.width + x) * 4]}`)).join(" "));

const NOTE_PAINTED = "이미지 소재의 되풀이·원근·표현색·레이어 효과는 요소로 나타낼 수 없어, 캔버스에 보이는 만큼 그린 이미지로 가져왔어요.";
const NOTE_WARPED = "이미지 소재의 메시·퍼펫 변형은 옮기지 못해, 변형하기 전 모습으로 놓았어요.";
const NOTE_TOO_LARGE = "이미지 소재를 캔버스 크기로 그리기에 너무 커서, 되풀이나 원근 없이 원본을 한 번만 놓았어요.";
const NOTE_RENDERED = "이미지 소재의 원본이나 놓는 법을 읽지 못해, 저장된 그림으로 가져왔어요.";

describe("저장된 그림", () => {
  it("싱크로 받은 것을 먼저 쓰고, 읽은 그림이 없으면 null이다", async () => {
    const extent: ClipExtent = { x: 2, y: 3, width: 1, height: 1 };
    const layer = clipLayer({ index: 0, kind: "raster", extent, pixels: new Uint8Array([1, 2, 3, 4]) });
    expect(await pictureOf(layer)).toEqual({ extent, data: layer.pixels, transforms: [], note: null });
    const streamed = { extent, data: new Uint8Array([9, 9, 9, 9]) };
    expect(await pictureOf(layer, { mediaByLayerIndex: new Map([[0, { pixels: streamed }]]) })).toMatchObject(streamed);
    const empty = clipLayer({ index: 0, kind: "raster" });
    expect(await pictureOf(empty)).toBeNull();
    const pictures = createClipPictures({ layers: [], canvas: { width: 1, height: 1 }, mediaByLayerIndex: new Map([[1, { pixels: streamed }]]), needsCanvas: () => false, pace: async () => {} });
    expect([layer, empty, clipLayer({ index: 1, kind: "raster" })].map(pictures.hasPicture)).toEqual([true, false, true]);
  });

  it("키프레임의 변환은 그림에 거는 변환으로 넘긴다", async () => {
    const transform = { ...still, rotationDegrees: 5 };
    const layer = clipLayer({ index: 0, kind: "keyframe", extent: { x: 0, y: 0, width: 1, height: 1 }, pixels: new Uint8Array(4), transform });
    expect((await pictureOf(layer))?.transforms).toEqual([transform]);
  });

  it("원본이나 놓기 정보를 읽지 못한 소재는 저장된 그림이라고 알린다", async () => {
    for (const layer of [materialLayer({ original: null }), materialLayer({}, { material: null })]) expect(await pictureOf(layer)).toMatchObject({ extent: layer.extent, transforms: [], note: NOTE_RENDERED });
  });
});

describe("원본 그대로 옮기는 소재", () => {
  const folder: ClipTimelineTransform = { ...still, position: { x: 9, y: 9 } };

  it("배율과 회전만 있으면 원본을 두고 놓는 변환을 넘긴다. 애니메이션 폴더의 변환은 그다음이다", async () => {
    const placement = { ...still, scaleX: 2, scaleY: 0.5, rotationDegrees: 30 };
    const layer = materialLayer({ original: { origin: { x: 1, y: 1 }, placement } }, { transform: folder });
    expect(await pictureOf(layer)).toEqual({ extent: layer.extent, data: layer.pixels, transforms: [placement, folder], note: null });
  });

  it("자기 키프레임이 자리를 정하면 그 변환만 넘긴다", async () => {
    const layer = materialLayer({ original: { origin: { x: 1, y: 1 }, placement: null } }, { transform: folder });
    expect((await pictureOf(layer))?.transforms).toEqual([folder]);
  });

  it("메시와 퍼펫은 변형하기 전 모습으로 놓고 알린다", async () => {
    for (const shape of ["mesh", "puppet", null] as const) expect(await pictureOf(materialLayer({ shape }))).toMatchObject({ extent: { x: 1, y: 1, width: 3, height: 2 }, note: NOTE_WARPED });
  });
});

describe("캔버스에 그려 옮기는 소재", () => {
  it("되풀이하는 무늬는 캔버스를 채운다", async () => {
    const picture = (await pictureOf(materialLayer({ tile: TILE })))!;
    expect(picture).toMatchObject({ extent: { x: 0, y: 0, width: 6, height: 4 }, transforms: [], note: NOTE_PAINTED });
    expect(reds(picture)).toEqual(["13 11 12 13 11 12", "3 1 2 3 1 2", "13 11 12 13 11 12", "3 1 2 3 1 2"]);
  });

  it("한 방향으로만 되풀이하면 다른 방향은 그림이 놓인 만큼만 그린다", async () => {
    const across = (await pictureOf(materialLayer({ tile: { ...TILE, down: false } })))!;
    expect([across.extent, reds(across)]).toEqual([{ x: 0, y: 1, width: 6, height: 2 }, ["3 1 2 3 1 2", "13 11 12 13 11 12"]]);
    const down = (await pictureOf(materialLayer({ tile: { ...TILE, across: false } })))!;
    expect([down.extent, reds(down)]).toEqual([{ x: 1, y: 0, width: 3, height: 4 }, ["11 12 13", "1 2 3", "11 12 13", "1 2 3"]]);
  });

  it("돌린 무늬는 한 방향으로만 되풀이해도 캔버스 전체를 그린다", async () => {
    const placement = { ...still, center: { x: 1, y: 1 }, position: { x: 1, y: 1 }, rotationDegrees: 90 };
    const picture = (await pictureOf(materialLayer({ tile: { ...TILE, down: false }, original: { origin: { x: 1, y: 1 }, placement } })))!;
    // 가로로 되풀이하던 줄이 세로로 선다. 레이어의 (0, 0)이 캔버스의 (1, 1)이라 띠는 그 왼쪽에 온다.
    expect(picture.extent).toEqual({ x: 0, y: 0, width: 6, height: 4 });
    expect(reds(picture)).toEqual(["3 . . . . .", "1 . . . . .", "2 . . . . .", "3 . . . . ."]);
  });

  it("표현색 미리보기는 놓은 그림에 걸리므로, 놓은 크기로 그린다", async () => {
    const placement = { ...still, center: { x: 1, y: 1 }, position: { x: 1, y: 1 }, scaleX: 3, scaleY: 1 };
    const picture = (await pictureOf(materialLayer({ qualityCode: 1, original: { origin: { x: 1, y: 1 }, placement } }, { previewColor: MONOCHROME })))!;
    // 캔버스 밖으로 나간 오른쪽은 그리지 않는다.
    expect([picture.extent, reds(picture)]).toEqual([{ x: 1, y: 1, width: 5, height: 2 }, ["1 1 1 2 2", "11 11 11 12 12"]]);
  });

  it("톤처럼 캔버스의 화소마다 거는 것이 있으면, 원본으로 옮길 수 있는 소재도 놓은 크기로 그린다", async () => {
    const placement = { ...still, center: { x: 1, y: 1 }, position: { x: 1, y: 1 }, scaleX: 3, scaleY: 1 };
    const layer = materialLayer({ original: { origin: { x: 1, y: 1 }, placement } });
    expect(await pictureOf(layer)).toMatchObject({ extent: layer.extent, transforms: [placement], note: null });
    expect(await pictureOf(layer, { needsCanvas: (asked) => asked === layer })).toMatchObject({ extent: { x: 1, y: 1, width: 5, height: 2 }, transforms: [], note: NOTE_PAINTED });
  });

  it("한 번만 놓아 그린 소재에는 네 귀퉁이와 키운 배율을 함께 준다. 되풀이한 무늬와 저장된 그림에는 둘레가 없다", async () => {
    const placement = { ...still, center: { x: 1, y: 1 }, position: { x: 2, y: 2 }, scaleX: -3, scaleY: 1 };
    const needsCanvas = (): boolean => true;
    const placed = (await pictureOf(materialLayer({ original: { origin: { x: 1, y: 1 }, placement } }), { needsCanvas }))!;
    // 뒤집은 그림은 왼쪽으로 뻗는다. 캔버스 밖으로 나간 귀퉁이도 그대로 준다.
    expect(placed.extent).toMatchObject({ x: 0, y: 2 });
    expect(placed.frame).toEqual({ corners: [{ x: 2, y: 0 }, { x: -7, y: 0 }, { x: -7, y: 2 }, { x: 2, y: 2 }], enlargement: 3 });
    expect((await pictureOf(materialLayer({ tile: TILE }), { needsCanvas }))!.frame).toBeUndefined();
    expect((await pictureOf(materialLayer({ shape: "mesh", tile: null }), { needsCanvas }))!.frame).toBeUndefined();
    expect((await pictureOf(materialLayer({ original: { origin: { x: 1, y: 1 }, placement } })))!.frame).toBeUndefined();
  });

  it("원근과, 화소가 네모나게 보이게 키운 그림도 그려서 옮긴다", async () => {
    const vertices = [{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 0, y: 2 }, { x: 3, y: 2 }];
    const perspective = (await pictureOf(materialLayer({ shape: "perspective", vertices, qualityCode: 1 })))!;
    // 귀퉁이를 넉넉히 감싼 칸이라 둘레는 투명하다.
    expect([perspective.note, perspective.extent]).toEqual([NOTE_PAINTED, { x: 0, y: 0, width: 5, height: 4 }]);
    expect(reds(perspective)).toEqual([". . . . .", ". 1 2 3 .", ". 11 12 13 .", ". . . . ."]);
    const twice = { ...still, center: { x: 1, y: 1 }, position: { x: 1, y: 1 }, scaleX: 2, scaleY: 2 };
    const blocky = (await pictureOf(materialLayer({ qualityCode: 1, original: { origin: { x: 1, y: 1 }, placement: twice } })))!;
    expect([blocky.extent, reds(blocky)]).toEqual([{ x: 1, y: 1, width: 5, height: 3 }, ["1 1 2 2 3", "1 1 2 2 3", "11 11 12 12 13"]]);
  });

  it("자기 키프레임의 자리에 그린 그림에는 변환을 더 걸지 않는다", async () => {
    const transform = { ...still, center: { x: 1, y: 1 }, position: { x: 3, y: 2 } };
    const picture = (await pictureOf(materialLayer({ tile: TILE, original: { origin: { x: 1, y: 1 }, placement: null } }, { transform })))!;
    expect(picture.transforms).toEqual([]);
    expect(reds(picture)).toEqual(["1 2 3 1 2 3", "11 12 13 11 12 13", "1 2 3 1 2 3", "11 12 13 11 12 13"]);
  });

  it("바깥 폴더가 옮기는 만큼 되짚어, 옮긴 뒤 캔버스에 오는 곳을 그린다", async () => {
    const half: ClipTimelineTransform = { ...still, position: { x: 1, y: 0 }, scaleX: 0.5, scaleY: 1 };
    const inAnimationFolder = (await pictureOf(materialLayer({ tile: TILE }, { transform: half })))!;
    // 캔버스의 가로 0~6은 옮기기 전의 -2~10이다.
    expect([inAnimationFolder.extent, inAnimationFolder.transforms]).toEqual([{ x: -2, y: 0, width: 12, height: 4 }, [half]]);
    expect(reds(inAnimationFolder)[1]).toBe("1 2 3 1 2 3 1 2 3 1 2 3");

    const layers = [clipLayer({ index: 0, kind: "folder", transform: half }), materialLayer({ tile: TILE }, { index: 1, parentIndex: 0 })];
    const inKeyframeFolder = (await pictureOf(layers[1]!, { layers }))!;
    expect([inKeyframeFolder.extent, inKeyframeFolder.transforms]).toEqual([{ x: -2, y: 0, width: 12, height: 4 }, []]);
    // 반 화소 옮기면 양쪽에 걸친 줄까지 그린다.
    const lowered = await pictureOf(materialLayer({ tile: TILE }, { transform: { ...still, position: { x: 0, y: 0.5 } } }));
    expect(lowered?.extent).toEqual({ x: 0, y: -1, width: 6, height: 5 });
  });

  it("저장된 블록만큼 잘려 온 원본은 원래 크기로 펴서 그린다", async () => {
    const cropped = { extent: { x: 2, y: 2, width: 1, height: 1 }, data: new Uint8Array([7, 0, 0, 255]) };
    const picture = (await pictureOf(materialLayer({ tile: TILE }, { pixels: null }), { mediaByLayerIndex: new Map([[0, { pixels: cropped }]]) }))!;
    expect(reds(picture)).toEqual([". . 7 . . 7", ". . . . . .", ". . 7 . . 7", ". . . . . ."]);
    // 여러 줄이면 줄마다 제자리에 놓는다. 원본은 [". 1 2", ". 11 12"]가 된다.
    const wide = { extent: { x: 2, y: 1, width: 2, height: 2 }, data: numbered(2, 2) };
    const rows = (await pictureOf(materialLayer({ tile: TILE }, { pixels: null }), { mediaByLayerIndex: new Map([[0, { pixels: wide }]]) }))!;
    expect(reds(rows).slice(0, 2)).toEqual(["12 . 11 12 . 11", "2 . 1 2 . 1"]);
  });

  it("저장된 그림이 놓기 정보의 크기보다 크면 그만큼 다 그린다", async () => {
    const tall = materialLayer({ tile: { ...TILE, down: false } }, { extent: { x: 1, y: 1, width: 3, height: 3 }, pixels: numbered(3, 3) });
    expect(reds((await pictureOf(tall))!)).toEqual(["3 1 2 3 1 2", "13 11 12 13 11 12", "23 21 22 23 21 22"]);
  });

  it("캔버스에 오지 않거나 되돌릴 수 없는 변환 안이면 원본만 둔다", async () => {
    const away = { ...still, center: { x: 1, y: 1 }, position: { x: 50, y: 1 } };
    const outside = materialLayer({ original: { origin: { x: 1, y: 1 }, placement: away } }, { previewColor: MONOCHROME });
    expect(await pictureOf(outside)).toMatchObject({ extent: outside.extent, transforms: [away], note: null });
    const flat = { ...still, scaleX: 0 };
    expect(await pictureOf(materialLayer({ tile: TILE }, { transform: flat }))).toMatchObject({ extent: { width: 3 }, note: null });
  });

  it("그리기에 너무 크면 원본을 한 번만 놓고 알린다", async () => {
    const big = materialLayer({ tile: TILE });
    expect(await pictureOf(big, { canvas: { width: 8193, height: 8192 } })).toMatchObject({ extent: { width: 3 }, note: NOTE_TOO_LARGE });
    expect((await pictureOf(materialLayer({ tile: TILE, width: 8193, height: 8192 })))?.note).toBe(NOTE_TOO_LARGE);
  });
});

describe("이미지 요소로 옮기기", () => {
  const encoded: { readonly rgba: Uint8Array; readonly width: number }[] = [];
  const convert = (layers: readonly ClipLayer[]) => {
    encoded.length = 0;
    return convertClipDocumentToStudioElements(clipDocument(layers), {
      canvasWidth: 500,
      createId: clipIds(),
      mediaByLayerIndex: new Map(),
      encodeRgba: async (rgba, width, height) => {
        encoded.push({ rgba, width });
        return `data:${width}x${height}`;
      },
    });
  };

  it("놓은 배율과 회전이 이미지의 칸이 되고, 마스크는 놓인 자리의 값을 뽑는다", async () => {
    const placement = { ...still, center: { x: 1, y: 1 }, position: { x: 31, y: 21 }, scaleX: 20, scaleY: 10, rotationDegrees: 90 };
    // 캔버스에서 y가 41보다 작은 곳만 보인다.
    const mask = { extent: { x: 0, y: 0, width: 100, height: 41 }, defaultValue: 0, values: new Uint8Array(4100).fill(255), storedBlocks: 1, enabled: true };
    const { elements, skipped } = await convert([materialLayer({ original: { origin: { x: 1, y: 1 }, placement } }, { mask })]);
    expect(elements).toHaveLength(1);
    // 원본의 (1, 1)이 (31, 21)에 오고 60×20으로 커져 90도 돈다. 페이지는 캔버스의 절반이다.
    expect(elements[0]).toMatchObject({ type: "image", src: "data:3x2", x: 15.5, y: 10.5, width: 30, height: 10, rotation: 90, maskSrc: "data:3x2" });
    // 원본의 첫 열만 y 21~41에 온다.
    expect([...encoded[1]!.rgba].filter((_value, at) => at % 4 === 3)).toEqual([255, 0, 0, 255, 0, 0]);
    expect(skipped).toEqual([]);
  });

  it("그려서 옮긴 까닭을 레이어마다 알린다", async () => {
    const { elements, skipped } = await convert([materialLayer({ tile: TILE }, { name: "무늬" })]);
    expect(elements[0]).toMatchObject({ x: 0, y: 0, width: 500, height: 400 });
    expect(skipped.map(({ layerName, reason }) => [layerName, reason])).toEqual([["무늬", NOTE_PAINTED]]);
  });
});
