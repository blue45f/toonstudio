import { parseCreatorStoryDocument } from "@toonstudio/contracts/creator-story-document";

/** 모든 작품 저장 경로에서 새 본문 계약을 검사한다. 다른 문서 종류는 그대로 둔다. */
export function validateCreatorStoryDoc(value: unknown): unknown {
  if (value === null || typeof value !== "object" || Array.isArray(value) || !Object.hasOwn(value, "story")) return value;
  const story = parseCreatorStoryDocument(Reflect.get(value, "story"));
  if (!story) throw new Error("스토리 본문 형식 또는 크기가 올바르지 않아요. 원본을 보관하고 내용을 확인해 주세요.");
  return { ...value, story };
}
