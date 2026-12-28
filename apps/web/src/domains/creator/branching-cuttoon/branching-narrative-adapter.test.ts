import { describe, expect, it } from "vitest";

import {
  consumeMotionPlotHandoff,
  fromCuttoonGraph,
  fromMotionPlot,
  MOTION_PLOT_HANDOFF_STORAGE_KEY,
  parseDraftOrUnifiedJson,
  saveMotionPlotHandoff,
  toCuttoonGraph,
  toMotionPlot,
} from "./branching-narrative-adapter";
import type { BranchingPlotGraph } from "../motion-webtoon/motion-branching-plot";
import { serializeBranchingCuttoon, type BranchingCuttoonGraph } from "./model";

function sampleCuttoon(): BranchingCuttoonGraph {
  return {
    title: "비밀 문",
    startNodeId: "start",
    cuts: [{ id: "k1", caption: "문을 두드린다." }],
    nodes: [
      {
        id: "start",
        kind: "start",
        title: "복도",
        cutIds: ["k1"],
        choices: [{ id: "c1", label: "연다", targetNodeId: "end1" }],
      },
      { id: "end1", kind: "ending", title: "엔딩", cutIds: [], choices: [] },
    ],
  };
}

function sampleMotionPlot(): BranchingPlotGraph {
  return {
    episodeId: "ep-1",
    rootNodeId: "node-cliff",
    cliffhangerNodeId: "node-cliff",
    nodes: [
      {
        id: "node-cliff",
        kind: "cliffhanger",
        titleKo: "옥상 갈림길",
        titleEn: "Rooftop Fork",
        summaryKo: "종이 울린다.",
        summaryEn: "The bell rings.",
        cutId: "cut-9",
        choices: [
          {
            id: "ch-1",
            labelKo: "문을 연다",
            labelEn: "Open door",
            targetNodeId: "end-1",
            moodTag: "tension",
          },
          {
            id: "ch-2",
            labelKo: "피한다",
            labelEn: "Hide",
            targetNodeId: "end-2",
            moodTag: "mystery",
          },
        ],
      },
      {
        id: "end-1",
        kind: "ending",
        titleKo: "정면 돌파",
        titleEn: "Confront",
        summaryKo: "진실을 마주한다.",
        summaryEn: "Faces truth.",
        cutId: null,
        choices: [],
        endingTagKo: "진엔딩",
        endingTagEn: "True",
      },
      {
        id: "end-2",
        kind: "ending",
        titleKo: "후퇴",
        titleEn: "Retreat",
        summaryKo: "단서를 지킨다.",
        summaryEn: "Keeps clue.",
        cutId: null,
        choices: [],
        endingTagKo: "서스펜스",
        endingTagEn: "Suspense",
      },
    ],
  };
}

describe("branching-narrative-adapter 무손실 양방향 변환", () => {
  it("BranchingCuttoonGraph 왕복 변환이 손실 없이 일치한다", () => {
    const graph = sampleCuttoon();
    expect(toCuttoonGraph(fromCuttoonGraph(graph))).toEqual(graph);
  });

  it("BranchingPlotGraph 왕복 변환이 cliffhanger 역할·cutId·다국어 라벨·무드를 보존한다", () => {
    const plot = sampleMotionPlot();
    const unified = fromMotionPlot(plot);
    expect(unified.nodes[0]?.kind).toBe("start");
    expect(unified.nodes[0]?.role).toBe("cliffhanger");
    expect(unified.nodes[0]?.cutRefId).toBe("cut-9");
    expect(toMotionPlot(unified)).toEqual(plot);
  });

  it("기존 localStorage v1 JSON 포맷과 통합 JSON을 모두 읽는다", () => {
    const legacy = serializeBranchingCuttoon(sampleCuttoon());
    const parsedLegacy = parseDraftOrUnifiedJson(legacy);
    expect(parsedLegacy?.title).toBe("비밀 문");

    const unified = JSON.stringify(fromMotionPlot(sampleMotionPlot()));
    const parsedUnified = parseDraftOrUnifiedJson(unified);
    expect(parsedUnified?.nodes[0]?.role).toBe("cliffhanger");
  });

  it("모션 플롯 핸드오프는 10분 TTL 안에서 한 번만 소비된다", () => {
    const map = new Map<string, string>();
    const storage = {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => { map.set(k, v); },
      removeItem: (k: string) => { map.delete(k); },
    };
    expect(saveMotionPlotHandoff(sampleMotionPlot(), storage, 1000)).toBe(true);
    expect(map.has(MOTION_PLOT_HANDOFF_STORAGE_KEY)).toBe(true);
    const consumed = consumeMotionPlotHandoff(storage, 1000 + 5_000);
    expect(consumed?.nodes.length).toBe(3);
    expect(consumeMotionPlotHandoff(storage, 1000 + 5_000)).toBeNull();

    saveMotionPlotHandoff(sampleMotionPlot(), storage, 1000);
    expect(consumeMotionPlotHandoff(storage, 1000 + 11 * 60 * 1000)).toBeNull();
  });
});
