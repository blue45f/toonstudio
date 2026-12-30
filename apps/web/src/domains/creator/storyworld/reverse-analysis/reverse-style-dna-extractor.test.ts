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
  it("복원본의 8화 6컷과 10화 3컷을 따로 세고, 대사 없는 컷과 이름 없는 말풍선을 구분한다", () => {
    const script = [
      "8화", "1컷", "“나침반”", "2컷", "“기다려”", "3컷", "“여기야”",
      "4컷", "“나침반”", "“기다려”", "5컷", "“여기야”", "6컷",
      "10화", "1컷", "소현: “나침반”", "2컷", "예원: “기다려”", "3컷", "채린: “여기야”",
    ].join("\n");
    const report = analyzeReverseWorldview(parseEpisodeSourcesFromText(script), { projectTitle: "나침반" });
    expect(report.directingDna.episodes).toMatchObject([
      { episodeNumber: 8, cutCount: 6, dialogueCharCount: 18, silenceCutCount: 0, cutCountBasis: "measured" },
      { episodeNumber: 10, cutCount: 3, dialogueCharCount: 9, silenceCutCount: 0, cutCountBasis: "measured" },
    ]);
    expect(report.directingDna.averageCutsPerEpisode).toBe(4.5);
    expect(report.characters.map(item => item.name).sort()).toEqual(["소현", "예원", "채린"].sort());
    expect(report.characters.every(item => item.episodeNumbers.join() === "10")).toBe(true);
  });

  it("장면 번호가 컷 번호와 섞여도 실제 컷만 집계하고 장면의 장소는 보존한다", () => {
    const episodes = parseEpisodeSourcesFromText([
      "EP. 8", "장면 8 항구 창고", "Panel 1", "Min: “Wait!”", "Scene 12", "Panel 2 “Why?”",
      "10화", "S#9 시장 골목", "1컷 소리: 기다려!", "씬 6 대합실", "2컷 지우: 여기야?",
    ].join("\n"));
    const report = analyzeReverseWorldview(episodes, { projectTitle: "재회" });
    expect(report.directingDna.episodes.map(ep => [ep.cutCount, ep.cliffhangerKind])).toEqual([
      [2, "question"], [2, "question"],
    ]);
    expect(report.directingDna.cutCountBasis).toBe("measured");
    expect(report.locations.map(item => item.name)).toEqual(expect.arrayContaining(["항구 창고", "시장 골목", "대합실"]));
    expect(report.characters.map(item => item.name).sort()).toEqual(["Min", "소리", "지우"].sort());
  });

  it.each(["장면 1 항구\n씬 2 골목", "컷 1\n컷 3", "컷 1\n컷 1", "0컷\n1컷", "Panel 8\nPanel 9"])(
    "장면뿐이거나 순서가 불분명하면 전체도 추정으로 남긴다 · %s",
    raw => {
      const report = analyzeReverseWorldview(parseEpisodeSourcesFromText("1화\n1컷\n2화\n" + raw), { projectTitle: "항구" });
      expect(report.directingDna.episodes.map(ep => ep.cutCountBasis)).toEqual(["measured", "inferred"]);
      expect(report.directingDna.cutCountBasis).toBe("inferred");
    },
  );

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
