/** 텍스트 레이어의 말풍선과 글자 → Studio 말풍선·글자·도형. 해상도 72dpi, 배율 1에서는 1pt가 페이지의 1px이다. */
import { describe, expect, it } from "vitest";
import type { ClipDocumentImportResult, ClipLayer, ClipVectorObject } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import type { ClipTextGroup, ClipTextLayout } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-text-types";
import type { DrawEl, El } from "../studio-element-model";
import { convertClipDocumentToStudioElements, type StudioClipConvertOptions, type StudioClipConvertResult } from "./clip-convert";
import {
  clipBalloon,
  clipBox,
  clipBrushStyle,
  clipCompositePathOf,
  clipDocument,
  clipFillStyle,
  clipIds,
  clipLayer,
  clipTextFormat,
  clipTextGroup,
  clipTextLayout,
  clipVectorList,
  clipWithinDeepFolders,
  stubEncoder,
} from "./clip-convert-test-kit";
import { CLIP_EDGE_NOTE } from "./clip-edge-convert";
import { clipHexColor } from "./clip-element-meta";
import { createClipVectorBudget } from "./clip-stroke-convert";
import { clipTextArt, countClipTextArt, splitClipBubbles, type ClipTextArt, type ClipTextContext } from "./clip-text-convert";
import { CLIP_LETTERING_NOTE } from "./clip-text-format";

const JOINED = 0x130;
const TAIL = 0x111;

const vectorOf = (objects: readonly ClipVectorObject[], truncated = false): ClipLayer["vector"] =>
  objects.length === 0 ? null : { vectorType: 1, source: "index", lists: [{ ...clipVectorList("balloon", objects), truncated }], listsTruncated: false };

function read(groups: readonly ClipTextGroup[], objects: readonly ClipVectorObject[] = [], overrides: Partial<ClipTextContext> = {}): { readonly art: ClipTextArt; readonly notes: readonly string[] } {
  const notes = new Set<string>();
  const context: ClipTextContext = {
    scale: 1,
    offsetX: 0,
    offsetY: 0,
    brushStyles: new Map([[1, clipBrushStyle()]]),
    brushPictures: null,
    fillStyles: new Map([[1, clipFillStyle()]]),
    budget: createClipVectorBudget(),
    colorOf: clipHexColor,
    resolution: 72,
    picture: undefined,
    edge: null,
    ...overrides,
  };
  return { art: clipTextArt({ text: { groups }, vector: vectorOf(objects) }, context, notes), notes: [...notes] };
}

const labelOf = (group: ClipTextGroup, overrides: Partial<ClipTextContext> = {}): ClipTextArt["labels"][number] => {
  const { art } = read([group], [], overrides);
  expect(countClipTextArt(art)).toBe(1);
  return art.labels[0]!;
};

interface Placed {
  readonly x: number;
  readonly y: number;
  readonly rotation: number;
  readonly skewX?: number;
  readonly skewY?: number;
}

/** 요소 안의 점이 페이지에 놓이는 자리. Konva처럼 기울인 다음 돌린다. 소수 둘째 자리까지 본다. */
function onPage({ x, y, rotation, skewX = 0, skewY = 0 }: Placed, localX: number, localY: number): readonly [number, number] {
  const [turn, alongX, alongY] = [rotation, skewX, skewY].map((degrees) => (degrees * Math.PI) / 180) as [number, number, number];
  const [u, v] = [localX + Math.tan(alongX) * localY, Math.tan(alongY) * localX + localY];
  const round = (value: number): number => Math.round(value * 100) / 100 + 0;
  return [round(x + Math.cos(turn) * u - Math.sin(turn) * v), round(y + Math.sin(turn) * u + Math.cos(turn) * v)];
}

const near = ([x, y]: readonly [number, number]): readonly unknown[] => [expect.closeTo(x, 1), expect.closeTo(y, 1)];

/** 글 덩어리의 높이. */
const depthOf = ({ text, fontSize = 0, lineHeight = 0 }: { readonly text: string; readonly fontSize?: number; readonly lineHeight?: number }): number =>
  text.split("\n").length * fontSize * lineHeight;

const rotated = (overrides: Partial<ClipTextLayout>): Partial<ClipTextGroup> => ({ layout: clipTextLayout(overrides) });
const aligned = (align: "start" | "center" | "end"): Partial<ClipTextGroup> => ({ format: clipTextFormat({ align }) });

describe("clipTextArt: 글자", () => {
  it("CSP가 그려 둔 자리의 가운데에, 줄이 바뀌지 않는 폭으로 놓는다", () => {
    const { fields, ring } = labelOf(clipTextGroup("글자", aligned("center")));
    expect(fields).toMatchObject({ type: "text", text: "글자", width: 105, fontSize: 12, fontStyle: "normal", fill: "#000000", rotation: 0, align: "center", font: "'나눔고딕', Pretendard, sans-serif" });
    for (const key of ["letterSpacing", "vertical", "skewX", "skewY", "stroke", "strokeWidth", "paintOrder", "rangeFormats", "rubySpans"]) expect(fields).not.toHaveProperty(key);
    expect(onPage(fields, fields.width / 2, depthOf(fields) / 2)).toEqual(near([100, 40]));
    expect(ring).toEqual([50, 30, 150, 30, 150, 50, 50, 50]);
  });

  it("왼쪽과 오른쪽에 맞춘 글자는 그쪽 끝을 원본에 맞춘다", () => {
    const start = labelOf(clipTextGroup("글자", aligned("start"))).fields;
    expect(start).toMatchObject({ align: "left", x: 50 });
    const end = labelOf(clipTextGroup("글자", aligned("end"))).fields;
    expect(end.align).toBe("right");
    expect(end.x + end.width).toBeCloseTo(150, 6);
  });

  it("Studio에서 줄이 더 길어지면 상자를 그만큼 넓힌다", () => {
    // 측정기가 없는 환경에서는 한 글자를 글자 크기의 0.55배로 본다.
    const text = "가".repeat(40);
    expect(labelOf(clipTextGroup(text)).fields.width).toBeCloseTo(40 * 12 * 0.55 * 1.04 + 1, 2);
    expect(labelOf(clipTextGroup(text, { format: clipTextFormat({ spans: { letterSpace: [{ start: 0, end: 40, value: 2 }] } }) })).fields).toMatchObject({
      letterSpacing: 2,
      width: expect.closeTo((40 * 12 * 0.55 + 80) * 1.04 + 1, 2) as number,
    });
  });

  it("페이지 배율을 곱한다", () => {
    const { fields } = labelOf(clipTextGroup("글자", aligned("center")), { scale: 0.5 });
    expect(fields.fontSize).toBe(6);
    expect(onPage(fields, fields.width / 2, depthOf(fields) / 2)).toEqual(near([50, 20]));
  });

  it("돌리거나 기울인 글자는 그림을 감싸는 네모의 가운데를 축으로 놓는다", () => {
    // 100×20을 90도 돌리면 20×100이 된다.
    const turned = labelOf(clipTextGroup("글자", { ...rotated({ rotationDegrees: 90 }), ...aligned("center"), imageOrigin: { x: 0, y: 0 } }));
    expect(turned.fields.rotation).toBe(90);
    expect(onPage(turned.fields, turned.fields.width / 2, depthOf(turned.fields) / 2)).toEqual(near([10, 50]));
    expect(turned.ring.map(Math.round)).toEqual([20, 0, 20, 100, 0, 100, 0, 0]);
    // 가로로 45도 기울이면 폭이 높이만큼 늘어난다.
    const skewed = labelOf(clipTextGroup("글자", { ...rotated({ skewXDegrees: 45, skewYDegrees: 0 }), ...aligned("center"), imageOrigin: { x: 0, y: 0 } })).fields;
    expect(skewed).toMatchObject({ skewX: 45 });
    expect(skewed).not.toHaveProperty("skewY");
    expect(onPage(skewed, skewed.width / 2, depthOf(skewed) / 2)).toEqual(near([60, 10]));
    const both = labelOf(clipTextGroup("글자", { ...rotated({ rotationDegrees: -30, skewYDegrees: 20 }), ...aligned("center"), imageOrigin: { x: 0, y: 0 } })).fields;
    const [cos, sin, slope] = [Math.cos(Math.PI / 6), Math.sin(Math.PI / 6), Math.tan(Math.PI / 9)];
    // 가로 변은 (100, 100·tan20°), 세로 변은 (0, 20)을 -30도 돌린 것이다.
    const [across, down] = [100 * cos + 100 * slope * sin + 20 * sin, Math.abs(-100 * sin + 100 * slope * cos) + 20 * cos];
    expect(onPage(both, both.width / 2, depthOf(both) / 2)).toEqual(near([across / 2, down / 2]));
  });

  it("가로와 세로를 모두 뒤집으면 반 바퀴 돌린 것이고, 하나만 뒤집은 것은 알린다", () => {
    expect(labelOf(clipTextGroup("글", rotated({ flipHorizontal: true, flipVertical: true, rotationDegrees: 10 }))).fields.rotation).toBe(190);
    expect(read([clipTextGroup("글", rotated({ flipHorizontal: true, flipVertical: true }))]).notes).toEqual([]);
    for (const flip of [{ flipHorizontal: true }, { flipVertical: true }]) expect(read([clipTextGroup("글", rotated(flip))]).notes).toEqual(["글자의 뒤집기는 가져오지 않았어요."]);
  });

  it("기울기는 60도까지 맞추고, CSP가 쓰지 않는 기울기는 버린다", () => {
    const steep = read([clipTextGroup("글", rotated({ skewXDegrees: 75, skewYDegrees: -75 }))]);
    expect(steep.art.labels[0]!.fields).toMatchObject({ skewX: 60, skewY: -60 });
    expect(steep.notes).toEqual(["글자 기울기가 Studio 범위(±60°)를 넘어 60°로 맞췄어요."]);
    const modern = read([clipTextGroup("글", rotated({ skewXDegrees: 75, rendererVersion: 1003, modernLayout: true }))]);
    expect(modern.art.labels[0]!.fields).not.toHaveProperty("skewX");
    expect(modern.notes).toEqual([]);
  });

  it("그려 둔 그림이 없으면 틀의 가운데에 놓고, 틀도 없으면 페이지의 왼쪽 위에 둔다", () => {
    const framed = labelOf(clipTextGroup("글자", { imageOrigin: null, size: null, ...aligned("center") }), { offsetX: 5, offsetY: 7 }).fields;
    expect(onPage(framed, framed.width / 2, depthOf(framed) / 2)).toEqual(near([104.5, 46.5]));
    const lost = labelOf(clipTextGroup("글자", { imageOrigin: null, bounds: null, size: null }));
    expect(lost.fields).toMatchObject({ x: 0, y: 0 });
    expect(lost.ring).toEqual([]);
    // 크기만 알면 페이지 배율을 곱한 폭(200)에 줄바꿈을 막는 여유(4% + 1px)를 둔 상자를 쓴다.
    const sized = labelOf(clipTextGroup("글자", { imageOrigin: null, bounds: null, size: { width: 400, height: 40 } }), { scale: 0.5 });
    expect(sized.fields.width).toBe(209);
  });

  it("그려 둔 글자의 가운데에 맞춘다", () => {
    // 묶음은 (50, 30)에서 100×20이다. `rows`에 든 줄을 칠한다.
    const pictureOf = (rows: readonly number[], alpha = 255, columns: readonly number[] = [60]): ClipTextContext["picture"] => {
      const extent = { x: 40, y: 20, width: 120, height: 40 };
      const data = new Uint8Array(extent.width * extent.height * 4);
      for (const y of rows) for (const x of columns) data[((y - extent.y) * extent.width + x - extent.x) * 4 + 3] = alpha;
      return { extent, data };
    };
    const centerY = (picture: ClipTextContext["picture"], group: Partial<ClipTextGroup> = {}): number => {
      const { fields } = labelOf(clipTextGroup("글자", { ...aligned("center"), ...group }), { picture });
      return onPage(fields, fields.width / 2, depthOf(fields) / 2)[1];
    };
    expect(centerY(pictureOf([34, 35, 37]))).toBeCloseTo(36, 1);
    // 묶음 밖의 글자와 옅은 화소는 보지 않는다.
    expect(centerY(pictureOf([22, 34, 37, 55]))).toBeCloseTo(36, 1);
    expect(centerY(pictureOf([34, 37], 127))).toBeCloseTo(40, 1);
    // 글자 크기의 절반보다 멀면 다른 그림으로 본다.
    expect(centerY(pictureOf([30, 31]))).toBeCloseTo(40, 1);
    // 돌린 글자는 화소로 고치지 않는다.
    expect(centerY(pictureOf([34, 37]), rotated({ rotationDegrees: 180 }))).toBeCloseTo(40, 1);
    // 세로쓰기는 칸이 쌓이는 가로 방향을 고친다.
    const vertical = labelOf(clipTextGroup("글", { ...aligned("center"), ...rotated({ vertical: true }) }), { picture: pictureOf([35], 255, [95, 97]) }).fields;
    expect(onPage(vertical, depthOf(vertical) / 2, 0)[0]).toBeCloseTo(96.5, 1);
  });

  it("앞뒤의 빈 줄을 뺀 만큼 가운데를 옮긴다", () => {
    const centerOf = (text: string, group: Partial<ClipTextGroup> = {}): readonly [number, number] => {
      const { fields } = labelOf(clipTextGroup(text, { ...aligned("center"), size: { width: 100, height: 20 }, ...group }));
      return fields.vertical ? onPage(fields, depthOf(fields) / 2, 12 / 2) : onPage(fields, fields.width / 2, depthOf(fields) / 2);
    };
    const pitch = labelOf(clipTextGroup("\n글", aligned("center"))).fields.lineHeight! * 12;
    expect(centerOf("\n글")).toEqual(near([100, 40 + pitch / 2]));
    expect(centerOf("글\n\n")).toEqual(near([100, 40 - pitch / 2]));
    // 반 바퀴 돌린 글은 거꾸로, 세로쓰기는 왼쪽으로 옮긴다.
    expect(centerOf("\n글", rotated({ rotationDegrees: 180 }))).toEqual(near([100, 40 - pitch / 2]));
    const column = labelOf(clipTextGroup("\n글", { ...aligned("center"), ...rotated({ vertical: true }) })).fields.lineHeight! * 12;
    expect(centerOf("\n글", rotated({ vertical: true }))).toEqual(near([100 - column / 2, 40]));
  });

  it("세로쓰기의 폭은 한 줄의 길이이고, 맞춘 쪽 끝을 원본에 맞춘다", () => {
    const group = { size: { width: 20, height: 100 }, imageOrigin: { x: 0, y: 0 } };
    const column = (align: "start" | "center" | "end"): readonly [number, number] => {
      const { fields } = labelOf(clipTextGroup("가나다", { ...group, format: clipTextFormat({ align }), ...rotated({ vertical: true }) }));
      expect(fields).toMatchObject({ vertical: true, width: 105 });
      return onPage(fields, depthOf(fields) / 2, 0);
    };
    // 글자 셋은 36px을 차지한다.
    expect(column("start")).toEqual(near([10, 0]));
    expect(column("center")).toEqual(near([10, 32]));
    expect(column("end")).toEqual(near([10, 64]));
  });

  it("글자 테두리는 바깥쪽만 보이게 두 배로 긋고, 구간 서식과 읽는 소리를 적는다", () => {
    const edge = clipTextFormat({ edge: { width: 2, unitCode: 0, color: { r: 255, g: 255, b: 255 } } });
    const outlined = labelOf(clipTextGroup("글", { format: edge })).fields;
    expect(outlined).toMatchObject({ stroke: "#ffffff", strokeWidth: 4 });
    expect(outlined.paintOrder).not.toBe("fill");
    // 레이어의 테두리 효과는 자기 테두리가 없는 글자에만 걸고, 나머지는 알린다.
    const { art, notes } = read([clipTextGroup("글", { format: edge }), clipTextGroup("쾅")], [], { edge: { width: 4.5, color: "#ff0000" } });
    expect(art.labels.map(({ fields: { stroke, strokeWidth } }) => [stroke, strokeWidth])).toEqual([["#ffffff", 4], ["#ff0000", 9]]);
    expect(notes).toEqual([CLIP_EDGE_NOTE.covered, CLIP_EDGE_NOTE.lettering]);
    const font = [{ start: 0, end: 1, value: { bold: true, italic: false, color: null, sizePt: null, name: null } }];
    expect(labelOf(clipTextGroup("가나다", { format: clipTextFormat({ spans: { font } }) })).fields.rangeFormats).toHaveLength(1);
    expect(labelOf(clipTextGroup("가나다", { format: clipTextFormat({ spans: { ruby: [{ start: 0, end: 1, value: "ㄱ" }] } }) })).fields.rubySpans).toEqual([{ start: 0, end: 1, ruby: "ㄱ" }]);
  });

  it("빈 글은 버리고, 잘린 글은 알린다", () => {
    expect(read([clipTextGroup(" \n"), clipTextGroup("글", { textTruncated: true })])).toMatchObject({ art: { labels: [{ fields: { text: "글" } }] }, notes: ["글자가 한도를 넘어 잘렸어요."] });
    expect(countClipTextArt(read([clipTextGroup("", { textTruncated: true })]).art)).toBe(0);
  });
});

describe("clipTextArt: 말풍선", () => {
  /** (0, 0)에서 200×100인 말풍선. */
  const BOX = clipBalloon(clipBox(0, 0, 200, 100), JOINED);
  /** 가운데가 (100, 50)인 80×20 글자. */
  const inBox = (text: string, overrides: Partial<ClipTextGroup> = {}): ClipTextGroup =>
    clipTextGroup(text, { balloonIndex: 1, imageOrigin: { x: 60, y: 40 }, size: { width: 80, height: 20 }, ...aligned("center"), ...overrides });
  const bubbleOf = (groups: readonly ClipTextGroup[], objects: readonly ClipVectorObject[]): ClipTextArt["bubbles"][number] => {
    const { art } = read(groups, objects);
    expect(art).toMatchObject({ art: [], labels: [] });
    expect(art.bubbles).toHaveLength(1);
    return art.bubbles[0]!;
  };
  /** 말풍선의 글이 놓이는 가운데. 12px 글자의 위 여백은 8, 아래 여백은 10이다. */
  const textCenter = (fields: ClipTextArt["bubbles"][number]["fields"]): readonly [number, number] => onPage(fields, fields.width / 2, fields.height / 2 - 1);
  const shapeOnPage = (fields: ClipTextArt["bubbles"][number]["fields"]): readonly (readonly [number, number])[] =>
    fields.customShapePoints!.flatMap((value, at, all) => (at % 2 === 0 ? [onPage(fields, value, all[at + 1]!)] : []));

  it("말풍선과 글을 요소 하나로 옮긴다", () => {
    const { fields, ring, members, art, label } = bubbleOf([inBox("안녕")], [BOX]);
    expect(fields).toMatchObject({
      type: "bubble",
      variant: "speech",
      text: "안녕",
      rotation: 0,
      width: 200,
      fill: "#ffffff",
      stroke: "#000000",
      strokeWidth: 4,
      shadowColor: "transparent",
      tail: "none",
      textFill: "#000000",
      fontSize: 12,
      fontStyle: "normal",
      align: "center",
      font: "'나눔고딕', Pretendard, sans-serif",
      autoShrinkText: true,
      autoShrinkMinFontSize: 7.2,
    });
    expect(textCenter(fields)).toEqual(near([100, 50]));
    expect(shapeOnPage(fields)).toEqual([[0, 0], [200, 0], [200, 100], [0, 100]]);
    expect(ring).toEqual([0, 0, 200, 0, 200, 100, 0, 100]);
    expect(members).toEqual([0]);
    expect(art.map(({ kind }) => kind)).toEqual(["shape", "ink"]);
    expect(label.fields.text).toBe("안녕");
  });

  it("글 상자는 글의 가운데를 지키며 말풍선 안에 가장 크게 잡는다", () => {
    const { fields } = bubbleOf([inBox("안녕", { imageOrigin: { x: 30, y: 60 }, size: { width: 40, height: 20 } })], [BOX]);
    expect(textCenter(fields)).toEqual(near([50, 70]));
    expect([fields.x, fields.x + fields.width]).toEqual([0, 100]);
    expect(fields.y + fields.height).toBeCloseTo(100, 6);
  });

  it("왼쪽과 오른쪽에 맞춘 글은 여백 안쪽 끝이 원본과 같고, 반대쪽은 말풍선 끝까지 쓴다", () => {
    const start = bubbleOf([inBox("안녕", aligned("start"))], [BOX]).fields;
    expect(start).toMatchObject({ align: "left", x: 60 - 12 });
    expect(start.x + start.width).toBeCloseTo(200, 6);
    const end = bubbleOf([inBox("안녕", aligned("end"))], [BOX]).fields;
    expect(end).toMatchObject({ align: "right", x: 0 });
    expect(end.x + end.width).toBeCloseTo(140 + 12, 6);
  });

  it("글이 말풍선보다 크면 상자를 글에 맞춘다", () => {
    const { fields } = bubbleOf([inBox("가나다", { size: { width: 80, height: 60 }, imageOrigin: { x: 60, y: 20 }, fontSizePt: 40 })], [clipBalloon(clipBox(80, 40, 120, 60), JOINED)]);
    // 12px보다 큰 글자의 여백은 글자 크기를 따른다: 옆 24, 위 19, 아래 26.
    expect(fields.width).toBeCloseTo(80 * 1.04 + 1 + 48, 6);
    expect(fields.height).toBeCloseTo(depthOf(fields) + 1 + 45, 6);
    expect(onPage(fields, fields.width / 2, fields.height / 2 - 3.5)).toEqual(near([100, 50]));
    expect(fields.autoShrinkMinFontSize).toBe(10);
  });

  it("돌린 글은 말풍선째 돌리고, 둘레는 거꾸로 돌려 제자리에 둔다", () => {
    const { fields } = bubbleOf([inBox("안녕", { ...rotated({ rotationDegrees: 90 }), imageOrigin: { x: 90, y: 10 } })], [BOX]);
    expect(fields.rotation).toBe(90);
    expect(textCenter(fields)).toEqual(near([100, 50]));
    expect(shapeOnPage(fields)).toEqual([[0, 0], [200, 0], [200, 100], [0, 100]].map(([x = 0, y = 0]) => near([x, y])));
    // 돌린 뒤의 폭은 말풍선의 높이다.
    expect(fields.width).toBeCloseTo(105.2 + 3, 0);
  });

  it("세로쓰기는 맞춘 쪽 끝이 원본과 같은 자리에 오게 한다", () => {
    const column = (align: "start" | "center" | "end"): ClipTextArt["bubbles"][number]["fields"] =>
      bubbleOf([inBox("가나다", { format: clipTextFormat({ align }), ...rotated({ vertical: true }), size: { width: 20, height: 80 }, imageOrigin: { x: 90, y: 10 } })], [BOX]).fields;
    // 말풍선은 글자 사이를 0.3px씩 벌리므로 글자 셋은 36.9px이다. 원본의 줄은 10~90이다.
    for (const [align, y] of [["start", 10 + 18.45], ["center", 50], ["end", 90 - 18.45]] as const) {
      const fields = column(align);
      expect(fields).toMatchObject({ vertical: true, width: 200 });
      expect(textCenter(fields)).toEqual(near([100, y]));
      expect(fields.height).toBeGreaterThanOrEqual(80 * 1.04 + 1 + 18);
    }
  });

  it("꼬리와 이어 붙인 말풍선까지 한 모양이 되고, 둘째 글부터는 그 위에 얹는다", () => {
    const objects = [
      BOX,
      clipBalloon([{ x: 90, y: 50 }, { x: 110, y: 50 }, { x: 100, y: 180 }], TAIL),
      clipBalloon(clipBox(180, 60, 380, 160), JOINED),
    ];
    // 말풍선 번호는 꼬리를 빼고 센다. 2번은 셋째 객체다.
    const second = inBox("둘", { balloonIndex: 2, imageOrigin: { x: 240, y: 100 } });
    const { art, notes } = read([second, inBox("하나")], objects);
    expect(art.art).toEqual([]);
    expect(art.bubbles).toMatchObject([{ fields: { text: "둘" }, members: [0, 1, 2] }]);
    expect(textCenter(art.bubbles[0]!.fields)).toEqual(near([280, 110]));
    // 글 상자는 제 말풍선 안에서만 넓힌다.
    expect(art.bubbles[0]!.fields.width).toBe(200);
    expect(art.labels.map(({ fields }) => fields.text)).toEqual(["하나"]);
    expect(notes).toEqual([]);
  });

  it.each([
    { name: "글자 테두리가 있으면", group: { format: clipTextFormat({ edge: { width: 1, unitCode: 0, color: { r: 0, g: 0, b: 0 } } }) } },
    { name: "글자 사이를 넓혔으면", group: { format: clipTextFormat({ spans: { letterSpace: [{ start: 0, end: 2, value: 1.5 }] } }) } },
    { name: "글자를 기울였으면", group: rotated({ skewXDegrees: 10 }) },
    { name: "글의 자리를 모르면", group: { imageOrigin: null, bounds: null } },
  ])("$name 말풍선은 도형과 선으로, 글자는 따로 둔다", ({ group }) => {
    const { art } = read([inBox("안녕", group)], [BOX]);
    expect(art).toMatchObject({ art: [{ kind: "shape" }, { kind: "ink" }], bubbles: [], labels: [{ fields: { text: "안녕" } }] });
  });

  it("말풍선은 좁은 글자 사이와 구간 서식을 나타내지 못한다", () => {
    const tight = clipTextFormat({ spans: { letterSpace: [{ start: 0, end: 2, value: -1 }] } });
    expect(bubbleOf([inBox("안녕", { format: tight })], [BOX]).fields).not.toHaveProperty("letterSpacing");
    const font = [{ start: 0, end: 1, value: { bold: true, italic: false, color: null, sizePt: null, name: null } }];
    const mixed = read([inBox("가나다", { format: clipTextFormat({ spans: { font } }) })], [BOX]);
    expect(mixed.art.bubbles[0]!.fields).not.toHaveProperty("rangeFormats");
    expect(mixed.notes).toEqual([CLIP_LETTERING_NOTE.mixed]);
  });

  it("글이 없는 말풍선은 모두 칠한 다음 테두리를 긋는다", () => {
    const { art, notes } = read([clipTextGroup("밖", { balloonIndex: 9 })], [BOX, clipBalloon(clipBox(300, 0, 340, 40), JOINED)]);
    expect(art.art.map(({ kind }) => kind)).toEqual(["shape", "shape", "ink", "ink"]);
    expect(art).toMatchObject({ bubbles: [], labels: [{ fields: { text: "밖" } }] });
    expect(notes).toEqual([]);
  });

  it("그려 둔 그림이 없으면 말풍선의 가운데에서 잰 틀에 놓는다", () => {
    const group = inBox("안녕", { imageOrigin: null, size: null, bounds: { left: -40, top: -20, right: 20, bottom: 0 } });
    const { art } = read([group], [BOX], { offsetX: 5, offsetY: 7 });
    expect(textCenter(art.bubbles[0]!.fields)).toEqual(near([100 - 10 + 5, 50 - 10 + 7]));
  });

  it("말풍선 목록이 잘렸으면 알린다", () => {
    const notesOf = (vector: ClipLayer["vector"]): readonly string[] => {
      const notes = new Set<string>();
      const context = { scale: 1, offsetX: 0, offsetY: 0, brushStyles: null, brushPictures: null, fillStyles: null, budget: createClipVectorBudget(), colorOf: clipHexColor, resolution: 72, picture: undefined, edge: null };
      clipTextArt({ text: { groups: [] }, vector }, context, notes);
      return [...notes];
    };
    const note = "말풍선 목록이 한도를 넘어 일부가 빠졌을 수 있어요.";
    expect(notesOf(vectorOf([BOX]))).toEqual([]);
    expect(notesOf(vectorOf([BOX], true))).toEqual([note]);
    expect(notesOf({ vectorType: 1, source: "index", lists: [], listsTruncated: true })).toEqual([note]);
  });

  it("splitClipBubbles는 일부만 보이는 말풍선을 도형·선·글자로 나눈다", () => {
    const { art } = read([inBox("하나"), inBox("둘", { balloonIndex: 2, imageOrigin: { x: 340, y: 40 } })], [BOX, clipBalloon(clipBox(300, 0, 460, 100), JOINED)]);
    for (const visibility of ["all", "none"] as const) expect(splitClipBubbles(art, () => visibility)).toEqual(art);
    const split = splitClipBubbles(art, ([left]) => (left === 0 ? "some" : "all"));
    expect(split.bubbles.map(({ fields }) => fields.text)).toEqual(["둘"]);
    expect(split.art.map(({ kind }) => kind)).toEqual(["shape", "ink"]);
    expect(split.labels.map(({ fields }) => fields.text)).toEqual(["하나"]);
  });
});

describe("텍스트 레이어 변환", () => {
  const STYLES: Partial<ClipDocumentImportResult> = { brushStyles: new Map([[1, clipBrushStyle()]]), fillStyles: new Map([[1, clipFillStyle()]]) };
  const convert = (layers: readonly ClipLayer[], options: Partial<StudioClipConvertOptions> = {}): Promise<StudioClipConvertResult> =>
    convertClipDocumentToStudioElements(clipDocument(layers, STYLES), { canvasWidth: 1000, createId: clipIds(), mediaByLayerIndex: new Map(), encodeRgba: stubEncoder, ...options });
  const BALLOONS = vectorOf([clipBalloon(clipBox(0, 0, 200, 100), JOINED), clipBalloon(clipBox(300, 0, 500, 100), JOINED)]);
  const groups = [clipTextGroup("하나", { balloonIndex: 1 }), clipTextGroup("둘", { balloonIndex: 2, imageOrigin: { x: 350, y: 30 } })];
  /** 캔버스에서 `right`보다 오른쪽을 가린다. */
  const maskTo = (right: number): NonNullable<ClipLayer["mask"]> => ({ extent: { x: 0, y: 0, width: right, height: 800 }, defaultValue: 0, values: new Uint8Array(right * 800).fill(255), storedBlocks: 1, enabled: true });
  const kinds = (elements: readonly El[]): readonly string[] => elements.map((element) => (element.type === "draw" ? (element.fill === undefined ? "line" : "shape") : element.type));

  it("말풍선과 글자에 레이어의 이름을 주고, 레이어의 불투명도는 한 장으로 합쳐 건다. 글의 수를 센다", async () => {
    const result = await convert([clipLayer({ index: 0, kind: "text", name: "대사", opacity: 0.5, text: { groups: [...groups, clipTextGroup("밖")] }, vector: BALLOONS })]);
    const { elements, summary, skipped } = result;
    expect(elements).toMatchObject([
      { type: "bubble", text: "하나", name: "대사" },
      { type: "bubble", text: "둘", name: "대사" },
      { type: "text", text: "밖", name: "대사" },
    ]);
    expect(elements.map((element) => [element.opacity, clipCompositePathOf(result, element)])).toEqual(Array.from({ length: 3 }, () => [undefined, [{ opacity: 0.5 }]]));
    // 글이 하나뿐이면 글에 바로 적는다.
    const alone = await convert([clipLayer({ index: 0, kind: "text", opacity: 0.5, text: { groups: [clipTextGroup("밖")] } })]);
    expect([alone.elements.map(({ opacity }) => opacity), alone.groups]).toEqual([[0.5], []]);
    expect(summary).toMatchObject({ text: 3, vector: 0 });
    expect(skipped).toEqual([]);
  });

  it("마스크에 걸친 말풍선은 도형과 선으로 잘라 옮기고 글자는 그대로 둔다", async () => {
    const { elements, skipped } = await convert([clipLayer({ index: 0, kind: "text", text: { groups }, vector: BALLOONS, mask: maskTo(400) })]);
    // 테두리는 가린 곳에서 끊겨 둘로 나뉜다.
    expect(kinds(elements)).toEqual(["image", "line", "line", "bubble", "text"]);
    for (const line of elements.slice(1, 3) as readonly DrawEl[]) expect(Math.max(...line.points.filter((_value, at) => at % 2 === 0))).toBeLessThan(402);
    expect(elements.slice(3)).toMatchObject([{ text: "하나" }, { text: "둘" }]);
    expect(skipped.map(({ reason }) => reason)).toEqual(expect.arrayContaining(["글자에는 마스크나 클리핑을 적용할 수 없어 가린 글자까지 가져왔어요."]));
  });

  it("마스크가 닿지 않는 말풍선은 그대로 둔다", async () => {
    const { elements, skipped } = await convert([clipLayer({ index: 0, kind: "text", text: { groups }, vector: BALLOONS, mask: maskTo(600) })]);
    expect(kinds(elements)).toEqual(["bubble", "bubble"]);
    expect(skipped).toEqual([]);
  });

  it("모두 가려진 말풍선과 글자는 숨겨 둔다", async () => {
    const outside = clipTextGroup("밖", { imageOrigin: { x: 700, y: 30 } });
    const { elements, skipped } = await convert([clipLayer({ index: 0, kind: "text", text: { groups: [...groups, outside] }, vector: BALLOONS, mask: maskTo(250) })]);
    expect(elements.map((element) => [element.type, element.hidden === true])).toEqual([["bubble", false], ["bubble", true], ["text", true]]);
    expect(skipped.map(({ reason }) => reason)).toEqual(["마스크나 클리핑에 모두 가려진 글자는 숨겨 두었어요."]);
  });

  it("텍스트 레이어는 한 장으로 합쳐 위 레이어를 자르는 기준이 된다. 합칠 수 없는데 글자의 모양도 모르면 자르지 않는다", async () => {
    const image = clipLayer({ index: 0, kind: "raster", extent: { x: 0, y: 0, width: 1, height: 1 }, pixels: new Uint8Array(4), storedBlocks: 1, clipToBelow: true, clipBase: 1 });
    const layers = [image, clipLayer({ index: 1, kind: "text", text: { groups }, vector: BALLOONS })];
    const result = await convert(layers);
    expect(result.elements.map((element) => [element.type, element.clipBelow === true, clipCompositePathOf(result, element)])).toEqual([["bubble", false, [{}]], ["bubble", false, [{}]], ["image", true, []]]);
    expect(result.skipped).toEqual([]);
    const deep = await convert(clipWithinDeepFolders(layers));
    expect(deep.elements.at(-1)).toMatchObject({ type: "image", clipBelow: undefined, maskSrc: undefined });
    expect(deep.skipped.map(({ reason }) => reason)).toContain("클리핑의 기준이 된 레이어의 모양을 알 수 없어 자르지 않고 가져왔어요.");
  });

  it("글자가 모두 가려진 기준에는 잇지 않는다. Studio는 기준이 숨으면 자르지 않고 보여 준다", async () => {
    const image = clipLayer({ index: 0, kind: "raster", extent: { x: 0, y: 0, width: 1, height: 1 }, pixels: new Uint8Array(4), storedBlocks: 1, clipToBelow: true, clipBase: 1 });
    const outside = [clipTextGroup("밖", { imageOrigin: { x: 700, y: 30 } }), clipTextGroup("밖", { imageOrigin: { x: 800, y: 30 } })];
    const { elements } = await convert([image, clipLayer({ index: 1, kind: "text", text: { groups: outside }, mask: maskTo(250), extent: { x: 700, y: 30, width: 1, height: 1 }, pixels: new Uint8Array(4), storedBlocks: 1 })]);
    expect(elements.map(({ type, hidden, clipBelow }) => [type, hidden === true, clipBelow === true])).toEqual([["text", true, false], ["text", true, false], ["image", false, false]]);
    expect(elements.at(-1)).toMatchObject({ maskSrc: expect.any(String) });
  });

  it("글자를 읽지 못했으면 그려 둔 그림을 쓰고, 빈 글만 있으면 아무것도 두지 않는다", async () => {
    const extent = { x: 0, y: 0, width: 1, height: 1 };
    const drawn = await convert([clipLayer({ index: 0, kind: "text", text: { groups: [] }, extent, pixels: new Uint8Array(4), storedBlocks: 1 })]);
    expect(kinds(drawn.elements)).toEqual(["image"]);
    expect(drawn.skipped.map(({ reason }) => reason)).toEqual(["글자 내용을 읽지 못해 그린 글자 이미지로 가져왔어요."]);
    expect((await convert([clipLayer({ index: 0, kind: "text" })])).skipped.map(({ reason }) => reason)).toEqual(["글자 내용을 읽지 못해 가져오지 않았어요."]);
    expect(await convert([clipLayer({ index: 0, kind: "text", text: { groups: [clipTextGroup(" ")] } })])).toMatchObject({ elements: [], skipped: [] });
  });

  it("합칠 수 없는 텍스트 레이어에 맞춰 자른 레이어는 글자와 말풍선이 있는 곳에 보인다", async () => {
    // 글자 그림은 (600, 0)의 한 화소뿐이고, 말풍선 둘은 0~200과 300~500이다.
    const glyph = { extent: { x: 600, y: 0, width: 1, height: 1 }, data: Uint8Array.of(0, 0, 0, 255) };
    const image = { extent: { x: 0, y: 0, width: 1000, height: 100 }, data: new Uint8Array(1000 * 100 * 4).fill(255) };
    const pictures: { readonly width: number; readonly rgba: Uint8Array }[] = [];
    const layers = clipWithinDeepFolders([
      clipLayer({ index: 0, kind: "raster", name: "그림", extent: image.extent, storedBlocks: 1, clipToBelow: true, clipBase: 1 }),
      clipLayer({ index: 1, kind: "text", name: "글자", text: { groups }, vector: BALLOONS, extent: glyph.extent, storedBlocks: 1 }),
    ]);
    const indexOf = (name: string): number => layers.findIndex((layer) => layer.name === name);
    const { elements } = await convert(
      layers,
      {
        mediaByLayerIndex: new Map([[indexOf("그림"), { pixels: image }], [indexOf("글자"), { pixels: glyph }]]),
        encodeRgba: async (rgba, width) => {
          pictures.push({ width, rgba: rgba.slice() });
          return `data:image/png;base64,${pictures.length}`;
        },
      },
    );
    const clipped = elements.at(-1);
    expect(clipped).toMatchObject({ type: "image", clipBelow: undefined });
    const mask = pictures.at(clipped?.type === "image" ? Number(clipped.maskSrc?.split(",")[1]) - 1 : -1)!;
    const shownAt = (x: number): boolean => mask.rgba[(Math.floor((x / 1000) * mask.width) + mask.width * 25) * 4 + 3]! > 0;
    expect([100, 250, 400, 550].map(shownAt)).toEqual([true, false, true, false]);
    // 글자 그림의 화소는 맨 윗줄에 있다.
    expect(mask.rgba[Math.floor((600 / 1000) * mask.width) * 4 + 3]).toBeGreaterThan(0);
  });
});
