import { describe, expect, it } from "vitest";

import {
  isStudioAiComicDirectorSessionTitle,
  STUDIO_AI_COMIC_DIRECTOR_SESSION_TITLE_MAX_LENGTH,
} from "./studio-ai-comic-director-limits";

describe("코믹 세션 제목 저장 계약", () => {
  it("한글 제목의 160자 경계와 빈 제목을 구분한다", () => {
    expect(STUDIO_AI_COMIC_DIRECTOR_SESSION_TITLE_MAX_LENGTH).toBe(160);
    expect(isStudioAiComicDirectorSessionTitle("가".repeat(160))).toBe(true);
    expect(isStudioAiComicDirectorSessionTitle("가".repeat(161))).toBe(false);
    expect(isStudioAiComicDirectorSessionTitle("")).toBe(false);
    expect(isStudioAiComicDirectorSessionTitle(" \t\n\u3000 ")).toBe(false);
  });

  it("서버처럼 NFKC와 양 끝 공백을 반영해 길이를 검사한다", () => {
    expect(isStudioAiComicDirectorSessionTitle(` \u3000${"가".repeat(160)}\t `)).toBe(true);
    expect(isStudioAiComicDirectorSessionTitle("㍿".repeat(40))).toBe(true);
    expect(isStudioAiComicDirectorSessionTitle("㍿".repeat(41))).toBe(false);
    expect(isStudioAiComicDirectorSessionTitle("😀".repeat(80))).toBe(true);
    expect(isStudioAiComicDirectorSessionTitle("😀".repeat(81))).toBe(false);
  });
});
