/**
 * `.clip` 가져오기 진입점 테스트. 코덱·인코더를 스텁으로 바꿔 픽셀 싱크 수집,
 * 변환 연결, 손실 미리보기 구성을 고정한다. 실제 .clip 파일 검증은 Mac 수동 단계다.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  ClipDocumentImportResult,
  ClipLayer,
  ClipPixelDelivery,
} from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import { buildClipDocument } from "../../../../../../tests/corpus/formats/chunked-sqlite-document-fixtures";
import { printFrameDocument } from "../../../../../../tests/corpus/formats/chunked-sqlite-print-frame-fixtures";
import { rulerDocument } from "../../../../../../tests/corpus/formats/chunked-sqlite-ruler-fixtures";
import {
  clipPictureShare,
  createStudioClipImportLossPreview,
  encodeClipRgbaToDataUrl,
  importStudioClipBytes,
  importStudioClipToFit,
  type StudioClipImportOptions,
  type StudioClipImportResult,
} from "./clip-interchange";
import type { DrawEl } from "../studio-element-model";
import type { StudioClipConvertResult } from "./clip-convert";
import { CLIP_PRINT_FRAME_NOTICE } from "./clip-print-frame-convert";
import { CLIP_RULER_NOTICE, CLIP_RULER_SKIP_REASON } from "./clip-ruler-convert";
import { CLIP_STROKE_NOTE } from "./clip-stroke-paint";
import { summarizeStudioInterchangeLoss } from "./interchange-loss-preview";
import { clipDocument, clipLayer, stubEncoder } from "./clip-convert-test-kit";

const rasterLayer = (index: number): ClipLayer =>
  clipLayer({ index, kind: "raster", name: `래스터 ${index + 1}`, extent: { x: 0, y: 0, width: 4, height: 4 }, colorMode: "color", initialPixel: [0, 0, 0, 0], storedBlocks: 1 });

function stubDocument(layers: readonly ClipLayer[]): ClipDocumentImportResult {
  const document = clipDocument(layers);
  return {
    ...document,
    canvas: { ...document.canvas, widthValue: 100, heightValue: 80, width: 100, height: 80 },
    warnings: [{ code: "clip-canvas-resolution-default", message: "해상도가 없어 72dpi로 읽었어요.", scope: "metadata" }],
    unsupported: [
      { code: "clip-layer-effect-not-applied", message: "레이어 효과를 적용하지 않았어요.", scope: "semantic" },
      { code: "clip-layer-kind-unknown", message: "종류를 알 수 없는 레이어예요.", scope: "semantic" },
    ],
  };
}

describe("importStudioClipBytes", () => {
  it("pixelSink으로 받은 픽셀을 이미지 요소로 바꾸고 손실 미리보기를 함께 돌려준다", async () => {
    const document = stubDocument([rasterLayer(0), clipLayer({ index: 1, kind: "paper" })]);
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
    expect(result.paper).toEqual({ color: "#ffffff", element: null });
    expect(result.summary).toMatchObject({ layers: 2, raster: 1 });
    expect(result.lossPreview.format).toBe("clip");
    expect(result.lossPreview.fileName).toBe("작업.clip");
    // 코덱이 해석하지 않기로 한 것(레이어 효과)은 변환기가 따로 알리므로 빠진다.
    expect(result.codecNotices).toEqual([
      { code: "clip-canvas-resolution-default", message: "해상도가 없어 72dpi로 읽었어요.", count: 1, isUnsupported: false },
      { code: "clip-layer-kind-unknown", message: "종류를 알 수 없는 레이어예요.", count: 1, isUnsupported: true },
    ]);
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

describe("그림 줄이기", () => {
  it("페이지에 두는 화소 수를 넘는 그림만 줄이고, 조금 넘는 것은 그대로 둔다", () => {
    expect(clipPictureShare(0.125, 2)).toBe(0.25);
    expect(clipPictureShare(0.125, 1)).toBe(0.125);
    expect([0.35, 0.34].map((pixel) => clipPictureShare(pixel, 2))).toEqual([1, 0.68]);
    expect([clipPictureShare(3, 2), clipPictureShare(0, 2), clipPictureShare(0.1, undefined), clipPictureShare(undefined, 2)]).toEqual([1, 1, 1, 1]);
  });

  it("원본의 화소를 담은 그림에만 비율을 넘기고, 줄였는지 알린다", async () => {
    const shares = async (maxPictureDensity: number | undefined): Promise<readonly [readonly number[], boolean, number]> => {
      const seen: number[] = [];
      const base = stubDocument([rasterLayer(0)]);
      const result = await importStudioClipBytes(new Uint8Array([1]), "작업.clip", {
        canvasWidth: 100, createId: () => "id-1", maxEmbeddedBytes: 1024, originalFile: { name: "작업.clip" } as File,
        ...(maxPictureDensity === undefined ? {} : { maxPictureDensity }),
        encodeRgba: async (_rgba, _width, _height, share) => { seen.push(share); return "data:"; },
        readClipDocument: async (_bytes, options) => {
          await options.pixelSink({ index: 0, id: 1, target: "pixels", extent: { x: 0, y: 0, width: 4, height: 4 }, data: new Uint8Array(64).fill(200) });
          return { ...base, canvas: { ...base.canvas, width: 1000, height: 800 } };
        },
      });
      return [seen, result.hasReducedPictures, result.lossPreview.constraints!.filter(({ category }) => category === "resolution").length];
    };
    expect(await shares(undefined)).toEqual([[1], false, 0]);
    expect(await shares(2)).toEqual([[0.2], true, 1]);
    expect(await shares(8)).toEqual([[1], false, 0]);
  });

  it("그림이 이 기기의 한도를 넘으면 들어갈 때까지 줄여서 다시 바꾼다", async () => {
    // 원본은 페이지 1px에 10화소다. 그림은 줄인 비율만큼 작아진다.
    const fit = async (maxEmbeddedBytes: number) => {
      const shares: number[] = [];
      const base = stubDocument([rasterLayer(0)]);
      const { elements, hasReducedPictures, lossPreview } = await importStudioClipToFit({ name: "작업.clip", arrayBuffer: async () => new ArrayBuffer(1) } as File, {
        canvasWidth: 100, createId: () => "id-1", maxEmbeddedBytes,
        encodeRgba: async (_rgba, _width, _height, share) => { shares.push(Math.round(share * 100) / 100); return "x".repeat(Math.round(share * 1000)); },
        readClipDocument: async (_bytes, options) => {
          await options.pixelSink({ index: 0, id: 1, target: "pixels", extent: { x: 0, y: 0, width: 4, height: 4 }, data: new Uint8Array(64).fill(200) });
          return { ...base, canvas: { ...base.canvas, width: 1000, height: 800 } };
        },
      });
      const about = lossPreview.constraints!.filter(({ category, gate }) => category === "resolution" || gate === "blocking").map(({ severity, gate, message }) => [severity ?? gate, message]);
      return { shares, hasReducedPictures, about, elements: elements.length };
    };
    expect(await fit(1000)).toEqual({ shares: [1], hasReducedPictures: false, about: [], elements: 1 });
    expect(await fit(999)).toEqual({ shares: [1, 0.2], hasReducedPictures: true, about: [["warning", "원본 크기로는 이 기기의 포함 한도를 넘어서 큰 그림을 페이지 크기의 2배로 줄였어요."]], elements: 1 });
    expect((await fit(150)).shares).toEqual([1, 0.2, 0.15]);
    expect((await fit(100)).shares).toEqual([1, 0.2, 0.15, 0.1]);
    expect(await fit(99)).toMatchObject({ shares: [1, 0.2, 0.15, 0.1], about: [["warning", expect.stringContaining("큰 그림을 페이지 크기로 줄였어요.")], ["blocking", expect.stringContaining("검증된 이미지")]] });
  });

  describe("encodeClipRgbaToDataUrl", () => {
    afterEach(() => { vi.unstubAllGlobals(); });

    interface FakeCanvas { width: number; height: number; readonly drawn: unknown[][]; readonly smoothing: { quality: string } }
    /** 이보다 넓은 캔버스는 그리는 문맥을 주지 않는다. */
    const MAX_FAKE_SIDE = 1000;
    function fakeCanvases(): FakeCanvas[] {
      const made: FakeCanvas[] = [];
      vi.stubGlobal("ImageData", class { constructor(readonly data: Uint8ClampedArray, readonly width: number, readonly height: number) {} });
      vi.stubGlobal("document", {
        createElement: (tag: string) => {
          if (tag !== "canvas") throw new Error(`알 수 없는 요소 ${tag}`);
          const canvas: FakeCanvas & Record<string, unknown> = {
            width: 0, height: 0, drawn: [], smoothing: { quality: "low" },
            getContext: (kind: string) => kind !== "2d" || canvas.width > MAX_FAKE_SIDE ? null : ({
              putImageData: (image: { readonly width: number }) => { canvas.drawn.push(["put", image.width]); },
              drawImage: (source: FakeCanvas, ...box: number[]) => { canvas.drawn.push(["draw", source.width, ...box]); },
              set imageSmoothingQuality(value: string) { canvas.smoothing.quality = value; },
            }),
            toDataURL: () => `data:${canvas.width}x${canvas.height}`,
          };
          made.push(canvas);
          return canvas;
        },
      });
      return made;
    }

    it("그대로 담거나, 비율만큼 줄여 담고 큰 캔버스를 비운다", async () => {
      const made = fakeCanvases();
      const rgba = new Uint8Array(10 * 6 * 4);
      expect(await encodeClipRgbaToDataUrl(rgba, 10, 6)).toBe("data:10x6");
      expect(made).toHaveLength(1);
      expect(await encodeClipRgbaToDataUrl(rgba, 10, 6, undefined, 0.25)).toBe("data:3x2");
      expect(made[2]).toMatchObject({ drawn: [["draw", 10, 0, 0, 3, 2]], smoothing: { quality: "high" } });
      expect(made[1]).toMatchObject({ width: 0, height: 0, drawn: [["put", 10]] });
      expect(await encodeClipRgbaToDataUrl(rgba, 10, 6, undefined, 0.01)).toBe("data:1x1");
      await expect(encodeClipRgbaToDataUrl(new Uint8Array(1001 * 4), 1001, 1)).rejects.toMatchObject({ code: "decode", message: "캔버스 2D 컨텍스트를 만들지 못했어요." });
    });

    it("따로 정하지 않으면 캔버스로 줄여서 담는다", async () => {
      fakeCanvases();
      const base = stubDocument([rasterLayer(0)]);
      const { elements } = await importStudioClipBytes(new Uint8Array([1]), "작업.clip", {
        canvasWidth: 100, createId: () => "id-1", maxEmbeddedBytes: 1024, originalFile: { name: "작업.clip" } as File, maxPictureDensity: 5,
        readClipDocument: async (_bytes, options) => {
          await options.pixelSink({ index: 0, id: 1, target: "pixels", extent: { x: 0, y: 0, width: 40, height: 20 }, data: new Uint8Array(3200).fill(200) });
          return { ...base, canvas: { ...base.canvas, width: 1000, height: 800 } };
        },
      });
      expect(elements).toMatchObject([{ type: "image", src: "data:20x10", width: 4, height: 2 }]);
    });
  });
});

describe("createStudioClipImportLossPreview", () => {
  it("코덱 진단·건너뜀·원본 미보관 안내를 손실 미리보기에 담는다", () => {
    const document = stubDocument([rasterLayer(0)]);
    const converted: Pick<StudioClipImportResult, "paper" | "drawingAssist" | "printFrames" | "elements" | "skipped" | "summary"> = {
      paper: null, drawingAssist: null, printFrames: null,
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
      expect.stringContaining("종류를 알 수 없는 레이어예요"),
      "테두리 효과는 적용하지 않았어요. · 효과 레이어",
      expect.stringContaining("원본 .clip 파일은 프로젝트에 보관되지 않아요"),
    ]));
    expect(messages.join("\n")).not.toContain("레이어 효과를 적용하지 않았어요");
  });

  it("까닭이 같은 손실은 한 줄로 묶고 레이어 이름을 셋까지 적는다", () => {
    const entry = (layerName: string, reason: string) => ({ layerName, kind: "벡터", reason });
    const skipped = [...["선 1", "선 2", "선 3", "선 4"].map((name) => entry(name, "획을 잘랐어요.")), entry("바탕", "마스크를 나눴어요."), ...["가", "나", "다"].map((name) => entry(name, "묶었어요."))];
    const converted = { paper: null, drawingAssist: null, printFrames: null, elements: [], skipped, summary: { layers: 1, converted: 0, skipped: 8, raster: 0, vector: 0, text: 0, adjustment: 0, fill: 0, frame: 0 } };
    const { constraints } = createStudioClipImportLossPreview("작업.clip", { ...stubDocument([]), warnings: [], unsupported: [] }, converted, { canvasWidth: 100, maxEmbeddedBytes: 1024 });
    expect(constraints!.slice(0, 3).map(({ category, severity, message }) => [category, severity, message])).toEqual([
      ["editability", "warning", "획을 잘랐어요. · 선 1, 선 2, 선 3 등 4개"],
      ["editability", "warning", "마스크를 나눴어요. · 바탕"],
      ["editability", "warning", "묶었어요. · 가, 나, 다"],
    ]);
  });

  it("같은 코드의 진단은 처음 글과 건수로 묶는다", () => {
    const base = stubDocument([rasterLayer(0)]);
    const [warning] = base.warnings;
    const document = { ...base, warnings: [warning!, { ...warning!, message: "둘째 글" }, { ...warning!, message: "셋째 글" }] };
    const converted = { paper: null, drawingAssist: null, printFrames: null, elements: [], skipped: [], summary: { layers: 1, converted: 0, skipped: 0, raster: 0, vector: 0, text: 0, adjustment: 0, fill: 0, frame: 0 } };
    const { constraints } = createStudioClipImportLossPreview("작업.clip", document, converted, { canvasWidth: 100, maxEmbeddedBytes: 1024 });
    expect(constraints?.slice(0, 2).map(({ message, severity }) => [severity, message])).toEqual([
      ["notice", "해상도가 없어 72dpi로 읽었어요. · 같은 유형 3건"],
      ["warning", "종류를 알 수 없는 레이어예요."],
    ]);
  });

  it("포함 예산을 넘으면 blocking 제약을 넣는다", () => {
    const document = stubDocument([rasterLayer(0)]);
    const converted: Pick<StudioClipImportResult, "paper" | "drawingAssist" | "printFrames" | "elements" | "skipped" | "summary"> = {
      paper: null, drawingAssist: null, printFrames: null,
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

/** 획 `count`개를 옮긴 원고의 손실 미리보기. */
function previewOf(count: number, paper: StudioClipConvertResult["paper"] = null) {
  const elements = Array.from({ length: count }, (_, index) => ({
    id: `clip-${index}`, type: "draw" as const, points: [0, 0, 10, 10],
    stroke: "#000000", strokeWidth: 2, hidden: index % 2 === 0,
  }));
  return createStudioClipImportLossPreview("작업.clip", stubDocument([rasterLayer(0)]), {
    paper, drawingAssist: null, printFrames: null, elements, skipped: [],
    summary: { layers: 1, converted: count, skipped: 0, raster: 0, vector: 1, text: 0, adjustment: 0, fill: 0, frame: 0 },
  }, { canvasWidth: 100, maxEmbeddedBytes: 128 * 1024 * 1024 });
}
const PAPER_ELEMENT: DrawEl = { id: "paper", type: "draw", kind: "rect", points: [0, 0, 100, 80], fill: "#faf0dc", stroke: "transparent", strokeWidth: 1 };

describe("CLIP 용지 미리보기", () => {
  const notesOf = (paper: StudioClipConvertResult["paper"]): readonly string[] => (previewOf(1, paper).constraints ?? []).map(({ message }) => message).filter((message) => message.includes("용지"));

  it("색이 있거나 사각형으로도 놓는 용지만 알린다", () => {
    expect(notesOf(null)).toEqual([]);
    expect(notesOf({ color: "#ffffff", element: null })).toEqual([]);
    expect(notesOf({ color: "#faf0dc", element: null })).toEqual([expect.stringMatching(/^용지의 색은 페이지 배경으로 옮겨요\..*지금 페이지에 얹을 때는 용지를 가져오지 않아요\.$/u)]);
    expect(notesOf({ color: "#ffffff", element: PAPER_ELEMENT })).toEqual([expect.stringMatching(/잠긴 사각형을 맨 아래에 놓아요\..*지금 페이지에 얹을 때는/u)]);
  });

  it("용지의 사각형도 요소 수에 넣는다", () => {
    const preview = previewOf(10_000, { color: "#ffffff", element: PAPER_ELEMENT });
    expect(preview.result.layerCount).toBe(10_001);
    expect(preview.constraints?.find(({ gate }) => gate === "blocking")?.message).toContain("10,001개");
    expect(summarizeStudioInterchangeLoss(previewOf(10_000, { color: "#ffffff", element: null })).canConfirm).toBe(true);
  });
});

/** 앱이 쓰는 sqlite-wasm으로 `source`를 읽어 바꾼다. */
async function importWithAppSqlite(source: Uint8Array, canvasWidth: number): Promise<StudioClipImportResult> {
  const { default: loadSqlite } = await import("@sqlite.org/sqlite-wasm");
  return importStudioClipBytes(source, "원고.clip", {
    canvasWidth, createId: () => "id", maxEmbeddedBytes: 1024, encodeRgba: stubEncoder, originalFile: { name: "원고.clip" } as File,
    loadSqlite: loadSqlite as unknown as NonNullable<StudioClipImportOptions["loadSqlite"]>,
  });
}

describe("CLIP 자", () => {
  // 옮기는 자(방사선)와 옮기지 않는 자(대칭)가 한 레이어에 있다.
  const bytes = buildClipDocument(rulerDocument([{ manager: 1, range: 0, visibility: 5 }], {
    SpecialRulerManager: [{ MainId: 1, FirstEmit: 1, FirstSymmetry: 1 }],
    RulerEmit: [{ MainId: 1, NextIndex: 0, Snap: 1, CenterX: 5, CenterY: 6 }],
    RulerSymmetry: [{ MainId: 1, NextIndex: 0, Snap: 1, CenterX: 5, CenterY: 6, Rotate: 90, LineNumber: 2, LineSymmetry: 1 }],
  })).bytes;

  it("앱이 쓰는 sqlite-wasm으로 실제 문서의 자를 읽어 새 페이지의 자로 넘기고, 켜는 곳과 빠지는 때를 알린다", async () => {
    const { drawingAssist, skipped, lossPreview } = await importWithAppSqlite(bytes, 1080);
    expect(drawingAssist?.advanced).toMatchObject({ rulers: [{ type: "radial", name: "자 1", centerX: 5, centerY: 6, visible: false }], activeSnapRulerId: null });
    expect(skipped.filter(({ kind }) => kind === "자")).toEqual([{ layerName: "자 1", kind: "자", reason: CLIP_RULER_SKIP_REASON.symmetry }]);
    const messages = lossPreview.constraints!.map(({ severity, message }) => [severity, message]);
    expect(messages).toContainEqual(["notice", `${CLIP_RULER_NOTICE} 지금 페이지에 얹을 때는 자를 가져오지 않아요.`]);
    expect(messages).toContainEqual(["warning", `${CLIP_RULER_SKIP_REASON.symmetry} · 자 1`]);
  });

  it("자가 없는 문서에서는 아무 말도 하지 않는다", async () => {
    const { drawingAssist, lossPreview } = await importWithAppSqlite(buildClipDocument(rulerDocument([{ manager: 0 }], {})).bytes, 1080);
    expect(drawingAssist).toBeNull();
    expect(lossPreview.constraints!.filter(({ message }) => message.includes("CSP의 자"))).toEqual([]);
  });
});

describe("CLIP 재단 안내선", () => {
  const cropFrame = { CropFrameOptionFlag: 2, CropFrameShow: 1, CropFrameWidth: 800, CropFrameHeight: 1200, CropFrameDitch: 30, CropFrameInnerWidth: 700, CropFrameInnerHeight: 1100 };
  const importFrames = (change: object, canvasWidth = 500) =>
    importWithAppSqlite(buildClipDocument(printFrameDocument({ ...cropFrame, ...change }, { width: 1000, height: 1500 })).bytes, canvasWidth);
  const notesOf = ({ lossPreview }: StudioClipImportResult) => lossPreview.constraints!.filter(({ message }) => message.includes("재단")).map(({ severity, message }) => [severity, message]);

  it("새 페이지의 폭에 맞춰 옮기고, 숨기는 곳과 빠지는 때를 알린다", async () => {
    const result = await importFrames({});
    expect(result.printFrames).toEqual([{ trim: { x: 50, y: 75, width: 400, height: 600 }, bleed: 15, inner: { x: 75, y: 100, width: 350, height: 550 } }]);
    expect(notesOf(result)).toEqual([["notice", `${CLIP_PRINT_FRAME_NOTICE} 지금 페이지에 얹을 때는 가져오지 않아요.`]]);
  });

  it("책등에서 맞붙인 펼침면은 두 쪽의 재단선이 책등에서 만난다", async () => {
    const joined = { ...cropFrame, CropFrameOptionFlag: 0x11 };
    const { printFrames } = await importWithAppSqlite(buildClipDocument(printFrameDocument(joined, { width: 2000, height: 1500 })).bytes, 1000);
    const page = (x: number) => ({ trim: { x, y: 75, width: 400, height: 600 }, bleed: 15, inner: { x: x + 25, y: 100, width: 350, height: 550 } });
    expect(printFrames).toEqual([page(100), page(500)]);
  });

  it("설정이 없거나 보이지 않으면 아무 말도 하지 않고, 손상됐으면 재단선을 뺀다고 알린다", async () => {
    for (const change of [{ CropFrameShow: 0 }, { CropFrameOptionFlag: null }]) {
      const result = await importFrames(change);
      expect([result.printFrames, notesOf(result)]).toEqual([null, []]);
    }
    const broken = await importFrames({ CropFrameWidth: -800 });
    expect(broken.printFrames).toBeNull();
    expect(notesOf(broken)).toEqual([["warning", "재단 설정의 크기나 자리가 범위를 벗어나 재단선을 읽지 않았다"]]);
  });
});

describe("CLIP 요소 수 미리보기", () => {
  it.each([9_999, 10_000, 10_001, 13_821])("%i개 요소의 저장 가능 여부를 확인 전에 표시한다", (count) => {
    const preview = previewOf(count);
    expect(preview.result.layerCount).toBe(count);
    expect(summarizeStudioInterchangeLoss(preview).canConfirm).toBe(count <= 10_000);
    expect(preview.constraints?.some((constraint) => constraint.gate === "blocking")).toBe(count > 10_000);
  });
});


it("래스터화한 CLIP 획의 편집 제한과 원본 미보관을 접힌 미리보기에도 정확히 알린다", () => {
  const doc = stubDocument([rasterLayer(0)]);
  const converted = { paper: null, drawingAssist: null, printFrames: null, elements: [{ id: "image", type: "image", src: "x", x: 0, y: 0, width: 4, height: 4, rotation: 0 } as never], skipped: [{ layerName: "pen", kind: "벡터", reason: CLIP_STROKE_NOTE.painted }], summary: { layers: 1, converted: 1, skipped: 1, raster: 0, vector: 1, text: 0, adjustment: 0, fill: 0, frame: 0 } };
  const input = createStudioClipImportLossPreview("sample.clip", doc, converted, { canvasWidth: 100, maxEmbeddedBytes: 1000 });
  const summary = summarizeStudioInterchangeLoss(input);
  const editability = summary.findings.find(({ category }) => category === "editability");
  expect(editability).toMatchObject({ severity: "warning", summary: "레이어 구조로 가져오지만 일부 획은 이미지로 바뀌어 개별 편집할 수 없어요." });
  expect(editability?.notes).toContain(`${CLIP_STROKE_NOTE.painted} · pen`);
  expect(summary.findings.find(({ category }) => category === "proxy")?.detail).toContain("원본 .clip 파일은 프로젝트에 저장되지 않아요.");
  const plain = summarizeStudioInterchangeLoss(createStudioClipImportLossPreview("plain.clip", doc, { ...converted, skipped: [] }, { canvasWidth: 100, maxEmbeddedBytes: 1000 }));
  expect(plain.findings.find(({ category }) => category === "editability")?.summary).toBe("레이어 구조 편집 범위를 유지해요.");
  const ora = summarizeStudioInterchangeLoss({ ...input, format: "ora", constraints: [] });
  expect(ora.findings.find(({ category }) => category === "editability")?.summary).toBe("레이어 구조 편집 범위를 유지해요.");
  expect(ora.findings.find(({ category }) => category === "proxy")?.detail).toBe("가져온 결과가 원본 데이터를 그대로 써요.");
});
