import {
  BranchingNarrativeGraphSchema,
  computeBranchingNarrativeVersion,
  type BranchingNarrativeGraph,
} from "@toonstudio/contracts/branching-narrative-graph";
import { describe, expect, it } from "vitest";

import {
  computeEndingCodexSummary,
  createInitialBranchingReaderState,
  evaluateChoiceAvailability,
  evaluateHotspotAvailability,
  parseHotspotCaptionDirectives,
  parseMoodTagDirectives,
  recordUnlockedEnding,
  restartBranchingReader,
  selectReaderChoice,
  stepBackOneChoice,
  triggerReaderHotspot,
} from "./branching-reader-engine";
import {
  BRANCHING_READER_ENDINGS_KEY_PREFIX,
  BRANCHING_READER_PROGRESS_KEY_PREFIX,
  loadBranchingReaderEndings,
  loadBranchingReaderProgress,
  loadLocalBranchingPreviewDraft,
  saveBranchingReaderEndings,
  saveBranchingReaderProgress,
  saveLocalBranchingPreviewDraft,
  type BranchingReaderStorage,
} from "./branching-reader-storage";

function createMemoryStorage(): BranchingReaderStorage & { readonly map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

function makeRichGraph(): BranchingNarrativeGraph {
  const graph: BranchingNarrativeGraph = {
    title: "옥상의 약속",
    startNodeId: "start",
    cuts: [
      { id: "k1", caption: "비 오는 옥상 문 앞." },
      { id: "k2", caption: "서로의 눈이 마주쳤다." },
    ],
    nodes: [
      {
        id: "start",
        kind: "start",
        title: "문 앞",
        cutIds: ["k1"],
        moodTag: "mystery",
        hotspots: [
          {
            id: "hs-key",
            xPct: 12,
            yPct: 20,
            wPct: 25,
            hPct: 20,
            action: "show-caption",
            captionKo: "[set:found-key] 문틈에서 녹슨 열쇠를 발견했어요.",
          },
          {
            id: "hs-bell",
            xPct: 45,
            yPct: 20,
            wPct: 20,
            hPct: 20,
            action: "play-sfx",
            sfxAudioId: "rain-bell",
            captionKo: "멀리서 종소리가 울렸어요.",
          },
          {
            id: "hs-secret-door",
            xPct: 68,
            yPct: 40,
            wPct: 22,
            hPct: 24,
            action: "goto-node",
            targetNodeId: "secret-end",
            captionKo: "[req:found-key] 열쇠로 비밀 다락방으로 이동",
          },
        ],
        choices: [
          {
            id: "c-warm",
            label: "우산을 건넨다",
            targetNodeId: "rooftop",
            moodTag: "romance",
          },
          {
            id: "c-alert",
            label: "발소리를 경계한다",
            targetNodeId: "rooftop",
            moodTag: "tension",
          },
        ],
      },
      {
        id: "rooftop",
        kind: "scene",
        title: "비 개인 옥상",
        cutIds: ["k2"],
        moodTag: "romance",
        choices: [
          {
            id: "c-true",
            label: "진심을 전한다",
            targetNodeId: "true-end",
            moodTag: "romance;aff>=2",
          },
          {
            id: "c-key-route",
            label: "열쇠 이야기를 꺼낸다",
            targetNodeId: "secret-end",
            moodTag: "mystery;req:found-key",
          },
          {
            id: "c-normal",
            label: "조용히 내려간다",
            targetNodeId: "normal-end",
            moodTag: "tension>=1",
          },
        ],
      },
      {
        id: "true-end",
        kind: "ending",
        title: "노을 아래 약속",
        cutIds: [],
        choices: [],
        endingTag: "진엔딩",
        summary: "둘만의 약속이 시작됐어요.",
      },
      {
        id: "secret-end",
        kind: "ending",
        title: "비밀 다락방의 기록",
        cutIds: [],
        choices: [],
        endingTag: "히든 엔딩",
        summary: "오래된 스케치북을 찾았어요.",
      },
      {
        id: "normal-end",
        kind: "ending",
        title: "다시 일상으로",
        cutIds: [],
        choices: [],
        endingTag: "노멀 엔딩",
        summary: "비 그친 골목을 걸어 내려갔어요.",
      },
    ],
  };
  expect(BranchingNarrativeGraphSchema.safeParse(graph).success).toBe(true);
  return graph;
}

describe("branching-reader-engine", () => {
  it("strict 스키마 호환 moodTag와 hotspot caption 지시어를 정확히 파싱한다", () => {
    const parsed = parseMoodTagDirectives("romance;req:found-key|aff>=2;tension+2");
    expect(parsed.displayMood).toBe("romance");
    expect(parsed.statDeltas).toEqual({ romance: 1, tension: 2, mystery: 0 });
    expect(parsed.conditions).toEqual([
      { kind: "flag", flagId: "found-key" },
      { kind: "stat-min", stat: "romance", alias: "aff", min: 2 },
    ]);

    const hsParsed = parseHotspotCaptionDirectives("[req:found-key;tension>=1] 비밀 문을 열어요.");
    expect(hsParsed.cleanCaption).toBe("비밀 문을 열어요.");
    expect(hsParsed.conditions).toHaveLength(2);
  });

  it("세로 스크롤 진행, moodTag 스탯 갱신, 조건부 선택지·핫스팟 해금과 한 단계 되돌리기를 정확히 처리한다", () => {
    const graph = makeRichGraph();
    let state = createInitialBranchingReaderState(graph);
    expect(state.visitedNodeIds).toEqual(["start"]);
    expect(state.stats).toEqual({ romance: 0, tension: 0, mystery: 1 });

    // 시작 직후 비밀 문 핫스팟은 found-key 플래그가 없어 잠겨 있다.
    const startNode = graph.nodes[0]!;
    const secretHs = startNode.hotspots![2]!;
    const lockedHsEval = evaluateHotspotAvailability(graph, state, secretHs);
    expect(lockedHsEval.unlocked).toBe(false);
    expect(lockedHsEval.reasonKo).toContain("found-key");

    const blockedOutcome = triggerReaderHotspot(graph, state, "hs-secret-door");
    expect(blockedOutcome.unlocked).toBe(false);
    expect(blockedOutcome.state.currentNodeId).toBe("start");

    // show-caption 핫스팟으로 열쇠 발견 + play-sfx 핫스팟 트리거
    const keyOutcome = triggerReaderHotspot(graph, state, "hs-key");
    expect(keyOutcome.unlocked).toBe(true);
    expect(keyOutcome.captionText).toBe("문틈에서 녹슨 열쇠를 발견했어요.");
    expect(keyOutcome.state.flags.has("found-key")).toBe(true);
    expect(keyOutcome.state.flags.has("hs-key")).toBe(true);
    state = keyOutcome.state;

    const bellOutcome = triggerReaderHotspot(graph, state, "hs-bell");
    expect(bellOutcome.unlocked).toBe(true);
    expect(bellOutcome.sfxAudioId).toBe("rain-bell");
    state = bellOutcome.state;

    // 우산을 건넨다(romance +1) -> rooftop(romance +1) => romance === 2
    state = selectReaderChoice(graph, state, "c-warm");
    expect(state.currentNodeId).toBe("rooftop");
    expect(state.visitedNodeIds).toEqual(["start", "rooftop"]);
    expect(state.chosenChoiceIds).toEqual(["c-warm"]);
    expect(state.stats).toEqual({ romance: 2, tension: 0, mystery: 1 });

    const rooftopNode = graph.nodes[1]!;
    expect(evaluateChoiceAvailability(graph, state, rooftopNode.choices[0]!).unlocked).toBe(true);
    expect(evaluateChoiceAvailability(graph, state, rooftopNode.choices[1]!).unlocked).toBe(true);
    // tension>=1 선택지는 tension이 0이라 잠김
    const lockedTension = evaluateChoiceAvailability(graph, state, rooftopNode.choices[2]!);
    expect(lockedTension.unlocked).toBe(false);
    expect(lockedTension.reasonKo).toContain("긴장감 1 이상");

    // 잠긴 선택지를 강제 호출해도 상태가 변하지 않는다.
    expect(selectReaderChoice(graph, state, "c-normal")).toBe(state);

    // 진엔딩 진입 후 한 단계 되돌리면 rooftop 스탯과 상태가 정확히 복원된다.
    const atEnding = selectReaderChoice(graph, state, "c-true");
    expect(atEnding.currentNodeId).toBe("true-end");
    const steppedBack = stepBackOneChoice(graph, atEnding);
    expect(steppedBack.currentNodeId).toBe("rooftop");
    expect(steppedBack.stats).toEqual({ romance: 2, tension: 0, mystery: 1 });

    // goto-node 핫스팟으로 직접 비밀 엔딩 이동 검증
    const backToStart = stepBackOneChoice(graph, steppedBack);
    expect(backToStart.currentNodeId).toBe("start");
    expect(backToStart.flags.has("found-key")).toBe(true);
    const jumpOutcome = triggerReaderHotspot(graph, backToStart, "hs-secret-door");
    expect(jumpOutcome.unlocked).toBe(true);
    expect(jumpOutcome.navigatedToNodeId).toBe("secret-end");
    expect(jumpOutcome.state.currentNodeId).toBe("secret-end");

    const reset = restartBranchingReader(graph);
    expect(reset.trail).toHaveLength(1);
    expect(reset.currentNodeId).toBe("start");
  });

  it("엔딩 도감(EndingCodexSummary)과 localStorage 저장·복원 및 graphVersion 변경 시 자동 무효화를 처리한다", () => {
    const graph = makeRichGraph();
    const storage = createMemoryStorage();

    let state = createInitialBranchingReaderState(graph);
    state = selectReaderChoice(graph, state, "c-warm");
    state = selectReaderChoice(graph, state, "c-true");
    const endings = recordUnlockedEnding(graph, [], state.currentNodeId);

    const codex = computeEndingCodexSummary(graph, endings);
    expect(codex.unlockedEndingIds).toEqual(["true-end"]);
    expect(codex.totalEndingCount).toBe(3);
    expect(codex.completionRatio).toBeCloseTo(1 / 3);
    expect(codex.entries[0]?.unlocked).toBe(true);
    expect(codex.entries[0]?.title).toBe("노을 아래 약속");
    expect(codex.entries[1]?.unlocked).toBe(false);
    expect(codex.entries[1]?.title).toBe("미발견 엔딩 #2");
    expect(codex.entries[1]?.summary).toBeNull();

    expect(saveBranchingReaderProgress(storage, "story-01", state)).toBe(true);
    expect(saveBranchingReaderEndings(storage, "story-01", computeBranchingNarrativeVersion(graph), endings)).toBe(true);
    expect(storage.map.has(`${BRANCHING_READER_PROGRESS_KEY_PREFIX}story-01`)).toBe(true);
    expect(storage.map.has(`${BRANCHING_READER_ENDINGS_KEY_PREFIX}story-01`)).toBe(true);

    const restoredProgress = loadBranchingReaderProgress(storage, "story-01", graph);
    expect(restoredProgress.status).toBe("restored");
    expect(restoredProgress.state?.currentNodeId).toBe("true-end");

    const restoredEndings = loadBranchingReaderEndings(storage, "story-01", graph);
    expect(restoredEndings.status).toBe("restored");
    expect(restoredEndings.unlockedEndingIds).toEqual(["true-end"]);

    // 그래프 위상이 바뀌어 graphVersion이 달라지면 기존 progress/endings를 안전하게 무효화한다.
    const modifiedGraph: BranchingNarrativeGraph = {
      ...graph,
      nodes: [
        ...graph.nodes,
        { id: "bonus-end", kind: "ending", title: "보너스", cutIds: [], choices: [] },
      ],
    };
    const invalidatedProgress = loadBranchingReaderProgress(storage, "story-01", modifiedGraph);
    expect(invalidatedProgress.status).toBe("invalidated");
    expect(invalidatedProgress.state).toBeNull();

    const invalidatedEndings = loadBranchingReaderEndings(storage, "story-01", modifiedGraph);
    expect(invalidatedEndings.status).toBe("invalidated");
    expect(invalidatedEndings.unlockedEndingIds).toEqual([]);

    // 로컬 미리보기 초안 저장 및 복원 검증
    expect(saveLocalBranchingPreviewDraft(storage, "ep-preview", graph)).toBe(true);
    const loadedPreview = loadLocalBranchingPreviewDraft(storage, "ep-preview");
    expect(loadedPreview?.title).toBe("옥상의 약속");
  });
});
