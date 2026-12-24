/** `.clip`의 특수 자: 종류마다의 값, 레이어 이동량, 눈높이의 각도, 끊긴 목록. */
import { describe, expect, it, vi } from "vitest";

import { importSpec } from "../../../../tests/corpus/formats/chunked-sqlite-document-test-kit";
import { rulerDocument, type FixtureRulerLayer, type FixtureRulerRow } from "../../../../tests/corpus/formats/chunked-sqlite-ruler-fixtures";
import { openNodeSqlite } from "../../../../tests/corpus/formats/node-sqlite-clip-reader";
import { CLIP_RULER_MAX_ROWS, readClipRulers, type ClipPerspectiveRuler, type ClipRuler } from "../chunked-sqlite-rulers";

type Tables = Readonly<Record<string, readonly FixtureRulerRow[]>>;

async function read(layers: readonly FixtureRulerLayer[], tables: Tables): Promise<{ readonly rulers: readonly ClipRuler[]; readonly codes: readonly string[] }> {
  const { rulers, warnings } = await importSpec(rulerDocument(layers, tables), { specialRulers: true });
  return { rulers: rulers!, codes: warnings.map(({ code }) => code).filter((code) => code.startsWith("clip-ruler")) };
}

const manager = (heads: FixtureRulerRow): FixtureRulerRow => ({ MainId: 1, ...heads });
/** 자 하나를 지닌 레이어. */
const HOLDER: FixtureRulerLayer = { manager: 1, range: 0, visibility: 5 };
const BASE = { layerIndex: 0, snaps: true, isShown: true, range: "canvas" } as const;

describe("readClipRulers", () => {
  it("종류마다 자리와 각도를 읽고, 자리에는 레이어의 이동량을 더한다", async () => {
    const { rulers, codes } = await read([{ ...HOLDER, offset: [100, -20] }], {
      SpecialRulerManager: [manager({ FirstParallel: 1, FirstEmit: 1, FirstConcentricCircle: 1, FirstSymmetry: 1, FirstGuide: 1, FirstCurveParallel: 1, FirstMultiCurve: 1, FirstCurveEmit: 1 })],
      RulerParallel: [{ MainId: 1, NextIndex: 0, Snap: 1, Rotate: 30, CenterX: 0.5, CenterY: -0.5 }],
      RulerEmit: [{ MainId: 1, NextIndex: 0, Snap: 1, CenterX: 5, CenterY: 6 }],
      RulerConcentricCircle: [{ MainId: 1, NextIndex: 0, Snap: 1, CenterX: 7, CenterY: 8, RadiusX: 20, RadiusY: 10, Rotate: 45 }],
      RulerSymmetry: [{ MainId: 1, NextIndex: 0, Snap: 1, CenterX: 9, CenterY: 10, Rotate: 90, LineNumber: 6, LineSymmetry: 1 }],
      RulerGuide: [{ MainId: 1, NextIndex: 0, Snap: 1, CenterX: 11, CenterY: 12, IsHorz: 1 }],
      RulerCurveParallel: [{ MainId: 1, NextIndex: 0, Snap: 1 }],
      RulerMultiCurve: [{ MainId: 1, NextIndex: 0, Snap: 1 }],
      RulerCurveEmit: [{ MainId: 1, NextIndex: 0, Snap: 1 }],
    });
    expect(rulers).toEqual([
      { ...BASE, kind: "parallel", angle: 30 },
      { ...BASE, kind: "curve" },
      { ...BASE, kind: "curve" },
      { ...BASE, kind: "radial", x: 105, y: -14 },
      { ...BASE, kind: "curve" },
      { ...BASE, kind: "concentric", x: 107, y: -12, radiusX: 20, radiusY: 10, angle: 45 },
      { ...BASE, kind: "guide", x: 111, y: -8, isHorizontal: true },
      { ...BASE, kind: "symmetry", x: 109, y: -10, angle: 90, lineCount: 6, isMirrored: true },
    ]);
    expect(codes).toEqual([]);
  });

  it("레이어의 차례대로 읽고, 스냅과 자 보이기와 범위를 레이어마다 싣는다", async () => {
    const heads = [{ MainId: 1, FirstEmit: 3 }, { MainId: 2, FirstEmit: 1 }, { MainId: 3, FirstEmit: 4 }, { MainId: 4, FirstEmit: 5 }, { MainId: 5, FirstEmit: 6 }];
    const emits = [[3, 2, 1, 30], [2, 0, 0, 20], [1, 0, 1, 10], [4, 0, 1, 40], [5, 0, 1, 50], [6, 0, 1, 60]].map(([MainId, NextIndex, Snap, CenterX]) => ({ MainId: MainId!, NextIndex: NextIndex!, Snap: Snap!, CenterX: CenterX!, CenterY: 0 }));
    const layers: readonly FixtureRulerLayer[] = [
      { manager: 1, range: 0, visibility: 5 },
      { manager: 0, range: 0, visibility: 5 },
      { manager: 2, range: 1, visibility: 1 },
      { manager: 3, range: 2, visibility: 7 },
      { manager: 4, range: 3, visibility: 4 },
      { manager: 5, range: 9, visibility: 2 },
    ];
    const { rulers } = await read(layers, { SpecialRulerManager: heads, RulerEmit: emits });
    const seen = rulers.map((ruler) => [ruler.kind === "radial" ? ruler.x : null, ruler.snaps, ruler.isShown, ruler.range]);
    expect(new Set(seen.map((row) => JSON.stringify(row)))).toEqual(new Set([
      [30, true, true, "canvas"], [20, false, true, "canvas"], [10, true, false, "folder"], [40, true, true, "layer"], [50, true, true, "frame"], [60, true, false, null],
    ].map((row) => JSON.stringify(row))));
    // 같은 레이어의 자는 이어진 차례다.
    const order = seen.map(([x]) => x);
    expect(order.indexOf(20) - order.indexOf(30)).toBe(1);
    const indexes = rulers.map(({ layerIndex }) => layerIndex);
    expect(indexes).toEqual([...indexes].sort((a, b) => a - b));
  });

  it("같은 레이어의 자는 종류의 차례로, 레이어끼리는 위에서 아래로 싣고, 쓰는 표만 한 번씩 읽는다", async () => {
    const asked: string[] = [];
    const heads = { FirstParallel: 1, FirstPerspective: 1 };
    const spec = rulerDocument([{ ...HOLDER, manager: 1 }, { ...HOLDER, manager: 2 }], {
      SpecialRulerManager: [{ MainId: 1, ...heads }, { MainId: 2, ...heads }],
      RulerParallel: [{ MainId: 1, NextIndex: 0, Snap: 1, Rotate: 0 }],
      RulerPerspective: [{ MainId: 1, NextIndex: 0, Flag: 16, PerspectiveType: 1, FirstVanishIndex: 1 }],
      RulerVanishPoint: [{ MainId: 1, NextIndex: 0, VanishPointX: 0, VanishPointY: 0 }],
      RulerEmit: [{ MainId: 1, NextIndex: 0, Snap: 1, CenterX: 0, CenterY: 0 }],
    });
    const { rulers } = await importSpec(spec, {
      specialRulers: true,
      openSqlite: async (bytes, context) => {
        const db = await openNodeSqlite(bytes, context);
        const select: typeof db.select = (request) => {
          if (request.table.includes("Ruler")) asked.push(request.table);
          return db.select(request);
        };
        return { tableColumns: (table) => db.tableColumns(table), select, close: () => db.close() };
      },
    });
    expect(rulers!.map(({ layerIndex, kind }) => [layerIndex, kind])).toEqual([[0, "parallel"], [0, "perspective"], [1, "parallel"], [1, "perspective"]]);
    expect(asked).toEqual(["SpecialRulerManager", "RulerParallel", "RulerPerspective", "RulerVanishPoint"]);
  });

  describe("원근 자", () => {
    const vanish = (id: number, next: number, x: number, y: number, extra: FixtureRulerRow = {}): FixtureRulerRow => ({ MainId: id, NextIndex: next, Flag: 0x10, VanishPointX: x, VanishPointY: y, ParallelAngle: 0, ...extra });
    async function perspective(row: FixtureRulerRow, points: readonly FixtureRulerRow[], layer: Partial<FixtureRulerLayer> = {}): Promise<ClipPerspectiveRuler> {
      const { rulers, codes } = await read([{ ...HOLDER, ...layer }], {
        SpecialRulerManager: [manager({ FirstPerspective: 1 })],
        RulerPerspective: [{ MainId: 1, NextIndex: 0, Flag: 0x70, FirstVanishIndex: points.length === 0 ? 0 : 1, EyeLevelHandleX: 0, EyeLevelHandleY: 0, ...row }],
        RulerVanishPoint: points,
      });
      expect(codes).toEqual([]);
      const [ruler] = rulers;
      if (ruler?.kind !== "perspective") throw new Error("원근 자가 아니다");
      return ruler;
    }

    it("소실점에 이동량을 더하고, 2점과 3점 투시의 눈높이는 앞의 두 소실점을 잇는다", async () => {
      const ruler = await perspective({ PerspectiveType: 3 }, [vanish(1, 2, 0, 100), vanish(2, 3, 100, 200), vanish(3, 0, 50, -900)], { offset: [10, 20] });
      expect(ruler).toEqual({
        ...BASE, kind: "perspective", pointType: 3, eyeLevelAngle: 45, isEyeLevelFixed: false, snapsAlongEyeLevel: true, snapsAcrossEyeLevel: true, isDistorted: false,
        vanishingPoints: [{ x: 10, y: 120, parallelAngle: null, snaps: true }, { x: 110, y: 220, parallelAngle: null, snaps: true }, { x: 60, y: -880, parallelAngle: null, snaps: true }],
      });
      // 각도는 0에서 360 사이다.
      expect((await perspective({ PerspectiveType: 2 }, [vanish(1, 2, 0, 0), vanish(2, 0, 10, -10)])).eyeLevelAngle).toBeCloseTo(315, 10);
    });

    it("1점 투시의 눈높이는 소실점과 손잡이를 잇는다", async () => {
      expect((await perspective({ PerspectiveType: 1, EyeLevelHandleX: 100, EyeLevelHandleY: 100 }, [vanish(1, 0, 0, 0)], { offset: [30, -10] })).eyeLevelAngle).toBeCloseTo(45, 10);
      const handle = { EyeLevelHandleX: 100, EyeLevelHandleY: 0 };
      expect((await perspective({ PerspectiveType: 1, ...handle }, [vanish(1, 0, 100, -50)], { offset: [7, 7] })).eyeLevelAngle).toBeCloseTo(90, 10);
      // 1점이라고 적혀 있으면 소실점이 더 있어도 손잡이를 쓰고, 하나뿐이면 종류와 상관없이 손잡이를 쓴다.
      expect((await perspective({ PerspectiveType: 1, ...handle }, [vanish(1, 2, 0, 0), vanish(2, 0, 0, 50)])).eyeLevelAngle).toBe(0);
      expect((await perspective({ PerspectiveType: 2, ...handle }, [vanish(1, 0, 0, 0)])).eyeLevelAngle).toBe(0);
      expect((await perspective({ PerspectiveType: 1, ...handle }, [vanish(1, 0, 100, 0)])).eyeLevelAngle).toBe(0);
    });

    it("무한히 먼 소실점이 있으면 눈높이는 그 각도이고, 적힌 자리는 보지 않는다", async () => {
      const far = (id: number, next: number, ParallelAngle: number, x = 0, y = 0): FixtureRulerRow => vanish(id, next, x, y, { Flag: 0x11, ParallelAngle });
      const eyeLevel = async (row: FixtureRulerRow, points: readonly FixtureRulerRow[]): Promise<number> => (await perspective(row, points)).eyeLevelAngle;
      for (const PerspectiveType of [2, 3]) {
        expect(await eyeLevel({ PerspectiveType }, [vanish(1, 2, 500, 400), far(2, 0, 0)])).toBe(0);
        expect(await eyeLevel({ PerspectiveType }, [vanish(1, 2, 500, 400), far(2, 0, 12.5, 700, 900)])).toBe(12.5);
        expect(await eyeLevel({ PerspectiveType }, [far(1, 2, 12.5, 700, 900), vanish(2, 0, 500, 400)])).toBe(12.5);
      }
      // 손잡이를 쓰는 투시도 같다.
      const handle = { EyeLevelHandleX: 100, EyeLevelHandleY: 300 };
      expect(await eyeLevel({ PerspectiveType: 1, ...handle }, [far(1, 0, 30)])).toBe(30);
      expect(await eyeLevel({ PerspectiveType: 2, ...handle }, [far(1, 0, 30)])).toBe(30);
      // 0에서 360 사이로 적는다.
      expect(await eyeLevel({ PerspectiveType: 2 }, [vanish(1, 2, 500, 400), far(2, 0, -90)])).toBe(270);
      expect(await eyeLevel({ PerspectiveType: 2 }, [vanish(1, 2, 500, 400), far(2, 0, 725)])).toBe(5);
    });

    it("눈높이의 선이 하나로 정해지지 않으면 수평이다", async () => {
      const far = (id: number, next: number, ParallelAngle: number): FixtureRulerRow => vanish(id, next, id * 100, id * id * 100, { Flag: 0x11, ParallelAngle });
      expect((await perspective({ PerspectiveType: 2 }, [far(1, 2, 30), far(2, 0, 150)])).eyeLevelAngle).toBe(0);
      expect((await perspective({ PerspectiveType: 3 }, [far(1, 2, 90), far(2, 3, 0), vanish(3, 0, 500, 400)])).eyeLevelAngle).toBe(0);
      expect((await perspective({ PerspectiveType: 2 }, [vanish(1, 2, 500, 400), vanish(2, 0, 500, 400)])).eyeLevelAngle).toBe(0);
    });

    it("비트마다 뜻이 다르다", async () => {
      const flags = async (Flag: number): Promise<readonly boolean[]> => {
        const { snaps, isEyeLevelFixed, snapsAlongEyeLevel, snapsAcrossEyeLevel } = await perspective({ PerspectiveType: 1, Flag }, [vanish(1, 0, 0, 0)]);
        return [snaps, isEyeLevelFixed, snapsAlongEyeLevel, snapsAcrossEyeLevel];
      };
      expect(await flags(0x1)).toEqual([false, true, false, false]);
      expect(await flags(0x10)).toEqual([true, false, false, false]);
      expect(await flags(0x20)).toEqual([false, false, true, false]);
      expect(await flags(0x40)).toEqual([false, false, false, true]);
      expect(await flags(0x10f8e)).toEqual([false, false, false, false]);
    });

    it("무한히 먼 소실점은 각도를 싣고, 비어 있는 비트 칸은 붙는 소실점이다", async () => {
      const { vanishingPoints } = await perspective({ PerspectiveType: 3 }, [vanish(1, 2, 1, 2, { Flag: 0x11, ParallelAngle: 270 }), vanish(2, 3, 3, 4, { Flag: 0x60 }), vanish(3, 0, 5, 6, { Flag: null, ParallelAngle: 33 })]);
      expect(vanishingPoints).toEqual([{ x: 1, y: 2, parallelAngle: 270, snaps: true }, { x: 3, y: 4, parallelAngle: null, snaps: false }, { x: 5, y: 6, parallelAngle: null, snaps: true }]);
    });

    it("종류가 비었거나 모르는 값이면 소실점의 수로 정한다", async () => {
      const types: number[] = [];
      for (const [stored, count] of [[null, 1], [0, 2], [7, 3], [null, 0], [2, 3]] as const) {
        const points = Array.from({ length: count }, (_value, index) => vanish(index + 1, index + 1 < count ? index + 2 : 0, index, 0));
        types.push((await perspective({ PerspectiveType: stored }, points)).pointType);
      }
      expect(types).toEqual([1, 2, 3, 3, 2]);
      expect((await perspective({ PerspectiveType: 1 }, [])).eyeLevelAngle).toBe(0);
    });

    it("왜곡은 켜져 있고 세기가 있을 때만 건다", async () => {
      const distorted = async (Distortion: number | null, DistortionWeight: number | null): Promise<boolean> => (await perspective({ PerspectiveType: 1, Distortion, DistortionWeight }, [vanish(1, 0, 0, 0)])).isDistorted;
      expect([await distorted(1, 50), await distorted(1, -50), await distorted(1, 0.5), await distorted(0, 50), await distorted(1, 1e-9), await distorted(1, 0), await distorted(null, null)]).toEqual([true, true, true, false, false, false, false]);
    });
  });

  it("없는 행을 가리키거나 되돌아오는 목록은 거기서 멈추고 알린다", async () => {
    const emit = (MainId: number, NextIndex: number): FixtureRulerRow => ({ MainId, NextIndex, Snap: 1, CenterX: MainId, CenterY: 0 });
    const run = (rows: readonly FixtureRulerRow[]) => read([HOLDER], { SpecialRulerManager: [manager({ FirstEmit: 1 })], RulerEmit: rows });
    expect(await run([emit(1, 2), emit(2, 9)])).toMatchObject({ rulers: [{ x: 1 }, { x: 2 }], codes: ["clip-ruler-chain-broken"] });
    expect(await run([emit(1, 2), emit(2, 1)])).toMatchObject({ rulers: [{ x: 1 }, { x: 2 }], codes: ["clip-ruler-chain-broken"] });
    expect(await run([emit(2, 0)])).toEqual({ rulers: [], codes: ["clip-ruler-chain-broken"] });
    expect(await read([{ ...HOLDER, manager: 5 }], { SpecialRulerManager: [manager({ FirstEmit: 1 })], RulerEmit: [emit(1, 0)] })).toEqual({ rulers: [], codes: ["clip-ruler-chain-broken"] });
  });

  it("표가 없거나 다른 캔버스의 행뿐이면 자가 없다", async () => {
    expect(await read([HOLDER], {})).toEqual({ rulers: [], codes: ["clip-ruler-chain-broken"] });
    const row = { MainId: 1, NextIndex: 0, Snap: 1, CenterX: 1, CenterY: 1 };
    const other = await read([HOLDER], { SpecialRulerManager: [{ ...manager({ FirstEmit: 1 }), CanvasId: 2 }, manager({ FirstEmit: 1 })], RulerEmit: [{ ...row, CanvasId: 2, CenterX: 99 }, row, { ...row, CenterX: 77 }] });
    expect(other).toMatchObject({ rulers: [{ kind: "radial", x: 1 }], codes: [] });
    // 수가 아닌 칸은 비어 있는 것과 같다.
    expect(await read([HOLDER], { SpecialRulerManager: [manager({ FirstEmit: 1 })], RulerEmit: [{ MainId: 1, NextIndex: "x", Snap: null, CenterX: "가", CenterY: null }] })).toMatchObject({ rulers: [{ x: 0, y: 0, snaps: false }], codes: [] });
  });

  it("행이 한도를 넘으면 앞의 것만 읽고 알린다", async () => {
    const run = (count: number) => read([HOLDER], {
      SpecialRulerManager: [manager({ FirstEmit: 1 })],
      RulerEmit: Array.from({ length: count }, (_value, index) => ({ MainId: index + 1, NextIndex: index < count - 1 ? index + 2 : 0, Snap: 1, CenterX: 0, CenterY: 0 })),
    });
    const over = await run(CLIP_RULER_MAX_ROWS + 1);
    expect(over.rulers).toHaveLength(CLIP_RULER_MAX_ROWS);
    expect(over.codes).toEqual(["clip-ruler-rows-exceeded", "clip-ruler-chain-broken"]);
    const full = await run(CLIP_RULER_MAX_ROWS);
    expect(full.rulers).toHaveLength(CLIP_RULER_MAX_ROWS);
    expect(full.codes).toEqual([]);
  });

  it("공유 관리자와 소실점 목록의 반복 참조도 전체 읽기 한도를 넘지 않는다", async () => {
    const chain = Array.from({ length: 100 }, (_, i) => ({ MainId: i + 1, NextIndex: i === 99 ? 0 : i + 2, Flag: 16, VanishPointX: i, VanishPointY: i }));
    const spec = rulerDocument(Array.from({ length: 100 }, () => HOLDER), {
      SpecialRulerManager: [manager({ FirstPerspective: 1 })],
      RulerPerspective: [{ MainId: 1, Flag: 16, PerspectiveType: 3, FirstVanishIndex: 1 }],
      RulerVanishPoint: chain,
    });
    const result = await importSpec(spec, { specialRulers: true });
    const rulers = result.rulers ?? [];
    expect(rulers.length + rulers.reduce((n, ruler) => n + (ruler.kind === "perspective" ? ruler.vanishingPoints.length : 0), 0)).toBeLessThanOrEqual(CLIP_RULER_MAX_ROWS);
    expect(result.warnings).toEqual(expect.arrayContaining([expect.objectContaining({ code: "clip-ruler-traversal-exceeded" })]));
    expect(result.layers).toHaveLength(100);
    const budget = { remaining: 103 };
    const first = await importSpec(spec, { specialRulers: true, rulerTraversalBudget: budget });
    expect(first.rulers?.length).toBeLessThanOrEqual(2);
    expect(budget.remaining).toBe(0);
    const next = await importSpec(spec, { specialRulers: true, rulerTraversalBudget: budget });
    expect(next.rulers).toEqual([]);
    expect(next.layers).toHaveLength(100);
    expect(next.warnings).toEqual(expect.arrayContaining([expect.objectContaining({ code: "clip-ruler-traversal-exceeded" })]));
  });

  it("자의 열이 없는 옛 문서에는 자가 없다", async () => {
    const { afterBuild: _afterBuild, ...plain } = rulerDocument([HOLDER], {});
    const { rulers, warnings } = await importSpec(plain, { specialRulers: true });
    expect([rulers, warnings.filter(({ code }) => code.startsWith("clip-ruler"))]).toEqual([[], []]);
  });

  it("청하지 않으면 읽지 않고, 자를 지닌 레이어가 없으면 표를 묻지 않는다", async () => {
    expect((await importSpec(rulerDocument([HOLDER], {}))).rulers).toBeNull();
    const db = { tableColumns: vi.fn(), select: vi.fn(), close: vi.fn() };
    expect(await readClipRulers({ db } as never, 1, [{ index: 0, manager: 0, range: null, visibility: 1, offsetX: 0, offsetY: 0 }])).toEqual([]);
    expect(db.tableColumns).not.toHaveBeenCalled();
  });
});
