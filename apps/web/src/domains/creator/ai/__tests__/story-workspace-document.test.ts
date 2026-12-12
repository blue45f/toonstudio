import { describe, expect, it } from "vitest";

import { editStoryCanvas } from "../story-workspace-canvases";
import { appendStoryConversation, applyStoryProposal, recordStoryRevision } from "../story-workspace-conversation";
import { createStoryEditBudgetGuard, createStoryWorkspaceDocument, parseStoryWorkspaceDocument, serializeStoryWorkspaceBackup, STORY_BACKUP_MAX_BYTES } from "../story-workspace-document";
import { saveStoryDraft, storyPublicationDocument, storyPublicationInputKey, storyWorkInput } from "../story-workspace-publication";
import { STORY_TEST_PNG } from "./story-workspace-test-fixtures";

describe("스토리 백업과 공개 문서 경계", () => {
  it("UTF-8과 JSON 이스케이프까지 정확히 8MB면 허용하고 한 바이트 초과와 서버 연결 공간 부족은 중단한다", async () => {
    const check = createStoryEditBudgetGuard();
    const doc = createStoryWorkspaceDocument("별 🌟");
    doc.prompt = "\n\u0000\\\"";
    const size = new TextEncoder().encode(JSON.stringify(doc)).byteLength;
    const full = { ...doc, prompt: doc.prompt + "a".repeat(STORY_BACKUP_MAX_BYTES - size) };
    expect(() => check(full)).not.toThrow();
    expect(() => check({ ...full, prompt: full.prompt + "a" })).toThrow("8MB");
    await expect(saveStoryDraft(full, "writer", { signal: new AbortController().signal, assertCurrent() {} })).rejects.toThrow("8MB");
  });

  it("v1 이관 후 기본값을 포함한 문서가 8MB를 넘으면 가져오기 전에 거절한다", () => {
    const old = { ...createStoryWorkspaceDocument("원문"), version: 1, generatedMode: undefined };
    const size = new TextEncoder().encode(JSON.stringify(old)).byteLength;
    const raw = JSON.stringify({ ...old, prompt: "a".repeat(STORY_BACKUP_MAX_BYTES - size) });
    expect(() => parseStoryWorkspaceDocument(raw)).toThrow("8MB");
  });

  it("캔버스 복사본은 편집한 컷과 검토안을 따로 보관하고 현재 본문만 게시한다", () => {
    const source = createStoryWorkspaceDocument("비공개 첫 원고");
    source.title = "작품";
    source.cloudBinding = { actorId: "user-a", workId: "work-a", revision: 2 };
    source.cuts = [{ cutIndex: 1, markerCode: "C#1", description: "고친 지문", originalDescription: "비공개 첫 원고", isModified: true }];
    Object.assign(source, appendStoryConversation(source, { intent: "revise", prompt: "비공개 요청", response: "검토안", basisRevision: 0 }));
    const copy = editStoryCanvas(source, { kind: "duplicate" });
    expect(copy.cuts).toEqual(source.cuts);
    expect(copy.cuts[0]).not.toBe(source.cuts[0]);
    expect(copy.conversation).toEqual(source.conversation);
    expect(storyPublicationInputKey(copy)).not.toEqual(storyPublicationInputKey(source));
    const empty = editStoryCanvas(copy, { kind: "new" });
    expect(empty).toMatchObject({ canvasText: "", cuts: [], conversation: [], generatedText: "", cloudBinding: source.cloudBinding });
    const active = { ...empty, canvasText: "두 번째 원고" };
    expect(storyPublicationDocument(active).body).toBe("두 번째 원고");
    expect(JSON.stringify(storyWorkInput(active))).not.toMatch(/비공개|고친 지문|검토안|canvases/u);
    const restored = parseStoryWorkspaceDocument(serializeStoryWorkspaceBackup(active));
    expect(restored).toEqual({ ...active, cloudBinding: null });
    expect(editStoryCanvas(restored, { kind: "select", id: "main" })).toMatchObject({
      canvasText: source.canvasText, cuts: source.cuts, conversation: source.conversation, generatedText: source.generatedText,
    });
  });

  it("휴지통에서 되살리거나 영구 삭제할 수 있고 마지막 원고 및 중복 이름을 보호한다", () => {
    const source = createStoryWorkspaceDocument("기존 본문");
    expect(() => editStoryCanvas(source, { kind: "trash" })).toThrow("다른 캔버스");
    const empty = editStoryCanvas(source, { kind: "new" });
    const renamed = editStoryCanvas(empty, { kind: "rename", name: "  후속편  " });
    const trashed = editStoryCanvas(renamed, { kind: "trash" });
    const id = renamed.canvases?.activeId ?? "";
    expect(trashed.canvasText).toBe("기존 본문");
    expect(() => editStoryCanvas(trashed, { kind: "rename", name: "후속편" })).toThrow("같은 이름");
    expect(() => editStoryCanvas(trashed, { kind: "select", id })).toThrow();
    const restored = editStoryCanvas(trashed, { kind: "restore", id });
    expect(editStoryCanvas(restored, { kind: "select", id }).canvasText).toBe("");
    expect(() => editStoryCanvas(restored, { kind: "purge", id })).toThrow();
    expect(editStoryCanvas(trashed, { kind: "purge", id }).canvases?.entries).toHaveLength(1);
  });

  it("비활성 본문에 잘못된 버전·서버 연결이 있거나 캔버스 식별자가 겹치면 백업을 거부한다", () => {
    const active = editStoryCanvas(createStoryWorkspaceDocument("첫 원고"), { kind: "new" });
    const list = active.canvases;
    if (!list) throw new Error("캔버스 목록이 없습니다.");
    const [first, second] = list.entries;
    const parse = (entries: unknown[]) => parseStoryWorkspaceDocument(JSON.stringify({ ...active, canvases: { ...list, entries } }));
    expect(() => parse([first, { ...second, id: "main" }])).toThrow("손상된");
    expect(() => parse([first, { ...second, trashed: true }])).toThrow("손상된");
    expect(() => parse([{ ...first, content: { ...first?.content, cloudBinding: null } }, second])).toThrow("손상된");
    expect(() => parse([{ ...first, content: { ...first?.content, generatedBasisRevision: 23 } }, second])).toThrow("손상된");
    expect(() => parseStoryWorkspaceDocument(JSON.stringify({ ...active, version: 2 }))).toThrow("손상된");
  });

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
