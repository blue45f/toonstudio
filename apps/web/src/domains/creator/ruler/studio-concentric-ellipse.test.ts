/** 타원인 동심원자: 획이 붙는 자리, 좌우 뒤집기, 받아들이는 값. */
import { describe, expect, it } from "vitest";

import {
  beginStudioConcentricSnapSession,
  canonicalizeStudioConcentricRuler,
  mirrorStudioConcentricRulerHorizontally,
  snapStudioConcentricPoint,
  STUDIO_CONCENTRIC_MIN_RATIO,
  type StudioConcentricEllipse,
  type StudioGuidePoint,
} from "../workspace/advanced-ruler-guide-snap";

const CENTER = { x: 405, y: 471 };
/** CSP 샘플의 자를 폭 800px 페이지에 놓은 모양. */
const SAMPLE = { ratio: 0.3977, angleDeg: 0 };
const SHAPES: readonly StudioConcentricEllipse[] = [
  SAMPLE,
  { ratio: 0.3977, angleDeg: 128 },
  { ratio: 0.9, angleDeg: 90 },
  { ratio: 0.05, angleDeg: 33 },
  { ratio: STUDIO_CONCENTRIC_MIN_RATIO, angleDeg: 71 },
];
const LONG = 484;

const rulerOf = (ellipse?: StudioConcentricEllipse) => ({ id: "r", centerX: CENTER.x, centerY: CENTER.y, guideSpacing: 96, ...(ellipse ? { ellipse } : {}) });
const distance = (a: StudioGuidePoint, b: StudioGuidePoint): number => Math.hypot(a.x - b.x, a.y - b.y);

/** 긴 축 쪽으로 `along`, 짧은 축 쪽으로 `across`만큼 간 자리. */
function fromAxes({ angleDeg }: StudioConcentricEllipse, along: number, across: number): StudioGuidePoint {
  const radians = (angleDeg * Math.PI) / 180;
  return {
    x: CENTER.x + along * Math.cos(radians) - across * Math.sin(radians),
    y: CENTER.y + along * Math.sin(radians) + across * Math.cos(radians),
  };
}
function toAxes({ angleDeg }: StudioConcentricEllipse, { x, y }: StudioGuidePoint): { along: number; across: number } {
  const radians = (angleDeg * Math.PI) / 180;
  const [dx, dy] = [x - CENTER.x, y - CENTER.y];
  return { along: dx * Math.cos(radians) + dy * Math.sin(radians), across: dy * Math.cos(radians) - dx * Math.sin(radians) };
}
/** 긴 반지름이 `long`인 타원을 `turn`바퀴 돈 자리. */
const onEllipse = (shape: StudioConcentricEllipse, long: number, turn: number): StudioGuidePoint =>
  fromAxes(shape, long * Math.cos(turn * 2 * Math.PI), long * shape.ratio * Math.sin(turn * 2 * Math.PI));
/** 점을 지나는 타원의 긴 반지름. */
function longRadius(shape: StudioConcentricEllipse, point: StudioGuidePoint): number {
  const { along, across } = toAxes(shape, point);
  return Math.hypot(along, across / shape.ratio);
}

/** 획 하나를 긋는다. 돌려주는 함수에 표본을 차례로 넣으면 붙은 자리가 나온다. */
function startStroke(ruler: unknown, start: StudioGuidePoint): (sample: StudioGuidePoint) => StudioGuidePoint {
  let session = beginStudioConcentricSnapSession(ruler, start)!;
  return (sample) => {
    const snapped = snapStudioConcentricPoint(session, sample)!;
    session = snapped.session;
    return snapped.point;
  };
}
const steps = (count: number): number[] => Array.from({ length: count + 1 }, (_value, index) => index / count);

describe("타원에 붙기", () => {
  it("획이 시작한 타원 위의 점은 제자리에 있다", () => {
    for (const shape of SHAPES) {
      const snap = startStroke(rulerOf(shape), onEllipse(shape, LONG, 0.07));
      for (const turn of steps(64)) expect(distance(snap(onEllipse(shape, LONG, turn)), onEllipse(shape, LONG, turn))).toBeLessThan(1e-6);
    }
  });

  it("표본이 어디에 있든 시작한 타원을 벗어나지 않는다", () => {
    for (const shape of SHAPES) {
      const snap = startStroke(rulerOf(shape), onEllipse(shape, LONG, 0.31));
      for (const x of steps(20)) for (const y of steps(20)) {
        expect(longRadius(shape, snap({ x: x * 1600 - 400, y: y * 1600 - 300 }))).toBeCloseTo(LONG, 6);
      }
    }
  });

  it("중심에서 표본을 지나 뻗은 선 위에 붙는다", () => {
    const snap = startStroke(rulerOf(SAMPLE), onEllipse(SAMPLE, LONG, 0));
    expect(distance(snap({ x: CENTER.x, y: CENTER.y + 700 }), { x: CENTER.x, y: CENTER.y + LONG * 0.3977 })).toBeLessThan(1e-9);
    const { x, y } = snap({ x: CENTER.x + 100, y: CENTER.y - 50 });
    expect((y - CENTER.y) / (x - CENTER.x)).toBeCloseTo(-0.5, 9);
    expect(x).toBeGreaterThan(CENTER.x);
  });

  it("긴 축을 건너도 반대편으로 건너뛰지 않는다", () => {
    // 가장 가까운 점에 붙이면 여기서 1px에 310px을 건너뛴다.
    const snap = startStroke(rulerOf(SAMPLE), onEllipse(SAMPLE, LONG, 0.1));
    const trail = steps(120).map((part) => snap(fromAxes(SAMPLE, LONG / 2, 60 - part * 120)));
    expect(Math.max(...trail.slice(1).map((point, index) => distance(point, trail[index]!)))).toBeLessThan(2.5);
    expect(toAxes(SAMPLE, trail[0]!).across).toBeGreaterThan(80);
    expect(toAxes(SAMPLE, trail.at(-1)!).across).toBeLessThan(-80);
  });

  it("중심을 비켜 가는 획은 어느 쪽으로 그어도 붙는 자리가 이어진다", () => {
    for (const shape of SHAPES) {
      // 붙은 자리가 표본보다 빨리 움직이는 정도의 이론값. 타원의 크기 차이에, 중심을 향한 선이 타원과 비스듬히 만나는 몫을 곱한다.
      const slant = (1 / shape.ratio + shape.ratio) / 2;
      for (const heading of steps(8)) for (const miss of [3, 20, 150]) {
        const direction = heading * Math.PI;
        const pathAt = (travelled: number): StudioGuidePoint => ({
          x: CENTER.x + Math.cos(direction) * travelled - Math.sin(direction) * miss,
          y: CENTER.y + Math.sin(direction) * travelled + Math.cos(direction) * miss,
        });
        const snap = startStroke(rulerOf(shape), onEllipse(shape, LONG, 0.4));
        let excess = 0;
        let last = snap(pathAt(-600));
        for (let step = 1; step <= 6_000; step += 1) {
          const [from, to] = [pathAt(-600 + (step - 1) / 5), pathAt(-600 + step / 5)];
          const next = snap(to);
          const allowed = 0.2 * (LONG / Math.min(longRadius(shape, from), longRadius(shape, to))) * slant * 1.2;
          excess = Math.max(excess, distance(next, last) / allowed);
          last = next;
        }
        expect(excess, `비율 ${shape.ratio}, 방향 ${direction}, 중심에서 ${miss}px`).toBeLessThan(1);
      }
    }
  });

  it("중심을 한 바퀴 돌면 붙는 자리도 되돌아가지 않고 한 바퀴 돈다", () => {
    for (const shape of SHAPES) {
      const around = (turn: number): StudioGuidePoint => ({ x: CENTER.x + 40 * Math.cos(turn * 2 * Math.PI), y: CENTER.y + 40 * Math.sin(turn * 2 * Math.PI) });
      const snap = startStroke(rulerOf(shape), around(0));
      const turns = steps(2_000).map((turn) => {
        const { along, across } = toAxes(shape, snap(around(turn)));
        return Math.atan2(across / shape.ratio, along) / (2 * Math.PI);
      });
      const gains = turns.slice(1).map((turn, index) => (turn - turns[index]! + 1) % 1);
      expect(Math.max(...gains)).toBeLessThan(0.1);
      expect(gains.reduce((sum, gain) => sum + gain, 0)).toBeCloseTo(1, 6);
    }
  });

  it("중심에 온 표본은 바로 앞의 자리에 머물고, 첫 표본이면 시작한 자리에 머문다", () => {
    for (const shape of SHAPES) {
      const start = onEllipse(shape, LONG, 0.62);
      const snap = startStroke(rulerOf(shape), start);
      expect(distance(snap(CENTER), start)).toBeLessThan(1e-9);
      const moved = snap({ x: 900, y: 40 });
      expect(snap(CENTER)).toEqual(moved);
      expect(snap(CENTER)).toEqual(moved);
    }
  });

  it("거의 원인 타원은 원과 같은 자리에 붙고, 비율이 1이면 그대로 원이다", () => {
    const start = { x: 700, y: 300 };
    const samples = [{ x: 0, y: 0 }, { x: 405, y: 900 }, { x: 406, y: 470 }, { x: -50, y: 471 }, CENTER];
    const circle = startStroke(rulerOf(), start);
    const onCircle = samples.map(circle);
    for (const angleDeg of [0, 37, 90, 179.5]) {
      const [almost, equal] = [1 - 1e-12, 1].map((ratio) => startStroke(rulerOf({ ratio, angleDeg }), start));
      samples.map((sample) => almost!(sample)).forEach((point, index) => expect(distance(point, onCircle[index]!)).toBeLessThan(1e-6));
      expect(samples.map((sample) => equal!(sample))).toEqual(onCircle);
    }
  });

  it("중심에서 시작한 획과 수가 아닌 표본에는 붙지 않는다", () => {
    expect(beginStudioConcentricSnapSession(rulerOf(SAMPLE), CENTER)).toBeNull();
    expect(beginStudioConcentricSnapSession(rulerOf(SAMPLE), { x: Number.NaN, y: 0 })).toBeNull();
    expect(snapStudioConcentricPoint(beginStudioConcentricSnapSession(rulerOf(SAMPLE), { x: 0, y: 0 })!, { x: 0, y: Number.POSITIVE_INFINITY })).toBeNull();
  });
});

describe("좌우 뒤집기", () => {
  const WIDTH = 800;
  const flip = ({ x, y }: StudioGuidePoint): StudioGuidePoint => ({ x: WIDTH - x, y });

  it("뒤집은 자는 뒤집은 획을 뒤집은 자리에 붙인다", () => {
    for (const shape of SHAPES) {
      const start = onEllipse(shape, 200, 0.2);
      const snap = startStroke(rulerOf(shape), start);
      const flipped = startStroke(mirrorStudioConcentricRulerHorizontally(rulerOf(shape), WIDTH), flip(start));
      for (const sample of [{ x: 10, y: 20 }, { x: 700, y: 500 }, { x: 300, y: 1000 }]) expect(distance(flipped(flip(sample)), flip(snap(sample)))).toBeLessThan(1e-6);
    }
  });

  it("긴 축의 각도를 돌리고 비율은 그대로 둔다", () => {
    const flippedAngle = (angleDeg: number) => mirrorStudioConcentricRulerHorizontally(rulerOf({ ratio: 0.4, angleDeg }), WIDTH);
    expect([0, 30, 90, 150].map((angle) => flippedAngle(angle)?.ellipse)).toEqual([0, 150, 90, 30].map((angleDeg) => ({ ratio: 0.4, angleDeg })));
    expect(flippedAngle(30)).toMatchObject({ centerX: 395, centerY: 471 });
    expect(mirrorStudioConcentricRulerHorizontally(rulerOf(), WIDTH)).not.toHaveProperty("ellipse");
  });
});

describe("받아들이는 값", () => {
  const ellipseOf = (ellipse: unknown) => canonicalizeStudioConcentricRuler({ ...rulerOf(), ellipse }).ellipse;

  it("비율과 각도를 제 범위로 옮긴다", () => {
    expect(ellipseOf({ ratio: 0.4, angleDeg: 90 })).toEqual({ ratio: 0.4, angleDeg: 90 });
    expect(ellipseOf({ ratio: 0, angleDeg: 180 })).toEqual({ ratio: STUDIO_CONCENTRIC_MIN_RATIO, angleDeg: 0 });
    expect(ellipseOf({ ratio: -3, angleDeg: -30 })).toEqual({ ratio: STUDIO_CONCENTRIC_MIN_RATIO, angleDeg: 150 });
    expect(ellipseOf({ ratio: 0.4, angleDeg: Number.NaN })).toEqual({ ratio: 0.4, angleDeg: 0 });
  });

  it("비율이 수가 아니거나 1 이상이면 원이고, 원에는 열쇠를 두지 않는다", () => {
    const circles = [undefined, null, 0.5, [0.5, 0], {}, { ratio: "0.5", angleDeg: 0 }, { ratio: Number.NaN, angleDeg: 0 }, { ratio: Number.POSITIVE_INFINITY, angleDeg: 0 }, { ratio: 1, angleDeg: 30 }, { ratio: 2.5, angleDeg: 0 }];
    for (const ellipse of circles) expect(Object.keys(canonicalizeStudioConcentricRuler({ ...rulerOf(), ellipse }))).toEqual(["id", "centerX", "centerY", "guideSpacing"]);
  });

  it("접근자를 부르지 않는다", () => {
    let calls = 0;
    const read = <Value>(value: Value): Value => { calls += 1; return value; };
    const hostileShape = { get ratio() { return read(0.5); }, angleDeg: 0 };
    const hostileRuler = Object.defineProperty({ ...rulerOf() }, "ellipse", { enumerable: true, get: () => read(SAMPLE) });
    expect(ellipseOf(hostileShape)).toBeUndefined();
    expect(canonicalizeStudioConcentricRuler(hostileRuler)).not.toHaveProperty("ellipse");
    expect(calls).toBe(0);
  });
});
