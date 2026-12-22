import { describe, expect, it } from "vitest";

import { FIXTURE_ROOT_ID, fixtureMipmapId, type FixtureLayer } from "../../../../tests/corpus/formats/chunked-sqlite-document-fixtures";
import { codes, importSpec, maskOf, rasterLayer } from "../../../../tests/corpus/formats/chunked-sqlite-document-test-kit";
import { encodeStoredValues, timelineDocument, type MotionClipSpec, type TimelineItemSpec, type TimelineRun } from "../../../../tests/corpus/formats/chunked-sqlite-motion-fixtures";
import { CLIP_BY_DESIGN_UNSUPPORTED_CODES } from "../chunked-sqlite-document";
import { applyClipTimelineTransform, clipLayerOpacityRaw, clipTimelineTransform, invertClipTimelineTransform } from "../chunked-sqlite-keyframe";

import type { ClipDocumentImportOptions, ClipDocumentImportResult, ClipLayer } from "../chunked-sqlite-document";
import type { ClipTimelineItem } from "../chunked-sqlite-timeline";

const item = (kind: number, values: Readonly<Record<string, readonly number[]>>): ClipTimelineItem => ({
  kind,
  active: true,
  values: new Map(Object.entries(values).map(([name, numbers]) => [name, { numbers, tag: null }])),
});

describe("clipTimelineTransform", () => {
  const values = { ImageCenter: [10, 20], ImagePosition: [30, 45], ImageAspectScale: [200, 50], ImageRotation: [90], MaskCenter: [1, 2], MaskPosition: [3, 4] };
  const image = { center: { x: 10, y: 20 }, position: { x: 30, y: 45 }, scaleX: 2, scaleY: 0.5, rotationDegrees: 90 };

  it("그림과 마스크의 값을 따로 읽고, 배율은 1을 원래 크기로 바꾼다", () => {
    expect(clipTimelineTransform(item(2001, values))).toEqual(image);
    expect(clipTimelineTransform(item(2001, values), "mask")).toEqual({ center: { x: 1, y: 2 }, position: { x: 3, y: 4 }, scaleX: 1, scaleY: 1, rotationDegrees: 0 });
  });

  it("캔버스의 그림에 걸리는 종류만 변환을 갖는다", () => {
    const kinds = [1000, 2000, 2001, 2002, 2003, 2005, 4001];
    expect(kinds.filter((kind) => clipTimelineTransform(item(kind, values)) !== null)).toEqual([1000, 2000, 2001, 2002]);
  });

  it("수가 하나인 배율은 두 축에 쓰고, 빠진 값은 CSP의 시작값을 쓴다", () => {
    expect(clipTimelineTransform(item(1000, { ImageScale: [150] }))).toEqual({ center: { x: 0, y: 0 }, position: { x: 0, y: 0 }, scaleX: 1.5, scaleY: 1.5, rotationDegrees: 0 });
    expect(clipTimelineTransform(item(1000, { ImagePosition: [7] }))).toEqual({ center: { x: 0, y: 0 }, position: { x: 7, y: 0 }, scaleX: 1, scaleY: 1, rotationDegrees: 0 });
  });

  it("변환 값이 없거나 유한하지 않은 수가 있으면 null이다", () => {
    expect(clipTimelineTransform(item(2001, { Opacity: [50] }))).toBeNull();
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY]) expect(clipTimelineTransform(item(2001, { ...values, ImageCenter: [10, bad] }))).toBeNull();
  });
});

describe("applyClipTimelineTransform", () => {
  const transform = { center: { x: 10, y: 20 }, position: { x: 100, y: 200 }, scaleX: 2, scaleY: 0.5, rotationDegrees: 90 };

  it("중심을 위치로 보내고, 키운 뒤 화면에서 시계 방향으로 돌린다", () => {
    expect(applyClipTimelineTransform(transform, { x: 10, y: 20 })).toEqual({ x: 100, y: 200 });
    // 오른쪽으로 1 → 2배가 되어 아래로 2, 아래로 1 → 절반이 되어 왼쪽으로 0.5.
    const right = applyClipTimelineTransform(transform, { x: 11, y: 20 });
    const below = applyClipTimelineTransform(transform, { x: 10, y: 21 });
    expect([right.x, right.y, below.x, below.y].map((value) => Math.round(value * 1e9) / 1e9)).toEqual([100, 202, 99.5, 200]);
  });

  it("되돌리면 원래 점이고, 배율이 0이면 유한하지 않다", () => {
    const slanted = { ...transform, rotationDegrees: 33 };
    const back = invertClipTimelineTransform(slanted, applyClipTimelineTransform(slanted, { x: -7, y: 3.5 }));
    expect(back.x).toBeCloseTo(-7, 9);
    expect(back.y).toBeCloseTo(3.5, 9);
    expect(Number.isFinite(invertClipTimelineTransform({ ...transform, scaleX: 0 }, { x: 0, y: 0 }).x)).toBe(false);
  });
});

describe("clipLayerOpacityRaw", () => {
  const row = { opacity: 200, keyframeEnabled: true };

  it("키프레임이 켜진 레이어는 백분율을 256단계로 바꾼 값을 쓴다", () => {
    expect(clipLayerOpacityRaw(row, item(2001, { Opacity: [21.875] }))).toBe(56);
    expect(clipLayerOpacityRaw(row, item(1000, { Opacity: [100] }))).toBe(256);
  });

  it("키프레임이 꺼져 있거나 값이 없거나 캔버스에 걸리지 않는 종류면 저장된 값을 쓴다", () => {
    expect(clipLayerOpacityRaw({ ...row, keyframeEnabled: false }, item(2001, { Opacity: [50] }))).toBe(200);
    expect(clipLayerOpacityRaw(row, item(2001, {}))).toBe(200);
    expect(clipLayerOpacityRaw(row, item(2005, { Opacity: [50] }))).toBe(200);
    expect(clipLayerOpacityRaw(row, item(2001, { Opacity: [Number.NaN] }))).toBe(200);
    expect(clipLayerOpacityRaw(row, undefined)).toBe(200);
  });
});

// ---------------------------------------------------------------------------
// 문서에서 읽기
// ---------------------------------------------------------------------------

const COLUMNS = [
  "TimeLineLayerKeyFrameEnabled",
  "TimeLineOriginalMipmap",
  "TimeLineRenderOriginalOffsetX",
  "TimeLineRenderOriginalOffsetY",
  "ResizableOriginalMipmap",
  "TimeLineOriginalMaskMipmap",
  "TimeLineMaskOriginalOffsetX",
  "TimeLineMaskOriginalOffsetY",
] as const;
type KeyframeCells = Partial<Record<(typeof COLUMNS)[number], number>>;

/** 키프레임 열을 만들고 레이어마다 값을 넣는다. */
const keyframeCells =
  (cells: ReadonlyMap<number, KeyframeCells>) =>
  (run: TimelineRun): void => {
    for (const name of COLUMNS) run(`ALTER TABLE Layer ADD COLUMN ${name} INTEGER`);
    for (const [id, values] of cells) for (const [name, value] of Object.entries(values)) run(`UPDATE Layer SET ${name} = ? WHERE MainId = ?`, value, id);
  };

/** 30은 다른 레이어의 "변환 전 그림"으로 쓰는 원본이다. 앞에서 뒤 순서로 20, 10{12, 11}, 30. */
const LAYERS: readonly FixtureLayer[] = [
  { id: FIXTURE_ROOT_ID, folder: true, children: [30, 10, 20] },
  { id: 10, name: "폴더", folder: true, children: [11, 12] },
  rasterLayer(11, "아래 셀", 4, 3, { offset: [1, 2] }),
  rasterLayer(12, "위 셀", 4, 3),
  rasterLayer(20, "움직이는 그림", 4, 3, { offset: [10, 20], renderOffset: [-10, -20], mask: maskOf(4, 3), maskOffset: [2, 3], maskRenderOffset: [50, 60] }),
  rasterLayer(30, "원본", 5, 7, { mask: maskOf(6, 2) }),
];
const ORIGINAL = fixtureMipmapId(30, "render");
const ORIGINAL_MASK = fixtureMipmapId(30, "mask");
/** 가운데 (10, 20)을 (30, 45)로 옮기는 구간. */
const MOVE: MotionClipSpec = { time: [0, 60], values: [{ name: "ImageCenter", value: [10, 20] }, { name: "ImagePosition", value: [30, 45] }] };
const MOVED = { center: { x: 10, y: 20 }, position: { x: 30, y: 45 }, scaleX: 1, scaleY: 1, rotationDegrees: 0 };

const read = (items: readonly TimelineItemSpec[], cells: Readonly<Record<number, KeyframeCells>>, options: Partial<ClipDocumentImportOptions> = {}, frame = 0): Promise<ClipDocumentImportResult> =>
  importSpec(timelineDocument(LAYERS, { items, frame, after: keyframeCells(new Map(Object.entries(cells).map(([id, values]) => [Number(id), values]))) }), options);
const layerOf = (result: ClipDocumentImportResult, id: number): ClipLayer => result.layers.find((layer) => layer.id === id)!;
const transformed = (result: ClipDocumentImportResult): number[] => result.layers.filter((layer) => layer.transform !== null).map((layer) => layer.id);
const samePixels = (left: ClipLayer, right: ClipLayer): boolean => Buffer.from(left.pixels!).equals(Buffer.from(right.pixels!));

describe("키프레임이 켜진 레이어의 그림", () => {
  const enabled: KeyframeCells = { TimeLineLayerKeyFrameEnabled: 1, TimeLineOriginalMipmap: ORIGINAL, TimeLineRenderOriginalOffsetX: 3, TimeLineRenderOriginalOffsetY: 4 };

  it("렌더 대신 변환 전 그림을 읽고, 자리에는 렌더 오프셋 대신 원본 오프셋을 더한다", async () => {
    const result = await read([{ layerId: 20, kind: 2001, double: [MOVE] }], { 20: enabled });
    const layer = layerOf(result, 20);
    expect(layer.transform).toEqual(MOVED);
    expect(layer.extent).toEqual({ x: 13, y: 24, width: 5, height: 7 });
    expect(samePixels(layer, layerOf(result, 30))).toBe(true);
    // 저장된 값은 그대로 싣는다. 마스크는 원본이 없으면 캔버스에 놓인 그대로다.
    expect([layer.placement.renderOffsetX, layer.placement.renderOffsetY]).toEqual([-10, -20]);
    expect([layer.maskTransform, layer.mask?.extent]).toEqual([null, { x: 62, y: 83, width: 4, height: 3 }]);
    expect(codes(result.unsupported)).toEqual(["clip-layer-transform-not-applied"]);
    expect(CLIP_BY_DESIGN_UNSUPPORTED_CODES.has("clip-layer-transform-not-applied")).toBe(true);
  });

  it("픽셀을 풀지 않아도 변환을 싣는다", async () => {
    const result = await read([{ layerId: 20, kind: 2001, double: [MOVE] }], { 20: enabled }, { decodePixels: false });
    expect([layerOf(result, 20).transform, layerOf(result, 20).pixels]).toEqual([MOVED, null]);
  });

  it("현재 프레임에서 곡선의 값을 쓴다", async () => {
    const curves = [{ name: "ImagePosition", axis: "X" as const, frames: [0, 60], values: [10, 70], interpolations: ["Linear", "Linear"] }];
    const result = await read([{ layerId: 20, kind: 2001, double: [{ ...MOVE, time: [0, 60], curves }] }], { 20: enabled }, {}, 12);
    expect(layerOf(result, 20).transform?.position).toEqual({ x: 40, y: 45 });
  });

  it("아무것도 옮기지 않는 변환은 싣지 않고 원본만 읽는다", async () => {
    const still: MotionClipSpec = { time: [0, 60], values: [{ name: "ImageCenter", value: [10, 20] }, { name: "ImagePosition", value: [10, 20] }, { name: "ImageAspectScale", value: [100, 100] }] };
    const result = await read([{ layerId: 20, kind: 2001, double: [still] }], { 20: enabled });
    expect([layerOf(result, 20).transform, layerOf(result, 20).extent]).toEqual([null, { x: 13, y: 24, width: 5, height: 7 }]);
    expect(result.unsupported).toEqual([]);
    // 한 축이라도 크기가 다르거나 돌면 옮기는 변환이다.
    for (const extra of [{ name: "ImageAspectScale", value: [100, 101] }, { name: "ImageAspectScale", value: [101, 100] }, { name: "ImageRotation", value: 1 }]) {
      const values = [...still.values!.filter(({ name }) => name !== extra.name), extra];
      expect(transformed(await read([{ layerId: 20, kind: 2001, double: [{ ...still, values }] }], { 20: enabled }))).toEqual([20]);
    }
  });

  it("원본이 없으면 이미 변환된 렌더를 읽고 변환은 싣지 않는다", async () => {
    const result = await read([{ layerId: 20, kind: 2001, double: [MOVE] }], { 20: { TimeLineLayerKeyFrameEnabled: 1 } });
    expect([layerOf(result, 20).transform, layerOf(result, 20).extent]).toEqual([null, { x: 0, y: 0, width: 4, height: 3 }]);
  });

  it("키프레임이 꺼진 레이어와 항목이 없는 레이어는 렌더를 읽는다", async () => {
    const items: readonly TimelineItemSpec[] = [{ layerId: 20, kind: 2001, double: [MOVE] }];
    const cases = [
      await read(items, { 20: { ...enabled, TimeLineLayerKeyFrameEnabled: 0 } }),
      await read([{ layerId: 30, kind: 2003, double: [{ time: [0, 60] }] }], { 20: enabled }),
    ];
    for (const result of cases) expect([layerOf(result, 20).transform, layerOf(result, 20).extent?.width]).toEqual([null, 4]);
  });

  it("화상 소재의 원본은 키프레임이 켜졌을 때만 쓴다", async () => {
    const material: KeyframeCells = { ResizableOriginalMipmap: ORIGINAL };
    const items: readonly TimelineItemSpec[] = [{ layerId: 20, kind: 2001, double: [MOVE] }];
    expect(layerOf(await read(items, { 20: material }), 20).extent?.width).toBe(4);
    const result = await read(items, { 20: { ...material, TimeLineLayerKeyFrameEnabled: 1 } });
    expect([layerOf(result, 20).transform, layerOf(result, 20).extent]).toEqual([MOVED, { x: 10, y: 20, width: 5, height: 7 }]);
    // 둘 다 있으면 타임라인의 원본이 먼저다.
    const both = await read(items, { 20: { ...enabled, ResizableOriginalMipmap: fixtureMipmapId(11, "render") } });
    expect(layerOf(both, 20).extent?.width).toBe(5);
  });
});

describe("마스크의 변환", () => {
  const masked: KeyframeCells = { TimeLineLayerKeyFrameEnabled: 1, TimeLineOriginalMaskMipmap: ORIGINAL_MASK, TimeLineMaskOriginalOffsetX: 5, TimeLineMaskOriginalOffsetY: 6 };
  const values = [...MOVE.values!, { name: "MaskCenter", value: [1, 2] }, { name: "MaskPosition", value: [4, 8] }];

  it("마스크의 원본이 있으면 그것을 읽고 마스크의 값으로 만든 변환을 싣는다", async () => {
    const result = await read([{ layerId: 20, kind: 2001, double: [{ ...MOVE, values }] }], { 20: masked });
    const layer = layerOf(result, 20);
    expect(layer.maskTransform).toEqual({ center: { x: 1, y: 2 }, position: { x: 4, y: 8 }, scaleX: 1, scaleY: 1, rotationDegrees: 0 });
    expect(layer.mask?.extent).toEqual({ x: 17, y: 29, width: 6, height: 2 });
    // 그림의 원본이 없으므로 그림의 변환은 싣지 않는다.
    expect(layer.transform).toBeNull();
    expect(codes(result.unsupported)).toEqual(["clip-layer-transform-not-applied"]);
  });

  it("마스크의 값이 없으면 저장된 마스크를 그대로 읽는다", async () => {
    const result = await read([{ layerId: 20, kind: 2001, double: [MOVE] }], { 20: masked });
    expect([layerOf(result, 20).maskTransform, layerOf(result, 20).mask?.extent]).toEqual([null, { x: 62, y: 83, width: 4, height: 3 }]);
  });
});

describe("폴더의 변환", () => {
  const cel: KeyframeCells = { TimeLineOriginalMipmap: ORIGINAL, TimeLineOriginalMaskMipmap: ORIGINAL_MASK };

  it("키프레임이 켜진 폴더는 폴더에만 변환을 싣고 안의 레이어는 그대로 둔다", async () => {
    const result = await read([{ layerId: 10, kind: 1000, double: [MOVE] }], { 10: { TimeLineLayerKeyFrameEnabled: 1 }, 11: cel });
    expect(transformed(result)).toEqual([10]);
    expect(layerOf(result, 10).transform).toEqual(MOVED);
    expect(layerOf(result, 11).extent).toEqual({ x: 1, y: 2, width: 4, height: 3 });
  });

  it("애니메이션 폴더의 변환은 폴더가 아니라 원본이 있는 셀마다 싣는다", async () => {
    const own: MotionClipSpec = { time: [0, 60], values: [{ name: "ImagePosition", value: [1, 1] }] };
    const items: readonly TimelineItemSpec[] = [{ layerId: 10, kind: 2000, double: [MOVE] }, { layerId: 11, kind: 2001, double: [own] }];
    const result = await read(items, { 10: { TimeLineLayerKeyFrameEnabled: 1 }, 11: { ...cel, TimeLineLayerKeyFrameEnabled: 1 }, 12: { ResizableOriginalMipmap: ORIGINAL } });
    expect(transformed(result)).toEqual([11]);
    // 셀 자신의 항목이 아니라 폴더의 값을 쓴다.
    expect([layerOf(result, 11).transform, layerOf(result, 11).maskTransform]).toEqual([MOVED, MOVED]);
    expect(layerOf(result, 11).extent).toEqual({ x: 1, y: 2, width: 5, height: 7 });
  });

  it("애니메이션 폴더에 변환이 없으면 셀 자신의 변환도 쓰지 않는다", async () => {
    const items: readonly TimelineItemSpec[] = [{ layerId: 10, kind: 2000, double: [{ time: [0, 60] }] }, { layerId: 11, kind: 2001, double: [MOVE] }];
    const result = await read(items, { 10: { TimeLineLayerKeyFrameEnabled: 1 }, 11: { ...cel, TimeLineLayerKeyFrameEnabled: 1 } });
    expect(transformed(result)).toEqual([]);
    expect(layerOf(result, 11).extent?.width).toBe(4);
  });

  it("셀이 폴더면 그 안의 레이어도 애니메이션 폴더의 변환을 쓴다", async () => {
    const layers: readonly FixtureLayer[] = [
      { id: FIXTURE_ROOT_ID, folder: true, children: [30, 40] },
      { id: 40, folder: true, children: [10] },
      ...LAYERS.filter(({ id }) => [10, 11, 12, 30].includes(id)),
    ];
    const items: readonly TimelineItemSpec[] = [{ layerId: 40, kind: 2002, double: [MOVE] }];
    const cells = new Map<number, KeyframeCells>([[40, { TimeLineLayerKeyFrameEnabled: 1 }], [11, cel]]);
    const result = await importSpec(timelineDocument(layers, { items, after: keyframeCells(cells) }));
    expect(transformed(result)).toEqual([11]);
  });
});

describe("내용을 따로 읽는 레이어", () => {
  it("원본 그림이 없어도 변환을 싣고, 불투명도는 현재 프레임의 값이다", async () => {
    const layers = LAYERS.map((layer): FixtureLayer => (layer.id === 20 ? { id: 20, name: "벡터", overrides: { VectorNormalType: 0, VectorNormalStrokeIndex: 1 }, opacity: 256 } : layer));
    const values = [...MOVE.values!, { name: "Opacity", value: 50 }];
    const items: readonly TimelineItemSpec[] = [{ layerId: 20, kind: 2001, double: [{ ...MOVE, values }], stored: encodeStoredValues([]) }];
    const result = await importSpec(timelineDocument(layers, { items, after: keyframeCells(new Map([[20, { TimeLineLayerKeyFrameEnabled: 1 }]])) }));
    const layer = layerOf(result, 20);
    expect([layer.kind, layer.transform, layer.opacity, layer.opacityRaw]).toEqual(["vector", MOVED, 0.5, 256]);
  });
});
