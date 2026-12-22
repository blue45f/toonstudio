/**
 * 브러시 설정 시험이 함께 쓰는 값과 표 만들기(28·29차 개정). 효과 BLOB·그래프 바이트와 브러시 표(`BrushStyleManager`·`BrushStyle`·
 * `BrushEffectorGraphData`)를 설계 문서 3.13절의 배치대로 만든다. 읽기 코드와 같은 이해에서 나온 인코더라서, 통과는 "코드가 우리의 이해대로
 * 동작한다"는 증거일 뿐이다.
 */

import { FIXTURE_CANVAS_ID, type FixtureDocumentSpec, type FixtureSqlValue } from "./chunked-sqlite-document-fixtures";
import { encodeVectorData } from "./chunked-sqlite-vector-fixtures";

import type { ClipBrushEffector, ClipBrushGraph, ClipBrushInput, ClipSqliteSelect } from "../../../packages/studio-format-gateway/src/chunked-sqlite-document";
import type { NodeSqliteCallLog } from "./node-sqlite-clip-reader";

// ---------------------------------------------------------------------------
// 바이트와 값
// ---------------------------------------------------------------------------

export type BrushField = { readonly f: number } | { readonly u: number };
export const f = (value: number): BrushField => ({ f: value });
export const u = (value: number): BrushField => ({ u: value });

/** 효과 BLOB(빅엔디언): 비트 칸 뒤에 주어진 칸을 차례로 쓴다(`f`는 f32, `u`는 u32). */
export function effectorBytes(flags: number, ...fields: readonly BrushField[]): Uint8Array {
  const bytes = new Uint8Array(4 + fields.length * 4);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, flags, false);
  fields.forEach((field, index) => ("f" in field ? view.setFloat32(4 + index * 4, field.f, false) : view.setUint32(4 + index * 4, field.u, false)));
  return bytes;
}

/** 그래프 `ControlPoints`: 점 i를 i × 간격 자리에 `f64 x`, `f64 y`로 쓴다. 점 사이 바이트는 0x5A로 채운다. */
export function graphBytes(points: readonly (readonly [number, number])[], stride = 16): Uint8Array {
  const bytes = new Uint8Array(points.length === 0 ? 0 : (points.length - 1) * stride + 16).fill(0x5a);
  const view = new DataView(bytes.buffer);
  points.forEach(([x, y], index) => {
    view.setFloat64(index * stride, x, false);
    view.setFloat64(index * stride + 8, y, false);
  });
  return bytes;
}

export const curve = (points: readonly (readonly [number, number])[]): Pick<ClipBrushGraph, "x" | "y"> => ({
  x: Float64Array.from(points, (point) => point[0]),
  y: Float64Array.from(points, (point) => point[1]),
});
export const graphWith = (id: number | null, points: readonly (readonly [number, number])[]): ClipBrushGraph => ({ id, ...curve(points) });
export const pointsOf = (graph: Pick<ClipBrushGraph, "x" | "y"> | null | undefined): number[][] => (graph ? [...graph.x].map((x, index) => [x, graph.y[index]!]) : []);
export const input = (values: Partial<ClipBrushInput>): ClipBrushInput => ({ pressure: 0, tilt: 0, velocity: 0, fade: 1, ...values });

/** 효과가 없는 기본값(빈 BLOB·NULL·없는 열). */
export const NO_EFFECT: ClipBrushEffector = Object.freeze({
  flags: 0,
  pressureMin: 0,
  tiltMin: 0,
  tiltMax: 1,
  velocityMin: 0,
  randomMin: 0,
  fadeMin: 0,
  pressureGraphId: null,
  tiltGraphId: null,
  velocityGraphId: null,
  pressureGraph: null,
  tiltGraph: null,
  velocityGraph: null,
});
export const manual = (overrides: Partial<ClipBrushEffector>): ClipBrushEffector => ({ ...NO_EFFECT, ...overrides });

// ---------------------------------------------------------------------------
// 브러시 표
// ---------------------------------------------------------------------------

export type BrushRun = (sql: string, ...params: FixtureSqlValue[]) => void;
export type BrushRow = Readonly<Record<string, FixtureSqlValue>>;

const GRAPH_COLUMNS = "ControlNumber INTEGER DEFAULT NULL, ControlDataSize INTEGER DEFAULT NULL, ControlPoints BLOB DEFAULT NULL";

/**
 * 브러시 표 셋과 `Canvas.BrushStyleManager` 열을 만든다(칸은 NULL로 남는다. `linkCanvas`로 채운다). `BrushStyle`은 R0 표 정의에서 시험에 쓰는 열만
 * 남겼다: `OpacityEffector` 등 나머지 효과 열과 대부분의 수 열, `DualStyleIndex`가 없다(`addBrushColumns`로 더한다).
 */
export function createBrushTables(run: BrushRun, graphColumns = GRAPH_COLUMNS): void {
  run("ALTER TABLE Canvas ADD COLUMN BrushStyleManager INTEGER DEFAULT NULL");
  run("CREATE TABLE BrushStyleManager(_PW_ID INTEGER PRIMARY KEY AUTOINCREMENT, MainId INTEGER DEFAULT NULL, CanvasId INTEGER DEFAULT NULL, FirstGraphData INTEGER DEFAULT NULL, FirstBrushStyle INTEGER DEFAULT NULL)");
  run(
    "CREATE TABLE BrushStyle(_PW_ID INTEGER PRIMARY KEY AUTOINCREMENT, MainId INTEGER DEFAULT NULL, CanvasId INTEGER DEFAULT NULL, NextIndex INTEGER DEFAULT NULL, StyleFlag INTEGER DEFAULT NULL, PenRadius REAL DEFAULT NULL, SizeEffector BLOB DEFAULT NULL, FlowBase REAL DEFAULT NULL, FlowEffector BLOB DEFAULT NULL, ThicknessEffector BLOB DEFAULT NULL, RotationEffector INTEGER DEFAULT NULL)",
  );
  run(`CREATE TABLE BrushEffectorGraphData(_PW_ID INTEGER PRIMARY KEY AUTOINCREMENT, MainId INTEGER DEFAULT NULL, CanvasId INTEGER DEFAULT NULL, NextIndex INTEGER DEFAULT NULL, ${graphColumns})`);
}

/** `BrushStyle`에 열을 더한다(이름 → SQLite 타입). */
export function addBrushColumns(run: BrushRun, columns: Readonly<Record<string, "INTEGER" | "REAL" | "BLOB">>): void {
  for (const [name, type] of Object.entries(columns)) run(`ALTER TABLE BrushStyle ADD COLUMN "${name}" ${type} DEFAULT NULL`);
}

/** 캔버스 행의 `BrushStyleManager` 칸을 채운다(CSP는 이 값으로 관리자 행을 찾는다). */
export const linkCanvas = (run: BrushRun, managerId: FixtureSqlValue, canvasId: number = FIXTURE_CANVAS_ID): void => run("UPDATE Canvas SET BrushStyleManager = ? WHERE MainId = ?", managerId, canvasId);

export const addManager = (run: BrushRun, mainId: FixtureSqlValue, canvasId: FixtureSqlValue, firstGraph: FixtureSqlValue, firstStyle: FixtureSqlValue): void =>
  run("INSERT INTO BrushStyleManager (MainId, CanvasId, FirstGraphData, FirstBrushStyle) VALUES (?, ?, ?, ?)", mainId, canvasId, firstGraph, firstStyle);

function insertRow(run: BrushRun, table: string, row: BrushRow): void {
  const names = Object.keys(row);
  run(`INSERT INTO ${table} (${names.map((name) => `"${name}"`).join(", ")}) VALUES (${names.map(() => "?").join(", ")})`, ...names.map((name) => row[name]!));
}

/** `BrushStyle` 행 하나. `columns`의 열 이름은 표의 열 그대로다. `CanvasId`를 주지 않으면 픽스처 캔버스의 행이다. */
export const addStyle = (run: BrushRun, id: FixtureSqlValue, columns: BrushRow = {}): void => insertRow(run, "BrushStyle", { MainId: id, CanvasId: FIXTURE_CANVAS_ID, ...columns });

/** `BrushEffectorGraphData` 행 하나. */
export const addGraph = (
  run: BrushRun,
  id: FixtureSqlValue,
  next: FixtureSqlValue,
  count: FixtureSqlValue,
  stride: FixtureSqlValue,
  points: FixtureSqlValue,
  canvasId: FixtureSqlValue = FIXTURE_CANVAS_ID,
): void => insertRow(run, "BrushEffectorGraphData", { MainId: id, CanvasId: canvasId, NextIndex: next, ControlNumber: count, ControlDataSize: stride, ControlPoints: points });

/** 설정 행 넷(사슬 13 → 11 → 12와 사슬 밖의 14)과 그래프 행 둘(사슬 32 → 31). */
export function standardRows(run: BrushRun): void {
  addStyle(run, 11, { NextIndex: 12, StyleFlag: 3, PenRadius: 5.5, FlowBase: 0.75, RotationEffector: 1, SizeEffector: effectorBytes(0x11, f(0.25), u(31)), FlowEffector: effectorBytes(0x1) });
  addStyle(run, 12, { NextIndex: 0, SizeEffector: effectorBytes(0x21, f(0.5), u(32), f(0.75)), FlowEffector: new Uint8Array(0) });
  addStyle(run, 13, { NextIndex: 11, SizeEffector: effectorBytes(0x41, f(0.25)), FlowEffector: effectorBytes(0x51, f(0.5), u(31), f(0.25)) });
  addStyle(run, 14, { NextIndex: 0, SizeEffector: effectorBytes(0x11, f(0.1), u(31)) });
  addGraph(run, 32, 31, 4, 24, graphBytes([[0, 1], [0.3, 0.6], [0.7, 0.2], [1, 0]], 24));
  addGraph(run, 31, 0, 3, 16, graphBytes([[0, 0], [0.4, 0.7], [1, 1]]));
}

/** 브러시 표와 `standardRows`의 행, 그 사슬의 머리를 가진 관리자 행 1(캔버스가 가리킨다). */
export function standardBrushes(run: BrushRun): void {
  createBrushTables(run);
  linkCanvas(run, 1);
  addManager(run, 1, FIXTURE_CANVAS_ID, 32, 13);
  standardRows(run);
}

// ---------------------------------------------------------------------------
// 벡터 객체와 문서
// ---------------------------------------------------------------------------

export type BrushVectorObjects = Parameters<typeof encodeVectorData>[0];
const at = { x: 0, y: 0 };
/** 획 객체(브러시 설정 하나). */
export const stroke = (brushStyleId: number): BrushVectorObjects[number] => ({ brushStyleId, brushSize: 4, points: [at] });
/** 말풍선 객체(테두리의 브러시 설정 번호와 안쪽 채움의 `FillStyle` 번호). */
export const shape = (brushStyleId: number, fillStyleId: number): BrushVectorObjects[number] => ({ kind: "balloon", brushStyleId, fillStyleId, points: [at] });

/**
 * 벡터 레이어 하나에 `objects`를 담은 문서. 말풍선 객체는 말풍선 목록(22)에, 나머지는 획 목록(21)에 넣는다(목록마다 객체 종류가 하나다).
 * `afterBuild`에서 브러시 표를 만든다.
 */
export function brushSpec(objects: BrushVectorObjects, afterBuild?: (run: BrushRun) => void): FixtureDocumentSpec {
  const balloons = objects.filter((object) => object.kind === "balloon");
  const strokes = objects.filter((object) => object.kind !== "balloon");
  return {
    layers: [{ id: 1, children: [2] }, { id: 2, name: "pen", layerType: 0 }],
    vectorLists: [
      { id: 21, layerId: 2, role: "stroke", data: encodeVectorData(strokes) },
      ...(balloons.length === 0 ? [] : [{ id: 22, layerId: 2, role: "balloon" as const, data: encodeVectorData(balloons) }]),
    ],
    ...(afterBuild === undefined ? {} : { afterBuild }),
  };
}

/** 브러시 설정을 읽으려고 한 조회인가: 브러시 표와, `Canvas`에서 `BrushStyleManager` 칸을 읽는 조회. */
export const isBrushRequest = (request: ClipSqliteSelect): boolean => request.table.startsWith("Brush") || request.columns.some((column) => column.name === "BrushStyleManager");
/** 번호로 행을 묶어 읽는 조회(설정 행과 그래프 행). */
export const isBrushBatch = (request: ClipSqliteSelect): boolean => (request.table === "BrushStyle" || request.table === "BrushEffectorGraphData") && request.where !== undefined;
export const newLog = (): NodeSqliteCallLog => ({ selects: [], tableColumnCalls: 0, closed: false });
export const messages = (issues: readonly { readonly code: string; readonly message: string }[]): string[][] => issues.map((issue) => [issue.code, issue.message]);
