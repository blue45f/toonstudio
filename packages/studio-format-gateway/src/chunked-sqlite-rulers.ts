/**
 * @file chunked-sqlite-rulers.ts
 * @description `.clip`의 특수 자(원근·평행선·방사선·동심원·대칭·안내선·곡선)를 레이어마다 읽는다(38차 개정, 설계 문서 3.27절).
 *
 * 근거: 표와 열의 이름은 제3자 명세 S1의 스키마 목록. R1: CLIP STUDIO PAINT 5.1.5(macOS)가 자를 읽고 그리고 획을 붙이는 코드를 정적 분석했다.
 * 디컴파일한 코드는 옮기지 않았고 규칙만 자체 표현으로 적었다. R0: 공식 샘플의 자 32개(파일 7개)와 맞춰 보았고, 소실점이 그림의 투시와 맞는지
 * 눈으로 보았다. 안내선과 곡선 자는 R0에 없다.
 *
 * - `Layer.SpecialRulerManager`가 관리자 행을 가리키고, 관리자 행의 `First…` 열이 종류마다 첫 자를 가리킨다. 같은 종류의 자는 `NextIndex`로
 *   이어지고 0이 끝이다.
 * - 자리는 레이어의 이동량을 뺀 캔버스 좌표다. CSP는 `LayerOffsetX/Y`만큼 옮겨서 그리고 붙인다. 이 모듈은 더해서 싣는다.
 * - 평행선 자는 각도만 뜻이 있다. `CenterX/Y`는 화면 가운데에서 잰 손잡이의 자리라 싣지 않는다.
 * - 각도는 모두 도이고, 오른쪽이 0이며 시계 방향으로 커진다(y가 아래로 커지는 좌표).
 */

import { selectRows, tableColumns, type ClipReaderContext } from "./chunked-sqlite-document-reader";
import { clipNumberColumn, readClipInteger, readClipNumber } from "./chunked-sqlite-layer-model";

import type { ClipSqliteValue } from "./chunked-sqlite-document-types";

/** 자가 듣는 범위(`Layer.RulerRange`): 캔버스 전체, 같은 폴더, 그 레이어를 고칠 때만, 같은 컷. */
export type ClipRulerRange = "canvas" | "folder" | "layer" | "frame";

interface ClipRulerBase {
  /** 자를 지닌 레이어(결과 `layers`의 위치). */
  readonly layerIndex: number;
  /** 획이 이 자에 붙는지. */
  readonly snaps: boolean;
  /** 레이어 팔레트에서 자 보이기를 켰는지(`LayerVisibility`의 비트 2). 레이어가 숨었는지는 따로 본다. */
  readonly isShown: boolean;
  /** 칸이 없거나 모르는 값이면 null이다. */
  readonly range: ClipRulerRange | null;
}

export interface ClipVanishingPoint {
  readonly x: number;
  readonly y: number;
  /** 무한히 먼 소실점이면 그쪽으로 가는 선의 각도. 이때 `x`·`y`는 뜻이 없다. */
  readonly parallelAngle: number | null;
  readonly snaps: boolean;
}

export interface ClipPerspectiveRuler extends ClipRulerBase {
  readonly kind: "perspective";
  /** 1점·2점·3점 투시. 소실점의 수와 다를 수 있다(한 자에 소실점을 더 둘 수 있다). */
  readonly pointType: 1 | 2 | 3;
  readonly vanishingPoints: readonly ClipVanishingPoint[];
  /** 눈높이 선의 각도. 1점 투시는 소실점과 눈높이 손잡이를, 그 밖은 앞의 두 소실점을 잇는 선이다. 소실점이 없거나 선이 정해지지 않으면 0이다. */
  readonly eyeLevelAngle: number;
  readonly isEyeLevelFixed: boolean;
  /** 눈높이와 나란한 방향에도 붙는지. 1점 투시에서만 뜻이 있다. */
  readonly snapsAlongEyeLevel: boolean;
  /** 눈높이에 수직인 방향에도 붙는지. 1점과 2점 투시에서만 뜻이 있다. */
  readonly snapsAcrossEyeLevel: boolean;
  /** 어안 왜곡을 건 자인지. 걸려 있으면 CSP가 붙이는 선은 곡선이다. */
  readonly isDistorted: boolean;
}

export interface ClipParallelRuler extends ClipRulerBase {
  readonly kind: "parallel";
  readonly angle: number;
}

export interface ClipRadialRuler extends ClipRulerBase {
  readonly kind: "radial";
  readonly x: number;
  readonly y: number;
}

/** 중심이 같은 타원들. `angle`은 `radiusX` 축의 각도다. */
export interface ClipConcentricRuler extends ClipRulerBase {
  readonly kind: "concentric";
  readonly x: number;
  readonly y: number;
  readonly radiusX: number;
  readonly radiusY: number;
  readonly angle: number;
}

/** 중심에서 `lineCount`개의 선이 `angle`부터 고르게 뻗는다. */
export interface ClipSymmetryRuler extends ClipRulerBase {
  readonly kind: "symmetry";
  readonly x: number;
  readonly y: number;
  readonly angle: number;
  readonly lineCount: number;
  /** 선마다 거울처럼 뒤집는지. 아니면 돌리기만 한다. */
  readonly isMirrored: boolean;
}

export interface ClipGuideRuler extends ClipRulerBase {
  readonly kind: "guide";
  readonly x: number;
  readonly y: number;
  readonly isHorizontal: boolean;
}

/** 곡선 자. 곡선의 점(`PointData`)은 읽지 않는다. */
export interface ClipCurveRuler extends ClipRulerBase {
  readonly kind: "curve";
}

export type ClipRuler =
  | ClipPerspectiveRuler
  | ClipParallelRuler
  | ClipRadialRuler
  | ClipConcentricRuler
  | ClipSymmetryRuler
  | ClipGuideRuler
  | ClipCurveRuler;

/** 자를 지닌 레이어. */
export interface ClipRulerTarget {
  readonly index: number;
  /** `Layer.SpecialRulerManager`. */
  readonly manager: number;
  /** `Layer.RulerRange`. */
  readonly range: number | null;
  /** `Layer.LayerVisibility`. */
  readonly visibility: number;
  readonly offsetX: number;
  readonly offsetY: number;
}

/** 표마다 읽는 행의 최대 수(R0 최대 6). CSP에는 이 한도가 없다. */
export const CLIP_RULER_MAX_ROWS = 4_096;
/** 작품 파일 여러 개를 변환할 때도 재참조와 재시도까지 포함한 공유 작업량을 제한한다. */
export const CLIP_WORK_RULER_MAX_TRAVERSALS = 65_536;
export interface ClipRulerTraversalBudget { remaining: number; }

/** `LayerVisibility`의 자 보이기 비트. */
const RULER_SHOWN_BIT = 0x4;
const RANGES: readonly ClipRulerRange[] = ["canvas", "folder", "layer", "frame"];

/** `RulerPerspective.Flag`의 비트. */
const PERSPECTIVE_FLAG = { fixedEyeLevel: 0x1, snap: 0x10, alongEyeLevel: 0x20, acrossEyeLevel: 0x40 } as const;
/** `RulerVanishPoint.Flag`의 비트와, 칸이 비었을 때의 값. */
const VANISH_FLAG = { parallel: 0x1, snap: 0x10 } as const;
const DEFAULT_VANISH_FLAG = VANISH_FLAG.snap;
/** 어안 왜곡의 세기가 이보다 작으면 CSP는 왜곡이 없는 것으로 본다. */
const LEAST_DISTORTION = 1e-8;

/** 관리자 행의 열과, 그 열이 가리키는 표. 읽는 차례는 CSP가 그리는 차례다. */
const RULER_TABLES = [
  { head: "FirstParallel", table: "RulerParallel" },
  { head: "FirstCurveParallel", table: "RulerCurveParallel" },
  { head: "FirstMultiCurve", table: "RulerMultiCurve" },
  { head: "FirstEmit", table: "RulerEmit" },
  { head: "FirstCurveEmit", table: "RulerCurveEmit" },
  { head: "FirstConcentricCircle", table: "RulerConcentricCircle" },
  { head: "FirstGuide", table: "RulerGuide" },
  { head: "FirstPerspective", table: "RulerPerspective" },
  { head: "FirstSymmetry", table: "RulerSymmetry" },
] as const;
type RulerTable = (typeof RULER_TABLES)[number]["table"];

/** 자 표의 행 하나. 없는 열과 수가 아닌 칸은 `fallback`이다. */
interface RulerRow {
  readonly next: number;
  readonly number: (column: string, fallback?: number) => number;
}

/** 표 하나를 `MainId`로 찾게 읽는다. 표나 `MainId` 열이 없으면 비어 있다. 다른 캔버스의 행은 뺀다. */
async function readRulerTable(ctx: ClipReaderContext, table: string, columns: readonly string[], canvasId: number): Promise<ReadonlyMap<number, RulerRow>> {
  const rows = new Map<number, RulerRow>();
  const present = await tableColumns(ctx, table);
  if (present?.has("MainId") !== true) return rows;
  const names = ["MainId", "CanvasId", "NextIndex", ...columns].filter((name) => present.has(name));
  const cells = await selectRows(ctx, { table, columns: names.map((name) => clipNumberColumn(name)), limit: CLIP_RULER_MAX_ROWS + 1 });
  if (cells.length > CLIP_RULER_MAX_ROWS) ctx.warnings.add("resource", "clip-ruler-rows-exceeded", `${table}의 행이 ${CLIP_RULER_MAX_ROWS}개를 넘어 나머지 자는 읽지 않았다`);
  for (const row of cells.slice(0, CLIP_RULER_MAX_ROWS)) {
    const cell = (column: string): ClipSqliteValue | undefined => row[names.indexOf(column)];
    const id = readClipInteger(cell("MainId"));
    // 번호가 같은 행은 처음 것을 쓴다.
    if (id === null || rows.has(id) || (present.has("CanvasId") && readClipInteger(cell("CanvasId")) !== canvasId)) continue;
    rows.set(id, { next: readClipInteger(cell("NextIndex")) ?? 0, number: (column, fallback = 0) => readClipNumber(cell(column)) ?? fallback });
  }
  return rows;
}

/** 첫 번호에서 `NextIndex`를 따라간 행들. 없는 행을 가리키거나 되돌아오면 거기서 멈추고 알린다(CSP는 되돌아와도 멈추지 않는다). */
function followRulers(ctx: ClipReaderContext, table: string, rows: ReadonlyMap<number, RulerRow>, first: number, consume: () => boolean): readonly RulerRow[] {
  const found = new Set<RulerRow>();
  for (let id = first; id !== 0; ) {
    const row = rows.get(id);
    if (row === undefined || found.has(row)) {
      ctx.warnings.add("semantic", "clip-ruler-chain-broken", `${table}의 목록이 ${row === undefined ? "없는" : "이미 읽은"} 행 ${id}를 가리켜 거기서 끝냈다`);
      break;
    }
    if (!consume()) break;
    found.add(row);
    id = row.next;
  }
  return [...found];
}

/** 눈높이 선이 지나는 점. 무한히 먼 소실점은 각도만 뜻이 있다. */
type EyeLevelPoint = Pick<ClipVanishingPoint, "x" | "y" | "parallelAngle">;

/**
 * 두 점을 지나는 눈높이 선의 각도. 한 점이 무한히 멀면 그쪽으로 가는 선의 각도다. 둘 다 무한히 멀거나 같은 점이면 선이 하나로 정해지지 않아
 * 수평(0)으로 둔다. 무한히 먼 소실점에서 CSP가 눈높이를 어떻게 정하는지는 확인하지 않았다.
 */
function eyeLevelAngle(from: EyeLevelPoint, to: EyeLevelPoint): number {
  if (from.parallelAngle !== null && to.parallelAngle !== null) return 0;
  const angle = (from.parallelAngle ?? to.parallelAngle ?? (Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI) % 360;
  return angle < 0 ? angle + 360 : angle;
}

function perspectiveRuler(base: ClipRulerBase, row: RulerRow, vanishRows: readonly RulerRow[], { offsetX, offsetY }: ClipRulerTarget): ClipPerspectiveRuler {
  const flag = row.number("Flag");
  const hasFlag = (bit: number): boolean => (flag & bit) !== 0;
  const vanishingPoints = vanishRows.map((vanish): ClipVanishingPoint => {
    const vanishFlag = vanish.number("Flag", DEFAULT_VANISH_FLAG);
    return {
      x: vanish.number("VanishPointX") + offsetX,
      y: vanish.number("VanishPointY") + offsetY,
      parallelAngle: (vanishFlag & VANISH_FLAG.parallel) === 0 ? null : vanish.number("ParallelAngle"),
      snaps: (vanishFlag & VANISH_FLAG.snap) !== 0,
    };
  });
  const stored = row.number("PerspectiveType");
  const pointType = stored === 1 || stored === 2 || stored === 3 ? stored : vanishingPoints.length === 1 ? 1 : vanishingPoints.length === 2 ? 2 : 3;
  const [first, second] = vanishingPoints;
  const handle = { x: row.number("EyeLevelHandleX") + offsetX, y: row.number("EyeLevelHandleY") + offsetY, parallelAngle: null };
  return {
    ...base,
    kind: "perspective",
    snaps: hasFlag(PERSPECTIVE_FLAG.snap),
    pointType,
    vanishingPoints,
    eyeLevelAngle: first === undefined ? 0 : eyeLevelAngle(first, pointType === 1 || second === undefined ? handle : second),
    isEyeLevelFixed: hasFlag(PERSPECTIVE_FLAG.fixedEyeLevel),
    snapsAlongEyeLevel: hasFlag(PERSPECTIVE_FLAG.alongEyeLevel),
    snapsAcrossEyeLevel: hasFlag(PERSPECTIVE_FLAG.acrossEyeLevel),
    isDistorted: row.number("Distortion") !== 0 && Math.abs(row.number("DistortionWeight")) > LEAST_DISTORTION,
  };
}

/** 표마다 읽는 열. */
const COLUMNS: Readonly<Record<RulerTable, readonly string[]>> = {
  RulerParallel: ["Snap", "Rotate"],
  RulerCurveParallel: ["Snap"],
  RulerMultiCurve: ["Snap"],
  RulerEmit: ["Snap", "CenterX", "CenterY"],
  RulerCurveEmit: ["Snap"],
  RulerConcentricCircle: ["Snap", "CenterX", "CenterY", "RadiusX", "RadiusY", "Rotate"],
  RulerGuide: ["Snap", "CenterX", "CenterY", "IsHorz"],
  RulerPerspective: ["Flag", "PerspectiveType", "FirstVanishIndex", "EyeLevelHandleX", "EyeLevelHandleY", "Distortion", "DistortionWeight"],
  RulerSymmetry: ["Snap", "CenterX", "CenterY", "Rotate", "LineNumber", "LineSymmetry"],
};
const VANISH_TABLE = "RulerVanishPoint";
const VANISH_COLUMNS = ["Flag", "VanishPointX", "VanishPointY", "ParallelAngle"];

/** 레이어들의 특수 자를 레이어와 종류의 차례대로 읽는다. 자를 지닌 레이어가 없으면 묻지 않는다. */
export async function readClipRulers(ctx: ClipReaderContext, canvasId: number, targets: readonly ClipRulerTarget[], workBudget?: ClipRulerTraversalBudget): Promise<readonly ClipRuler[]> {
  const holders = targets.filter(({ manager }) => manager !== 0);
  if (holders.length === 0) return [];
  let remaining = CLIP_RULER_MAX_ROWS;
  let warned = false;
  const consume = (): boolean => {
    if (remaining > 0 && (workBudget === undefined || workBudget.remaining > 0)) {
      remaining--;
      if (workBudget !== undefined) workBudget.remaining--;
      return true;
    }
    if (!warned) ctx.warnings.add("resource", "clip-ruler-traversal-exceeded", "자와 소실점의 전체 읽기 한도를 넘어 일부 자를 가져오지 않았다");
    warned = true;
    return false;
  };
  // 공유 예산이 이미 끝났으면 표를 읽지도 않는다.
  if (workBudget !== undefined && workBudget.remaining <= 0) { consume(); return []; }
  const managers = await readRulerTable(ctx, "SpecialRulerManager", RULER_TABLES.map(({ head }) => head), canvasId);
  const tables = new Map<string, ReadonlyMap<number, RulerRow>>();
  const tableOf = async (table: string, columns: readonly string[]): Promise<ReadonlyMap<number, RulerRow>> => {
    const rows = tables.get(table) ?? await readRulerTable(ctx, table, columns, canvasId);
    tables.set(table, rows);
    return rows;
  };

  const rulers: ClipRuler[] = [];
  for (const target of holders) {
    if (warned) break;
    const manager = managers.get(target.manager);
    if (manager === undefined) {
      ctx.warnings.add("semantic", "clip-ruler-chain-broken", `레이어가 없는 자 관리자 ${target.manager}를 가리켜 자를 읽지 않았다`);
      continue;
    }
    for (const { head, table } of RULER_TABLES) {
      if (warned) break;
      const first = manager.number(head);
      if (first === 0) continue;
      for (const row of followRulers(ctx, table, await tableOf(table, COLUMNS[table]), first, consume)) {
        const base: ClipRulerBase = {
          layerIndex: target.index,
          snaps: row.number("Snap") !== 0,
          isShown: (target.visibility & RULER_SHOWN_BIT) !== 0,
          range: RANGES[target.range ?? -1] ?? null,
        };
        const center = { x: row.number("CenterX") + target.offsetX, y: row.number("CenterY") + target.offsetY };
        const angle = row.number("Rotate");
        switch (table) {
          case "RulerParallel":
            rulers.push({ ...base, kind: "parallel", angle });
            break;
          case "RulerEmit":
            rulers.push({ ...base, kind: "radial", ...center });
            break;
          case "RulerConcentricCircle":
            rulers.push({ ...base, kind: "concentric", ...center, radiusX: row.number("RadiusX"), radiusY: row.number("RadiusY"), angle });
            break;
          case "RulerSymmetry":
            rulers.push({ ...base, kind: "symmetry", ...center, angle, lineCount: row.number("LineNumber"), isMirrored: row.number("LineSymmetry") !== 0 });
            break;
          case "RulerGuide":
            rulers.push({ ...base, kind: "guide", ...center, isHorizontal: row.number("IsHorz") !== 0 });
            break;
          case "RulerPerspective": {
            const vanishRows = followRulers(ctx, VANISH_TABLE, await tableOf(VANISH_TABLE, VANISH_COLUMNS), row.number("FirstVanishIndex"), consume);
            rulers.push(perspectiveRuler(base, row, vanishRows, target));
            break;
          }
          default:
            rulers.push({ ...base, kind: "curve" });
        }
      }
    }
  }
  return rulers;
}
