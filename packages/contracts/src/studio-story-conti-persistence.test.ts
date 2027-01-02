import { describe, expect, it } from "vitest";

import {
  StudioStoryContiDocumentSchema,
  emptyStudioStoryContiDocument,
  isEmptyStudioStoryContiDocument,
} from "./studio-story-conti-persistence";

describe("콘티 문서 계약", () => {
  it("빈 문서는 스키마를 통과하고 비어 있다고 판정된다", () => {
    const document = emptyStudioStoryContiDocument("project-1");
    expect(StudioStoryContiDocumentSchema.parse(document).projectId).toBe("project-1");
    expect(isEmptyStudioStoryContiDocument(document)).toBe(true);
    expect(isEmptyStudioStoryContiDocument({ ...document, rawScript: "컷 1" })).toBe(false);
  });

  it("공간 보드 루트가 없으면 거절한다", () => {
    const document = emptyStudioStoryContiDocument("project-1");
    const broken = {
      ...document,
      spatialBoard: { ...document.spatialBoard, boards: {} },
    };
    expect(StudioStoryContiDocumentSchema.safeParse(broken).success).toBe(false);
  });

  it("직렬화 크기 상한을 넘으면 거절한다", () => {
    const document = emptyStudioStoryContiDocument("project-1");
    const huge = {
      ...document,
      scenes: Array.from({ length: 60 }, (_, index) => ({
        id: `scene-${index}`,
        episodeId: "ep-1",
        title: "장면",
        body: "가".repeat(60_000),
        cutNotes: "",
        orderIndex: index,
      })),
    };
    const result = StudioStoryContiDocumentSchema.safeParse(huge);
    expect(result.success).toBe(false);
  });
});
