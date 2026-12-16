import { describe, expect, it } from "vitest";
import {
  addStoryMapNode,
  addStoryMapRelation,
  createStoryStructureMap,
} from "./story-structure-map-model";
import {
  outlineToStoryMap,
  parseStoryStructureMap,
  serializeStoryStructureMap,
  storyMapToEpisodeCuts,
  storyMapToOutline,
} from "./story-structure-map-io";

function sampleMap() {
  let map = createStoryStructureMap("밤의 서점");
  const episodeId = map.nodes[1]?.id ?? "";
  const sceneId = map.nodes[2]?.id ?? "";
  map = addStoryMapNode(map, { id: "scene2", parentId: episodeId, title: "닫힌 문", memo: "열쇠를 찾는다" });
  map = addStoryMapNode(map, { id: "hero", parentId: sceneId, kind: "character", title: "미나" });
  map = addStoryMapNode(map, { id: "shop", parentId: sceneId, kind: "place", title: "서점" });
  map = addStoryMapNode(map, { id: "note", parentId: sceneId, kind: "memo", title: "복선", memo: "낡은 열쇠" });
  map = addStoryMapRelation(map, { id: "rel1", fromId: sceneId, toId: "scene2", label: "열쇠 회수" });
  return map;
}

describe("구조 지도 내보내기·가져오기", () => {
  it("JSON으로 내보내고 그대로 읽어 온다", () => {
    const map = sampleMap();
    const parsed = parseStoryStructureMap(serializeStoryStructureMap(map));
    expect(parsed?.nodes).toHaveLength(map.nodes.length);
    expect(parsed?.relations[0]?.label).toBe("열쇠 회수");
    expect(parseStoryStructureMap("깨진 json")).toBeNull();
    expect(parseStoryStructureMap("{}")).toBeNull();
  });

  it("개요 텍스트로 내보내고 다시 읽으면 구조가 유지된다", () => {
    const outline = storyMapToOutline(sampleMap());
    expect(outline).toContain("- [작품] 밤의 서점");
    expect(outline).toContain("    - [장면] 첫 장면");
    expect(outline).toContain("연결: 첫 장면 → 닫힌 문 (열쇠 회수)");
    const restored = outlineToStoryMap(outline);
    // 개요는 깊이 우선 순서라 장면 아래 노드가 형제 장면보다 먼저 온다.
    expect(restored?.nodes.map((node) => node.title)).toEqual([
      "밤의 서점",
      "1화",
      "첫 장면",
      "미나",
      "서점",
      "복선",
      "닫힌 문",
    ]);
    expect(restored?.relations[0]?.label).toBe("열쇠 회수");
    const scene2 = restored?.nodes.find((node) => node.title === "닫힌 문");
    expect(scene2?.memo).toBe("열쇠를 찾는다");
  });

  it("종류 표기가 없는 개요는 깊이로 종류를 짐작한다", () => {
    const map = outlineToStoryMap("- 작품\n  - 1화\n    - 장면 하나\n      - 메모 하나");
    expect(map?.nodes.map((node) => node.kind)).toEqual([
      "work",
      "episode",
      "scene",
      "memo",
    ]);
    expect(outlineToStoryMap("   \n")).toBeNull();
  });

  it("장면을 회차 컷 목록으로 바꾼다", () => {
    const groups = storyMapToEpisodeCuts(sampleMap());
    expect(groups).toHaveLength(1);
    expect(groups[0]?.episodeTitle).toBe("1화");
    expect(groups[0]?.cuts.map((cut) => cut.title)).toEqual(["첫 장면", "닫힌 문"]);
    expect(groups[0]?.cuts[0]?.characters).toEqual(["미나"]);
    expect(groups[0]?.cuts[0]?.places).toEqual(["서점"]);
    expect(groups[0]?.cuts[0]?.memo).toContain("복선: 낡은 열쇠");
    expect(groups[0]?.cuts[1]?.order).toBe(2);
  });

  it("회차 밖 장면은 따로 모은다", () => {
    let map = createStoryStructureMap("작품");
    map = addStoryMapNode(map, { id: "loose", parentId: null, kind: "scene", title: "떠도는 장면" });
    const groups = storyMapToEpisodeCuts(map);
    expect(groups[groups.length - 1]?.episodeTitle).toBe("회차 없음");
    expect(groups[groups.length - 1]?.cuts[0]?.title).toBe("떠도는 장면");
  });
});
