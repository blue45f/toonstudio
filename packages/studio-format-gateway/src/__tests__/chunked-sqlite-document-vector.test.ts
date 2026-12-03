import { describe, expect, it } from "vitest";

import { buildClipDocument, fixtureVectorExternalId, type FixtureDocumentSpec } from "../../../../tests/corpus/formats/chunked-sqlite-document-fixtures";
import { codeOf, codes, importSpec } from "../../../../tests/corpus/formats/chunked-sqlite-document-test-kit";
import { encodeVectorData } from "../../../../tests/corpus/formats/chunked-sqlite-vector-fixtures";
import { createNodeSqliteOpener, openNodeSqlite, type NodeSqliteCallLog } from "../../../../tests/corpus/formats/node-sqlite-clip-reader";
import { CLIP_DOCUMENT_LIMITS, ClipDocumentError, type ClipLayer, type ClipSqliteDatabase, type ClipSqliteSelect } from "../chunked-sqlite-document";
import { readClipVectorListRows } from "../chunked-sqlite-document-reader";
import { ClipIssueList } from "../chunked-sqlite-issues";
import { readClipVectorLinks } from "../chunked-sqlite-layer-cells";
import { CLIP_VECTOR_SHAPE_TYPES, readClipLayerVectors } from "../chunked-sqlite-vector";

const byId = (layers: readonly ClipLayer[], id: number): ClipLayer => layers.find((layer) => layer.id === id)!;
const stroke = (x: number) => ({ points: [{ x, y: x + 1, pressure: 0.5 }, { x: x + 2, y: x + 3 }] });
const isVectorListRequest = (request: ClipSqliteSelect): boolean => request.table === "VectorObjectList" && request.columns.some((column) => column.name === "VectorData");
/** 레이어 id로 연결 열을 읽는 조회(캔버스로 레이어 행을 읽는 조회는 뺀다). */
const isLinkRequest = (request: ClipSqliteSelect): boolean =>
  request.table === "Layer" && request.where !== undefined && request.where.column !== "CanvasId" && request.columns.some((column) => column.name === "VectorNormalFillIndex");
/** 연결 열 조회마다 [조건 열, 값 수, 한도]. */
const linkShapes = (log: NodeSqliteCallLog): unknown[][] => log.selects.filter(isLinkRequest).map((request) => [request.where?.column, request.where?.in.length, request.limit]);
/** `Layer`에 다른 캔버스(CanvasId 2)의 행을 `count`개 넣는다. 행 ID를 음수로 매겨, MainId가 같을 때 이 캔버스의 행보다 앞에 오게 한다. */
const otherCanvasRows = (mainId: number, count: number): string =>
  `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${count}) INSERT INTO Layer (_PW_ID, MainId, CanvasId, LayerName, LayerType, VectorNormalStrokeIndex) SELECT -i, ${mainId}, 2, 'other', 0, 99 FROM n`;

describe("importChunkedSqliteDocument: 벡터 목록", () => {
  it("벡터 레이어의 목록을 외부 블록에서 읽고, 연결 열로 목록의 역할을 정한다", async () => {
    const result = await importSpec({
      layers: [{ id: 1, children: [2, 3] }, { id: 2, name: "pen", layerType: 0, overrides: { VectorNormalStrokeIndex: 21, VectorNormalFillIndex: 22 } }, { id: 3, name: "plain", layerType: 1 }],
      vectorLists: [
        { id: 21, layerId: 2, data: encodeVectorData([stroke(1), stroke(10)]) },
        { id: 22, layerId: 2, data: encodeVectorData([{ flags: 0x1111, points: [{ x: 0, y: 0 }] }]) },
        { id: 23, layerId: 2, data: encodeVectorData([]) },
      ],
    });

    const pen = byId(result.layers, 2);
    expect(pen.kind).toBe("vector");
    expect(pen.vector?.lists.map((list) => [list.id, list.role, list.objects.length, list.pointCount, list.truncated])).toEqual([
      [21, "stroke", 2, 4, false],
      [22, "fill", 1, 1, false],
      [23, "other", 0, 0, false],
    ]);
    expect([...pen.vector!.lists[0]!.objects[1]!.points.x]).toEqual([10, 12]);
    expect(byId(result.layers, 3).vector).toBeNull();
    expect(result.warnings).toEqual([]);
  });

  it("vectorPointDetails가 참일 때만 점의 나머지 칸을 싣는다(27차 개정, 기본은 null)", async () => {
    const spec: FixtureDocumentSpec = {
      layers: [{ id: 1, children: [2] }, { id: 2, name: "pen", layerType: 0, overrides: { VectorNormalStrokeIndex: 21 } }],
      vectorLists: [{ id: 21, layerId: 2, data: encodeVectorData([{ points: [{ x: 0, y: 0, details: { values: [0.5, 0.25], randomState: 9, tipCounter: 3 } }] }]) }],
    };
    const plain = await importSpec(spec);
    expect(byId(plain.layers, 2).vector?.lists[0]?.objects[0]?.points.details).toBeNull();

    const detailed = await importSpec(spec, { vectorPointDetails: true });
    const details = byId(detailed.layers, 2).vector?.lists[0]?.objects[0]?.points.details;
    expect([details?.values[0], details?.values[1], details?.randomState[0], details?.tipCounter[0]]).toEqual([0.5, 0.25, 9, 3]);
    expect(detailed.warnings).toEqual([]);
  });

  it("텍스트 레이어의 말풍선과 컷 틀 폴더의 칸 모양도 벡터 목록으로 읽는다", async () => {
    const result = await importSpec({
      layers: [
        { id: 1, children: [2, 3] },
        { id: 2, name: "대사", layerType: 0, overrides: { TextLayerString: new TextEncoder().encode("안녕"), VectorNormalBalloonIndex: 31 } },
        { id: 3, name: "컷", folder: true, overrides: { ComicFrameLineMipmap: 5, VectorNormalBalloonIndex: 41 } },
      ],
      vectorLists: [
        { id: 31, layerId: 2, data: encodeVectorData([{ headerSize: 96, shapeType: CLIP_VECTOR_SHAPE_TYPES.balloon, flags: 0x3188, points: [{ x: 0, y: 0 }] }, { headerSize: 96, shapeType: 0x311, points: [{ x: 1, y: 1 }] }]) },
        { id: 41, layerId: 3, data: encodeVectorData([{ headerSize: 96, shapeType: CLIP_VECTOR_SHAPE_TYPES.frame, flags: 0x1118, points: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 50 }, { x: 0, y: 50 }] }]) },
      ],
    });

    const text = byId(result.layers, 2);
    expect(text.kind).toBe("text");
    expect(text.text?.groups[0]?.text).toBe("안녕");
    expect(text.vector?.lists.map((list) => [list.role, list.objects.map((object) => object.shapeType)])).toEqual([["balloon", [0x130, 0x311]]]);
    const frame = byId(result.layers, 3);
    expect(frame.kind).toBe("frame-folder");
    expect(frame.vector?.lists[0]?.objects.map((object) => [object.shapeType, object.closed, object.points.count])).toEqual([[0x410, true, 4]]);
  });

  it("외부 블록이 없으면 컨테이너가 온전할 때는 데이터 없음으로, 아니면 판정할 수 없다고 알린다", async () => {
    const spec: FixtureDocumentSpec = { layers: [{ id: 1, children: [2] }, { id: 2, name: "pen", layerType: 0, overrides: { VectorNormalStrokeIndex: 21 } }], vectorLists: [{ id: 21, layerId: 2 }] };
    const complete = await importSpec(spec);
    expect(byId(complete.layers, 2).vector?.lists).toEqual([{ id: 21, role: "stroke", objects: [], pointCount: 0, truncated: false }]);
    expect(complete.warnings).toEqual([
      { scope: "semantic", code: "clip-vector-external-absent", message: "외부 블록이 컨테이너에 없어 저장된 벡터 데이터가 없는 것으로 보았다", path: 'layers[0] (id 2 "pen") 벡터 목록 21' },
    ]);

    const incomplete = await importSpec({ ...spec, extraChunks: [{ label: "Zzzz", payload: new Uint8Array(4) }] });
    expect(byId(incomplete.layers, 2).vector?.lists[0]).toMatchObject({ objects: [], truncated: true });
    expect(codes(incomplete.warnings)).toContain("clip-vector-external-missing");
  });

  it("VectorData가 NULL이면 조용히 빈 목록이고, 숫자면 외부 ID가 아니라고 알린다", async () => {
    const result = await importSpec({
      layers: [{ id: 1, children: [2] }, { id: 2, name: "pen", layerType: 0 }],
      vectorLists: [
        { id: 21, layerId: 2, vectorDataCell: null },
        { id: 22, layerId: 2, vectorDataCell: 7 },
      ],
    });

    expect(byId(result.layers, 2).vector?.lists.map((list) => [list.id, list.objects.length, list.truncated])).toEqual([
      [21, 0, false],
      [22, 0, true],
    ]);
    expect(codes(result.warnings)).toEqual(["clip-vector-external-invalid"]);
  });

  it("벡터 데이터가 명세와 맞지 않으면 앞의 객체만 쓰고 경고를 레이어·목록 경로와 함께 남긴다", async () => {
    const broken = encodeVectorData([stroke(1), { ...stroke(2), mark4: 70 }]);
    const result = await importSpec({ layers: [{ id: 1, children: [2] }, { id: 2, name: "pen", layerType: 0 }], vectorLists: [{ id: 21, layerId: 2, data: broken }] });

    expect(byId(result.layers, 2).vector?.lists[0]).toMatchObject({ pointCount: 2, truncated: true });
    expect(result.warnings).toEqual([
      { scope: "semantic", code: "clip-vector-header-unexpected", message: "객체 2(위치 264): 머리 +4·+12가 명세의 72·88가 아니다", path: 'layers[0] (id 2 "pen") 벡터 목록 21' },
    ]);
  });

  it("연결 열이 정수가 아니면(글자·BLOB) 연결로 보지 않고, 목록 표에 VectorData 열이 없으면 벡터를 읽지 않는다", async () => {
    const blobLink = await importSpec({
      layers: [{ id: 1, children: [2] }, { id: 2, name: "pen", layerType: 0, overrides: { VectorNormalStrokeIndex: new Uint8Array(40).fill(1) } }],
      vectorLists: [{ id: 21, layerId: 2, data: encodeVectorData([stroke(1)]) }],
    });
    expect(byId(blobLink.layers, 2).vector?.lists[0]?.role).toBe("other");

    const log: NodeSqliteCallLog = { selects: [], tableColumnCalls: 0, closed: false };
    const noColumn = await importSpec({ layers: [{ id: 1, children: [2] }, { id: 2, name: "pen", layerType: 0 }], vectorLayerIds: [2], omitColumns: { VectorObjectList: ["VectorData"] } }, { openSqlite: createNodeSqliteOpener({ log }) });
    expect(byId(noColumn.layers, 2)).toMatchObject({ kind: "vector", vector: null });
    expect(log.selects.some(isVectorListRequest)).toBe(false);
    expect(noColumn.warnings).toEqual([
      { scope: "semantic", code: "clip-vector-list-columns-missing", message: "VectorObjectList에 VectorData 열이 없어 벡터 객체를 읽지 않았다(vector는 null)" },
    ]);

    // LayerId가 없으면 벡터 레이어를 가려내지 못한다. 그것도 알린다.
    const noLayerId = await importSpec({
      layers: [{ id: 1, children: [2] }, { id: 2, name: "pen", layerType: 0, overrides: { VectorNormalStrokeIndex: 21 } }],
      vectorLists: [{ id: 21, layerId: 2, data: encodeVectorData([stroke(1)]) }],
      omitColumns: { VectorObjectList: ["LayerId"] },
    });
    expect(byId(noLayerId.layers, 2).vector).toBeNull();
    expect(noLayerId.warnings).toEqual([
      { scope: "semantic", code: "clip-vector-list-columns-missing", message: "VectorObjectList에 LayerId 열이 없어 벡터 레이어를 가려내지 못했다(vector는 null)" },
    ]);
  });

  it("연결 열은 레이어 행과 함께 길이 16으로 읽어 잘못 든 큰 셀이 올라오지 않게 하고, 따로 묻지 않는다", async () => {
    const log: NodeSqliteCallLog = { selects: [], tableColumnCalls: 0, closed: false };
    await importSpec({ layers: [{ id: 1, children: [2] }, { id: 2, name: "pen", layerType: 0 }], vectorLists: [{ id: 21, layerId: 2, data: encodeVectorData([]) }] }, { openSqlite: createNodeSqliteOpener({ log }) });

    const layerRowsRequest = log.selects.find((request) => request.table === "Layer" && request.where?.column === "CanvasId");
    expect(layerRowsRequest?.columns.filter((column) => column.name.startsWith("VectorNormal"))).toEqual([
      { name: "VectorNormalStrokeIndex", limit: 16, textLimit: 0 },
      { name: "VectorNormalFillIndex", limit: 16, textLimit: 0 },
      { name: "VectorNormalBalloonIndex", limit: 16, textLimit: 0 },
    ]);
    expect(linkShapes(log)).toEqual([]);
  });

  it("벡터 목록을 읽다 판독기가 실패하면 경고만 남기고, 중단 신호는 삼키지 않는다", async () => {
    const spec: FixtureDocumentSpec = { layers: [{ id: 1, children: [2] }, { id: 2, name: "pen", layerType: 0 }], vectorLists: [{ id: 21, layerId: 2, data: encodeVectorData([stroke(1)]) }] };
    const failing = createNodeSqliteOpener({
      transformRows: (request, rows) => {
        if (isVectorListRequest(request)) throw new Error("목록 읽기 실패");
        return rows;
      },
    });
    const result = await importSpec(spec, { openSqlite: failing });
    expect(byId(result.layers, 2).vector).toBeNull();
    expect(result.warnings).toEqual([
      { scope: "semantic", code: "clip-vector-lists-unreadable", message: "벡터 목록을 읽지 못해 벡터 객체를 읽지 않았다(vector는 null): SQLite 판독기가 실패했다: 목록 읽기 실패" },
    ]);

    const controller = new AbortController();
    const aborting = createNodeSqliteOpener({
      transformRows: (request, rows) => {
        if (isVectorListRequest(request)) {
          controller.abort();
          throw new Error("중단 뒤 실패");
        }
        return rows;
      },
    });
    expect(await codeOf(() => importSpec(spec, { openSqlite: aborting, signal: controller.signal }))).toBe("aborted");
  });
});

describe("readClipLayerVectors: 문서 전체 한도", () => {
  async function setup(spec: FixtureDocumentSpec) {
    const built = buildClipDocument(spec);
    const db = await openNodeSqlite(built.databaseBytes, {});
    const datas = new Map((spec.vectorLists ?? []).map((list) => [list.id, list.data]));
    return {
      ctx: { db, limits: CLIP_DOCUMENT_LIMITS, warnings: new ClipIssueList(100), signal: undefined },
      unsupported: new ClipIssueList(100),
      // 시험에서는 외부 ID 대신 목록 id로 찾는다(외부 ID는 목록 id에서 만든다).
      lookup: (externalId: string) => {
        const list = [...datas.entries()].find(([id]) => externalId.startsWith(`extrnlid${`f${id.toString(16)}`}`));
        const data = list?.[1];
        return data === undefined ? ({ kind: "absent" } as const) : ({ kind: "found", data } as const);
      },
      close: () => db.close(),
    };
  }
  const spec: FixtureDocumentSpec = {
    layers: [{ id: 1, children: [2, 3] }, { id: 2, name: "a", layerType: 0 }, { id: 3, name: "b", layerType: 0 }],
    vectorLists: [
      { id: 21, layerId: 2, data: encodeVectorData([stroke(1)]) },
      { id: 22, layerId: 2, data: encodeVectorData([stroke(2)]) },
      { id: 31, layerId: 3, data: encodeVectorData([stroke(3)]) },
    ],
  };
  const targets = [
    { index: 0, id: 2, path: "a" },
    { index: 1, id: 3, path: "b" },
  ];

  it("점 수가 문서 한도를 넘으면 그 객체부터 읽지 않고 뒤의 목록은 비운다(한도와 같으면 끝까지 읽는다)", async () => {
    const over = await setup(spec);
    try {
      const contents = await readClipLayerVectors(over.ctx, over.unsupported, targets, over.lookup, { documentLimits: { maxLists: 100, maxObjects: 100, maxPoints: 3 } });
      expect(contents.get(0)?.lists.map((list) => [list.id, list.pointCount, list.truncated])).toEqual([
        [21, 2, false],
        [22, 0, true],
      ]);
      expect(contents.get(1)?.lists.map((list) => [list.id, list.pointCount, list.truncated])).toEqual([[31, 0, true]]);
      expect(over.unsupported.toArray()).toEqual([{ scope: "resource", code: "clip-vector-point-budget-exceeded", message: "객체 1(위치 0): 점 수가 문서 한도를 넘어 이 객체부터 읽지 않았다", path: "a 벡터 목록 22" }]);
    } finally {
      await over.close();
    }
    const exact = await setup(spec);
    try {
      const contents = await readClipLayerVectors(exact.ctx, exact.unsupported, targets, exact.lookup, { documentLimits: { maxLists: 3, maxObjects: 3, maxPoints: 6 } });
      expect([...contents.values()].flatMap((content) => content.lists.map((list) => list.pointCount))).toEqual([2, 2, 2]);
      expect(exact.unsupported.toArray()).toEqual([]);
    } finally {
      await exact.close();
    }
  });

  it("목록이 없는 대상이 앞에 있어도 뒤의 대상을 읽고, 같은 id의 대상은 처음 것만 쓴다", async () => {
    const env = await setup(spec);
    try {
      const contents = await readClipLayerVectors(env.ctx, env.unsupported, [{ index: 0, id: 99, path: "x" }, { index: 1, id: 2, path: "a" }, { index: 2, id: 2, path: "a2" }], env.lookup);
      expect([...contents.keys()]).toEqual([1]);
    } finally {
      await env.close();
    }
  });

  it("한도가 다 찬 뒤의 목록도 한 레이어에 여럿이면 모두 빈 목록으로 남긴다", async () => {
    const env = await setup({ ...spec, vectorLists: [...spec.vectorLists!, { id: 32, layerId: 3, data: encodeVectorData([stroke(4)]) }] });
    try {
      const contents = await readClipLayerVectors(env.ctx, env.unsupported, targets, env.lookup, { documentLimits: { maxLists: 100, maxObjects: 100, maxPoints: 3 } });
      expect(contents.get(1)?.lists.map((list) => [list.id, list.truncated])).toEqual([
        [31, true],
        [32, true],
      ]);
    } finally {
      await env.close();
    }
  });

  it("판독기가 중단(aborted) 오류를 던지면 경고로 삼키지 않고 그대로 던진다", async () => {
    const aborting: ClipSqliteDatabase = {
      tableColumns: () => Promise.resolve(["MainId", "LayerId", "VectorData"]),
      select: () => Promise.reject(new ClipDocumentError("중단", "aborted")),
      close: () => undefined,
    };
    const ctx = { db: aborting, limits: CLIP_DOCUMENT_LIMITS, warnings: new ClipIssueList(100), signal: undefined };

    await expect(readClipLayerVectors(ctx, new ClipIssueList(100), targets, () => ({ kind: "absent" }))).rejects.toMatchObject({ code: "aborted" });
  });

  it("목록 수가 문서 한도를 넘으면 그 뒤의 목록은 읽지 않고, 목록을 다 읽지 못한 레이어는 listsTruncated로 알린다", async () => {
    const capped = await setup(spec);
    try {
      const contents = await readClipLayerVectors(capped.ctx, capped.unsupported, targets, capped.lookup, { documentLimits: { maxLists: 2, maxObjects: 100, maxPoints: 100 } });
      expect(contents.get(0)).toMatchObject({ listsTruncated: true });
      expect(contents.get(0)?.lists.map((list) => list.id)).toEqual([21, 22]);
      // 레이어 b는 목록 31이 한도 뒤라 읽지 않았다. 목록이 없는 레이어(null)와 구별되게 빈 목록과 listsTruncated를 준다.
      expect(contents.get(1)).toEqual({ lists: [], listsTruncated: true });
      expect(capped.unsupported.toArray()).toEqual([
        {
          scope: "resource",
          code: "clip-vector-document-limit",
          message: "벡터 목록이 2개를 넘었거나 다 읽었는지 알 수 없어 그 뒤의 목록은 읽지 않았다(레이어 2개는 listsTruncated)",
        },
      ]);
    } finally {
      await capped.close();
    }
    const exact = await setup(spec);
    try {
      const contents = await readClipLayerVectors(exact.ctx, exact.unsupported, targets, exact.lookup, { documentLimits: { maxLists: 3, maxObjects: 100, maxPoints: 100 } });
      expect([...contents.values()].map((content) => content.listsTruncated)).toEqual([false, false]);
      expect(exact.unsupported.toArray()).toEqual([]);
    } finally {
      await exact.close();
    }
    const single = await setup(spec);
    try {
      const contents = await readClipLayerVectors(single.ctx, single.unsupported, [targets[0]!], single.lookup, { documentLimits: { maxLists: 1, maxObjects: 100, maxPoints: 100 } });
      expect(contents.get(0)).toMatchObject({ listsTruncated: true });
      expect(contents.get(0)?.lists.map((list) => list.id)).toEqual([21]);
      expect(single.unsupported.toArray().map((issue) => issue.message)).toEqual(["벡터 목록이 1개를 넘었거나 다 읽었는지 알 수 없어 그 뒤의 목록은 읽지 않았다(레이어 1개는 listsTruncated)"]);
    } finally {
      await single.close();
    }
  });

  it("몫이 바닥난 뒤에도 저장된 데이터가 없는 목록은 truncated가 아니고, 이미 푼 블록을 가리키는 목록은 그대로 읽는다", async () => {
    const shared = "extrnlid" + "cd".repeat(16);
    const data = encodeVectorData([stroke(1), stroke(2)]);
    const env = await setup({
      layers: spec.layers,
      vectorLists: [
        { id: 21, layerId: 2, data, externalId: shared },
        { id: 22, layerId: 2, vectorDataCell: null },
        { id: 23, layerId: 2, externalId: shared },
      ],
    });
    try {
      const contents = await readClipLayerVectors(env.ctx, env.unsupported, targets, () => ({ kind: "found", data }), { documentLimits: { maxLists: 100, maxObjects: 1, maxPoints: 100 } });
      expect(contents.get(0)?.lists.map((list) => [list.id, list.objects.length, list.truncated])).toEqual([
        [21, 1, true],
        [22, 0, false],
        [23, 1, true],
      ]);
      expect(codes(env.unsupported.toArray())).toEqual(["clip-vector-object-budget-exceeded"]);
    } finally {
      await env.close();
    }
  });

  it("객체 수가 문서 한도를 넘으면 그 객체부터 읽지 않고 뒤의 목록은 비운다(점 없는 객체도 센다)", async () => {
    const env = await setup({ ...spec, vectorLists: [{ id: 21, layerId: 2, data: encodeVectorData([{ points: [] }, { points: [] }]) }, ...spec.vectorLists!.slice(1)] });
    try {
      const contents = await readClipLayerVectors(env.ctx, env.unsupported, targets, env.lookup, { documentLimits: { maxLists: 100, maxObjects: 1, maxPoints: 100 } });
      expect([...contents.values()].flatMap((content) => content.lists.map((list) => [list.id, list.objects.length, list.truncated]))).toEqual([
        [21, 1, true],
        [22, 0, true],
        [31, 0, true],
      ]);
      expect(env.unsupported.toArray()).toEqual([{ scope: "resource", code: "clip-vector-object-budget-exceeded", message: "객체 2(위치 88): 객체 수가 문서 한도를 넘어 이 객체부터 읽지 않았다", path: "a 벡터 목록 21" }]);
    } finally {
      await env.close();
    }
    // 앞 목록이 쓴 몫을 뺀 나머지만 뒤 목록에 준다.
    const later = await setup({ ...spec, vectorLists: [spec.vectorLists![0]!, { id: 22, layerId: 2, data: encodeVectorData([stroke(2), stroke(3)]) }, spec.vectorLists![2]!] });
    try {
      const contents = await readClipLayerVectors(later.ctx, later.unsupported, targets, later.lookup, { documentLimits: { maxLists: 100, maxObjects: 2, maxPoints: 100 } });
      expect([...contents.values()].flatMap((content) => content.lists.map((list) => [list.id, list.objects.length, list.truncated]))).toEqual([
        [21, 1, false],
        [22, 1, true],
        [31, 0, true],
      ]);
      expect(later.unsupported.toArray().map((issue) => [issue.code, issue.message, issue.path])).toEqual([
        ["clip-vector-object-budget-exceeded", "객체 2(위치 264): 객체 수가 문서 한도를 넘어 이 객체부터 읽지 않았다", "a 벡터 목록 22"],
      ]);
    } finally {
      await later.close();
    }
  });

  it("같은 외부 블록을 가리키는 목록은 한 번만 풀어 결과를 함께 쓰고 몫도 한 번만 쓴다(외부 ID의 대소문자는 가리지 않는다)", async () => {
    const shared = "extrnlid" + "ab".repeat(16);
    const own = fixtureVectorExternalId(23);
    const data = encodeVectorData([stroke(1)]);
    const ownData = encodeVectorData([stroke(5)]);
    const env = await setup({
      layers: spec.layers,
      vectorLists: [
        { id: 21, layerId: 2, data, externalId: shared },
        { id: 22, layerId: 2, externalId: shared.toUpperCase() },
        { id: 23, layerId: 2, data: ownData },
        { id: 31, layerId: 3, externalId: shared },
      ],
    });
    try {
      const looked: string[] = [];
      let paced = 0;
      const contents = await readClipLayerVectors(
        env.ctx,
        env.unsupported,
        targets,
        (externalId) => {
          looked.push(externalId);
          if (externalId === shared) return { kind: "found", data };
          return externalId === own ? { kind: "found", data: ownData } : { kind: "absent" };
        },
        {
          documentLimits: { maxLists: 100, maxObjects: 2, maxPoints: 4 },
          pace: () => {
            paced += 1;
            return Promise.resolve();
          },
        },
      );
      const lists = [...contents.values()].flatMap((content) => content.lists);
      // 함께 쓴 목록(22) 뒤의 목록(23)도 읽는다.
      expect(lists.map((list) => [list.id, list.pointCount, list.truncated])).toEqual([
        [21, 2, false],
        [22, 2, false],
        [23, 2, false],
        [31, 2, false],
      ]);
      expect(lists[1]!.objects).toBe(lists[0]!.objects);
      expect(lists[3]!.objects).toBe(lists[0]!.objects);
      expect(looked).toEqual([shared, own]);
      expect(paced).toBe(2);
      expect(env.unsupported.toArray()).toEqual([]);
      expect(env.ctx.warnings.toArray()).toEqual([]);
    } finally {
      await env.close();
    }

    // 함께 쓴 결과에 진단이 하나라도 있으면 그 블록을 가리키는 목록은 모두 truncated다(진단은 처음 목록에만 남는다).
    const broken = encodeVectorData([stroke(1), { ...stroke(2), mark4: 70 }]);
    const sharing = await setup({ layers: spec.layers, vectorLists: [{ id: 21, layerId: 2, data: broken, externalId: shared }, { id: 22, layerId: 2, externalId: shared }] });
    try {
      const contents = await readClipLayerVectors(sharing.ctx, sharing.unsupported, targets, () => ({ kind: "found", data: broken }));
      expect(contents.get(0)?.lists.map((list) => [list.id, list.objects.length, list.truncated])).toEqual([
        [21, 1, true],
        [22, 1, true],
      ]);
      expect(sharing.ctx.warnings.toArray().map((issue) => [issue.code, issue.path])).toEqual([["clip-vector-header-unexpected", "a 벡터 목록 21"]]);
    } finally {
      await sharing.close();
    }
  });
});

describe("벡터 목록 판독의 경계", () => {
  const throwingDb: ClipSqliteDatabase = {
    tableColumns: () => Promise.reject(new Error("불리면 안 된다")),
    select: () => Promise.reject(new Error("불리면 안 된다")),
    close: () => undefined,
  };
  const ctxOf = (db: ClipSqliteDatabase) => ({ db, limits: CLIP_DOCUMENT_LIMITS, warnings: new ClipIssueList(100), signal: undefined });
  it("대상이 없으면 판독기를 부르지 않는다", async () => {
    expect(await readClipVectorListRows(ctxOf(throwingDb), [], 5)).toEqual({ rows: [], incompleteLayerIds: [] });
    expect(await readClipVectorLinks(ctxOf(throwingDb), [])).toEqual(new Map());
    expect(await readClipLayerVectors(ctxOf(throwingDb), new ClipIssueList(100), [], () => ({ kind: "absent" }))).toEqual(new Map());
  });

  it("목록 표가 없으면 빈 결과이고 한도를 넘었다고 하지 않으며, 목록 행은 남은 한도 + 1행까지 요청한다", async () => {
    const missing = buildClipDocument({ layers: [{ id: 1, children: [2] }, { id: 2, name: "pen", layerType: 0 }], omitTables: ["VectorObjectList"] });
    const db = await openNodeSqlite(missing.databaseBytes, {});
    try {
      expect(await readClipVectorListRows(ctxOf(db), [2], 5)).toEqual({ rows: [], incompleteLayerIds: [] });
    } finally {
      await db.close();
    }

    const log: NodeSqliteCallLog = { selects: [], tableColumnCalls: 0, closed: false };
    const present = buildClipDocument({ layers: [{ id: 1, children: [2] }, { id: 2, name: "pen", layerType: 0 }], vectorLists: [{ id: 21, layerId: 2, data: encodeVectorData([]) }] });
    const logged = await createNodeSqliteOpener({ log })(present.databaseBytes, {});
    try {
      const listed = await readClipVectorListRows(ctxOf(logged), [2], 5);
      expect(listed.rows.map((row) => row.id)).toEqual([21]);
      expect(listed.incompleteLayerIds).toEqual([]);
      expect(log.selects.filter(isVectorListRequest).map((request) => request.limit)).toEqual([6]);
    } finally {
      await logged.close();
    }
  });

  it("id가 없는 목록 행이 섞여도 목록은 나머지 행을 쓰고, 연결 열은 레이어 행에서 읽어 따로 묻지 않는다", async () => {
    const log: NodeSqliteCallLog = { selects: [], tableColumnCalls: 0, closed: false };
    const opener = createNodeSqliteOpener({
      log,
      transformRows: (request, rows) => (isVectorListRequest(request) ? [[null, 2n, null], ...rows] : rows),
    });
    const result = await importSpec(
      {
        layers: [{ id: 1, children: [2, 3, 4] }, { id: 2, name: "pen", layerType: 0, overrides: { VectorNormalStrokeIndex: 21 } }, { id: 3, name: "b", layerType: 0 }, { id: 4, name: "c", layerType: 0 }],
        vectorLists: [
          { id: 21, layerId: 2, data: encodeVectorData([stroke(1)]) },
          { id: 31, layerId: 3, data: encodeVectorData([]) },
          { id: 41, layerId: 4, data: encodeVectorData([]) },
        ],
      },
      { openSqlite: opener },
    );

    expect(byId(result.layers, 2).vector?.lists.map((list) => [list.id, list.role])).toEqual([[21, "stroke"]]);
    expect(byId(result.layers, 3).vector?.lists.map((list) => list.id)).toEqual([31]);
    expect(linkShapes(log)).toEqual([]);
    expect(codes(result.warnings)).not.toContain("clip-layer-rows-crowded");
  });

  it("같은 MainId 행이 있어도 연결 열은 레이어 속성을 읽은 바로 그 행에서 읽고 다른 레이어를 밀어내지 않는다(색인이 순서를 바꿔도)", async () => {
    const importWith = async (indexes: readonly string[]) => {
      const log: NodeSqliteCallLog = { selects: [], tableColumnCalls: 0, closed: false };
      const result = await importSpec(
        {
          layers: [{ id: 1, children: [2, 3] }, { id: 2, name: "a", layerType: 0, overrides: { VectorNormalStrokeIndex: 21 } }, { id: 3, name: "b", layerType: 0, overrides: { VectorNormalStrokeIndex: 31 } }],
          vectorLists: [
            { id: 21, layerId: 2, data: encodeVectorData([stroke(1)]) },
            { id: 31, layerId: 3, data: encodeVectorData([stroke(2)]) },
          ],
          // 뒤에 넣은 같은 MainId 행은 다른 목록(99)을 가리킨다. 원래 행이 레이어면 목록 21이 획이고, 복제 행이 레이어면 21은 다른 역할이다.
          afterBuild: (run) => {
            run("INSERT INTO Layer (MainId, CanvasId, LayerName, LayerType, LayerFolder, LayerFirstChildIndex, LayerNextIndex, VectorNormalStrokeIndex) VALUES (2, 1, 'dup', 0, 0, 0, 0, 99)");
            for (const index of indexes) run(index);
          },
        },
        { openSqlite: createNodeSqliteOpener({ log }) },
      );
      return { result, log };
    };

    const plainTable = await importWith([]);
    expect([byId(plainTable.result.layers, 2).name, byId(plainTable.result.layers, 2).vector?.lists.map((list) => [list.id, list.role])]).toEqual(["a", [[21, "stroke"]]]);
    expect(byId(plainTable.result.layers, 3).vector?.lists.map((list) => [list.id, list.role])).toEqual([[31, "stroke"]]);
    expect(linkShapes(plainTable.log)).toEqual([]);
    expect(codes(plainTable.result.warnings)).toEqual(["clip-layer-duplicate-id"]);

    // 파일이 정한 색인은 같은 MainId 행의 순서를 바꿀 수 있다. 어느 행이 레이어가 되든 이름과 연결 열은 같은 행에서 온다.
    for (const indexes of [["CREATE INDEX ix ON Layer (MainId, LayerName DESC)", "CREATE INDEX ix2 ON Layer (CanvasId)"], ["CREATE INDEX ix ON Layer (MainId DESC)"]]) {
      const indexed = await importWith(indexes);
      const layer = byId(indexed.result.layers, 2);
      expect([
        ["a", [[21, "stroke"]]],
        ["dup", [[21, "other"]]],
      ]).toContainEqual([layer.name, layer.vector?.lists.map((list) => [list.id, list.role])]);
      expect(codes(indexed.result.warnings)).not.toContain("clip-layer-rows-crowded");
    }
  });

  it("id가 정수가 아닌 목록 행이 요청 한도를 채우면 다 읽었는지 알 수 없다고 보고, 그 묶음부터의 레이어를 돌려준다", async () => {
    const built = buildClipDocument({
      layers: [{ id: 1, children: [2, 3] }, { id: 2, name: "a", layerType: 0 }, { id: 3, name: "b", layerType: 0 }],
      vectorLists: [
        { id: 21, layerId: 2, data: encodeVectorData([]) },
        { id: 31, layerId: 3, data: encodeVectorData([]) },
        { id: 32, layerId: 3, data: encodeVectorData([]) },
      ],
    });
    const nullRows = (count: number) => Array.from({ length: count }, () => [null, 3n, null]);
    const withNulls = (count: number) =>
      createNodeSqliteOpener({ transformRows: (request, rows) => (isVectorListRequest(request) ? [...nullRows(count), ...rows].slice(0, request.limit) : rows) })(built.databaseBytes, {});

    // 한도 5: 요청 6행 가운데 NULL 행 6개가 다 차지하면 진짜 목록은 읽지 못한다.
    const filled = await withNulls(6);
    try {
      expect(await readClipVectorListRows(ctxOf(filled), [2, 3], 5)).toEqual({ rows: [], incompleteLayerIds: [2, 3] });
    } finally {
      await filled.close();
    }
    // NULL 행이 한도를 채우지 않으면 진짜 목록을 모두 읽는다.
    const partial = await withNulls(2);
    try {
      const listed = await readClipVectorListRows(ctxOf(partial), [2, 3], 5);
      expect(listed.rows.map((row) => row.id)).toEqual([21, 31, 32]);
      expect(listed.incompleteLayerIds).toEqual([]);
    } finally {
      await partial.close();
    }

    // 둘째 묶음(레이어 id 500개 뒤)에서 한도에 닿으면 첫 묶음의 레이어는 다 읽은 것이다.
    const db = await openNodeSqlite(built.databaseBytes, {});
    try {
      const fillers = Array.from({ length: 499 }, (_, index) => 1000 + index);
      const listed = await readClipVectorListRows(ctxOf(db), [2, ...fillers, 3], 2);
      expect(listed.rows.map((row) => row.id)).toEqual([21, 31]);
      expect(listed.incompleteLayerIds).toEqual([3]);
      const first = await readClipVectorListRows(ctxOf(db), [2, ...fillers, 3], 0);
      expect(first.rows).toEqual([]);
      expect(first.incompleteLayerIds).toHaveLength(501);
    } finally {
      await db.close();
    }
  });

  it("연결 열은 레이어 행과 함께 읽으므로 다른 캔버스 행이 아무리 많이 붙어도 따로 묻지 않는다", async () => {
    const log: NodeSqliteCallLog = { selects: [], tableColumnCalls: 0, closed: false };
    const result = await importSpec(
      {
        layers: [
          { id: 1, children: [2, 3, 4] },
          { id: 2, name: "a", layerType: 0, overrides: { VectorNormalStrokeIndex: 21 } },
          { id: 3, name: "b", layerType: 0, overrides: { VectorNormalStrokeIndex: 31 } },
          { id: 4, name: "c", layerType: 0, overrides: { VectorNormalStrokeIndex: 41 } },
        ],
        vectorLists: [
          { id: 21, layerId: 2, data: encodeVectorData([stroke(1)]) },
          { id: 31, layerId: 3, data: encodeVectorData([stroke(2)]) },
          { id: 41, layerId: 4, data: encodeVectorData([stroke(3)]) },
        ],
        afterBuild: (run) => run(otherCanvasRows(2, 2000)),
      },
      { openSqlite: createNodeSqliteOpener({ log }) },
    );

    expect([2, 3, 4].map((id) => byId(result.layers, id).vector?.lists.map((list) => list.role))).toEqual([["stroke"], ["stroke"], ["stroke"]]);
    expect(linkShapes(log)).toEqual([]);
    expect(result.warnings).toEqual([]);
  });

  it("레이어 행을 모르고 부르면 연결 열을 MainId로 한 번 묻고, 다른 캔버스의 행은 쓰지 않으며 한도에 밀린 레이어를 알린다", async () => {
    const built = buildClipDocument({
      layers: [
        { id: 1, children: [2, 3] },
        { id: 2, name: "a", layerType: 0, overrides: { VectorNormalStrokeIndex: 21 } },
        { id: 3, name: "b", layerType: 0, overrides: { VectorNormalFillIndex: 31 } },
      ],
      // 다른 캔버스의 레이어 2 행을 행 ID -1로 넣어 MainId 순서가 같을 때 먼저 오게 한다. 한도 2를 이 행과 레이어 2가 채워 레이어 3이 밀린다.
      afterBuild: (run) => run("INSERT INTO Layer (_PW_ID, MainId, CanvasId, LayerName, LayerType, VectorNormalStrokeIndex) VALUES (-1, 2, 2, 'other', 0, 99)"),
    });
    const log: NodeSqliteCallLog = { selects: [], tableColumnCalls: 0, closed: false };
    const db = await createNodeSqliteOpener({ log })(built.databaseBytes, {});
    try {
      const ctx = { db, limits: CLIP_DOCUMENT_LIMITS, warnings: new ClipIssueList(100), signal: undefined, canvasId: 1 };
      const links = await readClipVectorLinks(ctx, [2, 3]);
      expect([...links]).toEqual([[2, { stroke: 21, fill: null, balloon: null }]]);
      expect(log.selects.filter(isLinkRequest).map((request) => [request.where?.column, request.where?.in.length, request.limit, request.columns.at(-1)])).toEqual([
        ["MainId", 2, 2, { name: "CanvasId", limit: 16 }],
      ]);
      expect(ctx.warnings.toArray().map((issue) => issue.code)).toEqual(["clip-layer-rows-crowded"]);
    } finally {
      await db.close();
    }
  });

  it("다른 캔버스의 같은 MainId 행의 연결 열은 쓰지 않는다", async () => {
    const result = await importSpec({
      layers: [{ id: 1, children: [2] }, { id: 2, name: "pen", layerType: 0, overrides: { VectorNormalStrokeIndex: 21 } }],
      vectorLists: [{ id: 21, layerId: 2, data: encodeVectorData([stroke(1)]) }],
      // 다른 캔버스의 행을 행 ID -1로 넣어, MainId 순서가 같을 때 이 캔버스의 행보다 먼저 오게 한다.
      afterBuild: (run) => run("INSERT INTO Layer (_PW_ID, MainId, CanvasId, LayerName, LayerType, VectorNormalStrokeIndex) VALUES (-1, 2, 2, 'other', 0, 99)"),
    });

    expect(byId(result.layers, 2).vector?.lists.map((list) => [list.id, list.role])).toEqual([[21, "stroke"]]);
    expect(result.warnings).toEqual([]);
  });

  it("연결 열이 하나만 있어도 그 열로 역할을 정한다", async () => {
    const result = await importSpec({
      layers: [{ id: 1, children: [2] }, { id: 2, name: "pen", layerType: 0, overrides: { VectorNormalStrokeIndex: 21 } }],
      vectorLists: [{ id: 21, layerId: 2, data: encodeVectorData([stroke(1)]) }],
      omitColumns: { Layer: ["VectorNormalFillIndex", "VectorNormalBalloonIndex"] },
    });

    expect(byId(result.layers, 2).vector?.lists.map((list) => list.role)).toEqual(["stroke"]);
  });

  it("한 레이어 안에서 읽지 못한 목록(숫자 VectorData, 없는 외부 블록) 뒤의 목록도 읽는다", async () => {
    const result = await importSpec({
      layers: [{ id: 1, children: [2] }, { id: 2, name: "pen", layerType: 0 }],
      vectorLists: [
        { id: 21, layerId: 2, vectorDataCell: 7 },
        { id: 22, layerId: 2 },
        { id: 23, layerId: 2, data: encodeVectorData([stroke(1)]) },
      ],
    });

    expect(byId(result.layers, 2).vector?.lists.map((list) => [list.id, list.pointCount])).toEqual([
      [21, 0],
      [22, 0],
      [23, 2],
    ]);
    expect(codes(result.warnings)).toEqual(["clip-vector-external-invalid", "clip-vector-external-absent"]);
  });
});
