import {
  parseClassroomConversationMessages,
  type ClassroomConversationMessage,
  type ClassroomConversationValidation,
} from "@toonstudio/contracts/classroom-conversation";

import type { CharacterChatSession } from "./character-chat-types";

/** 사용자가 고른 메시지만 원래 대화 순서로 복사하며 원문을 자르지 않는다. */
export function prepareClassroomConversationShare(
  session: CharacterChatSession,
  selectedIds: readonly string[],
  labels: { readonly primaryName: string; readonly readerName: string },
): ClassroomConversationValidation<readonly ClassroomConversationMessage[]> {
  const ids = new Set(selectedIds);
  const selected = session.messages.filter((message) => ids.has(message.id));
  if (ids.size !== selectedIds.length || selected.length !== ids.size) {
    return { ok: false, error: "대화 선택이 바뀌었어요. 제출할 메시지를 다시 골라 주세요." };
  }
  return parseClassroomConversationMessages(selected.map((message) => ({
    id: message.id,
    role: message.role === "fan" ? "user" : "assistant",
    speaker: message.role === "fan" ? labels.readerName : message.speakerName || labels.primaryName,
    content: message.text,
  })));
}
