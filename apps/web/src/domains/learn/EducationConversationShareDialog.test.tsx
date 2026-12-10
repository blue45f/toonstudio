// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { EducationConversationShareDialog } from "./EducationConversationShareDialog";
import { classroom, CONVERSATION_DETAIL, deferred, SELECTED_CONVERSATION_MESSAGES } from "./education-conversation.test-fixtures";

const mocks = vi.hoisted(() => ({
  fetchClasses: vi.fn<typeof import("@/platform/education-client").fetchMyEducationClasses>(),
  share: vi.fn<typeof import("@/platform/education-client").shareEducationConversation>(),
  getUserId: vi.fn<() => string | undefined>(),
  getRevision: vi.fn<() => number>(),
  listeners: new Set<() => void>(),
  koOnly: (ko: string) => ko,
}));

vi.mock("@/platform/education-client", () => ({ fetchMyEducationClasses: mocks.fetchClasses, shareEducationConversation: mocks.share }));
vi.mock("@/domains/auth/public/session/auth-session-state", () => ({
  getAuthUserId: mocks.getUserId, getAuthSessionRevision: mocks.getRevision, listeners: mocks.listeners,
}));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => mocks.koOnly }));

function props() { return { messages: SELECTED_CONVERSATION_MESSAGES, onClose: vi.fn(), onShared: vi.fn() }; }

async function selectClassAndConsent() {
  await screen.findByRole("option", { name: "교육 기관 · 이야기 반" });
  fireEvent.change(screen.getByRole("combobox", { name: /받을 반/u }), { target: { value: "class-one" } });
  fireEvent.click(screen.getByRole("checkbox"));
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.listeners.clear();
  mocks.getUserId.mockReturnValue("student-one");
  mocks.getRevision.mockReturnValue(1);
  mocks.fetchClasses.mockResolvedValue({ items: [{ class: classroom(), institutionName: "교육 기관", role: "student" }] });
  mocks.share.mockResolvedValue({ conversation: CONVERSATION_DETAIL });
});
afterEach(cleanup);

describe("학생이 선택한 대화 사본 공유", () => {
  it("사본을 미리 보여주고 반 선택과 명시적 동의 후에만 제출한다", async () => {
    const callbacks = props();
    render(<EducationConversationShareDialog {...callbacks} />);
    expect(screen.getByText("선택한 질문만 공유해요.")).toBeTruthy();
    expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(false);
    expect(mocks.share).not.toHaveBeenCalled();
    await selectClassAndConsent();
    fireEvent.click(screen.getByRole("button", { name: "선택한 대화 공유" }));
    await waitFor(() => expect(callbacks.onShared).toHaveBeenCalledOnce());
    const call = mocks.share.mock.calls[0];
    expect(call?.[0]).toBe("class-one");
    expect(call?.[1]).toMatchObject({ consent: true, consentVersion: 1, messages: SELECTED_CONVERSATION_MESSAGES });
    expect(call?.[1].requestId).toMatch(/^[0-9a-f-]{36}$/u);
    expect(call?.[1].messages).not.toBe(SELECTED_CONVERSATION_MESSAGES);
  });

  it("교사·중단된 반은 선택지에 노출하지 않는다", async () => {
    mocks.fetchClasses.mockResolvedValue({ items: [
      { class: classroom(), institutionName: "교육 기관", role: "student" },
      { class: { ...classroom("teacher-class"), name: "교사 전용 반" }, institutionName: "교육 기관", role: "instructor" },
      { class: { ...classroom("inactive-class", "archived"), name: "종료된 반" }, institutionName: "교육 기관", role: "student" },
    ] });
    render(<EducationConversationShareDialog {...props()} />);
    await screen.findByRole("option", { name: "교육 기관 · 이야기 반" });
    expect(screen.queryByRole("option", { name: /교사 전용 반|종료된 반/u })).toBeNull();
  });

  it("반·제목·선택 대화가 달라지면 동의를 다시 받아야 한다", async () => {
    mocks.fetchClasses.mockResolvedValue({ items: [
      { class: classroom(), institutionName: "교육 기관", role: "student" },
      { class: classroom("class-two"), institutionName: "교육 기관", role: "student" },
    ] });
    const callbacks = props();
    const view = render(<EducationConversationShareDialog {...callbacks} />);
    await selectClassAndConsent();
    fireEvent.change(screen.getByRole("textbox", { name: "공유 제목" }), { target: { value: "새로운 공유 제목" } });
    expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(false);
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.change(screen.getByRole("combobox", { name: /받을 반/u }), { target: { value: "class-two" } });
    expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(false);
    fireEvent.click(screen.getByRole("checkbox"));
    view.rerender(<EducationConversationShareDialog {...callbacks} messages={[{ id: "different", role: "user", speaker: "나", content: "새로 선택한 대화" }]} />);
    expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(false);
    expect(screen.queryByText("선택한 질문만 공유해요.")).toBeNull();
    expect(mocks.share).not.toHaveBeenCalled();
  });

  it("응답을 받지 못한 재시도는 최초 요청 ID·사본을 그대로 확인한다", async () => {
    mocks.share.mockRejectedValueOnce(new Error("일시적인 저장 확인 오류"));
    const callbacks = props();
    render(<EducationConversationShareDialog {...callbacks} />);
    await selectClassAndConsent();
    fireEvent.click(screen.getByRole("button", { name: "선택한 대화 공유" }));
    await screen.findByRole("alert");
    expect(callbacks.onShared).not.toHaveBeenCalled();
    expect((screen.getByRole("textbox", { name: "공유 제목" }) as HTMLInputElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "같은 공유 요청 다시 확인" }));
    await waitFor(() => expect(callbacks.onShared).toHaveBeenCalledOnce());
    expect(mocks.share.mock.calls[1]?.slice(0, 2)).toEqual(mocks.share.mock.calls[0]?.slice(0, 2));
  });

  it("중복 클릭은 하나의 제출만 보내고 취소 뒤 도착한 성공을 반영하지 않는다", async () => {
    const pending = deferred<Awaited<ReturnType<typeof mocks.share>>>();
    mocks.share.mockReturnValue(pending.promise);
    const callbacks = props();
    const view = render(<EducationConversationShareDialog {...callbacks} />);
    await selectClassAndConsent();
    const button = screen.getByRole("button", { name: "선택한 대화 공유" });
    fireEvent.click(button); fireEvent.click(button);
    expect(mocks.share).toHaveBeenCalledOnce();
    const signal = mocks.share.mock.calls[0]?.[2];
    view.unmount();
    expect(signal?.aborted).toBe(true);
    await act(async () => { pending.resolve({ conversation: CONVERSATION_DETAIL }); });
    expect(callbacks.onShared).not.toHaveBeenCalled();
  });

  it("계정 전환 즉시 개인 사본을 숨기고 이전 계정의 늦은 응답을 버린다", async () => {
    const pending = deferred<Awaited<ReturnType<typeof mocks.share>>>();
    mocks.share.mockReturnValue(pending.promise);
    const callbacks = props();
    render(<EducationConversationShareDialog {...callbacks} />);
    await selectClassAndConsent();
    fireEvent.click(screen.getByRole("button", { name: "선택한 대화 공유" }));
    act(() => {
      mocks.getUserId.mockReturnValue("student-two"); mocks.getRevision.mockReturnValue(2);
      for (const listener of mocks.listeners) listener();
    });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(callbacks.onClose).toHaveBeenCalled();
    await act(async () => { pending.resolve({ conversation: CONVERSATION_DETAIL }); });
    expect(callbacks.onShared).not.toHaveBeenCalled();
  });

  it("부모 선택 권한이 바뀐 경우 대화 응답과 제출을 거절한다", async () => {
    const pending = deferred<Awaited<ReturnType<typeof mocks.share>>>();
    mocks.share.mockReturnValue(pending.promise);
    const canAccess = vi.fn(() => true);
    const callbacks = props();
    render(<EducationConversationShareDialog {...callbacks} canAccess={canAccess} />);
    await selectClassAndConsent();
    fireEvent.click(screen.getByRole("button", { name: "선택한 대화 공유" }));
    canAccess.mockReturnValue(false);
    await act(async () => { pending.resolve({ conversation: CONVERSATION_DETAIL }); });
    expect(callbacks.onShared).not.toHaveBeenCalled();
    expect(screen.queryByText(/선택한 대화 사본을 제출했어요/u)).toBeNull();
  });

  it("50개·24,000자 상한을 넘으면 원문을 자르거나 제출하지 않는다", async () => {
    const callbacks = props();
    const messages = Array.from({ length: 51 }, (_, index) => ({ id: `m-${index}`, role: "user" as const, speaker: "나", content: "고른 원문" }));
    const view = render(<EducationConversationShareDialog {...callbacks} messages={messages} />);
    await selectClassAndConsent();
    expect(screen.getByRole("alert").textContent).toContain("50개 이하");
    expect((screen.getByRole("button", { name: "선택한 대화 공유" }) as HTMLButtonElement).disabled).toBe(true);
    view.rerender(<EducationConversationShareDialog {...callbacks} messages={Array.from({ length: 7 }, (_, index) => ({ id: `long-${index}`, role: "user" as const, speaker: "나", content: "가".repeat(4_000) }))} />);
    expect(screen.getByRole("alert").textContent).toContain("24,000자");
    expect(mocks.share).not.toHaveBeenCalled();
  });
});
