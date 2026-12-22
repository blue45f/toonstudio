/**
 * `.clip` 가져오기 진입점 테스트. 코덱·인코더를 스텁으로 바꿔 픽셀 싱크 수집,
 * 변환 연결, 손실 미리보기 구성을 고정한다. 실제 .clip 파일 검증은 Mac 수동 단계다.
 */
import { describe, expect, it } from "vitest";
import type {
  ClipDocumentImportResult,
  ClipLayer,
  ClipPixelDelivery,
} from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import {
  createStudioClipImportLossPreview,
  importStudioClipBytes,
} from "./clip-interchange";
import type { StudioClipConvertResult } from "./clip-convert";

function rasterLayer(index: number): ClipLayer {
  return {
    index,
    id: index + 1,
    parentIndex: null,
    depth: 0,
    kind: "raster",
    layerType: 0,
    name: `래스터 ${index + 1}`,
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
    extent: { x: 0, y: 0, width: 4, height: 4 },
    colorMode: "color",
    initialPixel: [0, 0, 0, 0],
    pixels: null,
    storedBlocks: 1,
    mask: null,
    text: null,
    vector: null,
    effectsAttached: false,
    effects: null,
    adjustment: null,
    gradient: null,
  };
}

function stubDocument(layers: readonly ClipLayer[]): ClipDocumentImportResult {
  return {
    format: "clip-document",
    specProfile: "clip-secondary-spec",
    canvas: {
      id: 1,
      unit: "px",
      unitCode: 0,
      widthValue: 100,
      heightValue: 80,
      resolution: 72,
      width: 100,
      height: 80,
      sizeSource: "pixel-unit",
      rootFolderId: 1,
      defaultColorType: 0,
      channelBytes: 1,
    },
    layers,
    previewPng: null,
    warnings: [{ code: "clip-canvas-resolution-default", message: "해상도가 없어 72dpi로 읽었어요.", scope: "metadata" }],
    unsupported: [{ code: "clip-layer-effect-not-applied", message: "레이어 효과를 적용하지 않았어요.", scope: "semantic" }],
    diagnosticCounts: { warnings: { "clip-canvas-resolution-default": 1 }, unsupported: { "clip-layer-effect-not-applied": 1 } },
    source: { byteLength: 100, sha256: "00".repeat(32) },
    brushStyles: null,
    fillStyles: null,
  };
}

const stubEncoder = async (rgba: Uint8Array, width: number, height: number): Promise<string> =>
  `data:image/png;base64,STUB-${width}x${height}-${rgba.length}`;

describe("importStudioClipBytes", () => {
  it("pixelSink으로 받은 픽셀을 이미지 요소로 바꾸고 손실 미리보기를 함께 돌려준다", async () => {
    const document = stubDocument([rasterLayer(0)]);
    const deliveries: ClipPixelDelivery[] = [];
    const result = await importStudioClipBytes(new Uint8Array([1, 2, 3]), "작업.clip", {
      canvasWidth: 100,
      createId: () => "id-1",
      maxEmbeddedBytes: 128 * 1024 * 1024,
      originalFile: { name: "작업.clip" } as File,
      encodeRgba: stubEncoder,
      readClipDocument: async (_bytes, options) => {
        const delivery: ClipPixelDelivery = {
          index: 0,
          id: 1,
          target: "pixels",
          extent: { x: 0, y: 0, width: 4, height: 4 },
          data: new Uint8Array(4 * 4 * 4).fill(200),
        };
        deliveries.push(delivery);
        await options.pixelSink(delivery);
        return document;
      },
    });
    expect(deliveries).toHaveLength(1);
    expect(result.elements).toHaveLength(1);
    expect(result.elements[0]).toMatchObject({
      type: "image",
      src: "data:image/png;base64,STUB-4x4-64",
      width: 4,
      height: 4,
    });
    expect(result.fileName).toBe("작업.clip");
    expect(result.sourceWidth).toBe(100);
    expect(result.summary).toMatchObject({ layers: 1, raster: 1 });
    expect(result.lossPreview.format).toBe("clip");
    expect(result.lossPreview.fileName).toBe("작업.clip");
    expect(result.codecWarnings).toEqual(["해상도가 없어 72dpi로 읽었어요."]);
    expect(result.codecUnsupported).toEqual(["레이어 효과를 적용하지 않았어요."]);
  });

  it("코덱 오류를 가져오기 오류로 바꿔 던진다", async () => {
    await expect(importStudioClipBytes(new Uint8Array([1]), "손상.clip", {
      canvasWidth: 100,
      createId: () => "id-1",
      maxEmbeddedBytes: 128 * 1024 * 1024,
      originalFile: { name: "손상.clip" } as File,
      encodeRgba: stubEncoder,
      readClipDocument: async () => {
        throw new Error("CSFCHUNK가 아니에요");
      },
    })).rejects.toThrow(".clip 파일을 읽지 못했어요");
  });
});

describe("createStudioClipImportLossPreview", () => {
  it("코덱 진단·건너뜀·원본 미보관 안내를 손실 미리보기에 담는다", () => {
    const document = stubDocument([rasterLayer(0)]);
    const converted: Pick<StudioClipConvertResult, "elements" | "skipped" | "summary"> = {
      elements: [],
      skipped: [{ layerName: "효과 레이어", kind: "레이어 효과", reason: "테두리 효과는 적용하지 않았어요." }],
      summary: { layers: 1, converted: 0, skipped: 1, raster: 0, vector: 0, text: 0, adjustment: 0, fill: 0, frame: 0 },
    };
    const preview = createStudioClipImportLossPreview("작업.clip", document, converted, {
      canvasWidth: 100,
      maxEmbeddedBytes: 128 * 1024 * 1024,
    });
    expect(preview.format).toBe("clip");
    expect(preview.source.layerCount).toBe(1);
    const messages = (preview.constraints ?? []).map((constraint) => constraint.message);
    expect(messages).toEqual(expect.arrayContaining([
      expect.stringContaining("해상도가 없어 72dpi로 읽었어요"),
      expect.stringContaining("레이어 효과를 적용하지 않았어요"),
      expect.stringContaining("효과 레이어: 테두리 효과는 적용하지 않았어요"),
      expect.stringContaining("원본 .clip 파일은 프로젝트에 보관되지 않아요"),
    ]));
  });

  it("포함 예산을 넘으면 blocking 제약을 넣는다", () => {
    const document = stubDocument([rasterLayer(0)]);
    const converted: Pick<StudioClipConvertResult, "elements" | "skipped" | "summary"> = {
      elements: [{ id: "id-1", type: "image", src: "x".repeat(100), x: 0, y: 0, width: 4, height: 4, rotation: 0 } as never],
      skipped: [],
      summary: { layers: 1, converted: 1, skipped: 0, raster: 1, vector: 0, text: 0, adjustment: 0, fill: 0, frame: 0 },
    };
    const preview = createStudioClipImportLossPreview("작업.clip", document, converted, {
      canvasWidth: 100,
      maxEmbeddedBytes: 10,
    });
    expect(preview.constraints?.some((constraint) => constraint.gate === "blocking")).toBe(true);
  });
});
