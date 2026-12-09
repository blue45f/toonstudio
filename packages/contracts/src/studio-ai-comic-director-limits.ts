/** 세션 이름은 화면에 따로 배치하는 표지 문구와 저장 한도가 다르다. */
export const STUDIO_AI_COMIC_DIRECTOR_SESSION_TITLE_MAX_LENGTH = 160;

/** 서버의 NFKC·공백 정리 이후 한도와 비교하되 입력 원문은 바꾸지 않는다. */
export function isStudioAiComicDirectorSessionTitle(value: string): boolean {
  const normalized = value.normalize("NFKC").trim();
  return normalized.length > 0
    && normalized.length <= STUDIO_AI_COMIC_DIRECTOR_SESSION_TITLE_MAX_LENGTH;
}
