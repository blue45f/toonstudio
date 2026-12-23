import { afterEach, describe, expect, it } from "vitest";

import { DEFAULT_RETOUCH_PRESSURE, setRetouchPressure } from "../workspace/retouch-pressure";
import { holdLiquifyPressure } from "./studio-liquify-pressure";

const pressed = [{ x: 0.1, y: 0.5, pressure: 0 }, { x: 0.5, y: 0.5, pressure: 1 }, { x: 0.9, y: 0.5 }];

afterEach(() => setRetouchPressure("liquify", DEFAULT_RETOUCH_PRESSURE));

describe("리퀴파이 획의 펜 필압", () => {
  it("고른 최소값과 곡선을 거친 배율을 점에 적고, 켠 것만 계산에 알린다. 필압이 없는 점은 그대로다", () => {
    const { points, options } = holdLiquifyPressure();
    expect(points(pressed)).toEqual([{ x: 0.1, y: 0.5, pressure: 0.3 }, { x: 0.5, y: 0.5, pressure: 1 }, { x: 0.9, y: 0.5 }]);
    expect(options).toEqual({ pressureAffectsStrength: true });
    setRetouchPressure("liquify", { size: true, strength: false, minimumPercent: 50 });
    expect(holdLiquifyPressure().options).toEqual({ pressureAffectsRadius: true });
    expect(holdLiquifyPressure().points(pressed)[0]).toEqual({ x: 0.1, y: 0.5, pressure: 0.5 });
  });

  it("둘 다 끄면 필압을 빼서 설정이 생기기 전과 같은 획이 된다", () => {
    setRetouchPressure("liquify", { size: false, strength: false });
    const { points, options } = holdLiquifyPressure();
    expect([points(pressed), options]).toEqual([pressed.map(({ x, y }) => ({ x, y })), {}]);
  });

  it("한 번 굳히면 설정을 바꿔도 그 획은 그대로다", () => {
    const held = holdLiquifyPressure();
    setRetouchPressure("liquify", { strength: false });
    expect([held.points(pressed)[0]!.pressure, held.options]).toEqual([0.3, { pressureAffectsStrength: true }]);
  });
});
