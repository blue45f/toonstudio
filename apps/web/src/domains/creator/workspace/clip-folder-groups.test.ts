/** `.clip` 폴더를 Studio 레이어 그룹으로 옮기는 규칙. */
import { describe, expect, it } from "vitest";
import { hasContiguousLayerGroups, type LayerGroup } from "../layer/layers";
import type { El } from "../studio-element-model";
import { clipIds, clipLayer } from "./clip-convert-test-kit";
import { clipEnclosingFolders, clipFolderGroup, splitClipGroupRuns } from "./clip-folder-groups";

const element = (id: string, groupId?: string): El => ({ id, type: "draw", points: [0, 0], stroke: "#000000", strokeWidth: 1, groupId });
const group = (id: string): LayerGroup => ({ id, name: `폴더 ${id}`, collapsed: true, hidden: true, locked: false });

describe("clipFolderGroup", () => {
  const layers = [
    clipLayer({ index: 0, kind: "folder", name: "1화" }),
    clipLayer({ index: 1, kind: "frame-folder", name: " ", parentIndex: 0 }),
    clipLayer({ index: 2, kind: "folder", name: "선", parentIndex: 1 }),
    clipLayer({ index: 3, kind: "raster", name: "펜", parentIndex: 2 }),
  ];

  it("레이어가 든 폴더를 안쪽부터 찾는다", () => {
    expect(clipEnclosingFolders(layers, layers[3]!).map(({ index }) => index)).toEqual([2, 1, 0]);
    expect(clipEnclosingFolders(layers, layers[0]!)).toEqual([]);
  });

  it("그룹 이름에 폴더 경로를 적고, 이름이 빈 폴더는 폴더라고 적는다", () => {
    expect(clipFolderGroup(layers, layers[2]!, "g")).toEqual({ id: "g", name: "1화 / 폴더 / 선", collapsed: false, hidden: false, locked: false });
  });

  it("숨김·접힘·잠금은 바깥 폴더의 것까지 따른다", () => {
    const hidden = [
      clipLayer({ index: 0, kind: "folder", visible: false, effectiveVisible: false, folderCollapsed: true, editLocked: true }),
      clipLayer({ index: 1, kind: "folder", effectiveVisible: false, parentIndex: 0 }),
      clipLayer({ index: 2, kind: "folder" }),
    ];
    expect(clipFolderGroup(hidden, hidden[1]!, "g")).toMatchObject({ collapsed: true, hidden: true, locked: true });
    expect(clipFolderGroup(hidden, hidden[2]!, "g")).toMatchObject({ collapsed: false, hidden: false, locked: false });
  });
});

describe("splitClipGroupRuns", () => {
  it("구간이 끊긴 그룹은 이름과 상태가 같은 새 그룹으로 잇는다", () => {
    const folders = new Map([["a", group("a")], ["b", group("b")], ["빈 폴더", group("빈 폴더")]]);
    const { elements, groups } = splitClipGroupRuns([element("1", "a"), element("2", "a"), element("3", "b"), element("4", "a"), element("5"), element("6", "a"), element("7", "b")], folders, clipIds());

    expect(elements.map((entry) => entry.groupId)).toEqual(["a", "a", "b", "id-1", undefined, "id-2", "id-3"]);
    expect(hasContiguousLayerGroups(elements)).toBe(true);
    expect(groups).toEqual([group("a"), group("b"), { ...group("a"), id: "id-1" }, { ...group("a"), id: "id-2" }, { ...group("b"), id: "id-3" }]);
  });

  it("끊기지 않은 요소는 그대로 돌려준다", () => {
    const input = [element("1", "a"), element("2", "a"), element("3")];
    const { elements } = splitClipGroupRuns(input, new Map([["a", group("a")]]), clipIds());
    elements.forEach((entry, index) => expect(entry).toBe(input[index]));
  });
});
