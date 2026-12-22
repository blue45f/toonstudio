import { describe, expect, it } from "vitest";

import { codeOf, codes, importSpec } from "../../../../tests/corpus/formats/chunked-sqlite-document-test-kit";
import { encodeVectorData } from "../../../../tests/corpus/formats/chunked-sqlite-vector-fixtures";
import { createNodeSqliteOpener, type NodeSqliteCallLog } from "../../../../tests/corpus/formats/node-sqlite-clip-reader";
import { encodeClipExternalChunkPayload } from "../chunked-sqlite-container";

import type { FixtureDocumentSpec, FixtureLayer, FixtureSqlValue, FixtureVectorList } from "../../../../tests/corpus/formats/chunked-sqlite-document-fixtures";
import type { ClipLayer, ClipSqliteSelect, ClipSqliteValue } from "../chunked-sqlite-document";

const byId = (layers: readonly ClipLayer[], id: number): ClipLayer => layers.find((layer) => layer.id === id)!;
const stroke = (x: number) => ({ points: [{ x, y: x + 1, pressure: 0.5 }, { x: x + 2, y: x + 3 }] });
const newLog = (): NodeSqliteCallLog => ({ selects: [], tableColumnCalls: 0, closed: false });
const isVectorListRequest = (request: ClipSqliteSelect): boolean => request.table === "VectorObjectList" && request.columns.some((column) => column.name === "VectorData");
/** 레이어 행을 읽는 조회(캔버스로 묻는다) 말고 벡터 관리자 열을 묻는 조회. 옛 목록 열의 칸을 읽는 조회도 여기에 든다. */
const isVectorColumnRequest = (request: ClipSqliteSelect): boolean =>
  request.table === "Layer" && request.where !== undefined && request.where.column !== "CanvasId" && request.columns.some((column) => column.name.startsWith("VectorNormal"));
/** 레이어의 목록마다 [목록 번호, 역할, 객체 수, 점 수, truncated]. */
const listsOf = (layer: ClipLayer): unknown[][] | null =>
  layer.vector?.lists.map((list) => [list.id, list.role, list.objects.length, list.pointCount, list.truncated]) ?? null;
/** 레이어 2("pen") 하나와 그 목록으로 만든 문서. */
const penSpec = (vectorLists: readonly FixtureVectorList[], overrides?: FixtureLayer["overrides"]): FixtureDocumentSpec => ({
  layers: [{ id: 1, children: [2] }, { id: 2, name: "pen", layerType: 0, ...(overrides === undefined ? {} : { overrides }) }],
  vectorLists,
});
const PEN = 'layers[0] (id 2 "pen")';
const semantic = (code: string, message: string, path?: string) => ({ scope: "semantic", code, message, ...(path === undefined ? {} : { path }) });

describe("importChunkedSqliteDocument: 벡터 목록", () => {
  it("벡터 레이어의 목록을 외부 블록에서 읽고, 목록의 역할은 그 행을 가리키는 연결 열이 정한다", async () => {
    const result = await importSpec({
      layers: [{ id: 1, children: [2, 3] }, { id: 2, name: "pen", layerType: 0 }, { id: 3, name: "plain", layerType: 1 }],
      vectorLists: [
        { id: 23, layerId: 2, role: "balloon", data: encodeVectorData([]) },
        { id: 22, layerId: 2, role: "fill", data: encodeVectorData([{ kind: "fill", flags: 0x111, points: [{ x: 0, y: 0 }] }]) },
        { id: 21, layerId: 2, role: "stroke", data: encodeVectorData([stroke(1), stroke(10)]) },
        // 연결 열이 가리키지 않는 행은 CSP처럼 읽지 않는다.
        { id: 24, layerId: 2, data: encodeVectorData([stroke(20)]) },
      ],
    });

    const pen = byId(result.layers, 2);
    expect(pen.kind).toBe("vector");
    expect(pen.vector).toMatchObject({ vectorType: 0, source: "index", listsTruncated: false });
    // 목록은 행의 순서와 상관없이 획·채움·말풍선 순서다.
    expect(listsOf(pen)).toEqual([
      [21, "stroke", 2, 4, false],
      [22, "fill", 1, 1, false],
      [23, "balloon", 0, 0, false],
    ]);
    expect([...pen.vector!.lists[0]!.objects[1]!.points.x]).toEqual([10, 12]);
    expect(pen.vector!.lists[1]!.objects[0]).toMatchObject({ kind: "fill", closed: true });
    expect(byId(result.layers, 3).vector).toBeNull();
    expect([result.warnings, result.diagnosticCounts.unsupported]).toEqual([[], { "clip-layer-kind-not-rendered": 1 }]);
  });

  it("vectorPointDetails가 참일 때만 점의 나머지 칸을 싣는다(27차 개정, 기본은 null)", async () => {
    const spec = penSpec([{ id: 21, layerId: 2, role: "stroke", data: encodeVectorData([{ points: [{ x: 0, y: 0, details: { values: [0.5, 0.25], randomState: 9, tipCounter: 3 } }] }]) }]);
    const plain = await importSpec(spec);
    expect(byId(plain.layers, 2).vector?.lists[0]?.objects[0]?.points.details).toBeNull();

    const detailed = await importSpec(spec, { vectorPointDetails: true });
    const details = byId(detailed.layers, 2).vector?.lists[0]?.objects[0]?.points.details;
    expect([details?.values[0], details?.values[1], details?.randomState[0], details?.tipCounter[0]]).toEqual([0.5, 0.25, 9, 3]);
    expect(detailed.warnings).toEqual([]);
  });

  it("텍스트 레이어의 말풍선과 컷 틀 폴더의 칸 모양도 벡터 목록으로 읽고 VectorNormalType을 함께 싣는다", async () => {
    const result = await importSpec({
      layers: [
        { id: 1, children: [2, 3] },
        { id: 2, name: "대사", layerType: 0, overrides: { TextLayerString: new TextEncoder().encode("안녕") } },
        { id: 3, name: "컷", folder: true, overrides: { ComicFrameLineMipmap: 5, VectorNormalType: 3 } },
      ],
      vectorLists: [
        { id: 31, layerId: 2, role: "balloon", data: encodeVectorData([{ kind: "balloon", flags: 0x188, balloonFlags: 0x130, points: [{ x: 0, y: 0 }] }, { kind: "balloon", balloonFlags: 0x311, points: [{ x: 1, y: 1 }] }]) },
        { id: 41, layerId: 3, role: "balloon", data: encodeVectorData([{ kind: "balloon", flags: 0x118, balloonFlags: 0x410, points: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 50 }, { x: 0, y: 50 }] }]) },
      ],
    });

    const text = byId(result.layers, 2);
    expect(text.kind).toBe("text");
    expect(text.text?.groups[0]?.text).toBe("안녕");
    expect([text.vector?.vectorType, text.vector?.lists.map((list) => [list.role, list.objects.map((object) => object.balloonFlags)])]).toEqual([1, [["balloon", [0x130, 0x311]]]]);
    const frame = byId(result.layers, 3);
    expect(frame.kind).toBe("frame-folder");
    expect([frame.vector?.vectorType, frame.vector?.lists[0]?.objects.map((object) => [object.balloonFlags, object.closed, object.points.count])]).toEqual([3, [[0x410, true, 4]]]);
  });

  it("외부 블록이 없으면 컨테이너가 온전할 때는 데이터 없음으로, 아니면 판정할 수 없다고 알린다", async () => {
    const spec = penSpec([{ id: 21, layerId: 2, role: "stroke" }]);
    const complete = await importSpec(spec);
    expect(byId(complete.layers, 2).vector?.lists).toEqual([{ id: 21, role: "stroke", objects: [], pointCount: 0, truncated: false }]);
    expect(complete.warnings).toEqual([semantic("clip-vector-external-absent", "외부 블록이 컨테이너에 없어 저장된 벡터 데이터가 없는 것으로 보았다", `${PEN} 획 목록 21`)]);

    const incomplete = await importSpec({ ...spec, extraChunks: [{ label: "Zzzz", payload: new Uint8Array(4) }] });
    expect(listsOf(byId(incomplete.layers, 2))).toEqual([[21, "stroke", 0, 0, true]]);
    expect(codes(incomplete.warnings)).toContain("clip-vector-external-missing");
  });

  it("VectorData가 NULL·빈 BLOB·NUL 40개·빈 글자면 조용히 빈 목록이고, 수면 어긋난 칸이라고 알린 뒤 다음 목록을 읽는다", async () => {
    const empty = async (cell: FixtureSqlValue) => {
      const result = await importSpec(penSpec([{ id: 21, layerId: 2, role: "stroke", vectorDataCell: cell }]));
      return [listsOf(byId(result.layers, 2)), result.warnings];
    };
    for (const cell of [null, new Uint8Array(0), new Uint8Array(40), ""]) expect(await empty(cell)).toEqual([[[21, "stroke", 0, 0, false]], []]);

    const numbers = await importSpec(
      penSpec([
        { id: 21, layerId: 2, role: "stroke", vectorDataCell: 7 },
        { id: 22, layerId: 2, role: "fill", vectorDataCell: 0.5 },
        { id: 23, layerId: 2, role: "balloon", data: encodeVectorData([{ kind: "balloon", points: [{ x: 1, y: 1 }] }]) },
      ]),
    );
    expect(listsOf(byId(numbers.layers, 2))).toEqual([
      [21, "stroke", 0, 0, true],
      [22, "fill", 0, 0, true],
      [23, "balloon", 1, 1, false],
    ]);
    const message = "목록 데이터 칸이 BLOB·글자가 아니라 수라서 읽지 않았다";
    expect(numbers.warnings).toEqual([semantic("clip-vector-data-invalid", message, `${PEN} 획 목록 21`), semantic("clip-vector-data-invalid", message, `${PEN} 채움 목록 22`)]);
  });

  it("벡터 데이터가 규칙과 맞지 않으면 앞의 객체만 쓰고 경고를 레이어·목록 경로와 함께 남긴다", async () => {
    const broken = encodeVectorData([stroke(1), { ...stroke(2), headerSize: 88, commonSize: 70 }]);
    const result = await importSpec(penSpec([{ id: 21, layerId: 2, role: "stroke", data: broken }]));

    expect(listsOf(byId(result.layers, 2))).toEqual([[21, "stroke", 1, 2, true]]);
    expect(result.warnings).toEqual([
      semantic("clip-vector-header-unexpected", "객체 2(위치 264): 공통 머리 크기 70로는 칸이 겹친다(72이거나 76 이상이어야 한다)", `${PEN} 획 목록 21`),
    ]);
  });

  it("객체의 종류는 데이터가 아니라 목록이 정한다: 한 목록을 두 연결 열이 가리키면 열마다 그 종류로 푼 목록이 된다", async () => {
    const data = encodeVectorData([{ brushStyleId: 5, brushSize: 2, points: [{ x: 1, y: 2 }] }]);
    const result = await importSpec(penSpec([{ id: 21, layerId: 2, role: "stroke", data }], { VectorNormalFillIndex: 21 }));

    const [strokes, fills] = byId(result.layers, 2).vector!.lists;
    expect([strokes!.role, strokes!.objects[0]!.kind, strokes!.objects[0]!.brushStyleId, strokes!.objects[0]!.fillStyleId]).toEqual(["stroke", "stroke", 5, null]);
    expect([fills!.role, fills!.objects[0]!.kind, fills!.objects[0]!.brushStyleId, fills!.objects[0]!.fillStyleId]).toEqual(["fill", "fill", null, 5]);
    expect(result.warnings).toEqual([]);
  });

  it("목록 표에 열이 모자라면 알린다: VectorData가 없으면 빈 목록이고, 열쇠 열이 없으면 목록이 없다", async () => {
    const lists: FixtureVectorList[] = [{ id: 21, layerId: 2, role: "stroke", data: encodeVectorData([stroke(1)]) }];
    const without = async (column: string) => {
      const log = newLog();
      const result = await importSpec({ ...penSpec(lists), omitColumns: { VectorObjectList: [column] } }, { openSqlite: createNodeSqliteOpener({ log }) });
      const listRequests = log.selects.filter((request) => request.table === "VectorObjectList" && request.columns.some((requested) => requested.name === "MainId"));
      return { vector: byId(result.layers, 2).vector, kind: byId(result.layers, 2).kind, warnings: result.warnings, columns: listRequests.map((request) => request.columns.map((requested) => requested.name)) };
    };
    const missing = (message: string) => semantic("clip-vector-list-columns-missing", message);
    const noLists = { vectorType: 0, source: "index", lists: [], listsTruncated: false };

    expect(await without("VectorData")).toEqual({
      kind: "vector",
      vector: { ...noLists, lists: [{ id: 21, role: "stroke", objects: [], pointCount: 0, truncated: false }] },
      warnings: [missing("VectorObjectList에 VectorData 열이 없어 벡터 목록을 빈 목록으로 읽었다(CSP도 빈 목록을 만든다)")],
      columns: [["MainId", "CanvasId", "LayerId"]],
    });
    for (const column of ["MainId", "CanvasId"]) {
      expect(await without(column)).toEqual({
        kind: "vector",
        vector: noLists,
        warnings: [missing(`VectorObjectList에 ${column} 열이 없어 벡터 목록 행을 찾지 않았다(CSP도 목록 없이 읽는다)`)],
        columns: [],
      });
    }
    // LayerId는 벡터 레이어를 가려내는 데도 쓴다. 획 연결 열이 있어 종류는 여전히 벡터다.
    expect(await without("LayerId")).toEqual({
      kind: "vector",
      vector: noLists,
      warnings: [missing("VectorObjectList에 LayerId 열이 없어 이 표로 벡터 레이어를 가려내지 못했다"), missing("VectorObjectList에 LayerId 열이 없어 벡터 목록 행을 찾지 않았다(CSP도 목록 없이 읽는다)")],
      columns: [],
    });
  });

  it("벡터 목록을 읽다 판독기가 실패하면 경고만 남기고, 중단 신호는 삼키지 않는다", async () => {
    const spec = penSpec([{ id: 21, layerId: 2, role: "stroke", data: encodeVectorData([stroke(1)]) }]);
    const failing = createNodeSqliteOpener({
      transformRows: (request, rows) => {
        if (isVectorListRequest(request)) throw new Error("목록 읽기 실패");
        return rows;
      },
    });
    const result = await importSpec(spec, { openSqlite: failing });
    expect(byId(result.layers, 2).vector).toBeNull();
    expect(result.warnings).toEqual([semantic("clip-vector-lists-unreadable", "벡터 목록을 읽지 못해 벡터 객체를 읽지 않았다(vector는 null): SQLite 판독기가 실패했다: 목록 읽기 실패")]);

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

describe("importChunkedSqliteDocument: 벡터 관리자와 연결 열(30차 개정)", () => {
  it("VectorNormalType이 NULL이거나 벡터 열이 모두 NULL인 레이어는 목록을 찾지 않고, 목록 표에 행이 있으면 알린다", async () => {
    const lists: FixtureVectorList[] = [
      { id: 21, layerId: 2, role: "stroke", data: encodeVectorData([stroke(1)]) },
      { id: 31, layerId: 3, data: encodeVectorData([stroke(2)]) },
    ];
    const layers: FixtureLayer[] = [{ id: 1, children: [2, 3, 4] }, { id: 2, name: "pen", layerType: 0, overrides: { VectorNormalType: null } }, { id: 3, name: "bare", layerType: 0 }, { id: 4, name: "plain", layerType: 1 }];
    const read = async (extra: Partial<FixtureDocumentSpec> = {}) => {
      const log = newLog();
      const result = await importSpec({ layers, vectorLists: lists, ...extra }, { openSqlite: createNodeSqliteOpener({ log }) });
      return { layers: [2, 3, 4].map((id) => [byId(result.layers, id).kind, byId(result.layers, id).vector]), warnings: result.warnings, asked: log.selects.some(isVectorListRequest) };
    };
    const message = (count: number) =>
      `VectorObjectList에 행이 있지만 벡터 관리자 열(VectorNormalType, 연결 열·옛 목록 열)이 없거나 NULL인 레이어 ${count}개는 목록을 찾지 않았다(vector는 null. CSP도 목록을 만들지 않는다)`;
    const expected = { layers: [["vector", null], ["vector", null], ["raster", null]], warnings: [semantic("clip-vector-type-missing", message(2))], asked: false };

    expect(await read()).toEqual(expected);
    // 표에 VectorNormalType 열이 없어도 같다.
    expect(await read({ omitColumns: { Layer: ["VectorNormalType"] } })).toEqual(expected);
    // 목록 표에 행이 없는 레이어는 알릴 것이 없다.
    expect((await read({ vectorLists: [] })).warnings).toEqual([]);
  });

  it("연결 열이 0이면 그 목록이 없을 뿐이고, 셋 다 0이면 목록 없는 벡터다", async () => {
    const one = await importSpec(penSpec([{ id: 22, layerId: 2, role: "fill", data: encodeVectorData([{ kind: "fill", points: [{ x: 1, y: 1 }] }]) }], { VectorNormalStrokeIndex: 0 }));
    expect([listsOf(byId(one.layers, 2)), one.warnings]).toEqual([[[22, "fill", 1, 1, false]], []]);

    const log = newLog();
    const none = await importSpec(penSpec([], { VectorNormalType: 0, VectorNormalStrokeIndex: 0, VectorNormalFillIndex: 0, VectorNormalBalloonIndex: 0 }), { openSqlite: createNodeSqliteOpener({ log }) });
    expect(byId(none.layers, 2)).toMatchObject({ kind: "vector", vector: { vectorType: 0, source: "index", lists: [], listsTruncated: false } });
    expect([none.warnings, log.selects.some(isVectorListRequest)]).toEqual([[], false]);
  });

  it("연결 열은 부호 없는 32비트로 잘라 찾고, 정수가 아닌 연결 열은 가리키는 목록이 없다", async () => {
    const data = encodeVectorData([stroke(1)]);
    const linked = async (link: FixtureSqlValue, listId: number) => {
      const result = await importSpec(penSpec([{ id: listId, layerId: 2, data, externalId: `extrnlid${"D3".repeat(16)}` }], { VectorNormalStrokeIndex: link }));
      return [listsOf(byId(result.layers, 2)), codes(result.warnings)];
    };

    expect(await linked(-1, 0xffffffff)).toEqual([[[0xffffffff, "stroke", 1, 2, false]], []]);
    expect(await linked(2 ** 32 + 21, 21)).toEqual([[[21, "stroke", 1, 2, false]], []]);
    // 표의 MainId가 음수여도 연결 열은 부호 없는 수로 찾으므로 맞지 않는다.
    expect(await linked(-1, -1)).toEqual([[], ["clip-vector-list-missing"]]);
    // 글자·BLOB은 수가 아니다. 다만 NULL은 아니라서 연결 열 경로이고, 값이 어긋났다고 알린다.
    for (const cell of ["21x", new Uint8Array(40).fill(1)]) expect(await linked(cell, 21)).toEqual([[], ["clip-layer-value-invalid"]]);
  });

  it("MainId·CanvasId·LayerId가 모두 맞는 행만 목록이고, 없는 목록은 한 번에 모아 알린다", async () => {
    const data = encodeVectorData([stroke(1)]);
    const spec: FixtureDocumentSpec = {
      layers: [
        { id: 1, children: [2, 3, 4] },
        { id: 2, name: "canvas", layerType: 0 },
        { id: 3, name: "layer", layerType: 0, overrides: { VectorNormalStrokeIndex: 31 } },
        { id: 4, name: "none", layerType: 0, overrides: { VectorNormalStrokeIndex: 41, VectorNormalFillIndex: 42 } },
      ],
      vectorLists: [
        { id: 21, layerId: 2, role: "stroke", canvasId: 2, data },
        { id: 31, layerId: 9, data },
        { id: 42, layerId: 4, data: encodeVectorData([{ kind: "fill", points: [{ x: 1, y: 1 }] }]) },
      ],
    };
    const result = await importSpec(spec);
    expect([2, 3, 4].map((id) => [byId(result.layers, id).vector?.listsTruncated, listsOf(byId(result.layers, id))])).toEqual([
      [false, []],
      [false, []],
      [false, [[42, "fill", 1, 1, false]]],
    ]);
    expect(result.warnings).toEqual([
      semantic("clip-vector-list-missing", "레이어의 연결 열이 가리키는 VectorObjectList 행(MainId·CanvasId·LayerId가 맞는 행)이 없는 벡터 목록 3개는 읽지 않았다(CSP도 목록을 만들지 않는다)"),
    ]);

    const noTable = await importSpec({ ...spec, omitTables: ["VectorObjectList"] });
    expect(byId(noTable.layers, 4).vector).toEqual({ vectorType: 0, source: "index", lists: [], listsTruncated: false });
    expect(noTable.warnings).toEqual([semantic("clip-vector-list-missing", "VectorObjectList 표가 없어 레이어의 연결 열이 가리키는 벡터 목록 4개가 없다(CSP도 목록을 만들지 않는다)")]);
  });

  it("관리자 열은 레이어 속성과 같은 행에서 함께 읽고 따로 묻지 않는다(같은 MainId 행·다른 캔버스 행이 붙어도)", async () => {
    const log = newLog();
    const result = await importSpec(
      {
        layers: [{ id: 1, children: [2, 3] }, { id: 2, name: "a", layerType: 0 }, { id: 3, name: "b", layerType: 0 }],
        vectorLists: [
          { id: 21, layerId: 2, role: "stroke", data: encodeVectorData([stroke(1)]) },
          { id: 31, layerId: 3, role: "stroke", data: encodeVectorData([stroke(2)]) },
        ],
        // 다른 캔버스의 레이어 2 행을 음수 행 ID로 넣어, MainId가 같을 때 이 캔버스의 행보다 앞에 오게 한다.
        afterBuild: (run) =>
          run(
            "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 2000) INSERT INTO Layer (_PW_ID, MainId, CanvasId, LayerName, LayerType, VectorNormalType, VectorNormalStrokeIndex) SELECT -i, 2, 2, 'other', 0, 0, 99 FROM n",
          ),
      },
      { openSqlite: createNodeSqliteOpener({ log }) },
    );

    expect([2, 3].map((id) => listsOf(byId(result.layers, id)))).toEqual([[[21, "stroke", 1, 2, false]], [[31, "stroke", 1, 2, false]]]);
    expect(log.selects.filter(isVectorColumnRequest)).toEqual([]);
    expect(result.warnings).toEqual([]);
  });

  it("같은 MainId 행이 있으면 레이어 속성을 읽은 바로 그 행의 연결 열로 찾는다(색인이 순서를 바꿔도)", async () => {
    const importWith = async (indexes: readonly string[]) => {
      const result = await importSpec({
        layers: [{ id: 1, children: [2, 3] }, { id: 2, name: "a", layerType: 0 }, { id: 3, name: "b", layerType: 0 }],
        vectorLists: [
          { id: 21, layerId: 2, role: "stroke", data: encodeVectorData([stroke(1)]) },
          { id: 31, layerId: 3, role: "stroke", data: encodeVectorData([stroke(2)]) },
        ],
        // 뒤에 넣은 같은 MainId 행은 다른 목록(99)을 가리킨다. 원래 행이 레이어면 목록 21이 있고, 복제 행이 레이어면 목록이 없다.
        afterBuild: (run) => {
          run("INSERT INTO Layer (MainId, CanvasId, LayerName, LayerType, LayerFolder, LayerFirstChildIndex, LayerNextIndex, VectorNormalType, VectorNormalStrokeIndex) VALUES (2, 1, 'dup', 0, 0, 0, 0, 0, 99)");
          for (const index of indexes) run(index);
        },
      });
      const layer = byId(result.layers, 2);
      return { layer: [layer.name, layer.vector?.lists.map((list) => list.id)], names: result.layers.map((entry) => entry.name), codes: codes(result.warnings) };
    };

    expect(await importWith([])).toEqual({ layer: ["a", [21]], names: ["b", "a"], codes: ["clip-layer-duplicate-id"] });
    // 파일이 정한 색인은 같은 MainId 행의 순서를 바꿀 수 있다. 어느 행이 레이어가 되든 이름과 연결 열은 같은 행에서 온다(복제 행이 레이어면 다음
    // 형제를 가리키지 않아 레이어 b는 루트에서 닿지 않는다).
    for (const indexes of [["CREATE INDEX ix ON Layer (MainId, LayerName DESC)", "CREATE INDEX ix2 ON Layer (CanvasId)"], ["CREATE INDEX ix ON Layer (MainId DESC)"]]) {
      const indexed = await importWith(indexes);
      expect([
        ["a", [21]],
        ["dup", []],
      ]).toContainEqual(indexed.layer);
      expect(indexed.codes).not.toContain("clip-layer-rows-crowded");
    }
  });
});

describe("importChunkedSqliteDocument: 인라인 벡터 데이터(30차 개정)", () => {
  /** 획 객체 하나의 데이터를 정확히 `bytes`바이트로 만든다(머리 뒤에 남는 자리를 두어 길이를 맞춘다). */
  const inlineStroke = (bytes: number, x: number): Uint8Array => {
    const points = Array.from({ length: Math.floor((bytes - 88) / 100) }, (_, index) => ({ x: x + index, y: 0 }));
    return encodeVectorData([{ kind: "stroke", headerSize: bytes - points.length * 100, pointSize: 100, points }]);
  };
  const isDataRequest = (request: ClipSqliteSelect): boolean => isVectorListRequest(request) && request.columns[0]!.name === "CanvasId";
  const importLogged = async (spec: FixtureDocumentSpec, transformRows?: (request: ClipSqliteSelect, rows: ClipSqliteValue[][]) => ClipSqliteValue[][]) => {
    const log = newLog();
    const result = await importSpec(spec, { openSqlite: createNodeSqliteOpener({ log, ...(transformRows === undefined ? {} : { transformRows }) }) });
    return { pen: byId(result.layers, 2), warnings: result.warnings, dataRequests: log.selects.filter(isDataRequest).length };
  };

  it("VectorData가 40바이트가 아닌 BLOB이면 칸의 바이트가 목록 데이터다. 4,096바이트까지는 목록 행과 함께 오고 더 크면 따로 읽는다", async () => {
    for (const [bytes, points, requests] of [
      [264, 1, 0],
      [4096, 40, 0],
      [4097, 40, 1],
      [1_100_000, 10_999, 1],
    ] as const) {
      const read = await importLogged(penSpec([{ id: 21, layerId: 2, role: "stroke", vectorDataCell: inlineStroke(bytes, 5) }]));
      expect([listsOf(read.pen), read.warnings, read.dataRequests]).toEqual([[[21, "stroke", 1, points, false]], [], requests]);
      expect(read.pen.vector!.lists[0]!.objects[0]!.points.x[points - 1]).toBe(5 + points - 1);
    }
  });

  it("외부 ID는 정확히 40바이트인 BLOB(또는 글자)이다. 39·41바이트 BLOB은 목록 데이터로 읽는다", async () => {
    const externalId = `extrnlid${"5A".repeat(16)}`;
    const data = encodeVectorData([stroke(1)]);
    const read = (cell: FixtureSqlValue) => importLogged({ ...penSpec([{ id: 21, layerId: 2, role: "stroke", vectorDataCell: cell }]), rawExtaPayloads: [encodeClipExternalChunkPayload({ externalId, data })] });
    const bytes = new TextEncoder().encode(externalId);

    for (const cell of [bytes, externalId]) {
      const found = await read(cell);
      expect([listsOf(found.pen), found.warnings]).toEqual([[[21, "stroke", 1, 2, false]], []]);
    }
    for (const cell of [bytes.subarray(0, 39), Uint8Array.of(...bytes, 0)]) {
      const inline = await read(cell);
      expect([listsOf(inline.pen), codes(inline.warnings)]).toEqual([[[21, "stroke", 0, 0, true]], ["clip-vector-data-truncated"]]);
    }
  });

  it("큰 인라인 데이터는 처음 찾은 바로 그 행에서 다시 읽는다(같은 MainId의 다른 행이 앞뒤에 있어도)", async () => {
    const read = await importLogged({
      layers: [{ id: 1, children: [2] }, { id: 2, name: "pen", layerType: 0 }],
      vectorLists: [
        { id: 21, layerId: 2, canvasId: 2, vectorDataCell: inlineStroke(5000, 100) },
        { id: 21, layerId: 2, role: "stroke", vectorDataCell: inlineStroke(5000, 200) },
        { id: 21, layerId: 2, vectorDataCell: inlineStroke(5000, 300) },
      ],
    });
    expect([read.pen.vector!.lists[0]!.objects[0]!.points.x[0], read.warnings, read.dataRequests]).toEqual([200, [], 1]);
  });

  it("다시 읽은 행이 처음 찾은 행과 다르거나 판독기가 실패하면 그 목록만 비우고 알린다", async () => {
    const spec = penSpec([
      { id: 21, layerId: 2, role: "stroke", vectorDataCell: inlineStroke(5000, 1) },
      { id: 22, layerId: 2, role: "fill", data: encodeVectorData([{ kind: "fill", points: [{ x: 1, y: 1 }] }]) },
    ]);
    const lists = [
      [21, "stroke", 0, 0, true],
      [22, "fill", 1, 1, false],
    ];
    const changed = await importLogged(spec, (request, rows) => (isDataRequest(request) ? [] : rows));
    expect([listsOf(changed.pen), changed.warnings]).toEqual([
      lists,
      [semantic("clip-vector-inline-unreadable", "인라인 벡터 데이터를 다시 읽은 행이 처음 찾은 행과 맞지 않아 읽지 않았다", `${PEN} 획 목록 21`)],
    ]);
    const failed = await importLogged(spec, (request, rows) => {
      if (isDataRequest(request)) throw new Error("칸 읽기 실패");
      return rows;
    });
    expect([listsOf(failed.pen), failed.warnings]).toEqual([
      lists,
      [semantic("clip-vector-inline-unreadable", "인라인 벡터 데이터를 읽지 못했다: SQLite 판독기가 실패했다: 칸 읽기 실패", `${PEN} 획 목록 21`)],
    ]);
  });
});

describe("importChunkedSqliteDocument: 옛 벡터 목록 열(30차 개정)", () => {
  const externalId = `extrnlid${"B7".repeat(16)}`;
  const externalBytes = new TextEncoder().encode(externalId);
  const fillData = encodeVectorData([{ kind: "fill", fillStyleId: 4, points: [{ x: 3, y: 4 }] }]);
  const read = async (overrides: NonNullable<FixtureLayer["overrides"]>, transformRows?: (request: ClipSqliteSelect, rows: ClipSqliteValue[][]) => ClipSqliteValue[][]) => {
    const log = newLog();
    const result = await importSpec(
      { ...penSpec([], overrides), rawExtaPayloads: [encodeClipExternalChunkPayload({ externalId, data: fillData })] },
      { openSqlite: createNodeSqliteOpener({ log, ...(transformRows === undefined ? {} : { transformRows }) }) },
    );
    return { pen: byId(result.layers, 2), warnings: result.warnings, cells: log.selects.filter(isVectorColumnRequest).map((request) => request.columns.map((column) => [column.name, column.mode ?? column.limit])) };
  };
  const EMPTY_FILL = [null, "fill", 0, 0, false];
  const EMPTY_BALLOON = [null, "balloon", 0, 0, false];

  it("연결 열이 모두 NULL이면 옛 열 셋에서 늘 목록 셋을 만들고, 벡터 레이어로 판정한다", async () => {
    const { pen, warnings, cells } = await read({ VectorNormalStroke: encodeVectorData([stroke(1)]), VectorNormalFill: externalBytes });

    expect(pen.kind).toBe("vector");
    expect(pen.vector).toMatchObject({ vectorType: 0, source: "columns", listsTruncated: false });
    expect(listsOf(pen)).toEqual([[null, "stroke", 1, 2, false], [null, "fill", 1, 1, false], EMPTY_BALLOON]);
    expect(pen.vector!.lists[1]!.objects[0]).toMatchObject({ kind: "fill", fillStyleId: 4 });
    expect(warnings).toEqual([]);
    // 레이어 행에서는 길이만 받고, 비어 있지 않은 칸만 그 길이로 한 번씩 읽는다.
    expect(cells.map((columns) => columns.filter(([name]) => String(name).startsWith("VectorNormal")))).toEqual([[["VectorNormalStroke", 264]], [["VectorNormalFill", 40]]]);
  });

  it("칸의 규칙은 VectorData와 같다: 글자는 외부 ID, 빈 BLOB·NUL 40개는 빈 목록, 수는 어긋난 칸이다", async () => {
    const text = await read({ VectorNormalFill: externalId });
    expect([listsOf(text.pen), text.warnings]).toEqual([[[null, "stroke", 0, 0, false], [null, "fill", 1, 1, false], EMPTY_BALLOON], []]);

    const empty = await read({ VectorNormalStroke: new Uint8Array(0), VectorNormalFill: new Uint8Array(40), VectorNormalBalloon: "" });
    expect([listsOf(empty.pen), empty.warnings]).toEqual([[[null, "stroke", 0, 0, false], EMPTY_FILL, EMPTY_BALLOON], []]);

    const number = await read({ VectorNormalStroke: 7 });
    expect([listsOf(number.pen), number.warnings]).toEqual([
      [[null, "stroke", 0, 0, true], EMPTY_FILL, EMPTY_BALLOON],
      [semantic("clip-vector-data-invalid", "목록 데이터 칸이 BLOB·글자가 아니라 수라서 읽지 않았다", `${PEN} 획 목록(VectorNormalStroke)`)],
    ]);

    const absent = await read({ VectorNormalBalloon: new TextEncoder().encode(`extrnlid${"C1".repeat(16)}`) });
    expect([listsOf(absent.pen), absent.warnings]).toEqual([
      [[null, "stroke", 0, 0, false], EMPTY_FILL, EMPTY_BALLOON],
      [semantic("clip-vector-external-absent", "외부 블록이 컨테이너에 없어 저장된 벡터 데이터가 없는 것으로 보았다", `${PEN} 말풍선 목록(VectorNormalBalloon)`)],
    ]);
  });

  it("연결 열이 하나라도 NULL이 아니면 옛 열은 읽지 않는다", async () => {
    const { pen, warnings, cells } = await read({ VectorNormalStroke: encodeVectorData([stroke(1)]), VectorNormalFillIndex: 0 });
    expect(pen.vector).toEqual({ vectorType: 0, source: "index", lists: [], listsTruncated: false });
    expect([warnings, cells]).toEqual([[], []]);
  });

  it("칸을 다시 읽지 못하거나 길이가 다르면 그 목록만 비우고 알린다", async () => {
    const overrides = { VectorNormalStroke: encodeVectorData([stroke(1)]), VectorNormalFill: externalBytes };
    const isStrokeCell = (request: ClipSqliteSelect) => isVectorColumnRequest(request) && request.columns.some((column) => column.name === "VectorNormalStroke");
    const lists = [[null, "stroke", 0, 0, true], [null, "fill", 1, 1, false], EMPTY_BALLOON];
    const path = `${PEN} 획 목록(VectorNormalStroke)`;
    const mismatch = semantic("clip-vector-inline-unreadable", "VectorNormalStroke 칸을 다시 읽지 못했거나 레이어 행에서 잰 길이(264바이트)와 달라 읽지 않았다", path);

    const shortened = await read(overrides, (request, rows) => (isStrokeCell(request) ? rows.map((row) => row.map((value) => (value instanceof Uint8Array ? value.subarray(0, 263) : value))) : rows));
    expect([listsOf(shortened.pen), shortened.warnings]).toEqual([lists, [mismatch]]);
    const gone = await read(overrides, (request, rows) => (isStrokeCell(request) ? [] : rows));
    expect(listsOf(gone.pen)).toEqual(lists);
    expect(gone.warnings).toContainEqual(mismatch);
    const failed = await read(overrides, (request, rows) => {
      if (isStrokeCell(request)) throw new Error("칸 읽기 실패");
      return rows;
    });
    expect([listsOf(failed.pen), failed.warnings]).toEqual([lists, [semantic("clip-vector-inline-unreadable", "인라인 벡터 데이터를 읽지 못했다: SQLite 판독기가 실패했다: 칸 읽기 실패", path)]]);
  });
});
