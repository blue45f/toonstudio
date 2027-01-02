// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { CharacterChatThread, type ScenePromptDraft } from "./CharacterChatThread";
import { useCharacterChatStore } from "./character-chat-store";
import type { CharacterChatEngine, CharacterChatEngineInput, CharacterChatEngineResult } from "./character-chat-engine";
import type { CharacterChatProfile } from "./character-chat-types";

const actor = vi.hoisted(() => ({ id: null as string | null, revision: 0, hydrated: true }));
vi.mock("@/domains/auth/public/session/auth-session-state", () => ({
  getAuthUserId: () => actor.id,
  getAuthSessionRevision: () => actor.revision,
}));
vi.mock("@/domains/auth/public/session/use-auth-actor-id", () => ({ useAuthActorId: () => actor.id }));
vi.mock("@/shared/lib/store-api-post", () => ({ apiPost: vi.fn(), apiGetJson: vi.fn(async () => null) }));
vi.mock("./character-chat-store", async (importOriginal) => {
  const original = await importOriginal<typeof import("./character-chat-store")>();
  return { ...original, useCharacterChatHydrated: () => actor.hydrated };
});

beforeEach(() => {
  actor.id = null;
  actor.revision = 0;
  actor.hydrated = true;
  useI18n.setState({ lang: "ko" });
  useCharacterChatStore.getState().resetForTests();
});
afterEach(cleanup);

function deferredReply() {
  let resolve: (result: CharacterChatEngineResult) => void = () => undefined;
  const promise = new Promise<CharacterChatEngineResult>((complete) => { resolve = complete; });
  return { promise, resolve };
}

function setup(
  generateReply: CharacterChatEngine["generateReply"],
  scenePromptDraft: ScenePromptDraft | null = null,
) {
  const primary = useCharacterChatStore.getState().profiles[0];
  if (!primary) throw new Error("대화할 캐릭터가 필요합니다.");
  const engine: CharacterChatEngine = { id: "scene-draft-test", generateReply };
  const consume = vi.fn();
  const content = (nextDraft: ScenePromptDraft | null, profile: CharacterChatProfile = primary) => (
    <MemoryRouter>
      <CharacterChatThread profile={profile} engine={engine} ready
        scenePromptDraft={nextDraft} onConsumeScenePromptDraft={consume} />
    </MemoryRouter>
  );
  const view = render(content(scenePromptDraft));
  return {
    ...view, primary, consume,
    update: (nextDraft: ScenePromptDraft | null, profile: CharacterChatProfile = primary) => view.rerender(content(nextDraft, profile)),
  };
}

describe("장면 즉시 전송 초안 보존", () => {
  it("질문이 기록됐을 때 소비하고 답변 완료나 중단 때문에 다시 전송하지 않는다", async () => {
    const pending = deferredReply();
    const generate = vi.fn<(input: CharacterChatEngineInput) => Promise<CharacterChatEngineResult>>(() => pending.promise);
    const scene = { id: "first-scene", text: "함께 길을 찾아보자", autoSend: true };
    const view = setup(generate, scene);
    await waitFor(() => expect(generate).toHaveBeenCalledTimes(1));
    expect(view.consume).toHaveBeenCalledTimes(1);
    expect(useCharacterChatStore.getState().getSession(view.primary.id)?.messages.at(-1)?.text).toBe(scene.text);

    fireEvent.click(screen.getByRole("button", { name: "중단" }));
    await act(async () => { pending.resolve({ ok: true, text: "중단 뒤 도착한 답" }); });
    view.update(scene);
    expect(generate).toHaveBeenCalledTimes(1);
    expect(view.consume).toHaveBeenCalledTimes(1);
    expect(useCharacterChatStore.getState().getSession(view.primary.id)?.messages.some((message) => message.text === "중단 뒤 도착한 답")).toBe(false);
  });

  it("이전 답변을 만드는 동안 대기하고 완료 뒤 장면 질문을 한 번만 전송한다", async () => {
    const pending = deferredReply();
    const generate = vi.fn<(input: CharacterChatEngineInput) => Promise<CharacterChatEngineResult>>()
      .mockReturnValueOnce(pending.promise).mockResolvedValue({ ok: true, text: "새 장면의 답" });
    const view = setup(generate);
    fireEvent.change(screen.getByLabelText("캐릭터에게 보낼 메시지"), { target: { value: "먼저 보낸 질문" } });
    fireEvent.click(screen.getByRole("button", { name: "보내기" }));
    await waitFor(() => expect(generate).toHaveBeenCalledTimes(1));

    const queued = { id: "queued-scene", text: "이제 다음 장면으로 가자", autoSend: true };
    view.update(queued);
    expect(view.consume).not.toHaveBeenCalled();
    expect(generate).toHaveBeenCalledTimes(1);

    await act(async () => { pending.resolve({ ok: true, text: "먼저 보낸 질문의 답" }); });
    await waitFor(() => expect(generate).toHaveBeenCalledTimes(2));
    expect(view.consume).toHaveBeenCalledTimes(1);
    expect(generate.mock.calls.map(([input]) => input.userText)).toEqual(["먼저 보낸 질문", queued.text]);
    expect(useCharacterChatStore.getState().getSession(view.primary.id)?.messages.filter((message) => message.text === queued.text)).toHaveLength(1);
  });

  it("금지 주제로 거절된 장면은 소비하지 않고 새로운 장면을 받을 수 있다", async () => {
    const primary = useCharacterChatStore.getState().profiles[0];
    const forbidden = primary?.forbiddenTopics[0];
    if (!forbidden) throw new Error("금지 주제가 있는 캐릭터가 필요합니다.");
    const generate = vi.fn<(input: CharacterChatEngineInput) => Promise<CharacterChatEngineResult>>()
      .mockResolvedValue({ ok: true, text: "새 장면의 답" });
    const view = setup(generate, { id: "blocked-scene", text: forbidden, autoSend: true });
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("금지 주제"));
    expect(generate).not.toHaveBeenCalled();
    expect(view.consume).not.toHaveBeenCalled();
    expect(useCharacterChatStore.getState().getSession(view.primary.id)?.messages.some((message) => message.role === "fan")).toBe(false);

    view.update({ id: "allowed-scene", text: "오늘 어디로 가고 싶어?", autoSend: true });
    await waitFor(() => expect(generate).toHaveBeenCalledTimes(1));
    expect(view.consume).toHaveBeenCalledTimes(1);
  });

  it("저장된 대화를 복원하기 전에는 대기하고 복원 후 질문을 기록한다", async () => {
    actor.hydrated = false;
    const generate = vi.fn<(input: CharacterChatEngineInput) => Promise<CharacterChatEngineResult>>()
      .mockResolvedValue({ ok: true, text: "복원 뒤 응답" });
    const scene = { id: "hydrating-scene", text: "지난 대화를 이어가자", autoSend: true };
    const view = setup(generate, scene);
    expect(generate).not.toHaveBeenCalled();
    expect(view.consume).not.toHaveBeenCalled();
    expect(useCharacterChatStore.getState().getSession(view.primary.id)).toBeUndefined();

    actor.hydrated = true;
    view.update(scene);
    await waitFor(() => expect(generate).toHaveBeenCalledTimes(1));
    expect(view.consume).toHaveBeenCalledTimes(1);
    expect(useCharacterChatStore.getState().getSession(view.primary.id)?.messages.some((message) => message.text === scene.text)).toBe(true);
  });

  it("대기 중 인증 세대가 바뀌면 원래 계정으로 돌아와도 이전 장면을 보내지 않는다", () => {
    actor.hydrated = false;
    const generate = vi.fn<(input: CharacterChatEngineInput) => Promise<CharacterChatEngineResult>>()
      .mockResolvedValue({ ok: true, text: "보내면 안 되는 답" });
    const scene = { id: "guest-scene", text: "이 계정에서만 나눌 장면", autoSend: true };
    const view = setup(generate, scene);
    actor.id = "next-member";
    actor.revision += 1;
    actor.hydrated = true;
    view.update(scene);
    actor.id = null;
    actor.revision += 1;
    view.update(scene);
    expect(generate).not.toHaveBeenCalled();
    expect(view.consume).not.toHaveBeenCalled();
    expect(useCharacterChatStore.getState().sessions.every((session) => session.messages.every((message) => message.role !== "fan"))).toBe(true);
  });

  it("복원을 기다리는 중 캐릭터가 바뀌면 이전 캐릭터의 장면을 전송하지 않는다", () => {
    actor.hydrated = false;
    const generate = vi.fn<(input: CharacterChatEngineInput) => Promise<CharacterChatEngineResult>>()
      .mockResolvedValue({ ok: true, text: "보내면 안 되는 답" });
    const scene = { id: "original-character-scene", text: "원래 캐릭터를 위한 질문", autoSend: true };
    const view = setup(generate, scene);
    const nextProfile = useCharacterChatStore.getState().profiles[1];
    if (!nextProfile) throw new Error("전환할 캐릭터가 필요합니다.");
    actor.hydrated = true;
    view.update(scene, nextProfile);
    expect(generate).not.toHaveBeenCalled();
    expect(view.consume).not.toHaveBeenCalled();
  });
});
