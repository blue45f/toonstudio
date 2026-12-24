import { describe, expect, it } from "vitest";

import { auditAndNormalizeContinuityTerms } from "./continuity-term-guard";

describe("초안의 용어·조사 점검", () => {
  it.each([
    ["Luke이(가) 문을 연다.", "Luke이(가)"],
    ["Mark를(을) 따라간다.", "Mark를(을)"],
    ["🎬은(는) 장면을 바꾼다.", "🎬은(는)"],
  ])("읽는 소리를 모르는 이름의 두 벌 조사는 통과시키지 않고 직접 고칠 곳으로 센다: %s", (text, matchedText) => {
    const guard = auditAndNormalizeContinuityTerms(text);
    expect(guard.cleanPassed).toBe(false);
    expect(guard.normalizedText).toBe(text);
    expect(guard.issues).toEqual([expect.objectContaining({ kind: "mechanical-particle", matchedText, suggestedReplacement: null })]);
    expect(guard.summaryBadgeKo).toBe("용어·조사 직접 고칠 곳 1건");
  });

  it("고칠 수 있는 곳과 직접 고칠 곳을 나누어 센다", () => {
    const guard = auditAndNormalizeContinuityTerms("하루은(는) 컨텐츠를 만든다. 바다가(이) 보인다. Luke이(가) 웃는다.");
    expect(guard.normalizedText).toBe("하루는 콘텐츠를 만든다. 바다가 보인다. Luke이(가) 웃는다.");
    expect(guard.issueCount).toBe(4);
    expect(guard.issues.map((issue) => issue.suggestedReplacement)).toEqual(["콘텐츠", "하루는", "바다가", null]);
    expect(guard.summaryBadgeKo).toBe("용어·조사 교정 가능 3건 · 직접 고칠 곳 1건");
  });

  it("팀 사전으로 이름을 바꾼 자리에서는 바뀐 이름에 맞는 조사를 고른다", () => {
    const rules = [{ wrongVariant: "왕", canonicalTerm: "공주" }];
    expect(auditAndNormalizeContinuityTerms("왕이(가) 웃는다.", rules).normalizedText).toBe("공주가 웃는다.");
  });

  it("고칠 수 있는 곳만 있으면 예전과 같이 알리고, 조사가 아닌 글은 통과시킨다", () => {
    expect(auditAndNormalizeContinuityTerms("하루은(는) 웃는다.").summaryBadgeKo).toBe("용어·조사 교정 가능 1건");
    expect(auditAndNormalizeContinuityTerms("작가(이)라면 사과(와인 빛)를 고른다.").summaryBadgeKo).toBe("용어·조사 일관성 통과 (0건)");
  });
});
