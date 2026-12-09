import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CANON_GUIDE_LINE_MAX, CharacterCanonSnapshotSchema } from "@toonstudio/contracts/studio-character-canon";

import { createCanonDraftFromWritingGuide, filterCharacterArchetypes, parseCharacterArchetypes } from "./studio-character-archetype";
import {
  buildCharacterCanonSheet, emptyCharacterCanonDocument, InvalidCanonWritingGuideError,
  parseCharacterCanonDocument, touchCharacterCanonSheet, validateCanonSheetDraft,
} from "./studio-character-canon";

const archetype = {
  id: "royal_editor", labelKo: "청혼사를 첨삭하는 왕녀", speechEndings: ["~군요", "~면 좋겠어요"],
  sampleLines: ["첫 줄\n둘째 줄"], forbiddenLines: ["감히 왕녀를 넘봐?"], visualCueKo: "같은 단어 세 곳에 밑줄을 긋는다.",
};
const guide = () => {
  const result = parseCharacterArchetypes([archetype])[0];
  if (!result) throw new Error("유형 fixture가 없어요.");
  return result;
};

describe("캐릭터 유형을 명시적으로 새 캐논 초안으로 가져오기", () => {
  it("실제 50개 정본을 검증하고 모든 집필 필드를 계정 스냅샷까지 보존한다", () => {
    const source: unknown = JSON.parse(readFileSync(new URL("../../../../../public/assets/ai-starter-pack/distilled/character-archetypes-50.json", import.meta.url), "utf8"));
    if (!source || typeof source !== "object" || !("archetypes" in source)) throw new Error("정본 유형 목록이 없어요.");
    const guides = parseCharacterArchetypes(source.archetypes);
    expect(guides).toHaveLength(50);
    for (const writingGuide of guides) {
      const draft = createCanonDraftFromWritingGuide(writingGuide);
      expect(draft).toMatchObject({ name: "", appearance: "", outfit: "", tags: [], referenceImage: null, referenceSource: null, referenceLabel: null });
      expect(validateCanonSheetDraft(draft)).not.toHaveLength(0);
      const sheet = buildCharacterCanonSheet({ ...draft, name: "작가가 정한 이름", appearance: "작가가 정한 외모" });
      const restored = CharacterCanonSnapshotSchema.parse(JSON.parse(JSON.stringify({ ownerId: "author", revision: 1,
        document: { ...emptyCharacterCanonDocument(), sheets: [sheet] }, updatedAt: sheet.updatedAt })));
      expect(restored.document.sheets[0]?.writingGuide).toEqual(writingGuide);
      expect(restored.document.sheets[0]?.appearance).toBe("작가가 정한 외모");
    }
  });

  it("기기 복원과 기존 시트 수정도 가이드를 보존하고 명시적 제거만 반영한다", () => {
    const writingGuide = guide();
    const draft = { ...createCanonDraftFromWritingGuide(writingGuide), name: "유진", appearance: "흑발" };
    const sheet = buildCharacterCanonSheet(draft);
    const restored = parseCharacterCanonDocument(JSON.stringify({ ...emptyCharacterCanonDocument(), sheets: [sheet] })).sheets[0];
    expect(restored?.writingGuide).toEqual(writingGuide);
    const { writingGuide: omitted, ...legacyDraft } = draft;
    expect(omitted).toEqual(writingGuide);
    expect(touchCharacterCanonSheet(sheet, { ...legacyDraft, name: "새 이름" }).writingGuide).toEqual(writingGuide);
    expect(touchCharacterCanonSheet(sheet, { ...legacyDraft, writingGuide: null })).not.toHaveProperty("writingGuide");
  });

  it("검색은 대사·행동을 포함하고 원본 배열을 수정하지 않는다", () => {
    const list = parseCharacterArchetypes([archetype]);
    expect(filterCharacterArchetypes(list, "밑줄")).toEqual(list);
    expect(filterCharacterArchetypes(list, "첫 줄")).toEqual(list);
    expect(filterCharacterArchetypes(list, "없는 유형")).toEqual([]);
    expect(createCanonDraftFromWritingGuide(guide()).writingGuide?.sampleLines).toEqual(archetype.sampleLines);
  });

  it("잘못된 유형·중복 식별자·과도한 원문을 조용히 잘라 등록하지 않는다", () => {
    expect(() => parseCharacterArchetypes([archetype, archetype])).toThrow("식별자");
    expect(() => parseCharacterArchetypes([{ ...archetype, sampleLines: ["가".repeat(CANON_GUIDE_LINE_MAX + 1)] }])).toThrow("원문은 자르지");
    const draft = { ...createCanonDraftFromWritingGuide(guide()), name: "유진", appearance: "흑발",
      writingGuide: { ...guide(), visualDirection: "가".repeat(2_000) } };
    expect(validateCanonSheetDraft(draft)).not.toHaveLength(0);
    expect(() => buildCharacterCanonSheet(draft)).toThrow(InvalidCanonWritingGuideError);
    expect(() => parseCharacterCanonDocument(JSON.stringify({ sheets: [{ ...draft, id: "invalid" }] }))).toThrow(InvalidCanonWritingGuideError);
  });
});
