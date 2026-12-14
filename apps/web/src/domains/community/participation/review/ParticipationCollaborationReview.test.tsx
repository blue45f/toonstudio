// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { COMMUNITY_PARTICIPATION_PRIVACY_VERSION } from "@toonstudio/contracts/community-participation";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import {
  ParticipationCollaborationReview,
  type ParticipationCollaborationReviewProps,
  type ParticipationReviewPageRequest,
  type ParticipationReviewPageResult,
} from "./ParticipationCollaborationReview";

const mocks = vi.hoisted(() => ({
  read: vi.fn<(request: ParticipationReviewPageRequest) => Promise<ParticipationReviewPageResult>>(),
}));

type ReviewAccess = Pick<ParticipationCollaborationReviewProps, "currentUserId" | "verifiedAdministratorId">;
const originalLanguage = useI18n.getState().lang;
function verifiedAccess(uid = "admin-1"): ReviewAccess {
  return { currentUserId: uid, verifiedAdministratorId: uid };
}
function loaded(data: unknown): ParticipationReviewPageResult {
  return { kind: "loaded", data };
}
function row(index: number, answers: Record<string, unknown> = {}) {
  return { receiptId: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
    createdAt: "2026-12-14T01:00:00.000Z", expiresAt: "2027-06-12T01:00:00.000Z",
    payload: { role: "creator", ageGroup: "18-29", answers,
      consent: { storage: true, contact: false, version: COMMUNITY_PARTICIPATION_PRIVACY_VERSION } } };
}
function deferredRead() {
  let resolve: (value: ParticipationReviewPageResult) => void = () => { throw new Error("조회 대기 준비가 끝나지 않았어요."); };
  const promise = new Promise<ParticipationReviewPageResult>((complete) => { resolve = complete; });
  return { promise, resolve };
}
async function renderPanel(access: ReviewAccess = verifiedAccess()) {
  let view: ReturnType<typeof render> | undefined;
  await act(async () => { view = render(<ParticipationCollaborationReview {...access} loadPage={mocks.read} />); });
  if (!view) throw new Error("관리자 의견 화면을 준비하지 못했어요.");
  return view;
}
async function openPanel(expectedRequests = 1) {
  const summary = screen.getByRole("heading", { name: "제작팀 협업 의견" }).closest("summary");
  if (!summary) throw new Error("의견을 펼치는 컨트롤이 없어요.");
  fireEvent.click(summary);
  await waitFor(() => expect(mocks.read).toHaveBeenCalledTimes(expectedRequests));
}

beforeEach(() => {
  mocks.read.mockReset();
  useI18n.setState({ lang: "ko" });
});
afterEach(() => {
  cleanup();
  useI18n.setState({ lang: originalLanguage });
});

describe("관리자 제작팀 협업 의견 화면", () => {
  it("기본 접힘 상태에서는 읽지 않고 펼친 뒤 확인된 5문항과 페이지 범위를 보여준다", async () => {
    const pending = deferredRead();
    mocks.read.mockReturnValueOnce(pending.promise);
    await renderPanel();
    expect(mocks.read).not.toHaveBeenCalled();
    await openPanel();
    expect(screen.getByRole("status").textContent).toContain("불러오는 중");
    expect(mocks.read).toHaveBeenCalledWith({ actorId: "admin-1", limit: 100, before: null, signal: expect.any(AbortSignal) });
    const input = row(1, { teamSize: "4-6", collaborationTools: ["chat", "shared-drive"], collaborationPain: "approval-delay",
      handoffWait: "one-two-days", collaborationIntent: "maybe", feedback: "선택되지 않은 자유 본문" });
    await act(async () => pending.resolve(loaded({ items: [{ ...input, payload: { ...input.payload,
      consent: { ...input.payload.consent, contact: true }, contact: { email: "private@example.test", workDescription: "비공개 작품 원문" } } }, row(2)] })));
    const card = await screen.findByRole("article", { name: "응답 1" });
    expect(within(card).getByText("4–6명")).toBeTruthy();
    expect(within(card).getByText("메신저·채팅 · 공유 폴더·드라이브")).toBeTruthy();
    expect(within(card).getByText("검수·승인 기다리기")).toBeTruthy();
    expect(within(card).getByText("24시간 이상, 3일 미만")).toBeTruthy();
    expect(within(card).getByText("팀과 상의한 뒤 결정")).toBeTruthy();
    expect(screen.getByText("현재 페이지 응답 2건 중 협업 문항 응답 1건 · 조건에 맞는 응답 1건")).toBeTruthy();
    expect(screen.getByText(/페이지당 최대 100건/)).toBeTruthy();
    expect(screen.getByText(/같은 사람이나 팀의 중복 응답/)).toBeTruthy();
    expect(screen.getByText(/응답 건수이며, 서로 다른 팀의 수나 전체 응답 수/)).toBeTruthy();
    for (const hidden of ["private@example.test", "선택되지 않은 자유 본문", "비공개 작품 원문", input.receiptId]) {
      expect(screen.getByTestId("admin-team-collaboration-feedback").textContent).not.toContain(hidden);
    }
  });

  it.each([
    { state: "guest", access: { currentUserId: undefined, verifiedAdministratorId: null } },
    { state: "forbidden", access: { currentUserId: "member-1", verifiedAdministratorId: null } },
    { state: "loading", access: { currentUserId: "admin-1", verifiedAdministratorId: null } },
  ])("관리자 확인 전에는 응답을 요청하거나 표시하지 않는다: $state", async ({ access }) => {
    await renderPanel(access);
    expect(screen.queryByTestId("admin-team-collaboration-feedback")).toBeNull();
    expect(mocks.read).not.toHaveBeenCalled();
  });

  it("확인된 관리자와 현재 계정이 다르면 이전 권한으로 조회하지 않는다", async () => {
    await renderPanel({ currentUserId: "different-user", verifiedAdministratorId: "admin-1" });
    expect(screen.queryByTestId("admin-team-collaboration-feedback")).toBeNull();
    expect(mocks.read).not.toHaveBeenCalled();
  });

  it("빈 답변과 기존 공개 설문을 협업 응답으로 채우지 않고 현재 범위의 비어 있음으로 표시한다", async () => {
    mocks.read.mockResolvedValue(loaded({ items: [row(1), row(2, { need: "useful", seasonIntent: "yes" })] }));
    await renderPanel();
    await openPanel();
    expect(await screen.findByText(/현재 불러온 범위에는 협업 문항에 답한 작가 응답이 없어요/)).toBeTruthy();
    expect(screen.getByText("현재 페이지 응답 2건 중 협업 문항 응답 0건 · 조건에 맞는 응답 0건")).toBeTruthy();
    expect(screen.queryByRole("article")).toBeNull();
  });

  it("제작 인원과 사용 의사를 현재 페이지에서 조합하고 미응답을 별도로 찾는다", async () => {
    mocks.read.mockResolvedValue(loaded({ items: [row(1, { teamSize: "2-3", collaborationIntent: "yes" }),
      row(2, { teamSize: "2-3", collaborationIntent: "no" }), row(3, { collaborationPain: "none" })] }));
    await renderPanel();
    await openPanel();
    await screen.findByRole("article", { name: "응답 3" });
    fireEvent.change(screen.getByRole("combobox", { name: "제작 인원 필터" }), { target: { value: "2-3" } });
    fireEvent.change(screen.getByRole("combobox", { name: "2주 내 사용 의사 필터" }), { target: { value: "yes" } });
    expect(screen.getAllByRole("article")).toHaveLength(1);
    expect(within(screen.getByRole("article")).getByText("실제 회차에 사용해 보고 싶음")).toBeTruthy();
    fireEvent.change(screen.getByRole("combobox", { name: "제작 인원 필터" }), { target: { value: "unanswered" } });
    expect(screen.getByText(/이 페이지에는 선택한 조건에 맞는 응답이 없어요/)).toBeTruthy();
    fireEvent.change(screen.getByRole("combobox", { name: "2주 내 사용 의사 필터" }), { target: { value: "unanswered" } });
    expect(within(screen.getByRole("article")).getByText("현재 큰 어려움 없음")).toBeTruthy();
    expect(mocks.read).toHaveBeenCalledTimes(1);
  });

  it("100건의 전체 응답 커서로 이전 페이지를 읽고 앞 페이지로 돌아간다", async () => {
    const first = { items: Array.from({ length: 100 }, (_, index) => row(index + 1, index === 0 ? { teamSize: "solo" } : {})) };
    const second = { items: [row(101, { teamSize: "7-10" })] };
    mocks.read.mockResolvedValueOnce(loaded(first)).mockResolvedValueOnce(loaded(second)).mockResolvedValueOnce(loaded(first));
    await renderPanel();
    await openPanel();
    await screen.findByText("현재 페이지 응답 100건 중 협업 문항 응답 1건 · 조건에 맞는 응답 1건");
    fireEvent.click(screen.getByRole("button", { name: "이전 응답 더 보기" }));
    await screen.findByText("현재 페이지 응답 1건 중 협업 문항 응답 1건 · 조건에 맞는 응답 1건");
    expect(mocks.read.mock.calls[1]?.[0]).toMatchObject({ actorId: "admin-1", limit: 100, before: row(100).receiptId });
    expect(screen.getByText(/2번째 페이지/)).toBeTruthy();
    expect(within(screen.getByRole("article")).getByText("7–10명")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "앞 페이지" }));
    await screen.findByText("현재 페이지 응답 100건 중 협업 문항 응답 1건 · 조건에 맞는 응답 1건");
    expect(mocks.read.mock.calls[2]?.[0]).toMatchObject({ actorId: "admin-1", limit: 100, before: null });
  });

  it("관리자 transport가 권한 거부를 확인하면 이전 기록을 지우고 다시 확인할 수 있다", async () => {
    mocks.read.mockResolvedValueOnce(loaded({ items: [row(1, { teamSize: "solo" })] }))
      .mockResolvedValueOnce({ kind: "forbidden" })
      .mockResolvedValueOnce(loaded({ items: [] }));
    await renderPanel();
    await openPanel();
    await screen.findByRole("article");
    fireEvent.click(screen.getByRole("button", { name: "최신 응답 새로고침" }));
    expect((await screen.findByRole("alert")).textContent).toContain("관리자 권한을 확인하지 못했어요");
    expect(screen.queryByRole("article")).toBeNull();
    expect(screen.queryByText(/현재 페이지 응답/)).toBeNull();
    expect(screen.queryByText(/현재 불러온 범위에는/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "권한 다시 확인" }));
    expect(await screen.findByText(/현재 불러온 범위에는/)).toBeTruthy();
  });

  it("네트워크 실패와 잘못된 API 응답을 0건 성공으로 표시하지 않고 재시도한다", async () => {
    mocks.read.mockRejectedValueOnce(new Error("private@example.test"))
      .mockResolvedValueOnce(loaded({ items: [row(1, { teamSize: "invalid" })] }))
      .mockResolvedValueOnce(loaded({ items: [] }));
    await renderPanel();
    await openPanel();
    expect((await screen.findByRole("alert")).textContent).toContain("의견을 불러오지 못했어요");
    expect(screen.queryByText(/현재 페이지 응답/)).toBeNull();
    expect(screen.getByTestId("admin-team-collaboration-feedback").textContent).not.toContain("private@example.test");
    fireEvent.click(screen.getByRole("button", { name: "다시 불러오기" }));
    await waitFor(() => expect(mocks.read).toHaveBeenCalledTimes(2));
    expect((await screen.findByRole("alert")).textContent).toContain("의견을 불러오지 못했어요");
    expect(screen.queryByText(/현재 불러온 범위에는/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "다시 불러오기" }));
    expect(await screen.findByText(/현재 불러온 범위에는/)).toBeTruthy();
  });

  it("계정 전환 때 진행 중인 조회를 취소하고 이전 계정의 늦은 응답을 버린다", async () => {
    const pending = deferredRead();
    mocks.read.mockReturnValueOnce(pending.promise).mockResolvedValueOnce(loaded({ items: [row(2, { teamSize: "solo" })] }));
    const view = await renderPanel();
    await openPanel();
    const previousSignal = mocks.read.mock.calls[0]?.[0].signal;
    view.rerender(<ParticipationCollaborationReview {...verifiedAccess("admin-2")} loadPage={mocks.read} />);
    await waitFor(() => expect(previousSignal?.aborted).toBe(true));
    await act(async () => pending.resolve(loaded({ items: [row(1, { teamSize: "11-plus" })] })));
    expect(screen.queryByRole("article")).toBeNull();
    expect(mocks.read).toHaveBeenCalledTimes(1);
    await openPanel(2);
    const card = await screen.findByRole("article");
    expect(within(card).getByText("혼자 제작")).toBeTruthy();
    expect(within(card).queryByText("11명 이상")).toBeNull();
    expect(mocks.read.mock.calls[1]?.[0].actorId).toBe("admin-2");
    view.rerender(<ParticipationCollaborationReview currentUserId="admin-2" verifiedAdministratorId={null} loadPage={mocks.read} />);
    expect(screen.queryByTestId("admin-team-collaboration-feedback")).toBeNull();
  });

  it("영어로 전환하면 제목·필터·선택값이 바뀌고 같은 자료를 다시 요청하지 않는다", async () => {
    mocks.read.mockResolvedValue(loaded({ items: [row(1, { teamSize: "2-3", collaborationPain: "approval-delay", collaborationIntent: "yes" })] }));
    await renderPanel();
    await openPanel();
    await screen.findByRole("article");
    await act(async () => useI18n.setState({ lang: "en" }));
    expect(screen.getByRole("region", { name: "Production collaboration feedback" })).toBeTruthy();
    expect(screen.getByRole("combobox", { name: "Filter by reported creator count" })).toBeTruthy();
    const card = screen.getByRole("article", { name: "Reply 1" });
    expect(within(card).getByText("2–3 people")).toBeTruthy();
    expect(within(card).getByText("Waiting for review or approval")).toBeTruthy();
    expect(within(card).getByText("Would like to use it for a real episode")).toBeTruthy();
    expect(mocks.read).toHaveBeenCalledTimes(1);
  });
});
