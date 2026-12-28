import { describe, expect, it } from "vitest";

import {
  analyzeReverseWorldview,
  buildDirectingDnaPromptHint,
} from "./reverse-style-dna-extractor";
import { parseEpisodeSourcesFromText } from "./reverse-episode-parser";

const STYLE_SAMPLE = `
1화: 비 내리는 항구
장소: 항구 창고
컷 1 [클로즈업]
서준: "선배, 여기까지 따라온 거야? 조용히 돌아가."
서준: "이 열쇠는 절대 넘길 수 없어. 꼭 지켜야 해."
유나: "선배, 지금은 위험해요. 함께 돌아가요."
유나: "저도 이 열쇠의 진실을 알고 싶어요."
컷 2 [와이드샷]
(침묵)
서준이 달려가 문을 막아섰다.
컷 3 [로우앵글]
유나: "설마 저 배가 떠나려는 걸까요?"

2화: 다시 열린 문
장소: 항구 창고
컷 1 [클로즈업]
서준: "빨리 움직여! 시간 없어."
유나: "서준 씨, 뒤를 조심하세요!"
서준: "반드시 오늘 끝내자!"
`.trim();

describe("reverse-style-dna-extractor", () => {
  it("캐릭터별 말투 지문·종결어미·호칭·금지어 후보를 결정적으로 계산한다", () => {
    const episodes = parseEpisodeSourcesFromText(STYLE_SAMPLE);
    const report = analyzeReverseWorldview(episodes, { projectTitle: "항구 사건" });

    const seojunVoice = report.voiceFingerprints.find((item) => item.characterName === "서준");
    const yunaVoice = report.voiceFingerprints.find((item) => item.characterName === "유나");
    expect(seojunVoice?.dominantRegister).toBe("banmal");
    expect(seojunVoice?.basis).toBe("measured");
    expect(seojunVoice?.addressTerms.some((item) => item.term === "선배")).toBe(true);
    expect(seojunVoice?.suggestedForbiddenWords).toContain("습니다");

    expect(yunaVoice?.dominantRegister).toBe("haeyo");
    expect(yunaVoice?.suggestedForbiddenWords).not.toContain("야");
  });

  it("연출·페이싱 DNA(컷 수, 말풍선 호흡, 샷 비율, 클리프행어)와 다음 화 콘티 지침을 생성한다", () => {
    const episodes = parseEpisodeSourcesFromText(STYLE_SAMPLE);
    const report = analyzeReverseWorldview(episodes, { projectTitle: "항구 사건" });

    expect(report.directingDna.cutCountBasis).toBe("measured");
    expect(report.directingDna.averageCutsPerEpisode).toBe(2);
    expect(report.directingDna.averageBalloonChars).toBeGreaterThan(0);
    expect(report.directingDna.shotTagDistribution.some((item) => item.tag === "CU(클로즈업)")).toBe(true);
    expect(report.directingDna.episodes[0]?.cliffhangerKind).toBe("question");

    const sumRatio = Number((
      report.directingDna.actionRatio
      + report.directingDna.dialogueRatio
      + report.directingDna.silenceRatio
    ).toFixed(2));
    expect(sumRatio).toBeCloseTo(1, 1);

    const hint = buildDirectingDnaPromptHint(report);
    expect(hint).toContain("[연출 DNA 참고 — 항구 사건]");
    expect(hint).toContain("회차당 컷 수(실측)");
    expect(hint).toContain("항구 창고");
    expect(hint).toContain("열쇠");
  });
});
