import { describe, expect, it } from "vitest";
import {
  addStoryMapNode,
  addStoryMapRelation,
  createStoryStructureMap,
  normalizeStoryStructureMap,
  removeStoryMapNode,
  reorderStoryMapNode,
  reparentStoryMapNode,
  toggleStoryMapCollapsed,
  visibleStoryMapNodeIds,
} from "./story-structure-map-model";
import {
  applyStoryMapAutoLayout,
  layoutStoryStructureMap,
  storyMapEdgePath,
} from "./story-structure-map-layout";

describe("구조 지도 모델", () => {
  it("작품·회차·장면으로 시작한다", () => {
    const map = createStoryStructureMap("밤의 서점");
    expect(map.nodes.map((node) => node.kind)).toEqual(["work", "episode", "scene"]);
    expect(map.nodes[0]?.title).toBe("밤의 서점");
    expect(map.nodes[1]?.parentId).toBe(map.nodes[0]?.id);
  });

  it("자식을 붙이면 부모 종류에 맞는 기본 종류가 된다", () => {
    let map = createStoryStructureMap("작품");
    const workId = map.nodes[0]?.id ?? "";
    const sceneId = map.nodes[2]?.id ?? "";
    map = addStoryMapNode(map, { id: "ep2", parentId: workId, title: "2화" });
    map = addStoryMapNode(map, { id: "memo1", parentId: sceneId, title: "복선" });
    expect(map.nodes.find((node) => node.id === "ep2")?.kind).toBe("episode");
    expect(map.nodes.find((node) => node.id === "memo1")?.kind).toBe("memo");
    // 중복 id와 없는 부모는 무시한다
    expect(addStoryMapNode(map, { id: "ep2", parentId: workId })).toBe(map);
    expect(addStoryMapNode(map, { id: "x", parentId: "없음" })).toBe(map);
  });

  it("접으면 자손이 숨고, 접힌 부모에 자식을 붙이면 펼쳐진다", () => {
    let map = createStoryStructureMap("작품");
    const episodeId = map.nodes[1]?.id ?? "";
    map = toggleStoryMapCollapsed(map, episodeId);
    expect(visibleStoryMapNodeIds(map).size).toBe(2);
    map = addStoryMapNode(map, { id: "scene2", parentId: episodeId, title: "둘째 장면" });
    expect(visibleStoryMapNodeIds(map).size).toBe(4);
  });

  it("삭제하면 자손과 걸린 연결선이 함께 사라진다", () => {
    let map = createStoryStructureMap("작품");
    const episodeId = map.nodes[1]?.id ?? "";
    const sceneId = map.nodes[2]?.id ?? "";
    map = addStoryMapNode(map, { id: "hero", parentId: null, kind: "character", title: "미나" });
    map = addStoryMapRelation(map, {
      id: "rel1",
      fromId: sceneId,
      toId: "hero",
      label: "등장",
    });
    map = removeStoryMapNode(map, episodeId);
    expect(map.nodes.map((node) => node.id)).not.toContain(sceneId);
    expect(map.relations).toHaveLength(0);
  });

  it("형제 순서를 바꾸고, 자손 아래로는 옮기지 못한다", () => {
    let map = createStoryStructureMap("작품");
    const workId = map.nodes[0]?.id ?? "";
    const episodeId = map.nodes[1]?.id ?? "";
    const sceneId = map.nodes[2]?.id ?? "";
    map = addStoryMapNode(map, { id: "ep2", parentId: workId, title: "2화" });
    map = reorderStoryMapNode(map, "ep2", -1);
    const episodes = map.nodes.filter((node) => node.parentId === workId);
    expect(episodes.map((node) => node.id)).toEqual(["ep2", episodeId]);
    expect(reparentStoryMapNode(map, episodeId, sceneId)).toBe(map);
    const moved = reparentStoryMapNode(map, sceneId, "ep2");
    expect(moved.nodes.find((node) => node.id === sceneId)?.parentId).toBe("ep2");
  });

  it("깨진 입력을 다듬는다: 중복·없는 부모·순환·없는 연결 대상", () => {
    const map = normalizeStoryStructureMap({
      nodes: [
        { id: "a", parentId: "b", kind: "work", title: "A" },
        { id: "b", parentId: "a", kind: "episode", title: "B" },
        { id: "a", parentId: null, kind: "scene", title: "중복" },
        { id: "c", parentId: "없는부모", kind: "이상한종류", title: "C" },
        "노드 아님",
      ],
      relations: [
        { id: "r1", fromId: "a", toId: "c", label: "연결" },
        { id: "r2", fromId: "a", toId: "없음", label: "" },
      ],
    });
    expect(map.nodes.map((node) => node.id)).toEqual(["a", "b", "c"]);
    expect(map.nodes.find((node) => node.id === "c")?.parentId).toBeNull();
    expect(map.nodes.find((node) => node.id === "c")?.kind).toBe("memo");
    // 순환은 최소 한쪽이 루트로 끊긴다
    const parents = map.nodes.map((node) => node.parentId);
    expect(parents).toContain(null);
    expect(map.relations.map((relation) => relation.id)).toEqual(["r1"]);
  });
});

describe("구조 지도 자동 배치", () => {
  it("깊이만큼 오른쪽으로, 잎은 세로로 쌓인다", () => {
    let map = createStoryStructureMap("작품");
    const episodeId = map.nodes[1]?.id ?? "";
    map = addStoryMapNode(map, { id: "scene2", parentId: episodeId, title: "둘째 장면" });
    const layout = layoutStoryStructureMap(map);
    const byId = new Map(layout.placed.map((entry) => [entry.node.id, entry]));
    const work = byId.get(map.nodes[0]?.id ?? "");
    const scene1 = byId.get(map.nodes[2]?.id ?? "");
    const scene2 = byId.get("scene2");
    expect(work?.x).toBe(0);
    expect(scene1?.x).toBeGreaterThan(work?.x ?? 0);
    expect(scene2?.y).toBeGreaterThan(scene1?.y ?? 0);
    // 부모는 자식들 가운데
    const episode = byId.get(episodeId);
    const midY = ((scene1?.y ?? 0) + (scene2?.y ?? 0)) / 2;
    expect(episode?.y).toBeCloseTo(midY, 5);
    expect(layout.width).toBeGreaterThan(scene1?.x ?? 0);
  });

  it("접힌 가지는 배치에서 빠지고, 자동 배치는 좌표를 써 넣는다", () => {
    let map = createStoryStructureMap("작품");
    map = toggleStoryMapCollapsed(map, map.nodes[1]?.id ?? "");
    expect(layoutStoryStructureMap(map).placed).toHaveLength(2);
    const laid = applyStoryMapAutoLayout(map);
    expect(laid.nodes.every((node) => node.x !== null || node.collapsed === false)).toBe(true);
    expect(laid.nodes[0]?.x).toBe(0);
  });

  it("간선 경로는 부모 오른쪽에서 자식 왼쪽으로 간다", () => {
    const path = storyMapEdgePath({ x: 0, y: 0 }, { x: 300, y: 80 });
    expect(path.startsWith("M 184 28")).toBe(true);
    expect(path.endsWith("300 108")).toBe(true);
  });
});
