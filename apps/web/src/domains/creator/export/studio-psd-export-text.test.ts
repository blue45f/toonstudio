// @vitest-environment jsdom

import { initializeCanvas, readPsd } from "ag-psd";
import { describe, expect, it, vi } from "vitest";

import { applyImageFilters, buildImageFilters, registerStudioKonvaFilters, type KonvaLike } from "../render/studio-konva-filters";

import { parseDialogueRubyExportXmp } from "../lettering/studio-dialogue-ruby-export";
import { GALLERY_CURATOR, POTTERY_MENTOR, STAR_ATLAS_KEEPER, type AttributedStageModel } from "../contracts/studio-bg3d-attributed-props";
import { stageModelCreditLine } from "../contracts/studio-stage-render-credit";
import { embedProvenanceMetadata, readEmbeddedProvenance } from "./studio-export-provenance-embed";

import {
  exportPagePsd,
  planPsdEditableTextDescriptor,
  preflightPsdExport,
  PSD_EXPORT_MAX_DIMENSION_PX,
  type PsdExportEl,
  type PsdImageElLike,
  type PsdTextElLike,
} from "./studio-psd-export";

import type Konva from "konva";

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface FakeNodeSpec {
  id: string;
  documentRect: Rect;
  viewRect?: Rect;
  /** 노드에 걸린 불투명도. 화면에서는 요소의 값이다. */
  opacity?: number;
  canvas?: HTMLCanvasElement;
  maskCanvas?: HTMLCanvasElement;
}

function pixelCanvas(width: number, height: number, rgba = [32, 64, 96, 255]): HTMLCanvasElement {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let offset = 0; offset < data.length; offset += 4) {
    data[offset] = rgba[0] ?? 0;
    data[offset + 1] = rgba[1] ?? 0;
    data[offset + 2] = rgba[2] ?? 0;
    data[offset + 3] = rgba[3] ?? 255;
  }
  return {
    width,
    height,
    getContext: () => ({
      getImageData: () => ({ width, height, data }),
    }),
  } as unknown as HTMLCanvasElement;
}

function fakeStage(specs: readonly FakeNodeSpec[]): {
  stage: Konva.Stage;
  toCanvasById: ReadonlyMap<string, ReturnType<typeof vi.fn>>;
} {
  const toCanvasById = new Map<string, ReturnType<typeof vi.fn>>();
  const nodes = specs.map((spec) => {
    const toCanvas = vi.fn(() => spec.canvas ?? pixelCanvas(spec.documentRect.width, spec.documentRect.height));
    toCanvasById.set(spec.id, toCanvas);
    return {
      getAttr: (name: string) => name === "studioElementId" ? spec.id : undefined,
      getClassName: () => "Text",
      globalCompositeOperation: () => "source-over",
      opacity: () => spec.opacity ?? 1,
      getClientRect: (options?: { relativeTo?: unknown }) =>
        options?.relativeTo ? spec.documentRect : (spec.viewRect ?? spec.documentRect),
      toCanvas,
      ...(spec.maskCanvas ? { getParent: () => ({
        getAttr: (name: string) => name === "studioLayerMaskOwnerId" ? spec.id : undefined,
        getClassName: () => "Group",
        globalCompositeOperation: () => "source-over",
        opacity: () => 1,
        getClientRect: () => spec.documentRect,
        getParent: () => null,
        toCanvas: () => spec.maskCanvas,
      }) } : {}),
    };
  });
  const stage = {
    findOne: (predicate: (node: (typeof nodes)[number]) => boolean) => nodes.find(predicate),
  } as unknown as Konva.Stage;
  return { stage, toCanvasById };
}

function textEl(
  id: string,
  overrides: Partial<PsdTextElLike> = {},
): PsdTextElLike {
  return {
    id,
    type: "text",
    text: "Hello 안녕",
    x: 20,
    y: 30,
    width: 220,
    fontSize: 32,
    fill: "#123456",
    rotation: 0,
    font: "Arial, sans-serif",
    align: "left",
    fontStyle: "normal",
    ...overrides,
  };
}

async function parseResult(result: Awaited<ReturnType<typeof exportPagePsd>>) {
  return readPsd(new Uint8Array(await result.blob.arrayBuffer()), {
    skipLayerImageData: true,
    skipCompositeImageData: true,
    skipThumbnail: true,
  });
}

function stageImage(id: string, model: AttributedStageModel): PsdImageElLike {
  return {
    id, type: "image", x: 0, y: 0, width: 8, height: 8,
    bg3dScene: {
      nodes: [{ id: "placed", kind: "model", attachmentId: "source" }],
      attachments: [{
        id: "source", source: "bundled", hash: model.sha256, byteSize: model.byteSize, name: "private-file.glb", mime: "model/gltf-binary",
        rights: { status: "licensed", commercialUse: true, attributionRequired: true,
          attribution: model.provenance.attribution, licenseName: model.provenance.license },
      }],
    },
  };
}

describe("페이지 PSD의 등록 모델 출처", () => {
  it("캡처한 원본은 한 번씩만 기록하고 누락·실패한 레이어와 파일 이름은 제외한다", async () => {
    const elements = [
      stageImage("actor", POTTERY_MENTOR), stageImage("repeat", POTTERY_MENTOR),
      stageImage("missing", STAR_ATLAS_KEEPER), stageImage("failed", GALLERY_CURATOR),
    ];
    const { stage, toCanvasById } = fakeStage(elements.filter(el => el.id !== "missing").map(el => ({
      id: el.id, documentRect: { x: 0, y: 0, width: 8, height: 8 },
    })));
    toCanvasById.get("failed")?.mockImplementation(() => { throw new Error("capture"); });
    const result = await exportPagePsd(stage, elements, 8, 8, 1);
    const parsed = await parseResult(result);
    expect(parsed.children).toHaveLength(2);
    const xmp = parsed.imageResources?.xmpMetadata ?? "";
    const xml = new DOMParser().parseFromString(xmp, "application/xml");
    expect(xml.getElementsByTagName("dc:source")[0]?.textContent).toBe(stageModelCreditLine(POTTERY_MENTOR));
    expect(xmp).not.toContain(STAR_ATLAS_KEEPER.provenance.sourceUrl);
    expect(xmp).not.toContain(GALLERY_CURATOR.provenance.sourceUrl);
    expect(xmp).not.toContain("private-file.glb");
    expect(xmp).not.toContain("dc:rights");
  });

  it("최종 출처를 심은 파일에 루비·두 원본·학습 거부를 단일 XMP로 보존한다", async () => {
    const rubySpans = [{ start: 0, end: 2, ruby: "안녕" }];
    const elements = [stageImage("mentor", POTTERY_MENTOR), stageImage("curator", GALLERY_CURATOR),
      textEl("ruby", { text: "漢字", rubySpans })];
    const { stage } = fakeStage(elements.map(el => ({ id: el.id, documentRect: { x: 0, y: 0, width: 8, height: 8 } })));
    const result = await exportPagePsd(stage, elements, 16, 16, 1);
    const before = new Uint8Array(await result.blob.arrayBuffer());
    const embedded = embedProvenanceMetadata(before, "psd", { aiContributionSource: "ai-assisted", tdmOptOut: true });
    expect(embedded.verified).toBe(true);
    expect(readEmbeddedProvenance(embedded.bytes)).toMatchObject({ aiIncluded: true, tdmOptOut: true });
    const after = readPsd(embedded.bytes, { skipLayerImageData: true, skipCompositeImageData: true });
    const xmp = after.imageResources?.xmpMetadata ?? "";
    const xml = new DOMParser().parseFromString(xmp, "application/xml");
    expect(xml.getElementsByTagName("parsererror")).toHaveLength(0);
    expect(xml.getElementsByTagName("rdf:RDF")).toHaveLength(1);
    expect(xml.getElementsByTagName("dc:source")[0]?.textContent?.split("\n")).toEqual([
      stageModelCreditLine(POTTERY_MENTOR), stageModelCreditLine(GALLERY_CURATOR),
    ]);
    expect(parseDialogueRubyExportXmp(xmp)?.records[0]?.rubySpans).toEqual(rubySpans);
    expect(after.children).toEqual((await parseResult(result)).children);
    expect(embedProvenanceMetadata(embedded.bytes, "psd").bytes).toBe(embedded.bytes);
  });
});

describe("PSD editable text one-way export", () => {
  it("자기 마스크가 적용된 픽셀을 PSD로 기록하고 원본 노드를 직접 캡처하지 않는다", async () => {
    const element: PsdExportEl = { id: "masked", type: "image", x: 0, y: 0, width: 2, height: 2, opacity: 0.5, maskSrc: "data:image/png;base64,MASK" };
    const { stage, toCanvasById } = fakeStage([{ id: "masked", documentRect: { x: 0, y: 0, width: 2, height: 2 }, maskCanvas: pixelCanvas(2, 2, [12, 34, 56, 64]) }]);
    const result = await exportPagePsd(stage, [element], 2, 2, 1, { includeBackground: false });
    initializeCanvas(() => document.createElement("canvas"), (width, height) => ({ width, height, colorSpace: "srgb", data: new Uint8ClampedArray(width * height * 4) }));
    const parsed = readPsd(await result.blob.arrayBuffer(), { useImageData: true, skipCompositeImageData: true });
    expect(parsed.children?.[0]?.opacity).toBe(1);
    expect(Array.from(parsed.children?.[0]?.imageData?.data ?? [])).toEqual(Array.from({ length: 4 }, () => [12, 34, 56, 64]).flat());
    expect(toCanvasById.get("masked")).not.toHaveBeenCalled();
    expect(result.lossManifest?.decisions).toContainEqual(expect.objectContaining({ feature: "layer-mask", disposition: "rasterized", count: 1 }));
  });

  it("마스크 캡처 경계가 없으면 가려진 픽셀을 드러내지 않고 중단한다", async () => {
    const element: PsdExportEl = { id: "masked", type: "image", x: 0, y: 0, width: 2, height: 2, maskSrc: "data:image/png;base64,MASK" };
    const { stage } = fakeStage([{ id: "masked", documentRect: { x: 0, y: 0, width: 2, height: 2 } }]);
    await expect(exportPagePsd(stage, [element], 2, 2, 1, { includeBackground: false })).rejects.toThrow("maskCaptureBoundsMissing");
  });
  it("round-trips a supported horizontal TextEl descriptor on its existing raster layer", async () => {
    const image: PsdExportEl = {
      id: "base",
      type: "image",
      x: 0,
      y: 0,
      width: 10,
      height: 10,
      name: "Base",
    };
    const text = textEl("caption", {
      name: "Caption",
      align: "center",
      blendMode: "multiply",
      clipBelow: true,
      fill: "#123456cc",
      fontStyle: "bold italic",
      letterSpacing: 1.6,
      lineHeight: 1.25,
      opacity: 0.42,
    });
    const { stage, toCanvasById } = fakeStage([
      { id: "base", documentRect: { x: 0, y: 0, width: 10, height: 10 } },
      { id: "caption", documentRect: { x: 20, y: 30, width: 220, height: 48 }, opacity: 0.42 },
    ]);

    const result = await exportPagePsd(stage, [image, text], 720, 1_080, 1, {
      includeBackground: false,
    });
    const parsed = await parseResult(result);
    const caption = parsed.children?.find((layer) => layer.name === "Caption");

    expect(result.layerCount).toBe(2);
    expect(result.skipped).toEqual([]);
    expect(result.rubyReceipts).toEqual([]);
    expect(result.lossManifest?.decisions).toEqual(expect.arrayContaining([
      expect.objectContaining({ feature: "text", disposition: "preserved", count: 1 }),
    ]));
    expect(parsed.children).toHaveLength(2);
    expect(caption).toBeDefined();
    expect(caption).toMatchObject({
      left: 20,
      top: 30,
      right: 240,
      bottom: 78,
      blendMode: "multiply",
      clipping: true,
    });
    expect(caption?.opacity).toBeCloseTo(0.42, 2);
    expect(caption?.text).toMatchObject({
      text: "Hello 안녕",
      transform: [1, 0, 0, 1, 20, 30],
      orientation: "horizontal",
      shapeType: "box",
      boxBounds: [0, 0, 220, 48],
      paragraphStyle: { justification: "center" },
      style: {
        font: { name: "ArialMT" },
        fontSize: 32,
        fauxBold: true,
        fauxItalic: true,
        leading: 40,
        tracking: 50,
      },
    });
    expect(caption?.text?.style?.fillColor).toMatchObject({
      r: expect.closeTo(18, 2),
      g: expect.closeTo(52, 2),
      b: expect.closeTo(86, 2),
      a: expect.closeTo(204, 2),
    });
    expect(toCanvasById.get("base")).toHaveBeenCalledOnce();
    expect(toCanvasById.get("caption")).toHaveBeenCalledOnce();
  });

  it.each([
    ["ArialMT", "ArialMT"],
    ["'Noto Sans KR', sans-serif", "NotoSansKR-Regular"],
    ["notosanskr-regular", "NotoSansKR-Regular"],
    ["Pretendard-Regular", "Pretendard-Regular"],
    ["constructor", null],
    ["Unknown Sans, Arial", null],
  ])("round-trips known PSD font name %s without admitting unknown fonts", async (font, postScriptName) => {
    const caption = textEl("caption", { name: "Caption", text: "수정한 대사", font });
    const { stage } = fakeStage([{ id: "caption", documentRect: { x: 20, y: 30, width: 220, height: 48 } }]);
    const result = await exportPagePsd(stage, [caption], 720, 1_080, 1, { includeBackground: false });
    const bytes = new Uint8Array(await result.blob.arrayBuffer());
    const hasTypeTag = new TextDecoder("latin1").decode(bytes).includes("8BIMTySh");
    const layer = (await parseResult(result)).children?.[0];
    expect(layer).toMatchObject({ name: "Caption", left: 20, top: 30, right: 240, bottom: 78 });
    expect(hasTypeTag).toBe(postScriptName !== null);
    if (postScriptName) {
      expect(layer?.text).toMatchObject({ text: "수정한 대사", style: { font: { name: postScriptName } } });
      expect(result.skipped).toEqual([]);
    } else {
      expect(layer?.text).toBeUndefined();
      expect(result.skipped).toHaveLength(1);
    }
  });

  it("round-trips rotation, vertical, curve, unsupported font, gradient, and effects as raster fallback", async () => {
    const elements = [
      textEl("rotation", { name: "Rotation", rotation: 12 }),
      textEl("vertical", { name: "Vertical", vertical: true }),
      textEl("curve", { name: "Curve", textPath: { shape: "arcUp" } }),
      textEl("font", { name: "Font", font: "'Uploaded Personal Font', cursive" }),
      textEl("gradient", { name: "Gradient", fillType: "gradient" }),
      textEl("effect", { name: "Effect", stroke: "#ffffff", strokeWidth: 2 }),
    ] satisfies PsdTextElLike[];
    const specs = elements.map((element, index) => ({
      id: element.id,
      documentRect: { x: 20, y: 30 + index * 50, width: 220, height: 40 },
    }));
    const { stage } = fakeStage(specs);

    const result = await exportPagePsd(stage, elements, 720, 1_080, 1, {
      includeBackground: false,
    });
    const parsed = await parseResult(result);
    const layers = new Map(parsed.children?.map((layer) => [layer.name, layer]));

    expect(result.layerCount).toBe(elements.length);
    for (const name of ["Rotation", "Vertical", "Curve", "Font", "Gradient", "Effect"]) {
      expect(layers.get(name)?.text, `${name} must stay raster-only`).toBeUndefined();
    }
    expect(result.skipped).toEqual(expect.arrayContaining([
      expect.stringMatching(/^Rotation: 회전/u),
      expect.stringMatching(/^Vertical: 세로쓰기/u),
      expect.stringMatching(/^Curve: 곡선 텍스트/u),
      expect.stringMatching(/^Font: 지원하지 않는 글꼴\(Uploaded Personal Font\)/u),
      expect.stringMatching(/^Gradient: 그라데이션 채우기/u),
      expect.stringMatching(/^Effect: 외곽선 효과/u),
    ]));
    expect(result.skipped).toHaveLength(elements.length);
    expect(result.lossManifest?.decisions).toEqual(expect.arrayContaining([
      expect.objectContaining({
        feature: "text",
        disposition: "rasterized",
        count: elements.length,
      }),
    ]));
  });

  it("preserves horizontal ruby appearance as pixels and exact source ranges in deterministic XMP", async () => {
    const rubySpans = [{ start: 0, end: 2, ruby: "안녕" }];
    const text = textEl("ruby-horizontal", {
      name: "Horizontal Ruby",
      text: "漢字",
      rubySpans,
    });
    const { stage, toCanvasById } = fakeStage([{
      id: text.id,
      documentRect: { x: 20, y: 30, width: 220, height: 48 },
      canvas: pixelCanvas(220, 48, [14, 27, 40, 255]),
    }]);
    const result = await exportPagePsd(stage, [text], 720, 1_080, 1, { includeBackground: false });
    const parsed = await parseResult(result);
    const layer = parsed.children?.[0];
    const manifest = parseDialogueRubyExportXmp(parsed.imageResources?.xmpMetadata ?? "");

    expect(layer?.text).toBeUndefined();
    expect(layer).toMatchObject({ left: 20, top: 30, right: 240, bottom: 78 });
    expect(toCanvasById.get(text.id)).toHaveBeenCalledOnce();
    expect(result.blob.size).toBeGreaterThan(220 * 48);
    expect(result.rubyReceipts).toEqual([
      expect.objectContaining({
        elementId: text.id,
        writingMode: "horizontal-tb",
        appearance: "visible-raster-layer",
        editability: "source-metadata-only",
        metadata: "document-xmp-v1",
        placementCount: 1,
        unsupported: [],
      }),
    ]);
    expect(manifest?.records).toEqual([
      expect.objectContaining({
        elementId: text.id,
        text: "漢字",
        rubySpans,
        disposition: "visible-raster-metadata-psd",
      }),
    ]);
    expect(result.skipped).toEqual([
      expect.stringContaining("화면 그대로 보이는 래스터 레이어"),
    ]);
  });

  it("retains vertical-rl ruby and detects a tate-chu-yoko base beside the annotation", async () => {
    const text = textEl("ruby-vertical", {
      name: "Vertical Ruby",
      text: "縦2026横",
      vertical: true,
      width: 120,
      rubySpans: [{ start: 1, end: 5, ruby: "にせん" }],
    });
    const { stage } = fakeStage([{
      id: text.id,
      documentRect: { x: 20, y: 30, width: 120, height: 160 },
    }]);
    const first = await exportPagePsd(stage, [text], 720, 1_080, 1, { includeBackground: false });
    const second = await exportPagePsd(stage, [text], 720, 1_080, 1, { includeBackground: false });
    const parsed = await parseResult(first);
    const manifest = parseDialogueRubyExportXmp(parsed.imageResources?.xmpMetadata ?? "");

    expect(first.rubyReceipts).toEqual(second.rubyReceipts);
    expect(first.rubyReceipts[0]).toMatchObject({
      writingMode: "vertical-rl",
      tateChuYokoBaseCount: 1,
      placementCount: 3,
      unsupported: [],
    });
    expect(manifest?.records[0]).toMatchObject({
      text: "縦2026横",
      writingMode: "vertical-rl",
      rubySpans: [{ start: 1, end: 5, ruby: "にせん" }],
    });
    expect(parsed.children?.[0]?.text).toBeUndefined();
  });

  it("keeps malformed ruby offsets in XMP and emits explicit unsupported receipts", async () => {
    const rubySpans = [
      { start: 0, end: 1, ruby: "a" },
      { start: 0, end: 4, ruby: "overlap" },
      { start: 1, end: 2, ruby: "split" },
      { start: -1, end: 9, ruby: "range" },
    ];
    const text = textEl("ruby-malformed", {
      name: "Malformed Ruby",
      text: "A😀B",
      rubySpans,
    });
    const { stage } = fakeStage([{
      id: text.id,
      documentRect: { x: 20, y: 30, width: 220, height: 48 },
    }]);
    const result = await exportPagePsd(stage, [text], 720, 1_080, 1, { includeBackground: false });
    const parsed = await parseResult(result);
    const manifest = parseDialogueRubyExportXmp(parsed.imageResources?.xmpMetadata ?? "");

    expect(result.rubyReceipts[0]?.unsupported.map((issue) => issue.code)).toEqual(expect.arrayContaining([
      "overlapping-span",
      "split-surrogate-pair",
      "out-of-range",
    ]));
    expect(manifest?.records[0]?.rubySpans).toEqual(rubySpans);
    expect(result.skipped[0]).toContain("범위 문제");
  });

  it("keeps the bounded eligibility matrix explicit for inactive effects, size, color, and panel clipping", () => {
    const supported = planPsdEditableTextDescriptor(
      textEl("flat", {
        fillType: "solid",
        shadowColor: "#000000",
        shadowOpacity: 0,
        stroke: "#ffffff",
        strokeWidth: 0,
        textPath: { shape: "none" },
      }),
      { documentX: 4, documentY: 5, documentHeight: 40, scale: 2 },
    );
    expect(supported.fallbackReasons).toEqual([]);
    expect(supported.text).toMatchObject({
      transform: [1, 0, 0, 1, 8, 10],
      right: 440,
      bottom: 80,
      style: { fontSize: 64 },
    });

    expect(planPsdEditableTextDescriptor(
      textEl("too-large", { fontSize: 700 }),
      { documentX: 0, documentY: 0, documentHeight: 40, scale: 2 },
    )).toMatchObject({
      text: null,
      fallbackReasons: [expect.stringMatching(/^지원하지 않는 글자 크기/u)],
    });
    expect(planPsdEditableTextDescriptor(
      textEl("css-color", { fill: "rgb(1, 2, 3)" }),
      { documentX: 0, documentY: 0, documentHeight: 40, scale: 1 },
    )).toMatchObject({
      text: null,
      fallbackReasons: ["지원하지 않는 단색(rgb(1, 2, 3))"],
    });
    expect(planPsdEditableTextDescriptor(
      textEl("clipped"),
      { documentX: 0, documentY: 0, documentHeight: 40, scale: 1, panelClipped: true },
    )).toMatchObject({
      text: null,
      fallbackReasons: ["패널 경계 클리핑"],
    });
  });

  it("고르게 나눈 줄은 나눈 자리에서 줄을 바꿔 적고, 나머지 글은 원문 그대로 적는다", () => {
    const line = { text: "오늘은 그냥 집에 가서 푹 쉬는 게 좋겠다", width: 300, fontSize: 28 };
    const written = (extra: Partial<PsdTextElLike>) =>
      planPsdEditableTextDescriptor(textEl("even", { ...line, ...extra }), { documentX: 0, documentY: 0, documentHeight: 80, scale: 1 }).text?.text;
    expect(written({})).toBe(line.text);
    const even = written({ dynamicText: true })!;
    expect(even.split("\n")).toEqual(["오늘은 그냥 집에 가서", "푹 쉬는 게 좋겠다"]);
    expect(written({ dynamicText: true, text: "맑은 날\n\n밤" })).toBe("맑은 날\n\n밤");
  });

  it.each([
    ["구간 서식이나 글자 이동", { rangeFormats: [{ start: 0, end: 1, fontSize: 40 }] }],
    ["구간 서식이나 글자 이동", { glyphOffsets: [{ dx: 3, dy: 0 }] }],
    ["배경 상자나 카드", { textBackgroundEnabled: true }],
    ["배경 상자나 카드", { stickyNoteFill: "#fef08a" }],
    ["가로·세로 비율", { textHorizontalRatio: 120 }],
    ["도형 안에 흘린 글", { flowInsideCircle: true }],
    ["도형 안에 흘린 글", { flowShapeId: "circle" }],
  ])("편집할 수 있는 글자로 옮기면 사라지는 것은 그림으로 남기고 까닭을 적는다: %s", (reason, extra) => {
    expect(planPsdEditableTextDescriptor(textEl("drawn", extra), { documentX: 0, documentY: 0, documentHeight: 40, scale: 1 }))
      .toEqual({ text: null, fallbackReasons: [reason] });
  });
});

describe("PSD export capability and loss preflight", () => {
  it("fails PSB and unsafe PSD dimensions before raster capture", async () => {
    expect(preflightPsdExport({
      canvasW: 720,
      canvasH: 1_080,
      layerCount: 1,
      container: "psb",
    })).toMatchObject({
      canExport: false,
      blockingReasons: [{ code: "psbNotYetSupported" }],
      lossManifest: {
        target: { container: "psb" },
        decisions: expect.arrayContaining([
          expect.objectContaining({ disposition: "blocked" }),
        ]),
      },
    });
    expect(preflightPsdExport({
      canvasW: PSD_EXPORT_MAX_DIMENSION_PX + 1,
      canvasH: 1,
      layerCount: 1,
    })).toMatchObject({
      canExport: false,
      blockingReasons: [expect.objectContaining({ code: "canvasDimensionExceeded" })],
    });

    const { stage } = fakeStage([]);
    await expect(exportPagePsd(stage, [], 720, 1_080, 1, {
      container: "psb",
    })).rejects.toThrow("preflightBlocked");
  });

  it("retains the preview smart-filter opacity pixels in the exported PSD layer", async () => {
    const smartFilters = { version: 1 as const, entries: [{
      id: "partial", engine: "invert" as const, enabled: true, opacity: 0.25, params: {},
    }] };
    const preview = { width: 1, height: 1, data: new Uint8ClampedArray([40, 80, 120, 255]) };
    const registry: KonvaLike = { Filters: {} };
    registerStudioKonvaFilters(registry);
    const built = buildImageFilters({ smartFilters }, registry);
    applyImageFilters(preview, built.filters, built.attrs);
    const image: PsdExportEl = { id: "filtered", type: "image", x: 0, y: 0, width: 1, height: 1, smartFilters };
    const { stage } = fakeStage([{ id: image.id, documentRect: { x: 0, y: 0, width: 1, height: 1 }, canvas: pixelCanvas(1, 1, Array.from(preview.data)) }]);
    const result = await exportPagePsd(stage, [image], 1, 1, 1, { includeBackground: false });
    // Decode actual PSD channel bytes without requiring a native canvas package in jsdom.
    initializeCanvas(() => document.createElement("canvas"), (width, height) => ({
      width, height, colorSpace: "srgb", data: new Uint8ClampedArray(width * height * 4),
    }));
    const parsed = readPsd(new Uint8Array(await result.blob.arrayBuffer()), {
      useImageData: true, skipCompositeImageData: true, skipThumbnail: true,
    });
    expect(Array.from(parsed.children?.[0]?.imageData?.data ?? [])).toEqual([84, 104, 124, 255]);
    expect(result.lossManifest?.decisions).toEqual(expect.arrayContaining([
      expect.objectContaining({ feature: "adjustment-layer", disposition: "rasterized", count: 1 }),
    ]));
  });

  it("reports masks, smart filters, groups, and editable 3D scenes as rasterized/dropped", async () => {
    const image: PsdExportEl = {
      id: "scene",
      type: "image",
      x: 0,
      y: 0,
      width: 100,
      height: 100,
      groupId: "group-a",
      maskSrc: "data:image/png;base64,MASK",
      maskEnabled: false,
      filterMaskSrc: "data:image/png;base64,FILTER_MASK",
      smartFilters: { entries: [{ id: "blur" }] },
      bg3dScene: { version: 1 },
    };
    const { stage } = fakeStage([
      { id: "scene", documentRect: { x: 0, y: 0, width: 100, height: 100 } },
    ]);
    const result = await exportPagePsd(stage, [image], 720, 1_080, 1, {
      includeBackground: false,
    });
    expect(result.lossManifest?.decisions).toEqual(expect.arrayContaining([
      expect.objectContaining({ feature: "groups", disposition: "preserved", count: 1 }),
      // 비활성 마스크는 화면에 적용하지 않으며 PSD 마스크 채널은 별도 보존하지 않는다.
      expect.objectContaining({ feature: "layer-mask", disposition: "dropped", count: 1 }),
      expect.objectContaining({ feature: "adjustment-layer", disposition: "rasterized", count: 1 }),
      expect.objectContaining({ feature: "smart-object", disposition: "rasterized", count: 1 }),
    ]));
  });
});
