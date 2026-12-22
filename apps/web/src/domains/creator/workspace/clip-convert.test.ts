/**
 * `.clip` → Studio 요소 변환기 테스트. 실제 .clip 파일 없이 코덱 결과 픽스처로
 * 변환 규칙(래스터·벡터·텍스트·색조 보정·채움·마스크·합성 모드·건너뜀)을 고정한다.
 */
import { describe, expect, it } from "vitest";
import type {
  ClipDocumentImportResult,
  ClipLayer,
  ClipVectorContent,
  ClipVectorObject,
} from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import { STUDIO_INK_PRESSURE_MODEL_LINEAR_RESIDUAL_PATH_V3 } from "../brush/studio-ink-pressure-model";
import { hasContiguousLayerGroups } from "../layer/layers";
import { studioDrawElementToCrdtStroke } from "../live/studio-crdt-draw-bridge";
import { studioElementToCrdtSceneElement } from "../live/studio-crdt-page-bridge";
import type { DrawEl, El } from "../studio-element-model";
import {
  composeClipLayerMaskRgba,
  convertClipDocumentToStudioElements,
  type StudioClipConvertOptions,
  type StudioClipConvertResult,
  type StudioClipLayerMedia,
} from "./clip-convert";
import {
  CLIP_SIZE_BY_PRESSURE,
  clipBalloon,
  clipBox,
  clipBrushStyle,
  clipDocument,
  clipFill,
  clipFillStyle,
  clipIds,
  clipLayer,
  clipStroke,
  clipVectorList,
  stubEncoder,
} from "./clip-convert-test-kit";

/** 1번 브러시가 굳은 불투명 펜인 문서의 설정. */
const STYLES = { brushStyles: new Map([[1, clipBrushStyle()]]) };

const vectorContent = (strokes: readonly ClipVectorObject[]): ClipVectorContent => ({ vectorType: 0, source: "index", lists: [clipVectorList("stroke", strokes)], listsTruncated: false });

/** 캔버스(1,000px)와 같은 너비의 페이지로 옮긴다. */
const convert = (document: ClipDocumentImportResult, options: Partial<StudioClipConvertOptions> = {}): Promise<StudioClipConvertResult> =>
  convertClipDocumentToStudioElements(document, { canvasWidth: 1000, createId: clipIds(), mediaByLayerIndex: new Map(), encodeRgba: stubEncoder, ...options });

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

  it("숨긴 폴더는 그룹을 숨기고, 안쪽 레이어는 자신의 숨김만 따른다", async () => {
    const raster = (index: number, partial: Partial<ClipLayer> = {}): ClipLayer =>
      clipLayer({ index, kind: "raster", extent: { x: 0, y: 0, width: 1, height: 1 }, pixels: new Uint8Array(4), storedBlocks: 1, ...partial });
    const result = await convert(clipDocument([
      clipLayer({ index: 0, kind: "folder", name: "예비", visible: false, effectiveVisible: false }),
      raster(1, { parentIndex: 0, effectiveVisible: false }),
      raster(2, { parentIndex: 0, visible: false, effectiveVisible: false }),
      raster(3, { visible: false, effectiveVisible: false }),
    ]));
    expect(result.groups).toEqual([expect.objectContaining({ name: "예비", hidden: true })]);
    expect(result.elements.map(({ name, hidden }) => [name, hidden === true])).toEqual([["레이어 4", true], ["레이어 3", true], ["레이어 2", false]]);
  });

  it("같은 이름의 폴더와 안쪽 폴더로 끊긴 폴더를 이어진 그룹으로 나눈다", async () => {
    const raster = (index: number, parentIndex: number): ClipLayer =>
      clipLayer({ index, kind: "raster", parentIndex, extent: { x: 0, y: 0, width: 1, height: 1 }, pixels: new Uint8Array(4), storedBlocks: 1 });
    const result = await convert(clipDocument([
      clipLayer({ index: 0, kind: "folder", name: "컷" }),
      raster(1, 0),
      clipLayer({ index: 2, kind: "folder", name: "선", parentIndex: 0 }),
      raster(3, 2),
      raster(4, 0),
      clipLayer({ index: 5, kind: "folder", name: "컷" }),
      raster(6, 5),
    ]));
    expect(hasContiguousLayerGroups(result.elements)).toBe(true);
    const nameOf = (groupId: string | undefined): string | undefined => result.groups.find(({ id }) => id === groupId)?.name;
    expect(result.elements.map(({ groupId }) => nameOf(groupId))).toEqual(["컷", "컷", "컷 / 선", "컷"]);
    expect(new Set(result.elements.map(({ groupId }) => groupId)).size).toBe(4);
  });

  it("벡터 획을 CSP가 찍는 폭 그대로 선 요소로 바꾼다", async () => {
    const strokes = [
      clipStroke([{ x: 0, y: 0 }, { x: 50, y: 100, pressure: 0.5, width: 0.5 }, { x: 100, y: 0 }], 40, { mainColor: { r: 255, g: 0, b: 0 } }),
      clipStroke([{ x: 0, y: 0 }, { x: 50, y: 0 }], 40, { brushStyleId: 2 }),
    ];
    const document = clipDocument(
      [clipLayer({ index: 0, kind: "vector", name: "선화", opacity: 0.5, placement: { ...clipLayer({ index: 0, kind: "vector" }).placement, layerOffsetX: 10, layerOffsetY: 20 }, vector: vectorContent(strokes) })],
      { brushStyles: new Map([[1, clipBrushStyle({}, {}, { SizeEffector: CLIP_SIZE_BY_PRESSURE })], [2, clipBrushStyle({ TexturePattern: 1 })]]) },
    );
    const result = await convert(document, { canvasWidth: 500 });
    expect(result.elements).toHaveLength(2);
    expect(result.elements[0]).toMatchObject({
      type: "draw",
      name: "선화",
      opacity: 0.5,
      stroke: "#ff0000",
      strokeWidth: 40,
      pressureModel: STUDIO_INK_PRESSURE_MODEL_LINEAR_RESIDUAL_PATH_V3,
      outlineStroke: { version: 1 },
    });
    const [first] = result.elements as readonly DrawEl[];
    // 가운데 점의 폭은 필압 0.5와 폭 배율 0.5를 곱한 1/4이다.
    const middle = first!.points.findIndex((value, index) => index % 2 === 0 && value === 30 && first!.points[index + 1] === 60) / 2;
    expect([first!.pressures![0], first!.pressures![middle], first!.pressures!.at(-1)]).toEqual([1, 0.25, 1]);
    expect(first!.points.slice(0, 2)).toEqual([5, 10]);
    expect(first!.pressures).toHaveLength(first!.points.length / 2);
    expect(result.summary).toMatchObject({ layers: 1, converted: 2, vector: 2, skipped: 1 });
    expect(result.skipped).toEqual([{ layerName: "선화", kind: "벡터", reason: "브러시 질감은 복원되지 않고 일반 선으로 가져왔어요." }]);
  });

  it("채움과 말풍선 목록도 문서의 채움 설정으로 칠한다", async () => {
    const box = clipBox(0, 0, 40, 20);
    const lists = [clipVectorList("fill", [clipFill(box), clipFill(box, { fillStyleId: 9 })]), clipVectorList("balloon", [clipBalloon(box, 0x10)])];
    const layer = clipLayer({ index: 0, kind: "vector", vector: { vectorType: 0, source: "index", lists, listsTruncated: false } });
    const { elements } = await convert(clipDocument([layer], { brushStyles: new Map([[1, clipBrushStyle()]]), fillStyles: new Map([[1, clipFillStyle()]]) }));
    expect((elements as readonly DrawEl[]).map(({ fill, stroke }) => [fill, stroke])).toEqual([["#000000", "transparent"], ["#ffffff", "transparent"], [undefined, "#000000"]]);
  });

  it("벡터 레이어의 마스크는 붙이지 않고, 실제로 가릴 때만 알린다", async () => {
    const extent = { x: 0, y: 0, width: 2, height: 1 };
    const mask = { extent, defaultValue: 255, values: new Uint8Array([255, 255]), storedBlocks: 1, enabled: true };
    const convertMasked = (layerMask: ClipLayer["mask"], mediaByLayerIndex = new Map<number, StudioClipLayerMedia>()) =>
      convert(clipDocument([clipLayer({ index: 0, kind: "vector", extent, mask: layerMask, vector: vectorContent([clipStroke([{ x: 0, y: 0 }, { x: 9, y: 0 }])]) })], STYLES), { mediaByLayerIndex });
    const note = "레이어 마스크는 편집 요소에 적용할 수 없어 가린 부분까지 가져왔어요.";
    const reasons = async (...input: Parameters<typeof convertMasked>): Promise<readonly string[]> => {
      const { elements, skipped } = await convertMasked(...input);
      expect(elements).toHaveLength(1);
      expect(elements[0]!.maskSrc).toBeUndefined();
      return skipped.map(({ reason }) => reason);
    };
    expect(await reasons(null)).toEqual([]);
    expect(await reasons(mask)).toEqual([]);
    expect(await reasons({ ...mask, defaultValue: 0 })).toEqual([note]);
    expect(await reasons({ ...mask, values: new Uint8Array([255, 254]) })).toEqual([note]);
    expect(await reasons({ ...mask, enabled: false, defaultValue: 0 })).toEqual([]);
    // 값을 싱크로 받았으면 그 값을 보고, 받지 못했으면 가린다고 본다.
    expect(await reasons({ ...mask, values: null })).toEqual([note]);
    expect(await reasons({ ...mask, values: null }, new Map([[0, { mask: { extent, data: new Uint8Array([255, 255]) } }]]))).toEqual([]);
    expect(await reasons({ ...mask, values: null }, new Map([[0, { mask: { extent, data: new Uint8Array([0, 255]) } }]]))).toEqual([note]);
  });

  it("클리핑은 요소가 하나인 레이어에만 남긴다", async () => {
    const convertClipped = (count: number) => {
      const strokes = Array.from({ length: count }, (_value, index) => clipStroke([{ x: 0, y: index * 9 }, { x: 9, y: index * 9 }]));
      return convert(clipDocument([clipLayer({ index: 0, kind: "vector", clipToBelow: true, vector: vectorContent(strokes) })], STYLES));
    };
    const one = await convertClipped(1);
    expect(one.elements.map((element) => element.clipBelow)).toEqual([true]);
    expect(one.skipped).toEqual([]);
    const several = await convertClipped(3);
    expect(several.elements.map((element) => element.clipBelow)).toEqual([undefined, undefined, undefined]);
    expect(several.skipped.map(({ reason }) => reason)).toEqual(["아래 레이어에 맞춰 자르는 클리핑은 요소가 여러 개인 레이어에 적용할 수 없어 빼고 가져왔어요."]);
    // 옮길 것이 없는 레이어에는 안내할 것도 없다.
    expect((await convertClipped(0)).skipped).toEqual([]);
  });

  it("벡터 목록이 없으면 그려 둔 이미지로, 이미지도 없으면 건너뜀으로 남긴다", async () => {
    const empty = { vectorType: 0, source: "index", lists: [], listsTruncated: false } as const;
    const drawn = await convert(clipDocument([clipLayer({ index: 0, kind: "vector", vector: empty, extent: { x: 0, y: 0, width: 1, height: 1 }, pixels: new Uint8Array(4) })]));
    expect(drawn.elements).toMatchObject([{ type: "image" }]);
    expect(drawn.summary).toMatchObject({ raster: 1, vector: 0, skipped: 1 });
    expect((await convert(clipDocument([clipLayer({ index: 0, kind: "vector", vector: empty })]))).skipped.map(({ reason }) => reason)).toEqual(["벡터 내용을 읽지 못해 가져오지 않았어요."]);
  });

  it("벡터 목록이 잘렸으면 알린다", async () => {
    const list = clipVectorList("stroke", [clipStroke([{ x: 0, y: 0 }, { x: 9, y: 0 }])]);
    const reasons = async (truncated: boolean, listsTruncated: boolean): Promise<readonly string[]> =>
      (await convert(clipDocument([clipLayer({ index: 0, kind: "vector", vector: { vectorType: 0, source: "index", lists: [{ ...list, truncated }], listsTruncated } })], STYLES))).skipped.map(({ reason }) => reason);
    expect(await reasons(true, false)).toEqual(["벡터 목록이 잘려 일부 획이 빠졌을 수 있어요."]);
    expect(await reasons(false, true)).toEqual(["벡터 목록이 한도를 넘어 일부가 빠졌을 수 있어요."]);
    expect(await reasons(false, false)).toEqual([]);
  });

  it("벡터를 옮기는 도중에 취소하면 멈춘다", async () => {
    const controller = new AbortController();
    const strokes = Array.from({ length: 3 }, () => clipStroke([{ x: 0, y: 0 }, { x: 9, y: 0 }]));
    const layers = [0, 1].map((index) => clipLayer({ index, kind: "vector", vector: vectorContent(strokes) }));
    let created = 0;
    const createId = () => {
      created += 1;
      controller.abort();
      return `id-${created}`;
    };
    await expect(convert(clipDocument(layers, STYLES), { createId, signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" });
    // 첫 레이어를 요소로 만들고 나서 다음 레이어로 넘어가지 않는다.
    expect(created).toBe(3);
  });

  describe("컷 틀 폴더", () => {
    const FRAME_STYLES = { ...STYLES, fillStyles: new Map([[1, clipFillStyle()]]) };
    const frameVector = (...objects: readonly ClipVectorObject[]): ClipVectorContent => ({ vectorType: 3, source: "index", lists: [clipVectorList("balloon", objects)], listsTruncated: false });
    const box = (left: number, top: number, right: number, bottom: number): ClipVectorObject => clipBalloon(clipBox(left, top, right, bottom), 0x10);
    const raster = (index: number, partial: Partial<ClipLayer> = {}): ClipLayer =>
      clipLayer({ index, kind: "raster", extent: { x: 0, y: 0, width: 1, height: 1 }, pixels: new Uint8Array(4), storedBlocks: 1, ...partial });

    it("내용을 틀 모양의 투명한 컷으로 자르고 테두리를 내용 위에 놓는다", async () => {
      const result = await convert(clipDocument([
        raster(0, { name: "말풍선" }),
        clipLayer({ index: 1, kind: "frame-folder", name: "1컷", vector: frameVector(box(100, 100, 400, 300)) }),
        raster(2, { name: "인물", parentIndex: 1 }),
        clipLayer({ index: 3, kind: "folder", name: "배경", parentIndex: 1 }),
        raster(4, { name: "하늘", parentIndex: 3 }),
        raster(5, { name: "여백" }),
      ], FRAME_STYLES));

      expect(result.elements.map(({ type, name }) => [type, name])).toEqual([
        ["image", "여백"],
        ["frame", "1컷"],
        ["image", "하늘"],
        ["image", "인물"],
        ["draw", "1컷 테두리"],
        ["image", "말풍선"],
      ]);
      const [margin, panel, sky, person, border, balloon] = result.elements;
      expect(panel).toMatchObject({ x: 100, y: 100, width: 300, height: 200, bgColor: "transparent", strokeWidth: 0, noClip: true });
      for (const inside of [sky!, person!]) {
        expect(inside.frameClipId).toBe(panel!.id);
        expect(inside.noClip).toBeUndefined();
      }
      // 컷 밖의 요소와 테두리는 자리가 컷과 겹쳐도 잘리지 않는다.
      for (const outside of [margin!, border!, balloon!]) {
        expect(outside.frameClipId).toBeUndefined();
        expect(outside.noClip).toBe(true);
      }
      const nameOf = (groupId: string | undefined): string | undefined => result.groups.find(({ id }) => id === groupId)?.name;
      expect(result.elements.map(({ groupId }) => nameOf(groupId))).toEqual([undefined, "1컷", "1컷 / 배경", "1컷", "1컷", undefined]);
      expect(border).toMatchObject({ stroke: "#000000", strokeWidth: 4 });
      expect(result.skipped).toEqual([]);
      expect(result.summary).toMatchObject({ converted: 6, frame: 1, raster: 4 });
    });

    it("틀의 자리는 마스크의 오프셋까지 더해 정한다", async () => {
      const { placement } = clipLayer({ index: 0, kind: "frame-folder" });
      const result = await convert(clipDocument([
        clipLayer({ index: 0, kind: "frame-folder", placement: { ...placement, layerOffsetX: 5, layerOffsetY: 7, maskOffsetX: -100, maskOffsetY: 200, renderOffsetX: 31, maskRenderOffsetX: 100, maskRenderOffsetY: -200 }, vector: frameVector(box(150, 100, 250, 300)) }),
      ], FRAME_STYLES));
      const [panel, border] = result.elements as readonly [El, DrawEl];
      expect(panel).toMatchObject({ x: 55, y: 307, width: 100, height: 200 });
      expect(border.points.slice(0, 2)).toEqual([55, 307]);
    });

    it("내용이 없는 컷도 만들고, 폴더의 숨김은 그룹에 적는다", async () => {
      const result = await convert(clipDocument([
        clipLayer({ index: 0, kind: "frame-folder", name: "빈 컷", visible: false, effectiveVisible: false, vector: frameVector(box(0, 0, 100, 100)) }),
      ], FRAME_STYLES));
      expect(result.elements.map(({ type }) => type)).toEqual(["frame", "draw"]);
      // 숨긴 컷을 가리키는 요소는 내보낼 때 오류가 되므로 컷 자신은 숨기지 않는다.
      expect(result.elements[0]!.hidden).toBeUndefined();
      expect(result.groups).toEqual([expect.objectContaining({ name: "빈 컷", hidden: true })]);
    });

    it("컷 안의 요소는 종류와 관계없이 실시간 동기화 규격을 통과한다", async () => {
      const result = await convert(clipDocument([
        clipLayer({ index: 0, kind: "frame-folder", vector: frameVector(box(0, 0, 400, 300)) }),
        clipLayer({ index: 1, kind: "adjustment", parentIndex: 0, adjustment: { typeCode: 4, kind: "hue-saturation-value", settings: null, parameters: { kind: "hue-saturation-value", hue: 10, saturation: 0, value: 0 } } }),
        clipLayer({ index: 2, kind: "vector", parentIndex: 0, vector: vectorContent([clipStroke([{ x: 0, y: 0 }, { x: 90, y: 90 }])]) }),
        raster(3, { parentIndex: 0 }),
      ], FRAME_STYLES));

      expect(result.elements.map(({ type }) => type)).toEqual(["frame", "image", "draw", "adjustment", "draw"]);
      expect(result.elements.map(({ frameClipId }) => frameClipId !== undefined)).toEqual([false, true, true, false, false]);
      for (const element of result.elements) {
        expect(() => element.type === "draw" ? studioDrawElementToCrdtStroke("p", element) : studioElementToCrdtSceneElement("p", element), element.type).not.toThrow();
      }
    });

    it("겹쳐 든 컷은 안쪽 컷으로 자르고, 안쪽 컷의 테두리는 바깥 컷으로 자른다", async () => {
      const result = await convert(clipDocument([
        clipLayer({ index: 0, kind: "frame-folder", name: "바깥", vector: frameVector(box(0, 0, 400, 400)) }),
        clipLayer({ index: 1, kind: "frame-folder", name: "안쪽", parentIndex: 0, vector: frameVector(box(100, 100, 200, 200)) }),
        raster(2, { parentIndex: 1 }),
      ], FRAME_STYLES));
      const [outer, inner, content, innerBorder, outerBorder] = result.elements;
      expect(result.elements.map(({ name }) => name)).toEqual(["바깥", "안쪽", "레이어 3", "안쪽 테두리", "바깥 테두리"]);
      expect([content!.frameClipId, innerBorder!.frameClipId]).toEqual([inner!.id, outer!.id]);
      expect(outerBorder).toMatchObject({ noClip: true });
      expect(result.skipped).toEqual([expect.objectContaining({ layerName: "안쪽", kind: "컷 틀 폴더" })]);
    });

    it("틀 모양을 읽지 못한 폴더는 일반 폴더로 두고 알린다", async () => {
      const result = await convert(clipDocument([
        clipLayer({ index: 0, kind: "frame-folder", name: "1컷", vector: null }),
        raster(1, { parentIndex: 0 }),
      ], FRAME_STYLES));
      expect(result.elements).toHaveLength(1);
      expect(result.elements[0]!.frameClipId).toBeUndefined();
      expect(result.elements[0]!.noClip).toBeUndefined();
      expect(result.groups).toEqual([expect.objectContaining({ name: "1컷" })]);
      expect(result.skipped).toEqual([expect.objectContaining({ layerName: "1컷", reason: expect.stringContaining("일반 폴더") as unknown })]);
    });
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
