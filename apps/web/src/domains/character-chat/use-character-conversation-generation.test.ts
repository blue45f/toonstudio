// @vitest-environment jsdom

import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { selectCharacterConversationParticipants } from "./character-chat-conversation";
import { useCharacterChatStore } from "./character-chat-store";
import { useCharacterConversationGeneration } from "./use-character-conversation-generation";
import type { CharacterChatEngine, CharacterChatEngineInput, CharacterChatEngineResult } from "./character-chat-engine";

const actor = vi.hoisted(() => ({ id: null as string | null, revision: 0 }));
vi.mock("@/domains/auth/public/session/auth-session-state", () => ({
  getAuthUserId: () => actor.id,
  getAuthSessionRevision: () => actor.revision,
}));
vi.mock("@/shared/lib/store-api-post", () => ({ apiPost: vi.fn(), apiGetJson: vi.fn(async () => null) }));

beforeEach(() => {
  actor.id = null;
  actor.revision = 0;
  useCharacterChatStore.getState().resetForTests();
});
afterEach(cleanup);

function setup(generateReply: CharacterChatEngine["generateReply"]) {
  const state = useCharacterChatStore.getState();
  const primary = state.profiles[0];
  const secondary = state.profiles[1];
  if (!primary || !secondary) throw new Error("캐릭터가 필요합니다.");
  state.ensureSession(primary.id);
  state.setConversationParticipants(primary.id, [secondary.id]);
  const engine: CharacterChatEngine = { id: "test", generateReply };
  const onComplete = vi.fn();
  const hook = renderHook(() => {
    const session = useCharacterChatStore((current) => current.getSession(primary.id));
    const profiles = useCharacterChatStore((current) => current.profiles);
    return useCharacterConversationGeneration({
      primary, session, participants: selectCharacterConversationParticipants(primary, session, profiles),
      ownerId: actor.id, ready: true, readAloud: false, engine, onComplete,
    });
  });
  return { ...hook, primary, secondary, onComplete };
}

describe("다중 캐릭터 응답 수명주기", () => {
  it("차례대로 답하고 두 번째 요청에는 앞선 화자의 답이 들어간다", async () => {
    const generate = vi.fn<(input: CharacterChatEngineInput) => Promise<CharacterChatEngineResult>>(async (input) => ({ ok: true, text: input.profile.characterName + "의 답" }));
    const { result, primary, secondary } = setup(generate);
    await act(async () => { await result.current.send("어떤 길로 갈까?"); });
    expect(generate.mock.calls.map(([input]) => input.profile.id)).toEqual([primary.id, secondary.id]);
    const second = generate.mock.calls[1]?.[0];
    expect(second?.history.some((message) => message.speakerProfileId === primary.id && message.text.endsWith("의 답"))).toBe(true);
    const session = useCharacterChatStore.getState().getSession(primary.id);
    expect(session?.messages.filter((message) => message.role === "fan")).toHaveLength(1);
    expect(session?.messages.at(-1)?.speakerProfileId).toBe(secondary.id);
  });

  it("기존 1:1 발화를 새 참여자의 말로 바꾸지 않고 대표 캐릭터로 해석한다", async () => {
    const generate = vi.fn<(input: CharacterChatEngineInput) => Promise<CharacterChatEngineResult>>(async () => ({ ok: true, text: "새 응답" }));
    const { result, primary, secondary } = setup(generate);
    const legacy = { id: "legacy", role: "character" as const, text: "예전에 나눈 인사", createdAt: "2026-12-10T00:00:00.000Z" };
    act(() => {
      useCharacterChatStore.setState((state) => ({
        sessions: state.sessions.map((session) => session.profileId === primary.id ? { ...session, messages: [legacy] } : session),
      }));
    });
    await act(async () => { await result.current.send("이어서 얘기하자"); });
    const second = generate.mock.calls.find(([input]) => input.profile.id === secondary.id)?.[0];
    expect(second?.history.find((message) => message.id === "legacy")).toEqual({
      ...legacy, speakerProfileId: primary.id, speakerName: primary.characterName,
    });
    expect(useCharacterChatStore.getState().getSession(primary.id)?.messages.find((message) => message.id === "legacy")).toEqual(legacy);
  });

  it("부분 실패를 재시도할 때 팬 질문과 이미 받은 첫 캐릭터 답을 복제하지 않는다", async () => {
    let fail = true;
    const generate = vi.fn<(input: CharacterChatEngineInput) => Promise<CharacterChatEngineResult>>(async () => {
      if (generate.mock.calls.length === 2 && fail) return { ok: false, code: "request_failed", error: "offline" };
      return { ok: true, text: "응답" };
    });
    const { result, primary, secondary } = setup(generate);
    await act(async () => { await result.current.send("안녕"); });
    const retry = result.current.error?.retry;
    expect(retry?.remainingIds).toEqual([secondary.id]);
    if (!retry) throw new Error("재시도 상태 누락");
    fail = false;
    await act(async () => { await result.current.send(retry.text, retry); });
    expect(generate).toHaveBeenCalledTimes(3);
    const session = useCharacterChatStore.getState().getSession(primary.id);
    expect(session?.messages.filter((message) => message.role === "fan")).toHaveLength(1);
    expect(session?.messages.filter((message) => message.text === "응답")).toHaveLength(2);
  });

  it("인증 세대가 바뀌면 같은 계정으로 돌아와도 이전 답을 기록하거나 다음 캐릭터를 호출하지 않는다", async () => {
    let resolveReply: (value: CharacterChatEngineResult) => void = () => undefined;
    const generate = vi.fn<(input: CharacterChatEngineInput) => Promise<CharacterChatEngineResult>>(
      () => new Promise((resolve) => { resolveReply = resolve; }),
    );
    const { result, primary, onComplete } = setup(generate);
    let pending: Promise<boolean> = Promise.resolve(false);
    act(() => { pending = result.current.send("안녕"); });
    actor.revision += 2;
    await act(async () => { resolveReply({ ok: true, text: "이전 세션의 답" }); await pending; });
    expect(generate).toHaveBeenCalledTimes(1);
    expect(onComplete).not.toHaveBeenCalled();
    expect(useCharacterChatStore.getState().getSession(primary.id)?.messages.some((message) => message.text === "이전 세션의 답")).toBe(false);
  });

  it("중단하면 AbortSignal을 취소하고 늦게 도착한 응답을 버린다", async () => {
    let resolveReply: (value: CharacterChatEngineResult) => void = () => undefined;
    const generate = vi.fn<(input: CharacterChatEngineInput) => Promise<CharacterChatEngineResult>>(
      () => new Promise((resolve) => { resolveReply = resolve; }),
    );
    const { result, primary } = setup(generate);
    let pending: Promise<boolean> = Promise.resolve(false);
    act(() => { pending = result.current.send("안녕"); });
    act(() => result.current.stop());
    expect(generate.mock.calls[0]?.[0].signal?.aborted).toBe(true);
    await act(async () => { resolveReply({ ok: true, text: "취소한 답" }); await pending; });
    expect(useCharacterChatStore.getState().getSession(primary.id)?.messages.some((message) => message.text === "취소한 답")).toBe(false);
    expect(generate).toHaveBeenCalledTimes(1);
  });
});
