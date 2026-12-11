import { describe, expect, it } from "vitest";
import { addStroke, center, grid, JOINTS, mapPointer, moveJoint, PAGE_SIZES, POSES, record, step, type UndoList } from "./guide-geometry";
import { extractFrames } from "./guide-raster";

describe("포즈 관절", () => {
  it.each(POSES.map((pose, i) => [i, pose.points] as const))("자세 %i의 관절을 골반과 함께 바깥으로 끌어도 뼈 길이를 보존한다", (_, points) => {
    expect(points).toHaveLength(16);
    const moved = moveJoint(points, 0, { x: 2300, y: -700 });
    moved.forEach((point, i) => {
      expect(point.x).toBeLessThanOrEqual(976); expect(point.y).toBeGreaterThanOrEqual(24);
      const parent = JOINTS[i][0];
      if (parent >= 0) {
        expect(point.x - moved[parent].x).toBe(points[i].x - points[parent].x);
        expect(point.y - moved[parent].y).toBe(points[i].y - points[parent].y);
      }
    });
  });
  it("팔꿈치를 움직이면 손목만 따라간다", () => {
    const before = POSES[0].points;
    const after = moveJoint(before, 5, { x: 401, y: 403 });
    expect(after[6]).toEqual({ x: 395, y: 559 });
    expect(before[6]).toEqual({ x: 346, y: 536 });
    expect(after[4]).toBe(before[4]); expect(after[8]).toBe(before[8]);
    expect(moveJoint(after, 5, { x: NaN, y: 0 })).toBe(after);
  });
  it("화면 좌표를 출력 좌표로 바꾸고 크기 없는 캔버스를 거른다", () => {
    const box = { x: 20, y: 12, width: 160, height: 200 };
    const point = { x: 100, y: 172 };
    expect(mapPointer(box, point, 800)).toEqual({ x: 400, y: 800 });
    expect(mapPointer({ ...box, width: 0 }, point, 800)).toBeNull();
  });
});

describe("페이지 경계", () => {
  it.each(PAGE_SIZES)("%i컷의 여백과 번호가 작업면 안에 있다", count => {
    const frames = grid(count);
    expect(frames).toHaveLength(count);
    expect(frames[count - 1].y + frames[count - 1].height).toBeCloseTo(976);
    frames.forEach(f => {
      expect(center(f).x).toBeGreaterThan(f.x); expect(f.x + f.width).toBeLessThanOrEqual(776);
    });
  });
  it("빈 획·좌표 오류·초과 획을 추가하지 않고 원본을 보존한다", () => {
    const p = { x: 0, y: 1 };
    const line = Array.from({ length: 1000 }, () => p);
    expect(addStroke([], [p])).toBeNull();
    expect(addStroke([], [p, { x: NaN, y: 2 }])).toBeNull();
    expect(addStroke([], [...line, p])).toBeNull();
    const full = Array.from({ length: 12 }, () => line);
    expect(addStroke(full, [p, p])).toBeNull(); expect(full).toHaveLength(12);
    expect(addStroke(Array.from({ length: 120 }, () => [p, p]), line)).toBeNull();
  });
  it("되돌린 뒤 새로 편집하면 이전 갈래는 버리고 40단계만 유지한다", () => {
    let history: UndoList<number> = { current: 0, before: [], after: [] };
    for (let i = 1; i <= 44; i++) history = record(history, i);
    expect(history.before).toHaveLength(40);
    const earlier = step(history, true); expect(earlier.current).toBe(43);
    expect(step(earlier, false).current).toBe(44);
    expect(record(earlier, 50).after).toHaveLength(0);
  });
  it("색 칠한 두 영역의 번호 순서를 따르고 동일 영역·외곽·막힌 위치를 거른다", () => {
    const data = new Uint8ClampedArray(800 * 1000 * 4);
    const image = { width: 800, height: 1000, data };
    for (let y = 12; y < 600; y++) {
      const row = y * 800;
      data.fill(255, (row + 22) * 4, (row + 277) * 4);
      data.fill(255, (row + 300) * 4, (row + 750) * 4);
    }
    const a = { x: 100, y: 100 }; const b = { x: 400, y: 180 };
    expect(extractFrames(image, [b, a])).toEqual([
      { x: 300, y: 12, width: 450, height: 588 }, { x: 22, y: 12, width: 255, height: 588 },
    ]);
    expect(extractFrames(image, [a, { x: 75, y: 89 }])).toBeNull();
    expect(extractFrames(image, [{ x: 299, y: 99 }])).toBeNull();
    data.fill(255, 0, 800 * 18 * 4);
    expect(extractFrames(image, [a])).toBeNull();
  });
});
