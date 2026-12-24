/** 특수 자를 페이지의 자로: 원근자에 놓을 소실점, 나머지 자, 옮기지 않는 자, 저장 형식. */
import { describe, expect, it } from "vitest";

import type { ClipConcentricRuler, ClipPerspectiveRuler, ClipRuler, ClipVanishingPoint } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-rulers";
import { parseStudioDrawingAssistDocument } from "../brush/studio-drawing-assist-document";
import { movePerspectiveEyeLevel, moveVanishingPointWithEyeLevel, resolvePerspectiveRay } from "../studio-perspective-guide";
import { STUDIO_ADVANCED_RULER_MAX_COUNT } from "./advanced-ruler-document";
import { snapStudioAdvancedRulerStrokePoint } from "./advanced-ruler-snap";
import { clipDocument, clipIds, clipLayer } from "./clip-convert-test-kit";
import { CLIP_RULER_SKIP_REASON, convertClipRulers, type StudioClipRulers } from "./clip-ruler-convert";

/** 시험 원고는 1000x800이고, 페이지의 폭 500에 맞춰 반으로 줄인다. */
const CANVAS_WIDTH = 500;
const BASE = { layerIndex: 0, snaps: true, isShown: true, range: "canvas" } as const;

const vanish = (x: number, y: number, extra: Partial<ClipVanishingPoint> = {}): ClipVanishingPoint => ({ x, y, parallelAngle: null, snaps: true, ...extra });
const perspective = (vanishingPoints: readonly ClipVanishingPoint[], extra: Partial<ClipPerspectiveRuler> = {}): ClipPerspectiveRuler => ({
  ...BASE, kind: "perspective", pointType: 3, vanishingPoints, eyeLevelAngle: 0, isEyeLevelFixed: false, snapsAlongEyeLevel: false, snapsAcrossEyeLevel: false, isDistorted: false, ...extra,
});
const concentric = (extra: Partial<ClipConcentricRuler> = {}): ClipConcentricRuler => ({ ...BASE, kind: "concentric", x: 300, y: 200, radiusX: 10, radiusY: 10, angle: 0, ...extra });

function convert(rulers: readonly ClipRuler[] | null, names: readonly string[] = ["자 레이어", "둘째", "셋째"], hidden: readonly number[] = []): StudioClipRulers {
  const layers = names.map((name, index) => clipLayer({ index, kind: "raster", name, effectiveVisible: !hidden.includes(index) }));
  return convertClipRulers({ ...clipDocument(layers), rulers }, { canvasWidth: CANVAS_WIDTH, createId: clipIds() });
}
const pointsOf = ({ drawingAssist }: StudioClipRulers) => drawingAssist?.perspective.points.map(({ x, y }) => [x, y]);
const reasonsOf = ({ skipped }: StudioClipRulers) => skipped.map(({ layerName, reason }) => [layerName, reason]);

describe("convertClipRulers", () => {
  it("범위를 벗어난 자를 원점이나 한계 좌표로 바꿔 넣지 않고 경고한다", () => {
    const result = convert([{ ...BASE, kind: "radial", x: 1e300, y: 0 }, { ...BASE, kind: "parallel", angle: NaN }, { ...BASE, kind: "radial", x: 10, y: 20 }]);
    expect(result.drawingAssist?.advanced.rulers).toHaveLength(1);
    expect(result.skipped).toHaveLength(2);
    expect(result.skipped.every(({ reason }) => reason === CLIP_RULER_SKIP_REASON.invalid)).toBe(true);
  });

  it("자가 없거나 옮길 자가 없으면 페이지에 아무것도 두지 않는다", () => {
    expect(convert(null)).toEqual({ drawingAssist: null, skipped: [] });
    expect(convert([])).toEqual({ drawingAssist: null, skipped: [] });
    expect(convert([perspective([])])).toEqual({ drawingAssist: null, skipped: [] });
    expect(convert([{ ...BASE, kind: "guide", x: 1, y: 2, isHorizontal: true }]).drawingAssist).toBeNull();
  });

  it("평행선·방사선·동심원 자를 페이지의 크기에 맞춰 꺼 둔 채로 옮긴다", () => {
    const { drawingAssist, skipped } = convert([
      { ...BASE, kind: "parallel", angle: 210 },
      { ...BASE, kind: "radial", x: 100.02, y: -40, layerIndex: 1 },
      concentric({ layerIndex: 2, radiusY: 9.999 }),
    ]);
    const base = { enabled: true, visible: false, scope: { kind: "page", groupId: null } };
    expect(drawingAssist).toMatchObject({
      perspective: { active: false, points: [], eyeLevelY: null, lockHorizon: false },
      isometric: { active: false },
      advanced: { activeSnapRulerId: null, selectedRulerId: null },
    });
    expect(drawingAssist!.advanced.rulers).toEqual([
      { ...base, id: "id-1", name: "자 레이어", type: "parallel", angleDeg: 30, originX: 250, originY: 200, guideSpacing: 96 },
      { ...base, id: "id-2", name: "둘째", type: "radial", centerX: 50.01, centerY: -20 },
      { ...base, id: "id-3", name: "셋째", type: "concentric", centerX: 150, centerY: 100, guideSpacing: 96 },
    ]);
    expect(skipped).toEqual([]);
  });

  it("반지름이 모두 0인 동심원도 원으로 본다", () => {
    expect(convert([concentric({ radiusX: 0, radiusY: 0 })])).toMatchObject({ drawingAssist: { advanced: { rulers: [{ type: "concentric" }] } }, skipped: [] });
  });

  describe("타원인 동심원 자", () => {
    const ellipseOf = (extra: Partial<ClipConcentricRuler>) => {
      const ruler = convert([concentric(extra)]).drawingAssist!.advanced.rulers[0];
      return ruler?.type === "concentric" ? ruler.ellipse : null;
    };

    it("긴 반지름에 대한 짧은 반지름의 비율과 긴 축의 각도로 옮긴다", () => {
      // CSP 샘플의 자다. 첫째 반지름의 축이 90도이고 둘째가 더 길어, 긴 축은 가로다.
      const { drawingAssist, skipped } = convert([concentric({ x: 2831.66, y: 3296.26, radiusX: 1347.3, radiusY: 3387.68, angle: 90 })]);
      expect(drawingAssist!.advanced.rulers).toMatchObject([{ type: "concentric", centerX: 1415.83, centerY: 1648.13, guideSpacing: 96, visible: false, ellipse: { ratio: 0.3977, angleDeg: 0 } }]);
      expect(skipped).toEqual([]);
      expect(ellipseOf({ radiusX: 20, radiusY: 10, angle: 30 })).toEqual({ ratio: 0.5, angleDeg: 30 });
      expect(ellipseOf({ radiusX: 10, radiusY: 20, angle: 30 })).toEqual({ ratio: 0.5, angleDeg: 120 });
      expect(ellipseOf({ radiusX: 10, radiusY: 20, angle: 100 })).toEqual({ ratio: 0.5, angleDeg: 10 });
      expect(ellipseOf({ radiusX: 20, radiusY: 10, angle: 359.999 })).toEqual({ ratio: 0.5, angleDeg: 0 });
    });

    it("반지름의 차이가 1000분의 1 안이면 원이고, 넘으면 타원이다", () => {
      expect(ellipseOf({ radiusX: 10, radiusY: 10.01 })).toBeUndefined();
      expect(ellipseOf({ radiusX: 10, radiusY: 10.02 })).toEqual({ ratio: 0.998, angleDeg: 90 });
      expect(ellipseOf({ radiusX: 10, radiusY: 0 })).toEqual({ ratio: 0.01, angleDeg: 0 });
    });

    it("각도가 수가 아닌 타원은 가져오지 않고 알린다. 원에는 각도가 뜻이 없다", () => {
      expect(reasonsOf(convert([concentric({ radiusX: 20, angle: Number.NaN })]))).toEqual([["자 레이어", CLIP_RULER_SKIP_REASON.invalid]]);
      expect(convert([concentric({ angle: Number.NaN })])).toMatchObject({ drawingAssist: { advanced: { rulers: [{ type: "concentric" }] } }, skipped: [] });
    });

    it("옮긴 자를 켜고 그으면 획이 CSP의 타원을 페이지 크기로 줄인 선을 따른다", () => {
      const source = concentric({ x: 640, y: 210, radiusX: 90, radiusY: 260, angle: 25 });
      const ruler = convert([source]).drawingAssist!.advanced.rulers[0]!;
      /** CSP의 자와 중심과 모양이 같고 `size`배인 타원 위의 점을 페이지의 절반 크기로 줄인 자리. */
      const onPage = (size: number, turn: number) => {
        const [axis, around] = [(source.angle * Math.PI) / 180, turn * 2 * Math.PI];
        const [along, across] = [source.radiusX * size * Math.cos(around), source.radiusY * size * Math.sin(around)];
        return { x: (source.x + along * Math.cos(axis) - across * Math.sin(axis)) / 2, y: (source.y + along * Math.sin(axis) + across * Math.cos(axis)) / 2 };
      };
      for (const size of [0.4, 1, 3]) for (const turn of [0.1, 0.37, 0.5, 0.93]) {
        const target = onPage(size, turn);
        const { point } = snapStudioAdvancedRulerStrokePoint(null, ruler, onPage(size, 0.02), target)!;
        expect(Math.hypot(point.x - target.x, point.y - target.y)).toBeLessThan(0.05 * size);
      }
    });
  });

  it("평행선의 각도는 0도 이상 180도 미만이다", () => {
    const angles = [0, 90, 180, 359.999, 179.996, 180.004, -90, 12.34, 192.34].map((angle) => convert([{ ...BASE, kind: "parallel", angle }]).drawingAssist!.advanced.rulers[0]);
    expect(angles.map((ruler) => (ruler?.type === "parallel" ? ruler.angleDeg : null))).toEqual([0, 90, 0, 0, 0, 0, 90, 12.34, 12.34]);
  });

  describe("원근 자", () => {
    it("소실점 셋을 원근자로 옮기고, 남는 소실점은 고급 자로 옮긴다", () => {
      const result = convert([perspective([vanish(100, 200), vanish(900, 200), vanish(500, -4000), vanish(10, 20), vanish(0, 0, { parallelAngle: 45 })])]);
      expect(pointsOf(result)).toEqual([[50, 100], [450, 100], [250, -2000]]);
      expect(result.drawingAssist!.advanced.rulers).toMatchObject([
        { type: "radial", name: "자 레이어 소실점 1", centerX: 5, centerY: 10 },
        { type: "parallel", name: "자 레이어 소실점 2", angleDeg: 45 },
      ]);
      expect(new Set(result.drawingAssist!.perspective.points.map(({ id }) => id)).size).toBe(3);
    });

    it("획이 붙지 않는 소실점은 원근자에 놓지 않는다. 모두 붙지 않으면 놓는다", () => {
      const result = convert([perspective([vanish(100, 0, { snaps: false }), vanish(200, 0)])]);
      expect(pointsOf(result)).toEqual([[100, 0]]);
      expect(result.drawingAssist!.advanced.rulers).toMatchObject([{ type: "radial", centerX: 50 }]);
      expect(pointsOf(convert([perspective([vanish(100, 0, { snaps: false }), vanish(200, 0, { snaps: false })])]))).toEqual([[50, 0], [100, 0]]);
    });

    it("눈높이와 나란하거나 수직인 방향은 그쪽으로 아주 먼 소실점이 된다", () => {
      const both = { snapsAlongEyeLevel: true, snapsAcrossEyeLevel: true } as const;
      // 1점 투시는 두 방향, 2점 투시는 수직 방향만, 3점 투시는 없다.
      expect(pointsOf(convert([perspective([vanish(500, 400)], { pointType: 1, ...both })]))).toEqual([[250, 200], [250, 9_000_200], [9_000_250, 200]]);
      expect(pointsOf(convert([perspective([vanish(500, 400), vanish(0, 400)], { pointType: 2, ...both })]))).toEqual([[250, 200], [0, 200], [250, 9_000_200]]);
      expect(pointsOf(convert([perspective([vanish(500, 400)], both)]))).toEqual([[250, 200]]);
      expect(pointsOf(convert([perspective([vanish(500, 400)], { pointType: 1, snapsAlongEyeLevel: true })]))).toEqual([[250, 200], [9_000_250, 200]]);
    });

    it("원근자에 자리가 없는 방향은 평행선 자로 옮긴다", () => {
      const both = { snapsAlongEyeLevel: true, snapsAcrossEyeLevel: true } as const;
      const anglesOf = ({ drawingAssist }: StudioClipRulers) => drawingAssist!.advanced.rulers.map((ruler) => [ruler.name, ruler.type === "parallel" ? ruler.angleDeg : null]);
      // 소실점이 둘이면 방향 하나, 셋이면 둘이 남는다.
      const two = convert([perspective([vanish(500, 400), vanish(0, 400)], { pointType: 1, ...both })]);
      expect(pointsOf(two)).toEqual([[250, 200], [0, 200], [250, 9_000_200]]);
      expect(anglesOf(two)).toEqual([["자 레이어 방향", 0]]);
      const three = convert([perspective([vanish(0, 0), vanish(2, 0), vanish(4, 0)], { pointType: 1, eyeLevelAngle: 10, ...both })]);
      expect(pointsOf(three)).toEqual([[0, 0], [1, 0], [2, 0]]);
      expect(anglesOf(three)).toEqual([["자 레이어 방향 1", 100], ["자 레이어 방향 2", 10]]);
      // 2점 투시에는 수직인 방향만 있다.
      expect(anglesOf(convert([perspective([vanish(0, 0), vanish(2, 0), vanish(4, 0)], { pointType: 2, ...both })]))).toEqual([["자 레이어 방향", 90]]);
      // 원근자로 고르지 않은 자는 소실점에 이어 방향도 모두 고급 자가 된다.
      const other = convert([perspective([vanish(500, 400)]), perspective([vanish(100, 0)], { layerIndex: 1, pointType: 1, eyeLevelAngle: 20, ...both })]);
      expect(anglesOf(other)).toEqual([["둘째 소실점", null], ["둘째 방향 1", 110], ["둘째 방향 2", 20]]);
      expect([two, three, other].flatMap(reasonsOf)).toEqual([]);
      // 소실점이 없는 자에는 눈높이가 없다.
      expect(convert([perspective([], { pointType: 1, ...both })])).toEqual({ drawingAssist: null, skipped: [] });
    });

    it("같은 방향은 원근자와 평행선 자를 통틀어 한 번만 옮긴다", () => {
      const both = { snapsAlongEyeLevel: true, snapsAcrossEyeLevel: true } as const;
      const namesOf = ({ drawingAssist }: StudioClipRulers) => drawingAssist!.advanced.rulers.map(({ name }) => name);
      // 소실점이 무한히 멀면 눈높이도 그 각도라, 눈높이와 나란한 방향이 소실점의 방향과 같다. 각도는 반올림하고 반 바퀴로 접어 견준다.
      const far = convert([perspective([vanish(0, 0, { parallelAngle: -109.996 })], { pointType: 1, eyeLevelAngle: 250.004, ...both })]);
      expect(pointsOf(far)).toEqual([-109.996, 340.004].map((angle) => {
        const radians = (angle * Math.PI) / 180;
        return [expect.closeTo(250 + Math.cos(radians) * 9_000_000, 1), expect.closeTo(200 + Math.sin(radians) * 9_000_000, 1)];
      }));
      expect(namesOf(far)).toEqual([]);
      // 겹친 방향이 내준 자리에는 다음 소실점이 온다.
      const crowded = convert([perspective([vanish(0, 0, { parallelAngle: 0 }), vanish(0, 0, { parallelAngle: 180 }), vanish(100, 200), vanish(300, 200)])]);
      expect(pointsOf(crowded)).toEqual([[9_000_250, 200], [50, 100], [150, 100]]);
      expect(namesOf(crowded)).toEqual([]);
      // 다른 원근 자의 방향도 이미 옮긴 것이면 다시 옮기지 않는다. 처음부터 평행선 자였던 것은 그대로 옮긴다.
      const level = (layerIndex: number, eyeLevelAngle = 0) => perspective([vanish(100 * layerIndex, 400)], { layerIndex, pointType: 1, eyeLevelAngle, ...both });
      const many = convert([level(0), level(1), level(2, 20), level(1, 20), { ...BASE, kind: "parallel", angle: 90, layerIndex: 2 }]);
      expect(pointsOf(many)).toEqual([[0, 200], [250, 9_000_200], [9_000_250, 200]]);
      expect(namesOf(many)).toEqual(["둘째 소실점 1", "셋째 소실점", "둘째 소실점 2", "셋째", "셋째 방향 1", "셋째 방향 2"]);
    });

    it("방향은 고급 자의 한도를 넘을 때만 빠지고, 그때는 알린다", () => {
      const lines = Array.from({ length: STUDIO_ADVANCED_RULER_MAX_COUNT - 1 }, (_value, index): ClipRuler => ({ ...BASE, kind: "parallel", angle: index }));
      const result = convert([...lines, perspective([vanish(0, 0), vanish(2, 0), vanish(4, 0)], { layerIndex: 1, pointType: 1, snapsAlongEyeLevel: true, snapsAcrossEyeLevel: true })]);
      expect(result.drawingAssist!.advanced.rulers.at(-1)).toMatchObject({ name: "둘째 방향 1", angleDeg: 90 });
      expect(reasonsOf(result)).toEqual([["둘째", CLIP_RULER_SKIP_REASON.crowded]]);
    });

    it("한도를 넘으면 방향이 먼저 빠지고, 뒤에 있는 소실점과 다른 자는 남는다", () => {
      const tilted = (layerIndex: number) => perspective([vanish(100 * layerIndex, 400)], { layerIndex, pointType: 1, eyeLevelAngle: 10 * layerIndex, snapsAlongEyeLevel: true, snapsAcrossEyeLevel: true });
      const others = Array.from({ length: STUDIO_ADVANCED_RULER_MAX_COUNT - 3 }, (_value, index): ClipRuler => ({ ...BASE, kind: "radial", x: index * 2, y: 0 }));
      const result = convert([tilted(0), tilted(1), tilted(2), ...others]);
      const kinds = result.drawingAssist!.advanced.rulers.map(({ type }) => type);
      expect(kinds).toEqual([...Array(STUDIO_ADVANCED_RULER_MAX_COUNT - 1).fill("radial"), "parallel"]);
      expect(reasonsOf(result)).toEqual([["둘째", CLIP_RULER_SKIP_REASON.crowded], ["셋째", CLIP_RULER_SKIP_REASON.crowded], ["셋째", CLIP_RULER_SKIP_REASON.crowded]]);
    });

    it("기운 눈높이와 무한히 먼 소실점의 방향으로 획이 붙는다", () => {
      const { drawingAssist } = convert([perspective([vanish(1000, -3000, { snaps: false }), vanish(1, 2, { parallelAngle: 70 })], { pointType: 1, eyeLevelAngle: 120, snapsAlongEyeLevel: true, snapsAcrossEyeLevel: true })]);
      const { points } = drawingAssist!.perspective;
      // 페이지의 모서리에서 시작한 획도 방향이 거의 그대로다.
      const snapped = (degrees: number) => {
        const radians = (degrees * Math.PI) / 180;
        const ray = resolvePerspectiveRay(points, 500, 400, 500 + Math.cos(radians) * 50, 400 + Math.sin(radians) * 50)!;
        return ((Math.atan2(ray.dirY, ray.dirX) * 180) / Math.PI + 360) % 180;
      };
      expect(points).toHaveLength(3);
      expect(snapped(65)).toBeCloseTo(70, 2);
      expect(snapped(25)).toBeCloseTo(30, 2);
      expect(snapped(115)).toBeCloseTo(120, 2);
    });

    it("수평인 눈높이만 옮기고, 눈높이의 고정도 그때만 옮긴다", () => {
      const eyeLevel = (extra: Partial<ClipPerspectiveRuler>, points = [vanish(100, 300)]) => {
        const { eyeLevelY, lockHorizon } = convert([perspective(points, { isEyeLevelFixed: true, ...extra })]).drawingAssist!.perspective;
        return [eyeLevelY, lockHorizon];
      };
      expect(eyeLevel({})).toEqual([150, true]);
      expect(eyeLevel({ isEyeLevelFixed: false })).toEqual([150, false]);
      expect(eyeLevel({ eyeLevelAngle: 180.04 })).toEqual([150, true]);
      expect(eyeLevel({ eyeLevelAngle: 359.96 })).toEqual([150, true]);
      expect(eyeLevel({ eyeLevelAngle: 0.06 })).toEqual([null, false]);
      expect(eyeLevel({ eyeLevelAngle: 90 })).toEqual([null, false]);
      // 셋째 소실점이 눈높이 밖에 있으면 고정하지 않는다.
      expect(eyeLevel({}, [vanish(100, 300), vanish(900, 300)])).toEqual([150, true]);
      expect(eyeLevel({}, [vanish(100, 300), vanish(900, 300), vanish(500, -4000)])).toEqual([150, false]);
      // 방향을 뜻하는 먼 소실점은 눈높이에 맞추지 않으므로 고정을 막지 않는다.
      expect(eyeLevel({ pointType: 1, snapsAcrossEyeLevel: true, snapsAlongEyeLevel: true })).toEqual([150, true]);
      // 무한히 먼 소실점의 자리는 뜻이 없다.
      expect(eyeLevel({}, [vanish(0, 999, { parallelAngle: 0 }), vanish(100, 500)])).toEqual([250, true]);
      expect(eyeLevel({}, [vanish(0, 999, { parallelAngle: 0 })])).toEqual([null, false]);
      expect(convert([concentric()]).drawingAssist!.perspective).toMatchObject({ eyeLevelY: null, lockHorizon: false });
    });

    it("눈높이를 고정한 3점 투시에서 셋째 소실점을 옮겨도 눈높이로 끌려가지 않는다", () => {
      const { points, eyeLevelY, lockHorizon } = convert([perspective([vanish(-1000, 450), vanish(1700, 450), vanish(350, -10_000)], { isEyeLevelFixed: true })]).drawingAssist!.perspective;
      const third = points[2]!;
      expect(moveVanishingPointWithEyeLevel(points, third.id, third.x + 10, third.y, { eyeLevelY, lockHorizon })[2]).toMatchObject({ x: 185, y: -5000 });
    });

    it("거의 수평인 눈높이 위의 소실점은 높이를 똑같이 적어, 눈높이를 옮기면 함께 움직인다", () => {
      const angle = (Math.atan2(8, 12_000) * 180) / Math.PI;
      const { points, eyeLevelY, lockHorizon } = convert([perspective([vanish(-3000, 1000), vanish(9000, 1008), vanish(700, 20_000)], { pointType: 2, eyeLevelAngle: angle, isEyeLevelFixed: true })]).drawingAssist!.perspective;
      expect({ eyeLevelY, lockHorizon }).toEqual({ eyeLevelY: 500, lockHorizon: false });
      expect(points.map(({ y }) => y)).toEqual([500, 500, 10_000]);
      expect(movePerspectiveEyeLevel(points, eyeLevelY, 650).map(({ y }) => y)).toEqual([650, 650, 10_000]);
      // 기운 눈높이는 옮기지 않으므로 소실점의 높이도 그대로 둔다.
      expect(pointsOf(convert([perspective([vanish(0, 1000), vanish(1000, 1100)], { pointType: 2, eyeLevelAngle: 5.71 })]))).toEqual([[0, 500], [500, 550]]);
    });

    it("여럿이면 보이는 자, 획이 붙는 자, 위의 자를 차례로 원근자로 고른다", () => {
      const at = (x: number, layerIndex: number, extra: Partial<ClipPerspectiveRuler> = {}) => perspective([vanish(x, 0)], { layerIndex, ...extra });
      const chosen = (rulers: readonly ClipRuler[], hidden: readonly number[] = []) => pointsOf(convert(rulers, undefined, hidden))![0]![0];
      expect(chosen([at(2, 0), at(4, 1)])).toBe(1);
      expect(chosen([at(2, 0, { snaps: false }), at(4, 1)])).toBe(2);
      expect(chosen([at(2, 0, { isShown: false }), at(4, 1, { snaps: false })])).toBe(2);
      expect(chosen([at(2, 0), at(4, 1, { snaps: false })], [0])).toBe(2);
      expect(chosen([perspective([]), at(4, 1, { snaps: false, isShown: false })])).toBe(2);
      // 고르지 않은 자의 소실점은 그 레이어의 이름으로 남는다.
      expect(convert([at(2, 0), at(4, 1)]).drawingAssist!.advanced.rulers).toMatchObject([{ type: "radial", name: "둘째 소실점", centerX: 2 }]);
    });

    it("어안 왜곡은 빼고 옮긴다고 알린다", () => {
      const result = convert([perspective([vanish(100, 0)], { isDistorted: true })]);
      expect(pointsOf(result)).toEqual([[50, 0]]);
      expect(reasonsOf(result)).toEqual([["자 레이어", CLIP_RULER_SKIP_REASON.distortion]]);
    });
  });

  it("옮기지 않는 자를 레이어와 까닭으로 알린다", () => {
    const result = convert([
      { ...BASE, kind: "symmetry", x: 0, y: 0, angle: 90, lineCount: 2, isMirrored: true },
      { ...BASE, kind: "guide", x: 0, y: 0, isHorizontal: false, layerIndex: 1 },
      { ...BASE, kind: "curve", layerIndex: 2 },
    ]);
    expect(result.drawingAssist).toBeNull();
    expect(reasonsOf(result)).toEqual([
      ["자 레이어", CLIP_RULER_SKIP_REASON.symmetry],
      ["둘째", CLIP_RULER_SKIP_REASON.guide],
      ["셋째", CLIP_RULER_SKIP_REASON.curve],
    ]);
  });

  it("한도를 넘는 고급 자는 뒤의 것부터 빼고 알린다", () => {
    const rulers = Array.from({ length: STUDIO_ADVANCED_RULER_MAX_COUNT + 2 }, (_value, index): ClipRuler => ({ ...BASE, kind: "radial", x: index * 2, y: 0, layerIndex: index === 13 ? 1 : 0 }));
    const result = convert(rulers);
    expect(result.drawingAssist!.advanced.rulers.map((ruler) => (ruler.type === "radial" ? ruler.centerX : null))).toEqual(Array.from({ length: 12 }, (_value, index) => index));
    expect(reasonsOf(result)).toEqual([["자 레이어", CLIP_RULER_SKIP_REASON.crowded], ["둘째", CLIP_RULER_SKIP_REASON.crowded]]);
  });

  describe("이름", () => {
    const namesOf = (names: readonly string[]) => convert(names.map((_name, layerIndex) => ({ ...BASE, kind: "radial", x: 0, y: 0, layerIndex })), names).drawingAssist!.advanced.rulers.map(({ name }) => name);

    it("겹치는 이름에는 번호를 붙이고, 비었으면 자라고 적는다", () => {
      expect(namesOf(["가", "나", "가", " ", "가"])).toEqual(["가 1", "나", "가 2", "자", "가 3"]);
      expect(namesOf(["줄\n바꿈\u0085"])).toEqual(["줄바꿈"]);
      expect(convert([{ ...BASE, kind: "radial", x: 0, y: 0, layerIndex: 9 }]).drawingAssist!.advanced.rulers[0]!.name).toBe("자");
    });

    it("긴 이름은 글자를 쪼개지 않고 자르며, 저장 형식이 받는다", () => {
      const [long, emoji] = namesOf(["긴".repeat(90), `${"가".repeat(59)}🖊️끝`]);
      expect(long).toBe("긴".repeat(60));
      expect(emoji).toBe("가".repeat(59));
      const crowded = convert(Array.from({ length: 12 }, (): ClipRuler => ({ ...BASE, kind: "parallel", angle: 12.34 })), ["긴".repeat(90)]);
      expect(parseStudioDrawingAssistDocument(crowded.drawingAssist)).toEqual(crowded.drawingAssist);
    });
  });

  it("옮긴 자는 프로젝트의 엄격한 저장 형식을 그대로 통과한다", () => {
    const { drawingAssist } = convert([
      perspective([vanish(-0.001, 3e9), vanish(1278.6, -249_413.2)], { pointType: 1, isEyeLevelFixed: true, snapsAcrossEyeLevel: true }),
      { ...BASE, kind: "parallel", angle: 12.345 },
      concentric(),
      concentric({ radiusX: 1347.3, radiusY: 3387.68, angle: 33.333 }),
    ]);
    // 보존할 수 없는 소실점은 한계 좌표로 왜곡하지 않는다.
    expect(pointsOf({ drawingAssist, skipped: [] })).toEqual([[639.3, -124_706.6], [250, 9_000_200]]);
    expect(parseStudioDrawingAssistDocument(JSON.parse(JSON.stringify(drawingAssist)))).toEqual(drawingAssist);
  });
});
