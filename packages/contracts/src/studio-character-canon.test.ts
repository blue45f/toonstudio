import { describe, expect, it } from "vitest";

import {
  CANON_REFERENCE_MAX_CHARS, CharacterCanonDocumentSchema, SaveCharacterCanonSchema,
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
});
