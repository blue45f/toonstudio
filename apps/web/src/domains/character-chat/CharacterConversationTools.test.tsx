// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CharacterConversationTools } from "./CharacterConversationTools";
import { useCharacterChatStore } from "./character-chat-store";
import { useI18n } from "@/shared/lib/i18n";
import type { CharacterChatEngineResult } from "./character-chat-engine";

const mocked = vi.hoisted(() => ({
  actor: null as string | null,
  revision: 0,
  stage: vi.fn<(draft: { source: string; title: string; text: string }, ownerId: string | null, canAccess: () => boolean) => { id: string; url: string }>(() => ({ id: "draft", url: "/community/share?draft=draft" })),
  summarize: vi.fn<() => Promise<CharacterChatEngineResult>>(async () => ({ ok: true, text: "요약" })),
}));
vi.mock("@/domains/auth/public/session/auth-session-state", () => ({
  getAuthUserId: () => mocked.actor,
  getAuthSessionRevision: () => mocked.revision,
}));
vi.mock("@/domains/auth/public/session/use-auth-actor-id", () => ({ useAuthActorId: () => mocked.actor }));
vi.mock("@/shared/lib/store-api-post", () => ({ apiPost: vi.fn() }));
vi.mock("@/domains/community/public/creation-share", () => ({ stageCreationShareDraft: mocked.stage }));
vi.mock("./character-chat-summary", () => ({ summarizeCharacterConversation: mocked.summarize }));

beforeEach(() => {
  mocked.actor = null;
  mocked.revision = 0;
  mocked.stage.mockClear();
  mocked.summarize.mockReset().mockResolvedValue({ ok: true, text: "요약" });
  useI18n.setState({ lang: "ko" });
  useCharacterChatStore.getState().resetForTests();
});
afterEach(cleanup);

function Location() {
  const location = useLocation();
  return <output data-testid="location">{location.pathname + location.search}</output>;
}

function setup(select: boolean) {
  const state = useCharacterChatStore.getState();
  const primary = state.profiles[0];
  if (!primary) throw new Error("캐릭터가 필요합니다.");
  state.ensureSession(primary.id);
  state.appendMessage(primary.id, "fan", "공유하지 않는 개인 기록");
  const selected = state.appendMessage(primary.id, "fan", "공유할 창작 아이디어");
  const session = state.getSession(primary.id);
  if (!session || !selected) throw new Error("대화가 필요합니다.");
  const view = render(<MemoryRouter><CharacterConversationTools
    primary={primary} profiles={[primary]} session={session}
    selectedIds={select ? [selected.id] : []} onSelectionChange={vi.fn()} ready disabled={false}
  /><Location /></MemoryRouter>);
  return { primary, session, selected, ...view };
}

describe("대화 선택과 공유 화면", () => {
  it("선택 없는 상태에서 대화 전체를 공유하거나 요약하지 않는다", () => {
    setup(false);
    const share = screen.getByRole("button", { name: "그룹 보드로 보내기" });
    expect(share.hasAttribute("disabled")).toBe(true);
    fireEvent.click(share);
    expect(mocked.stage).not.toHaveBeenCalled();
    expect(mocked.summarize).not.toHaveBeenCalled();
  });

  it("선택한 메시지만 로컬 공유 초안으로 보내고 검토 화면을 연다", async () => {
    setup(true);
    fireEvent.click(screen.getByRole("button", { name: "그룹 보드로 보내기" }));
    await waitFor(() => expect(mocked.stage).toHaveBeenCalledTimes(1));
    const [draft] = mocked.stage.mock.calls[0] ?? [];
    expect(draft).toEqual(expect.objectContaining({ source: "conversation", text: expect.stringContaining("공유할 창작 아이디어") }));
    expect(JSON.stringify(draft)).not.toContain("공유하지 않는 개인 기록");
    expect(screen.getByTestId("location").textContent).toBe("/community/share?draft=draft");
  });

  it("공유 모듈을 기다리는 중 화면을 떠나면 초안을 만들거나 이동하지 않는다", async () => {
    const { unmount } = setup(true);
    fireEvent.click(screen.getByRole("button", { name: "그룹 보드로 보내기" }));
    unmount();
    await act(async () => { await import("@/domains/community/public/creation-share"); });
    expect(mocked.stage).not.toHaveBeenCalled();
  });

  it("요약 서비스가 예외를 던져도 실패 안내를 보여주고 원문을 보존한다", async () => {
    const { primary, session } = setup(true);
    mocked.summarize.mockRejectedValueOnce(new Error("transport unavailable"));
    fireEvent.click(screen.getByRole("button", { name: "선택한 대화 요약" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("요약을 만들지 못했어요"));
    expect(useCharacterChatStore.getState().getSession(primary.id)?.messages).toEqual(session.messages);
    expect(useCharacterChatStore.getState().getSession(primary.id)?.summary).toBeUndefined();
  });

  it("요약 생성 중 인증 세대가 바뀌면 결과를 대화에 기록하지 않는다", async () => {
    const { primary } = setup(true);
    let complete: (result: CharacterChatEngineResult) => void = () => undefined;
    mocked.summarize.mockReturnValue(new Promise((resolve) => { complete = resolve; }));
    fireEvent.click(screen.getByRole("button", { name: "선택한 대화 요약" }));
    mocked.revision += 1;
    await act(async () => { complete({ ok: true, text: "이전 계정 요약" }); });
    expect(useCharacterChatStore.getState().getSession(primary.id)?.summary).toBeUndefined();
  });
});
