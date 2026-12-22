/**
 * `.clip` → Studio 요소 변환기 테스트. 실제 .clip 파일 없이 코덱 결과 픽스처로
 * 변환 규칙(래스터·벡터·텍스트·색조 보정·채움·마스크·합성 모드·건너뜀)을 고정한다.
 */
import { describe, expect, it } from "vitest";
import type {
  ClipDocumentImportResult,
  ClipLayer,
  ClipLayerKind,
} from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import {
  composeClipLayerMaskRgba,
  convertClipDocumentToStudioElements,
} from "./clip-convert";

const CANVAS = {
  id: 1,
  unit: "px" as const,
  unitCode: 0,
  widthValue: 1000,
  heightValue: 800,
  resolution: 72,
  width: 1000,
  height: 800,
  sizeSource: "pixel-unit" as const,
  rootFolderId: 1,
  defaultColorType: 0,
  channelBytes: 1,
};

function clipLayer(partial: Partial<ClipLayer> & { readonly index: number; readonly kind: ClipLayerKind }): ClipLayer {
  return {
    id: partial.index + 1,
    parentIndex: null,
    depth: 0,
    layerType: 0,
    name: `레이어 ${partial.index + 1}`,
    uuid: null,
    visible: true,
    effectiveVisible: true,
    visibilityRaw: 1,
    editLocked: false,
    transparencyLocked: false,
    positionLocked: false,
    imageLocked: false,
    lockRaw: 0,
    clipToBelow: false,
    folderFlags: 0,
    folderCollapsed: false,
    opacity: 1,
    opacityRaw: 256,
    compositeRaw: 0,
    compositeMode: "normal",
    passThrough: false,
    placement: {
      layerOffsetX: 0,
      layerOffsetY: 0,
      renderOffsetX: 0,
      renderOffsetY: 0,
      maskOffsetX: 0,
      maskOffsetY: 0,
      maskRenderOffsetX: 0,
      maskRenderOffsetY: 0,
      drawToRenderOffscreenType: null,
    },
    drawColor: null,
    drawColorEnabled: false,
    expressionColor: null,
    extent: null,
    colorMode: null,
    initialPixel: null,
    pixels: null,
    storedBlocks: null,
    mask: null,
    text: null,
    vector: null,
    effectsAttached: false,
    effects: null,
    adjustment: null,
    gradient: null,
    ...partial,
  };
}

function clipDocument(layers: readonly ClipLayer[]): ClipDocumentImportResult {
  return {
    format: "clip-document",
    specProfile: "clip-secondary-spec",
    canvas: CANVAS,
    layers,
    previewPng: null,
    warnings: [],
    unsupported: [],
    diagnosticCounts: { warnings: {}, unsupported: {} },
    source: { byteLength: 1234, sha256: "00".repeat(32) },
    brushStyles: null,
    fillStyles: null,
  };
}

const stubEncoder = async (rgba: Uint8Array, width: number, height: number): Promise<string> =>
  `data:image/png;base64,STUB-${width}x${height}-${rgba.length}`;

describe("convertClipDocumentToStudioElements", () => {
  it("래스터 레이어를 이미지 요소로 바꾸고 뒤쪽 레이어부터 쌓는다", async () => {
    const pixels = new Uint8Array(10 * 10 * 4).fill(255);
    const document = clipDocument([
      clipLayer({
        index: 0,
        kind: "raster",
        name: "위쪽",
        extent: { x: 100, y: 50, width: 10, height: 10 },
        pixels,
        storedBlocks: 1,
      }),
      clipLayer({
        index: 1,
        kind: "raster",
        name: "아래쪽",
        extent: { x: 0, y: 0, width: 10, height: 10 },
        pixels,
        storedBlocks: 1,
      }),
    ]);
    const result = await convertClipDocumentToStudioElements(document, {
      canvasWidth: 1000,
      createId: (() => { let next = 0; return () => `id-${next += 1}`; })(),
      mediaByLayerIndex: new Map(),
      encodeRgba: stubEncoder,
    });
    expect(result.elements).toHaveLength(2);
    // Studio 요소 순서는 뒤쪽이 먼저다.
    expect(result.elements[0]).toMatchObject({ type: "image", name: "아래쪽", x: 0, y: 0, width: 10, height: 10 });
    expect(result.elements[1]).toMatchObject({ type: "image", name: "위쪽", x: 100, y: 50 });
    const image = result.elements[0];
    expect(image.type).toBe("image");
    if (image.type === "image") {
      expect(image.src).toBe("data:image/png;base64,STUB-10x10-400");
    }
    expect(result.summary).toMatchObject({ layers: 2, converted: 2, skipped: 0, raster: 2 });
  });

  it("캔버스 너비에 맞춰 위치와 크기를 줄인다", async () => {
    const pixels = new Uint8Array(20 * 10 * 4).fill(255);
    const document = clipDocument([
      clipLayer({
        index: 0,
        kind: "raster",
        extent: { x: 100, y: 40, width: 20, height: 10 },
        pixels,
        storedBlocks: 1,
      }),
    ]);
    const result = await convertClipDocumentToStudioElements(document, {
      canvasWidth: 500,
      createId: () => "id-1",
      mediaByLayerIndex: new Map(),
      encodeRgba: stubEncoder,
    });
    expect(result.elements[0]).toMatchObject({ type: "image", x: 50, y: 20, width: 10, height: 5 });
  });

  it("폴더를 그룹으로 바꾸고 자식에게 groupId를 붙인다", async () => {
    const pixels = new Uint8Array(4 * 4 * 4).fill(255);
    const document = clipDocument([
      clipLayer({ index: 0, kind: "folder", name: "배경" }),
      clipLayer({
        index: 1,
        kind: "raster",
        parentIndex: 0,
        depth: 1,
        extent: { x: 0, y: 0, width: 4, height: 4 },
        pixels,
        storedBlocks: 1,
      }),
    ]);
    const result = await convertClipDocumentToStudioElements(document, {
      canvasWidth: 1000,
      createId: (() => { let next = 0; return () => `id-${next += 1}`; })(),
      mediaByLayerIndex: new Map(),
      encodeRgba: stubEncoder,
    });
    expect(result.groups).toHaveLength(1);
    expect(result.groups[0]).toMatchObject({ name: "배경" });
    expect(result.elements[0]).toMatchObject({ groupId: result.groups[0]?.id });
  });

  it("벡터 획을 꺾은선 요소로 바꾸고 브러시 반지름을 선 굵기로 쓴다", async () => {
    const document = clipDocument([
      clipLayer({
        index: 0,
        kind: "vector",
        placement: {
          layerOffsetX: 10,
          layerOffsetY: 20,
          renderOffsetX: 0,
          renderOffsetY: 0,
          maskOffsetX: 0,
          maskOffsetY: 0,
          maskRenderOffsetX: 0,
          maskRenderOffsetY: 0,
          drawToRenderOffscreenType: null,
        },
        vector: {
          vectorType: 0,
          source: "index",
          lists: [
            {
              id: 1,
              role: "stroke",
              pointCount: 3,
              truncated: false,
              objects: [
                {
                  kind: "stroke",
                  headerSize: 88,
                  commonSize: 72,
                  pointSize: 88,
                  commonPointSize: 88,
                  flags: 0,
                  curve: "polyline",
                  closed: false,
                  bounds: { left: 0, top: 0, right: 10, bottom: 10 },
                  mainColor: { r: 255, g: 0, b: 0 },
                  subColor: { r: 0, g: 0, b: 0 },
                  opacity: 1,
                  redraw: null,
                  brushStyleId: 0,
                  brushSize: 3,
                  fillStyleId: null,
                  lineSize: null,
                  balloonFlags: null,
                  seed: 0,
                  points: {
                    count: 3,
                    x: new Float64Array([0, 5, 10]),
                    y: new Float64Array([0, 10, 0]),
                    flags: new Uint32Array(3),
                    pressure: new Float32Array([1, 0.5, 1]),
                    controls: null,
                    details: null,
                  },
                },
              ],
            },
          ],
          listsTruncated: false,
        },
      }),
    ]);
    const result = await convertClipDocumentToStudioElements(document, {
      canvasWidth: 1000,
      createId: () => "id-1",
      mediaByLayerIndex: new Map(),
      encodeRgba: stubEncoder,
    });
    expect(result.elements).toHaveLength(1);
    expect(result.elements[0]).toMatchObject({
      type: "draw",
      points: [10, 20, 15, 30, 20, 20],
      stroke: "#ff0000",
      strokeWidth: 6,
      pressures: [1, 0.5, 1],
    });
    expect(result.summary).toMatchObject({ vector: 1 });
  });

  it("텍스트 묶음을 편집 가능한 텍스트 요소로 바꾼다", async () => {
    const document = clipDocument([
      clipLayer({
        index: 0,
        kind: "text",
        text: {
          groups: [
            {
              text: "안녕",
              textTruncated: false,
              fontSizePt: 12,
              fontName: "나눔고딕",
              fontPostScriptName: null,
              bounds: { left: 0, top: 0, right: 100, bottom: 20 },
              balloonIndex: 0,
              renderedOffscreenId: 0,
              size: { width: 100, height: 20 },
              cornersCentipixels: null,
              records: [],
              layout: {
                rotationDegrees: 0,
                skewXDegrees: 0,
                skewYDegrees: 0,
                flipHorizontal: false,
                flipVertical: false,
                rendererVersion: 1000,
                alignmentOffset: false,
                alignmentMode: 0,
                vertical: true,
                modernLayout: false,
                background: false,
              },
              imageOrigin: { x: 50, y: 30 },
            },
          ],
        },
      }),
    ]);
    const result = await convertClipDocumentToStudioElements(document, {
      canvasWidth: 1000,
      createId: () => "id-1",
      mediaByLayerIndex: new Map(),
      encodeRgba: stubEncoder,
    });
    expect(result.elements).toHaveLength(1);
    expect(result.elements[0]).toMatchObject({
      type: "text",
      text: "안녕",
      x: 50,
      y: 30,
      width: 100,
      fontSize: 12,
      font: "나눔고딕",
      vertical: true,
    });
    expect(result.summary).toMatchObject({ text: 1 });
  });

  it("레벨 보정·색조 보정을 조정 요소로 바꾸고 모르는 종류는 건너뜀으로 기록한다", async () => {
    const levelsChannel = {
      inputBlack: 0x6363,
      gamma: 0x7fff,
      inputWhite: 0xffff,
      outputBlack: 0,
      outputWhite: 0xffff,
    };
    const document = clipDocument([
      clipLayer({
        index: 0,
        kind: "adjustment",
        name: "레벨",
        adjustment: {
          typeCode: 2,
          kind: "levels",
          settings: null,
          parameters: {
            kind: "levels",
            channels: [levelsChannel, levelsChannel, levelsChannel, levelsChannel],
          },
        },
      }),
      clipLayer({
        index: 1,
        kind: "adjustment",
        name: "색조",
        adjustment: {
          typeCode: 4,
          kind: "hue-saturation-value",
          settings: null,
          parameters: { kind: "hue-saturation-value", hue: 10, saturation: -20, value: 5 },
        },
      }),
      clipLayer({
        index: 2,
        kind: "adjustment",
        name: "텍스처",
        adjustment: {
          typeCode: 10,
          kind: "texture-map",
          settings: null,
          parameters: { kind: "texture-map" },
        },
      }),
    ]);
    const result = await convertClipDocumentToStudioElements(document, {
      canvasWidth: 1000,
      createId: (() => { let next = 0; return () => `id-${next += 1}`; })(),
      mediaByLayerIndex: new Map(),
      encodeRgba: stubEncoder,
    });
    expect(result.elements).toHaveLength(2);
    const levels = result.elements.find((element) => element.type === "adjustment" && element.adjustment === "levels");
    expect(levels?.type).toBe("adjustment");
    if (levels?.type === "adjustment") {
      expect(levels.parameters.rgbShadowInput).toBe(99);
      expect(levels.parameters.rgbMidtoneInput).toBe(1);
    }
    const hsl = result.elements.find((element) => element.type === "adjustment" && element.adjustment === "hsl");
    if (hsl?.type === "adjustment") {
      expect(hsl.parameters).toMatchObject({ hue: 10, saturation: -20, lightness: 5 });
    }
    expect(result.skipped).toContainEqual(
      expect.objectContaining({ layerName: "텍스처", kind: "색조 보정" }),
    );
    expect(result.summary).toMatchObject({ adjustment: 2, skipped: 1 });
  });

  it("단색 채움과 그라데이션 채움을 도형 요소로 바꾼다", async () => {
    const document = clipDocument([
      clipLayer({
        index: 0,
        kind: "fill",
        name: "단색",
        gradient: {
          version: 2,
          stops: [{ color: { r: 0, g: 128, b: 255, a: 255 }, colorKind: 1, position: 0, positionRaw: 0, curve: [] }],
          blendMethod: 0,
          luminanceCorrection: null,
          shape: null,
          solidFill: { r: 0, g: 128, b: 255 },
          extra: null,
        },
      }),
    ]);
    const result = await convertClipDocumentToStudioElements(document, {
      canvasWidth: 1000,
      createId: () => "id-1",
      mediaByLayerIndex: new Map(),
      encodeRgba: stubEncoder,
    });
    expect(result.elements).toHaveLength(1);
    expect(result.elements[0]).toMatchObject({ type: "draw", fill: "#0080ff" });
    expect(result.summary).toMatchObject({ fill: 1 });
  });

  it("맞지 않는 합성 모드는 일반 합성으로 바꾸고 건너뜀으로 기록한다", async () => {
    const pixels = new Uint8Array(4 * 4 * 4).fill(255);
    const document = clipDocument([
      clipLayer({
        index: 0,
        kind: "raster",
        compositeMode: "divide",
        compositeRaw: 36,
        extent: { x: 0, y: 0, width: 4, height: 4 },
        pixels,
        storedBlocks: 1,
      }),
    ]);
    const result = await convertClipDocumentToStudioElements(document, {
      canvasWidth: 1000,
      createId: () => "id-1",
      mediaByLayerIndex: new Map(),
      encodeRgba: stubEncoder,
    });
    expect(result.elements[0].blendMode).toBeUndefined();
    expect(result.skipped).toContainEqual(
      expect.objectContaining({ kind: "합성 모드", reason: expect.stringContaining("나누기") }),
    );
  });

  it("마스크를 흰색+알파 PNG로 인코딩해 maskSrc로 붙인다", async () => {
    const pixels = new Uint8Array(4 * 4 * 4).fill(255);
    const maskValues = new Uint8Array(4 * 4).fill(128);
    const document = clipDocument([
      clipLayer({
        index: 0,
        kind: "raster",
        extent: { x: 0, y: 0, width: 4, height: 4 },
        pixels,
        storedBlocks: 1,
        mask: { extent: { x: 0, y: 0, width: 4, height: 4 }, defaultValue: 255, values: maskValues, storedBlocks: 1, enabled: true },
      }),
    ]);
    const result = await convertClipDocumentToStudioElements(document, {
      canvasWidth: 1000,
      createId: () => "id-1",
      mediaByLayerIndex: new Map(),
      encodeRgba: stubEncoder,
    });
    expect(result.elements[0]).toMatchObject({ maskSrc: "data:image/png;base64,STUB-4x4-64" });
  });

  it("3D·키프레임은 그린 이미지로 가져오고 용지·작품 정보는 건너뜀으로 기록한다", async () => {
    const pixels = new Uint8Array(4 * 4 * 4).fill(255);
    const document = clipDocument([
      clipLayer({ index: 0, kind: "keyframe", extent: { x: 0, y: 0, width: 4, height: 4 }, pixels, storedBlocks: 1 }),
      clipLayer({ index: 1, kind: "paper" }),
      clipLayer({ index: 2, kind: "story-info" }),
      clipLayer({ index: 3, kind: "raster" }),
    ]);
    const result = await convertClipDocumentToStudioElements(document, {
      canvasWidth: 1000,
      createId: (() => { let next = 0; return () => `id-${next += 1}`; })(),
      mediaByLayerIndex: new Map(),
      encodeRgba: stubEncoder,
    });
    expect(result.elements).toHaveLength(1);
    expect(result.skipped.map((entry) => entry.kind)).toEqual(
      expect.arrayContaining(["타임라인", "용지", "작품 정보", "래스터"]),
    );
  });

  it("마스크 합성은 레이어 크기 버퍼에 기본값과 마스크 값을 놓는다", () => {
    const layer = clipLayer({
      index: 0,
      kind: "raster",
      extent: { x: 10, y: 10, width: 4, height: 4 },
      mask: { extent: { x: 11, y: 11, width: 2, height: 2 }, defaultValue: 200, values: new Uint8Array([0, 255, 255, 0]), storedBlocks: 1, enabled: true },
    });
    const composed = composeClipLayerMaskRgba(layer, {
      extent: { x: 11, y: 11, width: 2, height: 2 },
      data: new Uint8Array([0, 255, 255, 0]),
    });
    expect(composed?.width).toBe(4);
    expect(composed?.height).toBe(4);
    // (0,0)은 마스크 바깥이라 기본값 200, (1,1)은 마스크 값 0이다.
    expect(composed?.data[3]).toBe(200);
    expect(composed?.data[(1 * 4 + 1) * 4 + 3]).toBe(0);
    expect(composed?.data[(1 * 4 + 2) * 4 + 3]).toBe(255);
  });
});
