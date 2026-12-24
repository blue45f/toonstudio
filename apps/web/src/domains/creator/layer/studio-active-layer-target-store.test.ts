import { afterEach, describe, expect, it } from "vitest";

import {
  findStudioChosenDrawingLayer,
  refuseBlockedDrawingTarget,
  resolveStudioDrawingTarget,
  setStudioActiveDrawingGroupId,
} from "./studio-active-layer-target-store";

import type { LayerGroup } from "./layers";

const groups = [
  { id: "open", name: "레이어 1" },
  { id: "locked", name: "레이어 2", locked: true },
  { id: "hidden", name: "레이어 3", hidden: true },
] as LayerGroup[];

afterEach(() => setStudioActiveDrawingGroupId(null));

describe("고른 레이어와 칠할 때의 레이어", () => {
  it("고른 레이어는 잠겼거나 숨겨져 있어도 알 수 있다", () => {
    expect(findStudioChosenDrawingLayer(groups)).toBeNull();
    setStudioActiveDrawingGroupId("locked");
    expect(findStudioChosenDrawingLayer(groups)?.id).toBe("locked");
    expect(resolveStudioDrawingTarget(groups)).toBeNull();
    setStudioActiveDrawingGroupId("hidden");
    expect(findStudioChosenDrawingLayer(groups)?.id).toBe("hidden");
    setStudioActiveDrawingGroupId("다른 페이지의 레이어");
    expect(findStudioChosenDrawingLayer(groups)).toBeNull();
    expect(findStudioChosenDrawingLayer(undefined)).toBeNull();
  });

  it("레이어를 넘기면 고른 레이어가 아니라 그 레이어를 살핀다", () => {
    let shown: string | null = null;
    const setError: Parameters<typeof refuseBlockedDrawingTarget>[1] = (next) => {
      shown = typeof next === "function" ? next(shown) : next;
    };
    setStudioActiveDrawingGroupId("locked");
    expect(refuseBlockedDrawingTarget(groups, setError)).toBe(true);
    expect(shown).not.toBeNull();
    expect(refuseBlockedDrawingTarget(groups, setError, "open")).toBe(false);
    expect(shown).toBeNull();
    expect(refuseBlockedDrawingTarget(groups, setError, null)).toBe(false);
    setStudioActiveDrawingGroupId("open");
    expect(refuseBlockedDrawingTarget(groups, setError, "hidden")).toBe(true);
    expect(shown).toContain("레이어 3");
  });
});
