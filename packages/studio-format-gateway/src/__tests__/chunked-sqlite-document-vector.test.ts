import { describe, expect, it } from "vitest";

import { buildClipDocument, type FixtureDocumentSpec } from "../../../../tests/corpus/formats/chunked-sqlite-document-fixtures";
import { codeOf, codes, importSpec } from "../../../../tests/corpus/formats/chunked-sqlite-document-test-kit";
import { encodeVectorData } from "../../../../tests/corpus/formats/chunked-sqlite-vector-fixtures";
import { createNodeSqliteOpener, openNodeSqlite, type NodeSqliteCallLog } from "../../../../tests/corpus/formats/node-sqlite-clip-reader";
import { CLIP_DOCUMENT_LIMITS, ClipDocumentError, type ClipLayer, type ClipSqliteDatabase, type ClipSqliteSelect } from "../chunked-sqlite-document";
import { readClipVectorLinks, readClipVectorListRows } from "../chunked-sqlite-document-reader";
import { ClipIssueList } from "../chunked-sqlite-issues";
import { CLIP_VECTOR_LIMITS, CLIP_VECTOR_SHAPE_TYPES, readClipLayerVectors } from "../chunked-sqlite-vector";

const byId = (layers: readonly ClipLayer[], id: number): ClipLayer => layers.find((layer) => layer.id === id)!;
const stroke = (x: number) => ({ points: [{ x, y: x + 1, pressure: 0.5 }, { x: x + 2, y: x + 3 }] });
const isVectorListRequest = (request: ClipSqliteSelect): boolean => request.table === "VectorObjectList" && request.columns.some((column) => column.name === "VectorData");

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
  });

  it("연결 열은 길이 16으로 요청해 잘못 든 큰 셀이 올라오지 않게 한다", async () => {
    const log: NodeSqliteCallLog = { selects: [], tableColumnCalls: 0, closed: false };
    await importSpec({ layers: [{ id: 1, children: [2] }, { id: 2, name: "pen", layerType: 0 }], vectorLists: [{ id: 21, layerId: 2, data: encodeVectorData([]) }] }, { openSqlite: createNodeSqliteOpener({ log }) });

    const linkRequest = log.selects.find((request) => request.table === "Layer" && request.columns.some((column) => column.name === "VectorNormalFillIndex"));
    expect(linkRequest?.columns.map((column) => [column.name, column.limit])).toEqual([
      ["MainId", undefined],
      ["VectorNormalStrokeIndex", 16],
      ["VectorNormalFillIndex", 16],
      ["VectorNormalBalloonIndex", 16],
    ]);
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
    expect(result.warnings).toEqual([{ scope: "semantic", code: "clip-vector-lists-unreadable", message: "벡터 목록을 읽지 못해 벡터 객체는 비었다: SQLite 판독기가 실패했다: 목록 읽기 실패" }]);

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
      const contents = await readClipLayerVectors(over.ctx, over.unsupported, targets, over.lookup, CLIP_VECTOR_LIMITS, { maxLists: 100, maxPoints: 3 });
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
      const contents = await readClipLayerVectors(exact.ctx, exact.unsupported, targets, exact.lookup, CLIP_VECTOR_LIMITS, { maxLists: 100, maxPoints: 6 });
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
      const contents = await readClipLayerVectors(env.ctx, env.unsupported, targets, env.lookup, CLIP_VECTOR_LIMITS, { maxLists: 100, maxPoints: 3 });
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

  it("목록 수가 문서 한도를 넘으면 그 뒤의 목록은 읽지 않고 알린다", async () => {
    const capped = await setup(spec);
    try {
      const contents = await readClipLayerVectors(capped.ctx, capped.unsupported, targets, capped.lookup, CLIP_VECTOR_LIMITS, { maxLists: 2, maxPoints: 100 });
      expect([...contents.values()].flatMap((content) => content.lists.map((list) => list.id))).toEqual([21, 22]);
      expect(codes(capped.unsupported.toArray())).toEqual(["clip-vector-document-limit"]);
    } finally {
      await capped.close();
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
  const isLinkRequest = (request: ClipSqliteSelect): boolean => request.table === "Layer" && request.columns.some((column) => column.name === "VectorNormalFillIndex");

  it("대상이 없으면 판독기를 부르지 않는다", async () => {
    expect(await readClipVectorListRows(ctxOf(throwingDb), [], 5)).toEqual({ rows: [], truncated: false });
    expect(await readClipVectorLinks(ctxOf(throwingDb), [])).toEqual(new Map());
    expect(await readClipLayerVectors(ctxOf(throwingDb), new ClipIssueList(100), [], () => ({ kind: "absent" }))).toEqual(new Map());
  });

  it("목록 표가 없으면 빈 결과이고 한도를 넘었다고 하지 않으며, 목록 행은 남은 한도 + 1행까지 요청한다", async () => {
    const missing = buildClipDocument({ layers: [{ id: 1, children: [2] }, { id: 2, name: "pen", layerType: 0 }], omitTables: ["VectorObjectList"] });
    const db = await openNodeSqlite(missing.databaseBytes, {});
    try {
      expect(await readClipVectorListRows(ctxOf(db), [2], 5)).toEqual({ rows: [], truncated: false });
    } finally {
      await db.close();
    }

    const log: NodeSqliteCallLog = { selects: [], tableColumnCalls: 0, closed: false };
    const present = buildClipDocument({ layers: [{ id: 1, children: [2] }, { id: 2, name: "pen", layerType: 0 }], vectorLists: [{ id: 21, layerId: 2, data: encodeVectorData([]) }] });
    const logged = await createNodeSqliteOpener({ log })(present.databaseBytes, {});
    try {
      const listed = await readClipVectorListRows(ctxOf(logged), [2], 5);
      expect(listed.rows.map((row) => row.id)).toEqual([21]);
      expect(log.selects.filter(isVectorListRequest).map((request) => request.limit)).toEqual([6]);
    } finally {
      await logged.close();
    }
  });

  it("id가 없는 행과 같은 id의 행이 섞여도 연결 열은 처음 행을, 목록은 나머지 행을 쓴다", async () => {
    const opener = createNodeSqliteOpener({
      transformRows: (request, rows) => {
        if (isVectorListRequest(request)) return [[null, 2n, null], ...rows];
        if (isLinkRequest(request)) return [[null, 21n, null, null], rows.find((row) => row[0] === 2n)!, [2n, 999n, null, null]];
        return rows;
      },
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
