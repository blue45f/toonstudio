import { describe, expect, it } from "vitest";

import {
  addBrushColumns,
  addGraph,
  addManager,
  addStyle,
  brushSpec,
  createBrushTables,
  effectorBytes,
  f,
  graphBytes,
  input,
  isBrushBatch,
  isBrushRequest,
  linkCanvas,
  messages,
  newLog,
  NO_EFFECT,
  pointsOf,
  shape,
  standardBrushes,
  standardRows,
  stroke,
  u,
  type BrushRun,
  type BrushVectorObjects,
} from "../../../../tests/corpus/formats/chunked-sqlite-brush-fixtures";
import { buildClipDocument, FIXTURE_CANVAS_ID, type FixtureDocumentSpec } from "../../../../tests/corpus/formats/chunked-sqlite-document-fixtures";
import { importSpec } from "../../../../tests/corpus/formats/chunked-sqlite-document-test-kit";
import { encodeVectorData } from "../../../../tests/corpus/formats/chunked-sqlite-vector-fixtures";
import { createNodeSqliteOpener, type NodeSqliteOptions } from "../../../../tests/corpus/formats/node-sqlite-clip-reader";
import { readClipBrushStyles } from "../chunked-sqlite-brush-reader";
import {
  CLIP_BRUSH_DEFAULT_GRAPH_POINTS,
  CLIP_BRUSH_EFFECTOR_COLUMNS,
  CLIP_BRUSH_INTEGER_COLUMNS,
  CLIP_BRUSH_INTEGER_DEFAULTS,
  CLIP_BRUSH_VALUE_COLUMNS,
  CLIP_BRUSH_VALUE_DEFAULTS,
  CLIP_DOCUMENT_LIMITS,
  ClipDocumentError,
  clipBrushSize,
  type ClipBrushStyle,
  type ClipSqliteSelect,
} from "../chunked-sqlite-document";
import { ClipIssueList } from "../chunked-sqlite-issues";
import { CLIP_STYLE_CHAIN_LIMITS, type ClipStyleChainLimits } from "../chunked-sqlite-style-chain";

// ---------------------------------------------------------------------------
// 읽기 보조
// ---------------------------------------------------------------------------

interface BrushRead {
  readonly styles: ReadonlyMap<number, ClipBrushStyle>;
  readonly ids: number[];
  readonly warnings: string[][];
  /** `unsupported` 가운데 브러시 설정의 것. */
  readonly unsupported: string[][];
  /** 브러시 설정을 읽으려고 한 조회(차례대로). */
  readonly requests: ClipSqliteSelect[];
  readonly tables: string[];
}

/**
 * `build`(기본은 표준 브러시 표)에 `change`를 더한 문서를 가져와 브러시 결과만 본다. `reader`로 시험용 판독기의 행 바꾸기를 준다.
 */
async function read(objects: BrushVectorObjects, change?: (run: BrushRun) => void, reader: NodeSqliteOptions = {}, build: (run: BrushRun) => void = standardBrushes): Promise<BrushRead> {
  const log = newLog();
  const spec = brushSpec(objects, (run) => {
    build(run);
    change?.(run);
  });
  const result = await importSpec(spec, { vectorBrushStyles: true, openSqlite: createNodeSqliteOpener({ ...reader, log }) });
  const styles = result.brushStyles!;
  const requests = log.selects.filter(isBrushRequest);
  return {
    styles,
    ids: [...styles.keys()],
    warnings: messages(result.warnings),
    unsupported: messages(result.unsupported.filter((issue) => issue.code.startsWith("clip-brush"))),
    requests,
    tables: requests.map((request) => request.table),
  };
}

const sql =
  (statement: string, ...params: Parameters<BrushRun> extends [string, ...infer Rest] ? Rest : never) =>
  (run: BrushRun): void =>
    run(statement, ...params);

const MANAGER_MISSING = "브러시 설정을 찾지 못했다(CSP는 이때 이 캔버스의 벡터 레이어 내용도 읽지 않는다)";
/** 판독기가 스스로 읽지 않기로 한 자리의 관리자 진단(CSP와 같다고 적지 않는다). */
const managerSkipped = (why: string, csp: string): string => `${why} 브러시 설정을 읽지 않았다(판독기의 규칙이다. ${csp})`;
const outside = (id: number): string[] => ["clip-brush-style-unresolved", `벡터 객체가 가리키는 브러시 설정 ${id}가 BrushStyle 표에는 있지만 관리자 사슬 밖이라 CSP처럼 읽지 않았다`];
/** 수가 아닌 연결 칸에서 판독기가 사슬을 끊은 뒤의 "사슬 밖" 진단. */
const outsideShortened = (id: number): string[] => [
  "clip-brush-style-unresolved",
  `벡터 객체가 가리키는 브러시 설정 ${id}가 BrushStyle 표에는 있지만 판독기가 수가 아닌 연결 칸에서 끊은 관리자 사슬 밖이라 읽지 않았다(CSP는 사슬을 더 따라간다)`,
];
const absent = (id: number): string[] => ["clip-brush-style-unresolved", `벡터 객체가 가리키는 브러시 설정 ${id}가 이 캔버스의 BrushStyle 행이 없어 CSP처럼 읽지 않았다`];
const graphMissing = (label: string, column: string, graphId: number): string[] => ["clip-brush-graph-missing", `${label}의 ${column}가 가리키는 그래프 ${graphId}가 그래프 사슬에 없어 CSP처럼 기본 곡선을 썼다`];
const graphMissingShortened = (label: string, column: string, graphId: number): string[] => [
  "clip-brush-graph-missing",
  `${label}의 ${column}가 가리키는 그래프 ${graphId}가 판독기가 수가 아닌 연결 칸에서 끊은 그래프 사슬에 없어 기본 곡선을 썼다(CSP는 사슬을 더 따라간다)`,
];
const OWN_CHAIN_RULE = "(판독기의 규칙이다. CSP는 SQLite가 수로 바꾼 값으로 더 따라간다)";
const OWN_HEAD_RULE = "(판독기의 규칙이다. CSP는 SQLite가 수로 바꾼 값에서 시작한다)";
const valueInvalid = (label: string, names: string): string[] => [
  "clip-brush-value-invalid",
  `${label}의 ${names} 칸이 수가 아니거나 유한하지 않아 판독기가 CSP의 생성자 기본값으로 바꿨다(CSP는 SQLite가 바꾼 값을 그대로 쓴다)`,
];
const columnNames = (request: ClipSqliteSelect | undefined): string[] => (request?.columns ?? []).map((column) => column.name);
const pressureGraphOf = (result: BrushRead, id = 11) => result.styles.get(id)!.effectors.SizeEffector!.pressureGraph!;

const STANDARD_TABLES = ["Canvas", "BrushStyleManager", "BrushStyle", "BrushStyle", "BrushEffectorGraphData", "BrushEffectorGraphData"];

// ---------------------------------------------------------------------------
// 문서에서 읽기
// ---------------------------------------------------------------------------

describe("importChunkedSqliteDocument: 브러시 설정(vectorBrushStyles)", () => {
  it("벡터 객체가 가리키는 설정을 관리자 사슬에서 찾아 효과·그래프·값과 함께 싣는다", async () => {
    const result = await read([stroke(11), shape(12, 13), stroke(11), shape(0, 0), stroke(13)]);

    expect([result.warnings, result.unsupported]).toEqual([[], []]);
    expect(result.ids).toEqual([11, 12, 13]);

    const first = result.styles.get(11)!;
    expect([first.id, first.dualStyleId, first.dualStyle]).toEqual([11, 0, null]);
    // 수 열은 늘 다 채운다: 표에 없는 열과 NULL 칸은 CSP가 설정을 만들 때 두는 값이다.
    expect(first.values).toEqual({ ...CLIP_BRUSH_VALUE_DEFAULTS, PenRadius: 5.5, FlowBase: 0.75 });
    expect(first.integers).toEqual({ ...CLIP_BRUSH_INTEGER_DEFAULTS, StyleFlag: 3, RotationEffector: 1 });
    expect([Object.keys(first.effectors), Object.keys(first.values), Object.keys(first.integers)]).toEqual([[...CLIP_BRUSH_EFFECTOR_COLUMNS], [...CLIP_BRUSH_VALUE_COLUMNS], [...CLIP_BRUSH_INTEGER_COLUMNS]]);
    const size = first.effectors.SizeEffector!;
    expect([size.flags, size.pressureMin, size.pressureGraphId, size.pressureGraph?.id, pointsOf(size.pressureGraph)]).toEqual([0x11, 0.25, 31, 31, [[0, 0], [0.4, 0.7], [1, 1]]]);
    expect(first.effectors.FlowEffector).toEqual({ ...NO_EFFECT, flags: 1 });
    // NULL 칸과 없는 열은 효과가 없는 기본값이다.
    expect(first.effectors.ThicknessEffector).toEqual(NO_EFFECT);
    expect(first.effectors.OpacityEffector).toEqual(NO_EFFECT);

    const second = result.styles.get(12)!;
    expect(second.effectors.SizeEffector).toMatchObject({ flags: 0x21, tiltMin: 0.5, tiltGraphId: 32, tiltMax: 0.75 });
    expect(pointsOf(second.effectors.SizeEffector?.tiltGraph)).toEqual([[0, 1], [0.3, 0.6], [0.7, 0.2], [1, 0]]);
    expect(second.effectors.FlowEffector).toEqual(NO_EFFECT);
    expect([second.values, second.integers]).toEqual([CLIP_BRUSH_VALUE_DEFAULTS, CLIP_BRUSH_INTEGER_DEFAULTS]);
    // 설정마다 제 객체를 가진다(기본값 표를 함께 쓰지 않는다).
    expect(second.values).not.toBe(CLIP_BRUSH_VALUE_DEFAULTS);
    expect(second.values).not.toBe(result.styles.get(13)!.values);
    expect(second.integers).not.toBe(CLIP_BRUSH_INTEGER_DEFAULTS);

    const third = result.styles.get(13)!;
    const velocity = third.effectors.SizeEffector!.velocityGraph!;
    expect([velocity.id, pointsOf(velocity)]).toEqual([null, CLIP_BRUSH_DEFAULT_GRAPH_POINTS.velocity]);
    // 같은 그래프는 한 객체를 함께 쓴다.
    expect(third.effectors.FlowEffector?.pressureGraph).toBe(size.pressureGraph);
    expect(clipBrushSize(10, third.effectors.SizeEffector!, input({ velocity: 0.5 }), false)).toBe(6.25);
  });

  it("CSP처럼 캔버스 칸 → 관리자 행 → 사슬 → 번호 묶음의 차례로 묻는다", async () => {
    const result = await read([stroke(11)]);
    const number = (name: string) => ({ name, limit: 16, textLimit: 0 });

    expect(result.requests).toEqual([
      { table: "Canvas", columns: [number("BrushStyleManager")], where: { column: "MainId", in: [FIXTURE_CANVAS_ID] }, limit: 1 },
      { table: "BrushStyleManager", columns: [number("CanvasId"), number("FirstBrushStyle"), number("FirstGraphData")], where: { column: "MainId", in: [1] }, limit: 65 },
      { table: "BrushStyle", columns: [number("MainId"), number("CanvasId"), number("NextIndex")], limit: 65_537 },
      {
        table: "BrushStyle",
        columns: [
          number("MainId"),
          number("CanvasId"),
          { name: "SizeEffector", limit: 64, textLimit: 0 },
          { name: "FlowEffector", limit: 64, textLimit: 0 },
          { name: "ThicknessEffector", limit: 64, textLimit: 0 },
          number("PenRadius"),
          number("FlowBase"),
          number("StyleFlag"),
          number("RotationEffector"),
        ],
        where: { column: "MainId", in: [11] },
        limit: 1,
      },
      { table: "BrushEffectorGraphData", columns: [number("MainId"), number("CanvasId"), number("NextIndex")], limit: 65_537 },
      {
        table: "BrushEffectorGraphData",
        columns: [number("MainId"), number("CanvasId"), number("ControlNumber"), number("ControlDataSize"), { name: "ControlPoints", limit: 4097, textLimit: 0 }],
        where: { column: "MainId", in: [31] },
        limit: 1,
      },
    ]);
  });

  it("말풍선 객체의 채움 설정 번호(fillStyleId)는 FillStyle 번호라 브러시 설정으로 찾지 않는다", async () => {
    // 14는 사슬 밖, 99는 없는 번호다. 브러시 설정 번호로 찾았다면 경고가 남는다.
    const mixed = await read([shape(12, 14), shape(0, 13), shape(12, 99)]);
    expect([mixed.ids, mixed.warnings]).toEqual([[12], []]);

    const none = await read([shape(0, 13), shape(0, 99), stroke(0)]);
    expect([none.ids, none.warnings, none.requests]).toEqual([[], [], []]);
  });

  it("옵션이 거짓이면 null이고, 가리키는 설정이 없으면(0만) 표가 없어도 빈 결과다. 둘 다 브러시 표를 묻지 않는다", async () => {
    // 옵션을 빼도, false로 줘도 읽지 않는다(true일 때만 읽는다).
    for (const option of [{}, { vectorBrushStyles: false }]) {
      const log = newLog();
      const off = await importSpec(brushSpec([stroke(11)], standardBrushes), { ...option, openSqlite: createNodeSqliteOpener({ log }) });
      expect(off.brushStyles).toBeNull();
      expect(log.selects.filter(isBrushRequest)).toEqual([]);
    }

    const empty = await read([stroke(0), shape(0, 0)], undefined, {}, () => undefined);
    expect([empty.styles, empty.warnings, empty.requests]).toEqual([new Map(), [], []]);
  });

  it("관리자 사슬 밖이거나 이 캔버스에 행이 없는 설정은 CSP처럼 읽지 않고 알린다", async () => {
    const result = await read([stroke(99), stroke(14), shape(13, 0), stroke(98)], (run) => addStyle(run, 98, { CanvasId: 2, NextIndex: 0 }));

    expect(result.ids).toEqual([13]);
    expect(result.warnings).toEqual([outside(14), absent(98), absent(99)]);
    // 사슬 밖의 번호는 묻지 않는다(13의 흐름 효과가 그래프 31을 가리킨다).
    expect(result.requests.filter(isBrushBatch).map((request) => [request.table, request.where?.in])).toEqual([
      ["BrushStyle", [13]],
      ["BrushEffectorGraphData", [31]],
    ]);
  });

  it("결과는 행이 놓인 차례와 상관없이 번호가 작은 설정부터 싣는다", async () => {
    const result = await read([stroke(13), stroke(11), stroke(12)], undefined, {}, (run) => {
      createBrushTables(run);
      linkCanvas(run, 1);
      addManager(run, 1, FIXTURE_CANVAS_ID, 0, 13);
      addStyle(run, 13, { NextIndex: 12 });
      addStyle(run, 12, { NextIndex: 11 });
      addStyle(run, 11, { NextIndex: 0 });
    });
    expect([result.ids, result.warnings]).toEqual([[11, 12, 13], []]);
  });

  it("관리자는 루트 폴더가 아니라 캔버스의 번호로 찾는다", async () => {
    // 루트 폴더 번호(5)를 캔버스 번호와 다르게 둔다.
    const log = newLog();
    const base = brushSpec([stroke(11)], standardBrushes);
    const spec: FixtureDocumentSpec = { ...base, canvas: { rootFolder: 5 }, layers: [{ id: 5, children: [2] }, ...base.layers.slice(1)] };
    const result = await importSpec(spec, { vectorBrushStyles: true, openSqlite: createNodeSqliteOpener({ log }) });

    expect([[...result.brushStyles!.keys()], messages(result.warnings)]).toEqual([[11], []]);
    expect(log.selects.filter(isBrushRequest)[0]?.where).toEqual({ column: "MainId", in: [FIXTURE_CANVAS_ID] });
  });

  it("벡터 레이어 여럿과 한 레이어의 목록 여럿이 가리키는 설정을 모두 읽는다", async () => {
    // 레이어 2의 둘째 목록(22)과 둘째 벡터 레이어(3)만 가리키는 설정을 따로 둔다.
    const spec: FixtureDocumentSpec = {
      layers: [
        { id: 1, children: [2, 3] },
        { id: 2, name: "pen", layerType: 0 },
        { id: 3, name: "ink", layerType: 0 },
      ],
      vectorLists: [
        { id: 21, layerId: 2, role: "stroke", data: encodeVectorData([stroke(11)]) },
        { id: 22, layerId: 2, role: "balloon", data: encodeVectorData([shape(12, 0)]) },
        { id: 31, layerId: 3, role: "stroke", data: encodeVectorData([stroke(13)]) },
      ],
      afterBuild: standardBrushes,
    };
    const result = await importSpec(spec, { vectorBrushStyles: true, openSqlite: createNodeSqliteOpener() });

    expect([[...result.brushStyles!.keys()], messages(result.warnings)]).toEqual([[11, 12, 13], []]);
  });
});

describe("importChunkedSqliteDocument: 브러시 관리자 행", () => {
  it("캔버스 칸이 없거나 NULL·0이거나, 그 번호와 캔버스에 맞는 관리자 행이 없으면 알리고 빈 결과다", async () => {
    const missingWith = async (message: string, change: (run: BrushRun) => void, tables: string[]): Promise<void> => {
      const result = await read([stroke(11)], change);
      expect([result.ids, result.warnings, result.tables]).toEqual([[], [["clip-brush-manager-missing", message]], tables]);
    };
    const missing = (why: string, change: (run: BrushRun) => void, tables: string[]): Promise<void> => missingWith(`${why} ${MANAGER_MISSING}`, change, tables);

    await missing("Canvas 표에 BrushStyleManager 열이 없어", sql("ALTER TABLE Canvas DROP COLUMN BrushStyleManager"), []);
    await missing("Canvas.BrushStyleManager가 NULL이거나 0이라", (run) => linkCanvas(run, null), ["Canvas"]);
    await missing("Canvas.BrushStyleManager가 NULL이거나 0이라", (run) => linkCanvas(run, 0), ["Canvas"]);
    // 아래 32비트가 0이면 0이다.
    await missing("Canvas.BrushStyleManager가 NULL이거나 0이라", sql("UPDATE Canvas SET BrushStyleManager = 4294967296"), ["Canvas"]);
    await missing("BrushStyleManager 표가 없어", sql("DROP TABLE BrushStyleManager"), ["Canvas"]);

    // 판독기가 스스로 읽지 않는 자리는 CSP가 그렇게 읽는다고 적지 않는다: CSP는 수가 아닌 칸을 SQLite의 변환으로 읽는다(글자 '1'이나 BLOB x'31'은
    // 관리자 1을 찾는다). 열쇠 열이 없는 표에서 CSP가 어떻게 하는지는 확인하지 못했다.
    const converted = managerSkipped("Canvas.BrushStyleManager가 수가 아니라", "CSP는 SQLite가 수로 바꾼 값으로 관리자 행을 찾는다");
    await missingWith(converted, (run) => linkCanvas(run, "one"), ["Canvas"]);
    await missingWith(converted, (run) => linkCanvas(run, Uint8Array.of(0x31)), ["Canvas"]);
    const noKeys = managerSkipped("BrushStyleManager 표에 MainId·CanvasId 열이 없어", "CSP가 이때 어떻게 읽는지는 확인하지 못했다");
    await missingWith(noKeys, sql("ALTER TABLE BrushStyleManager DROP COLUMN CanvasId"), ["Canvas"]);
    await missingWith(noKeys, sql("ALTER TABLE BrushStyleManager DROP COLUMN MainId"), ["Canvas"]);

    const found = ["Canvas", "BrushStyleManager"];
    await missing("MainId가 1이고 이 캔버스(1)에 딸린 BrushStyleManager 행이 없어", sql("UPDATE BrushStyleManager SET CanvasId = 2"), found);
    await missing("MainId가 1이고 이 캔버스(1)에 딸린 BrushStyleManager 행이 없어", sql("UPDATE BrushStyleManager SET CanvasId = NULL"), found);
    await missing("MainId가 1이고 이 캔버스(1)에 딸린 BrushStyleManager 행이 없어", sql("UPDATE BrushStyleManager SET CanvasId = 'one'"), found);
    await missing("MainId가 1이고 이 캔버스(1)에 딸린 BrushStyleManager 행이 없어", sql("UPDATE BrushStyleManager SET CanvasId = 1.5"), found);
    await missing("MainId가 1이고 이 캔버스(1)에 딸린 BrushStyleManager 행이 없어", sql("DELETE FROM BrushStyleManager"), found);
    // 관리자 행은 캔버스 칸의 번호로만 찾는다: 이 캔버스의 행이 있어도 번호가 다르면 관리자가 없다.
    await missing("MainId가 5이고 이 캔버스(1)에 딸린 BrushStyleManager 행이 없어", (run) => linkCanvas(run, 5), found);
  });

  it("캔버스 칸의 번호는 칸의 아래 32비트(부호 없음)이고 실수 칸은 0 쪽으로 버린다", async () => {
    for (const change of [sql("UPDATE Canvas SET BrushStyleManager = 1.9"), sql("UPDATE Canvas SET BrushStyleManager = 4294967297"), sql("UPDATE Canvas SET BrushStyleManager = -4294967295")]) {
      const result = await read([stroke(11)], change);
      expect([result.ids, result.warnings, result.tables]).toEqual([[11], [], STANDARD_TABLES]);
      expect(result.requests[1]?.where).toEqual({ column: "MainId", in: [1] });
    }

    // 아래 32비트가 2^31 이상인 번호는 음수가 아니라 큰 양수다: MainId가 −1인 행을 찾지 않는다.
    const negative = await read([stroke(11)], (run) => {
      run("UPDATE Canvas SET BrushStyleManager = -1");
      run("UPDATE BrushStyleManager SET MainId = -1");
    });
    expect(negative.requests[1]?.where).toEqual({ column: "MainId", in: [4294967295] });
    expect(negative.warnings).toEqual([["clip-brush-manager-missing", `MainId가 4294967295이고 이 캔버스(1)에 딸린 BrushStyleManager 행이 없어 ${MANAGER_MISSING}`]]);
  });

  it("번호와 캔버스가 맞는 관리자 행이 둘 이상이면 CSP처럼 처음 행을 따르고 알린다", async () => {
    const managers =
      (...rows: readonly (readonly [number, number, number, number])[]) =>
      (run: BrushRun): void => {
        run("DELETE FROM BrushStyleManager");
        linkCanvas(run, 7);
        for (const row of rows) addManager(run, ...row);
      };
    const other = [7, 2, 0, 12] as const; // 다른 캔버스의 행(번호는 같다)
    const smaller = [3, FIXTURE_CANVAS_ID, 0, 12] as const; // 이 캔버스의 다른 번호(더 작다)
    const first = [7, FIXTURE_CANVAS_ID, 32, 13] as const;
    const second = [7, FIXTURE_CANVAS_ID, 0, 11] as const;
    const objects = [stroke(11), stroke(12), stroke(13)];

    // 먼저 놓인 다른 캔버스의 행이나 번호가 더 작은 행을 고르면 12만, 둘째 행을 고르면 11과 12만 사슬에 든다.
    const ambiguous = await read(objects, managers(other, smaller, first, second));
    expect(ambiguous.ids).toEqual([11, 12, 13]);
    expect(pressureGraphOf(ambiguous).id).toBe(31);
    expect(ambiguous.warnings).toEqual([["clip-brush-manager-ambiguous", "MainId가 7이고 이 캔버스에 딸린 BrushStyleManager 행이 둘 이상이라 CSP처럼 처음 행을 따랐다"]]);

    const swapped = await read(objects, managers(other, smaller, second, first));
    expect(swapped.ids).toEqual([11, 12]);
    expect(swapped.warnings).toEqual([
      ["clip-brush-manager-ambiguous", "MainId가 7이고 이 캔버스에 딸린 BrushStyleManager 행이 둘 이상이라 CSP처럼 처음 행을 따랐다"],
      outside(13),
      graphMissing("브러시 설정 11", "SizeEffector", 31),
      graphMissing("브러시 설정 12", "SizeEffector", 32),
    ]);

    // 맞는 행이 하나면 다른 캔버스의 행이 같은 번호여도 알리지 않는다.
    const single = await read(objects, managers(other, smaller, first));
    expect([single.ids, single.warnings]).toEqual([[11, 12, 13], []]);
  });

  it("사슬의 첫 번호가 NULL·0이거나 열이 없으면 빈 사슬, 수가 아니면 알리고 빈 사슬이다", async () => {
    for (const change of [sql("UPDATE BrushStyleManager SET FirstBrushStyle = NULL"), sql("UPDATE BrushStyleManager SET FirstBrushStyle = 0"), sql("ALTER TABLE BrushStyleManager DROP COLUMN FirstBrushStyle")]) {
      const result = await read([stroke(11)], change);
      expect([result.ids, result.warnings, result.tables]).toEqual([[], [outside(11)], ["Canvas", "BrushStyleManager", "BrushStyle"]]);
    }
    const noColumn = await read([stroke(11)], sql("ALTER TABLE BrushStyleManager DROP COLUMN FirstBrushStyle"));
    expect(columnNames(noColumn.requests[1])).toEqual(["CanvasId", "FirstGraphData"]);

    // 수가 아닌 첫 번호에서 사슬을 비우는 것은 판독기의 규칙이라, 사슬 밖의 번호를 "CSP처럼" 읽지 않았다고 적지 않는다.
    const text = await read([stroke(11)], sql("UPDATE BrushStyleManager SET FirstBrushStyle = 'first', FirstGraphData = x'20'"));
    expect([text.ids, text.warnings]).toEqual([
      [],
      [
        ["clip-brush-chain-invalid", `BrushStyleManager.FirstBrushStyle가 수가 아니라 그 사슬을 비웠다${OWN_HEAD_RULE}`],
        ["clip-brush-chain-invalid", `BrushStyleManager.FirstGraphData가 수가 아니라 그 사슬을 비웠다${OWN_HEAD_RULE}`],
        outsideShortened(11),
      ],
    ]);

    // 그래프 사슬의 첫 번호만 수가 아니면 설정은 읽고, 그래프가 없다는 글이 판독기의 규칙임을 적는다. 그래프 표는 읽지 않는다.
    const graphHead = await read([stroke(11)], sql("UPDATE BrushStyleManager SET FirstGraphData = x'20'"));
    expect([graphHead.ids, pressureGraphOf(graphHead).id, graphHead.warnings, graphHead.tables]).toEqual([
      [11],
      null,
      [["clip-brush-chain-invalid", `BrushStyleManager.FirstGraphData가 수가 아니라 그 사슬을 비웠다${OWN_HEAD_RULE}`], graphMissingShortened("브러시 설정 11", "SizeEffector", 31)],
      ["Canvas", "BrushStyleManager", "BrushStyle", "BrushStyle"],
    ]);
  });

  it("사슬의 첫 번호도 칸의 아래 32비트(부호 없음)이고 실수 칸은 0 쪽으로 버린다", async () => {
    // 13.9 → 13, 31.5 → 31: 그래프 사슬이 31에서 시작해 32는 사슬 밖이다.
    const real = await read([stroke(11), stroke(12)], sql("UPDATE BrushStyleManager SET FirstBrushStyle = 13.9, FirstGraphData = 31.5"));
    expect([real.ids, real.warnings]).toEqual([[11, 12], [graphMissing("브러시 설정 12", "SizeEffector", 32)]]);
    expect(pressureGraphOf(real).id).toBe(31);

    // −4294967283 = 13 − 2^32, 4294967328 = 32 + 2^32.
    const wide = await read([stroke(11), stroke(12)], sql("UPDATE BrushStyleManager SET FirstBrushStyle = -4294967283, FirstGraphData = 4294967328"));
    expect([wide.ids, wide.warnings]).toEqual([[11, 12], []]);
    expect(wide.styles.get(12)!.effectors.SizeEffector!.tiltGraph!.id).toBe(32);
  });
});

describe("importChunkedSqliteDocument: 브러시 설정 사슬", () => {
  const dup = ["clip-brush-chain-invalid", "BrushStyle에서 이 캔버스의 MainId가 겹치는 행이 1종 있어 CSP처럼 MainId마다 처음 행을 따랐다"];

  it("사슬이 돌아오거나 끊기거나 NextIndex가 수가 아니면 거기서 멈추고 알린다", async () => {
    const chain = (statement: string, objects: BrushVectorObjects = [stroke(11), stroke(12)]) => read(objects, sql(statement));

    const cycle = await chain("UPDATE BrushStyle SET NextIndex = 13 WHERE MainId = 12");
    expect([cycle.ids, cycle.warnings]).toEqual([[11, 12], [["clip-brush-chain-invalid", "BrushStyle 사슬이 MainId 13로 돌아와 거기서 멈췄다"]]]);

    const self = await chain("UPDATE BrushStyle SET NextIndex = 11 WHERE MainId = 11");
    expect([self.ids, self.warnings]).toEqual([[11], [["clip-brush-chain-invalid", "BrushStyle 사슬이 MainId 11로 돌아와 거기서 멈췄다"], outside(12)]]);

    const broken = await chain("UPDATE BrushStyle SET NextIndex = 15 WHERE MainId = 11");
    expect([broken.ids, broken.warnings]).toEqual([[11], [["clip-brush-chain-invalid", "BrushStyle 사슬이 가리키는 MainId 15 행이 이 캔버스에 없어 거기서 끝났다"], outside(12)]]);

    const start = await chain("UPDATE BrushStyleManager SET FirstBrushStyle = 77");
    expect([start.ids, start.warnings]).toEqual([[], [["clip-brush-chain-invalid", "BrushStyle 사슬이 가리키는 MainId 77 행이 이 캔버스에 없어 거기서 끝났다"], outside(11), outside(12)]]);

    // 가리키는 번호의 행이 다른 캔버스에만 있어도 끊긴 사슬이다.
    const foreign = await chain("UPDATE BrushStyle SET CanvasId = 2 WHERE MainId = 12");
    expect([foreign.ids, foreign.warnings]).toEqual([[11], [["clip-brush-chain-invalid", "BrushStyle 사슬이 가리키는 MainId 12 행이 이 캔버스에 없어 거기서 끝났다"], absent(12)]]);

    // 수가 아닌 NextIndex에서 끊는 것은 판독기의 규칙이다(CSP는 SQLite의 변환 값으로 더 따라간다). 그 뒤의 번호를 "CSP처럼" 읽지 않았다고 적지 않는다.
    const text = await chain("UPDATE BrushStyle SET NextIndex = 'twelve' WHERE MainId = 11");
    expect([text.ids, text.warnings]).toEqual([[11], [["clip-brush-chain-invalid", `BrushStyle MainId 11의 NextIndex가 수가 아니라 사슬을 거기서 끝냈다${OWN_CHAIN_RULE}`], outsideShortened(12)]]);
    // 이 캔버스에 행이 없는 번호는 사슬을 어디서 끊었든 CSP도 읽지 못한다.
    const textAbsent = await chain("UPDATE BrushStyle SET NextIndex = x'0c' WHERE MainId = 11", [stroke(11), stroke(98)]);
    expect([textAbsent.ids, textAbsent.warnings]).toEqual([[11], [["clip-brush-chain-invalid", `BrushStyle MainId 11의 NextIndex가 수가 아니라 사슬을 거기서 끝냈다${OWN_CHAIN_RULE}`], absent(98)]]);
  });

  it("NextIndex는 칸의 아래 32비트(부호 없음)이고, NULL·0이거나 열이 없으면 사슬의 끝이다", async () => {
    const chain = (statement: string, objects: BrushVectorObjects = [stroke(11), stroke(12)]) => read(objects, sql(statement));

    // 12.9 → 12, 4294967308 = 12 + 2^32, −4294967284 = 12 − 2^32.
    for (const value of ["12.9", "4294967308", "-4294967284"]) {
      const followed = await chain(`UPDATE BrushStyle SET NextIndex = ${value} WHERE MainId = 11`);
      expect([value, followed.ids, followed.warnings]).toEqual([value, [11, 12], []]);
    }

    for (const value of ["NULL", "0", "4294967296", "0.9", "-0.9"]) {
      const ended = await chain(`UPDATE BrushStyle SET NextIndex = ${value} WHERE MainId = 11`);
      expect([value, ended.ids, ended.warnings]).toEqual([value, [11], [outside(12)]]);
    }

    const noColumn = await chain("ALTER TABLE BrushStyle DROP COLUMN NextIndex", [stroke(11), stroke(13)]);
    expect([noColumn.ids, noColumn.warnings]).toEqual([[13], [outside(11)]]);
    expect(columnNames(noColumn.requests[2])).toEqual(["MainId", "CanvasId"]);

    // 열이 없을 때 그 자리로 당겨진 DualStyleIndex 칸을 다음 번호로 읽지 않는다: 13의 둘째 설정 11은 딸린 설정일 뿐 사슬에 들지 않는다.
    const dualOnly = await read([stroke(11), stroke(13)], (run) => {
      addBrushColumns(run, { DualStyleIndex: "INTEGER" });
      run("UPDATE BrushStyle SET DualStyleIndex = 11 WHERE MainId = 13");
      run("ALTER TABLE BrushStyle DROP COLUMN NextIndex");
    });
    expect([dualOnly.ids, dualOnly.styles.get(13)!.dualStyle?.id, dualOnly.warnings]).toEqual([[13], 11, [outside(11)]]);
    expect(columnNames(dualOnly.requests[2])).toEqual(["MainId", "CanvasId", "DualStyleIndex"]);
  });

  it("표나 열쇠 열(MainId·CanvasId)이 없으면 알리고 그 표를 읽지 않는다", async () => {
    for (const statement of ["DROP TABLE BrushStyle", "ALTER TABLE BrushStyle DROP COLUMN CanvasId", "ALTER TABLE BrushStyle DROP COLUMN MainId"]) {
      const result = await read([stroke(11)], sql(statement));
      expect([statement, result.ids, result.warnings, result.tables]).toEqual([
        statement,
        [],
        [["clip-brush-table-missing", "BrushStyle 표나 그 MainId·CanvasId 열이 없어 이 표의 행을 읽지 않았다"]],
        ["Canvas", "BrushStyleManager"],
      ]);
    }
  });

  it("이 캔버스에서 MainId가 겹치면 알리고 처음 행을 따른다. 다른 캔버스의 행은 먼저 놓여 있어도 건너뛴다", async () => {
    const build =
      (duplicate: boolean) =>
      (run: BrushRun): void => {
        createBrushTables(run);
        linkCanvas(run, 1);
        addManager(run, 1, FIXTURE_CANVAS_ID, 32, 13);
        addStyle(run, 11, { CanvasId: 2, NextIndex: 14, StyleFlag: 9 });
        standardRows(run);
        if (duplicate) addStyle(run, 11, { NextIndex: 14, StyleFlag: 7 });
      };
    const objects = [stroke(11), stroke(12), stroke(14)];

    const result = await read(objects, undefined, {}, build(true));
    expect(result.ids).toEqual([11, 12]);
    expect(result.styles.get(11)!.integers.StyleFlag).toBe(3);
    expect(result.warnings).toEqual([dup, outside(14)]);
    // 같은 번호의 행 수만큼 더 받는다: 11은 세 행(다른 캔버스의 행 포함), 12는 한 행.
    expect(result.requests.filter((request) => isBrushBatch(request) && request.table === "BrushStyle").map((request) => [request.where?.in, request.limit])).toEqual([[[11, 12], 4]]);

    const single = await read(objects, undefined, {}, build(false));
    expect([single.ids, single.styles.get(11)!.integers.StyleFlag, single.warnings]).toEqual([[11, 12], 3, [outside(14)]]);
  });

  it("MainId가 겹치면 사슬 칸과 설정 칸 모두 판독기가 먼저 준 행을 따른다", async () => {
    const change = (run: BrushRun): void => addStyle(run, 11, { NextIndex: 14, StyleFlag: 7 });
    const objects = [stroke(11), stroke(12), stroke(14)];

    const original = await read(objects, change);
    expect([original.ids, original.styles.get(11)!.integers.StyleFlag, original.warnings]).toEqual([[11, 12], 3, [dup, outside(14)]]);

    // 판독기가 행을 거꾸로 주면 11의 둘째 행(NextIndex 14, StyleFlag 7)이 처음 행이다.
    const reversed = await read(objects, change, { transformRows: (request, rows) => (request.table === "BrushStyle" ? [...rows].reverse() : rows) });
    expect([reversed.ids, reversed.styles.get(11)!.integers.StyleFlag, reversed.warnings]).toEqual([[11, 14], 7, [dup, outside(12)]]);
  });

  it("MainId가 정수가 아닌 행은 어느 번호로도 찾지 않으므로 사슬에도 겹침 검사에도 쓰지 않는다", async () => {
    const result = await read([stroke(11), stroke(12), stroke(13)], (run) => {
      for (const id of [null, null, "eleven", "eleven", 11.5, 11.5]) addStyle(run, id, { NextIndex: 14 });
    });
    expect([result.ids, result.warnings]).toEqual([[11, 12, 13], []]);
  });

  it("판독기가 정수를 수(number)로 주어도 같은 결과다", async () => {
    const objects = [stroke(11), shape(12, 0), stroke(13)];
    const base = await read(objects);
    const asNumbers = await read(objects, undefined, {
      transformRows: (request, rows) => (isBrushRequest(request) ? rows.map((row) => row.map((cell) => (typeof cell === "bigint" ? Number(cell) : cell))) : rows),
    });

    expect(asNumbers.styles).toEqual(base.styles);
    expect([asNumbers.ids, asNumbers.warnings]).toEqual([[11, 12, 13], []]);
  });
});

describe("importChunkedSqliteDocument: 브러시 설정의 칸", () => {
  it("효과 칸을 풀지 못하면 그 효과만 null이고 알린다", async () => {
    const result = await read([stroke(11)], (run) => {
      addBrushColumns(run, { OpacityEffector: "BLOB", IntervalEffector: "BLOB" });
      run(
        "UPDATE BrushStyle SET SizeEffector = ?, FlowEffector = 'flow', ThicknessEffector = 5, OpacityEffector = ?, IntervalEffector = ? WHERE MainId = 11",
        Uint8Array.of(0, 0, 0),
        effectorBytes(0x11, f(0.5)),
        Uint8Array.of(...effectorBytes(0x21, f(0.5), u(31)), 0x3f, 0x40),
      );
    });

    const effectors = result.styles.get(11)!.effectors;
    expect([effectors.SizeEffector, effectors.OpacityEffector, effectors.FlowEffector, effectors.IntervalEffector, effectors.ThicknessEffector, effectors.TextureDensityEffector]).toEqual([null, null, null, null, null, NO_EFFECT]);
    expect(result.warnings).toEqual([
      ["clip-brush-effector-invalid", "브러시 설정 11의 SizeEffector를 읽지 못해 null로 두었다: 비트 칸(4바이트)보다 짧다(3바이트)"],
      ["clip-brush-effector-invalid", "브러시 설정 11의 OpacityEffector를 읽지 못해 null로 두었다: 필압 칸(8바이트)이 8바이트 BLOB 밖으로 나간다"],
      ["clip-brush-effector-invalid", "브러시 설정 11의 FlowEffector를 읽지 못해 null로 두었다: BLOB이 아니다"],
      ["clip-brush-effector-invalid", "브러시 설정 11의 IntervalEffector를 읽지 못해 null로 두었다: 기울기 최대 칸에 바이트가 2개만 남았다"],
      ["clip-brush-effector-invalid", "브러시 설정 11의 ThicknessEffector를 읽지 못해 null로 두었다: BLOB이 아니다"],
    ]);
    // 풀지 못한 칸의 그래프 번호(31)는 묻지 않는다.
    expect(result.tables).toEqual(["Canvas", "BrushStyleManager", "BrushStyle", "BrushStyle"]);
  });

  it("효과 칸은 앞 64바이트만 받아도 기울기 최대·속도 그래프 번호까지 모두 읽는다", async () => {
    const full = effectorBytes(0x1f1, f(0.3), u(31), f(0.59), u(32), f(0.25), f(0.5), f(0.8), f(0.75), u(31));
    const long = new Uint8Array(200).fill(0xee);
    long.set(full);
    const result = await read([stroke(11)], sql("UPDATE BrushStyle SET SizeEffector = ? WHERE MainId = 11", long));

    const size = result.styles.get(11)!.effectors.SizeEffector!;
    expect([full.length, size.flags, size.tiltMax, size.velocityGraphId, size.velocityGraph?.id, size.tiltGraph?.id, size.pressureGraph?.id]).toEqual([40, 0x1f1, 0.75, 31, 31, 32, 31]);
    expect([size.pressureMin, size.tiltMin, size.velocityMin, size.randomMin, size.fadeMin]).toEqual([0.3, 0.59, 0.25, 0.5, 0.8].map(Math.fround));
    expect(result.warnings).toEqual([]);
    expect(result.requests[3]?.columns.find((column) => column.name === "SizeEffector")).toEqual({ name: "SizeEffector", limit: 64, textLimit: 0 });
  });

  it("수 열 55개를 모두 읽고, NULL 칸에는 CSP가 설정을 만들 때 두는 값을 싣는다", async () => {
    const existing = new Set(["StyleFlag", "PenRadius", "FlowBase", "RotationEffector"]);
    const valueOf = (index: number): number => 0.5 + index / 4;
    const integerOf = (index: number): number => 100 + index;
    const result = await read([stroke(11), stroke(12)], (run) => {
      addBrushColumns(run, Object.fromEntries(CLIP_BRUSH_VALUE_COLUMNS.filter((name) => !existing.has(name)).map((name) => [name, "REAL" as const])));
      addBrushColumns(run, Object.fromEntries(CLIP_BRUSH_INTEGER_COLUMNS.filter((name) => !existing.has(name)).map((name) => [name, "INTEGER" as const])));
      const names = [...CLIP_BRUSH_VALUE_COLUMNS, ...CLIP_BRUSH_INTEGER_COLUMNS];
      run(`UPDATE BrushStyle SET ${names.map((name) => `"${name}" = ?`).join(", ")} WHERE MainId = 11`, ...CLIP_BRUSH_VALUE_COLUMNS.map((_, index) => valueOf(index)), ...CLIP_BRUSH_INTEGER_COLUMNS.map((_, index) => integerOf(index)));
      run(`UPDATE BrushStyle SET ${names.map((name) => `"${name}" = NULL`).join(", ")} WHERE MainId = 12`);
    });

    expect(result.warnings).toEqual([]);
    expect(result.styles.get(11)!.values).toEqual(Object.fromEntries(CLIP_BRUSH_VALUE_COLUMNS.map((name, index) => [name, valueOf(index)])));
    expect(result.styles.get(11)!.integers).toEqual(Object.fromEntries(CLIP_BRUSH_INTEGER_COLUMNS.map((name, index) => [name, integerOf(index)])));
    expect([result.styles.get(12)!.values, result.styles.get(12)!.integers]).toEqual([CLIP_BRUSH_VALUE_DEFAULTS, CLIP_BRUSH_INTEGER_DEFAULTS]);
    expect([CLIP_BRUSH_VALUE_COLUMNS.length, CLIP_BRUSH_INTEGER_COLUMNS.length]).toEqual([33, 22]);
    // 묶음 조회는 효과 열, 실수 열, 정수 열을 표의 정의 차례가 아니라 목록 차례로 청한다.
    expect(columnNames(result.requests[3])).toEqual(["MainId", "CanvasId", "SizeEffector", "FlowEffector", "ThicknessEffector", ...CLIP_BRUSH_VALUE_COLUMNS, ...CLIP_BRUSH_INTEGER_COLUMNS]);
    expect(result.requests[3]?.columns.slice(5).every((column) => column.limit === 16 && column.textLimit === 0)).toBe(true);
  });

  it("정수 칸은 아래 32비트를 열마다 정해진 부호로 읽고, 실수 칸은 0 쪽으로 버린 뒤 64비트 범위로 누른다", async () => {
    const result = await read([stroke(11), stroke(12)], (run) => {
      addBrushColumns(run, { AntiAlias: "INTEGER", TextureFlag: "INTEGER", CompositeMode: "INTEGER", SprayFlag: "INTEGER" });
      run("UPDATE BrushStyle SET StyleFlag = -1, AntiAlias = 4294967295, TextureFlag = 4294967301, CompositeMode = 2147483648, RotationEffector = 3.9, SprayFlag = 2147483648, PenRadius = 7 WHERE MainId = 11");
      run("UPDATE BrushStyle SET StyleFlag = 1e300, AntiAlias = -1e300, CompositeMode = -3.9, TextureFlag = -0.5, RotationEffector = -3.9, SprayFlag = 1e300 WHERE MainId = 12");
    });

    expect(result.warnings).toEqual([]);
    const first = result.styles.get(11)!;
    // StyleFlag·TextureFlag·RotationEffector·SprayFlag는 부호 없는 열, AntiAlias·CompositeMode는 부호 있는 열이다.
    expect([first.integers.StyleFlag, first.integers.AntiAlias, first.integers.TextureFlag, first.integers.CompositeMode, first.integers.RotationEffector, first.integers.SprayFlag]).toEqual([4294967295, -1, 5, -2147483648, 3, 2147483648]);
    expect(first.values.PenRadius).toBe(7);
    const second = result.styles.get(12)!;
    // 1e300은 가장 큰 64비트 정수(아래 32비트가 모두 1), −1e300은 가장 작은 64비트 정수(아래 32비트가 0)가 된다.
    expect([second.integers.StyleFlag, second.integers.AntiAlias, second.integers.CompositeMode, second.integers.TextureFlag, second.integers.RotationEffector, second.integers.SprayFlag]).toEqual([4294967295, 0, -3, 0, 4294967293, 4294967295]);
  });

  it("수가 아니거나 유한하지 않은 수 칸에는 기본값을 싣고 열 이름을 알린다", async () => {
    const result = await read([stroke(11), stroke(13)], (run) => {
      addBrushColumns(run, { Hardness: "REAL", AntiAlias: "INTEGER" });
      run("UPDATE BrushStyle SET PenRadius = 9e999, FlowBase = 'thick', StyleFlag = 'flag', Hardness = x'01', AntiAlias = x'02', RotationEffector = 6 WHERE MainId = 13");
      run("UPDATE BrushStyle SET PenRadius = -9e999 WHERE MainId = 11");
    });

    // 기본값으로 바꾸는 것은 판독기의 규칙이다(CSP는 글자·BLOB 칸을 SQLite의 변환 값으로, 무한대는 그대로 읽는다).
    expect(result.warnings).toEqual([valueInvalid("브러시 설정 11", "PenRadius"), valueInvalid("브러시 설정 13", "PenRadius, FlowBase, Hardness, StyleFlag, AntiAlias")]);
    const third = result.styles.get(13)!;
    expect(third.values).toEqual(CLIP_BRUSH_VALUE_DEFAULTS);
    expect(third.integers).toEqual({ ...CLIP_BRUSH_INTEGER_DEFAULTS, RotationEffector: 6 });
    expect(result.styles.get(11)!.values).toEqual({ ...CLIP_BRUSH_VALUE_DEFAULTS, FlowBase: 0.75 });
  });
});

describe("importChunkedSqliteDocument: 효과 그래프", () => {
  it("그래프를 풀지 못하거나 한도를 넘거나 그래프 사슬에 없으면 기본 곡선을 쓰고 알린다", async () => {
    const short = await read([stroke(11)], sql("UPDATE BrushEffectorGraphData SET ControlPoints = ? WHERE MainId = 31", graphBytes([[0, 0], [1, 1]])));
    expect([pressureGraphOf(short).id, pointsOf(pressureGraphOf(short))]).toEqual([null, CLIP_BRUSH_DEFAULT_GRAPH_POINTS.pressure]);
    expect(short.warnings).toEqual([
      ["clip-brush-graph-invalid", "그래프 31를 읽지 못해 이 그래프를 가리키는 효과는 기본 곡선을 썼다: 점 3개(간격 16)에 48바이트가 필요한데 ControlPoints는 32바이트다"],
    ]);

    const wide = Array.from({ length: 16 }, (_, index) => [index / 15, index / 15] as const);
    const large = await read([stroke(11)], sql("UPDATE BrushEffectorGraphData SET ControlNumber = 16, ControlDataSize = 300, ControlPoints = ? WHERE MainId = 31", graphBytes(wide, 300)));
    expect([pressureGraphOf(large).id, large.warnings]).toEqual([null, []]);
    expect(large.unsupported).toEqual([["clip-brush-graph-too-large", "그래프 31의 점이 4096바이트 밖까지 있어 읽지 않고 기본 곡선을 썼다"]]);

    // 한도의 경계. 셀이 꼭 4,096바이트면 다 받은 것이다: 점이 들어맞으면 읽고, 모자라면 한도가 아니라 깨진 그래프로 알린다(CSP는 이때 예외다).
    const exact = await read([stroke(11)], sql("UPDATE BrushEffectorGraphData SET ControlNumber = 16, ControlDataSize = 272, ControlPoints = ? WHERE MainId = 31", graphBytes(wide, 272)));
    expect([graphBytes(wide, 272).byteLength, pressureGraphOf(exact).id, pointsOf(pressureGraphOf(exact)), exact.warnings, exact.unsupported]).toEqual([4096, 31, wide, [], []]);
    const exactShort = await read([stroke(11)], sql("UPDATE BrushEffectorGraphData SET ControlNumber = 16, ControlDataSize = 273, ControlPoints = ? WHERE MainId = 31", graphBytes(wide, 272)));
    expect([pressureGraphOf(exactShort).id, exactShort.unsupported, exactShort.warnings]).toEqual([
      null,
      [],
      [["clip-brush-graph-invalid", "그래프 31를 읽지 못해 이 그래프를 가리키는 효과는 기본 곡선을 썼다: 점 16개(간격 273)에 4111바이트가 필요한데 ControlPoints는 4096바이트다"]],
    ]);
    // 한도보다 긴 셀이어도 점이 받은 앞부분 안에 다 있으면 읽는다(CSP도 뒤의 바이트는 읽지 않는다). 점이 그 밖에 있을 때만 한도 진단이다.
    const padded = new Uint8Array(5000);
    padded.set(graphBytes([[0, 0.25], [1, 0.5]]));
    const longCell = await read([stroke(11)], sql("UPDATE BrushEffectorGraphData SET ControlNumber = 2, ControlDataSize = 16, ControlPoints = ? WHERE MainId = 31", padded));
    expect([pressureGraphOf(longCell).id, pointsOf(pressureGraphOf(longCell)), longCell.warnings, longCell.unsupported]).toEqual([31, [[0, 0.25], [1, 0.5]], [], []]);
    const longFar = await read([stroke(11)], sql("UPDATE BrushEffectorGraphData SET ControlNumber = 2, ControlDataSize = 4082, ControlPoints = ? WHERE MainId = 31", padded));
    expect([pressureGraphOf(longFar).id, longFar.warnings, longFar.unsupported]).toEqual([null, [], [["clip-brush-graph-too-large", "그래프 31의 점이 4096바이트 밖까지 있어 읽지 않고 기본 곡선을 썼다"]]]);

    const offChain = await read([stroke(11)], sql("UPDATE BrushEffectorGraphData SET NextIndex = 0 WHERE MainId = 32"));
    expect([pressureGraphOf(offChain).id, offChain.warnings]).toEqual([null, [graphMissing("브러시 설정 11", "SizeEffector", 31)]]);

    // 그래프 행도 이 캔버스의 행만 본다.
    const foreign = await read([stroke(11)], sql("UPDATE BrushEffectorGraphData SET CanvasId = 2 WHERE MainId = 31"));
    expect([pressureGraphOf(foreign).id, foreign.warnings]).toEqual([
      null,
      [["clip-brush-chain-invalid", "BrushEffectorGraphData 사슬이 가리키는 MainId 31 행이 이 캔버스에 없어 거기서 끝났다"], graphMissing("브러시 설정 11", "SizeEffector", 31)],
    ]);

    const text = await read([stroke(11)], sql("UPDATE BrushEffectorGraphData SET ControlNumber = 'three' WHERE MainId = 31"));
    expect([pressureGraphOf(text).id, text.warnings]).toEqual([null, [["clip-brush-graph-invalid", "그래프 31를 읽지 못해 이 그래프를 가리키는 효과는 기본 곡선을 썼다: ControlNumber가 수가 아니다"]]]);

    // 그래프 사슬(32 → 31)을 수가 아닌 NextIndex에서 끊는 것은 판독기의 규칙이라, 그 뒤의 그래프가 없다는 글에 "CSP처럼"을 적지 않는다.
    const textLink = await read([stroke(11), stroke(12)], sql("UPDATE BrushEffectorGraphData SET NextIndex = 'next' WHERE MainId = 32"));
    expect([pressureGraphOf(textLink).id, textLink.styles.get(12)!.effectors.SizeEffector!.tiltGraph!.id, textLink.warnings]).toEqual([
      null,
      32,
      [["clip-brush-chain-invalid", `BrushEffectorGraphData MainId 32의 NextIndex가 수가 아니라 사슬을 거기서 끝냈다${OWN_CHAIN_RULE}`], graphMissingShortened("브러시 설정 11", "SizeEffector", 31)],
    ]);
    // 가리킨 그래프가 끊긴 사슬에 하나도 없을 때도 같은 글이다.
    const textLinkOnly = await read([stroke(11)], sql("UPDATE BrushEffectorGraphData SET NextIndex = 'next' WHERE MainId = 32"));
    expect([pressureGraphOf(textLinkOnly).id, textLinkOnly.warnings]).toEqual([
      null,
      [["clip-brush-chain-invalid", `BrushEffectorGraphData MainId 32의 NextIndex가 수가 아니라 사슬을 거기서 끝냈다${OWN_CHAIN_RULE}`], graphMissingShortened("브러시 설정 11", "SizeEffector", 31)],
    ]);
  });

  it("ControlNumber·ControlDataSize가 NULL이거나 열이 없으면 CSP처럼 0으로 읽는다", async () => {
    // 점 수 0: 그래프는 있지만 점이 없어 값이 0이다(기본 곡선이 아니다).
    for (const change of [sql("UPDATE BrushEffectorGraphData SET ControlNumber = NULL WHERE MainId = 31"), sql("ALTER TABLE BrushEffectorGraphData DROP COLUMN ControlNumber")]) {
      const empty = await read([stroke(11)], change);
      expect([pressureGraphOf(empty).id, pointsOf(pressureGraphOf(empty)), empty.warnings]).toEqual([31, [], []]);
      expect(clipBrushSize(10, empty.styles.get(11)!.effectors.SizeEffector!, input({ pressure: 0.5 }), false)).toBe(2.5);
    }

    // 간격 0: 모든 점을 첫 점의 자리에서 읽는다.
    for (const change of [sql("UPDATE BrushEffectorGraphData SET ControlDataSize = NULL WHERE MainId = 32"), sql("ALTER TABLE BrushEffectorGraphData DROP COLUMN ControlDataSize")]) {
      const flat = await read([stroke(12)], change);
      const graph = flat.styles.get(12)!.effectors.SizeEffector!.tiltGraph!;
      expect([graph.id, pointsOf(graph), flat.warnings]).toEqual([32, [[0, 1], [0, 1], [0, 1], [0, 1]], []]);
    }

    // 점이 있어야 하는데 ControlPoints 열이 없으면 풀지 못한다(CSP는 이때 예외로 끝난다).
    const noPoints = await read([stroke(11)], sql("ALTER TABLE BrushEffectorGraphData DROP COLUMN ControlPoints"));
    expect([pressureGraphOf(noPoints).id, noPoints.warnings]).toEqual([null, [["clip-brush-graph-invalid", "그래프 31를 읽지 못해 이 그래프를 가리키는 효과는 기본 곡선을 썼다: ControlPoints가 BLOB이 아니다"]]]);
    expect(columnNames(noPoints.requests[5])).toEqual(["MainId", "CanvasId", "ControlNumber", "ControlDataSize"]);
  });

  it("그래프 표는 효과가 그래프를 가리킬 때만 읽는다", async () => {
    const used = await read([stroke(12)]);
    expect(used.tables).toEqual(STANDARD_TABLES);
    expect(used.requests[5]?.where?.in).toEqual([32]);

    const unused = await read([stroke(14), stroke(12)], sql("UPDATE BrushStyle SET SizeEffector = NULL WHERE MainId = 12"));
    expect(unused.tables).toEqual(["Canvas", "BrushStyleManager", "BrushStyle", "BrushStyle"]);
    expect(unused.requests[3]?.where?.in).toEqual([12]);

    // 속도 비트가 있어도 그래프 번호 칸이 없으면(13의 SizeEffector) 그래프를 가리키지 않는다.
    const velocityOnly = await read([stroke(13)], sql("UPDATE BrushStyle SET FlowEffector = NULL WHERE MainId = 13"));
    expect([velocityOnly.styles.get(13)!.effectors.SizeEffector!.velocityGraphId, velocityOnly.warnings, velocityOnly.tables]).toEqual([
      null,
      [],
      ["Canvas", "BrushStyleManager", "BrushStyle", "BrushStyle"],
    ]);
  });

  it("그래프 표에 DualStyleIndex 열이 있어도 그래프 사슬을 훑을 때 그 열은 묻지 않는다", async () => {
    // DualStyleIndex는 설정 표의 열이라, 그래프 표에 같은 이름의 열이 있어도 그래프 사슬의 열에 넣지 않는다.
    const graphDual = await read([stroke(12)], sql("ALTER TABLE BrushEffectorGraphData ADD COLUMN DualStyleIndex INTEGER DEFAULT 31"));
    expect([graphDual.tables, columnNames(graphDual.requests[4]), graphDual.warnings]).toEqual([STANDARD_TABLES, ["MainId", "CanvasId", "NextIndex"], []]);
  });

  it("속도 그래프 번호도 모아 읽고, 그래프 사슬에 없으면 알린다", async () => {
    const result = await read([stroke(11)], sql("UPDATE BrushStyle SET SizeEffector = ?, FlowEffector = ? WHERE MainId = 11", effectorBytes(0x41, f(0.25), u(32)), effectorBytes(0x41, f(0.5), u(77))));
    const { SizeEffector: size, FlowEffector: flow } = result.styles.get(11)!.effectors;
    expect([size!.velocityGraphId, size!.velocityGraph!.id, pointsOf(size!.velocityGraph)]).toEqual([32, 32, [[0, 1], [0.3, 0.6], [0.7, 0.2], [1, 0]]]);
    expect([flow!.velocityGraphId, flow!.velocityGraph!.id, pointsOf(flow!.velocityGraph)]).toEqual([77, null, CLIP_BRUSH_DEFAULT_GRAPH_POINTS.velocity]);
    expect(result.requests[5]?.where?.in).toEqual([32]);
    expect(result.warnings).toEqual([graphMissing("브러시 설정 11", "FlowEffector", 77)]);
  });

  it("그래프는 효과가 가리킨 차례와 상관없이 번호가 작은 것부터 묻는다", async () => {
    const result = await read(
      [stroke(11), stroke(12)],
      sql("UPDATE BrushStyle SET SizeEffector = CASE MainId WHEN 11 THEN ? ELSE ? END WHERE MainId IN (11, 12)", effectorBytes(0x11, f(0.25), u(32)), effectorBytes(0x21, f(0.5), u(31), f(0.75))),
    );
    expect([result.styles.get(11)!.effectors.SizeEffector!.pressureGraph!.id, result.styles.get(12)!.effectors.SizeEffector!.tiltGraph!.id, result.warnings]).toEqual([32, 31, []]);
    expect(result.requests[5]?.where?.in).toEqual([31, 32]);
  });

  it("기본 곡선은 결과마다 한 번 만들어 그 결과의 효과들이 함께 쓴다", async () => {
    const change = sql("UPDATE BrushStyleManager SET FirstGraphData = 0");
    const first = await read([stroke(11), stroke(13)], change);
    const shared = first.styles.get(11)!.effectors.SizeEffector!.pressureGraph!;
    expect([shared.id, pointsOf(shared)]).toEqual([null, CLIP_BRUSH_DEFAULT_GRAPH_POINTS.pressure]);
    expect(first.styles.get(13)!.effectors.FlowEffector!.pressureGraph).toBe(shared);
    // 타입 배열은 얼릴 수 없어 결과 사이에는 나누지 않는다.
    const second = await read([stroke(11), stroke(13)], change);
    expect(second.styles.get(11)!.effectors.SizeEffector!.pressureGraph).not.toBe(shared);
  });

  it("관리자의 그래프 사슬이 없으면(열이 없거나 NULL·0) 그래프 표를 읽지 않고 기본 곡선을 쓴다", async () => {
    for (const statement of ["ALTER TABLE BrushStyleManager DROP COLUMN FirstGraphData", "UPDATE BrushStyleManager SET FirstGraphData = 0", "UPDATE BrushStyleManager SET FirstGraphData = NULL"]) {
      const result = await read([stroke(11)], sql(statement));
      expect([statement, pressureGraphOf(result).id, result.warnings, result.tables]).toEqual([
        statement,
        null,
        [graphMissing("브러시 설정 11", "SizeEffector", 31)],
        ["Canvas", "BrushStyleManager", "BrushStyle", "BrushStyle"],
      ]);
    }
  });

  it("그래프 표나 그 열쇠 열이 없으면 알리고 모든 효과가 기본 곡선을 쓴다", async () => {
    for (const statement of ["DROP TABLE BrushEffectorGraphData", "ALTER TABLE BrushEffectorGraphData DROP COLUMN CanvasId"]) {
      const result = await read([stroke(11)], sql(statement));
      expect([statement, result.ids, pressureGraphOf(result).id, result.warnings]).toEqual([
        statement,
        [11],
        null,
        [["clip-brush-table-missing", "BrushEffectorGraphData 표나 그 MainId·CanvasId 열이 없어 이 표의 행을 읽지 않았다"]],
      ]);
    }
  });
});

describe("importChunkedSqliteDocument: 둘째 설정(DualStyleIndex)", () => {
  const withDual =
    (...statements: readonly string[]) =>
    (run: BrushRun): void => {
      addBrushColumns(run, { DualStyleIndex: "INTEGER" });
      for (const statement of statements) run(statement);
    };
  const dualMissing = (id: number, dualId: number): string[] => [
    "clip-brush-style-unresolved",
    `브러시 설정 ${id}의 둘째 설정 ${dualId}의 행을 읽지 못해 둘째 설정 없이 읽었다(행이 없으면 CSP도 그렇게 읽는다)`,
  ];

  it("DualStyleIndex가 0이 아니면 그 번호의 행을 사슬과 상관없이 찾아 dualStyle에 싣는다", async () => {
    const result = await read(
      [stroke(11), stroke(12), stroke(13)],
      withDual(
        "UPDATE BrushStyle SET DualStyleIndex = 14 WHERE MainId = 11",
        // 둘째 설정 행의 연결 칸은 읽지 않는다: 14의 NextIndex·DualStyleIndex는 따라가지 않는다.
        "UPDATE BrushStyle SET DualStyleIndex = 12, NextIndex = 13, PenRadius = 2.5 WHERE MainId = 14",
        "UPDATE BrushStyle SET DualStyleIndex = 77 WHERE MainId = 12",
        "UPDATE BrushStyle SET DualStyleIndex = 'x' WHERE MainId = 13",
      ),
    );

    expect(result.ids).toEqual([11, 12, 13]);
    expect(result.warnings).toEqual([["clip-brush-chain-invalid", "브러시 설정 13의 DualStyleIndex가 수가 아니라 둘째 설정 없이 읽었다"], dualMissing(12, 77)]);
    const first = result.styles.get(11)!;
    const dual = first.dualStyle!;
    expect([first.dualStyleId, dual.id, dual.dualStyleId, dual.dualStyle]).toEqual([14, 14, 0, null]);
    expect(dual.values).toEqual({ ...CLIP_BRUSH_VALUE_DEFAULTS, PenRadius: 2.5 });
    expect(dual.integers).toEqual(CLIP_BRUSH_INTEGER_DEFAULTS);
    expect(dual.effectors.SizeEffector).toMatchObject({ flags: 0x11, pressureMin: Math.fround(0.1), pressureGraphId: 31 });
    expect(dual.effectors.SizeEffector!.pressureGraph).toBe(first.effectors.SizeEffector!.pressureGraph);
    expect(Object.keys(dual.effectors)).toEqual([...CLIP_BRUSH_EFFECTOR_COLUMNS]);
    expect([result.styles.get(12)!.dualStyleId, result.styles.get(12)!.dualStyle]).toEqual([77, null]);
    expect([result.styles.get(13)!.dualStyleId, result.styles.get(13)!.dualStyle]).toEqual([0, null]);

    // 사슬 훑기에서 DualStyleIndex를 함께 읽고, 둘째 설정은 따로 묶어 묻는다(없는 77은 묻지 않는다).
    expect(result.tables).toEqual(["Canvas", "BrushStyleManager", "BrushStyle", "BrushStyle", "BrushStyle", "BrushEffectorGraphData", "BrushEffectorGraphData"]);
    expect(columnNames(result.requests[2])).toEqual(["MainId", "CanvasId", "NextIndex", "DualStyleIndex"]);
    expect([result.requests[3]?.where?.in, result.requests[4]?.where?.in, result.requests[6]?.where?.in]).toEqual([[11, 12, 13], [14], [31, 32]]);
    expect(columnNames(result.requests[4])).toEqual(columnNames(result.requests[3]));
  });

  it("번호는 칸의 아래 32비트(부호 없음)이고, NULL·0이면 둘째 설정이 없다", async () => {
    // 14.7 → 14, 4294967310 = 14 + 2^32.
    for (const value of ["14", "14.7", "4294967310"]) {
      const result = await read([stroke(11)], withDual(`UPDATE BrushStyle SET DualStyleIndex = ${value} WHERE MainId = 11`));
      expect([value, result.styles.get(11)!.dualStyleId, result.styles.get(11)!.dualStyle?.id, result.warnings]).toEqual([value, 14, 14, []]);
    }
    // MainId가 0인 행이 있어도 0은 "둘째 설정 없음"이라 찾지 않는다.
    for (const value of ["NULL", "0", "4294967296", "0.5"]) {
      const result = await read(
        [stroke(11)],
        withDual(`UPDATE BrushStyle SET DualStyleIndex = ${value} WHERE MainId = 11`, `INSERT INTO BrushStyle (MainId, CanvasId, NextIndex) VALUES (0, ${FIXTURE_CANVAS_ID}, 0)`),
      );
      expect([value, result.styles.get(11)!.dualStyleId, result.styles.get(11)!.dualStyle, result.warnings, result.tables]).toEqual([value, 0, null, [], STANDARD_TABLES]);
    }
  });

  it("둘째 설정이 쓰는 그래프도 읽고, 둘째 설정의 진단에는 딸린 설정을 함께 적는다", async () => {
    const result = await read([stroke(11)], (run) => {
      withDual("UPDATE BrushStyle SET DualStyleIndex = 14 WHERE MainId = 11")(run);
      run("UPDATE BrushStyle SET SizeEffector = ?, FlowEffector = ?, ThicknessEffector = ?, PenRadius = 'wide' WHERE MainId = 14", effectorBytes(0x11, f(0.5), u(32)), Uint8Array.of(0, 0, 0), effectorBytes(0x21, f(0.5), u(55), f(0.75)));
    });

    const dual = result.styles.get(11)!.dualStyle!;
    expect([dual.effectors.SizeEffector!.pressureGraph!.id, dual.effectors.FlowEffector, dual.effectors.ThicknessEffector!.tiltGraph!.id]).toEqual([32, null, null]);
    expect(result.requests[6]?.where?.in).toEqual([31, 32]);
    expect(result.warnings).toEqual([
      ["clip-brush-effector-invalid", "브러시 설정 11의 둘째 설정 14의 FlowEffector를 읽지 못해 null로 두었다: 비트 칸(4바이트)보다 짧다(3바이트)"],
      graphMissing("브러시 설정 11의 둘째 설정 14", "ThicknessEffector", 55),
      valueInvalid("브러시 설정 11의 둘째 설정 14", "PenRadius"),
    ]);
  });

  it("둘째 설정의 행이 이 캔버스에 없으면 둘째 설정 없이 읽고 알린다", async () => {
    const foreign = await read([stroke(11)], withDual("UPDATE BrushStyle SET DualStyleIndex = 14 WHERE MainId = 11", "UPDATE BrushStyle SET CanvasId = 2 WHERE MainId = 14"));
    expect([foreign.styles.get(11)!.dualStyleId, foreign.styles.get(11)!.dualStyle, foreign.warnings]).toEqual([14, null, [dualMissing(11, 14)]]);
    // 다른 캔버스의 행은 있으므로 묻기는 한다.
    expect(foreign.requests[4]?.where?.in).toEqual([14]);
  });

  it("제 번호를 가리키면 같은 행을 따로 읽은 설정이 딸리고, 여러 설정이 같은 둘째 설정을 가리키면 한 번만 묻는다", async () => {
    const self = await read([stroke(11)], withDual("UPDATE BrushStyle SET DualStyleIndex = 11 WHERE MainId = 11"));
    const style = self.styles.get(11)!;
    expect([style.dualStyleId, style.dualStyle?.id, style.dualStyle?.dualStyleId, style.dualStyle?.dualStyle, self.warnings]).toEqual([11, 11, 0, null, []]);
    expect(style.dualStyle).not.toBe(style);
    expect([style.dualStyle!.values, style.dualStyle!.integers, style.dualStyle!.effectors]).toEqual([style.values, style.integers, style.effectors]);

    const shared = await read([stroke(11), stroke(12)], withDual("UPDATE BrushStyle SET DualStyleIndex = 14 WHERE MainId IN (11, 12)"));
    expect(shared.requests.filter((request) => isBrushBatch(request) && request.table === "BrushStyle").map((request) => request.where?.in)).toEqual([[11, 12], [14]]);
    expect(shared.styles.get(11)!.dualStyle).toEqual(shared.styles.get(12)!.dualStyle);
    expect(shared.styles.get(11)!.dualStyle).not.toBe(shared.styles.get(12)!.dualStyle);
    expect(shared.warnings).toEqual([]);
  });

  it("둘째 설정도 가리킨 차례와 상관없이 번호가 작은 것부터 묻는다", async () => {
    const ordered = await read([stroke(11), stroke(12)], withDual("UPDATE BrushStyle SET DualStyleIndex = 14 WHERE MainId = 11", "UPDATE BrushStyle SET DualStyleIndex = 13 WHERE MainId = 12"));
    expect(ordered.requests.filter((request) => isBrushBatch(request) && request.table === "BrushStyle").map((request) => request.where?.in)).toEqual([[11, 12], [13, 14]]);
    expect([ordered.styles.get(11)!.dualStyle?.id, ordered.styles.get(12)!.dualStyle?.id, ordered.warnings]).toEqual([14, 13, []]);
  });
});

describe("importChunkedSqliteDocument: 브러시 설정 읽기의 실패", () => {
  it("사슬에 든 행을 묶음 조회에서 다시 찾지 못하면 그 설정만 빼고 알린다", async () => {
    const dropTwelve: NodeSqliteOptions = {
      transformRows: (request, rows) => (isBrushBatch(request) && request.table === "BrushStyle" ? rows.filter((row) => Number(row[0]) !== 12) : rows),
    };
    const unreadable = ["clip-brush-unreadable", "사슬에 든 브러시 설정 12의 행을 다시 찾지 못해 싣지 않았다"];
    const result = await read([stroke(11), stroke(12), stroke(13)], undefined, dropTwelve);

    expect(result.ids).toEqual([11, 13]);
    expect(result.warnings).toEqual([unreadable]);

    // 같은 번호의 행이 한도(64개)와 같으면 한도 안이라 같은 글을 남긴다(한도를 넘으면 한도 진단만 남는다).
    const crowded = await read(
      [stroke(11), stroke(12), stroke(13)],
      (run) => {
        for (let row = 1; row < CLIP_STYLE_CHAIN_LIMITS.maxSameIdRows; row += 1) addStyle(run, 12, { CanvasId: 2, NextIndex: 0 });
      },
      dropTwelve,
    );
    expect([crowded.ids, crowded.warnings, crowded.unsupported]).toEqual([[11, 13], [unreadable], []]);
  });

  it("판독기가 청하지 않은 번호의 행을 주어도 쓰지 않는다", async () => {
    // 다른 캔버스에도 13의 행이 있어 묶음은 두 행을 청한다(판독기는 청한 행 수보다 많이 주지 못한다).
    const result = await read([stroke(13)], (run) => addStyle(run, 13, { CanvasId: 2, NextIndex: 0 }), {
      transformRows: (request, rows) => {
        if (!isBrushBatch(request) || request.table !== "BrushStyle") return rows;
        // 다른 캔버스의 행을, 이 캔버스의 13 행을 베껴 번호를 99로, SizeEffector를 그래프 32를 가리키게 바꾼 행으로 갈아 끼운다.
        const at = request.columns.findIndex((column) => column.name === "SizeEffector");
        const own = rows.find((row) => Number(row[1]) === FIXTURE_CANVAS_ID)!;
        const extra = [...own];
        extra[0] = BigInt(99);
        extra[at] = effectorBytes(0x11, f(0.5), u(32));
        return rows.map((row) => (row === own ? row : extra));
      },
    });

    expect([result.ids, result.warnings]).toEqual([[13], []]);
    expect(result.requests.filter((request) => isBrushBatch(request) && request.table === "BrushEffectorGraphData").map((request) => request.where?.in)).toEqual([[31]]);
  });

  it("판독기가 실패하면 알리고 나머지 가져오기는 계속하며, 중단은 그대로 던진다", async () => {
    for (const failAt of ["Canvas", "BrushStyleManager", "BrushStyle", "BrushEffectorGraphData"]) {
      const failing = createNodeSqliteOpener({
        transformRows: (request, rows) => {
          if (isBrushRequest(request) && request.table === failAt) throw new Error(`${failAt} 읽기 실패`);
          return rows;
        },
      });
      const failed = await importSpec(brushSpec([stroke(11)], standardBrushes), { vectorBrushStyles: true, openSqlite: failing });
      expect(failed.brushStyles).toEqual(new Map());
      expect(failed.layers.find((layer) => layer.id === 2)?.kind).toBe("vector");
      expect(messages(failed.warnings)).toEqual([["clip-brush-unreadable", `브러시 설정을 끝까지 읽지 못했다: SQLite 판독기가 실패했다: ${failAt} 읽기 실패`]]);
    }

    const controller = new AbortController();
    const aborting = createNodeSqliteOpener({
      transformRows: (request, rows) => {
        if (request.table === "BrushStyleManager") controller.abort();
        return rows;
      },
    });
    await expect(importSpec(brushSpec([stroke(11)], standardBrushes), { vectorBrushStyles: true, openSqlite: aborting, signal: controller.signal })).rejects.toMatchObject({ code: "aborted" });
  });
});

// ---------------------------------------------------------------------------
// 직접 부르기: 캔버스 열쇠, 한도, 묶음
// ---------------------------------------------------------------------------

interface DirectOptions {
  readonly limits?: Partial<ClipStyleChainLimits>;
  /** 이 번째 `pace` 호출에서 중단을 던진다. */
  readonly abortAtPace?: number;
  readonly canvasId?: number;
  readonly canvasRows?: number;
}

/** `pace`를 부를 때마다 그때까지 끝난 묶음 조회 수를 `paces`에 적는다. */
async function readDirect(afterBuild: (run: BrushRun) => void, styleIds: Iterable<number>, options: DirectOptions = {}) {
  const built = buildClipDocument({ layers: [{ id: 1, children: [] }], afterBuild, ...(options.canvasRows === undefined ? {} : { canvasRows: options.canvasRows }) });
  const log = newLog();
  const db = await createNodeSqliteOpener({ log })(built.databaseBytes, {});
  try {
    const ctx = { db, limits: CLIP_DOCUMENT_LIMITS, warnings: new ClipIssueList(100), signal: undefined };
    const unsupported = new ClipIssueList(100);
    const paces: number[] = [];
    const batches = (): ClipSqliteSelect[] => log.selects.filter(isBrushBatch);
    const pace = async (): Promise<void> => {
      paces.push(batches().length);
      if (paces.length === options.abortAtPace) throw new ClipDocumentError("중단", "aborted");
    };
    const styles = await readClipBrushStyles(ctx, unsupported, options.canvasId ?? FIXTURE_CANVAS_ID, styleIds, { limits: { ...CLIP_STYLE_CHAIN_LIMITS, ...options.limits }, pace });
    return {
      styles,
      ids: [...styles.keys()],
      warnings: messages(ctx.warnings.toArray()),
      issues: ctx.warnings.toArray(),
      unsupported: unsupported.toArray(),
      requests: log.selects.filter(isBrushRequest),
      batches: batches(),
      paces,
    };
  } finally {
    await db.close();
  }
}

const tooLong = (message: string) => ({ scope: "resource", code: "clip-brush-chain-too-long", message });

/** 관리자 행 하나(번호 1)와 사슬 1 → 2인 설정 둘. */
function twoStyles(run: BrushRun): void {
  createBrushTables(run);
  linkCanvas(run, 1);
  addManager(run, 1, FIXTURE_CANVAS_ID, 0, 1);
  addStyle(run, 1, { NextIndex: 2 });
  addStyle(run, 2, { NextIndex: 0 });
}

describe("readClipBrushStyles: 캔버스 열쇠", () => {
  /** 두 캔버스가 같은 관리자 번호(5)와 같은 설정 번호(30)를 쓴다. 행은 캔버스마다 따로 있다. */
  function twoCanvases(run: BrushRun): void {
    createBrushTables(run);
    linkCanvas(run, 5, 1);
    linkCanvas(run, 5, 2);
    addManager(run, 5, 2, 0, 22);
    addManager(run, 5, 1, 0, 21);
    addStyle(run, 30, { CanvasId: 2, NextIndex: 0, PenRadius: 4.5 });
    addStyle(run, 21, { CanvasId: 1, NextIndex: 30, PenRadius: 1.5 });
    addStyle(run, 22, { CanvasId: 2, NextIndex: 30, PenRadius: 2.5 });
    addStyle(run, 30, { CanvasId: 1, NextIndex: 0, PenRadius: 3.5 });
  }

  it("관리자 행·설정 행 모두 MainId와 CanvasId가 함께 맞는 행만 쓴다", async () => {
    const first = await readDirect(twoCanvases, [21, 22, 30], { canvasRows: 2 });
    expect([first.ids, first.warnings, first.unsupported]).toEqual([[21, 30], [absent(22)], []]);
    expect([first.styles.get(21)!.values.PenRadius, first.styles.get(30)!.values.PenRadius]).toEqual([1.5, 3.5]);
    expect(first.requests[0]?.where).toEqual({ column: "MainId", in: [1] });

    const second = await readDirect(twoCanvases, [21, 22, 30], { canvasRows: 2, canvasId: 2 });
    expect([second.ids, second.warnings, second.unsupported]).toEqual([[22, 30], [absent(21)], []]);
    expect([second.styles.get(22)!.values.PenRadius, second.styles.get(30)!.values.PenRadius]).toEqual([2.5, 4.5]);
    expect(second.requests[0]?.where).toEqual({ column: "MainId", in: [2] });
  });

  it("Canvas 표가 없거나, 캔버스의 관리자 칸이 비었거나, 가리킨 관리자 행이 없으면 semantic 경고 하나만 남기고 빈 결과다", async () => {
    const managerMissing = (why: string) => ({ scope: "semantic", code: "clip-brush-manager-missing", message: `${why} ${MANAGER_MISSING}` });
    const noCanvas = await readDirect((run) => run("DROP TABLE Canvas"), [1]);
    expect([noCanvas.ids, noCanvas.issues, noCanvas.unsupported]).toEqual([[], [managerMissing("Canvas 표에 BrushStyleManager 열이 없어")], []]);
    const emptyCell = await readDirect(createBrushTables, [1]);
    expect([emptyCell.ids, emptyCell.issues, emptyCell.unsupported]).toEqual([[], [managerMissing("Canvas.BrushStyleManager가 NULL이거나 0이라")], []]);
    const noRow = await readDirect(
      (run) => {
        createBrushTables(run);
        linkCanvas(run, 5);
      },
      [1],
    );
    expect([noRow.ids, noRow.issues, noRow.unsupported]).toEqual([[], [managerMissing(`MainId가 5이고 이 캔버스(${FIXTURE_CANVAS_ID})에 딸린 BrushStyleManager 행이 없어`)], []]);
  });

  it("캔버스 행이 없으면 관리자가 없다", async () => {
    const result = await readDirect(twoCanvases, [21], { canvasRows: 2, canvasId: 7 });
    expect([result.ids, result.warnings]).toEqual([[], [["clip-brush-manager-missing", `Canvas.BrushStyleManager가 NULL이거나 0이라 ${MANAGER_MISSING}`]]]);
  });

  it("설정 번호는 겹친 것과 0을 빼고 작은 번호부터 묻는다", async () => {
    const result = await readDirect(standardBrushes, [13, 0, 11, 13, 11, 0]);
    expect([result.ids, result.warnings]).toEqual([[11, 13], []]);
    expect(result.batches[0]?.where?.in).toEqual([11, 13]);

    const none = await readDirect(standardBrushes, [0, 0]);
    expect([none.ids, none.requests, none.paces]).toEqual([[], [], []]);
  });
});

describe("readClipBrushStyles: 한도와 묶음", () => {
  it("한도의 기본값", () => {
    expect(CLIP_STYLE_CHAIN_LIMITS).toEqual({ maxChainRows: 65_536, maxSameIdRows: 64 });
    expect(Object.isFrozen(CLIP_STYLE_CHAIN_LIMITS)).toBe(true);
  });

  it("묶음 조회(설정, 둘째 설정, 그래프)마다 그 앞에서, 설정을 만들기 시작할 때 한 번 양보한다", async () => {
    // 둘째 설정이 없고 효과가 그래프를 가리키지 않으면 묶음은 설정 하나다: 그 앞 한 번, 설정을 만들기 시작할 때 한 번.
    const plainStyles = await readDirect(twoStyles, [1, 2]);
    expect([plainStyles.ids, plainStyles.batches.length, plainStyles.paces]).toEqual([[1, 2], 1, [0, 1]]);

    const all = await readDirect(
      (run) => {
        createBrushTables(run);
        addBrushColumns(run, { DualStyleIndex: "INTEGER" });
        linkCanvas(run, 1);
        addManager(run, 1, FIXTURE_CANVAS_ID, 31, 1);
        addStyle(run, 1, { NextIndex: 2, DualStyleIndex: 9, SizeEffector: effectorBytes(0x11, f(0.5), u(31)) });
        addStyle(run, 2, { NextIndex: 0 });
        addStyle(run, 9, { NextIndex: 0 });
        addGraph(run, 31, 0, 2, 16, graphBytes([[0, 1], [1, 0]]));
      },
      [1, 2],
    );
    expect([all.ids, all.warnings, all.unsupported]).toEqual([[1, 2], [], []]);
    expect(all.batches.map((request) => [request.table, request.where?.in])).toEqual([
      ["BrushStyle", [1, 2]],
      ["BrushStyle", [9]],
      ["BrushEffectorGraphData", [31]],
    ]);
    expect(all.paces).toEqual([0, 1, 2, 3]);
  });

  it("사슬을 만들 행이 한도를 넘으면 그 표를 읽지 않고 resource로 알린다(한도와 같으면 읽는다)", async () => {
    const exact = await readDirect(twoStyles, [1, 2], { limits: { maxChainRows: 2 } });
    expect([exact.ids, exact.unsupported, exact.warnings]).toEqual([[1, 2], [], []]);
    expect(exact.requests[2]?.limit).toBe(3);

    const over = await readDirect(twoStyles, [1, 2], { limits: { maxChainRows: 1 } });
    expect([over.ids, over.unsupported, over.warnings]).toEqual([[], [tooLong("BrushStyle 행이 한도 1개를 넘어 이 표의 행을 읽지 않았다")], []]);

    // 그래프 표가 한도를 넘으면 설정은 읽고 효과는 기본 곡선을 쓴다.
    const graphs = await readDirect(
      (run) => {
        createBrushTables(run);
        linkCanvas(run, 1);
        addManager(run, 1, FIXTURE_CANVAS_ID, 31, 1);
        addStyle(run, 1, { NextIndex: 0, SizeEffector: effectorBytes(0x11, f(0.5), u(31)) });
        addGraph(run, 31, 32, 2, 16, graphBytes([[0, 1], [1, 0]]));
        addGraph(run, 32, 0, 2, 16, graphBytes([[0, 1], [1, 0]]));
      },
      [1],
      { limits: { maxChainRows: 1 } },
    );
    expect([graphs.ids, graphs.warnings, graphs.unsupported]).toEqual([[1], [], [tooLong("BrushEffectorGraphData 행이 한도 1개를 넘어 이 표의 행을 읽지 않았다")]]);
    expect(graphs.styles.get(1)!.effectors.SizeEffector!.pressureGraph!.id).toBeNull();
  });

  it("번호가 같은 관리자 행이 한도를 넘는데 맞는 행을 받지 못했으면 resource로 알린다", async () => {
    const managers =
      (...canvases: readonly number[]) =>
      (run: BrushRun): void => {
        createBrushTables(run);
        linkCanvas(run, 1);
        for (const canvas of canvases) addManager(run, 1, canvas, 0, 1);
        addStyle(run, 1, { NextIndex: 0 });
      };
    const limits = { maxSameIdRows: 2 };
    const none = ["clip-brush-manager-missing", `MainId가 1이고 이 캔버스(1)에 딸린 BrushStyleManager 행이 없어 ${MANAGER_MISSING}`];
    const over = tooLong("MainId가 1인 BrushStyleManager 행이 한도 2개를 넘어 관리자 행을 찾지 않았다");

    // 한도 + 1개까지 받는다. 그 안에 맞는 행이 없고 더 있을 수 있으면 찾지 않았다고 알린다.
    const within = await readDirect(managers(2, 2), [1], { limits });
    expect([within.ids, within.warnings, within.unsupported, within.requests[1]?.limit]).toEqual([[], [none], [], 3]);
    const full = await readDirect(managers(2, 2, 2), [1], { limits });
    expect([full.ids, full.warnings, full.unsupported]).toEqual([[], [], [over]]);
    const beyond = await readDirect(managers(2, 2, 2, 1), [1], { limits });
    expect([beyond.ids, beyond.warnings, beyond.unsupported]).toEqual([[], [], [over]]);
    // 받은 행 안에 맞는 행이 있으면 그 행을 쓴다.
    const reached = await readDirect(managers(2, 2, 1, 2), [1], { limits });
    expect([reached.ids, reached.warnings, reached.unsupported]).toEqual([[1], [], []]);
  });

  it("번호가 같은 설정·그래프 행이 한도를 넘으면 그 번호만 읽지 않고 resource로 알린다", async () => {
    const build =
      (extra: number) =>
      (run: BrushRun): void => {
        createBrushTables(run);
        addBrushColumns(run, { DualStyleIndex: "INTEGER" });
        linkCanvas(run, 1);
        addManager(run, 1, FIXTURE_CANVAS_ID, 31, 1);
        for (let row = 0; row < extra; row += 1) {
          addStyle(run, 2, { CanvasId: 2 });
          addStyle(run, 9, { CanvasId: 2 });
          addGraph(run, 31, 0, 0, 0, null, 2);
        }
        addStyle(run, 1, { NextIndex: 2, DualStyleIndex: 9, SizeEffector: effectorBytes(0x11, f(0.5), u(31)) });
        addStyle(run, 2, { NextIndex: 0 });
        addStyle(run, 9, { NextIndex: 0 });
        addGraph(run, 31, 0, 2, 16, graphBytes([[0, 1], [1, 0]]));
      };
    const limits = { maxSameIdRows: 2 };

    // 번호마다 두 행(다른 캔버스의 행 하나): 한도와 같아 모두 읽는다. 묶음의 행 한도는 행 수의 합이다.
    const exact = await readDirect(build(1), [1, 2], { limits });
    expect([exact.ids, exact.warnings, exact.unsupported]).toEqual([[1, 2], [], []]);
    expect([exact.styles.get(1)!.dualStyle?.id, exact.styles.get(1)!.effectors.SizeEffector!.pressureGraph!.id]).toEqual([9, 31]);
    expect(exact.batches.map((request) => [request.table, request.where?.in, request.limit])).toEqual([
      ["BrushStyle", [1, 2], 3],
      ["BrushStyle", [9], 2],
      ["BrushEffectorGraphData", [31], 2],
    ]);

    const over = await readDirect(build(2), [1, 2], { limits });
    expect(over.ids).toEqual([1]);
    expect(over.unsupported).toEqual([
      tooLong("BrushStyle에 MainId가 2인 행이 3개라 한도 2개를 넘어 그 번호의 행을 읽지 않았다"),
      tooLong("BrushStyle에 MainId가 9인 행이 3개라 한도 2개를 넘어 그 번호의 행을 읽지 않았다"),
      tooLong("BrushEffectorGraphData에 MainId가 31인 행이 3개라 한도 2개를 넘어 그 번호의 행을 읽지 않았다"),
    ]);
    // 한도로 건너뛴 설정 2에는 "다시 찾지 못했다"를 더하지 않는다. 둘째 설정 9는 없는 것으로 읽는다.
    expect(over.warnings).toEqual([["clip-brush-style-unresolved", "브러시 설정 1의 둘째 설정 9의 행을 읽지 못해 둘째 설정 없이 읽었다(행이 없으면 CSP도 그렇게 읽는다)"]]);
    expect([over.styles.get(1)!.dualStyleId, over.styles.get(1)!.dualStyle, over.styles.get(1)!.effectors.SizeEffector!.pressureGraph!.id]).toEqual([9, null, null]);
    expect(over.batches.map((request) => [request.table, request.where?.in, request.limit])).toEqual([["BrushStyle", [1], 1]]);
  });

  it("점이 받는 한도 밖까지 있는 그래프는 resource로 알린다", async () => {
    const wide = Array.from({ length: 16 }, (_, index) => [index / 15, index / 15] as const);
    const result = await readDirect((run) => {
      standardBrushes(run);
      run("UPDATE BrushEffectorGraphData SET ControlNumber = 16, ControlDataSize = 300, ControlPoints = ? WHERE MainId = 31", graphBytes(wide, 300));
    }, [11]);
    expect([result.ids, result.warnings, result.unsupported]).toEqual([
      [11],
      [],
      [{ scope: "resource", code: "clip-brush-graph-too-large", message: "그래프 31의 점이 4096바이트 밖까지 있어 읽지 않고 기본 곡선을 썼다" }],
    ]);
  });

  it("설정과 그래프를 500개씩 묶어 읽는다", async () => {
    const count = 501;
    const result = await readDirect(
      (run) => {
        createBrushTables(run);
        linkCanvas(run, 1);
        addManager(run, 1, FIXTURE_CANVAS_ID, 1001, 1);
        run("BEGIN");
        for (let id = 1; id <= count; id += 1) {
          addStyle(run, id, { NextIndex: id < count ? id + 1 : 0, SizeEffector: effectorBytes(0x11, f(0.5), u(1000 + id)) });
          addGraph(run, 1000 + id, id < count ? 1001 + id : 0, 2, 16, graphBytes([[0, id], [1, 0]]));
        }
        run("COMMIT");
      },
      Array.from({ length: count }, (_, index) => count - index),
    );

    expect([result.warnings, result.unsupported]).toEqual([[], []]);
    expect(result.ids).toEqual(Array.from({ length: count }, (_, index) => index + 1));
    expect([...result.styles.values()].every((style) => style.effectors.SizeEffector?.pressureGraph?.id === 1000 + style.id && style.effectors.SizeEffector.pressureGraph.y[0] === style.id)).toBe(true);
    expect(result.batches.map((request) => [request.table, request.where?.in.length, request.limit])).toEqual([
      ["BrushStyle", 500, 500],
      ["BrushStyle", 1, 1],
      ["BrushEffectorGraphData", 500, 500],
      ["BrushEffectorGraphData", 1, 1],
    ]);
    // 묶음 조회마다 그 앞에서, 설정을 만들 때는 0번째와 500번째 앞에서 양보한다.
    expect(result.paces).toEqual([0, 1, 2, 3, 4, 4]);
  });

  it("같은 번호의 행이 많으면 묶음을 행 2048개 안쪽에서 끊는다", async () => {
    const readMany = (ids: number, rowsPerId: number) =>
      readDirect(
        (run) => {
          createBrushTables(run);
          linkCanvas(run, 1);
          addManager(run, 1, FIXTURE_CANVAS_ID, 0, 1);
          run("BEGIN");
          for (let id = 1; id <= ids; id += 1) {
            // 이 캔버스의 행을 그 번호의 마지막에 둔다: 행 한도가 모자라면 받지 못한다.
            for (let row = 1; row < rowsPerId; row += 1) addStyle(run, id, { CanvasId: 2, NextIndex: 0, PenRadius: -1 });
            addStyle(run, id, { NextIndex: id < ids ? id + 1 : 0, PenRadius: id });
          }
          run("COMMIT");
        },
        Array.from({ length: ids }, (_, index) => index + 1),
      );

    const result = await readMany(40, 60);
    expect([result.warnings, result.unsupported]).toEqual([[], []]);
    expect([...result.styles.values()].map((style) => style.values.PenRadius)).toEqual(Array.from({ length: 40 }, (_, index) => index + 1));
    // 34 × 60 = 2040 ≤ 2048 < 35 × 60.
    expect(result.batches.map((request) => [request.where?.in.length, request.limit])).toEqual([
      [34, 2040],
      [6, 360],
    ]);

    // 행 수의 합이 2048에 꼭 맞으면 그 묶음에 넣는다: 32 × 64 = 2048.
    const exact = await readMany(33, 64);
    expect([exact.warnings, exact.unsupported, exact.ids.length]).toEqual([[], [], 33]);
    expect(exact.batches.map((request) => [request.where?.in.length, request.limit])).toEqual([
      [32, 2048],
      [1, 64],
    ]);
  });

  it("pace가 던진 중단은 판독 실패로 바꾸지 않고 그대로 던진다", async () => {
    await expect(readDirect(twoStyles, [1, 2], { abortAtPace: 1 })).rejects.toMatchObject({ code: "aborted" });
    await expect(readDirect(twoStyles, [1, 2], { abortAtPace: 2 })).rejects.toMatchObject({ code: "aborted" });
  });
});
