import { describe, expect, it } from "vitest";

import { FIXTURE_ROOT_ID, fixtureMipmapId, type FixtureLayer, type FixtureSqlValue } from "../../../../tests/corpus/formats/chunked-sqlite-document-fixtures";
import { codes, importSpec, rasterLayer, sameBytes } from "../../../../tests/corpus/formats/chunked-sqlite-document-test-kit";
import { timelineDocument, type MotionClipSpec, type TimelineItemSpec } from "../../../../tests/corpus/formats/chunked-sqlite-motion-fixtures";
import { CLIP_BY_DESIGN_UNSUPPORTED_CODES } from "../chunked-sqlite-document";
import { CLIP_MATERIAL_INFO_MAX_BYTES, clipMaterialPlacement, parseClipMaterialInfo, type ClipMaterialInfo } from "../chunked-sqlite-material";

import type { ClipDocumentImportOptions, ClipDocumentImportResult, ClipLayer } from "../chunked-sqlite-document";

interface MaterialSpec {
  readonly headerLength?: number;
  readonly pointLength?: number;
  readonly count?: number;
  readonly shape?: number;
  readonly tile?: number;
  readonly pattern?: number;
  readonly size?: readonly [number, number];
  readonly scale?: readonly [number, number];
  readonly rotation?: number;
  readonly position?: readonly [number, number];
  readonly center?: readonly [number, number];
  readonly quality?: number;
  readonly reducesPerspective?: number;
  readonly points?: readonly (readonly [number, number])[];
  /** BLOB을 이 길이로 자르거나 늘인다. */
  readonly length?: number;
}

const CORNERS = [[1, 2], [31, 2], [1, 42], [31, 42]] as const;

/** `ResizableImageInfo` BLOB. 정한 것이 없으면 30×40 원본을 (16, 22)에 놓는다. */
function encodeMaterial({
  headerLength = 120,
  pointLength = 16,
  points = CORNERS,
  count = points.length,
  shape = 0,
  tile = 0,
  pattern = 0,
  size = [30, 40],
  scale = [1, 1],
  rotation = 0,
  position = [16, 22],
  center = [15, 20],
  quality = 5,
  reducesPerspective = 0,
  length = headerLength + points.length * pointLength,
}: MaterialSpec = {}): Uint8Array {
  const bytes = new Uint8Array(Math.max(length, 120 + points.length * pointLength + 16));
  const view = new DataView(bytes.buffer);
  [headerLength, pointLength, count, shape, tile, pattern, 2, 2, ...size].forEach((value, index) => view.setUint32(index * 4, value));
  [...scale, rotation, ...position, ...center].forEach((value, index) => view.setFloat64(40 + index * 8, value));
  [quality, 0, 0, 0, 0, reducesPerspective].forEach((value, index) => view.setUint32(96 + index * 4, value));
  points.forEach(([x, y], index) => {
    view.setFloat64(headerLength + index * pointLength, x);
    view.setFloat64(headerLength + index * pointLength + 8, y);
  });
  return bytes.slice(0, length);
}

const settingOf = (spec: MaterialSpec): ClipMaterialInfo => {
  const { setting, issue } = parseClipMaterialInfo(encodeMaterial(spec));
  if (setting === null) throw new Error(issue?.message);
  return setting;
};

describe("parseClipMaterialInfo", () => {
  it("놓기 정보의 칸을 모두 읽는다", () => {
    const cell = encodeMaterial({ shape: 1, tile: 1, pattern: 0x13, scale: [0.5, -2], rotation: 33.5 });
    expect(cell.byteLength).toBe(184);
    expect(parseClipMaterialInfo(cell)).toEqual({
      setting: {
        shape: "place",
        shapeCode: 1,
        tile: { across: true, down: true, fold: true, flip: null },
        width: 30,
        height: 40,
        scaleX: 0.5,
        scaleY: -2,
        rotationDegrees: 33.5,
        center: { x: 15, y: 20 },
        position: { x: 16, y: 22 },
        qualityCode: 5,
        reducesPerspective: false,
        columns: 2,
        rows: 2,
        vertices: CORNERS.map(([x, y]) => ({ x, y })),
      },
      issue: null,
    });
  });

  it("종류 번호 0은 CSP가 회전을 쓰지 않는다", () => {
    expect(settingOf({ shape: 0, rotation: 45 }).rotationDegrees).toBe(0);
    expect(settingOf({ shape: 2, rotation: 45 }).rotationDegrees).toBe(45);
  });

  it("변형의 종류를 가리고, 모르는 번호는 번호만 남긴다", () => {
    expect([0, 1, 2, 3, 4, 5].map((shape) => settingOf({ shape }).shape)).toEqual(["place", "place", "perspective", "mesh", "puppet", null]);
    expect(settingOf({ shape: 5 }).shapeCode).toBe(5);
  });

  const tiles: readonly { readonly name: string; readonly tile: number; readonly pattern: number; readonly expected: ClipMaterialInfo["tile"] }[] = [
    { name: "꺼진 타일", tile: 0, pattern: 0x33, expected: null },
    { name: "방식이 없는 타일", tile: 1, pattern: 0, expected: null },
    { name: "모르는 비트만 있는 타일", tile: 1, pattern: 0x44, expected: null },
    { name: "되풀이 없는 되접기", tile: 1, pattern: 0x10, expected: null },
    { name: "세로로 되풀이", tile: 1, pattern: 0x1, expected: { across: false, down: true, fold: false, flip: null } },
    { name: "가로로 되풀이", tile: 1, pattern: 0x2, expected: { across: true, down: false, fold: false, flip: null } },
    { name: "가로로 되풀이하며 뒤집기", tile: 1, pattern: 0x22, expected: { across: true, down: false, fold: false, flip: "horizontal" } },
    { name: "세로로 되풀이하며 뒤집기", tile: 1, pattern: 0x21, expected: { across: false, down: true, fold: false, flip: "vertical" } },
    { name: "되풀이 없이 뒤집기", tile: 1, pattern: 0x20, expected: { across: false, down: false, fold: false, flip: "vertical" } },
    { name: "되접기와 뒤집기가 함께면 되접기", tile: 1, pattern: 0x33, expected: { across: true, down: true, fold: true, flip: null } },
  ];
  it.each(tiles)("$name", ({ tile, pattern, expected }) => {
    expect(settingOf({ tile, pattern }).tile).toEqual(expected);
  });

  it("머리가 짧은 옛 정보에 없는 칸은 CSP의 기본값을 쓴다", () => {
    // 품질과 원근 칸이 있어야 할 자리에 이미 점이 있다.
    const old = settingOf({ headerLength: 96 });
    expect([old.qualityCode, old.reducesPerspective, old.vertices[3]]).toEqual([3, true, { x: 31, y: 42 }]);
    const middle = settingOf({ headerLength: 116, quality: 1 });
    expect([middle.qualityCode, middle.reducesPerspective]).toEqual([1, true]);
    // 점이 없어 BLOB이 머리의 마지막 칸에서 끝나도 그 칸까지 읽는다.
    expect(settingOf({ headerLength: 96, length: 96, points: [], pointLength: 0 }).qualityCode).toBe(3);
    expect(settingOf({ headerLength: 100, length: 100, points: [], pointLength: 0, quality: 1 }).qualityCode).toBe(1);
    expect(settingOf({ reducesPerspective: 7 }).reducesPerspective).toBe(true);
  });

  it("점은 적힌 간격으로 읽고, 점이 없어도 읽는다", () => {
    expect(settingOf({ pointLength: 24 }).vertices).toEqual(CORNERS.map(([x, y]) => ({ x, y })));
    // 마지막 점 뒤의 빈 칸은 없어도 된다.
    expect(settingOf({ pointLength: 24, length: 120 + 24 * 3 + 16 }).vertices).toHaveLength(4);
    expect(settingOf({ points: [], pointLength: 0 }).vertices).toEqual([]);
  });

  const broken: readonly { readonly name: string; readonly cell: Parameters<typeof parseClipMaterialInfo>[0]; readonly message: string }[] = [
    { name: "BLOB이 아닌 칸", cell: "글자", message: "BLOB이 아니다" },
    { name: "빈 칸", cell: null, message: "BLOB이 아니다" },
    { name: "머리보다 짧은 BLOB", cell: encodeMaterial({ length: 95 }), message: "머리(96바이트)보다 짧다(95바이트)" },
    { name: "너무 작은 머리 길이", cell: encodeMaterial({ headerLength: 95 }), message: "머리 길이 95가 BLOB 길이" },
    { name: "BLOB보다 긴 머리", cell: encodeMaterial({ length: 119 }), message: "머리 길이 120가 BLOB 길이 119와 맞지 않는다" },
    { name: "BLOB을 벗어나는 점", cell: encodeMaterial({ length: 183 }), message: "점 4개(하나에 16바이트)가 BLOB 안에 들지 않는다" },
    { name: "터무니없는 점 개수", cell: encodeMaterial({ count: 0xffff_ffff }), message: "점 4294967295개" },
    { name: "너무 짧은 점", cell: encodeMaterial({ pointLength: 8, points: [[1, 2]] }), message: "점 1개(하나에 8바이트)" },
    { name: "유한하지 않은 회전", cell: encodeMaterial({ rotation: Number.NaN }), message: "유한하지 않은 수가 있다" },
    { name: "유한하지 않은 점", cell: encodeMaterial({ points: [...CORNERS.slice(0, 3), [1, Number.POSITIVE_INFINITY]] }), message: "유한하지 않은 수가 있다" },
  ];
  it.each(broken)("$name: 읽지 않고 까닭을 남긴다", ({ cell, message }) => {
    const { setting, issue } = parseClipMaterialInfo(cell);
    expect(setting).toBeNull();
    expect(issue).toMatchObject({ code: "clip-layer-material-info-invalid", resource: false });
    expect(issue?.message).toContain(message);
  });

  it("한도를 넘는 BLOB은 자원 문제로 남긴다", () => {
    expect(parseClipMaterialInfo(encodeMaterial({ length: CLIP_MATERIAL_INFO_MAX_BYTES })).setting).not.toBeNull();
    expect(parseClipMaterialInfo(encodeMaterial({ length: CLIP_MATERIAL_INFO_MAX_BYTES + 1 }))).toMatchObject({ setting: null, issue: { code: "clip-layer-material-info-too-large", resource: true } });
  });
});

describe("clipMaterialPlacement", () => {
  it("레이어 화소 좌표의 기준점과 자리를 캔버스 좌표로 옮긴다", () => {
    expect(clipMaterialPlacement(settingOf({ shape: 1, scale: [2, 3], rotation: 7 }), { x: 100, y: -50 })).toEqual({
      center: { x: 115, y: -30 },
      position: { x: 116, y: -28 },
      scaleX: 2,
      scaleY: 3,
      rotationDegrees: 7,
    });
  });
});

// ---------------------------------------------------------------------------
// 문서에서 읽기
// ---------------------------------------------------------------------------

type Cells = Readonly<Record<number, Readonly<Record<string, FixtureSqlValue>>>>;

const COLUMNS = ["ResizableOriginalMipmap", "TimeLineLayerKeyFrameEnabled", "TimeLineOriginalMipmap", "TimeLineRenderOriginalOffsetX", "TimeLineRenderOriginalOffsetY"];
/** 30은 소재의 원본으로 쓰는 그림이다. 앞에서 뒤 순서로 20, 10{11}, 30. */
const LAYERS: readonly FixtureLayer[] = [
  { id: FIXTURE_ROOT_ID, folder: true, children: [30, 10, 20] },
  { id: 10, name: "폴더", folder: true, children: [11] },
  rasterLayer(11, "폴더 안의 소재", 4, 3, { offset: [7, 8], overrides: { ResizableImageInfo: encodeMaterial() } }),
  rasterLayer(20, "소재", 4, 3, { offset: [10, 20], renderOffset: [-10, -20], overrides: { ResizableImageInfo: encodeMaterial() } }),
  rasterLayer(30, "원본", 5, 7),
];
const ORIGINAL = fixtureMipmapId(30, "render");
const ORIGINAL_SIZE = { width: 5, height: 7 };
const PLACED = { center: { x: 25, y: 40 }, position: { x: 26, y: 42 }, scaleX: 1, scaleY: 1, rotationDegrees: 0 };
/** 가운데 (10, 20)을 (30, 45)로 옮기는 구간. */
const MOVE: MotionClipSpec = { time: [0, 60], values: [{ name: "ImageCenter", value: [10, 20] }, { name: "ImagePosition", value: [30, 45] }] };
const MOVED = { center: { x: 10, y: 20 }, position: { x: 30, y: 45 }, scaleX: 1, scaleY: 1, rotationDegrees: 0 };

const read = (cells: Cells, items: readonly TimelineItemSpec[] = [], options: Partial<ClipDocumentImportOptions> = {}): Promise<ClipDocumentImportResult> =>
  importSpec(
    timelineDocument(LAYERS, {
      items,
      after: (run) => {
        for (const name of COLUMNS) run(`ALTER TABLE Layer ADD COLUMN ${name} INTEGER`);
        for (const [id, values] of Object.entries(cells)) for (const [name, value] of Object.entries(values)) run(`UPDATE Layer SET ${name} = ? WHERE MainId = ?`, value, Number(id));
      },
    }),
    options,
  );
const layerOf = (result: ClipDocumentImportResult, id: number): ClipLayer => result.layers.find((layer) => layer.id === id)!;
/** 레이어 20의 `unsupported` 코드. */
const reported = (result: ClipDocumentImportResult): string[] => codes(result.unsupported.filter(({ path }) => path?.includes("(id 20 ") === true));

describe("이미지 소재 레이어의 그림", () => {
  it("렌더 대신 원본을 읽고, 레이어 오프셋에 놓인 원본의 자리와 놓는 변환을 싣는다", async () => {
    const result = await read({ 20: { ResizableOriginalMipmap: ORIGINAL } });
    const layer = layerOf(result, 20);
    expect(layer.kind).toBe("image-material");
    // 렌더 오프셋은 저장된 렌더의 것이라 더하지 않는다.
    expect(layer.extent).toEqual({ x: 10, y: 20, ...ORIGINAL_SIZE });
    expect(sameBytes(layer.pixels, layerOf(result, 30).pixels!)).toBe(true);
    expect(layer.material).toMatchObject({ shape: "place", width: 30, height: 40, position: { x: 16, y: 22 } });
    expect(layer.material?.original).toEqual({ origin: { x: 10, y: 20 }, placement: PLACED });
    expect(layer.transform).toBeNull();
    expect(result.warnings).toEqual([]);
    expect(reported(result)).toEqual(["clip-layer-material-not-placed"]);
    expect(CLIP_BY_DESIGN_UNSUPPORTED_CODES.has("clip-layer-material-not-placed")).toBe(true);
  });

  it("픽셀을 싱크로 넘길 때도 원본을 넘긴다", async () => {
    const seen: string[] = [];
    await read({ 20: { ResizableOriginalMipmap: ORIGINAL } }, [], { pixelSink: ({ id, extent }) => void seen.push(`${id}: ${extent.x},${extent.y} ${extent.width}x${extent.height}`) });
    expect(seen).toContain("20: 10,20 5x7");
  });

  it("원본이 없으면 저장된 렌더를 읽고, 놓기 정보는 참고로 싣는다", async () => {
    for (const original of [null, 0]) {
      const result = await read({ 20: { ResizableOriginalMipmap: original } });
      const layer = layerOf(result, 20);
      expect([layer.extent, layer.material?.original, layer.material?.width]).toEqual([{ x: 0, y: 0, width: 4, height: 3 }, null, 30]);
      expect(reported(result)).toEqual(["clip-layer-cache-only"]);
    }
  });

  it("놓기 정보를 읽지 못하면 저장된 렌더를 읽고 경고한다", async () => {
    const result = await read({ 20: { ResizableOriginalMipmap: ORIGINAL, ResizableImageInfo: new Uint8Array(12) } });
    const layer = layerOf(result, 20);
    expect([layer.kind, layer.material, layer.extent?.width]).toEqual(["image-material", null, 4]);
    expect(codes(result.warnings)).toEqual(["clip-layer-material-info-invalid"]);
    expect(result.warnings[0]?.path).toContain("(id 20 ");
    expect(reported(result)).toEqual(["clip-layer-cache-only"]);
    // 다른 레이어의 정보는 그대로 읽는다.
    expect(layerOf(result, 11).material?.width).toBe(30);
  });

  it("메시처럼 변형된 소재도 변형하기 전의 원본을 읽는다", async () => {
    const result = await read({ 20: { ResizableOriginalMipmap: ORIGINAL, ResizableImageInfo: encodeMaterial({ shape: 3 }) } });
    expect(layerOf(result, 20).material).toMatchObject({ shape: "mesh", original: { placement: PLACED } });
    expect(layerOf(result, 20).extent?.width).toBe(5);
  });
});

describe("키프레임과 이미지 소재", () => {
  const items: readonly TimelineItemSpec[] = [{ layerId: 20, kind: 2001, double: [MOVE] }];
  const enabled = { ResizableOriginalMipmap: ORIGINAL, TimeLineLayerKeyFrameEnabled: 1 };

  it("자기 키프레임의 변환은 놓기 정보의 변환을 갈음하고, 원본의 자리에는 원본 오프셋을 더한다", async () => {
    const result = await read({ 20: { ...enabled, TimeLineRenderOriginalOffsetX: 3, TimeLineRenderOriginalOffsetY: 4 } }, items);
    const layer = layerOf(result, 20);
    expect(layer.transform).toEqual(MOVED);
    expect(layer.material?.original).toEqual({ origin: { x: 13, y: 24 }, placement: null });
    expect(layer.extent).toEqual({ x: 13, y: 24, ...ORIGINAL_SIZE });
    expect(reported(result)).toEqual(["clip-layer-transform-not-applied", "clip-layer-material-not-placed"]);
  });

  it("키프레임의 변환이 제자리여도 놓기 정보로 돌아가지 않는다", async () => {
    const still: TimelineItemSpec = { layerId: 20, kind: 2001, double: [{ time: [0, 60], values: [{ name: "ImageRotation", value: 0 }] }] };
    const layer = layerOf(await read({ 20: enabled }, [still]), 20);
    expect([layer.transform, layer.material?.original?.placement]).toEqual([null, null]);
  });

  it("키프레임이 꺼져 있으면 놓기 정보로 놓는다", async () => {
    const layer = layerOf(await read({ 20: { ...enabled, TimeLineLayerKeyFrameEnabled: 0 } }, items), 20);
    expect([layer.transform, layer.material?.original?.placement]).toEqual([null, PLACED]);
  });

  it("애니메이션 폴더의 변환은 놓기 정보의 변환 다음에 건다", async () => {
    const cells: Cells = { 10: { TimeLineLayerKeyFrameEnabled: 1 }, 11: { ...enabled, TimeLineRenderOriginalOffsetX: 3 } };
    const layer = layerOf(await read(cells, [{ layerId: 10, kind: 2000, double: [MOVE] }]), 11);
    expect(layer.transform).toEqual(MOVED);
    expect(layer.material?.original).toEqual({
      origin: { x: 7, y: 8 },
      placement: { center: { x: 22, y: 28 }, position: { x: 23, y: 30 }, scaleX: 1, scaleY: 1, rotationDegrees: 0 },
    });
  });

  it("타임라인의 원본이 따로 있으면 이미 놓인 그림이라 놓기 정보를 걸지 않는다", async () => {
    const layer = layerOf(await read({ 20: { ...enabled, ResizableOriginalMipmap: fixtureMipmapId(11, "render"), TimeLineOriginalMipmap: ORIGINAL } }, items), 20);
    expect([layer.transform, layer.material?.original, layer.extent?.width]).toEqual([MOVED, null, 5]);
  });
});
