import { describe, expect, it } from "vitest";

import { studioClipTree, type StudioClipNode } from "./studio-clip-run";

import type { StudioCompositeFolder } from "./studio-composite-folder";

/** `-` 클리핑 안 함, `c` 클리핑. 뒤에 붙은 글자는 그룹이다. */
const plain = (item: string) => ({ clipped: item.startsWith("c"), groupId: item.slice(1) || null });
/** 합성 폴더에 든 요소. 폴더는 바깥부터 적고, 앞에 `c`가 붙은 폴더는 클리핑된 폴더다. */
const inside = (item: string, ...path: string[]) => ({
  ...plain(item),
  folders: path.map((name): StudioCompositeFolder => (name.startsWith("c:") ? { id: name.slice(2), clipBelow: true } : { id: name })),
});
/** 요소는 위치로, 폴더는 `이름(처음-끝)`으로 적는다. */
const label = (node: StudioClipNode | null): string | null => {
  if (node === null) return null;
  return node.kind === "item" ? `${node.index}` : `${node.folder.id}(${node.first}-${node.last})`;
};
type Items = Parameters<typeof studioClipTree>[0];
const bases = (items: Items) => studioClipTree(items).items.map(({ base }) => label(base));
/** 폴더마다 품은 것과 기준. `이름 < 기준 [품은 것]`. */
const outline = (nodes: readonly StudioClipNode[]): string[] => nodes.map((node) => {
  const base = node.base ? ` < ${label(node.base)}` : "";
  return node.kind === "item" ? `${node.index}${base}` : `${node.folder.id}${base} [${outline(node.children).join(", ")}]`;
});

describe("합성 폴더가 없는 요소의 기준", () => {
  it("잇달아 놓인 클리핑 요소는 모두 묶음 바로 아래 요소를 기준으로 삼는다", () => {
    expect(bases(["-", "c", "c", "c", "-", "c"].map(plain))).toEqual([null, "0", "0", "0", null, "4"]);
  });

  it("맨 아래에서 시작한 묶음에는 기준이 없다", () => {
    expect(bases(["c", "c", "-", "c"].map(plain))).toEqual([null, null, null, "2"]);
  });

  it("묶음은 그룹 경계를 넘지 않고, 경계 아래에 클리핑 요소가 있으면 그 요소가 기준이다", () => {
    expect(bases(["-a", "ca", "cb", "cb"].map(plain))).toEqual([null, "0", "1", "1"]);
    expect(bases(["-", "ca", "ca", "c"].map(plain))).toEqual([null, "0", "0", "2"]);
  });

  it("요소가 많아도 한 번만 훑는다", () => {
    const result = bases(Array.from({ length: 20_000 }, (_, index) => ({ clipped: index > 0, groupId: null })));
    expect(result[0]).toBeNull();
    expect(new Set(result.slice(1))).toEqual(new Set(["0"]));
  });
});

describe("합성 폴더", () => {
  it("이어진 요소를 폴더에 나눠 담고, 겹친 폴더는 안쪽까지 나눈다", () => {
    const tree = studioClipTree([plain("-"), inside("-a", "가"), inside("-b", "가", "나"), inside("-b", "가", "나"), inside("-c", "가"), plain("-")]);
    expect(outline(tree.roots)).toEqual(["0", "가 [1, 나 [2, 3], 4]", "5"]);
    expect(tree.items.map(({ index }) => index)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(tree.items.map(({ parent }) => label(parent))).toEqual([null, "가(1-4)", "나(2-3)", "나(2-3)", "가(1-4)", null]);
  });

  it("같은 폴더라도 다른 것이 끼면 두 장으로 나뉜다", () => {
    expect(outline(studioClipTree([inside("-a", "가"), plain("-"), inside("-b", "가")]).roots)).toEqual(["가 [0]", "1", "가 [2]"]);
    expect(outline(studioClipTree([inside("-", "가", "나"), inside("-", "다", "나")]).roots)).toEqual(["가 [나 [0]]", "다 [나 [1]]"]);
  });

  it("폴더를 합친 한 장이 그 위에 잇달아 놓인 클리핑 요소의 기준이다", () => {
    expect(bases([plain("-"), inside("-a", "가"), inside("-b", "가"), plain("c"), plain("c")])).toEqual([null, null, null, "가(1-2)", "가(1-2)"]);
  });

  it("클리핑된 폴더는 묶음에 들고, 그 위의 클리핑 요소는 묶음의 기준을 따른다", () => {
    const tree = studioClipTree([plain("-"), plain("c"), inside("-a", "c:가"), inside("-a", "c:가"), plain("c"), inside("-b", "c:나")]);
    expect(outline(tree.roots)).toEqual(["0", "1 < 0", "가 < 0 [2, 3]", "4 < 0", "나 < 0 [5]"]);
  });

  it("폴더 안에 든 것은 폴더 밖의 것을 기준으로 삼지 않는다", () => {
    const tree = studioClipTree([plain("-"), inside("ca", "가"), inside("ca", "가"), inside("-a", "가"), inside("cb", "가", "c:나")]);
    expect(outline(tree.roots)).toEqual(["0", "가 [1, 2, 3, 나 < 3 [4]]"]);
  });

  it("맨 아래에 놓인 클리핑된 폴더에는 기준이 없다", () => {
    expect(outline(studioClipTree([inside("-a", "c:가"), plain("c")]).roots)).toEqual(["가 [0]", "1"]);
  });

  it("그룹 경계의 규칙은 합성 폴더 밖의 요소끼리만 쓴다", () => {
    // 폴더 안에서는 그룹이 바뀌어도 묶음이 이어진다.
    expect(bases([inside("-a", "가"), inside("ca", "가"), inside("cb", "가")])).toEqual([null, "0", "0"]);
    // 그룹 사이에 클리핑된 폴더가 끼어도 묶음이 이어진다.
    expect(bases([plain("-a"), plain("ca"), inside("-b", "c:가"), plain("cc")])).toEqual([null, "0", null, "0"]);
  });

  it("바로 아래에 놓인 것을 요소와 폴더 어느 쪽이든 알려 준다", () => {
    const { items } = studioClipTree([plain("-"), inside("-", "가"), inside("-", "가"), plain("-")]);
    expect(items.map(({ below }) => label(below))).toEqual([null, null, "1", "가(1-2)"]);
  });
});
