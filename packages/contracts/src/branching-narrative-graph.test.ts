import { describe, expect, it } from "vitest";

import {
  BRANCHING_NARRATIVE_LIMITS,
  BRANCHING_NARRATIVE_MAX_BYTES,
  BranchingNarrativeGraphSchema,
  computeBranchingNarrativeVersion,
  validateBranchingNarrativeGraph,
  type BranchingNarrativeGraph,
} from "./branching-narrative-graph";

function validGraph(): BranchingNarrativeGraph {
  return {
    title: "옥상 갈림길",
    startNodeId: "start",
    cuts: [{ id: "k1", caption: "빗소리가 커진다." }],
    nodes: [
      {
        id: "start",
        kind: "start",
        title: "문 앞",
        cutIds: ["k1"],
        role: "cliffhanger",
        cutRefId: "cut-last",
        moodTag: "tension",
        choices: [
          {
            id: "c1",
            label: "문을 연다",
            targetNodeId: "end1",
            moodTag: "mystery",
            localeLabel: { en: "Open the door" },
          },
        ],
        interactiveAudio: { assetId: "rain-loop", cueMs: 0, bgmLoop: true },
        hotspots: [
          {
            id: "hs1",
            xPct: 10,
            yPct: 20,
            wPct: 30,
            hPct: 25,
            action: "show-caption",
            captionKo: "손잡이가 차갑다.",
          },
        ],
      },
      {
        id: "end1",
        kind: "ending",
        title: "진실 공개",
        cutIds: [],
        choices: [],
        endingTag: "진엔딩",
      },
    ],
  };
}

describe("BranchingNarrativeGraph 계약 및 검증기", () => {
  it("유효한 통합 그래프(선택 메타·오디오·핫스팟 포함)를 통과시킨다", () => {
    const graph = validGraph();
    expect(BranchingNarrativeGraphSchema.safeParse(graph).success).toBe(true);
    const report = validateBranchingNarrativeGraph(graph);
    expect(report.valid).toBe(true);
    expect(report.errorCount).toBe(0);
    expect(report.stats.hotspotCount).toBe(1);
    expect(report.stats.shortestPathSteps).toBe(1);
    expect(report.graphVersion).toMatch(/^bt1-[a-z0-9]+$/u);
  });

  it("제목·문구만 바뀌어도 연결 지문(graphVersion)은 유지된다", () => {
    const a = validGraph();
    const b: BranchingNarrativeGraph = {
      ...a,
      title: "수정된 제목",
      cuts: [{ id: "k1", caption: "다른 대사" }],
    };
    expect(computeBranchingNarrativeVersion(a)).toBe(computeBranchingNarrativeVersion(b));
  });

  it("범위를 벗어난 핫스팟과 누락된 자막·오디오·노드 대상을 오류로 차단한다", () => {
    const graph = validGraph();
    const broken: BranchingNarrativeGraph = {
      ...graph,
      nodes: [
        {
          ...graph.nodes[0]!,
          hotspots: [
            { id: "h1", xPct: 80, yPct: 10, wPct: 30, hPct: 10, action: "show-caption" },
            { id: "h2", xPct: 0, yPct: 0, wPct: 10, hPct: 10, action: "play-sfx" },
            { id: "h3", xPct: 0, yPct: 0, wPct: 10, hPct: 10, action: "goto-node", targetNodeId: "missing" },
          ],
        },
        graph.nodes[1]!,
      ],
    };
    const report = validateBranchingNarrativeGraph(broken);
    expect(report.valid).toBe(false);
    const codes = report.issues.map((issue) => issue.code);
    expect(codes).toContain("hotspot-out-of-bounds");
    expect(codes).toContain("hotspot-caption-missing");
    expect(codes).toContain("hotspot-audio-missing");
    expect(codes).toContain("hotspot-target-dangling");
  });

  it("노드 상한(200) 초과 및 1 MiB 초과 입력을 Zod 스키마에서 거부한다", () => {
    const tooManyNodes: BranchingNarrativeGraph = {
      title: "대형",
      startNodeId: "n0",
      cuts: [],
      nodes: Array.from({ length: BRANCHING_NARRATIVE_LIMITS.nodes + 1 }, (_, i) => ({
        id: `n${i}`,
        kind: i === 0 ? "start" : "ending",
        title: `S${i}`,
        cutIds: [],
        choices: [],
      })),
    };
    expect(BranchingNarrativeGraphSchema.safeParse(tooManyNodes).success).toBe(false);

    const oversized: BranchingNarrativeGraph = {
      title: "초대형",
      startNodeId: "start",
      cuts: Array.from({ length: 1000 }, (_, i) => ({
        id: `c${i}`,
        caption: "가".repeat(400),
      })),
      nodes: [{ id: "start", kind: "start", title: "시작", cutIds: [], choices: [] }],
    };
    expect(new TextEncoder().encode(JSON.stringify(oversized)).byteLength).toBeGreaterThan(
      BRANCHING_NARRATIVE_MAX_BYTES,
    );
    expect(BranchingNarrativeGraphSchema.safeParse(oversized).success).toBe(false);
  });

  it("제어 문자와 순환 경고를 구분한다(제어 문자는 오류, 순환은 경고)", () => {
    const graph: BranchingNarrativeGraph = {
      title: "순환\u0000오류",
      startNodeId: "start",
      cuts: [],
      nodes: [
        {
          id: "start",
          kind: "start",
          title: "시작",
          cutIds: [],
          choices: [{ id: "go", label: "다음", targetNodeId: "mid" }],
        },
        {
          id: "mid",
          kind: "scene",
          title: "중간",
          cutIds: [],
          choices: [
            { id: "back", label: "되돌아", targetNodeId: "start" },
            { id: "end", label: "끝", targetNodeId: "done" },
          ],
        },
        { id: "done", kind: "ending", title: "결말", cutIds: [], choices: [] },
      ],
    };
    const report = validateBranchingNarrativeGraph(graph);
    expect(report.valid).toBe(false);
    expect(report.issues.some((i) => i.code === "text-invalid-character" && i.severity === "error")).toBe(true);
    expect(report.issues.some((i) => i.code === "loop-back" && i.severity === "warning")).toBe(true);
  });

  it("goto-node 핫스팟(node.hotspots 및 pictureBook.hotspots)을 도달성·막다른 길·엔딩 경로 간선으로 인식한다", () => {
    const hotspotDriven: BranchingNarrativeGraph = {
      title: "그림책 탐험",
      startNodeId: "cover",
      cuts: [{ id: "k1", caption: "문을 눌러 보세요." }],
      nodes: [
        {
          id: "cover",
          kind: "start",
          title: "표지",
          cutIds: ["k1"],
          choices: [],
          hotspots: [
            {
              id: "hs-open",
              xPct: 20,
              yPct: 20,
              wPct: 30,
              hPct: 30,
              action: "goto-node",
              targetNodeId: "hall",
              captionKo: "복도로 이동",
            },
          ],
        },
        {
          id: "hall",
          kind: "scene",
          title: "복도",
          cutIds: [],
          choices: [],
          pictureBook: {
            spreadMode: "spread",
            hotspots: [
              {
                id: "hs-end",
                xPct: 50,
                yPct: 40,
                wPct: 25,
                hPct: 25,
                action: "goto-node",
                targetNodeId: "ending-1",
                captionKo: "결말로 이동",
              },
            ],
          },
        },
        {
          id: "ending-1",
          kind: "ending",
          title: "따뜻한 결말",
          cutIds: [],
          choices: [],
        },
      ],
    };

    expect(BranchingNarrativeGraphSchema.safeParse(hotspotDriven).success).toBe(true);
    const report = validateBranchingNarrativeGraph(hotspotDriven);
    expect(report.valid).toBe(true);
    expect(report.errorCount).toBe(0);
    expect(report.stats.reachableNodeCount).toBe(3);
    expect(report.stats.shortestPathSteps).toBe(2);
    expect(report.issues.some((i) => i.code === "dead-end")).toBe(false);
    expect(report.issues.some((i) => i.code === "node-unreachable")).toBe(false);
    expect(report.issues.some((i) => i.code === "ending-unreachable")).toBe(false);
  });

  it("이동 액션이 없는 핫스팟만 있는 비엔딩 노드는 여전히 dead-end로 차단하고, goto-node 순환은 loop-back 경고로 감지한다", () => {
    const deadEndGraph: BranchingNarrativeGraph = {
      title: "단서만 있는 장면",
      startNodeId: "start",
      cuts: [],
      nodes: [
        {
          id: "start",
          kind: "start",
          title: "시작",
          cutIds: [],
          choices: [],
          hotspots: [
            {
              id: "hs-caption",
              xPct: 10,
              yPct: 10,
              wPct: 20,
              hPct: 20,
              action: "show-caption",
              captionKo: "문고리가 잠겨 있다.",
            },
          ],
        },
        { id: "end1", kind: "ending", title: "끝", cutIds: [], choices: [] },
      ],
    };
    const deadReport = validateBranchingNarrativeGraph(deadEndGraph);
    expect(deadReport.valid).toBe(false);
    expect(deadReport.issues.some((i) => i.code === "dead-end" && i.nodeId === "start")).toBe(true);
    expect(deadReport.issues.some((i) => i.code === "node-unreachable" && i.nodeId === "end1")).toBe(true);

    const loopHotspotGraph: BranchingNarrativeGraph = {
      title: "핫스팟 순환",
      startNodeId: "start",
      cuts: [],
      nodes: [
        {
          id: "start",
          kind: "start",
          title: "시작",
          cutIds: [],
          choices: [{ id: "to-mid", label: "이동", targetNodeId: "mid" }],
        },
        {
          id: "mid",
          kind: "scene",
          title: "중간",
          cutIds: [],
          choices: [{ id: "to-end", label: "엔딩", targetNodeId: "end1" }],
          hotspots: [
            {
              id: "hs-back",
              xPct: 5,
              yPct: 5,
              wPct: 20,
              hPct: 20,
              action: "goto-node",
              targetNodeId: "start",
            },
          ],
        },
        { id: "end1", kind: "ending", title: "엔딩", cutIds: [], choices: [] },
      ],
    };
    const loopReport = validateBranchingNarrativeGraph(loopHotspotGraph);
    expect(loopReport.valid).toBe(true);
    expect(loopReport.issues.some((i) => i.code === "loop-back" && i.nodeId === "mid")).toBe(true);
  });
});
