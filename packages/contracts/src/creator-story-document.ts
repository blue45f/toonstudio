/** 게시 가능한 스토리 본문만 담는다. 대화·초안·저장 권한 정보는 이 계약에 들어가지 않는다. */
export const CREATOR_STORY_FONTS = [
  "Pretendard", "나눔고딕", "나눔명조", "나눔스퀘어네오", "나눔바른고딕",
  "마루부리", "GmarketSans", "고운바탕", "카페24써라운드",
] as const;
export const CREATOR_STORY_MAX_BODY_CHARS = 200_000;
export const CREATOR_STORY_MAX_BYTES = 1_048_576;

export interface CreatorStoryDocument {
  readonly version: 1;
  readonly body: string;
  readonly agentCategory: "webtoon" | "novel" | "movie";
  readonly font: typeof CREATOR_STORY_FONTS[number];
  readonly coverAltText?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** 알려지지 않은 필드는 잘라 저장하지 않고 거절하여 비공개 초안의 우발적인 게시를 막는다. */
export function parseCreatorStoryDocument(value: unknown): CreatorStoryDocument | null {
  if (!isRecord(value) || value.version !== 1
    || Object.keys(value).some((key) => !["version", "body", "agentCategory", "font", "coverAltText"].includes(key))
    || typeof value.body !== "string" || !value.body.trim() || value.body.length > CREATOR_STORY_MAX_BODY_CHARS
    || (value.agentCategory !== "webtoon" && value.agentCategory !== "novel" && value.agentCategory !== "movie")
    || (value.coverAltText !== undefined && (typeof value.coverAltText !== "string" || value.coverAltText.length > 1_000))) return null;
  const font = CREATOR_STORY_FONTS.find((candidate) => candidate === value.font);
  if (!font) return null;
  const result: CreatorStoryDocument = { version: 1, body: value.body, agentCategory: value.agentCategory, font,
    ...(typeof value.coverAltText === "string" ? { coverAltText: value.coverAltText } : {}) };
  return new TextEncoder().encode(JSON.stringify(result)).byteLength <= CREATOR_STORY_MAX_BYTES ? result : null;
}
