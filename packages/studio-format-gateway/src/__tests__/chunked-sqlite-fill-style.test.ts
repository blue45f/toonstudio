import { describe, expect, it } from "vitest";

import {
  addManager,
  addStyle,
  createBrushTables,
  linkCanvas,
  messages,
  newLog,
  standardBrushes,
  type BrushRow,
  type BrushRun,
  type BrushVectorObjects,
} from "../../../../tests/corpus/formats/chunked-sqlite-brush-fixtures";
import { buildClipDocument, FIXTURE_CANVAS_ID, type FixtureDocumentSpec, type FixtureSqlValue } from "../../../../tests/corpus/formats/chunked-sqlite-document-fixtures";
import { importSpec } from "../../../../tests/corpus/formats/chunked-sqlite-document-test-kit";
import { encodeVectorData } from "../../../../tests/corpus/formats/chunked-sqlite-vector-fixtures";
import { createNodeSqliteOpener, type NodeSqliteOptions } from "../../../../tests/corpus/formats/node-sqlite-clip-reader";
import { CLIP_DOCUMENT_LIMITS, ClipDocumentError, type ClipFillStyle, type ClipSqliteSelect } from "../chunked-sqlite-document";
import { readClipFillStyles } from "../chunked-sqlite-fill-style";
import { ClipIssueList } from "../chunked-sqlite-issues";
import { CLIP_STYLE_CHAIN_LIMITS, type ClipStyleChainLimits } from "../chunked-sqlite-style-chain";

// ---------------------------------------------------------------------------
// 채움 설정 표와 문서
// ---------------------------------------------------------------------------

const VALUE_COLUMNS = "StyleFlag INTEGER DEFAULT NULL, AntiAlias INTEGER DEFAULT NULL, CompositeMode INTEGER DEFAULT NULL, TextureDensity REAL DEFAULT NULL";

/** `FillStyle` 표를 만들고 관리자 표에 `FirstFillStyle` 열을 더한다. 브러시 표(`createBrushTables`)가 먼저 있어야 한다. */
function addFillTable(run: BrushRun, columns = `NextIndex INTEGER DEFAULT NULL, ${VALUE_COLUMNS}`): void {
  run("ALTER TABLE BrushStyleManager ADD COLUMN FirstFillStyle INTEGER DEFAULT NULL");
  run(`CREATE TABLE FillStyle(_PW_ID INTEGER PRIMARY KEY AUTOINCREMENT, MainId INTEGER DEFAULT NULL, CanvasId INTEGER DEFAULT NULL${columns === "" ? "" : `, ${columns}`})`);
}

const setFirstFill = (run: BrushRun, first: FixtureSqlValue): void => run("UPDATE BrushStyleManager SET FirstFillStyle = ?", first);

/** `FillStyle` 행 하나. `CanvasId`를 주지 않으면 픽스처 캔버스의 행이다. */
function addFill(run: BrushRun, id: FixtureSqlValue, columns: BrushRow = {}): void {
  const row: BrushRow = { MainId: id, CanvasId: FIXTURE_CANVAS_ID, ...columns };
  const names = Object.keys(row);
  run(`INSERT INTO FillStyle (${names.join(", ")}) VALUES (${names.map(() => "?").join(", ")})`, ...names.map((name) => row[name]!));
}

/** 관리자 행 1(캔버스가 가리킨다)과 채움 설정 사슬 23 → 21 → 22, 사슬 밖의 24. */
function standardFills(run: BrushRun): void {
  createBrushTables(run);
  linkCanvas(run, 1);
  addManager(run, 1, FIXTURE_CANVAS_ID, 0, 0);
  addFillTable(run);
  setFirstFill(run, 23);
  addFill(run, 21, { NextIndex: 22, StyleFlag: 5, AntiAlias: 1, CompositeMode: 31, TextureDensity: 0.25 });
  addFill(run, 22, { NextIndex: 0, StyleFlag: 0, AntiAlias: 0, CompositeMode: 0, TextureDensity: 1 });
  addFill(run, 23, { NextIndex: 21, StyleFlag: 1, AntiAlias: 3, CompositeMode: 27, TextureDensity: 0.5 });
  addFill(run, 24, { NextIndex: 0 });
}

const at = { x: 0, y: 0 };
const fill = (fillStyleId: number): BrushVectorObjects[number] => ({ kind: "fill", fillStyleId, points: [at] });
const balloon = (fillStyleId: number, brushStyleId = 0): BrushVectorObjects[number] => ({ kind: "balloon", fillStyleId, brushStyleId, points: [at] });
const pen = (brushStyleId: number): BrushVectorObjects[number] => ({ kind: "stroke", brushStyleId, points: [at] });

const LISTS = [
  { id: 31, kind: "stroke" },
  { id: 32, kind: "fill" },
  { id: 33, kind: "balloon" },
] as const;

/** 벡터 레이어 하나. 객체는 종류마다 제 목록(획 31, 채움 32, 말풍선 33)에 넣는다. */
function fillSpec(objects: BrushVectorObjects, afterBuild?: (run: BrushRun) => void): FixtureDocumentSpec {
  return {
    layers: [{ id: 1, children: [2] }, { id: 2, name: "shape", layerType: 0 }],
    vectorLists: LISTS.map(({ id, kind }) => ({ id, layerId: 2, role: kind, data: encodeVectorData(objects.filter((object) => object.kind === kind)) })),
    ...(afterBuild === undefined ? {} : { afterBuild }),
  };
}

/** 채움 설정을 읽으려고 한 조회인가(브러시 설정을 읽지 않은 가져오기에서). */
const isFillRequest = (request: ClipSqliteSelect): boolean =>
  request.table === "FillStyle" || request.table === "BrushStyleManager" || request.columns.some((column) => column.name === "BrushStyleManager");
/** 번호로 행을 묶어 읽는 조회. */
const isFillBatch = (request: ClipSqliteSelect): boolean => request.table === "FillStyle" && request.where !== undefined;

interface FillRead {
  readonly styles: ReadonlyMap<number, ClipFillStyle>;
  readonly ids: number[];
  readonly warnings: string[][];
  readonly unsupported: string[][];
  readonly requests: ClipSqliteSelect[];
}

/** `build`(기본은 표준 채움 표)에 `change`를 더한 문서를 가져와 채움 설정 결과만 본다. */
async function read(objects: BrushVectorObjects, change?: (run: BrushRun) => void, reader: NodeSqliteOptions = {}, build: (run: BrushRun) => void = standardFills): Promise<FillRead> {
  const log = newLog();
  const spec = fillSpec(objects, (run) => {
    build(run);
    change?.(run);
  });
  const result = await importSpec(spec, { vectorFillStyles: true, openSqlite: createNodeSqliteOpener({ ...reader, log }) });
  return {
    styles: result.fillStyles!,
    ids: [...result.fillStyles!.keys()],
    warnings: messages(result.warnings),
    unsupported: messages(result.unsupported.filter((issue) => issue.code.startsWith("clip-fill"))),
    requests: log.selects.filter(isFillRequest),
  };
}

const sql =
  (statement: string, ...params: readonly FixtureSqlValue[]) =>
  (run: BrushRun): void =>
    run(statement, ...params);

const outside = (id: number): string[] => ["clip-fill-style-unresolved", `벡터 객체가 가리키는 채움 설정 ${id}가 FillStyle 표에는 있지만 관리자 사슬 밖이라 CSP처럼 읽지 않았다`];
const absent = (id: number): string[] => ["clip-fill-style-unresolved", `벡터 객체가 가리키는 채움 설정 ${id}가 이 캔버스의 FillStyle 행이 없어 CSP처럼 읽지 않았다`];
const outsideShortened = (id: number): string[] => [
  "clip-fill-style-unresolved",
  `벡터 객체가 가리키는 채움 설정 ${id}가 FillStyle 표에는 있지만 판독기가 수가 아닌 연결 칸에서 끊은 관리자 사슬 밖이라 읽지 않았다(CSP는 사슬을 더 따라간다)`,
];
const MANAGER_MISSING = "채움 설정을 찾지 못했다(CSP는 이때 이 캔버스의 벡터 레이어 내용도 읽지 않는다)";
const DEFAULTS = { styleFlags: 0, antiAlias: 2, compositeMode: 0, textureDensity: 1 };

// ---------------------------------------------------------------------------
// 문서에서 읽기
// ---------------------------------------------------------------------------

describe("importChunkedSqliteDocument: 채움 설정(vectorFillStyles)", () => {
  it("채움 객체와 말풍선이 가리키는 설정을 관리자 사슬에서 찾아 번호가 작은 것부터 싣는다", async () => {
    const result = await read([fill(23), balloon(22), fill(21), balloon(23), fill(0), balloon(0)]);

    expect([result.warnings, result.unsupported]).toEqual([[], []]);
    expect([...result.styles.values()]).toEqual([
      { id: 21, styleFlags: 5, antiAlias: 1, compositeMode: 31, textureDensity: 0.25 },
      { id: 22, styleFlags: 0, antiAlias: 0, compositeMode: 0, textureDensity: 1 },
      { id: 23, styleFlags: 1, antiAlias: 3, compositeMode: 27, textureDensity: 0.5 },
    ]);
    expect(result.ids).toEqual([21, 22, 23]);
  });

  it("CSP처럼 캔버스 칸 → 관리자 행 → 사슬 → 번호 묶음의 차례로 묻고, 브러시 표는 묻지 않는다", async () => {
    const result = await read([fill(22), fill(21)]);
    const number = (name: string) => ({ name, limit: 16, textLimit: 0 });

    expect(result.requests).toEqual([
      { table: "Canvas", columns: [number("BrushStyleManager")], where: { column: "MainId", in: [FIXTURE_CANVAS_ID] }, limit: 1 },
      { table: "BrushStyleManager", columns: [number("CanvasId"), number("FirstFillStyle")], where: { column: "MainId", in: [1] }, limit: 65 },
      { table: "FillStyle", columns: [number("MainId"), number("CanvasId"), number("NextIndex")], limit: 65_537 },
      {
        table: "FillStyle",
        columns: ["MainId", "CanvasId", "StyleFlag", "AntiAlias", "CompositeMode", "TextureDensity"].map(number),
        where: { column: "MainId", in: [21, 22] },
        limit: 2,
      },
    ]);
  });

  it("옵션이 참이 아니면 null이고, 가리키는 설정이 없으면(0만) 표가 없어도 빈 결과다. 둘 다 표를 묻지 않는다", async () => {
    for (const option of [{}, { vectorFillStyles: false }, { vectorBrushStyles: true }]) {
      const log = newLog();
      const off = await importSpec(fillSpec([fill(21)], standardFills), { ...option, openSqlite: createNodeSqliteOpener({ log }) });
      expect(off.fillStyles).toBeNull();
      expect(log.selects.filter(isFillRequest)).toEqual([]);
    }

    const empty = await read([fill(0), balloon(0), pen(0)], undefined, {}, () => undefined);
    expect([empty.styles, empty.warnings, empty.requests]).toEqual([new Map(), [], []]);
  });

  it("획과 말풍선 테두리의 브러시 설정 번호는 채움 설정으로 찾지 않는다", async () => {
    // 24는 사슬 밖, 99는 없는 번호다. 채움 설정 번호로 찾았다면 경고가 남는다.
    const result = await read([pen(24), balloon(21, 24), pen(99), balloon(0, 99)]);
    expect([result.ids, result.warnings]).toEqual([[21], []]);
  });

  it("브러시 설정과 함께 읽으면 제 표의 제 번호만 싣고 진단도 따로 남긴다", async () => {
    const both = await importSpec(
      fillSpec([pen(11), balloon(12, 13), fill(11), fill(77), pen(78)], (run) => {
        standardBrushes(run);
        addFillTable(run);
        setFirstFill(run, 12);
        addFill(run, 12, { NextIndex: 11, CompositeMode: 31 });
        addFill(run, 11, { NextIndex: 0, CompositeMode: 5 });
      }),
      { vectorBrushStyles: true, vectorFillStyles: true },
    );
    expect([[...both.brushStyles!.keys()], [...both.fillStyles!.keys()]]).toEqual([[11, 13], [11, 12]]);
    expect([both.fillStyles!.get(11)!.compositeMode, both.fillStyles!.get(12)!.compositeMode]).toEqual([5, 31]);
    expect(messages(both.warnings)).toEqual([
      ["clip-brush-style-unresolved", "벡터 객체가 가리키는 브러시 설정 78가 이 캔버스의 BrushStyle 행이 없어 CSP처럼 읽지 않았다"],
      absent(77),
    ]);
  });
});

describe("importChunkedSqliteDocument: 채움 설정의 칸", () => {
  it("NULL 칸과 표에 없는 열에는 CSP가 설정을 만들 때 두는 값을 싣는다", async () => {
    const nulls = await read([fill(24)], (run) => setFirstFill(run, 24));
    expect([nulls.styles.get(24), nulls.warnings]).toEqual([{ id: 24, ...DEFAULTS }, []]);

    for (const [columns, expected] of [
      ["", DEFAULTS],
      ["AntiAlias INTEGER, TextureDensity REAL", { ...DEFAULTS, antiAlias: 0, textureDensity: 0.75 }],
      ["StyleFlag INTEGER, CompositeMode INTEGER", { ...DEFAULTS, styleFlags: 7, compositeMode: 9 }],
    ] as const) {
      const partial = await read([fill(21)], undefined, {}, (run) => {
        createBrushTables(run);
        linkCanvas(run, 1);
        addManager(run, 1, FIXTURE_CANVAS_ID, 0, 0);
        addFillTable(run, columns);
        setFirstFill(run, 21);
        addFill(run, 21, columns === "" ? {} : columns.startsWith("Anti") ? { AntiAlias: 0, TextureDensity: 0.75 } : { StyleFlag: 7, CompositeMode: 9 });
      });
      expect([partial.styles.get(21), partial.warnings, partial.unsupported]).toEqual([{ id: 21, ...expected }, [], []]);
      // 표에 없는 열은 묻지 않는다.
      expect(partial.requests.at(-1)?.columns.map((column) => column.name)).toEqual(["MainId", "CanvasId", ...columns.split(", ").flatMap((column) => (column === "" ? [] : [column.split(" ")[0]!]))]);
    }
  });

  it("정수 칸은 아래 32비트를 읽고 StyleFlag만 부호가 없다. 실수 칸은 0 쪽으로 버린다", async () => {
    const wide = await read([fill(22)], sql("UPDATE FillStyle SET StyleFlag = 0x7fffffffff, AntiAlias = 0x1ffffffff, CompositeMode = 0x180000001 WHERE MainId = 22"));
    expect(wide.styles.get(22)).toEqual({ id: 22, styleFlags: 0xffffffff, antiAlias: -1, compositeMode: -0x7fffffff, textureDensity: 1 });

    const negative = await read([fill(22)], sql("UPDATE FillStyle SET StyleFlag = -1, AntiAlias = -2, CompositeMode = -3, TextureDensity = -0.5 WHERE MainId = 22"));
    expect(negative.styles.get(22)).toEqual({ id: 22, styleFlags: 0xffffffff, antiAlias: -2, compositeMode: -3, textureDensity: -0.5 });

    const real = await read([fill(22)], sql("UPDATE FillStyle SET StyleFlag = 2.9, AntiAlias = -1.9, CompositeMode = 31.5 WHERE MainId = 22"));
    expect(real.styles.get(22)).toEqual({ id: 22, styleFlags: 2, antiAlias: -1, compositeMode: 31, textureDensity: 1 });
  });

  it("수가 아니거나 유한하지 않은 칸에는 기본값을 싣고 열 이름을 알린다", async () => {
    const invalid = (names: string): string[] => [
      "clip-fill-value-invalid",
      `채움 설정 21의 ${names} 칸이 수가 아니거나 유한하지 않아 판독기가 CSP의 기본값으로 바꿨다(CSP는 SQLite가 바꾼 값을 그대로 쓴다)`,
    ];
    const all = await read([fill(21)], sql("UPDATE FillStyle SET StyleFlag = 'on', AntiAlias = x'01', CompositeMode = 'x', TextureDensity = 9e999 WHERE MainId = 21"));
    expect([all.styles.get(21), all.warnings]).toEqual([{ id: 21, ...DEFAULTS }, [invalid("StyleFlag, AntiAlias, CompositeMode, TextureDensity")]]);

    // 읽은 칸은 그대로 두고 어긋난 칸만 바꾼다.
    const one = await read([fill(21)], sql("UPDATE FillStyle SET CompositeMode = 'x' WHERE MainId = 21"));
    expect([one.styles.get(21), one.warnings]).toEqual([{ id: 21, styleFlags: 5, antiAlias: 1, compositeMode: 0, textureDensity: 0.25 }, [invalid("CompositeMode")]]);
  });
});

describe("importChunkedSqliteDocument: 채움 설정의 관리자와 사슬", () => {
  it("관리자 사슬 밖이거나 이 캔버스에 행이 없는 설정은 읽지 않고 알린다", async () => {
    const result = await read([fill(99), balloon(24), fill(22), fill(98)], (run) => addFill(run, 98, { CanvasId: 2 }));
    expect([result.ids, result.warnings]).toEqual([[22], [outside(24), absent(98), absent(99)]]);
    expect(result.requests.filter(isFillBatch).map((request) => request.where?.in)).toEqual([[22]]);
  });

  it("캔버스 칸이 비었거나 관리자 행이 없거나 FillStyle 표가 없으면 알리고 빈 결과다", async () => {
    const missing = (why: string): string[] => ["clip-fill-manager-missing", `${why} ${MANAGER_MISSING}`];
    const cases: readonly [(run: BrushRun) => void, string[], string[]][] = [
      [sql("ALTER TABLE Canvas DROP COLUMN BrushStyleManager"), missing("Canvas 표에 BrushStyleManager 열이 없어"), []],
      [sql("UPDATE Canvas SET BrushStyleManager = 0"), missing("Canvas.BrushStyleManager가 NULL이거나 0이라"), ["Canvas"]],
      [
        sql("UPDATE Canvas SET BrushStyleManager = 'x'"),
        ["clip-fill-manager-missing", "Canvas.BrushStyleManager가 수가 아니라 채움 설정을 읽지 않았다(판독기의 규칙이다. CSP는 SQLite가 수로 바꾼 값으로 관리자 행을 찾는다)"],
        ["Canvas"],
      ],
      [sql("DELETE FROM BrushStyleManager"), missing(`MainId가 1이고 이 캔버스(${FIXTURE_CANVAS_ID})에 딸린 BrushStyleManager 행이 없어`), ["Canvas", "BrushStyleManager"]],
      [sql("DROP TABLE FillStyle"), ["clip-fill-table-missing", "FillStyle 표나 그 MainId·CanvasId 열이 없어 이 표의 행을 읽지 않았다"], ["Canvas", "BrushStyleManager"]],
    ];
    for (const [change, warning, tables] of cases) {
      const result = await read([fill(21)], change);
      expect([result.ids, result.warnings, result.unsupported]).toEqual([[], [warning], []]);
      expect(result.requests.map((request) => request.table)).toEqual(tables);
    }
  });

  it("FirstFillStyle이 NULL·0이거나 열이 없으면 빈 사슬, 수가 아니면 알리고 빈 사슬이다", async () => {
    for (const change of [sql("UPDATE BrushStyleManager SET FirstFillStyle = NULL"), sql("UPDATE BrushStyleManager SET FirstFillStyle = 0"), sql("ALTER TABLE BrushStyleManager DROP COLUMN FirstFillStyle")]) {
      const empty = await read([fill(21)], change);
      expect([empty.ids, empty.warnings]).toEqual([[], [outside(21)]]);
    }
    const text = await read([fill(21)], sql("UPDATE BrushStyleManager SET FirstFillStyle = 'x'"));
    expect([text.ids, text.warnings]).toEqual([
      [],
      [["clip-fill-chain-invalid", "BrushStyleManager.FirstFillStyle가 수가 아니라 그 사슬을 비웠다(판독기의 규칙이다. CSP는 SQLite가 수로 바꾼 값에서 시작한다)"], outsideShortened(21)],
    ]);
  });

  it("브러시 사슬의 첫 번호(FirstBrushStyle·FirstGraphData)를 채움 사슬의 시작으로 쓰지 않는다", async () => {
    const result = await read([fill(24), fill(21)], sql("UPDATE BrushStyleManager SET FirstBrushStyle = 24, FirstGraphData = 24, FirstFillStyle = 21"));
    expect([result.ids, result.warnings]).toEqual([[21], [outside(24)]]);
  });

  it("사슬이 돌아오거나 끊기거나 NextIndex 열이 없으면 거기서 끝난다", async () => {
    const cycle = await read([fill(21), fill(22), fill(24)], sql("UPDATE FillStyle SET NextIndex = 23 WHERE MainId = 22"));
    expect([cycle.ids, cycle.warnings]).toEqual([[21, 22], [["clip-fill-chain-invalid", "FillStyle 사슬이 MainId 23로 돌아와 거기서 멈췄다"], outside(24)]]);

    const broken = await read([fill(21), fill(22)], sql("UPDATE FillStyle SET NextIndex = 77 WHERE MainId = 21"));
    expect([broken.ids, broken.warnings]).toEqual([[21], [["clip-fill-chain-invalid", "FillStyle 사슬이 가리키는 MainId 77 행이 이 캔버스에 없어 거기서 끝났다"], outside(22)]]);

    const noNext = await read([fill(23), fill(21)], sql("ALTER TABLE FillStyle DROP COLUMN NextIndex"));
    expect([noNext.ids, noNext.warnings]).toEqual([[23], [outside(21)]]);
  });

  it("같은 번호의 행이 겹치면 이 캔버스의 처음 행을 따르고 알린다", async () => {
    const result = await read([fill(22)], (run) => {
      run("DELETE FROM FillStyle WHERE MainId = 22");
      addFill(run, 22, { CanvasId: 2, NextIndex: 0, CompositeMode: 1 });
      addFill(run, 22, { NextIndex: 0, CompositeMode: 2 });
      addFill(run, 22, { NextIndex: 0, CompositeMode: 3 });
    });
    expect(result.styles.get(22)!.compositeMode).toBe(2);
    expect(result.warnings).toEqual([["clip-fill-chain-invalid", "FillStyle에서 이 캔버스의 MainId가 겹치는 행이 1종 있어 CSP처럼 MainId마다 처음 행을 따랐다"]]);
  });
});

describe("importChunkedSqliteDocument: 채움 설정 읽기의 실패", () => {
  it("사슬에 든 행을 묶음 조회에서 다시 찾지 못하면 그 설정만 빼고 알린다", async () => {
    const drop: NodeSqliteOptions = { transformRows: (request, rows) => (isFillBatch(request) ? rows.filter((row) => Number(row[0]) !== 22) : rows) };
    const unreadable = ["clip-fill-unreadable", "사슬에 든 채움 설정 22의 행을 다시 찾지 못해 싣지 않았다"];
    const result = await read([fill(21), fill(22)], undefined, drop);
    expect([result.ids, result.warnings]).toEqual([[21], [unreadable]]);

    // 같은 번호의 행이 한도(64개)와 같으면 한도 안이라 같은 글을 남긴다(한도를 넘으면 한도 진단만 남는다).
    const crowded = await read(
      [fill(21), fill(22)],
      (run) => {
        for (let row = 1; row < CLIP_STYLE_CHAIN_LIMITS.maxSameIdRows; row += 1) addFill(run, 22, { CanvasId: 2 });
      },
      drop,
    );
    expect([crowded.ids, crowded.warnings, crowded.unsupported]).toEqual([[21], [unreadable], []]);
  });

  it("판독기가 실패하면 알리고 나머지 가져오기는 계속하며, 중단은 그대로 던진다", async () => {
    for (const failAt of ["Canvas", "BrushStyleManager", "FillStyle"]) {
      const failing = createNodeSqliteOpener({
        transformRows: (request, rows) => {
          if (isFillRequest(request) && request.table === failAt) throw new Error(`${failAt} 읽기 실패`);
          return rows;
        },
      });
      const failed = await importSpec(fillSpec([fill(21)], standardFills), { vectorFillStyles: true, openSqlite: failing });
      expect(failed.fillStyles).toEqual(new Map());
      expect(failed.layers.find((layer) => layer.id === 2)?.kind).toBe("vector");
      expect(messages(failed.warnings)).toEqual([["clip-fill-unreadable", `채움 설정을 끝까지 읽지 못했다: SQLite 판독기가 실패했다: ${failAt} 읽기 실패`]]);
    }

    const controller = new AbortController();
    const aborting = createNodeSqliteOpener({
      transformRows: (request, rows) => {
        if (request.table === "BrushStyleManager") controller.abort();
        return rows;
      },
    });
    await expect(importSpec(fillSpec([fill(21)], standardFills), { vectorFillStyles: true, openSqlite: aborting, signal: controller.signal })).rejects.toMatchObject({ code: "aborted" });
  });
});

// ---------------------------------------------------------------------------
// 직접 부르기: 캔버스 열쇠, 한도, 묶음
// ---------------------------------------------------------------------------

interface DirectOptions {
  readonly limits?: Partial<ClipStyleChainLimits>;
  readonly canvasId?: number;
  readonly canvasRows?: number;
  /** 첫 `pace` 호출에서 중단을 던진다. */
  readonly abort?: boolean;
}

/** `limits`를 주지 않으면 판독기의 기본 한도를 쓴다. `paces`에는 `pace`를 부를 때마다 그때까지 끝난 묶음 조회 수를 적는다. */
async function readDirect(afterBuild: (run: BrushRun) => void, styleIds: Iterable<number>, options: DirectOptions = {}) {
  const built = buildClipDocument({ layers: [{ id: 1, children: [] }], afterBuild, ...(options.canvasRows === undefined ? {} : { canvasRows: options.canvasRows }) });
  const log = newLog();
  const db = await createNodeSqliteOpener({ log })(built.databaseBytes, {});
  try {
    const ctx = { db, limits: CLIP_DOCUMENT_LIMITS, warnings: new ClipIssueList(100), signal: undefined };
    const unsupported = new ClipIssueList(100);
    const paces: number[] = [];
    const pace = async (): Promise<void> => {
      paces.push(log.selects.filter(isFillBatch).length);
      if (options.abort === true) throw new ClipDocumentError("중단", "aborted");
    };
    const limits = options.limits === undefined ? {} : { limits: { ...CLIP_STYLE_CHAIN_LIMITS, ...options.limits } };
    const styles = await readClipFillStyles(ctx, unsupported, options.canvasId ?? FIXTURE_CANVAS_ID, styleIds, { ...limits, pace });
    return {
      styles,
      ids: [...styles.keys()],
      warnings: messages(ctx.warnings.toArray()),
      unsupported: unsupported.toArray(),
      requests: log.selects.filter(isFillRequest),
      batches: log.selects.filter(isFillBatch),
      paces,
    };
  } finally {
    await db.close();
  }
}

const tooLong = (message: string) => ({ scope: "resource", code: "clip-fill-chain-too-long", message });

describe("readClipFillStyles", () => {
  it("관리자 행과 설정 행 모두 MainId와 CanvasId가 함께 맞는 행만 쓴다", async () => {
    const twoCanvases = (run: BrushRun): void => {
      createBrushTables(run);
      linkCanvas(run, 5, 1);
      linkCanvas(run, 5, 2);
      addManager(run, 5, 2, 0, 0);
      addManager(run, 5, 1, 0, 0);
      addFillTable(run);
      run("UPDATE BrushStyleManager SET FirstFillStyle = 20 + CanvasId");
      addFill(run, 30, { CanvasId: 2, NextIndex: 0, CompositeMode: 4 });
      addFill(run, 21, { CanvasId: 1, NextIndex: 30, CompositeMode: 1 });
      addFill(run, 22, { CanvasId: 2, NextIndex: 30, CompositeMode: 2 });
      addFill(run, 30, { CanvasId: 1, NextIndex: 0, CompositeMode: 3 });
    };
    const first = await readDirect(twoCanvases, [21, 22, 30], { canvasRows: 2 });
    expect([[...first.styles.values()].map((style) => [style.id, style.compositeMode]), first.warnings]).toEqual([[[21, 1], [30, 3]], [absent(22)]]);
    const second = await readDirect(twoCanvases, [21, 22, 30], { canvasRows: 2, canvasId: 2 });
    expect([[...second.styles.values()].map((style) => [style.id, style.compositeMode]), second.warnings]).toEqual([[[22, 2], [30, 4]], [absent(21)]]);
  });

  it("번호는 겹친 것과 0을 빼고 작은 번호부터 묻고, 0뿐이면 아무것도 묻지 않는다", async () => {
    const result = await readDirect(standardFills, [23, 0, 21, 23]);
    expect([result.ids, result.batches.map((request) => request.where?.in), result.paces]).toEqual([[21, 23], [[21, 23]], [0]]);
    const none = await readDirect(standardFills, [0, 0]);
    expect([none.ids, none.requests, none.paces]).toEqual([[], [], []]);
  });

  it("사슬을 만들 행이나 번호가 같은 행이 한도를 넘으면 읽지 않고 resource로 알린다(한도와 같으면 읽는다)", async () => {
    // 표준 표에는 행이 넷 있다.
    const exact = await readDirect(standardFills, [21], { limits: { maxChainRows: 4 } });
    expect([exact.ids, exact.unsupported, exact.warnings]).toEqual([[21], [], []]);
    const over = await readDirect(standardFills, [21], { limits: { maxChainRows: 3 } });
    expect([over.ids, over.unsupported, over.warnings]).toEqual([[], [tooLong("FillStyle 행이 한도 3개를 넘어 이 표의 행을 읽지 않았다")], []]);

    const crowded =
      (extra: number) =>
      (run: BrushRun): void => {
        standardFills(run);
        for (let row = 0; row < extra; row += 1) addFill(run, 22, { CanvasId: 2 });
      };
    const within = await readDirect(crowded(1), [21, 22], { limits: { maxSameIdRows: 2 } });
    expect([within.ids, within.unsupported, within.batches.map((request) => request.limit)]).toEqual([[21, 22], [], [3]]);
    // 한도로 건너뛴 설정에는 "다시 찾지 못했다"를 더하지 않는다.
    const beyond = await readDirect(crowded(2), [21, 22], { limits: { maxSameIdRows: 2 } });
    expect([beyond.ids, beyond.warnings]).toEqual([[21], []]);
    expect(beyond.unsupported).toEqual([tooLong("FillStyle에 MainId가 22인 행이 3개라 한도 2개를 넘어 그 번호의 행을 읽지 않았다")]);
  });

  it("한도를 주지 않으면 브러시 설정과 같은 기본 한도(CLIP_STYLE_CHAIN_LIMITS)를 쓴다", async () => {
    const result = await readDirect(standardFills, [21]);
    expect(result.requests.map((request) => request.limit)).toEqual([1, CLIP_STYLE_CHAIN_LIMITS.maxSameIdRows + 1, CLIP_STYLE_CHAIN_LIMITS.maxChainRows + 1, 1]);
  });

  it("브러시 설정 표의 행은 채움 사슬에 섞이지 않는다", async () => {
    const result = await readDirect((run) => {
      standardFills(run);
      addStyle(run, 40, { NextIndex: 0 });
      setFirstFill(run, 40);
    }, [21, 40]);
    expect([result.ids, result.warnings]).toEqual([[], [["clip-fill-chain-invalid", "FillStyle 사슬이 가리키는 MainId 40 행이 이 캔버스에 없어 거기서 끝났다"], outside(21), absent(40)]]);
  });

  it("pace가 던진 중단은 판독 실패로 바꾸지 않고 그대로 던진다", async () => {
    await expect(readDirect(standardFills, [21], { abort: true })).rejects.toMatchObject({ code: "aborted" });
  });
});
