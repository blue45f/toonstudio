import type { ClassroomConversationDetail, ClassroomConversationMessage, ClassroomConversationSummary } from "@toonstudio/contracts/classroom-conversation";

import type { EducationClass } from "@/platform/education-client";

export const SELECTED_CONVERSATION_MESSAGES: readonly ClassroomConversationMessage[] = [
  { id: "question-1", role: "user", speaker: "나", content: "선택한 질문만 공유해요." },
  { id: "answer-1", role: "assistant", speaker: "연출가", content: "답변의 줄바꿈도\n그대로 보존해요." },
];

export const CONVERSATION_SUMMARY: ClassroomConversationSummary = {
  id: "ef79530b-9b94-4d18-8bae-958b97fc70ed", classId: "class-one", studentId: "student-one",
  title: "나의 장면 구성 질문", status: "pending", revision: 1, messageCount: 2,
  reviewReason: "", reviewedBy: null, reviewedAt: null, revokedAt: null,
  consentedAt: "2026-12-10T01:00:00.000Z", createdAt: "2026-12-10T01:00:00.000Z", updatedAt: "2026-12-10T01:00:00.000Z",
};

export const CONVERSATION_DETAIL: ClassroomConversationDetail = {
  ...CONVERSATION_SUMMARY, consentVersion: 1, messages: SELECTED_CONVERSATION_MESSAGES,
};

export function classroom(id = "class-one", status = "active"): EducationClass {
  return { id, institutionId: "institution-one", name: id === "class-one" ? "이야기 반" : "연출 반", templateId: "story-direction",
    description: "", status, createdBy: "teacher-one", createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z" };
}

export function deferred<T>() {
  let resolve: (value: T) => void = () => { throw new Error("Deferred promise is not initialized"); };
  const promise = new Promise<T>((accept) => { resolve = accept; });
  return { promise, resolve };
}
