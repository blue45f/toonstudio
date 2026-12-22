import { describe, expect, it } from "vitest";
import { analyzeScriptForEditing } from "./studio-script-edit-assist";
import { createManualSceneCard } from "./studio-structure-scene-cards";
import {
  buildBatchGenerationPlan,
  countEmotionSignals,
  mergeTagOverrides,
  overrideSceneTag,
  suggestSceneTags,
  tagSceneCards,
  tagScriptScenes,
} from "./studio-scene-tagging";

describe("씬 자동 태깅", () => {
  it("키워드와 샷 지시어로 감정·분위기·샷을 판정하고 근거를 남긴다", () => {
    const suggestion = suggestSceneTags(
      "밤, 어둠 속에서 눈물이 흐른다. 슬프게 울며 얼굴 클로즈업.",
    );
    expect(suggestion.tags.emotion).toBe("sorrow");
    expect(suggestion.tags.mood).toBe("dark");
    expect(suggestion.tags.shot).toBe("close-up");
    expect(suggestion.tags.source).toBe("auto");
    expect(suggestion.confidence).toBe("high");
    expect(suggestion.signals.length).toBeGreaterThan(0);
  });

  it("신호가 없으면 기본값을 낮은 확신도로 돌려준다", () => {
    const suggestion = suggestSceneTags("그가 문을 연다.");
    expect(suggestion.tags).toEqual({
      emotion: "calm",
      mood: "daily",
      shot: "medium",
      source: "auto",
    });
    expect(suggestion.confidence).toBe("low");
  });

  it.each([
    "겨울 거리를 걷는다.", "서울역에서 전화를 받는다.", "총무가 명단을 읽는다.", "칼국수를 먹는다.",
    "따뜻한 분위기의 카페.", "쉬는 시간, 교실.", "무겁게 입을 연다.", "대치동 학원가.",
  ])("'%s'에는 감정을 나타내는 낱말이 없다", (text) => {
    const { tags, signals } = suggestSceneTags(text);
    expect(tags.emotion).toBe("calm");
    expect(signals.filter((signal) => signal.startsWith("감정:"))).toEqual([]);
    expect(countEmotionSignals(text).keywordHits).toBe(0);
  });

  it("다른 낱말 속 글자를 날씨나 시간, 장소로 읽지 않는다", () => {
    for (const text of [
      "공연을 준비한다.", "비밀을 털어놓는다.", "차가 멈춘다.", "책상 모서리에 앉는다.", "낮은 목소리로 말한다.",
      "고집을 부린다.", "손가락이 꿈틀한다.", "거리낌 없이 말한다.",
    ]) {
      expect(suggestSceneTags(text).signals, text).toEqual([]);
    }
  });

  it("짧게 적은 감정과 날씨도 읽고, 근거는 온전한 낱말로 남긴다", () => {
    expect(suggestSceneTags("비가 온다. 민지가 운다.")).toMatchObject({
      tags: { emotion: "sorrow", mood: "cold" },
      signals: ["감정:울다", "분위기:비"],
      confidence: "high",
    });
    expect(suggestSceneTags("화난 준호가 검을 뽑는다.").signals).toEqual(["감정:분노", "감정:칼"]);
  });

  it("느낌표 반복은 긴장으로, 두 사람 대화는 오버숄더로 읽는다", () => {
    expect(suggestSceneTags("멈춰! 지금 당장!").tags.emotion).toBe("tension");
    const dialogue = suggestSceneTags("왔어? 응, 왔어.", {
      dialogueCount: 2,
      characterCount: 2,
    });
    expect(dialogue.tags.shot).toBe("over-shoulder");
  });

  it("대본을 장면 단위로 묶고 컷 수를 실측한다", () => {
    const report = analyzeScriptForEditing({
      script: [
        "장면 1 교실",
        "[컷 1]",
        "민서: 왔어?",
        "[컷 2]",
        "햇살 아래 웃는다. 기쁘게 미소 짓는다.",
        "장면 2 골목",
        "[컷 3]",
        "밤 골목, 긴장한 채 숨죽인다. 추격이 시작된다!",
      ].join("\n"),
      characters: [{ id: "minseo", name: "민서" }],
    });
    const tagged = tagScriptScenes(report);
    expect(tagged).toHaveLength(2);
    expect(tagged[0]?.cutCount).toBe(2);
    expect(tagged[0]?.tags.emotion).toBe("joy");
    expect(tagged[1]?.cutCount).toBe(1);
    expect(tagged[1]?.tags.emotion).toBe("tension");
    expect(tagged[1]?.tags.mood).toBe("dark");
  });

  it("장면 카드는 안내 문장을 빼고 판정하며 컷 수는 모른다고 둔다", () => {
    const card = {
      ...createManualSceneCard({ id: "card-1", title: "이별" }),
      guide: "웃고 기쁘게 축하하는 장면",
      goal: "눈물을 참으며 이별을 말한다",
      conflict: "슬프게 울고 만다",
    };
    const tagged = tagSceneCards([card]);
    expect(tagged[0]?.tags.emotion).toBe("sorrow");
    expect(tagged[0]?.cutCount).toBeNull();
  });
});

describe("수동 수정과 일괄 생성 집계", () => {
  const report = analyzeScriptForEditing({
    script: "장면 1 교실\n[컷 1]\n민서: 왔어?\n[컷 2]\n민서: 응.",
    characters: [{ id: "minseo", name: "민서" }],
  });

  it("수동 태그는 자동 태깅을 다시 돌려도 남는다", () => {
    const auto = tagScriptScenes(report);
    const edited = overrideSceneTag(auto, "script-scene-1", {
      emotion: "flutter",
      shot: "close-up",
    });
    expect(edited[0]?.tags.source).toBe("manual");
    const rerun = mergeTagOverrides(tagScriptScenes(report), edited);
    expect(rerun[0]?.tags.emotion).toBe("flutter");
    expect(rerun[0]?.tags.shot).toBe("close-up");
  });

  it("단가가 없으면 총액을 지어내지 않고 단위만 집계한다", () => {
    const plan = buildBatchGenerationPlan(tagScriptScenes(report));
    expect(plan.sceneCount).toBe(1);
    expect(plan.totalUnits).toBe(2);
    expect(plan.entries[0]?.unitKind).toBe("cut");
    expect(plan.unitCredit).toBeNull();
    expect(plan.totalCredit).toBeNull();
    expect(plan.entries[0]?.promptSeed).toContain("S#1");
  });

  it("단가를 넘기면 총액을 계산하고 샷별로 묶는다", () => {
    const tagged = overrideSceneTag(tagScriptScenes(report), "script-scene-1", {
      shot: "wide",
    });
    const plan = buildBatchGenerationPlan(tagged, { unitCredit: 30 });
    expect(plan.totalCredit).toBe(60);
    expect(plan.byShot.wide).toBe(2);
  });

  it("카드 기반 계획은 장면 1단위로 센다", () => {
    const plan = buildBatchGenerationPlan(
      tagSceneCards([createManualSceneCard({ id: "c1", title: "도입" })]),
      { unitCredit: 10 },
    );
    expect(plan.entries[0]?.unitKind).toBe("scene");
    expect(plan.totalUnits).toBe(1);
    expect(plan.totalCredit).toBe(10);
  });
});
