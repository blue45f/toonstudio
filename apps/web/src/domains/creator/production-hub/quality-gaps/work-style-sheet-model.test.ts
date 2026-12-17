import { describe, expect, it } from "vitest";

import {
  checkDialogueAgainstVoiceCard,
  checkGlossaryText,
  deriveWorkDisplayValues,
  summarizeWorkStyleSheet,
  validateGlossary,
  validateWorkMetadata,
  voiceCardMissingFields,
  type CharacterVoiceCard,
  type GlossaryEntry,
  type WorkMetadata,
} from "./work-style-sheet-model";

const glossary: GlossaryEntry[] = [
  { id: "g1", standardForm: "마법검", forbiddenForms: ["마법 검", "매직소드"] },
  { id: "g2", standardForm: "왕도", forbiddenForms: ["수도"] },
];

const metadata: WorkMetadata = {
  title: "달빛 기사단",
  subtitle: "첫 번째 맹세",
  authorName: "작가",
  genres: ["판타지", "액션", "판타지"],
  ageRating: "teen",
  serialStatus: "serializing",
  synopsis: "기사단의 이야기",
  tags: ["기사"],
};

const voiceCard: CharacterVoiceCard = {
  characterId: "c1",
  characterName: "루나",
  speechLevel: "polite",
  endingExamples: ["~예요"],
  catchphrases: ["달이 보고 있어요"],
  forbiddenExpressions: ["야, 너"],
  addressTerms: [{ target: "단장", term: "단장님" }],
};

describe("용어집 금지 표기 검사", () => {
  it("금지 표기를 등장 순서대로 찾고 표준 표기를 함께 알려 준다", () => {
    const findings = checkGlossaryText("그는 마법 검을 들고 수도로 향했다.", glossary);
    expect(findings.map((finding) => finding.foundForm)).toEqual(["마법 검", "수도"]);
    expect(findings[0]?.standardForm).toBe("마법검");
    expect(findings[0]?.index).toBe(3);
    // detail은 템플릿이고 동적 값은 detailValues로 따로 온다.
    expect(findings[0]?.detail.ko).toContain("{foundForm}");
    expect(findings[0]?.detail.ko).not.toContain("마법 검");
    expect(findings[0]?.detailValues).toEqual({ foundForm: "마법 검", standardForm: "마법검" });
  });

  it("표준 표기만 쓴 본문에서는 아무것도 찾지 않는다", () => {
    expect(checkGlossaryText("그는 마법검을 들고 왕도로 향했다.", glossary)).toHaveLength(0);
    expect(checkGlossaryText("", glossary)).toHaveLength(0);
    expect(checkGlossaryText("마법 검", [])).toHaveLength(0);
  });

  it("표준 표기와 겹치는 구간은 금지 표기로 세지 않는다", () => {
    const entries: GlossaryEntry[] = [
      { id: "g1", standardForm: "마법검", forbiddenForms: ["법검"] },
    ];
    expect(checkGlossaryText("마법검을 들었다.", entries)).toHaveLength(0);
    expect(checkGlossaryText("법검을 들었다.", entries)).toHaveLength(1);
  });

  it("금지 표기끼리 겹치면 더 긴 표기를 우선한다", () => {
    const entries: GlossaryEntry[] = [
      { id: "g1", standardForm: "마법검", forbiddenForms: ["마법 검", "마법"] },
    ];
    const findings = checkGlossaryText("마법 검을 들었다.", entries);
    expect(findings.map((finding) => finding.foundForm)).toEqual(["마법 검"]);
  });

  it("표준 구간이 여럿이고 금지 표기끼리 겹쳐도 구간 판정이 정확하다", () => {
    const entries: GlossaryEntry[] = [
      { id: "g1", standardForm: "마법검", forbiddenForms: ["법검", "마법 검"] },
      { id: "g2", standardForm: "왕도", forbiddenForms: ["수도", "도"] },
    ];
    // 표준 표기 안의 법검·도는 세지 않고, 수도 안의 도는 더 긴 수도에 밀린다.
    const findings = checkGlossaryText("마법검과 왕도, 법검과 마법 검, 수도로", entries);
    expect(findings.map((finding) => finding.foundForm)).toEqual(["법검", "마법 검", "수도"]);
  });

  it("같은 표기의 겹치는 등장은 왼쪽부터 겹치지 않게 세고, 접미사 표기도 찾는다", () => {
    const entries: GlossaryEntry[] = [
      { id: "g1", standardForm: "표준", forbiddenForms: ["abcd", "bcd", "cd"] },
      { id: "g2", standardForm: "", forbiddenForms: ["aaa"] },
    ];
    // 접미사 표기 bcd·cd는 더 긴 abcd에 밀리고, aaaaaa의 aaa는 겹치지 않게 두 번만 센다.
    const findings = checkGlossaryText("xabcd aaaaaa", entries);
    expect(findings.map((finding) => [finding.foundForm, finding.index])).toEqual([
      ["abcd", 1],
      ["aaa", 6],
      ["aaa", 9],
    ]);
  });

  it("같은 금지 표기가 두 항목에 있으면 먼저 등록한 항목으로 보고한다", () => {
    const entries: GlossaryEntry[] = [
      { id: "g1", standardForm: "왕도", forbiddenForms: ["수도"] },
      { id: "g2", standardForm: "도성", forbiddenForms: ["수도"] },
    ];
    const findings = checkGlossaryText("수도로 향했다", entries);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.entryId).toBe("g1");
  });

  it("용어집 자체의 모순을 찾는다", () => {
    const issues = validateGlossary([
      { id: "a", standardForm: "왕도", forbiddenForms: ["왕도", "마법검"] },
      { id: "b", standardForm: "왕도", forbiddenForms: [] },
      { id: "c", standardForm: "마법검", forbiddenForms: [] },
      { id: "d", standardForm: "  ", forbiddenForms: [] },
    ]);
    const codes = issues.map((issue) => issue.code);
    expect(codes).toContain("glossary-duplicate-standard");
    expect(codes).toContain("glossary-forbidden-equals-standard");
    expect(codes).toContain("glossary-forbidden-is-other-standard");
    expect(codes).toContain("glossary-empty-standard");
    expect(issues.find((issue) => issue.code === "glossary-duplicate-standard")?.detailValues).toEqual({
      standardForm: "왕도",
    });
    expect(validateGlossary(glossary)).toHaveLength(0);
  });
});

describe("캐릭터 말투 카드", () => {
  it("금지 표현이 든 대사를 찾는다", () => {
    const findings = checkDialogueAgainstVoiceCard("야, 너 지금 뭐 하는 거예요?", voiceCard);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.foundExpression).toBe("야, 너");
    expect(findings[0]?.detailValues).toEqual({ characterName: "루나", expression: "야, 너" });
    expect(checkDialogueAgainstVoiceCard("단장님, 달이 보고 있어요.", voiceCard)).toHaveLength(0);
  });

  it("채우지 않은 항목을 누락 목록으로 돌려준다", () => {
    expect(voiceCardMissingFields(voiceCard)).toEqual([]);
    const empty: CharacterVoiceCard = {
      characterId: "c2",
      characterName: "미정",
      endingExamples: [],
      catchphrases: [],
      forbiddenExpressions: [],
      addressTerms: [],
    };
    expect(voiceCardMissingFields(empty)).toEqual([
      "speechLevel",
      "endingExamples",
      "catchphrases",
      "addressTerms",
    ]);
  });
});

describe("작품 메타데이터 단일 원본과 파생 표시값", () => {
  it("제목·부제·장르·등급·상태를 한 줄 표시값으로 파생한다", () => {
    const display = deriveWorkDisplayValues(metadata);
    expect(display.displayTitle).toBe("달빛 기사단 — 첫 번째 맹세");
    expect(display.genreLine).toBe("판타지 · 액션");
    // 장르는 사용자 입력이라 템플릿에 섞지 않고 자리표시 값으로 따로 건넨다.
    expect(display.metaLine.ko).toBe("{genres} · 청소년 이용가 · 연재 중");
    expect(display.metaLine.en).toBe("{genres} · Teen · Serializing");
    expect(display.metaLineValues).toEqual({ genres: "판타지 · 액션" });
    expect(display.missingFields).toEqual([]);
  });

  it("없는 값은 지어내지 않고 빼고 누락으로 보고한다", () => {
    const display = deriveWorkDisplayValues({
      title: "  ",
      genres: [],
      ageRating: "unrated",
      serialStatus: "preparing",
      tags: [],
    });
    expect(display.displayTitle).toBeNull();
    expect(display.genreLine).toBeNull();
    expect(display.metaLine.ko).toBe("연재 준비 중");
    expect(display.metaLineValues).toEqual({});
    expect(display.missingFields).toEqual(["title", "authorName", "genres", "ageRating", "synopsis"]);
  });

  it("메타데이터 문제를 심각도와 함께 찾는다", () => {
    const issues = validateWorkMetadata({
      title: "",
      genres: ["판타지", "판타지"],
      ageRating: "unrated",
      serialStatus: "preparing",
      tags: [],
    });
    expect(issues.find((issue) => issue.code === "metadata-empty-title")?.severity).toBe("error");
    expect(issues.map((issue) => issue.code)).toContain("metadata-duplicate-genre");
    expect(issues.map((issue) => issue.code)).toContain("metadata-unrated");
    expect(validateWorkMetadata(metadata).map((issue) => issue.code)).toEqual(["metadata-duplicate-genre"]);
  });
});

describe("스타일 시트 전체 요약", () => {
  it("error가 없으면 ready이고, 말투 카드 중복은 error로 막는다", () => {
    const ok = summarizeWorkStyleSheet({ metadata, glossary, voiceCards: [voiceCard] });
    expect(ok.ready).toBe(true);
    expect(ok.glossaryCount).toBe(2);
    expect(ok.incompleteVoiceCardNames).toEqual([]);

    const duplicated = summarizeWorkStyleSheet({
      metadata,
      glossary,
      voiceCards: [voiceCard, voiceCard],
    });
    expect(duplicated.ready).toBe(false);
    expect(duplicated.issues.map((issue) => issue.code)).toContain("voice-card-duplicate-character");
  });
});

describe("work-style-sheet-model 요약 경계", () => {
  it("장르가 없으면 경고로 올리고, 비어 있는 말투 카드는 이름으로 드러낸다", () => {
    expect(
      validateWorkMetadata({ ...metadata, genres: [" ", ""] }).map((issue) => issue.code),
    ).toContain("metadata-no-genre");

    const incomplete: CharacterVoiceCard = {
      characterId: "c2",
      characterName: "미완성 캐릭터",
      endingExamples: [],
      catchphrases: [],
      forbiddenExpressions: [],
      addressTerms: [],
    };
    const summary = summarizeWorkStyleSheet({
      metadata,
      glossary,
      voiceCards: [voiceCard, incomplete],
    });
    expect(summary.incompleteVoiceCardNames).toEqual(["미완성 캐릭터"]);
  });

  it("겹치는 표준 표기 구간 안의 금지 표기는 세지 않고 빈 금지 표기는 무시한다", () => {
    const findings = checkGlossaryText("마법검술과 검", [
      { id: "g1", standardForm: "마법검", forbiddenForms: ["", "검"] },
      { id: "g2", standardForm: "검술", forbiddenForms: ["술"] },
    ]);
    // "마법검술" 안의 검·술은 겹친 표준 구간(마법검+검술) 안이라 제외되고,
    // 뒤의 홀로 선 "검"만 금지 표기로 남는다.
    expect(findings.map((finding) => [finding.foundForm, finding.index])).toEqual([["검", 6]]);
  });
});
