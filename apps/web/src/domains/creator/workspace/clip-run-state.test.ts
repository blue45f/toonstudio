/** 클리핑 묶음을 Studio의 클리핑으로 이을 수 있는지 따라가는 규칙. */
import { describe, expect, it } from "vitest";

import { clipLayer } from "./clip-convert-test-kit";
import { createClipRunState } from "./clip-run-state";

const BASE = clipLayer({ index: 9, kind: "raster" });
const OTHER = clipLayer({ index: 8, kind: "raster" });
const onto = (index: number, clipBase: number | null = 9) => clipLayer({ index, kind: "raster", clipToBelow: true, clipBase });
const folder = (index: number, clipBase: number | null = null) => clipLayer({ index, kind: "folder", clipBase });

describe("createClipRunState", () => {
  it("기준에서 하나만 나왔을 때, 그 기준에 클리핑된 레이어만 잇는다", () => {
    const runs = createClipRunState();
    expect(runs.isJoined(onto(1))).toBe(false);
    runs.start(BASE, true);
    expect([onto(1), onto(1, 8), onto(1, null), OTHER].map(runs.isJoined)).toEqual([true, false, false, false]);
    runs.start(BASE, false);
    expect(runs.isJoined(onto(1))).toBe(false);
  });

  it("이은 것이 쌓여도 묶음은 이어지지만, 기준 바로 위는 처음 하나뿐이다", () => {
    const runs = createClipRunState();
    runs.start(BASE, true);
    expect(runs.isNextToBase(onto(1))).toBe(true);
    runs.join();
    expect([runs.isJoined(onto(1)), runs.isNextToBase(onto(1))]).toEqual([true, false]);
    expect(runs.isNextToBase(onto(1, 8))).toBe(false);
  });

  it("클리핑하지 않은 것이나 기준이 되지 못하는 것을 놓으면 묶음이 끊긴다", () => {
    const runs = createClipRunState();
    runs.start(BASE, true);
    runs.start(OTHER, true);
    expect([runs.isJoined(onto(1)), runs.isJoined(onto(1, 8))]).toEqual([false, true]);
    runs.interrupt();
    expect(runs.isJoined(onto(1, 8))).toBe(false);
    // 이어지는 묶음이 없으면 더할 것도 없다.
    runs.join();
    expect(runs.isJoined(onto(1, 8))).toBe(false);
  });

  it("합성 폴더 안에서는 바깥의 묶음을 잇지 않고, 나오면 들어가기 전의 묶음을 잇는다", () => {
    const runs = createClipRunState();
    const joined = folder(5, 9);
    runs.start(BASE, true);
    expect(runs.isJoined(joined)).toBe(false);
    runs.enter(joined);
    expect([runs.isJoined(joined), runs.isJoined(onto(6))]).toEqual([true, false]);
    runs.start(OTHER, true);
    expect(runs.isJoined(onto(6, 8))).toBe(true);
    runs.leave(joined, "shown");
    expect([runs.isJoined(onto(1)), runs.isJoined(onto(1, 8)), runs.isNextToBase(onto(1))]).toEqual([true, false, false]);
    // 나온 뒤에도 폴더를 이었는지는 그대로 답한다.
    expect(runs.isJoined(joined)).toBe(true);
  });

  it("클리핑하지 않은 합성 폴더는 하나로 세어 새 기준이 된다", () => {
    const runs = createClipRunState();
    const base = folder(5);
    runs.start(BASE, true);
    runs.enter(base);
    runs.start(OTHER, false);
    runs.leave(base, "shown");
    expect([runs.isJoined(base), runs.isJoined(onto(1, 5)), runs.isNextToBase(onto(1, 5)), runs.isJoined(onto(1))]).toEqual([false, true, true, false]);
  });

  it("보이는 것이 없는 폴더에는 잇지 않고, 놓은 것이 없는 폴더는 묶음을 끊지 않는다", () => {
    const runs = createClipRunState();
    runs.start(BASE, true);
    runs.enter(folder(5));
    runs.leave(folder(5), "empty");
    expect([runs.isJoined(onto(1)), runs.isNextToBase(onto(1)), runs.isJoined(onto(1, 5))]).toEqual([true, true, false]);
    runs.enter(folder(5));
    runs.leave(folder(5), "hidden");
    expect([runs.isJoined(onto(1)), runs.isJoined(onto(1, 5))]).toEqual([false, false]);
  });

  it("이은 폴더가 모두 숨었어도 기준은 그대로 보이므로 묶음을 잇는다. 놓은 것이 없으면 세지 않는다", () => {
    const runs = createClipRunState();
    runs.start(BASE, true);
    runs.enter(folder(5, 9));
    runs.leave(folder(5, 9), "empty");
    expect(runs.isNextToBase(onto(1))).toBe(true);
    runs.enter(folder(4, 9));
    runs.leave(folder(4, 9), "hidden");
    expect([runs.isJoined(onto(1)), runs.isNextToBase(onto(1))]).toEqual([true, false]);
  });

  it("겹쳐 든 합성 폴더마다 묶음을 따로 센다", () => {
    const runs = createClipRunState();
    const [outer, inner] = [folder(4, 9), folder(5, 8)];
    runs.start(BASE, true);
    runs.enter(outer);
    runs.start(OTHER, true);
    runs.enter(inner);
    runs.leave(inner, "shown");
    expect([runs.isJoined(inner), runs.isJoined(onto(6, 8)), runs.isJoined(onto(6))]).toEqual([true, true, false]);
    runs.leave(outer, "shown");
    expect([runs.isJoined(outer), runs.isJoined(onto(1)), runs.isJoined(onto(1, 8))]).toEqual([true, true, false]);
  });
});
