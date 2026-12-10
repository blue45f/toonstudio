import { describe, expect, it } from "vitest";

import { prepareClassroomConversationShare } from "./character-classroom-share";
import type { CharacterChatSession } from "./character-chat-types";

const session: CharacterChatSession = {
  id: "session", profileId: "primary", ownerId: "student",
  createdAt: "2026-12-10T00:00:00.000Z", updatedAt: "2026-12-10T00:00:00.000Z",
  messages: [
    { id: "private", role: "fan", text: "공유하지 않은 개인 기록", createdAt: "2026-12-10T00:00:00.000Z" },
    { id: "question", role: "fan", text: "길을 어떻게 찾을까?", createdAt: "2026-12-10T00:00:01.000Z" },
    { id: "reply", role: "character", text: "지도를 살펴보자.", speakerName: "지도 제작자", createdAt: "2026-12-10T00:00:02.000Z" },
  ],
};
const labels = { primaryName: "주인공", readerName: "나" };

describe("선택한 캐릭터 대화의 교실 제출 사본", () => {
  it("선택 순서와 관계없이 원래 발화 순서와 화자를 보존하고 개인 기록을 제외한다", () => {
    const original = JSON.stringify(session);
    const result = prepareClassroomConversationShare(session, ["reply", "question"], labels);
    expect(result).toEqual({ ok: true, value: [
      { id: "question", role: "user", speaker: "나", content: "길을 어떻게 찾을까?" },
      { id: "reply", role: "assistant", speaker: "지도 제작자", content: "지도를 살펴보자." },
    ] });
    expect(JSON.stringify(result)).not.toContain("공유하지 않은 개인 기록");
    expect(JSON.stringify(session)).toBe(original);
  });

  it("빈 선택·누락된 메시지·중복 선택을 전체 대화나 일부 대화로 바꾸지 않는다", () => {
    for (const ids of [[], ["question", "gone"], ["question", "question"]]) {
      expect(prepareClassroomConversationShare(session, ids, labels).ok).toBe(false);
    }
  });

  it("메시지 한도를 초과한 원문을 잘라 제출하지 않는다", () => {
    const text = "원".repeat(4001);
    const oversized: CharacterChatSession = {
      ...session, messages: [{ id: "long", role: "fan", text, createdAt: session.createdAt }],
    };
    const result = prepareClassroomConversationShare(oversized, ["long"], labels);
    expect(result.ok).toBe(false);
    expect(oversized.messages[0]?.text).toBe(text);
    expect(JSON.stringify(result)).not.toContain(text.slice(0, 100));
  });
});
