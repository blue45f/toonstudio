import { CanonWritingGuideSchema, type CanonWritingGuide } from "@toonstudio/contracts/studio-character-canon";

import type { CanonSheetDraft } from "./studio-character-canon";

/** 공개 카탈로그 응답도 저장 계약으로 확인한다. 누락·초과 원문을 자르거나 추측하지 않는다. */
export function parseCharacterArchetypes(value: unknown): readonly CanonWritingGuide[] {
  if (!Array.isArray(value)) throw new Error("캐릭터 유형 목록을 확인할 수 없어요.");
  const seen = new Set<string>();
  return value.map((item: unknown) => {
    if (!item || typeof item !== "object") throw new Error("캐릭터 유형의 형식이 올바르지 않아요.");
    const source = item as Record<string, unknown>;
    const result = CanonWritingGuideSchema.safeParse({
      sourceId: source.id,
      label: source.labelKo,
      speechEndings: source.speechEndings,
      sampleLines: source.sampleLines,
      forbiddenLines: source.forbiddenLines,
      visualDirection: source.visualCueKo,
    });
    if (!result.success || seen.has(result.data.sourceId)) {
      throw new Error("캐릭터 유형의 내용·길이·식별자를 확인해 주세요. 원문은 자르지 않았어요.");
    }
    seen.add(result.data.sourceId);
    return result.data;
  });
}

export function filterCharacterArchetypes(
  items: readonly CanonWritingGuide[], query: string,
): readonly CanonWritingGuide[] {
  const needle = query.trim().normalize("NFKC").toLocaleLowerCase();
  if (!needle) return items;
  return items.filter((guide) => [
    guide.sourceId, guide.label, guide.visualDirection,
    ...guide.speechEndings, ...guide.sampleLines, ...guide.forbiddenLines,
  ].join("\n").normalize("NFKC").toLocaleLowerCase().includes(needle));
}

/** 유형 선택은 저장이 아니다. 이름·외모·의상과 이미지 권한은 작가가 정한다. */
export function createCanonDraftFromWritingGuide(writingGuide: CanonWritingGuide): CanonSheetDraft {
  return {
    name: "", appearance: "", outfit: "", tags: [],
    referenceImage: null, referenceSource: null, referenceLabel: null,
    writingGuide: CanonWritingGuideSchema.parse(writingGuide),
  };
}
