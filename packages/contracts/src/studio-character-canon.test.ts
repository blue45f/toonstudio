import { describe, expect, it } from "vitest";

import {
  CANON_REFERENCE_MAX_CHARS, CANON_GUIDE_ITEMS_MAX, CANON_GUIDE_LINE_MAX,
  CharacterCanonDocumentSchema, CharacterCanonSnapshotSchema, SaveCharacterCanonSchema,
  emptyCharacterCanonDocument, isPortableCanonReference, type CharacterCanonSheet,
} from "./studio-character-canon";

const sheet: CharacterCanonSheet = {
  id: "hero", name: "주인공", appearance: "짧은 은발", outfit: "작업복", tags: ["안경"],
  referenceImage: null, referenceSource: null, referenceLabel: null,
  createdAt: "2026-12-09T00:00:00.000Z", updatedAt: "2026-12-09T00:00:00.000Z",
};
const document = { ...emptyCharacterCanonDocument(), sheets: [sheet] };

describe("캐논 계정 저장 경계", () => {
  it("빈 자료실·유니코드 시트를 보존하고 저장 대상 계정을 명시한다", () => {
    expect(CharacterCanonDocumentSchema.parse(emptyCharacterCanonDocument())).toEqual(emptyCharacterCanonDocument());
    expect(CharacterCanonDocumentSchema.parse({ ...document, sheets: [{ ...sheet, name: "😀".repeat(40) }] }).sheets[0]?.name).toHaveLength(80);
    expect(SaveCharacterCanonSchema.safeParse({ expectedOwnerId: "owner-a", baseRevision: 0, document }).success).toBe(true);
    expect(SaveCharacterCanonSchema.safeParse({ baseRevision: 0, document }).success).toBe(false);
  });

  it.each(["blob:https://example.test/local", "javascript:alert(1)", "data:image/svg+xml;base64,PHN2Zz4=", "//example.test/image.png", "https://name:password@example.test/image.png"])("영속 이미지로 허용하지 않는다: %s", (referenceImage) => {
    expect(isPortableCanonReference(referenceImage)).toBe(false);
    expect(CharacterCanonDocumentSchema.safeParse({ ...document, sheets: [{ ...sheet, referenceImage }] }).success).toBe(false);
  });

  it.each(["data:image/png;base64,aGVsbG8=", "/assets/character.png", "https://example.test/character.webp"])("복원 가능한 참조 형식을 허용한다: %s", (referenceImage) => {
    expect(CharacterCanonDocumentSchema.safeParse({ ...document, sheets: [{ ...sheet, referenceImage }] }).success).toBe(true);
  });

  it("중복 ID·알 수 없는 필드·없는 캐릭터 사용 기록을 거절한다", () => {
    expect(CharacterCanonDocumentSchema.safeParse({ ...document, sheets: [sheet, sheet] }).success).toBe(false);
    expect(SaveCharacterCanonSchema.safeParse({ expectedOwnerId: "owner-a", baseRevision: 0, document, userId: "owner-b" }).success).toBe(false);
    expect(CharacterCanonDocumentSchema.safeParse({ ...document, usage: [{ id: "usage", characterId: "missing", sessionId: "session", sessionLabel: "회차", panelIndex: 0, panelSummary: "설명", injectedAt: sheet.createdAt }] }).success).toBe(false);
  });

  it("큰 이미지와 전체 UTF-8 문서 크기를 제한한다", () => {
    const largeImage = "data:image/png;base64," + "a".repeat(CANON_REFERENCE_MAX_CHARS);
    expect(CharacterCanonDocumentSchema.safeParse({ ...document, sheets: [{ ...sheet, referenceImage: largeImage }] }).success).toBe(false);
    const image = "data:image/png;base64," + "a".repeat(1_048_576);
    expect(CharacterCanonDocumentSchema.safeParse({ ...document, sheets: Array.from({ length: 8 }, (_, i) => ({ ...sheet, id: `hero-${i}`, referenceImage: image })) }).success).toBe(false);
  });

  it("선택적 집필 가이드를 저장 요청과 계정 스냅샷에서 원문 그대로 왕복한다", () => {
    const writingGuide = {
      sourceId: "royal_editor", label: "청혼사를 첨삭하는 왕녀",
      speechEndings: ["~군요", "~면 좋겠어요"], sampleLines: ["첫 줄\n둘째 줄 😀"],
      forbiddenLines: ["감히 왕녀를 넘봐?"], visualDirection: "같은 단어 세 곳에 밑줄을 긋는다.",
    };
    const request = SaveCharacterCanonSchema.parse({ expectedOwnerId: "owner-a", baseRevision: 2,
      document: { ...document, sheets: [{ ...sheet, writingGuide }] } });
    const restored = CharacterCanonSnapshotSchema.parse(JSON.parse(JSON.stringify({
      ownerId: "owner-a", revision: 3, document: request.document, updatedAt: sheet.updatedAt,
    })));
    expect(restored.document.sheets[0]?.writingGuide).toEqual(writingGuide);
    expect(restored.document.sheets[0]?.referenceImage).toBeNull();
    expect(CharacterCanonDocumentSchema.parse(document).sheets[0]).not.toHaveProperty("writingGuide");
  });

  it("집필 원문이 상한을 넘거나 잘못되면 자르지 않고 요청을 거절한다", () => {
    const writingGuide = { sourceId: "source", label: "유형", speechEndings: [], sampleLines: [], forbiddenLines: [], visualDirection: "행동" };
    for (const guide of [
      { ...writingGuide, sampleLines: ["😀".repeat(CANON_GUIDE_LINE_MAX + 1)] },
      { ...writingGuide, speechEndings: Array.from({ length: CANON_GUIDE_ITEMS_MAX + 1 }, () => "~군요") },
      { ...writingGuide, forbiddenLines: [false] },
      { ...writingGuide, visualDirection: String.fromCharCode(0) },
      { ...writingGuide, sampleLines: [String.fromCharCode(0xD800)] },
      { ...writingGuide, label: String.fromCharCode(0xDC00) },
      { ...writingGuide, automaticallyApproved: true },
    ]) {
      expect(CharacterCanonDocumentSchema.safeParse({ ...document, sheets: [{ ...sheet, writingGuide: guide }] }).success).toBe(false);
    }
  });
});
