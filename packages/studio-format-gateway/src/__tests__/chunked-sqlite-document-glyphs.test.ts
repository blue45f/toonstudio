import { describe, expect, it } from "vitest";

import { codes, importSpec } from "../../../../tests/corpus/formats/chunked-sqlite-document-test-kit";
import { encodeLengthPrefixed, encodeTextAttributes, u32le, utf8 } from "../../../../tests/corpus/formats/chunked-sqlite-text-fixtures";
import { encodeVectorData } from "../../../../tests/corpus/formats/chunked-sqlite-vector-fixtures";

import type { FixtureDocumentSpec, FixtureLayer, FixtureOffscreenRef } from "../../../../tests/corpus/formats/chunked-sqlite-document-fixtures";
import type { ClipLayer, ClipPixelDelivery } from "../chunked-sqlite-document-types";

const BALLOON_LIST = 61;
const red: FixtureOffscreenRef = { width: 4, height: 3, kind: "rgba", pixelAt: (x, y) => [x * 10, y * 10, 7, 255] };
const blue: FixtureOffscreenRef = { width: 4, height: 3, kind: "rgba", pixelAt: (x) => [200, 100, 50, x === 0 ? 0 : 255] };

/** 텍스트 레이어 2: 첫 묶음은 말풍선 없이 (10, 20), 둘째 묶음은 말풍선 1번 중심 (35, 45)에서 (-2, -1). 레이어 오프셋 (5, 6). */
function glyphSpec(options: { readonly first?: Parameters<typeof encodeTextAttributes>[0]; readonly second?: Parameters<typeof encodeTextAttributes>[0] } = {}): FixtureDocumentSpec {
  const text: FixtureLayer = {
    id: 2,
    name: "대사",
    layerType: 0,
    offset: [5, 6],
    overrides: {
      TextLayerString: utf8("첫째"),
      TextLayerAttributes: encodeTextAttributes(options.first ?? { bounds: [10, 20, 13, 22], balloonIndex: 0, renderedOffscreenId: 501, size: [3, 2] }),
      TextLayerStringArray: encodeLengthPrefixed([utf8("둘째")]),
      TextLayerAttributesArray: encodeLengthPrefixed([encodeTextAttributes(options.second ?? { bounds: [-2, -1, 1, 1], balloonIndex: 1, renderedOffscreenId: 502, size: [3, 2] })]),
      VectorNormalBalloonIndex: BALLOON_LIST,
    },
  };
  return {
    layers: [{ id: 1, children: [2] }, text],
    vectorLists: [
      {
        id: BALLOON_LIST,
        layerId: 2,
        data: encodeVectorData([
          { kind: "balloon", balloonFlags: 0x111, bounds: [100, 100, 120, 120], points: [{ x: 0, y: 0 }] },
          { kind: "balloon", balloonFlags: 0x130, flags: 0x118, bounds: [30, 40, 41, 51], points: [{ x: 30, y: 40 }] },
        ]),
      },
    ],
    textImages: [
      { offscreenId: 501, layerId: 2, offscreen: red },
      { offscreenId: 502, layerId: 2, offscreen: blue },
    ],
  };
}

const textLayer = (layers: readonly ClipLayer[]): ClipLayer => layers.find((layer) => layer.id === 2)!;
const pixelAt = (layer: ClipLayer, x: number, y: number): number[] => {
  const extent = layer.extent!;
  const at = ((y - extent.y) * extent.width + (x - extent.x)) * 4;
  return [...layer.pixels!.subarray(at, at + 4)];
};

describe("importChunkedSqliteDocument: 텍스트 레이어의 글자 이미지(22차 개정)", () => {
  it("묶음마다 그려 둔 이미지를 CSP의 자리(말풍선 중심 + 레코드 42 + 레이어 오프셋)에 합성한다", async () => {
    const result = await importSpec(glyphSpec());
    const layer = textLayer(result.layers);

    expect(layer.kind).toBe("text");
    expect(layer.text?.groups.map((group) => group.imageOrigin)).toEqual([
      { x: 15, y: 26 },
      { x: 38, y: 50 },
    ]);
    // 외접 사각형: (15, 26)–(42, 53). 말풍선 목록의 꼬리(첫 객체)는 세지 않는다.
    expect(layer.extent).toEqual({ x: 15, y: 26, width: 27, height: 27 });
    expect(layer.colorMode).toBe("color");
    expect(pixelAt(layer, 15, 26)).toEqual([0, 0, 7, 255]);
    expect(pixelAt(layer, 18, 28)).toEqual([30, 20, 7, 255]);
    expect(pixelAt(layer, 39, 50)).toEqual([200, 100, 50, 255]);
    // 알파 0인 원본 픽셀과 이미지 밖은 투명하다.
    expect(pixelAt(layer, 38, 50)).toEqual([0, 0, 0, 0]);
    expect(pixelAt(layer, 25, 40)).toEqual([0, 0, 0, 0]);
    expect(layer.storedBlocks).toBe(2);
    expect(result.warnings).toEqual([]);
    expect(codes(result.unsupported)).toEqual(["clip-layer-text-glyphs-only"]);
  });

  it("넘겨받는 함수가 있으면 합성한 버퍼를 넘기고 결과에는 싣지 않는다", async () => {
    const plain = textLayer((await importSpec(glyphSpec())).layers);
    const deliveries: ClipPixelDelivery[] = [];
    const result = await importSpec(glyphSpec(), { pixelSink: (delivery) => void deliveries.push(delivery) });
    const layer = textLayer(result.layers);

    expect(layer.pixels).toBeNull();
    expect(deliveries.map((delivery) => [delivery.id, delivery.target, delivery.extent])).toEqual([[2, "pixels", plain.extent]]);
    expect([...deliveries[0]!.data]).toEqual([...plain.pixels!]);
  });

  it("픽셀을 풀지 않아도 자리는 싣고, 놓지 못한 까닭은 알리지 않는다", async () => {
    const result = await importSpec(glyphSpec({ second: { bounds: [0, 0, 1, 1], renderedOffscreenId: 0 } }), { decodePixels: false });
    const layer = textLayer(result.layers);

    expect(layer.pixels).toBeNull();
    expect(layer.text?.groups.map((group) => group.imageOrigin)).toEqual([{ x: 15, y: 26 }, null]);
    expect(layer.text?.groups[1]?.layout).not.toBeNull();
    expect(codes(result.unsupported)).toEqual(["clip-layer-text-glyphs-only"]);
  });

  it("외접 사각형이 없는 묶음·그려 둔 이미지가 없는 묶음·없는 오프스크린은 놓지 않고 알리며 나머지는 놓는다", async () => {
    const unplaced = await importSpec(glyphSpec({ second: { renderedOffscreenId: 502 } }));
    expect(textLayer(unplaced.layers).extent).toEqual({ x: 15, y: 26, width: 4, height: 3 });
    expect(codes(unplaced.unsupported).sort()).toEqual(["clip-layer-text-glyphs-only", "clip-text-image-unplaced"]);
    expect(unplaced.unsupported.find((issue) => issue.code === "clip-text-image-unplaced")?.path).toBe('layers[0] (id 2 "대사") 글자 묶음 2');

    const absent = await importSpec(glyphSpec({ second: { bounds: [0, 0, 1, 1], renderedOffscreenId: 0 } }));
    expect(codes(absent.unsupported).sort()).toEqual(["clip-layer-text-glyphs-only", "clip-text-image-absent"]);

    const missing = await importSpec(glyphSpec({ second: { bounds: [0, 0, 1, 1], renderedOffscreenId: 999 } }));
    expect(codes(missing.unsupported).sort()).toEqual(["clip-layer-text-glyphs-only", "clip-text-image-unreachable"]);
    expect(textLayer(missing.layers).extent).toEqual({ x: 15, y: 26, width: 4, height: 3 });
  });

  it("돌린 묶음은 CSP의 변환 식대로 옮겨 놓는다(23차 개정)", async () => {
    // 둘째 묶음: 말풍선 중심 (35, 45) + 레코드 42 (−2, −1) + 오프셋 (5, 6) = (38, 50). 3x2 틀을 90도 돌리면 (1, −1) 더 옮긴다.
    const result = await importSpec(glyphSpec({ second: { bounds: [-2, -1, 1, 1], balloonIndex: 1, renderedOffscreenId: 502, size: [3, 2], extra: [{ id: 58, payload: u32le(2700) }] } }));
    const layer = textLayer(result.layers);

    expect(layer.text?.groups[1]?.imageOrigin).toEqual({ x: 39, y: 49 });
    expect(pixelAt(layer, 40, 49)).toEqual([200, 100, 50, 255]);
    expect(codes(result.unsupported)).toEqual(["clip-layer-text-glyphs-only"]);
  });

  it("정렬 오프셋(레코드 53·55·64와 세로쓰기 33)을 CSP의 식대로 더해 놓는다(24차 개정)", async () => {
    // 둘째 묶음 자리 (38, 50), 틀 3x2. 가로쓰기 글자 3x1을 아래 맞춤(방식 2)하면 높이 여유 1만큼 내려간다.
    const bottom = await importSpec(
      glyphSpec({ second: { bounds: [-2, -1, 1, 1], balloonIndex: 1, renderedOffscreenId: 502, size: [3, 2], corners: [0, 0, 300, 0, 300, 100, 0, 100], extra: [{ id: 53, payload: u32le(1) }, { id: 55, payload: u32le(2) }] } }),
    );
    const bottomLayer = textLayer(bottom.layers);
    expect(bottomLayer.text?.groups[1]?.layout).toMatchObject({ alignmentOffset: true, alignmentMode: 2, vertical: false });
    expect(bottomLayer.text?.groups[1]?.imageOrigin).toEqual({ x: 38, y: 51 });
    expect(pixelAt(bottomLayer, 39, 51)).toEqual([200, 100, 50, 255]);
    expect(codes(bottom.unsupported)).toEqual(["clip-layer-text-glyphs-only"]);
    // 세로쓰기(레코드 33의 비트 0x10) 글자 2x2를 방식 0으로 두면 폭 여유 1만큼 오른쪽으로 간다.
    const right = await importSpec(
      glyphSpec({
        second: {
          bounds: [-2, -1, 1, 1],
          balloonIndex: 1,
          renderedOffscreenId: 502,
          size: [3, 2],
          corners: [-200, 0, 0, 0, 0, 200, -200, 200],
          extra: [{ id: 33, payload: u32le(0x11) }, { id: 53, payload: u32le(1) }, { id: 55, payload: u32le(0) }],
        },
      }),
    );
    expect(textLayer(right.layers).text?.groups[1]?.layout).toMatchObject({ vertical: true, alignmentMode: 0 });
    expect(textLayer(right.layers).text?.groups[1]?.imageOrigin).toEqual({ x: 39, y: 50 });
  });

  it("말풍선 번호에 맞는 말풍선이 없으면 CSP처럼 중심 없이 놓고 경고한다", async () => {
    const result = await importSpec(glyphSpec({ second: { bounds: [40, 50, 43, 52], balloonIndex: 2, renderedOffscreenId: 502 } }));

    expect(textLayer(result.layers).text?.groups[1]?.imageOrigin).toEqual({ x: 45, y: 56 });
    expect(result.warnings.map((issue) => issue.code)).toEqual(["clip-text-balloon-missing"]);
  });

  it("겹치는 묶음은 뒤 묶음을 앞 묶음 위에 보통 합성으로 얹는다", async () => {
    const opaque: FixtureOffscreenRef = { width: 1, height: 1, kind: "rgba", pixelAt: () => [255, 0, 0, 255] };
    const halfBlue: FixtureOffscreenRef = { width: 1, height: 1, kind: "rgba", pixelAt: () => [0, 0, 255, 128] };
    const spec = glyphSpec({ first: { bounds: [0, 0, 0, 0], renderedOffscreenId: 501 }, second: { bounds: [0, 0, 0, 0], renderedOffscreenId: 502 } });
    const result = await importSpec({ ...spec, textImages: [{ offscreenId: 501, layerId: 2, offscreen: opaque }, { offscreenId: 502, layerId: 2, offscreen: halfBlue }] });
    const layer = textLayer(result.layers);

    expect(layer.extent).toEqual({ x: 5, y: 6, width: 1, height: 1 });
    expect([...layer.pixels!]).toEqual([127, 0, 128, 255]);
  });

  it.each([
    { alpha: 255, expected: [68, 44, 36, 255] },
    // 아래도 비치면 위의 것이 가리지 않은 몫만 남는다: 77 + 100 × 178 ÷ 255 = 146.8.
    { alpha: 100, expected: [110, 62, 40, 147] },
  ])("불투명도가 $alpha인 묶음 위에 섞은 색은 반올림한다", async ({ alpha, expected }) => {
    const below: FixtureOffscreenRef = { width: 1, height: 1, kind: "rgba", pixelAt: () => [10, 20, 30, alpha] };
    const above: FixtureOffscreenRef = { width: 1, height: 1, kind: "rgba", pixelAt: () => [201, 100, 50, 77] };
    const spec = glyphSpec({ first: { bounds: [0, 0, 0, 0], renderedOffscreenId: 501 }, second: { bounds: [0, 0, 0, 0], renderedOffscreenId: 502 } });
    const result = await importSpec({ ...spec, textImages: [{ offscreenId: 501, layerId: 2, offscreen: below }, { offscreenId: 502, layerId: 2, offscreen: above }] });
    expect([...textLayer(result.layers).pixels!]).toEqual(expected);
  });

  it("합성에 쓴 묶음 이미지의 몫은 돌려주어, 다음 레이어가 그만큼 더 쓸 수 있다", async () => {
    const label = (id: number, renderedOffscreenId: number): FixtureLayer => ({
      id,
      name: `글 ${id}`,
      layerType: 0,
      overrides: { TextLayerString: utf8("글"), TextLayerAttributes: encodeTextAttributes({ bounds: [0, 0, 3, 2], renderedOffscreenId, size: [3, 2] }) },
    });
    const spec: FixtureDocumentSpec = {
      layers: [{ id: 1, children: [2, 3] }, label(2, 501), label(3, 502)],
      textImages: [{ offscreenId: 501, layerId: 2, offscreen: red }, { offscreenId: 502, layerId: 3, offscreen: red }],
    };
    // 이미지 하나(4x3)를 풀고 합성하는 데 48바이트씩 든다. 둘째 레이어를 합성할 때 남아 있는 것은 48 × 3이다.
    const enough = await importSpec(spec, { limits: { maxDecodedBytes: 48 * 3 } });
    expect(enough.layers.map((layer) => layer.pixels?.byteLength)).toEqual([48, 48]);
    const short = await importSpec(spec, { limits: { maxDecodedBytes: 48 * 3 - 1 } });
    expect(short.layers.filter((layer) => layer.pixels !== null)).toHaveLength(1);
  });

  it("회색 이미지는 회색 RGB로 합성한다", async () => {
    const gray: FixtureOffscreenRef = { width: 2, height: 1, kind: "gray8", pixelAt: (x) => [x === 0 ? 0 : 90, 255] };
    const result = await importSpec({ ...glyphSpec(), textImages: [{ offscreenId: 501, layerId: 2, offscreen: gray }, { offscreenId: 502, layerId: 2, offscreen: blue }] });

    expect(pixelAt(textLayer(result.layers), 16, 26)).toEqual([90, 90, 90, 255]);
  });

  it("넘겨받을 때는 저장된 블록만 잘라 담은 이미지의 원점을 더해 놓는다", async () => {
    // 첫 블록(256 px)이 비어 있는 300x2 이미지: 넘기는 가져오기는 둘째 블록(x 256~)만 잘라 담는다.
    const wide: FixtureOffscreenRef = { width: 300, height: 2, kind: "rgba", emptyBlocks: new Set([0]), pixelAt: (x) => [x % 256, 1, 2, 255] };
    const spec: FixtureDocumentSpec = { ...glyphSpec(), textImages: [{ offscreenId: 501, layerId: 2, offscreen: wide }, { offscreenId: 502, layerId: 2, offscreen: blue }] };
    const deliveries: ClipPixelDelivery[] = [];
    await importSpec(spec, { pixelSink: (delivery) => void deliveries.push(delivery) });
    const [delivery] = deliveries;
    const at = (x: number, y: number): number[] => {
      const offset = ((y - delivery!.extent.y) * delivery!.extent.width + (x - delivery!.extent.x)) * 4;
      return [...delivery!.data.subarray(offset, offset + 4)];
    };

    expect(delivery!.extent).toEqual({ x: 38, y: 26, width: 15 + 300 - 38, height: 27 });
    expect(at(15 + 256 + 5, 26)).toEqual([5, 1, 2, 255]);
    expect(pixelAt(textLayer((await importSpec(spec)).layers), 15 + 256 + 5, 26)).toEqual([5, 1, 2, 255]);
  });

  it("작품 정보 레이어는 글자 이미지를 놓지 않는다", async () => {
    const base = glyphSpec();
    const story: FixtureLayer = { id: 3, name: "작품", layerType: 800, overrides: { TextLayerString: utf8("제목"), TextLayerAttributes: encodeTextAttributes({ bounds: [0, 0, 3, 2], renderedOffscreenId: 503 }) } };
    const result = await importSpec({ ...base, layers: [{ id: 1, children: [2, 3] }, base.layers[1]!, story], textImages: [...base.textImages!, { offscreenId: 503, layerId: 3, offscreen: red }] });
    const layer = result.layers.find((candidate) => candidate.id === 3)!;

    expect(layer.kind).toBe("story-info");
    expect(layer.pixels).toBeNull();
    expect(layer.text?.groups[0]?.imageOrigin).toBeNull();
  });

  it("말풍선 목록을 다 읽지 못했으면 번호가 있는 묶음은 놓지 않고 자원 진단으로 알린다", async () => {
    const spec = glyphSpec();
    const list = spec.vectorLists![0]!;
    const result = await importSpec({ ...spec, vectorLists: [{ ...list, data: list.data!.subarray(0, list.data!.length - 10) }] });

    expect(textLayer(result.layers).text?.groups.map((group) => group.imageOrigin)).toEqual([{ x: 15, y: 26 }, null]);
    expect(result.unsupported.find((issue) => issue.code === "clip-text-image-unplaced")).toMatchObject({ scope: "resource", path: 'layers[0] (id 2 "대사") 글자 묶음 2' });
  });

  it("합친 크기가 레이어 픽셀 한도를 넘으면 합성하지 않고 알린다", async () => {
    const result = await importSpec(glyphSpec(), { limits: { maxLayerPixels: 100 } });

    expect(textLayer(result.layers).pixels).toBeNull();
    expect(codes(result.unsupported).sort()).toEqual(["clip-layer-text-glyphs-only", "clip-text-image-limit"]);
  });
});
