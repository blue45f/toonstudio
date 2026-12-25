/** `.clip` 폴더를 Studio 레이어 그룹으로 옮기는 규칙. */
import { describe, expect, it } from "vitest";
import type { ClipLayer } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import { hasContiguousLayerGroups, type LayerGroup } from "../layer/layers";
import type { El } from "../studio-element-model";
import { clipIds, clipLayer } from "./clip-convert-test-kit";
import { clipEnclosingFolders, clipFolderGroup, createClipGroups, isClipFillReference, splitClipGroupRuns } from "./clip-folder-groups";

const element = (id: string, groupId?: string): El => ({ id, type: "draw", points: [0, 0], stroke: "#000000", strokeWidth: 1, groupId });
const group = (id: string): LayerGroup => ({ id, name: `폴더 ${id}`, collapsed: true, hidden: true, locked: false });

describe("clipFolderGroup", () => {
  const layers = [
    clipLayer({ index: 0, kind: "folder", name: "1화" }),
    clipLayer({ index: 1, kind: "frame-folder", name: " ", parentIndex: 0 }),
    clipLayer({ index: 2, kind: "folder", name: "선", parentIndex: 1 }),
    clipLayer({ index: 3, kind: "raster", name: "펜", parentIndex: 2 }),
  ];

  it("참조로 둔 폴더 안의 레이어도 참조다", () => {
    const marked = (index: number) => layers.map((layer) => (layer.index === index ? { ...layer, fillReference: true } : layer));
    const references = (index: number) => marked(index).filter((layer, _at, all) => isClipFillReference(all, layer)).map((layer) => layer.index);
    expect(references(3)).toEqual([3]);
    expect(references(1)).toEqual([1, 2, 3]);
    expect(layers.some((layer) => isClipFillReference(layers, layer))).toBe(false);
  });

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

  it("레이어 하나의 그룹은 레이어처럼 보이게 접어 둔다", () => {
    expect(clipFolderGroup(layers, layers[3]!, "g")).toEqual({ id: "g", name: "1화 / 폴더 / 선 / 펜", collapsed: true, hidden: false, locked: false });
    const unnamed = [clipLayer({ index: 0, kind: "raster", name: "", editLocked: true, visible: false, effectiveVisible: false })];
    expect(clipFolderGroup(unnamed, unnamed[0]!, "g")).toEqual({ id: "g", name: "레이어", collapsed: true, hidden: true, locked: true });
  });

  it("이름에 든 제어 문자는 빈칸으로 바꾼다. 실시간 공동 편집은 그런 이름을 받지 않는다", () => {
    const named = [clipLayer({ index: 0, kind: "folder", name: "1화\r\n배경\u0085" }), clipLayer({ index: 1, kind: "folder", name: "\t\n", parentIndex: 0 })];
    expect(clipFolderGroup(named, named[1]!, "g").name).toBe("1화 배경  / 폴더");
  });

  it("긴 이름은 안쪽 이름이 남게 앞을 잘라 200자로 맞춘다", () => {
    const nameOf = (outer: number): string => {
      const long = [clipLayer({ index: 0, kind: "folder", name: "바".repeat(outer) }), clipLayer({ index: 1, kind: "folder", name: "안쪽", parentIndex: 0 })];
      return clipFolderGroup(long, long[1]!, "g").name;
    };
    expect(nameOf(195)).toBe(`${"바".repeat(195)} / 안쪽`);
    expect(nameOf(196)).toBe(`…${"바".repeat(194)} / 안쪽`);
    expect([nameOf(195), nameOf(196), nameOf(5_000)].map(({ length }) => length)).toEqual([200, 200, 200]);
  });
});

describe("createClipGroups", () => {
  const layers = [
    clipLayer({ index: 0, kind: "folder", name: "바깥" }),
    clipLayer({ index: 1, kind: "folder", name: "보통", parentIndex: 0 }),
    clipLayer({ index: 2, kind: "folder", name: "안쪽", parentIndex: 1 }),
    clipLayer({ index: 3, kind: "vector", name: "선", parentIndex: 2 }),
    clipLayer({ index: 4, kind: "folder", name: "다른" }),
  ];
  const [outer, plain, inner, line, other] = layers as [ClipLayer, ClipLayer, ClipLayer, ClipLayer, ClipLayer];

  it("폴더마다 그룹을 하나씩 만들고, 바깥의 합성 폴더부터 차례로 적는다. 같은 폴더는 어느 그룹에서나 ID가 같다", () => {
    const asked: number[] = [];
    const laidOf = ({ index }: ClipLayer) => {
      asked.push(index);
      return index === 0 ? { opacity: 0.5 } : { blendMode: "multiply", clipBelow: true };
    };
    const groups = createClipGroups({ layers, composed: new Set([0, 2]), laidOf, createId: clipIds() });
    const ids = [groups.idOf(inner), groups.idOf(plain), groups.idOf(outer), groups.idOf(other)];
    expect(ids).toEqual(["id-1", "id-2", "id-3", "id-4"]);
    expect(groups.idOf(inner)).toBe("id-1");
    // 얹는 값은 변환이 끝나야 정해진다.
    expect(asked).toEqual([]);

    const made = groups.finish();
    expect([...made.keys()]).toEqual(ids);
    const [first, second] = made.get("id-1")!.compositePath!;
    expect(first).toEqual({ id: expect.any(String), opacity: 0.5 });
    expect(second).toEqual({ id: expect.any(String), blendMode: "multiply", clipBelow: true });
    expect(new Set([...ids, first!.id, second!.id]).size).toBe(6);
    expect(made.get("id-2")?.compositePath).toEqual([first]);
    expect(made.get("id-3")?.compositePath).toEqual([first]);
    expect(made.get("id-4")).toEqual(clipFolderGroup(layers, other, "id-4"));
    expect(asked).toEqual([0, 2]);
  });

  it("레이어의 그룹에는 바깥의 합성 폴더 다음에 레이어 자신을 적는다. 부를 때마다 새로 만든다", () => {
    const groups = createClipGroups({ layers, composed: new Set([0]), laidOf: () => ({}), createId: clipIds() });
    const ids = [groups.createFor(line, { opacity: 0.4 }), groups.createFor(line, {})];
    const made = groups.finish();
    const paths = ids.map((id) => made.get(id)!.compositePath!);
    expect(paths.map((path) => path.map(({ id: _id, ...laid }) => laid))).toEqual([[{}, { opacity: 0.4 }], [{}, {}]]);
    expect(paths[0]![0]!.id).toBe(paths[1]![0]!.id);
    expect(paths[0]![1]!.id).not.toBe(paths[1]![1]!.id);
    expect(made.get(ids[0]!)).toMatchObject({ name: "바깥 / 보통 / 안쪽 / 선", collapsed: true });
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

  it("끊긴 그룹에도 같은 합성 폴더를 적어, 나뉜 그룹이 한 장으로 합쳐진다", () => {
    const compositePath = [{ id: "f", opacity: 0.5 }];
    const { groups } = splitClipGroupRuns([element("1", "a"), element("2", "b"), element("3", "a")], new Map([["a", { ...group("a"), compositePath }], ["b", { ...group("b"), compositePath }]]), clipIds());
    expect(groups.map((entry) => [entry.id, entry.compositePath])).toEqual([["a", compositePath], ["b", compositePath], ["id-1", compositePath]]);
  });

  it("끊기지 않은 요소는 그대로 돌려준다", () => {
    const input = [element("1", "a"), element("2", "a"), element("3")];
    const { elements } = splitClipGroupRuns(input, new Map([["a", group("a")]]), clipIds());
    elements.forEach((entry, index) => expect(entry).toBe(input[index]));
  });
});
