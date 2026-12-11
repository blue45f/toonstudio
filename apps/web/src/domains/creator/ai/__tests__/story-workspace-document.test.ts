import { describe, expect, it } from "vitest";

import { appendStoryConversation, applyStoryProposal, recordStoryRevision } from "../story-workspace-conversation";
import { createStoryWorkspaceDocument, parseStoryWorkspaceDocument, serializeStoryWorkspaceBackup } from "../story-workspace-document";
import { storyPublicationDocument } from "../story-workspace-publication";
import { STORY_TEST_PNG } from "./story-workspace-test-fixtures";

describe("스토리 백업과 공개 문서 경계", () => {
  it("v1 백업의 원문과 편집한 컷을 보존하며 v2로 이관한다", () => {
    const old = { ...createStoryWorkspaceDocument("원문"), version: 1, generatedText: "기존 검토안",
      cuts: [{ cutIndex: 1, markerCode: "C#1", description: "편집한 컷", originalDescription: "원문", isModified: true }] };
    const restored = parseStoryWorkspaceDocument(JSON.stringify(old));
    expect(restored).toMatchObject({ version: 2, canvasText: "원문", generatedText: "기존 검토안", cover: null, conversation: [], revisions: [], bodyRevision: 0 });
    expect(restored.cuts[0]?.description).toBe("편집한 컷");
  });

  it("v1 이어 쓰기 검토안과 본문 버전을 보존하고 추가 질문 뒤에도 편집한 문단을 붙인다", () => {
    const original = createStoryWorkspaceDocument("원문");
    original.bodyRevision = 3;
    original.revisions = recordStoryRevision(original, "manual");
    Object.assign(original, appendStoryConversation(original, {
      intent: "continue", prompt: "다음 장면", response: "초안 문단", basisRevision: 3,
    }));
    const restored = parseStoryWorkspaceDocument(JSON.stringify({ ...original, version: 1, generatedText: "작가가 고친 문단" }));
    Object.assign(restored, appendStoryConversation(restored, {
      intent: "question", prompt: "시점은?", response: "같은 시점입니다.", basisRevision: 3,
    }));
    expect(restored.conversation.map((turn) => turn.intent)).toEqual(["continue", "question"]);
    expect(restored.revisions).toEqual(original.revisions);
    expect(applyStoryProposal(restored)).toMatchObject({ canvasText: "원문\n\n작가가 고친 문단", provenance: "ai_assisted" });
  });

  it("표지·대화·버전을 백업으로 복원하되 서버 갱신 연결은 전달하지 않는다", () => {
    const document = createStoryWorkspaceDocument("비공개 초안");
    document.cover = { kind: "upload", source: STORY_TEST_PNG, width: 1, height: 1, altText: "표지 설명" };
    document.cloudBinding = { actorId: "user-a", workId: "work-a", revision: 4 };
    Object.assign(document, appendStoryConversation(document, { intent: "question", prompt: "개인 질문", response: "개인 답변", basisRevision: 0 }));
    document.revisions = recordStoryRevision(document, "manual");
    const raw = serializeStoryWorkspaceBackup(document);
    const restored = parseStoryWorkspaceDocument(raw);
    expect(restored.cover).toEqual(document.cover);
    expect(restored.conversation).toEqual(document.conversation);
    expect(restored.revisions).toEqual(document.revisions);
    expect(restored.cloudBinding).toBeNull();
    expect(parseStoryWorkspaceDocument(JSON.stringify(document)).cloudBinding).toBeNull();
    expect(parseStoryWorkspaceDocument(JSON.stringify(document), { trustedLocalBinding: true }).cloudBinding?.revision).toBe(4);
  });

  it("공개 payload에는 비공개 대화·설정·수정안·연결이 들어가지 않는다", () => {
    const document = createStoryWorkspaceDocument("공개할 본문");
    Object.assign(document, { prompt: "개인 요청", generatedText: "개인 검토안", cloudBinding: { actorId: "user-a", workId: "work-a", revision: 1 } });
    Object.assign(document, appendStoryConversation(document, { intent: "question", prompt: "개인 질문", response: "개인 답변", basisRevision: 0 }));
    expect(storyPublicationDocument(document)).toEqual({ version: 1, body: "공개할 본문", agentCategory: "webtoon", font: "Pretendard" });
  });

  it("편집 뒤 같은 문자열로 돌아와도 이전 AI 수정안을 적용하지 않는다", () => {
    const document = createStoryWorkspaceDocument("원문");
    Object.assign(document, appendStoryConversation(document, { intent: "revise", prompt: "고쳐 주세요", response: "수정안", basisRevision: 0 }));
    document.bodyRevision = 2;
    expect(() => applyStoryProposal(document)).toThrow("본문이 바뀌었습니다");
    expect(document.canvasText).toBe("원문");
  });

  it("허용되지 않은 표지 URL과 잘못된 대화 기준 버전을 거절한다", () => {
    const document = createStoryWorkspaceDocument("원문");
    expect(() => parseStoryWorkspaceDocument(JSON.stringify({ ...document, cover: { kind: "stored", source: "javascript:alert(1)", workId: "work-a", altText: "" } }))).toThrow("손상된");
    expect(() => parseStoryWorkspaceDocument(JSON.stringify({ ...document, generatedBasisRevision: 9 }))).toThrow("손상된");
  });
});
