import { describe, expect, it } from "vitest";

import {
  analyzeBranchingCounterfactual,
  projectBranchingToStoryworld,
  rankBranchingRouteFrontier,
} from "./branching-storyworld-bridge";
import type { BranchingCuttoonGraph } from "./model";

function sampleGraph(): BranchingCuttoonGraph {
  return {
    title: "갈림길 인과",
    startNodeId: "start",
    cuts: [],
    nodes: [
      {
        id: "start",
        kind: "start",
        title: "시작",
        cutIds: [],
        choices: [
          { id: "c1", label: "정면 돌파", targetNodeId: "mid" },
          { id: "c2", label: "우회 경로", targetNodeId: "end2" },
        ],
      },
      {
        id: "mid",
        kind: "scene",
        title: "중간 위기",
        cutIds: [],
        choices: [{ id: "c3", label: "마무리", targetNodeId: "end1" }],
      },
      { id: "end1", kind: "ending", title: "진엔딩", cutIds: [], choices: [] },
      { id: "end2", kind: "ending", title: "서브엔딩", cutIds: [], choices: [] },
    ],
  };
}

describe("branching-storyworld-bridge 반사실·파레토 연동", () => {
  it("분기 그래프를 StoryworldProject 로 투영하고 순환 간선을 의존성에서 제외한다", () => {
    const graph = sampleGraph();
    const withLoop: BranchingCuttoonGraph = {
      ...graph,
      nodes: graph.nodes.map((node) =>
        node.id === "mid"
          ? {
              ...node,
              choices: [
                ...node.choices,
                { id: "back", label: "되돌아가기", targetNodeId: "start" },
              ],
            }
          : node,
      ),
    };
    const project = projectBranchingToStoryworld(withLoop);
    expect(project.scenes).toHaveLength(4);
    const startScene = project.scenes.find((s) => s.id === "start");
    expect(startScene?.dependsOnSceneIds).toEqual([]);
    const midScene = project.scenes.find((s) => s.id === "mid");
    expect(midScene?.dependsOnSceneIds).toContain("start");
  });

  it("노드 비활성화 시 simulateStoryworldCounterfactual 로 영향 장면을 계산한다", () => {
    const summary = analyzeBranchingCounterfactual(sampleGraph(), "mid");
    expect(summary.targetNodeId).toBe("mid");
    expect(summary.impactedSceneIds).toContain("mid");
    expect(summary.impactedSceneIds).toContain("end1");
    expect(typeof summary.scoreDelta).toBe("number");
  });

  it("시작 장면 선택지들에 대해 파레토 프런티어 순위를 계산한다", () => {
    const frontier = rankBranchingRouteFrontier(sampleGraph());
    expect(frontier).toHaveLength(2);
    expect(frontier.some((item) => item.frontier)).toBe(true);
  });
});
