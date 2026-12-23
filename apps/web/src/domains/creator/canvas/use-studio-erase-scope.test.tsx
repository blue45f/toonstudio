// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { setStudioPenErases } from "../brush/studio-pen-erase-store";
import { setStudioTransparentColorActive } from "../brush/studio-transparent-color-store";
import { createLayerGroup } from "../layer/layers";
import { setStudioActiveDrawingGroupId } from "../layer/studio-active-layer-target-store";
import { useStudioEraseScope } from "./use-studio-erase-scope";

import type { El } from "../studio-element-model";

const color = createLayerGroup("color", "채색");
const line = createLayerGroup("line", "선화");
const draw = (id: string, groupId: string) => ({ id, type: "draw", mode: "pen", groupId, points: [0, 0, 1, 1] }) as unknown as El;
const page = { groups: [color, line], elements: [draw("a", "color"), draw("b", "line")] };
type Input = Parameters<typeof useStudioEraseScope>[0];
const mount = (patch: Partial<Input> = {}) =>
  renderHook((input: Input) => useStudioEraseScope(input)?.folderId ?? null, {
    initialProps: { tool: "draw", drawMode: "pen", canPatchLayers: true, practice: null, ...page, ...patch },
  });

beforeEach(() => setStudioActiveDrawingGroupId("line"));
afterEach(() => {
  cleanup();
  setStudioTransparentColorActive(false);
  setStudioPenErases(false);
  setStudioActiveDrawingGroupId(null);
});

describe("지우는 동안 따로 합성해 보여 줄 레이어", () => {
  it("지우개를 들면 고른 레이어를, 고른 레이어를 바꾸면 그 레이어를 가리킨다", () => {
    const { result } = mount({ drawMode: "eraser" });
    expect(result.current).toBe("erase:line");
    act(() => setStudioActiveDrawingGroupId("color"));
    expect(result.current).toBe("erase:color");
    act(() => setStudioActiveDrawingGroupId(null));
    expect(result.current).toBeNull();
  });

  it("투명색으로 칠할 때와, 펜의 뒤쪽이나 단추로 지울 때도 가리킨다", () => {
    const { result } = mount();
    expect(result.current).toBeNull();
    act(() => setStudioTransparentColorActive(true));
    expect(result.current).toBe("erase:line");
    act(() => setStudioTransparentColorActive(false));
    expect(result.current).toBeNull();
    act(() => setStudioPenErases(true));
    expect(result.current).toBe("erase:line");
  });

  it("다른 도구를 쓰거나 레이어 설정을 바꿀 수 없으면 가리키지 않는다", () => {
    expect(mount({ tool: "select", drawMode: "eraser" }).result.current).toBeNull();
    expect(mount({ drawMode: "eraser", canPatchLayers: false }).result.current).toBeNull();
  });

  it("따라 그리기를 하는 동안에는 연습 레이어를 지운다", () => {
    const practice = { status: "active", targetGroupId: "color" } as Input["practice"];
    expect(mount({ drawMode: "eraser", practice }).result.current).toBe("erase:color");
    const finished = { status: "completed", targetGroupId: "color" } as Input["practice"];
    expect(mount({ drawMode: "eraser", practice: finished }).result.current).toBe("erase:line");
  });
});
