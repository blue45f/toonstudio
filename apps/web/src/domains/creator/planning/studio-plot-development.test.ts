import { describe, expect, it } from "vitest";

import { recommendLocalDialogueCandidates } from "../lettering/studio-dialogue-suggest-local";
import {
  applyDevelopmentSuggestion,
  compileEpisodeArcToScript,
  compileStorylinePackageToScript,
  evaluateStorylineCliffhangerAndPacing,
  generateEpisodeStorylineArc,
  inferPlotStage,
  nextEpisodeSeedFromSuggestion,
  recommendStorylineAndDialogues,
  suggestNextDevelopments,
} from "./studio-plot-development";

describe("inferPlotStage", () => {
  it("빈 기획은 도입 단계에서 시작한다", () => {
    expect(inferPlotStage([]).id).toBe("opening");
    expect(inferPlotStage(["  "]).id).toBe("opening");
  });

  it("turningPoints 개수만큼 단계가 전진한다", () => {
    expect(inferPlotStage(["a"]).id).toBe("inciting");
    expect(inferPlotStage(["a", "b", "c"]).id).toBe("midpoint");
    expect(inferPlotStage(["a", "b", "c", "d", "e", "f", "g", "h", "i"]).id).toBe("hook");
  });

  it("마지막 비트의 후반 신호어는 한 단계만 당긴다", () => {
    expect(inferPlotStage(["a", "조력자의 정체가 드러난다"]).id).toBe("midpoint");
    expect(inferPlotStage(["a", "평범한 하루"]).id).toBe("escalation");
  });
});

describe("suggestNextDevelopments", () => {
  it("같은 입력은 항상 같은 제안을 만든다 (결정적)", () => {
    const input = { genre: "판타지", turningPoints: ["평범한 물건이 빛난다"], coreConflict: "힘과 대가" };
    expect(suggestNextDevelopments(input)).toEqual(suggestNextDevelopments(input));
  });

  it("제안은 최대 3개, 현재 단계 라벨을 단다", () => {
    const suggestions = suggestNextDevelopments({ turningPoints: [] });
    expect(suggestions).toHaveLength(3);
    expect(suggestions.every((s) => s.stage === "opening")).toBe(true);
    expect(suggestions.every((s) => s.stageLabel === "도입")).toBe(true);
  });

  it("장르 풍미가 공통 틀보다 먼저 제안된다", () => {
    const suggestions = suggestNextDevelopments({
      genre: "스릴러",
      turningPoints: ["목격", "추적", "증거 발견", "용의자 특정"],
    });
    expect(suggestions[0]?.stage).toBe("complication");
    expect(suggestions[0]?.title).toBe("조력자의 거짓말");
  });

  it("모르는 장르는 공통 라이브러리로 폴백한다", () => {
    const suggestions = suggestNextDevelopments({ genre: "사이버펑크", turningPoints: [] });
    expect(suggestions.length).toBeGreaterThan(0);
  });

  it("이미 turningPoints에 있는 전개는 다시 제안하지 않는다", () => {
    const first = suggestNextDevelopments({ turningPoints: [] });
    const applied = applyDevelopmentSuggestion([], first[0]!);
    const next = suggestNextDevelopments({ turningPoints: applied.turningPoints });
    expect(next.every((s) => s.text !== first[0]!.text)).toBe(true);
  });

  it("무시한 제안은 빠지고 다음 후보가 그 자리를 채운다", () => {
    const base = suggestNextDevelopments({ turningPoints: ["a", "b", "c", "d", "e", "f"] });
    const dismissedId = base[0]!.id;
    const after = suggestNextDevelopments(
      { turningPoints: ["a", "b", "c", "d", "e", "f"] },
      { dismissedIds: [dismissedId] },
    );
    expect(after.some((s) => s.id === dismissedId)).toBe(false);
    expect(after[0]?.id).toBe(base[1]?.id);
  });

  it("핵심 갈등이 제안 문장과 근거에 반영된다", () => {
    const suggestions = suggestNextDevelopments({
      turningPoints: ["a", "b"],
      coreConflict: "복수의 맹세와 지키고 싶은 사람들",
    });
    expect(suggestions.some((s) => s.text.includes("복수의 맹세"))).toBe(true);
    expect(suggestions[0]?.rationale).toContain("복수의 맹세");
  });
});

describe("applyDevelopmentSuggestion — 순환 루프", () => {
  it("고른 제안만 끝에 덧붙이고 원본은 바꾸지 않는다", () => {
    const original = Object.freeze(["첫 사건"]);
    const suggestion = suggestNextDevelopments({ turningPoints: original })[0]!;
    const result = applyDevelopmentSuggestion(original, suggestion);
    expect(result.applied).toBe(true);
    expect(result.turningPoints).toEqual(["첫 사건", suggestion.text]);
    expect(original).toEqual(["첫 사건"]);
  });

  it("같은 제안을 두 번 넣으면 두 번째는 적용되지 않는다", () => {
    const suggestion = suggestNextDevelopments({ turningPoints: [] })[0]!;
    const once = applyDevelopmentSuggestion([], suggestion);
    const twice = applyDevelopmentSuggestion(once.turningPoints, suggestion);
    expect(twice.applied).toBe(false);
    expect(twice.turningPoints).toBe(once.turningPoints);
  });

  it("적용하면 다음 제안의 단계가 전진하는 순환이 된다", () => {
    let points: readonly string[] = [];
    const stages: string[] = [];
    for (let i = 0; i < 3; i += 1) {
      const suggestion = suggestNextDevelopments({ turningPoints: points })[0]!;
      stages.push(suggestion.stage);
      points = applyDevelopmentSuggestion(points, suggestion).turningPoints;
    }
    expect(stages).toEqual(["opening", "inciting", "escalation"]);
    expect(points).toHaveLength(3);
  });
});

describe("nextEpisodeSeedFromSuggestion — F-7 합류", () => {
  it("hook 단계 제안은 다음 회차 씨앗을 품는다", () => {
    const suggestions = suggestNextDevelopments({
      turningPoints: ["a", "b", "c", "d", "e", "f", "g"],
    });
    expect(suggestions.every((s) => s.stage === "hook")).toBe(true);
    expect(suggestions[0]?.nextEpisodeSeed).toBeTruthy();
    expect(nextEpisodeSeedFromSuggestion(suggestions[0])).toBe(suggestions[0]!.nextEpisodeSeed);
  });

  it("씨앗이 없으면 cliffhanger에서만 만들고, 재료가 없으면 지어내지 않는다", () => {
    expect(nextEpisodeSeedFromSuggestion(null, "문이 열린다")).toContain("문이 열린다");
    expect(nextEpisodeSeedFromSuggestion(null, "  ")).toBe("");
    expect(nextEpisodeSeedFromSuggestion(undefined)).toBe("");
  });
});

describe("recommendStorylineAndDialogues & recommendLocalDialogueCandidates", () => {
  it("장르·단계·인물명에 맞춘 스토리라인 지문·스케치 프리셋·대사 세트를 생성하고 대본으로 변환한다", () => {
    const packages = recommendStorylineAndDialogues(
      {
        genre: "액션",
        coreConflict: "봉인된 검의 각성",
        turningPoints: ["던전 입구 봉인 해제", "첫 번째 수호자 격파"],
      },
      {
        protagonistName: "강진",
        partnerName: "백현",
      },
    );

    expect(packages).toHaveLength(3);
    const first = packages[0]!;
    expect(first.stage).toBe("escalation");
    expect(first.recommendedSketchPresetId).toBe("two-shot-dialogue");
    expect(first.dialogues.some((d) => d.speaker === "강진")).toBe(true);
    expect(first.dialogues.some((d) => d.speaker === "백현")).toBe(true);
    expect(first.creatorCoachingTip.length).toBeGreaterThan(10);

    const script = compileStorylinePackageToScript(first);
    expect(script).toContain("강진:");
    expect(script.split("\n").length).toBeGreaterThanOrEqual(2);
  });

  it("상황 지문과 감정 톤으로 웹툰 말풍선 대사·내레이션 후보 3종을 추천한다", () => {
    const candidates = recommendLocalDialogueCandidates(
      "주인공이 분노하며 검을 뽑아 적을 겨눈다.",
      { speaker: "강진", emotion: "rage" },
    );

    expect(candidates).toHaveLength(3);
    expect(candidates[0]?.kind).toBe("speech");
    expect(candidates[0]?.speaker).toBe("강진");
    expect(candidates[0]?.text).toContain("물러설 곳은 없어");
    expect(candidates[2]?.kind).toBe("narration");
  });

  it("1화 전체 기승전결 4막 스토리라인 아크를 생성하고 다중 컷 대본으로 컴파일한다", () => {
    const arc = generateEpisodeStorylineArc(
      {
        genre: "판타지",
        coreConflict: "금지된 고대 유적의 각성",
        turningPoints: [],
      },
      {
        protagonistName: "아린",
        partnerName: "카엘",
      },
    );

    expect(arc.acts).toHaveLength(4);
    expect(arc.acts.map((a) => a.actId)).toEqual([
      "gi-opening",
      "seung-development",
      "jeon-twist",
      "gyeol-cliffhanger",
    ]);
    expect(arc.nextEpisodeHook.length).toBeGreaterThan(5);

    const compiledScript = compileEpisodeArcToScript(arc);
    expect(compiledScript.split("\n").length).toBeGreaterThanOrEqual(4);
    expect(compiledScript).toContain("아린:");
  });

  it("작가가 고른 단계의 전개를 장르에 맞춰 보여 준다", () => {
    const [first] = recommendStorylineAndDialogues({ genre: "로맨스", turningPoints: [] }, { stage: "crisis" });
    expect(first).toMatchObject({ stage: "crisis", stageLabel: "위기 절정", title: "고백 직전의 방해" });
    // 고르지 않으면 전처럼 써 둔 전환점 수로 어림한다.
    expect(recommendStorylineAndDialogues({ genre: "로맨스", turningPoints: [] })[0]?.stage).toBe("opening");
  });

  it.each(["", "판타지", "로맨스", "일상", "스릴러"])("네 단계 예시는 도입, 심화, 대결, 마무리를 한 번씩만 쓴다 (장르 '%s')", (genre) => {
    const arc = generateEpisodeStorylineArc({ genre, turningPoints: [] });
    expect(arc.acts.map((act) => act.package.stage)).toEqual(["opening", "escalation", "climax", "hook"]);
    const lines = compileEpisodeArcToScript(arc).split("\n");
    expect(new Set(lines).size).toBe(lines.length);
  });
});

describe("evaluateStorylineCliffhangerAndPacing", () => {
  it("4막(기·승·전·결) 스토리라인 아크의 클리프행어 훅 강도와 스크롤 유지율을 진단한다", () => {
    const arc = generateEpisodeStorylineArc({
      genre: "액션",
      coreConflict: "봉인된 마검의 각성",
      turningPoints: ["도입", "촉발", "위기", "결전"],
      cliffhanger: "검 끝에서 검은 불꽃이 치솟으며 진실이 드러난다",
    });
    const diag = evaluateStorylineCliffhangerAndPacing(arc);

    expect(diag.hookPowerScore).toBeGreaterThanOrEqual(80);
    expect(diag.scrollRetentionScore).toBeGreaterThanOrEqual(75);
    expect(diag.tensionContrastDelta).toBeGreaterThan(0);
    expect(diag.plotDoctorNotes.length).toBeGreaterThanOrEqual(2);
  });
});
