import { describe, expect, it } from "vitest";

import {
  applyAllRecommendedImprovements,
  applyImprovementActionToChatScript,
  CHAT_SCRIPT_PRESETS,
  HIGH_TEXT_DENSITY_CHAR_LIMIT,
  parseChatScriptToPacedCuts,
  simulateReaderRetentionAndComments,
} from "./reader-insight-simulator";

describe("parseChatScriptToPacedCuts", () => {
  it("짧은 티키타카 대사를 640px/120px 여백과 좌우 교차 시선 흐름으로 변환한다", () => {
    const script = [
      "지수: 오늘 진짜 지각이다!!",
      "민호: 조심해, 모퉁이!",
    ].join("\n");

    const parsed = parseChatScriptToPacedCuts(script, "romance");

    expect(parsed.cuts).toHaveLength(2);
    expect(parsed.speakerCount).toBe(2);
    expect(parsed.speakers).toEqual(["지수", "민호"]);
    expect(parsed.cuts[0]?.beat).toBe("banter");
    expect(parsed.cuts[0]?.cutHeightPx).toBe(640);
    expect(parsed.cuts[0]?.gutterPx).toBe(120);
    expect(parsed.cuts[0]?.eyeFlowSide).toBe("left");
    expect(parsed.cuts[1]?.beat).toBe("banter");
    expect(parsed.cuts[1]?.cutHeightPx).toBe(640);
    expect(parsed.cuts[1]?.gutterPx).toBe(120);
    expect(parsed.cuts[1]?.eyeFlowSide).toBe("right");
    expect(parsed.earlyConflictDetected).toBe(true);
    expect(parsed.eyeFlowBalanceScore).toBeGreaterThanOrEqual(80);
    expect(parsed.totalScrollHeightPx).toBe(640 + 120 + 640);
  });

  it("극적 반전·클리프행어 컷을 1120px/260px 여백으로 자동 승격한다", () => {
    const script = [
      "세린: 지금 문이 잠겼어!",
      "카엘: 뒤돌아보지 마!",
      "카엘: [클리프행어] 사실은 처음부터 네가 마지막 열쇠였어...",
    ].join("\n");

    const parsed = parseChatScriptToPacedCuts(script, "fantasy-twist");
    const lastCut = parsed.cuts[2];

    expect(lastCut?.beat).toBe("reveal");
    expect(lastCut?.cutHeightPx).toBe(1120);
    expect(lastCut?.gutterPx).toBe(260);
    expect(lastCut?.text).not.toContain("[클리프행어]");
    expect(parsed.hasCliffhangerEnding).toBe(true);
  });

  it("효과음·나레이션·괄호·대괄호 화자·전각 콜론·URL을 정확히 분류하고 65자 초과 밀도를 표시한다", () => {
    const longDialogue = "가".repeat(HIGH_TEXT_DENSITY_CHAR_LIMIT + 10);
    const script = [
      "[지수] 잠깐만 멈춰!",
      "민호：여기 봐!",
      "*쾅 — 문이 닫힌다*",
      "(복도에 정적이 흐른다)",
      "나레이션: https://example.com 링크는 화자로 오인되지 않는다.",
      `지수: ${longDialogue}`,
      "---",
    ].join("\n");

    const parsed = parseChatScriptToPacedCuts(script, "romance");

    expect(parsed.cuts).toHaveLength(6);
    expect(parsed.cuts[0]?.speaker).toBe("지수");
    expect(parsed.cuts[1]?.speaker).toBe("민호");
    expect(parsed.cuts[2]?.lineKind).toBe("sfx");
    expect(parsed.cuts[2]?.eyeFlowSide).toBe("center");
    expect(parsed.cuts[3]?.lineKind).toBe("narration");
    expect(parsed.cuts[4]?.lineKind).toBe("narration");
    expect(parsed.cuts[5]?.isHighTextDensity).toBe(true);
    expect(parsed.denseCutIndices).toEqual([6]);
  });

  it("빈 입력에서도 예외 없이 0 지표를 반환한다", () => {
    const parsed = parseChatScriptToPacedCuts("   \n---\n  ", "romance");
    expect(parsed.cuts).toEqual([]);
    expect(parsed.speakerCount).toBe(0);
    expect(parsed.totalScrollHeightPx).toBe(0);
    expect(parsed.eyeFlowBalanceScore).toBe(0);
  });
});

describe("simulateReaderRetentionAndComments", () => {
  it("동일 입력에 대해 100% 결정론 결과와 4종 독자 페르소나·3종 개선 액션을 반환한다", () => {
    const romancePreset = CHAT_SCRIPT_PRESETS.find((preset) => preset.id === "romance")!;
    const parsed = parseChatScriptToPacedCuts(romancePreset.script, "romance");

    const first = simulateReaderRetentionAndComments(parsed.cuts, "romance");
    const second = simulateReaderRetentionAndComments(parsed.cuts, "romance");

    expect(first).toEqual(second);
    expect(first.hookScore).toBeGreaterThanOrEqual(0);
    expect(first.hookScore).toBeLessThanOrEqual(100);
    expect(first.expectedCompletionRate).toBeGreaterThan(0);
    expect(first.expectedCompletionRate).toBeLessThanOrEqual(100);
    expect(first.personaComments.map((item) => item.personaName)).toEqual([
      "로맨스 정주행 독자",
      "액션 전개 중시 독자",
      "일상툰 공감사냥꾼",
      "판타지 설정 덕후",
    ]);
    expect(first.improvementActions.map((item) => item.label)).toEqual([
      "대사 2줄 분할",
      "클리프행어 여백 확대",
      "초반 3컷 내 갈등 배치",
    ]);
  });

  it("대사 65자 초과 컷과 동일 호흡 3컷 연속 정체 컷에 highDropOff 경고를 표시한다", () => {
    const denseAndStagnant = [
      "하린: 오늘도 알람을 세 개나 맞추고 겨우 눈을 떴어.",
      "도윤: 나는 버스 정류장에서 텀블러를 두고 온 걸 알았어.",
      "하린: 회사 앞 카페 줄이 생각보다 길어서 조금 기다렸어.",
      "도윤: 그러고 나서 자리에 앉아 메일을 열어보니 오늘 오전 회의 자료가 전부 밀려 있었고 오후 일정까지 한 번에 겹쳐 버려서 머리가 아팠어.",
    ].join("\n");

    const parsed = parseChatScriptToPacedCuts(denseAndStagnant, "daily-comedy");
    const sim = simulateReaderRetentionAndComments(parsed.cuts, "daily-comedy");

    expect(sim.cutRetention[2]?.highDropOff).toBe(true);
    expect(sim.cutRetention[2]?.riskReasons.some((reason) => reason.includes("연속 정체"))).toBe(true);
    expect(sim.cutRetention[2]?.riskReasons.some((reason) => reason.includes("초반 3컷"))).toBe(true);
    expect(sim.cutRetention[3]?.highDropOff).toBe(true);
    expect(sim.cutRetention[3]?.riskReasons.some((reason) => reason.includes("65자 초과"))).toBe(true);
    expect(sim.highDropOffCutIndices).toContain(3);
    expect(sim.highDropOffCutIndices).toContain(4);
  });

  it("초반 3컷 갈등과 짧은 대사가 있을 때 평탄·고밀도 도입보다 0~3초 훅 점수가 높다", () => {
    const strongOpening = parseChatScriptToPacedCuts(
      ["지수: 오늘 진짜 지각이다!!", "민호: 조심해, 모퉁이!", "*쾅 — 커피가 쏟아진다*"].join("\n"),
      "romance",
    );
    const weakOpening = parseChatScriptToPacedCuts(
      [
        "나레이션: 오늘은 평소와 다름없이 조용한 화요일 아침이었고 창문 너머로 바람이 천천히 불어오고 있었으며 거리는 한산한 분위기였다.",
        "지수: 그냥 걸어가는 중이야.",
        "민호: 나도 천천히 가는 중이야.",
      ].join("\n"),
      "romance",
    );

    const strongSim = simulateReaderRetentionAndComments(strongOpening.cuts, "romance");
    const weakSim = simulateReaderRetentionAndComments(weakOpening.cuts, "romance");

    expect(strongSim.hookScore).toBeGreaterThan(weakSim.hookScore + 20);
  });

  it("/studio/ai-lab 3단계 크레딧 캐스케이드용 프롬프트 팩을 JSON과 마크다운으로 생성한다", () => {
    const fantasyPreset = CHAT_SCRIPT_PRESETS.find((preset) => preset.id === "fantasy-twist")!;
    const parsed = parseChatScriptToPacedCuts(fantasyPreset.script, "fantasy-twist");
    const sim = simulateReaderRetentionAndComments(parsed.cuts, "fantasy-twist");

    expect(sim.promptPack.targetRoute).toBe("/studio/ai-lab");
    expect(sim.promptPack.estimatedLocalCostKrw).toBe(0);
    expect(sim.promptPack.cascadeLabel).toContain("3단계 크레딧 캐스케이드");
    expect(sim.promptPack.markdownPrompt).toContain("0~3초 첫 화면 훅");
    expect(sim.promptPack.markdownPrompt).toContain("판타지 설정 덕후");

    const parsedJson = JSON.parse(sim.promptPack.jsonPayload) as {
      targetRoute: string;
      creditCascade: string[];
      cuts: unknown[];
    };
    expect(parsedJson.targetRoute).toBe("/studio/ai-lab");
    expect(parsedJson.creditCascade).toHaveLength(3);
    expect(parsedJson.cuts).toHaveLength(parsed.cuts.length);
  });
});

describe("개선안 결정론 반영 및 멱등성", () => {
  it("대사 2줄 분할이 65자 초과 컷을 모두 해소한다", () => {
    const romancePreset = CHAT_SCRIPT_PRESETS.find((preset) => preset.id === "romance")!;
    const before = parseChatScriptToPacedCuts(romancePreset.script, "romance");
    expect(before.denseCutIndices.length).toBeGreaterThan(0);

    const improved = applyImprovementActionToChatScript(
      romancePreset.script,
      "split-dialogue",
      "romance",
    );
    expect(improved.changed).toBe(true);

    const after = parseChatScriptToPacedCuts(improved.nextChatText, "romance");
    expect(after.denseCutIndices).toEqual([]);
    expect(after.cuts.length).toBeGreaterThan(before.cuts.length);
  });

  it("클리프행어 여백 확대가 마지막 컷을 1120px/260px로 전환한다", () => {
    const script = ["지수: 오늘 진짜 지각이다!!", "민호: 조심해, 모퉁이!", "지수: 휴, 살았다."].join("\n");
    const improved = applyImprovementActionToChatScript(
      script,
      "expand-cliffhanger-gutter",
      "romance",
    );
    expect(improved.changed).toBe(true);

    const after = parseChatScriptToPacedCuts(improved.nextChatText, "romance");
    const lastCut = after.cuts[after.cuts.length - 1];
    expect(after.hasCliffhangerEnding).toBe(true);
    expect(lastCut?.cutHeightPx).toBe(1120);
    expect(lastCut?.gutterPx).toBe(260);
  });

  it("초반 3컷 내 갈등 배치가 훅 점수를 끌어올린다", () => {
    const comedyPreset = CHAT_SCRIPT_PRESETS.find((preset) => preset.id === "daily-comedy")!;
    const beforeParsed = parseChatScriptToPacedCuts(comedyPreset.script, "daily-comedy");
    const beforeSim = simulateReaderRetentionAndComments(beforeParsed.cuts, "daily-comedy");

    const improved = applyImprovementActionToChatScript(
      comedyPreset.script,
      "frontload-early-conflict",
      "daily-comedy",
    );
    expect(improved.changed).toBe(true);

    const afterParsed = parseChatScriptToPacedCuts(improved.nextChatText, "daily-comedy");
    const afterSim = simulateReaderRetentionAndComments(afterParsed.cuts, "daily-comedy");
    expect(afterParsed.earlyConflictDetected).toBe(true);
    expect(afterSim.hookScore).toBeGreaterThan(beforeSim.hookScore);
  });

  it("모든 3종 샘플 프리셋에서 개선안 자동 반영이 지표를 개선하고 재호출 시 멱등적이다", () => {
    for (const preset of CHAT_SCRIPT_PRESETS) {
      const beforeParsed = parseChatScriptToPacedCuts(preset.script, preset.id);
      const beforeSim = simulateReaderRetentionAndComments(beforeParsed.cuts, preset.id);

      const firstPass = applyAllRecommendedImprovements(preset.script, preset.id);
      expect(firstPass.changed).toBe(true);
      expect(firstPass.appliedActions.length).toBeGreaterThan(0);

      const afterParsed = parseChatScriptToPacedCuts(firstPass.nextChatText, preset.id);
      const afterSim = simulateReaderRetentionAndComments(afterParsed.cuts, preset.id);

      expect(afterParsed.denseCutIndices).toEqual([]);
      expect(afterParsed.hasCliffhangerEnding).toBe(true);
      expect(afterParsed.earlyConflictDetected).toBe(true);
      expect(afterSim.hookScore).toBeGreaterThanOrEqual(beforeSim.hookScore);
      expect(afterSim.expectedCompletionRate).toBeGreaterThanOrEqual(beforeSim.expectedCompletionRate);

      const secondPass = applyAllRecommendedImprovements(firstPass.nextChatText, preset.id);
      expect(secondPass.changed).toBe(false);
    }
  });
});
