// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";

import { PlazaFloorEngine } from "./PlazaFloorEngine";
import { floorWorld } from "./plaza-floor-world";

function makeEngine() {
  const engine = new PlazaFloorEngine({ raf: () => 1, cancelRaf: () => undefined, now: () => 0 });
  const worldEl = document.createElement("div");
  engine.attachWorld(worldEl);
  return { engine, worldEl };
}

function translateY(el: HTMLElement): number {
  const match = /translate3d\([^,]+,\s*(-?[\d.e+-]+)px/.exec(el.style.transform);
  return match ? Number(match[1]) : Number.NaN;
}

afterEach(() => {
  window.sessionStorage.clear();
});

describe("PlazaFloorEngine 한눈 보기 세로 자리", () => {
  it("가로형에서 남는 높이를 위아래 반씩 나누고 카메라를 0에 둔다", () => {
    const { engine, worldEl } = makeEngine();
    const stageW = 858;
    const stageH = 641;
    engine.setSize(stageW, stageH);
    const snap = engine.getSnapshot();
    const world = floorWorld("landscape");
    expect(snap.layout).toBe("landscape");
    expect(snap.mode).toBe("fit");
    const slack = stageH - world.height * snap.scale;
    expect(slack).toBeGreaterThan(40);
    expect(snap.offsetY).toBeCloseTo(slack / 2, 5);
    // 세계 면의 실제 위치 = offsetY(카메라 0). 예전에는 남는 높이 전부가 위로 갔다.
    expect(translateY(worldEl)).toBeCloseTo(slack / 2, 5);
    expect(engine.toWorld(stageW / 2, snap.offsetY).y).toBeCloseTo(0, 5);
    expect(engine.toWorld(stageW / 2, stageH - snap.offsetY).y).toBeCloseTo(world.height, 5);
    engine.destroy();
  });

  it("창 크기가 바뀌어도 가로형 세계는 가운데에 남는다", () => {
    const { engine, worldEl } = makeEngine();
    engine.setSize(1200, 700);
    engine.setSize(858, 701);
    const snap = engine.getSnapshot();
    const slack = 701 - floorWorld("landscape").height * snap.scale;
    expect(translateY(worldEl)).toBeCloseTo(slack / 2, 5);
    engine.destroy();
  });

  it("세로형 [전체 보기]도 가운데, 따라가기로 돌아오면 카메라가 나를 가운데로 잡는다", () => {
    const { engine, worldEl } = makeEngine();
    engine.setSize(375, 700);
    expect(engine.getSnapshot().layout).toBe("portrait");
    expect(engine.getSnapshot().mode).toBe("follow");
    expect(engine.getSnapshot().offsetY).toBe(0);

    engine.setMode("fit");
    const fit = engine.getSnapshot();
    const slack = 700 - floorWorld("portrait").height * fit.scale;
    expect(slack).toBeGreaterThan(0);
    expect(translateY(worldEl)).toBeCloseTo(slack / 2, 5);

    engine.setMode("follow");
    expect(engine.getSnapshot().offsetY).toBe(0);
    // 세계 높이가 무대보다 낮은 따라가기는 세계를 무대 가운데에 둔다(카메라 = 음수 반쪽).
    expect(engine.toWorld(187.5, 350).y).toBeCloseTo(floorWorld("portrait").height / 2, 5);
    engine.destroy();
  });

  it("세로형 따라가기는 무대가 낮아져도 나를 화면 가운데로 다시 잡는다", () => {
    const { engine } = makeEngine();
    engine.setSize(375, 700);
    engine.setSize(375, 400);
    const follow = engine.getSnapshot();
    expect(follow.mode).toBe("follow");
    const viewH = 400 / follow.scale;
    const worldH = floorWorld("portrait").height;
    expect(viewH).toBeLessThan(worldH);
    const me = engine.meWorld();
    const expected = Math.min(worldH - viewH / 2, Math.max(viewH / 2, me.y));
    expect(engine.toWorld(187.5, 200).y).toBeCloseTo(expected, 5);
    engine.destroy();
  });
});
