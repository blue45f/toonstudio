import { describe, expect, it, vi } from "vitest";

import {
  addCliffhangerChoice,
  bindCliffhangerCut,
  buildMultilingualDubbingPack,
  createDefaultBranchingPlot,
  matchCutAudioMood,
  matchEpisodeAudioMoods,
  removeCliffhangerChoice,
  serializeAudioMoodCuesVtt,
  updateCliffhangerChoice,
  validateBranchingPlotGraph,
  type BranchingPlotGraph,
} from "./motion-interactive-director";
import {
  defaultCutBgmCue,
  defaultCutDirection,
  type MotionCut,
  type MotionEpisode,
} from "./motion-webtoon-model";

function makeSampleEpisode(): MotionEpisode {
  const cuts: MotionCut[] = [
    {
      id: "cut-1",
      imageUrl: "/cut1.webp",
      altKo: "빗소리 내리는 옥상",
      altEn: "Rainy rooftop",
      direction: { ...defaultCutDirection(), durationSeconds: 6, intensity: 0.6 },
      transitionIn: "fade",
      bgm: { ...defaultCutBgmCue(), sceneMood: "romance" },
      dialogues: [
        {
          id: "dlg-1",
          characterId: "char-hero",
          startOffsetSeconds: 0.5,
          text: "[신비]두근거려… 빗소리 너머로 종소리가 울려.[/신비]",
        },
      ],
    },
    {
      id: "cut-2",
      imageUrl: "/cut2.webp",
      altKo: "문 너머의 충격",
      altEn: "Impact behind the door",
      direction: { ...defaultCutDirection(), cameraMove: "shake", durationSeconds: 5, intensity: 0.9 },
      transitionIn: "flash",
      bgm: { ...defaultCutBgmCue(), sceneMood: "battle" },
      dialogues: [
        {
          id: "dlg-2",
          characterId: "char-hero",
          startOffsetSeconds: 0.3,
          text: "콰앙! 조심해! 심장박동이 멈추지 않아!",
        },
        {
          id: "dlg-skipped",
          characterId: "char-hero",
          startOffsetSeconds: 9.0,
          text: "컷 길이를 넘어선 대사는 제외된다.",
        },
      ],
    },
  ];

  return {
    id: "ep-interactive-1",
    titleKo: "빗속의 선택",
    titleEn: "Choice in the Rain",
    characters: [
      { id: "char-hero", nameKo: "주인공", nameEn: "Hero", presetId: "narrator" },
    ],
    cuts,
  };
}

describe("matchCutAudioMood & matchEpisodeAudioMoods", () => {
  it("대사·지문에서 5대 SFX(두근·빗소리·종소리·콰앙!·심장박동)와 BGM 무드·BPM·크로스페이드를 정확히 매칭한다", () => {
    const episode = makeSampleEpisode();
    const first = matchCutAudioMood(episode.cuts[0], { cutIndex: 0 });
    expect(first.sceneMood).toBe("romance");
    expect(first.tempoBpm).toBeGreaterThanOrEqual(70);
    expect(first.tempoBpm).toBeLessThanOrEqual(95);
    expect(first.musicalKey).toBe("G major");
    expect(first.instrumentPaletteKo.length).toBeGreaterThanOrEqual(3);
    expect(first.sfxCues.map((cue) => cue.kind)).toEqual(
      expect.arrayContaining(["heartbeat-soft", "rain-ambience", "bell-chime"]),
    );

    const second = matchCutAudioMood(episode.cuts[1], {
      cutIndex: 1,
      previousMood: first.sceneMood,
    });
    expect(second.sceneMood).toBe("tension");
    expect(second.tempoBpm).toBeGreaterThan(first.tempoBpm);
    expect(second.crossfadeSeconds).toBeLessThan(first.crossfadeSeconds);
    expect(second.sfxCues.map((cue) => cue.kind)).toEqual(
      expect.arrayContaining(["heavy-impact", "heartbeat-pulse"]),
    );
    for (const cue of second.sfxCues) {
      expect(cue.atSeconds).toBeGreaterThanOrEqual(0);
      expect(cue.atSeconds).toBeLessThan(episode.cuts[1].direction.durationSeconds);
      expect(cue.sourceDialogueId).not.toBe("dlg-skipped");
    }
  });

  it("회차 전체 오디오 플랜과 WebVTT 큐 트랙을 무과금 로컬 모드로 직렬화한다", () => {
    const episode = makeSampleEpisode();
    const plan = matchEpisodeAudioMoods(episode);
    expect(plan.paidOverageBlocked).toBe(true);
    expect(plan.generatedMode).toBe("local-deterministic-matcher");
    expect(plan.totalDurationSeconds).toBe(11);
    expect(plan.cuts).toHaveLength(2);

    const vttKo = serializeAudioMoodCuesVtt(episode, plan, "ko");
    expect(vttKo.startsWith("WEBVTT\n\n")).toBe(true);
    expect(vttKo).toContain("[BGM]");
    expect(vttKo).toContain("BPM");
    expect(vttKo).toContain("[SFX] 콰앙!");
    expect(vttKo).toContain("[SFX] 빗소리");

    const vttEn = serializeAudioMoodCuesVtt(episode, plan, "en");
    expect(vttEn).toContain("[SFX] Heavy Impact");
    expect(vttEn).not.toContain("[SFX] 콰앙!");
  });
});

describe("buildMultilingualDubbingPack", () => {
  it("KO/EN/JA 동기화 큐시트·WebVTT·무과금 TTS 라우팅 핸드오프를 외부 API 호출 없이 생성한다", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const episode = makeSampleEpisode();
    const pack = buildMultilingualDubbingPack(episode, {
      voiceToneOverride: "tense-whisper",
      rateMultiplier: 1.1,
    });

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(pack.paidOverageBlocked).toBe(true);
    expect(pack.liveApiCallExecuted).toBe(false);
    expect(pack.routingPolicy.paidOverageBlocked).toBe(true);
    expect(pack.routingPolicy.liveApiCallExecuted).toBe(false);
    expect(pack.routingPolicy.fallbackChain[0]).toBe("browser-web-speech");

    for (const locale of ["ko", "en", "ja"] as const) {
      const sheet = pack.sheets[locale];
      expect(sheet.cues).toHaveLength(2);
      expect(sheet.cues[0].startSeconds).toBe(0.5);
      expect(sheet.cues[0].endSeconds).toBe(6);
      expect(sheet.cues[1].startSeconds).toBe(6.3);
      expect(sheet.cues[1].voiceToneId).toBe("tense-whisper");
      expect(sheet.webvtt.startsWith("WEBVTT\n\n")).toBe(true);

      const providers = pack.providerHandoffs[locale];
      expect(providers.map((p) => p.providerId)).toEqual(["gemini-tts", "deepgram", "elevenlabs"]);
      for (const provider of providers) {
        expect(provider.paidOverageBlocked).toBe(true);
        expect(provider.withinFreeBudget).toBe(true);
      }
    }

    expect(pack.sheets.ko.cues[0].speakerName).toBe("주인공");
    expect(pack.sheets.en.cues[0].speakerName).toBe("Hero");
    expect(pack.sheets.ja.cues[0].speakerName).toBe("主人公");
    expect(pack.sheets.en.webvtt).toContain("<v Hero>");
    expect(pack.sheets.ja.webvtt).toContain("<v 主人公>");
    fetchSpy.mockRestore();
  });

  it("WebVTT 특수문자(&, <, >)를 안전하게 이스케이프하고 범위를 벗어난 대사를 제외한다", () => {
    const episode = makeSampleEpisode();
    const customEpisode: MotionEpisode = {
      ...episode,
      cuts: [
        {
          ...episode.cuts[0],
          dialogues: [
            { id: "d-esc", characterId: "char-hero", startOffsetSeconds: 0.2, text: "A < B & C > D" },
          ],
        },
      ],
    };
    const pack = buildMultilingualDubbingPack(customEpisode);
    expect(pack.sheets.en.webvtt).toContain("A &lt; B &amp; C &gt; D");
  });
});

describe("branching plot planner & DAG validation", () => {
  it("기본 분기 플롯은 클리프행어 선택지 3개와 고유 엔딩 3개를 가진 유효한 DAG다", () => {
    const episode = makeSampleEpisode();
    const graph = createDefaultBranchingPlot(episode);
    const validation = validateBranchingPlotGraph(graph);

    expect(validation.valid).toBe(true);
    expect(validation.hasCycle).toBe(false);
    expect(validation.orphanNodeIds).toEqual([]);
    expect(validation.deadEndNodeIds).toEqual([]);
    expect(validation.danglingTargets).toEqual([]);
    expect(validation.reachableEndingIds).toHaveLength(3);
    expect(graph.nodes[0].cutId).toBe("cut-2");
  });

  it("순환(Cycle)·고아 노드(Orphan)·끊긴 링크·막다른 길(Dead End)을 정확히 검출한다", () => {
    const brokenGraph: BranchingPlotGraph = {
      episodeId: "ep-broken",
      rootNodeId: "node-cliff",
      cliffhangerNodeId: "node-cliff",
      nodes: [
        {
          id: "node-cliff",
          kind: "cliffhanger",
          titleKo: "갈림길",
          titleEn: "Cliffhanger",
          summaryKo: "선택",
          summaryEn: "Choose",
          cutId: "cut-1",
          choices: [
            { id: "c1", labelKo: "되돌아가기", labelEn: "Loop", targetNodeId: "node-scene", moodTag: "tension" },
            { id: "c2", labelKo: "끊긴 경로", labelEn: "Broken", targetNodeId: "missing-node", moodTag: "mystery" },
          ],
        },
        {
          id: "node-scene",
          kind: "scene",
          titleKo: "중간 씬",
          titleEn: "Mid Scene",
          summaryKo: "순환 진입",
          summaryEn: "Cycle entry",
          cutId: null,
          choices: [
            { id: "c3", labelKo: "다시 갈림길로", labelEn: "Back to root", targetNodeId: "node-cliff", moodTag: "horror" },
          ],
        },
        {
          id: "node-orphan",
          kind: "ending",
          titleKo: "도달 불가 엔딩",
          titleEn: "Orphan Ending",
          summaryKo: "고아 노드",
          summaryEn: "Orphan node",
          cutId: null,
          choices: [],
        },
      ],
    };

    const validation = validateBranchingPlotGraph(brokenGraph);
    expect(validation.valid).toBe(false);
    expect(validation.hasCycle).toBe(true);
    expect(validation.cyclePaths[0]).toEqual(["node-cliff", "node-scene", "node-cliff"]);
    expect(validation.orphanNodeIds).toEqual(["node-orphan"]);
    expect(validation.danglingTargets).toEqual([
      { fromNodeId: "node-cliff", choiceId: "c2", targetNodeId: "missing-node" },
    ]);
    expect(validation.issues.map((issue) => issue.code)).toEqual(
      expect.arrayContaining(["cycle", "orphan-node", "dangling-target", "no-reachable-ending"]),
    );

    const deadEndGraph: BranchingPlotGraph = {
      episodeId: "ep-dead-end",
      rootNodeId: "node-cliff",
      cliffhangerNodeId: "node-cliff",
      nodes: [
        {
          id: "node-cliff",
          kind: "cliffhanger",
          titleKo: "갈림길",
          titleEn: "Cliffhanger",
          summaryKo: "선택",
          summaryEn: "Choose",
          cutId: null,
          choices: [
            { id: "c1", labelKo: "중간 장면으로", labelEn: "To mid scene", targetNodeId: "node-mid", moodTag: "daily" },
            { id: "c2", labelKo: "엔딩으로", labelEn: "To ending", targetNodeId: "node-end", moodTag: "romance" },
          ],
        },
        {
          id: "node-mid",
          kind: "scene",
          titleKo: "막다른 중간 씬",
          titleEn: "Dead-End Scene",
          summaryKo: "다음 선택이 없음",
          summaryEn: "No next choice",
          cutId: null,
          choices: [],
        },
        {
          id: "node-end",
          kind: "ending",
          titleKo: "엔딩",
          titleEn: "Ending",
          summaryKo: "끝",
          summaryEn: "Done",
          cutId: null,
          choices: [],
        },
      ],
    };
    const deadEndValidation = validateBranchingPlotGraph(deadEndGraph);
    expect(deadEndValidation.valid).toBe(false);
    expect(deadEndValidation.deadEndNodeIds).toEqual(["node-mid"]);
  });

  it("선택지 삭제·추가·수정·컷 바인딩 후에도 고유 ID와 유효한 DAG를 유지한다", () => {
    const episode = makeSampleEpisode();
    let graph = createDefaultBranchingPlot(episode);

    // 3 -> 2개로 줄이고, 2개 이하에서는 더 줄어들지 않는다.
    graph = removeCliffhangerChoice(graph, "choice-alliance");
    expect(graph.nodes[0].choices).toHaveLength(2);
    expect(validateBranchingPlotGraph(graph).valid).toBe(true);

    const unchangedAtMin = removeCliffhangerChoice(graph, "choice-truth");
    expect(unchangedAtMin.nodes[0].choices).toHaveLength(2);

    // 다시 3개로 추가하면 새 엔딩 노드와 함께 유효한 DAG가 된다.
    graph = addCliffhangerChoice(graph, { labelKo: "옥상 난간으로 오른다", labelEn: "Climb the rooftop ledge" });
    expect(graph.nodes[0].choices).toHaveLength(3);
    expect(validateBranchingPlotGraph(graph).valid).toBe(true);

    // 3개 초과 추가는 무시된다.
    const unchangedAtMax = addCliffhangerChoice(graph);
    expect(unchangedAtMax.nodes[0].choices).toHaveLength(3);

    // 선택지 문구 수정 및 클리프행어 컷 변경
    graph = updateCliffhangerChoice(graph, "choice-truth", { labelKo: "직접 문을 연다" });
    graph = bindCliffhangerCut(graph, "cut-1");
    expect(graph.nodes[0].choices[0].labelKo).toBe("직접 문을 연다");
    expect(graph.nodes[0].cutId).toBe("cut-1");
    expect(validateBranchingPlotGraph(graph).valid).toBe(true);
    expect(validateBranchingPlotGraph(graph, { validCutIds: ["cut-1", "cut-2"] }).valid).toBe(true);

    const staleCutValidation = validateBranchingPlotGraph(bindCliffhangerCut(graph, "preview-cut-2"), {
      validCutIds: ["cut-1", "cut-2"],
    });
    expect(staleCutValidation.valid).toBe(false);
    expect(staleCutValidation.issues.map((issue) => issue.code)).toContain("missing-cut");
    expect(staleCutValidation.issues.find((issue) => issue.code === "missing-cut")?.messageKo).toBe(
      `이번 회차에서 ‘${graph.nodes[0].titleKo}’ 분기에 연결한 컷을 찾을 수 없어요. (컷 ID preview-cut-2)`,
    );
  });
});
