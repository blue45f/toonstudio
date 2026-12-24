import { describe, expect, it } from "vitest";

import {
  MAX_VANISHING_POINTS,
  PERSPECTIVE_LOCK_MIN_DRAG,
  addVanishingPoint,
  alignVanishingPointsToEyeLevel,
  canAddVanishingPoint,
  constrainVanishingPointToEyeLevel,
  defaultPerspectiveEyeLevelY,
  defaultVanishingPointPosition,
  isDistantVanishingPoint,
  movePerspectiveEyeLevel,
  moveVanishingPoint,
  moveVanishingPointWithEyeLevel,
  projectPointOntoPerspectiveRay,
  removeVanishingPoint,
  resolvePerspectiveRay,
  snapStrokePointToPerspective,
  type PerspectiveRay,
  type VanishingPoint,
} from "../../studio-perspective-guide";

/** 테스트용 소실점 빌더. */
const vp = (id: string, x: number, y: number): VanishingPoint => ({ id, x, y });

describe("resolvePerspectiveRay", () => {
  it("소실점이 하나도 없으면 null", () => {
    expect(resolvePerspectiveRay([], 0, 0, 50, 0)).toBeNull();
  });

  it("드래그 거리가 minDragDist 미만이면 null", () => {
    const result = resolvePerspectiveRay([vp("a", 100, 0)], 0, 0, 1, 0, {
      minDragDist: PERSPECTIVE_LOCK_MIN_DRAG,
    });
    expect(result).toBeNull();
  });

  it("소실점 1개, 드래그 방향이 일치하면 정규화된 방향 벡터를 돌려준다", () => {
    const result = resolvePerspectiveRay([vp("a", 100, 0)], 0, 0, 50, 0);
    expect(result).not.toBeNull();
    expect(result!.vpId).toBe("a");
    expect(result!.originX).toBe(0);
    expect(result!.originY).toBe(0);
    expect(Math.hypot(result!.dirX, result!.dirY)).toBeCloseTo(1, 10);
    expect(result!.dirX).toBeCloseTo(1, 10);
    expect(result!.dirY).toBeCloseTo(0, 10);
  });

  it("소실점 2개 — 각도가 더 가까운 쪽을 고른다", () => {
    // A: 시작점에서 0°(오른쪽), B: 시작점에서 90°(위쪽). 드래그는 0°에서 10°만큼만 기운 방향.
    const pointA = vp("A", 100, 0);
    const pointB = vp("B", 0, 100);
    const angleRad = (10 * Math.PI) / 180;
    const dragX = 50 * Math.cos(angleRad);
    const dragY = 50 * Math.sin(angleRad);
    const result = resolvePerspectiveRay([pointA, pointB], 0, 0, dragX, dragY);
    expect(result).not.toBeNull();
    expect(result!.vpId).toBe("A");
  });

  it("소실점이 시작점과 같은 위치면 후보에서 제외되고 다음 유효한 소실점으로 넘어간다", () => {
    const coincident = vp("A", 0, 0);
    const valid = vp("B", 100, 0);
    const result = resolvePerspectiveRay([coincident, valid], 0, 0, 50, 0);
    expect(result).not.toBeNull();
    expect(result!.vpId).toBe("B");
  });

  it("유효한 소실점이 하나도 없으면(전부 시작점과 같은 위치) null", () => {
    const result = resolvePerspectiveRay([vp("A", 0, 0)], 0, 0, 50, 0);
    expect(result).toBeNull();
  });

  it("NaN/Infinity 좌표를 가진 소실점은 건너뛰고 throw 하지 않는다", () => {
    const broken = vp("bad", NaN, Infinity);
    const valid = vp("ok", 100, 0);
    expect(() => resolvePerspectiveRay([broken, valid], 0, 0, 50, 0)).not.toThrow();
    const result = resolvePerspectiveRay([broken, valid], 0, 0, 50, 0);
    expect(result?.vpId).toBe("ok");
  });

  it("시작점/드래그 지점 좌표 자체가 NaN/Infinity 면 null, throw 하지 않는다", () => {
    expect(() => resolvePerspectiveRay([vp("a", 100, 0)], NaN, 0, 50, 0)).not.toThrow();
    expect(resolvePerspectiveRay([vp("a", 100, 0)], NaN, 0, 50, 0)).toBeNull();
    expect(resolvePerspectiveRay([vp("a", 100, 0)], 0, 0, Infinity, 0)).toBeNull();
  });
});

describe("projectPointOntoPerspectiveRay", () => {
  it("수평 ray 위로 수직 투영", () => {
    const ray: PerspectiveRay = { vpId: "a", originX: 0, originY: 0, dirX: 1, dirY: 0 };
    const [x, y] = projectPointOntoPerspectiveRay(5, 7, ray);
    expect(x).toBeCloseTo(5, 10);
    expect(y).toBeCloseTo(0, 10);
  });

  it("대각선 ray 위로 수직 투영(손계산 검증)", () => {
    const inv = 1 / Math.SQRT2;
    const ray: PerspectiveRay = { vpId: "a", originX: 0, originY: 0, dirX: inv, dirY: inv };
    const [x, y] = projectPointOntoPerspectiveRay(2, 0, ray);
    expect(x).toBeCloseTo(1, 10);
    expect(y).toBeCloseTo(1, 10);
  });

  it("ray 위에 이미 있는 점은 그대로 유지된다(부동소수 오차 이내)", () => {
    const ray: PerspectiveRay = { vpId: "a", originX: 0, originY: 0, dirX: 1, dirY: 0 };
    const [x, y] = projectPointOntoPerspectiveRay(10, 0, ray);
    expect(x).toBeCloseTo(10, 10);
    expect(y).toBeCloseTo(0, 10);
  });
});

describe("snapStrokePointToPerspective", () => {
  it("ray 가 null 이면 입력을 그대로 통과시킨다", () => {
    expect(snapStrokePointToPerspective(12.5, -3.25, null)).toEqual([12.5, -3.25]);
  });
});

describe("addVanishingPoint / removeVanishingPoint / moveVanishingPoint — no-op identity", () => {
  it("상한(MAX_VANISHING_POINTS)에서 추가하면 원본 배열 참조를 그대로 돌려준다", () => {
    const points = [vp("a", 0, 0), vp("b", 1, 1), vp("c", 2, 2)];
    expect(points.length).toBe(MAX_VANISHING_POINTS);
    expect(canAddVanishingPoint(points)).toBe(false);
    const next = addVanishingPoint(points, vp("d", 3, 3));
    expect(next).toBe(points);
  });

  it("존재하지 않는 id 제거는 원본 배열 참조를 그대로 돌려준다", () => {
    const points = [vp("a", 0, 0)];
    const next = removeVanishingPoint(points, "nope");
    expect(next).toBe(points);
  });

  it("NaN 좌표로 이동시키면 원본 배열 참조를 그대로 돌려준다", () => {
    const points = [vp("a", 0, 0)];
    const next = moveVanishingPoint(points, "a", NaN, 5);
    expect(next).toBe(points);
  });

  it("존재하지 않는 id 이동은 원본 배열 참조를 그대로 돌려준다", () => {
    const points = [vp("a", 0, 0)];
    const next = moveVanishingPoint(points, "nope", 10, 10);
    expect(next).toBe(points);
  });

  it("정상 이동은 새 배열을 돌려주고 해당 소실점 좌표를 갱신한다", () => {
    const points = [vp("a", 0, 0), vp("b", 1, 1)];
    const next = moveVanishingPoint(points, "a", 10, 20);
    expect(next).not.toBe(points);
    expect(next[0]).toEqual({ id: "a", x: 10, y: 20 });
    expect(next[1]).toEqual(points[1]);
  });
});

describe("perspective eye level (CSP horizon)", () => {
  it("defaults eye level to half canvas height", () => {
    expect(defaultPerspectiveEyeLevelY(1200)).toBe(600);
    expect(defaultPerspectiveEyeLevelY(0)).toBe(0);
  });

  it("constrains y to eye level only when horizon lock is on", () => {
    expect(constrainVanishingPointToEyeLevel(10, 20, { eyeLevelY: 300, lockHorizon: false }))
      .toEqual({ x: 10, y: 20 });
    expect(constrainVanishingPointToEyeLevel(10, 20, { eyeLevelY: 300, lockHorizon: true }))
      .toEqual({ x: 10, y: 300 });
    expect(constrainVanishingPointToEyeLevel(10, 20, { eyeLevelY: null, lockHorizon: true }))
      .toEqual({ x: 10, y: 20 });
  });

  it("moves only vanishing points that sit on the previous horizon", () => {
    const points = [vp("a", 0, 300), vp("b", 100, 300), vp("c", 50, 10)];
    const next = movePerspectiveEyeLevel(points, 300, 420);
    expect(next).toEqual([
      { id: "a", x: 0, y: 420 },
      { id: "b", x: 100, y: 420 },
      { id: "c", x: 50, y: 10 },
    ]);
    expect(movePerspectiveEyeLevel(points, null, 420)).toBe(points);
  });

  it("aligns every vanishing point to the eye level", () => {
    const points = [vp("a", 0, 10), vp("b", 1, 20)];
    expect(alignVanishingPointsToEyeLevel(points, 300)).toEqual([
      { id: "a", x: 0, y: 300 },
      { id: "b", x: 1, y: 300 },
    ]);
    expect(alignVanishingPointsToEyeLevel(points, Number.NaN)).toBe(points);
  });

  it("방향을 뜻하는 먼 소실점은 눈높이에 맞추지 않는다", () => {
    const points = [vp("a", 0, 10), vp("세로", 400, 1_000_000), vp("가로", -1_000_000, 20), vp("먼 자리", 999_999, -999_999)];
    expect(points.map(isDistantVanishingPoint)).toEqual([false, true, true, false]);
    expect(alignVanishingPointsToEyeLevel(points, 300).map(({ y }) => y)).toEqual([300, 1_000_000, 20, 300]);
    expect(alignVanishingPointsToEyeLevel(points.slice(1, 3), 300)).toEqual(points.slice(1, 3));
    expect(constrainVanishingPointToEyeLevel(400, -9_000_000, { eyeLevelY: 300, lockHorizon: true })).toEqual({ x: 400, y: -9_000_000 });
    expect(constrainVanishingPointToEyeLevel(Number.NaN, 5, { eyeLevelY: 300, lockHorizon: true })).toEqual({ x: Number.NaN, y: 5 });
  });

  it("눈높이를 옮겨도 방향을 뜻하는 먼 소실점은 높이가 같더라도 그대로다", () => {
    // 폭 720, 길이 3만 px인 페이지의 가로 방향이다. 옮기면 0도가 179.91도로 기운다.
    const level = vp("가로", 9_000_360, 15_000);
    expect(movePerspectiveEyeLevel([vp("a", 100, 15_000), level], 15_000, 1_000)).toEqual([vp("a", 100, 1_000), level]);
    const directions = [level, vp("세로", 360, -9_000_000)];
    expect(movePerspectiveEyeLevel(directions, 15_000, 1_000)).toBe(directions);
    expect(movePerspectiveEyeLevel(directions, -9_000_000, 1_000)).toBe(directions);
  });

  it("눈높이를 100만 px 밖으로 옮겨도 소실점은 방향이 되지 않고, 되돌리면 함께 돌아온다", () => {
    const start = [vp("a", 400, 300), vp("b", 50, 20), vp("가로", 9_000_400, 300)];
    for (const [far, reached] of [[1_000_000, 999_999], [-1_234_567, -999_999]] as const) {
      const moved = movePerspectiveEyeLevel(start, 300, far);
      expect(moved.map(({ y }) => y)).toEqual([reached, 20, 300]);
      expect(moved.map(isDistantVanishingPoint)).toEqual([false, false, true]);
      expect(movePerspectiveEyeLevel(moved, far, 300)).toEqual(start);
    }
  });

  it("moveVanishingPointWithEyeLevel locks y when horizon lock is active", () => {
    const points = [vp("a", 0, 0), vp("b", 1, 1)];
    const locked = moveVanishingPointWithEyeLevel(points, "a", 40, 99, {
      eyeLevelY: 250,
      lockHorizon: true,
    });
    expect(locked[0]).toEqual({ id: "a", x: 40, y: 250 });
    const free = moveVanishingPointWithEyeLevel(points, "a", 40, 99, {
      eyeLevelY: 250,
      lockHorizon: false,
    });
    expect(free[0]).toEqual({ id: "a", x: 40, y: 99 });
  });
});

describe("defaultVanishingPointPosition", () => {
  it("0개 — 캔버스 정중앙", () => {
    expect(defaultVanishingPointPosition([], 800, 600)).toEqual({ x: 400, y: 300 });
  });

  it("1개 — 첫 소실점과 같은 높이, 캔버스 오른쪽 바깥", () => {
    const existing = [vp("a", 400, 150)];
    expect(defaultVanishingPointPosition(existing, 800, 600)).toEqual({ x: 400 + 800 * 0.9, y: 150 });
  });

  it("2개 이상 — 캔버스 폭 중앙, 캔버스 위쪽 바깥", () => {
    const existing = [vp("a", 400, 150), vp("b", 1120, 150)];
    expect(defaultVanishingPointPosition(existing, 800, 600)).toEqual({ x: 400, y: 300 - 600 * 0.9 });
  });

  it("방향을 뜻하는 먼 소실점은 세지 않고, 그 높이를 따르지도 않는다", () => {
    const [vertical, level] = [vp("세로", 360, 9_000_500), vp("가로", 9_000_360, 500)];
    // 방향만 남았으면 첫 소실점과 같다.
    expect(defaultVanishingPointPosition([vertical], 720, 1_000)).toEqual({ x: 360, y: 500 });
    expect(defaultVanishingPointPosition([vertical, level], 720, 1_000)).toEqual({ x: 360, y: 500 });
    const placed = vp("a", 100, 150);
    expect(defaultVanishingPointPosition([placed, vertical], 720, 1_000)).toEqual({ x: 1_008, y: 150 });
    expect(defaultVanishingPointPosition([vertical, placed], 720, 1_000)).toEqual({ x: 1_008, y: 150 });
  });

  it("다른 소실점이 있는 자리에는 놓지 않는다", () => {
    const [center, right, top] = [vp("가운데", 400, 300), vp("오른쪽", 1_120, 300), vp("위", 400, -240)];
    const place = (...existing: VanishingPoint[]) => defaultVanishingPointPosition(existing, 800, 600);
    // 오른쪽이 찼으면 왼쪽, 위가 찼으면 옆자리다.
    expect(place(right)).toEqual({ x: -320, y: 300 });
    expect(place(center, top)).toEqual({ x: 1_120, y: 300 });
    expect(place(right, top)).toEqual({ x: -320, y: 300 });
    // 손잡이가 겹쳐 보일 만큼 가까워도 찬 자리다.
    expect(place(vp("a", 1_100, 300))).toEqual({ x: -320, y: 300 });
    expect(place(vp("a", 1_000, 300))).toEqual({ x: 1_120, y: 300 });
  });

  it("눈높이가 잠겨 있으면 그 높이에서 빈자리를 고른다", () => {
    const place = (...xs: number[]) => defaultVanishingPointPosition(xs.map((x) => vp(`x${x}`, x, 200)), 800, 600, 200);
    expect([place(), place(400), place(400, 1_120), place(1_120), place(1_120, -320)]).toEqual([
      { x: 400, y: 200 }, { x: 1_120, y: 200 }, { x: -320, y: 200 }, { x: -320, y: 200 }, { x: 400, y: 200 },
    ]);
  });
});
