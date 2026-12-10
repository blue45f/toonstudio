import { describe, expect, it } from "vitest";
import { parseCreatorStoryDocument } from "@toonstudio/contracts/creator-story-document";
import { validateCreatorStoryDoc } from "./creator-story-document-policy";
import { toPublicCreatorDoc } from "./creator-doc-visibility";

const story = { version: 1, body: "첫 장면\n\n주인공이 문을 열었다.", agentCategory: "novel", font: "마루부리", coverAltText: "숲길의 주인공" };

describe("스토리 저장과 공개 본문 경계", () => {
  it("공개 본문만 정규화하고 비공개 초안의 소유 데이터는 저장 시 보존한다", () => {
    const input = { story, conversation: [{ prompt: "개인 질문" }], revisions: ["이전 본문"] };
    expect(validateCreatorStoryDoc(input)).toEqual(input);
    expect(validateCreatorStoryDoc(input)).not.toBe(input);
    expect(validateCreatorStoryDoc({ ordinaryCanvas: true })).toEqual({ ordinaryCanvas: true });
  });
  it.each([
    { ...story, version: 2 }, { ...story, body: "  " }, { ...story, body: "가".repeat(200_001) },
    { ...story, font: "url(https://example.invalid/font)" }, { ...story, prompt: "숨은 요청" },
    { ...story, coverAltText: "가".repeat(1_001) },
  ])("허용되지 않는 본문 필드·크기·폰트를 거절한다", (invalid) => {
    expect(parseCreatorStoryDocument(invalid)).toBeNull();
    expect(() => validateCreatorStoryDoc({ story: invalid })).toThrow("스토리 본문");
  });
  it("공개 조회에서 이름을 모르는 개인 메모도 제거하고 명시한 제작 방식만 보존한다", () => {
    const publicDoc = toPublicCreatorDoc({ story, conversation: [{ role: "user", content: "질문" }],
      revisions: ["삭제한 문장"], storyWork: { ownerId: "private-owner", baseRevision: 18 },
      futurePrivateNotes: "아직 공개하지 않은 초안", community: { provenance: "ai_assisted", prompt: "비공개 프롬프트", altText: "표지 설명" } });
    expect(publicDoc.story).toEqual(story);
    expect(publicDoc.community).toMatchObject({ provenance: "ai_assisted", altText: "표지 설명" });
    expect(Object.keys(publicDoc).sort()).toEqual(["community", "story"]);
    expect(JSON.stringify(publicDoc)).not.toMatch(/private-owner|삭제한 문장|비공개 프롬프트|공개하지/);
  });
  it("본문의 마크업을 일반 문자열로 보존하고 잘못된 문서의 비공개 필드를 공개하지 않는다", () => {
    const markup = { ...story, body: '<script>alert("text")</script>\n끝' };
    expect(parseCreatorStoryDocument(markup)?.body).toBe(markup.body);
    expect(toPublicCreatorDoc({ story: { invalid: true }, privateHistory: [story] })).toEqual({});
  });
});
