import { describe, expect, it } from "vitest";

import {
  StudioStoryContiDocumentSchema,
  emptyStudioStoryContiDocument,
  isEmptyStudioStoryContiDocument,
  studioStoryContiCompareJson,
} from "./studio-story-conti-persistence";

describe("콘티 문서 계약", () => {
  it("빈 문서는 스키마를 통과하고 비어 있다고 판정된다", () => {
    const document = emptyStudioStoryContiDocument("project-1");
    expect(StudioStoryContiDocumentSchema.parse(document).projectId).toBe("project-1");
    expect(isEmptyStudioStoryContiDocument(document)).toBe(true);
    expect(isEmptyStudioStoryContiDocument({ ...document, rawScript: "컷 1" })).toBe(false);
  });

  it("원고·컷 없이 작성한 기획 정보도 빈 문서가 아니다", () => {
    const blank = emptyStudioStoryContiDocument("project-1");
    const drafts = [
      { ...blank, scenes: [{ id: "s", episodeId: "ep-1", title: "제목", body: "원본 원고", cutNotes: "", orderIndex: 0 }] },
      { ...blank, title: "새 작품" },
      { ...blank, helper: { ...blank.helper, logline: "새 이야기" } },
      { ...blank, spatialBoard: { ...blank.spatialBoard, boards: { ...blank.spatialBoard.boards, "extra": { id: "extra", parentBoardId: blank.spatialBoard.rootBoardId, titleKo: "보드", summaryKo: "메모" } } } },
      { ...blank, codexEntries: [{ id: "c", kind: "character" as const, canonical: "이름", aliases: [], status: "confirmed" as const, summary: "인물 설명" }] },
    ];
    for (const draft of drafts) expect(isEmptyStudioStoryContiDocument(draft)).toBe(false);
    expect(isEmptyStudioStoryContiDocument({ ...blank, updatedAtIso: "2027-01-02T00:00:00.000Z" })).toBe(true);
  });

  it("저장 시각과 객체 키 순서는 비교에 영향을 주지 않는다", () => {
    const blank = emptyStudioStoryContiDocument("project-1");
    const reordered = { ...blank, helper: Object.fromEntries(Object.entries(blank.helper).reverse()) as typeof blank.helper, updatedAtIso: "2027-01-02T00:00:00.000Z" };
    expect(studioStoryContiCompareJson(blank)).toBe(studioStoryContiCompareJson(reordered));
    expect(isEmptyStudioStoryContiDocument(reordered)).toBe(true);
    const first = { ...blank, helper: { ...blank.helper, trendTags: ["a", "b"] } };
    const second = { ...blank, helper: { ...blank.helper, trendTags: ["b", "a"] } };
    expect(studioStoryContiCompareJson(first)).not.toBe(studioStoryContiCompareJson(second));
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

describe("콘티 이미지 외부화 계약", () => {
  const ref = {
    kind: "toonstudio.conti-image-ref" as const,
    digest: `sha256:${"a".repeat(64)}`,
    contentType: "image/png" as const,
    byteLength: 12,
  };
  const dataUrl = "data:image/png;base64,iVBORw0KGgoBAgME";

  it("참조 문서와 레거시 dataUrl 문서를 모두 읽는다", async () => {
    const {
      collectStudioStoryContiImageRefs,
      hasStudioStoryContiInlineImage,
    } = await import("./studio-story-conti-persistence");
    const blank = emptyStudioStoryContiDocument("project-1");
    const referenceDocument = {
      ...blank,
      artStyle: { ...blank.artStyle, referenceImages: [ref, ref] },
    };
    expect(
      StudioStoryContiDocumentSchema.safeParse(referenceDocument).success,
    ).toBe(true);
    expect(hasStudioStoryContiInlineImage(referenceDocument)).toBe(false);
    expect(collectStudioStoryContiImageRefs(referenceDocument)).toEqual([ref]);

    const legacyDocument = {
      ...blank,
      artStyle: { ...blank.artStyle, referenceImages: [dataUrl] },
    };
    expect(
      StudioStoryContiDocumentSchema.safeParse(legacyDocument).success,
    ).toBe(true);
    expect(hasStudioStoryContiInlineImage(legacyDocument)).toBe(true);
    expect(collectStudioStoryContiImageRefs(legacyDocument)).toEqual([]);
  });

  it("잘못된 참조는 거절한다", () => {
    const blank = emptyStudioStoryContiDocument("project-1");
    const withRef = (value: unknown) => ({
      ...blank,
      artStyle: { ...blank.artStyle, referenceImages: [value] },
    });
    expect(StudioStoryContiDocumentSchema.safeParse(
      withRef({ ...ref, digest: "sha256:xyz" }),
    ).success).toBe(false);
    expect(StudioStoryContiDocumentSchema.safeParse(
      withRef({ ...ref, byteLength: 16 * 1024 * 1024 + 1 }),
    ).success).toBe(false);
    expect(StudioStoryContiDocumentSchema.safeParse(
      withRef({ ...ref, contentType: "image/gif" }),
    ).success).toBe(false);
    expect(StudioStoryContiDocumentSchema.safeParse(
      withRef({ ...ref, extra: true }),
    ).success).toBe(false);
    expect(StudioStoryContiDocumentSchema.safeParse(
      withRef({ ...ref, kind: "other" }),
    ).success).toBe(false);
  });
});
