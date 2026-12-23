import { describe, expect, it } from "vitest";

import { createLayerGroup, type LayerGroup } from "./layers";
import {
  isWithinOneCompositeFolder,
  renewStudioCompositeFolders,
  setStudioGroupComposite,
  studioCompositeFolderLabel,
  studioGroupCompositeFolder,
} from "./studio-composite-folders";

const OUTER = { id: "outer", blendMode: "multiply" };
const INNER = { id: "inner", opacity: 0.5 };

/** 같은 바깥 폴더에 든 그룹 둘과 폴더 밖의 그룹 하나. */
function sharedGroups(): LayerGroup[] {
  return [
    { ...createLayerGroup("shade", "그림자"), compositePath: [OUTER] },
    { ...createLayerGroup("glow", "그림자 / 빛"), compositePath: [OUTER, INNER] },
    createLayerGroup("ink", "선화"),
  ];
}

function ids(prefix: string): () => string {
  let count = 0;
  return () => `${prefix}-${++count}`;
}

const paths = (groups: readonly LayerGroup[]) => groups.map(({ compositePath }) => compositePath);

describe("그룹을 담은 합성 폴더", () => {
  it("여러 겹이면 가장 안쪽을 보고, 없거나 읽을 수 없는 목록이면 통과 폴더로 본다", () => {
    const [shade, glow, ink] = sharedGroups();
    expect([shade, glow, ink].map((group) => group && studioGroupCompositeFolder(group))).toEqual([OUTER, INNER, null]);
    expect(studioGroupCompositeFolder({ ...createLayerGroup("broken", "틀린 목록"), compositePath: [{ id: "" }] })).toBeNull();
  });

  it.each([
    { folder: { id: "f" }, label: "보통" },
    { folder: { id: "f", blendMode: "multiply" }, label: "곱하기" },
    { folder: { id: "f", opacity: 0.355 }, label: "36%" },
    { folder: { id: "f", clipBelow: true }, label: "클리핑" },
    { folder: { id: "f", blendMode: "screen", opacity: 0.6, clipBelow: true }, label: "스크린 · 60% · 클리핑" },
  ])("$label 폴더를 짧게 적는다", ({ folder, label }) => {
    expect(studioCompositeFolderLabel(folder)).toBe(label);
  });

  it("요소가 같은 폴더에 들었는지는 그룹이 달라도 가장 안쪽 폴더로 본다", () => {
    const groups = [...sharedGroups(), { ...createLayerGroup("tone", "그림자 / 톤"), compositePath: [OUTER] }];
    const within = (...groupIds: (string | undefined)[]) => isWithinOneCompositeFolder(groupIds.map((groupId, index) => ({ id: `${index}`, groupId })), groups);
    expect(within("shade", "tone")).toBe(true);
    expect(within("ink", undefined)).toBe(true);
    expect(within("shade", "glow")).toBe(false);
    expect(within("shade", undefined)).toBe(false);
    expect(within("shade", "ink")).toBe(false);
  });
});

describe("합성 폴더 바꾸기", () => {
  it("통과 폴더였던 그룹에는 새 폴더를 만들고 다른 그룹은 그대로 둔다", () => {
    const groups = sharedGroups();
    const next = setStudioGroupComposite(groups, "ink", null, { blendMode: "screen", opacity: 0.4 }, ids("new"));
    expect(paths(next)).toEqual([[OUTER], [OUTER, INNER], [{ id: "new-1", blendMode: "screen", opacity: 0.4 }]]);
    expect(next.slice(0, 2)).toEqual(groups.slice(0, 2));
    expect(next[0]).toBe(groups[0]);
  });

  it("새 폴더는 그룹을 감싼 폴더들의 가장 안쪽에 만든다", () => {
    const next = setStudioGroupComposite(sharedGroups(), "shade", null, { clipBelow: true }, ids("new"));
    expect(paths(next)).toEqual([[OUTER, { id: "new-1", clipBelow: true }], [OUTER, INNER], undefined]);
  });

  it("같은 폴더를 적은 그룹을 모두 함께 바꾸고 적지 않은 칸은 남긴다", () => {
    const next = setStudioGroupComposite(sharedGroups(), "glow", "outer", { opacity: 0.25 }, ids("new"));
    const changed = { ...OUTER, opacity: 0.25 };
    expect(paths(next)).toEqual([[changed], [changed, INNER], undefined]);
  });

  it("기본값으로 되돌린 칸은 지우고, 불투명도는 0 아래로 내려가지 않는다", () => {
    const reset = setStudioGroupComposite(sharedGroups(), "glow", "inner", { blendMode: "source-over", opacity: 1, clipBelow: false }, ids("new"));
    expect(paths(reset)[1]).toEqual([OUTER, { id: "inner" }]);
    const clamped = setStudioGroupComposite(sharedGroups(), "glow", "inner", { opacity: -2 }, ids("new"));
    expect(paths(clamped)[1]).toEqual([OUTER, { id: "inner", opacity: 0 }]);
  });

  it("통과로 되돌리면 그 폴더를 적은 그룹 모두에서 지우고, 남은 폴더가 없으면 칸도 지운다", () => {
    const next = setStudioGroupComposite(sharedGroups(), "shade", "outer", null, ids("new"));
    expect(next[0]).toEqual(createLayerGroup("shade", "그림자"));
    expect("compositePath" in (next[0] ?? {})).toBe(false);
    expect(paths(next)).toEqual([undefined, [INNER], undefined]);
  });

  it("없는 그룹이나 그 그룹의 것이 아닌 폴더를 고르면 받은 배열을 그대로 돌려준다", () => {
    const groups = sharedGroups();
    expect(setStudioGroupComposite(groups, "shade", "inner", { opacity: 0.1 }, ids("new"))).toBe(groups);
    expect(setStudioGroupComposite(groups, "missing", "outer", { opacity: 0.1 }, ids("new"))).toBe(groups);
    expect(setStudioGroupComposite(groups, "ink", null, null, ids("new"))).toBe(groups);
  });
});

describe("붙여넣는 그룹의 합성 폴더", () => {
  it("원본과 다른 id를 주되 함께 붙여넣은 그룹끼리는 같은 폴더로 남긴다", () => {
    const renewed = new Map<string, string>();
    const createId = ids("copy");
    const source = sharedGroups();
    const pasted = source.map((group) => renewStudioCompositeFolders(group, renewed, createId));
    expect(paths(pasted)).toEqual([
      [{ ...OUTER, id: "copy-1" }],
      [{ ...OUTER, id: "copy-1" }, { ...INNER, id: "copy-2" }],
      undefined,
    ]);
    expect(source).toEqual(sharedGroups());
  });

  it("읽을 수 없는 목록은 옮기지 않는다", () => {
    const broken: LayerGroup = { ...createLayerGroup("broken", "틀린 목록"), compositePath: [{ id: "a" }, { id: "a" }] };
    expect(renewStudioCompositeFolders(broken, new Map(), ids("copy"))).toEqual(createLayerGroup("broken", "틀린 목록"));
  });
});
