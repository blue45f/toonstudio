// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest";

import { countMonthlyFanMessages } from "./character-chat-quota";
import { useCharacterChatStore } from "./character-chat-store";

const actor = vi.hoisted(() => ({ id: null as string | null }));
vi.mock("@/domains/auth/public/session/auth-session-state", () => ({ getAuthUserId: () => actor.id }));
vi.mock("@/shared/lib/store-api-post", () => ({ apiPost: vi.fn(), apiGetJson: vi.fn(async () => null) }));

beforeEach(() => {
  actor.id = null;
  useCharacterChatStore.getState().resetForTests();
});

function group() {
  const state = useCharacterChatStore.getState();
  const primary = state.profiles[0];
  const secondary = state.profiles[1];
  if (!primary || !secondary) throw new Error("캐릭터가 필요합니다.");
  const session = state.ensureSession(primary.id);
  if (!session) throw new Error("대화가 필요합니다.");
  expect(state.setConversationParticipants(primary.id, [secondary.id])).toBe(true);
  return { primary, secondary, session };
}

describe("여러 캐릭터 대화 저장", () => {
  it("참여자와 발화 당시의 이름을 보존하고 수신자별 사용량을 집계한다", () => {
    const { primary, secondary, session } = group();
    const state = useCharacterChatStore.getState();
    const fan = state.appendMessage(primary.id, "fan", "어떤 길로 갈까?");
    expect(fan?.recipientProfileIds).toEqual([primary.id, secondary.id]);
    const reply = state.appendMessage(primary.id, "character", "바닷길로 가자.", {
      expectedOwnerId: null, expectedSessionId: session.id, speakerProfileId: secondary.id,
    });
    expect(reply?.speakerProfileId).toBe(secondary.id);
    expect(reply?.speakerName).toBe(secondary.characterName);
    expect(state.activitySummary(primary.id).fanMessageCount).toBe(1);
    expect(state.activitySummary(secondary.id).fanMessageCount).toBe(1);
    expect(state.activitySummary(secondary.id).characterMessageCount).toBe(1);
    const now = Date.now();
    expect(countMonthlyFanMessages(useCharacterChatStore.getState().sessions, secondary.id, now)).toBe(1);
    // 참여자를 나중에 빼도 이미 사용한 요청의 집계는 사라지지 않는다.
    state.setConversationParticipants(primary.id, []);
    expect(countMonthlyFanMessages(useCharacterChatStore.getState().sessions, secondary.id, now)).toBe(1);
  });

  it("계정 전환 뒤 도착한 응답과 다른 세션을 겨냥한 응답을 저장하지 않는다", () => {
    actor.id = "fan-a";
    const { primary, session } = group();
    actor.id = "fan-b";
    const state = useCharacterChatStore.getState();
    const other = state.ensureSession(primary.id);
    expect(other?.id).not.toBe(session.id);
    expect(state.appendMessage(primary.id, "character", "이전 계정의 답변", {
      expectedOwnerId: "fan-a", expectedSessionId: session.id,
    })).toBeNull();
    expect(state.getSession(primary.id)?.messages.some((message) => message.text === "이전 계정의 답변")).toBe(false);
  });

  it("없는 캐릭터를 참여시키거나 참여하지 않은 캐릭터가 응답할 수 없다", () => {
    const { primary, secondary } = group();
    const state = useCharacterChatStore.getState();
    expect(state.setConversationParticipants(primary.id, ["missing"])).toBe(false);
    expect(state.setConversationParticipants(primary.id, [primary.id, "a", "b", "c", "d"])).toBe(false);
    state.setConversationParticipants(primary.id, []);
    expect(state.appendMessage(primary.id, "character", "초대되지 않은 답변", { speakerProfileId: secondary.id })).toBeNull();
  });

  it("요약은 같은 소유자의 실제 메시지 선택에만 연결한다", () => {
    const { primary, session } = group();
    const state = useCharacterChatStore.getState();
    const first = session.messages[0];
    if (!first) throw new Error("인사말이 필요합니다.");
    const guard = { expectedOwnerId: null, expectedSessionId: session.id };
    expect(state.saveConversationSummary(primary.id, { text: "요약", messageIds: ["missing"], createdAt: session.createdAt }, guard)).toBe(false);
    expect(state.saveConversationSummary(primary.id, { text: "인사를 나눴다.", messageIds: [first.id], createdAt: session.createdAt }, guard)).toBe(true);
    expect(state.getSession(primary.id)?.summary?.text).toBe("인사를 나눴다.");
  });
});
