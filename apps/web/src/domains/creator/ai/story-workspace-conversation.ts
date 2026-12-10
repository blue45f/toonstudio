import {
  assertStoryWorkspaceBudget, STORY_CONVERSATION_MAX_TURNS, STORY_REVISION_MAX_COUNT,
  type StoryConversationIntent, type StoryConversationTurn, type StoryRevision, type StoryWorkspaceDocument,
} from "./story-workspace-document";

import { createSecureRandomUuid } from "@/shared/lib/secure-random-id";

export function appendStoryConversation(
  document: StoryWorkspaceDocument,
  input: { intent: StoryConversationIntent; prompt: string; response: string; basisRevision: number },
): Partial<StoryWorkspaceDocument> {
  if (!input.prompt.trim() || input.prompt.length > 6000 || !input.response.trim() || input.response.length > 200_000) {
    throw new Error("질문은 6,000자, AI 응답은 200,000자 이내여야 합니다. 현재 본문은 보존했습니다.");
  }
  const turn: StoryConversationTurn = { ...input, id: createSecureRandomUuid(), createdAt: new Date().toISOString() };
  const patch: Partial<StoryWorkspaceDocument> = {
    conversation: [...document.conversation, turn].slice(-STORY_CONVERSATION_MAX_TURNS),
    ...(input.intent === "question" ? {} : { generatedText: input.response, generatedBasisRevision: input.basisRevision }),
  };
  assertStoryWorkspaceBudget({ ...document, ...patch });
  return patch;
}

export function recordStoryRevision(document: StoryWorkspaceDocument, reason: StoryRevision["reason"]): StoryRevision[] {
  const revision: StoryRevision = {
    id: createSecureRandomUuid(), body: document.canvasText, createdAt: new Date().toISOString(), reason,
  };
  const revisions = [...document.revisions, revision].slice(-STORY_REVISION_MAX_COUNT);
  assertStoryWorkspaceBudget({ ...document, revisions });
  return revisions;
}

export function applyStoryProposal(document: StoryWorkspaceDocument): Partial<StoryWorkspaceDocument> {
  if (!document.generatedText.trim()) throw new Error("적용할 수정안이 없습니다.");
  if (document.generatedBasisRevision !== null && document.generatedBasisRevision !== document.bodyRevision) {
    throw new Error("수정안을 요청한 뒤 본문이 바뀌었습니다. 현재 원문을 보존했습니다. 바뀐 본문으로 다시 요청해 주세요.");
  }
  return { canvasText: document.generatedText, revisions: recordStoryRevision(document, "ai"),
    generatedText: "", generatedBasisRevision: null,
    provenance: document.provenance === "human" ? "ai_assisted" : document.provenance };
}

/** 요청·현재 본문을 자르지 않고, 남은 예산 안에서 최근 대화를 온전한 턴 단위로 보낸다. */
export function storyConversationContext(turns: readonly StoryConversationTurn[], maximumChars: number): string {
  const selected: string[] = [];
  let remaining = maximumChars;
  for (const turn of [...turns].reverse()) {
    const text = `[이전 사용자 ${turn.intent}]\n${turn.prompt}\n[이전 AI 응답]\n${turn.response}`;
    if (text.length + 2 > remaining) break;
    selected.unshift(text);
    remaining -= text.length + 2;
  }
  return selected.join("\n\n");
}
