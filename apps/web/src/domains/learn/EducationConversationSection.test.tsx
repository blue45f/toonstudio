// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { EducationConversationSection } from "./EducationConversationSection";
import { CONVERSATION_DETAIL, CONVERSATION_SUMMARY, deferred } from "./education-conversation.test-fixtures";

const mocks = vi.hoisted(() => ({
  list: vi.fn<typeof import("@/platform/education-client").fetchEducationConversations>(),
  get: vi.fn<typeof import("@/platform/education-client").fetchEducationConversation>(),
  review: vi.fn<typeof import("@/platform/education-client").reviewEducationConversation>(),
  revoke: vi.fn<typeof import("@/platform/education-client").revokeEducationConversation>(),
  getUserId: vi.fn<() => string | undefined>(),
  getRevision: vi.fn<() => number>(),
  listeners: new Set<() => void>(),
  koOnly: (ko: string) => ko,
}));

vi.mock("@/platform/education-client", () => ({
  fetchEducationConversations: mocks.list, fetchEducationConversation: mocks.get,
  reviewEducationConversation: mocks.review, revokeEducationConversation: mocks.revoke,
}));
vi.mock("@/domains/auth/public/session/auth-session-state", () => ({
  getAuthUserId: mocks.getUserId, getAuthSessionRevision: mocks.getRevision, listeners: mocks.listeners,
}));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => mocks.koOnly }));

async function openSection() {
  fireEvent.click(screen.getByRole("button", { name: "선택한 대화 검토·철회" }));
  await screen.findByText(CONVERSATION_SUMMARY.title);
}

async function openSubmittedCopy() {
  await openSection();
  fireEvent.click(screen.getByRole("button", { name: "대화 사본 열기" }));
  await screen.findByText("선택한 질문만 공유해요.");
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.listeners.clear();
  mocks.getUserId.mockReturnValue("teacher-one");
  mocks.getRevision.mockReturnValue(1);
  mocks.list.mockResolvedValue({ role: "instructor", items: [CONVERSATION_SUMMARY], nextCursor: null });
  mocks.get.mockResolvedValue({ conversation: CONVERSATION_DETAIL });
  mocks.review.mockResolvedValue({ conversation: { ...CONVERSATION_DETAIL, status: "approved", revision: 2 } });
  mocks.revoke.mockResolvedValue({ conversation: { ...CONVERSATION_SUMMARY, title: "철회한 대화", status: "revoked", revision: 2,
    messageCount: 0, revokedAt: "2026-12-10T02:00:00.000Z" } });
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("교실 공유 대화 검토와 철회", () => {
  it("같은 제목을 제출한 학생 두 명을 목록 버튼의 설명과 상세 화면에서 구분한다", async () => {
    const other = { ...CONVERSATION_SUMMARY, id: "114c32b1-66cb-4375-921f-28e7d184d89e", studentId: "student-two" };
    mocks.list.mockResolvedValue({ role: "instructor", items: [CONVERSATION_SUMMARY, other], nextCursor: null });
    mocks.get.mockResolvedValue({ conversation: { ...CONVERSATION_DETAIL, ...other } });
    render(<EducationConversationSection classId="class-one" />);
    fireEvent.click(screen.getByRole("button", { name: "선택한 대화 검토·철회" }));
    const openSecond = await screen.findByRole("button", { name: "대화 사본 열기", description: "제출 학생: student-two" });
    expect(screen.getAllByText(CONVERSATION_SUMMARY.title)).toHaveLength(2);
    fireEvent.click(openSecond);
    const detail = await screen.findByRole("region", { name: "공유 대화 상세" });
    expect(detail.textContent).toContain("제출 학생: student-two");
    expect(mocks.get).toHaveBeenCalledWith("class-one", other.id, expect.any(AbortSignal));
  });

  it("다음 페이지에서 학생 권한으로 바뀌면 교사 전용 목록을 비운 뒤 처음부터 조회한다", async () => {
    const first = deferred<Awaited<ReturnType<typeof mocks.list>>>();
    mocks.list.mockResolvedValueOnce({ role: "instructor", items: [CONVERSATION_SUMMARY], nextCursor: "more" })
      .mockResolvedValueOnce({ role: "student", items: [], nextCursor: null })
      .mockReturnValueOnce(first.promise);
    render(<EducationConversationSection classId="class-one" />);
    await openSection();
    fireEvent.click(screen.getByRole("button", { name: "이전 공유 더 보기" }));
    await waitFor(() => expect(mocks.list).toHaveBeenCalledTimes(3));
    expect(mocks.list).toHaveBeenLastCalledWith("class-one", undefined, expect.any(AbortSignal));
    expect(screen.queryByText(CONVERSATION_SUMMARY.title)).toBeNull();
    await act(async () => { first.resolve({ role: "student", items: [{ ...CONVERSATION_SUMMARY, studentId: "teacher-one", title: "내 제출" }], nextCursor: null }); });
    await screen.findByText("내 제출");
    expect(screen.queryByText(/제출 학생:/u)).toBeNull();
    expect(screen.queryByText(CONVERSATION_SUMMARY.title)).toBeNull();
  });

  it("사용자가 공유 영역을 열기 전에는 요청하지 않고 본문은 별도로 다시 읽는다", async () => {
    render(<EducationConversationSection classId="class-one" />);
    expect(mocks.list).not.toHaveBeenCalled();
    await openSection();
    expect(mocks.list).toHaveBeenCalledWith("class-one", undefined, expect.any(AbortSignal));
    expect(mocks.get).not.toHaveBeenCalled();
    expect(screen.queryByText("선택한 질문만 공유해요.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "대화 사본 열기" }));
    await screen.findByText("선택한 질문만 공유해요.");
    expect(mocks.get).toHaveBeenCalledWith("class-one", CONVERSATION_DETAIL.id, expect.any(AbortSignal));
    expect(screen.queryByRole("button", { name: "공유 철회 및 사본 삭제" })).toBeNull();
  });

  it("교사의 승인에 읽은 revision과 작성한 사유를 전송한다", async () => {
    render(<EducationConversationSection classId="class-one" />);
    await openSubmittedCopy();
    fireEvent.change(screen.getByRole("textbox", { name: /검토 사유/u }), { target: { value: "장면 의도가 분명해요." } });
    fireEvent.click(screen.getByRole("button", { name: "사본 검토 승인" }));
    await screen.findByText("검토 결과를 저장했어요.");
    expect(mocks.review).toHaveBeenCalledWith("class-one", CONVERSATION_DETAIL.id,
      { revision: 1, status: "approved", reason: "장면 의도가 분명해요." }, expect.any(AbortSignal));
    expect(screen.queryByText("선택한 질문만 공유해요.")).toBeNull();
  });

  it("반려는 사유가 있어야 제출되고 실제 저장 결과를 보여준다", async () => {
    mocks.review.mockResolvedValue({ conversation: { ...CONVERSATION_DETAIL, status: "rejected", revision: 2, reviewReason: "두 번째 장면을 보완해 주세요." } });
    render(<EducationConversationSection classId="class-one" />);
    await openSubmittedCopy();
    expect((screen.getByRole("button", { name: "사유와 함께 반려" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByRole("textbox", { name: /검토 사유/u }), { target: { value: "두 번째 장면을 보완해 주세요." } });
    fireEvent.click(screen.getByRole("button", { name: "사유와 함께 반려" }));
    await screen.findByText("검토 사유: 두 번째 장면을 보완해 주세요.");
    expect(mocks.review.mock.calls[0]?.[2]).toEqual({ revision: 1, status: "rejected", reason: "두 번째 장면을 보완해 주세요." });
  });

  it("학생은 본인 사본만 철회하고 교사 승인 버튼은 보이지 않는다", async () => {
    mocks.getUserId.mockReturnValue("student-one");
    mocks.list.mockResolvedValue({ role: "student", items: [CONVERSATION_SUMMARY], nextCursor: null });
    render(<EducationConversationSection classId="class-one" />);
    await openSubmittedCopy();
    expect(screen.queryByRole("button", { name: "사본 검토 승인" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "공유 철회 및 사본 삭제" }));
    await screen.findByText("공유를 철회하고 서버의 대화 내용을 삭제했어요.");
    expect(mocks.revoke).toHaveBeenCalledWith("class-one", CONVERSATION_DETAIL.id, expect.any(AbortSignal));
    expect(screen.queryByText("선택한 질문만 공유해요.")).toBeNull();
    expect(screen.queryByRole("button", { name: "대화 사본 열기" })).toBeNull();
  });

  it("저장 실패를 성공으로 표시하지 않고 기존 개인 사본을 화면에서 지운다", async () => {
    mocks.review.mockRejectedValue(new Error("현재 권한으로 검토를 저장할 수 없어요."));
    render(<EducationConversationSection classId="class-one" />);
    await openSubmittedCopy();
    fireEvent.click(screen.getByRole("button", { name: "사본 검토 승인" }));
    await screen.findByRole("alert");
    expect(screen.queryByText("검토 결과를 저장했어요.")).toBeNull();
    expect(screen.queryByText(CONVERSATION_SUMMARY.title)).toBeNull();
    expect(screen.queryByText("선택한 질문만 공유해요.")).toBeNull();
  });

  it("탈퇴나 동의 철회로 다시 읽기가 거절되면 목록과 본문 모두 비운다", async () => {
    mocks.get.mockRejectedValue(new Error("공유 대화를 볼 수 없어요."));
    render(<EducationConversationSection classId="class-one" />);
    await openSection();
    fireEvent.click(screen.getByRole("button", { name: "대화 사본 열기" }));
    await screen.findByRole("alert");
    expect(screen.queryByText(CONVERSATION_SUMMARY.title)).toBeNull();
    expect(screen.queryByText("선택한 질문만 공유해요.")).toBeNull();
  });

  it("반이 바뀌면 늦은 상세 응답을 버리고 새 반에서는 새로 동작한다", async () => {
    const pending = deferred<Awaited<ReturnType<typeof mocks.get>>>();
    mocks.get.mockReturnValue(pending.promise);
    const view = render(<EducationConversationSection classId="class-one" />);
    await openSection();
    fireEvent.click(screen.getByRole("button", { name: "대화 사본 열기" }));
    const signal = mocks.get.mock.calls[0]?.[2];
    view.rerender(<EducationConversationSection classId="class-two" />);
    expect(signal?.aborted).toBe(true);
    expect(screen.queryByText(CONVERSATION_SUMMARY.title)).toBeNull();
    await act(async () => { pending.resolve({ conversation: CONVERSATION_DETAIL }); });
    expect(screen.queryByText("선택한 질문만 공유해요.")).toBeNull();
    mocks.list.mockResolvedValue({ role: "student", items: [], nextCursor: null });
    fireEvent.click(screen.getByRole("button", { name: "선택한 대화 검토·철회" }));
    await waitFor(() => expect(mocks.list).toHaveBeenLastCalledWith("class-two", undefined, expect.any(AbortSignal)));
  });

  it("같은 계정도 인증 세대가 바뀌면 이전 목록과 본문을 즉시 닫는다", async () => {
    render(<EducationConversationSection classId="class-one" />);
    await openSubmittedCopy();
    act(() => { mocks.getRevision.mockReturnValue(2); for (const listener of mocks.listeners) listener(); });
    expect(screen.queryByText("선택한 질문만 공유해요.")).toBeNull();
    expect(screen.queryByText(CONVERSATION_SUMMARY.title)).toBeNull();
    expect(screen.getByRole("button", { name: "선택한 대화 검토·철회" }).getAttribute("aria-expanded")).toBe("false");
  });

  it("숨겨진 화면에서는 사본을 비우고 돌아왔을 때 현재 권한으로 다시 조회한다", async () => {
    render(<EducationConversationSection classId="class-one" />);
    await openSubmittedCopy();
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    fireEvent(document, new Event("visibilitychange"));
    expect(screen.queryByText("선택한 질문만 공유해요.")).toBeNull();
    expect(screen.queryByText(CONVERSATION_SUMMARY.title)).toBeNull();
    mocks.list.mockRejectedValue(new Error("현재 반의 교사만 볼 수 있어요."));
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    fireEvent(document, new Event("visibilitychange"));
    await screen.findByRole("alert");
    expect(mocks.list).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(CONVERSATION_SUMMARY.title)).toBeNull();
  });
});
