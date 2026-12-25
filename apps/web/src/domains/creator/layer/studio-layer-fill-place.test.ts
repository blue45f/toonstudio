import { describe, expect, it } from "vitest";

import { newStudioLayerId } from "./studio-layer-age";
import { insertStudioFillIntoLayer, resolveStudioFillLayerId } from "./studio-layer-fill-place";

import type { El } from "../studio-element-model";

const el = (id: string, groupId?: string) => ({ id, type: "draw", groupId }) as unknown as El;
const shape = (elements: readonly El[]) => elements.map(({ id, groupId }) => (groupId ? `${groupId}:${id}` : id)).join(" ");
const fill = el("fill");

describe("칠한 색이 들어갈 레이어", () => {
  const groups = [{ id: "one" }, { id: "two" }];
  it("칠한 뒤 다른 레이어를 골라도 칠할 때의 레이어에 넣는다", () => {
    expect(resolveStudioFillLayerId("one", groups, "two")).toBe("one");
    expect(resolveStudioFillLayerId("one", groups, undefined)).toBe("one");
  });
  it("레이어 밖에서 칠했으면 레이어 밖에 둔다", () => {
    expect(resolveStudioFillLayerId(null, groups, "two")).toBeUndefined();
  });
  it("칠한 레이어가 지워졌거나 기억한 것이 없으면 지금 고른 레이어에 넣는다", () => {
    expect(resolveStudioFillLayerId("gone", groups, "two")).toBe("two");
    expect(resolveStudioFillLayerId(undefined, groups, "two")).toBe("two");
    expect(resolveStudioFillLayerId("one", undefined, undefined)).toBeUndefined();
  });
});

describe("채우기 결과의 자리", () => {
  it("대상이 없으면 선화 바로 아래, 레이어 밖에 놓는다", () => {
    expect(shape(insertStudioFillIntoLayer([el("bg"), el("ink", "line")], fill, 1, undefined))).toBe("bg fill line:ink");
  });
  it("선화 아래에 있는 채색 레이어를 고르면 그 레이어의 맨 위에 들어간다", () => {
    expect(shape(insertStudioFillIntoLayer([el("p1", "paint"), el("p2", "paint"), el("ink", "line")], fill, 2, "paint")))
      .toBe("paint:p1 paint:p2 paint:fill line:ink");
  });
  it("선화 레이어를 고르면 선을 덮지 않고, 다시 채워도 앞서 채운 색 위·선 아래에 들어간다", () => {
    const once = insertStudioFillIntoLayer([el("ink", "line"), el("ink2", "line")], fill, 0, "line");
    expect(shape(once)).toBe("line:fill line:ink line:ink2");
    expect(shape(insertStudioFillIntoLayer(once, el("more"), 1, "line"))).toBe("line:fill line:more line:ink line:ink2");
  });
  it("빈 레이어면 첫 획과 같은 자리에 들어간다", () => {
    const [paint, line, top] = [newStudioLayerId(), newStudioLayerId(), newStudioLayerId()];
    const page = [el("ink", line)];
    expect(insertStudioFillIntoLayer(page, fill, 0, paint).map(({ id }) => id)).toEqual(["fill", "ink"]);
    expect(insertStudioFillIntoLayer(page, fill, 0, top).map(({ id }) => id)).toEqual(["ink", "fill"]);
  });
  it("밑그림만 든 레이어에 채운 색도 밑그림이다", () => {
    const rough = { ...el("sketch", "draft"), layerRole: "rough" } as El;
    const roleOf = (elements: readonly El[]) => elements.find(({ id }) => id === "fill")?.layerRole;
    expect(roleOf(insertStudioFillIntoLayer([rough], fill, 1, "draft"))).toBe("rough");
    expect(roleOf(insertStudioFillIntoLayer([rough, el("ink", "draft")], fill, 1, "draft"))).toBeUndefined();
  });
});
