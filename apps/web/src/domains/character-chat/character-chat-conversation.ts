import type {
  CharacterChatMessage,
  CharacterChatProfile,
  CharacterChatSession,
} from "./character-chat-types";

export const CHARACTER_CONVERSATION_PARTICIPANT_LIMIT = 4;
export const CHARACTER_CONVERSATION_SUMMARY_LIMIT = 20_000;

export function characterConversationParticipantIds(
  primaryId: string,
  candidateIds: readonly string[] = [],
): readonly string[] {
  return [...new Set([primaryId, ...candidateIds])].slice(0, CHARACTER_CONVERSATION_PARTICIPANT_LIMIT);
}

export function selectCharacterConversationParticipants(
  primary: CharacterChatProfile,
  session: CharacterChatSession | undefined,
  profiles: readonly CharacterChatProfile[],
): readonly CharacterChatProfile[] {
  return characterConversationParticipantIds(primary.id, session?.participantIds)
    .map((id) => id === primary.id ? primary : profiles.find((profile) => profile.id === id && profile.chatEnabled))
    .filter((profile): profile is CharacterChatProfile => profile !== undefined);
}

/** 명시적으로 선택한 메시지만 원래 순서로 반환한다. 선택 없음은 전체 선택이 아니다. */
export function selectCharacterConversationMessages(
  session: CharacterChatSession,
  selectedIds: readonly string[],
): readonly CharacterChatMessage[] {
  const selected = new Set(selectedIds);
  return session.messages.filter((message) => selected.has(message.id));
}

export interface CharacterConversationExport {
  readonly title: string;
  readonly markdown: string;
  readonly messageIds: readonly string[];
}

function markdownText(value: string): string {
  // 공유 화면에서 원문이 HTML이나 Markdown 링크로 실행되지 않게 텍스트로 보존한다.
  return value.replace(/&/gu, "&amp;").replace(/</gu, "&lt;").replace(/>/gu, "&gt;")
    .replace(/([\\`*_[\]{}()#!|])/gu, "\\$1");
}

export function buildCharacterConversationExport(
  session: CharacterChatSession,
  selectedIds: readonly string[],
  options: { readonly locale: string; readonly title?: string; readonly primaryName?: string },
): CharacterConversationExport {
  const messages = selectCharacterConversationMessages(session, selectedIds);
  if (messages.length === 0) throw new Error("conversation-empty-selection");
  const ko = options.locale.startsWith("ko");
  const title = options.title?.trim() || (ko ? "캐릭터 대화 기록" : "Character conversation");
  const reader = ko ? "독자" : "Reader";
  const character = options.primaryName || (ko ? "캐릭터" : "Character");
  const lines = messages.map((message) => {
    const name = message.role === "fan" ? reader : message.speakerName || character;
    return "### " + markdownText(name) + "\n\n" + markdownText(message.text);
  });
  return {
    title,
    markdown: "# " + markdownText(title) + "\n\n" + lines.join("\n\n"),
    messageIds: messages.map((message) => message.id),
  };
}

export function buildCharacterConversationSummaryPrompt(
  session: CharacterChatSession,
  selectedIds: readonly string[],
  primaryName: string,
): string {
  const messages = selectCharacterConversationMessages(session, selectedIds);
  if (messages.length === 0) throw new Error("conversation-empty-selection");
  const transcript = messages.map((message) => ({
    speaker: message.role === "fan" ? "reader" : message.speakerName || primaryName,
    text: message.text,
  }));
  const serialized = JSON.stringify(transcript);
  if (serialized.length > CHARACTER_CONVERSATION_SUMMARY_LIMIT) throw new Error("conversation-summary-too-long");
  return serialized;
}
