// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ClassroomConversationMessage } from "@toonstudio/contracts/classroom-conversation";

import { CharacterConversationTools } from "./CharacterConversationTools";
import { useCharacterChatStore } from "./character-chat-store";
import { useI18n } from "@/shared/lib/i18n";
import type { CharacterChatEngineResult } from "./character-chat-engine";

const mocked = vi.hoisted(() => ({
  actor: null as string | null,
  revision: 0,
  stage: vi.fn<(draft: { source: string; title: string; text: string }, ownerId: string | null, canAccess: () => boolean) => { id: string; url: string }>(() => ({ id: "draft", url: "/community/share?draft=draft" })),
  summarize: vi.fn<() => Promise<CharacterChatEngineResult>>(async () => ({ ok: true, text: "요약" })),
  classroom: vi.fn<(messages: readonly ClassroomConversationMessage[]) => void>(),
}));
vi.mock("@/domains/auth/public/session/auth-session-state", () => ({
  getAuthUserId: () => mocked.actor,
  getAuthSessionRevision: () => mocked.revision,
}));
vi.mock("@/domains/auth/public/session/use-auth-actor-id", () => ({ useAuthActorId: () => mocked.actor }));
vi.mock("@/shared/lib/store-api-post", () => ({ apiPost: vi.fn(), apiGetJson: vi.fn(async () => null) }));
vi.mock("@/domains/community/public/creation-share", () => ({ stageCreationShareDraft: mocked.stage }));
vi.mock("./character-chat-summary", () => ({ summarizeCharacterConversation: mocked.summarize }));
vi.mock("@/domains/learn/public/conversation-sharing", () => ({
  EducationConversationShareDialog: ({ messages, onClose, onShared, canAccess }: {
    messages: readonly ClassroomConversationMessage[];
    onClose: () => void;
    onShared: () => void;
    canAccess: () => boolean;
  }) => {
    mocked.classroom(messages);
    return <div role="dialog" aria-label="교실 제출 검토">
      <pre>{JSON.stringify(messages)}</pre>
      <button onClick={onClose}>닫기</button>
      <button onClick={() => { if (canAccess()) onShared(); }}>동의 후 제출</button>
    </div>;
  },
}));

beforeEach(() => {
  mocked.actor = null;
  mocked.revision = 0;
  mocked.stage.mockClear();
  mocked.classroom.mockClear();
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
    const share = screen.getByRole("button", { name: "그룹 보드로 공유" });
    expect(share.hasAttribute("disabled")).toBe(true);
    fireEvent.click(share);
    expect(mocked.stage).not.toHaveBeenCalled();
    expect(mocked.summarize).not.toHaveBeenCalled();
  });

  it("선택한 메시지만 로컬 공유 초안으로 보내고 검토 화면을 연다", async () => {
    setup(true);
    fireEvent.click(screen.getByRole("button", { name: "그룹 보드로 공유" }));
    await waitFor(() => expect(mocked.stage).toHaveBeenCalledTimes(1));
    const [draft] = mocked.stage.mock.calls[0] ?? [];
    expect(draft).toEqual(expect.objectContaining({ source: "conversation", text: expect.stringContaining("공유할 창작 아이디어") }));
    expect(JSON.stringify(draft)).not.toContain("공유하지 않는 개인 기록");
    await waitFor(() => {
      expect(screen.getByTestId("location").textContent).toBe("/community/share?draft=draft");
    });
  });

  it("공유 모듈을 기다리는 중 화면을 떠나면 초안을 만들거나 이동하지 않는다", async () => {
    const { unmount } = setup(true);
    fireEvent.click(screen.getByRole("button", { name: "그룹 보드로 공유" }));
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

  it("로그인한 사용자가 선택한 메시지만 교실의 동의·검토 화면에 전달한다", async () => {
    mocked.actor = "student";
    const { primary, session, selected } = setup(true);
    fireEvent.click(screen.getByRole("button", { name: "교실로 제출" }));
    const dialog = await screen.findByRole("dialog", { name: "교실 제출 검토" });
    expect(dialog.textContent).toContain("공유할 창작 아이디어");
    expect(dialog.textContent).not.toContain("공유하지 않는 개인 기록");
    expect(mocked.classroom).toHaveBeenLastCalledWith([
      { id: selected.id, role: "user", speaker: "나", content: "공유할 창작 아이디어" },
    ]);
    expect(mocked.stage).not.toHaveBeenCalled();
    expect(useCharacterChatStore.getState().getSession(primary.id)?.messages).toEqual(session.messages);
    fireEvent.click(screen.getByRole("button", { name: "닫기" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("게스트와 빈 선택은 교실 제출 화면을 열지 않는다", () => {
    setup(true);
    expect(screen.getByRole("button", { name: "교실로 제출" }).hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "교실로 제출" }));
    expect(mocked.classroom).not.toHaveBeenCalled();
  });

  it("교실 모듈을 불러오는 중 인증 세대가 바뀌면 선택을 전달하지 않고 버튼을 복구한다", async () => {
    mocked.actor = "student";
    setup(true);
    fireEvent.click(screen.getByRole("button", { name: "교실로 제출" }));
    mocked.revision += 1;
    await act(async () => { await import("@/domains/learn/public/conversation-sharing"); });
    expect(mocked.classroom).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("button", { name: "교실로 제출" }).hasAttribute("disabled")).toBe(false);
  });

  it("교실 검토 중 계정이 바뀌면 이전 계정의 선택 사본을 숨긴다", async () => {
    mocked.actor = "student";
    const view = setup(true);
    fireEvent.click(screen.getByRole("button", { name: "교실로 제출" }));
    await screen.findByRole("dialog", { name: "교실 제출 검토" });
    mocked.actor = "another-student";
    mocked.revision += 1;
    view.rerender(<MemoryRouter><CharacterConversationTools
      primary={view.primary} profiles={[view.primary]} session={view.session}
      selectedIds={[view.selected.id]} onSelectionChange={vi.fn()} ready disabled={false}
    /><Location /></MemoryRouter>);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(useCharacterChatStore.getState().sessions.find((item) => item.id === view.session.id)?.messages).toEqual(view.session.messages);
  });
});
