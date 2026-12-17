import { describe, expect, it } from "vitest";

import {
  choseongOf,
  collectHangulIndexKeys,
  decomposeHangulSyllable,
  matchesHangulAlternative,
  normalizeHangulSearchText,
  planHangulSearch,
} from "./hangul-search-grams";

describe("한글 자모 분해", () => {
  it("음절을 초성·중성·종성 호환 자모로 나눈다", () => {
    expect(decomposeHangulSyllable("벨")).toEqual({ choseong: "ㅂ", jungseong: "ㅔ", jongseong: "ㄹ" });
    expect(decomposeHangulSyllable("가")).toEqual({ choseong: "ㄱ", jungseong: "ㅏ", jongseong: "" });
    expect(decomposeHangulSyllable("힣")).toEqual({ choseong: "ㅎ", jungseong: "ㅣ", jongseong: "ㅎ" });
    expect(decomposeHangulSyllable("A")).toBeNull();
    expect(choseongOf("던")).toBe("ㄷ");
    expect(choseongOf("ㅃ")).toBe("ㅃ");
    expect(choseongOf("x")).toBeNull();
  });

  it("NFD로 들어온 한글도 NFC로 합치고 공백·대소문자를 정규화한다", () => {
    expect(normalizeHangulSearchText("레벨 업 A")).toBe("레벨업a");
  });
});

describe("2음절·초성 검색 계획", () => {
  it("완성 2음절은 g: 키 하나로 정확 일치하고 받침 분리 대안을 함께 만든다", () => {
    const plan = planHangulSearch("레벨");
    expect(plan?.alternatives[0]).toMatchObject({ keys: ["g:레벨"], exact: true });
    // IME 조합 중 "레베"+"ㄹ…"일 수 있다.
    expect(plan?.alternatives[1]?.keys).toEqual(["g:레베", "p:베ㄹ"]);
    expect(plan?.alternatives[1]?.exact).toBe(false);
  });

  it("입력 중인 '음절+초성'은 p: 키, 초성만 입력하면 c: 키를 쓴다", () => {
    expect(planHangulSearch("레ㅂ")?.alternatives).toEqual([
      { units: [{ kind: "exact", value: "레" }, { kind: "choseong", value: "ㅂ" }], keys: ["p:레ㅂ"], exact: true },
    ]);
    expect(planHangulSearch("ㄹㅂㅇ")?.alternatives[0]).toMatchObject({ keys: ["c:ㄹㅂ", "c:ㅂㅇ"], exact: false });
    // 초성+음절은 c: 키에서 음절이 사라져 검증이 필요하다.
    expect(planHangulSearch("ㄹ벨")?.alternatives[0]).toMatchObject({ keys: ["c:ㄹㅂ"], exact: false });
  });

  it("1글자·단독 모음·과도한 길이는 처리하지 않고 API로 넘긴다", () => {
    expect(planHangulSearch("레")).toBeNull();
    expect(planHangulSearch("레ㅔ")).toBeNull();
    expect(planHangulSearch("가".repeat(13))).toBeNull();
  });

  it("색인 키와 질의 키가 같은 규칙으로 만들어진다", () => {
    const keys = collectHangulIndexKeys("나 혼자만 레벨업");
    for (const query of ["레벨", "레ㅂ", "ㄹㅂ", "혼자만"]) {
      for (const key of planHangulSearch(query)?.alternatives[0]?.keys ?? []) expect(keys.has(key), `${query}:${key}`).toBe(true);
    }
  });

  it("3단위 이상 대안은 행의 연속 창에서 다시 확인한다", () => {
    const alternative = planHangulSearch("ㄴㅎㅈ")!.alternatives[0]!;
    expect(matchesHangulAlternative("나 혼자만 레벨업", alternative)).toBe(true);
    expect(matchesHangulAlternative("나는 자유 혼", alternative)).toBe(false);
  });
});
