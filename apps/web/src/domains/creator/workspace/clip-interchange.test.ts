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
import type { DrawEl } from "../studio-element-model";
import type { StudioClipConvertResult } from "./clip-convert";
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
    expect(result.codecWarnings).toEqual(["해상도가 없어 72dpi로 읽었어요."]);
    // 코덱이 해석하지 않기로 한 것(레이어 효과)은 변환기가 따로 알리므로 빠진다.
    expect(result.codecUnsupported).toEqual(["종류를 알 수 없는 레이어예요."]);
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
    const converted: Pick<StudioClipConvertResult, "paper" | "elements" | "skipped" | "summary"> = {
      paper: null,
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
    const converted = { paper: null, elements: [], skipped, summary: { layers: 1, converted: 0, skipped: 8, raster: 0, vector: 0, text: 0, adjustment: 0, fill: 0, frame: 0 } };
    const { constraints } = createStudioClipImportLossPreview("작업.clip", { ...stubDocument([]), warnings: [], unsupported: [] }, converted, { canvasWidth: 100, maxEmbeddedBytes: 1024 });
    expect(constraints!.slice(0, 3).map(({ category, severity, message }) => [category, severity, message])).toEqual([
      ["editability", "warning", "획을 잘랐어요. · 선 1, 선 2, 선 3 등 4개"],
      ["editability", "warning", "마스크를 나눴어요. · 바탕"],
      ["editability", "warning", "묶었어요. · 가, 나, 다"],
    ]);
  });

  it("포함 예산을 넘으면 blocking 제약을 넣는다", () => {
    const document = stubDocument([rasterLayer(0)]);
    const converted: Pick<StudioClipConvertResult, "paper" | "elements" | "skipped" | "summary"> = {
      paper: null,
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
    paper, elements, skipped: [],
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
  const converted = { paper: null, elements: [{ id: "image", type: "image", src: "x", x: 0, y: 0, width: 4, height: 4, rotation: 0 } as never], skipped: [{ layerName: "pen", kind: "벡터", reason: CLIP_STROKE_NOTE.painted }], summary: { layers: 1, converted: 1, skipped: 1, raster: 0, vector: 1, text: 0, adjustment: 0, fill: 0, frame: 0 } };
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
