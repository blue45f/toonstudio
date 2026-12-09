import { describe, expect, it, vi } from "vitest";

import {
  buildCharacterConversationExport,
  buildCharacterConversationSummaryPrompt,
  characterConversationParticipantIds,
  selectCharacterConversationParticipants,
} from "./character-chat-conversation";
import { buildCharacterChatUserPrompt } from "./character-chat-prompt";
import { buildSeedCharacterChatProfiles } from "./character-chat-seed";
import { summarizeCharacterConversation } from "./character-chat-summary";
import type { CharacterChatCompleter } from "./character-chat-engine";
import type { CharacterChatSession } from "./character-chat-types";

const profiles = buildSeedCharacterChatProfiles();
const primary = profiles[0];
const guest = profiles[1];
if (!primary || !guest) throw new Error("대화 검증용 캐릭터가 필요합니다.");
const session: CharacterChatSession = {
  id: "conversation", profileId: primary.id, ownerId: null,
  createdAt: "2026-12-10T00:00:00.000Z", updatedAt: "2026-12-10T00:00:00.000Z",
  messages: [
    { id: "question", role: "fan", text: "어떤 길이 좋을까?", createdAt: "2026-12-10T00:00:00.000Z" },
    { id: "first", role: "character", speakerProfileId: primary.id, speakerName: primary.characterName, text: "산길로 가자.", createdAt: "2026-12-10T00:00:01.000Z" },
    { id: "second", role: "character", speakerProfileId: guest.id, speakerName: guest.characterName, text: "나는 바닷길이 좋아.", createdAt: "2026-12-10T00:00:02.000Z" },
  ],
};

describe("캐릭터 대화 선택과 전사", () => {
  it("빈 선택은 전문 내보내기가 되지 않고 선택 순서와 관계없이 원래 발화 순서를 지킨다", () => {
    expect(() => buildCharacterConversationExport(session, [], { locale: "ko" })).toThrow("conversation-empty-selection");
    const result = buildCharacterConversationExport(session, ["second", "question", "missing"], { locale: "ko" });
    expect(result.messageIds).toEqual(["question", "second"]);
    expect(result.markdown).not.toContain("산길로 가자.");
    expect(result.markdown).toContain(guest.characterName);
    expect(result.markdown.indexOf("어떤 길")).toBeLessThan(result.markdown.indexOf("바닷길"));
  });

  it("공유 문서에서는 HTML과 Markdown 지시를 일반 텍스트로 보존한다", () => {
    const dangerous = { ...session, messages: [{ ...session.messages[0], id: "unsafe", role: "fan" as const, text: "<script>x</script> [click](javascript:alert(1))", createdAt: session.createdAt }] };
    const result = buildCharacterConversationExport(dangerous, ["unsafe"], { locale: "en" });
    expect(result.markdown).not.toContain("<script>");
    expect(result.markdown).toContain("&lt;script&gt;");
    expect(result.markdown).not.toContain("[click](");
  });

  it("참여자는 중복 없이 대표 캐릭터를 포함하고 4명을 넘지 않는다", () => {
    expect(characterConversationParticipantIds("a", ["b", "a", "c", "d", "e"])).toEqual(["a", "b", "c", "d"]);
    const legacy = selectCharacterConversationParticipants(primary, session, profiles);
    expect(legacy.map((profile) => profile.id)).toEqual([primary.id]);
    const group = selectCharacterConversationParticipants(primary, { ...session, participantIds: [primary.id, guest.id] }, [{ ...guest, chatEnabled: false }]);
    expect(group.map((profile) => profile.id)).toEqual([primary.id]);
  });

  it("그룹 프롬프트는 실제 화자를 유지하고 이미 기록된 질문을 다시 붙이지 않는다", () => {
    const prompt = buildCharacterChatUserPrompt(guest, session.messages, "어떤 길이 좋을까?", true);
    expect(prompt).toContain(primary.characterName + ": 산길로 가자.");
    expect(prompt.match(/어떤 길이 좋을까/gu)).toHaveLength(1);
  });

  it("요약 한도를 넘는 원문은 자르지 않고 거절한다", () => {
    const huge = { ...session, messages: [{ id: "huge", role: "fan" as const, text: "가".repeat(21_000), createdAt: session.createdAt }] };
    expect(() => buildCharacterConversationSummaryPrompt(huge, ["huge"], primary.characterName)).toThrow("conversation-summary-too-long");
  });
});

describe("대화 요약", () => {
  it("선택한 발화만 AI 연결에 전달하고 답변을 원문과 구분한다", async () => {
    const complete = vi.fn<CharacterChatCompleter>(async () => "두 캐릭터가 서로 다른 길을 제안했다.");
    const result = await summarizeCharacterConversation({ session, messageIds: ["first", "second"], profiles: [], primaryName: primary.characterName, locale: "ko" }, complete);
    expect(result).toEqual({ ok: true, text: "두 캐릭터가 서로 다른 길을 제안했다." });
    expect(complete).toHaveBeenCalledTimes(1);
    const request = complete.mock.calls[0];
    expect(request?.[1]).not.toContain("어떤 길이 좋을까?");
    expect(request?.[1]).toContain("산길로 가자.");
  });

  it("실패·빈 답변·취소를 성공한 요약으로 반환하지 않는다", async () => {
    const input = { session, messageIds: ["first"], profiles: [], primaryName: primary.characterName, locale: "ko" };
    expect((await summarizeCharacterConversation(input, async () => { throw new Error("offline"); })).ok).toBe(false);
    expect((await summarizeCharacterConversation(input, async () => " ")).ok).toBe(false);
    const controller = new AbortController();
    controller.abort();
    const complete = vi.fn(async () => "요약");
    expect((await summarizeCharacterConversation({ ...input, signal: controller.signal }, complete)).ok).toBe(false);
    expect(complete).not.toHaveBeenCalled();
  });
});
