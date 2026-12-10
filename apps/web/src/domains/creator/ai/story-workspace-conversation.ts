import { CREATOR_STORY_MAX_BODY_CHARS } from "@toonstudio/contracts/creator-story-document";

import {
  assertStoryWorkspaceBudget, STORY_CONVERSATION_MAX_TURNS, STORY_REVISION_MAX_COUNT,
  type StoryConversationIntent, type StoryConversationTurn, type StoryRevision, type StoryWorkspaceDocument,
} from "./story-workspace-document";

import { createSecureRandomUuid } from "@/shared/lib/secure-random-id";

/** 원문 전체를 그대로 되풀이한 응답에서는 명확히 구분된 새 문단만 검토한다. */
export function storyContinuationText(body: string, response: string): string {
  const original = body.replace(/\r\n?/gu, "\n").trim();
  const text = response.replace(/\r\n?/gu, "\n").trim();
  if (!original) throw new Error("계속 작성할 본문을 먼저 입력해 주세요.");
  const added = text.startsWith(original + "\n") ? text.slice(original.length).trim() : text;
  if (!added || added === original) throw new Error("새로 이어진 문단이 없습니다. 다른 전개를 요청해 주세요.");
  return added;
}

export function storyProposalForTurn(turn: Pick<StoryConversationTurn, "intent" | "response" | "basisRevision">): Partial<StoryWorkspaceDocument> {
  return turn.intent === "question" ? {} : {
    generatedText: turn.response, generatedBasisRevision: turn.basisRevision,
    generatedMode: turn.intent === "continue" ? "append" : "replace",
  };
}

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
    ...storyProposalForTurn(turn),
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
  let canvasText = document.generatedText;
  if (document.generatedMode === "append") {
    const original = document.canvasText;
    if (!original.trim() || document.generatedBasisRevision === null) throw new Error("이어 쓸 본문과 버전을 확인해 주세요.");
    const paragraph = document.generatedText.replace(/^\n+|\n+$/gu, "");
    // 앞 문단의 공백·줄바꿈과 직접 편집한 컷은 그대로 둔다. 컷 재분할은 작성자가 선택한다.
    const boundary = /(?:^|\n)[ \t]*(?:\[C#\d+\]|-----+)/u;
    const needsCutBreak = boundary.test(original) && !original.trimEnd().endsWith("-----")
      && !boundary.test(paragraph.split("\n", 1)[0] ?? "");
    const lineBreak = original.endsWith("\n") ? "" : "\n";
    const separator = needsCutBreak ? lineBreak + "-----\n" : original.endsWith("\n\n") ? "" : lineBreak + "\n";
    canvasText = original + separator + paragraph;
    if (canvasText.length > CREATOR_STORY_MAX_BODY_CHARS) throw new Error("이어 쓴 본문이 200,000자를 넘습니다. 검토 중인 문단을 줄여 주세요.");
  }
  const patch: Partial<StoryWorkspaceDocument> = { canvasText, revisions: recordStoryRevision(document, "ai"),
    generatedText: "", generatedBasisRevision: null, generatedMode: "replace",
    provenance: document.provenance === "human" ? "ai_assisted" : document.provenance };
  assertStoryWorkspaceBudget({ ...document, ...patch, bodyRevision: document.bodyRevision + 1 });
  return patch;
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
