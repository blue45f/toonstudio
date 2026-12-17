import { describe, expect, it } from "vitest";

import {
  assessBubbleFit,
  buildLocalizationBoard,
  countTextUnits,
  summarizeBubbleFit,
} from "./localization-board-model";

const EPISODES = [
  { episodeId: "ep1", label: "1화" },
  { episodeId: "ep2", label: "2화" },
];
const LANGUAGES = [
  { languageCode: "en", label: "영어" },
  { languageCode: "ja", label: "일본어" },
];

describe("buildLocalizationBoard 회차×언어 집계", () => {
  it("격자 순서대로 칸을 만들고 없는 칸은 missing으로 남긴다", () => {
    const board = buildLocalizationBoard(EPISODES, LANGUAGES, [
      {
        episodeId: "ep1",
        languageCode: "en",
        stages: {
          translation: "done",
          review: "done",
          lettering: "done",
          proofread: "done",
          "publish-ready": "done",
        },
      },
      { episodeId: "ep1", languageCode: "ja", stages: { translation: "done", review: "in-progress" } },
      { episodeId: "ep2", languageCode: "en", stages: { translation: "blocked" } },
    ]);
    expect(board.rows.map((row) => row.map((cell) => cell.state))).toEqual([
      ["done", "in-progress"],
      ["blocked", "missing"],
    ]);
    expect(board.rows[0]?.[1]?.nextStage).toBe("review");
    expect(board.rows[0]?.[0]?.nextStage).toBeNull();
    expect(board.overall.totalCells).toBe(4);
    expect(board.overall.missingCells).toBe(1);
    expect(board.overall.doneCells).toBe(1);
    expect(board.overall.blockedCells).toBe(1);
    // 기록된 공정 5+2+1=8칸 중 완료 6칸.
    expect(board.overall.knownStageSlots).toBe(8);
    expect(board.overall.completionRatio).toBeCloseTo(6 / 8);
    expect(board.byLanguage["ja"]?.missingCells).toBe(1);
    expect(board.byEpisode["ep2"]?.blockedStageSlots).toBe(1);
  });

  it("기록이 전혀 없으면 완료율은 0이 아니라 null이다(지어내지 않음)", () => {
    const board = buildLocalizationBoard(EPISODES, LANGUAGES, [
      { episodeId: "ep1", languageCode: "en", stages: {} },
    ]);
    expect(board.rows[0]?.[0]?.state).toBe("unknown");
    expect(board.rows[0]?.[0]?.nextStage).toBe("translation");
    expect(board.overall.completionRatio).toBeNull();
    expect(board.overall.unknownCells).toBe(1);
  });

  it("미기록 공정을 건너뛰지 않고 nextStage 후보에 넣는다", () => {
    const board = buildLocalizationBoard(EPISODES, LANGUAGES, [
      {
        episodeId: "ep1",
        languageCode: "en",
        stages: { translation: "done", lettering: "in-progress" },
      },
      { episodeId: "ep1", languageCode: "ja", stages: { translation: "done" } },
      {
        episodeId: "ep2",
        languageCode: "en",
        stages: {
          translation: "done",
          review: "done",
          lettering: "done",
          proofread: "done",
        },
      },
    ]);
    // 검수 기록이 비어 있으면 식자 중이어도 검수가 먼저다.
    expect(board.rows[0]?.[0]?.nextStage).toBe("review");
    expect(board.rows[0]?.[1]?.nextStage).toBe("review");
    expect(board.rows[1]?.[0]?.nextStage).toBe("publish-ready");
    // 칸 자체가 없으면 다음 공정을 정하지 않는다.
    expect(board.rows[1]?.[1]?.state).toBe("missing");
    expect(board.rows[1]?.[1]?.nextStage).toBeNull();
  });

  it("일부 공정만 done이어도 전부 기록·완료가 아니면 done 칸이 아니다", () => {
    const board = buildLocalizationBoard(EPISODES, LANGUAGES, [
      { episodeId: "ep1", languageCode: "en", stages: { translation: "done" } },
      {
        episodeId: "ep2",
        languageCode: "en",
        stages: { translation: "not-started", review: "not-started" },
      },
    ]);
    expect(board.rows[0]?.[0]?.state).toBe("in-progress");
    expect(board.rows[1]?.[0]?.state).toBe("not-started");
  });

  it("회차·언어 목록 자체의 중복 id는 명시하고 해당 칸을 unknown으로 판정한다", () => {
    const board = buildLocalizationBoard(
      [
        { episodeId: "ep1", label: "1화" },
        { episodeId: "ep1", label: "1화(중복)" },
        { episodeId: "ep2", label: "2화" },
      ],
      [
        { languageCode: "en", label: "영어" },
        { languageCode: "en", label: "영어(중복)" },
        { languageCode: "ja", label: "일본어" },
      ],
      [
        { episodeId: "ep1", languageCode: "en", stages: { translation: "done" } },
        { episodeId: "ep2", languageCode: "ja", stages: { translation: "done" } },
      ],
    );
    expect(board.duplicateEpisodeIds).toEqual(["ep1"]);
    expect(board.duplicateLanguageCodes).toEqual(["en"]);
    // 중복 회차 행과 중복 언어 열은 기록이 있어도 unknown이고 다음 공정을 정하지 않는다.
    expect(board.rows.map((row) => row.map((cell) => cell.state))).toEqual([
      ["unknown", "unknown", "unknown"],
      ["unknown", "unknown", "unknown"],
      ["unknown", "unknown", "in-progress"],
    ]);
    expect(board.rows[0]?.[0]?.nextStage).toBeNull();
    expect(board.rows[2]?.[2]?.nextStage).toBe("review");
    expect(board.overall.unknownCells).toBe(8);
  });

  it("중복 기록은 첫 것만 쓰고, 격자 밖 기록은 버린 수를 드러낸다", () => {
    const board = buildLocalizationBoard(EPISODES, LANGUAGES, [
      { episodeId: "ep1", languageCode: "en", stages: { translation: "done" } },
      { episodeId: "ep1", languageCode: "en", stages: { translation: "blocked" } },
      { episodeId: "ep9", languageCode: "en", stages: { translation: "done" } },
    ]);
    expect(board.rows[0]?.[0]?.stages.translation).toBe("done");
    expect(board.duplicateCellKeys).toHaveLength(1);
    expect(board.ignoredCellCount).toBe(1);
  });
});

describe("팽창률·말풍선 넘침 사전 검사", () => {
  it("grapheme 단위로 세고 공백 제외 옵션을 지원한다", () => {
    expect(countTextUnits("안녕 하세요")).toBe(6);
    expect(countTextUnits("안녕 하세요", { excludeWhitespace: true })).toBe(5);
    expect(countTextUnits("👨‍👩‍👧")).toBe(1);
    // 캐시된 Segmenter를 재사용해도 반복 호출 결과가 같다.
    expect(countTextUnits("안녕 하세요")).toBe(6);
    expect(countTextUnits("👨‍👩‍👧")).toBe(1);
  });

  it("붙는 문자가 있는 문자열도 grapheme 단위를 그대로 센다", () => {
    expect(countTextUnits("🇰🇷")).toBe(1);
    expect(countTextUnits("각")).toBe(1);
    expect(countTextUnits("e\u0301clair")).toBe(6);
    expect(countTextUnits("a\r\nb")).toBe(3);
    expect(countTextUnits("กํา")).toBe(2);
    expect(countTextUnits("ｶﾞ")).toBe(1);
    expect(countTextUnits("어서 가자!")).toBe(6);
  });

  it("팽창률과 수용량 대비 위험을 계산한다", () => {
    const fits = assessBubbleFit({
      lineId: "l1",
      sourceText: "가나다라마",
      translatedText: "abcdefgh",
      capacityUnits: 10,
    });
    expect(fits.expansionRatio).toBeCloseTo(8 / 5);
    expect(fits.deltaUnits).toBe(3);
    expect(fits.fillRatio).toBeCloseTo(0.8);
    expect(fits.risk).toBe("fits");

    const tight = assessBubbleFit({
      lineId: "l2",
      sourceText: "가나다라마",
      translatedText: "abcdefghi",
      capacityUnits: 10,
    });
    expect(tight.risk).toBe("tight");
    expect(tight.suggestedMinCapacityUnits).toBe(10);

    const overflow = assessBubbleFit({
      lineId: "l3",
      sourceText: "가나다라마",
      translatedText: "abcdefghijk",
      capacityUnits: 10,
    });
    expect(overflow.risk).toBe("overflow");
  });

  it("수용량을 모르면 팽창률이 커도 넘침을 단정하지 않는다", () => {
    const result = assessBubbleFit({
      lineId: "l4",
      sourceText: "짧다",
      translatedText: "a much longer translated line",
    });
    expect(result.expansionRatio).toBeGreaterThan(2);
    expect(result.fillRatio).toBeNull();
    expect(result.risk).toBe("unknown");
  });

  it("번역문이 없거나 비었거나 원문이 비면 팽창률은 null이다", () => {
    const untranslated = assessBubbleFit({ lineId: "l5", sourceText: "원문", capacityUnits: 10 });
    expect(untranslated.translatedUnits).toBeNull();
    expect(untranslated.expansionRatio).toBeNull();
    expect(untranslated.risk).toBe("unknown");

    for (const translatedText of ["", "   "]) {
      const empty = assessBubbleFit({
        lineId: "l5-empty",
        sourceText: "원문",
        translatedText,
        capacityUnits: 10,
      });
      expect(empty.translatedUnits).toBeNull();
      expect(empty.expansionRatio).toBeNull();
      expect(empty.deltaUnits).toBeNull();
      expect(empty.fillRatio).toBeNull();
      expect(empty.risk).toBe("unknown");
      expect(empty.suggestedMinCapacityUnits).toBeNull();
    }

    const emptySource = assessBubbleFit({
      lineId: "l6",
      sourceText: "",
      translatedText: "abc",
      capacityUnits: 10,
    });
    expect(emptySource.expansionRatio).toBeNull();
    expect(emptySource.risk).toBe("fits");
  });

  it("tight 기준이 잘못되면 RangeError를 던진다", () => {
    expect(() =>
      assessBubbleFit({ lineId: "l7", sourceText: "a", translatedText: "b" }, { tightFillRatio: 0 }),
    ).toThrow(RangeError);
    expect(() =>
      assessBubbleFit({ lineId: "l7", sourceText: "a", translatedText: "b" }, { tightFillRatio: 1.5 }),
    ).toThrow(RangeError);
  });

  it("요약은 위험별 개수·평균 팽창률·위험 순 정렬을 낸다", () => {
    const summary = summarizeBubbleFit([
      { lineId: "a", sourceText: "가나다라", translatedText: "abcd", capacityUnits: 10 },
      { lineId: "b", sourceText: "가나다라", translatedText: "abcdefghijkl", capacityUnits: 10 },
      { lineId: "c", sourceText: "가나다라", translatedText: "", capacityUnits: 10 },
    ]);
    expect(summary.results.map((result) => result.lineId)).toEqual(["a", "b", "c"]);
    expect(summary.overflowCount).toBe(1);
    expect(summary.fitsCount).toBe(1);
    expect(summary.unknownCount).toBe(1);
    expect(summary.assessedLines).toBe(2);
    expect(summary.meanExpansionRatio).toBeCloseTo((1 + 3) / 2);
    expect(summary.maxExpansionRatio).toBeCloseTo(3);
    expect(summary.riskiestFirst.map((result) => result.lineId)).toEqual(["b", "a", "c"]);
  });
});

describe("localization-board-model 중복 칸 집계와 위험 순서", () => {
  it("정본을 모르는 중복 칸의 공정 기록은 완료율에 넣지 않는다", () => {
    const board = buildLocalizationBoard(
      [
        { episodeId: "ep1", label: "1화" },
        { episodeId: "ep1", label: "1화 중복" },
        { episodeId: "ep2", label: "2화" },
      ],
      [{ languageCode: "en", label: "영어" }],
      [
        {
          episodeId: "ep1",
          languageCode: "en",
          stages: {
            translation: "done",
            review: "done",
            lettering: "done",
            proofread: "done",
            "publish-ready": "done",
          },
        },
      ],
    );
    expect(board.overall.unknownCells).toBe(2);
    expect(board.overall.knownStageSlots).toBe(0);
    expect(board.overall.completionRatio).toBeNull();
  });

  it("수용량을 모르는 줄은 위험 순서 뒤에 입력 순서대로 남는다", () => {
    const summary = summarizeBubbleFit([
      { lineId: "unknown-1", sourceText: "가", translatedText: "abcd" },
      { lineId: "fits", sourceText: "가", translatedText: "ab", capacityUnits: 10 },
      { lineId: "unknown-2", sourceText: "가", translatedText: "abcdef" },
    ]);
    expect(summary.riskiestFirst.map((result) => result.lineId)).toEqual([
      "fits",
      "unknown-1",
      "unknown-2",
    ]);
  });
});
