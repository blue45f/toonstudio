// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { COMMUNITY_PARTICIPATION_PRIVACY_VERSION } from "@toonstudio/contracts/community-participation";

import { AppApiError } from "@/platform/api";
import { useI18n } from "@/shared/lib/i18n";

import { TeamCollaborationFeedback } from "./TeamCollaborationFeedback";
import { getParticipationStatus, submitParticipation, withdrawParticipation } from "./participation-api";
import { readParticipationReceipts } from "./participation-receipts";

vi.mock("./participation-api", () => ({ getParticipationStatus: vi.fn(), submitParticipation: vi.fn(), withdrawParticipation: vi.fn() }));

const initialLanguage = useI18n.getState().lang;
beforeEach(() => {
  sessionStorage.clear(); useI18n.setState({ lang: "ko" });
  vi.mocked(getParticipationStatus).mockResolvedValue({ available: true, privacyVersion: COMMUNITY_PARTICIPATION_PRIVACY_VERSION, retentionDays: 180 });
  vi.mocked(submitParticipation).mockImplementation(async (input) => ({ accepted: true, receiptId: input.submissionId }));
  vi.mocked(withdrawParticipation).mockImplementation(async (input) => ({ withdrawn: true, receiptId: input.submissionId }));
});
afterEach(() => {
  cleanup(); sessionStorage.clear(); vi.restoreAllMocks(); vi.resetAllMocks(); useI18n.setState({ lang: initialLanguage });
});

async function showForm() {
  render(<MemoryRouter><TeamCollaborationFeedback /></MemoryRouter>);
  await screen.findByText("서버 접수를 이용할 수 있어요");
}
function selectTeam() {
  fireEvent.change(screen.getByLabelText("지금 함께 제작하는 인원은 몇 명인가요?"), { target: { value: "2-3" } });
  fireEvent.click(screen.getByRole("checkbox", { name: "메신저·채팅" }));
  fireEvent.change(screen.getByLabelText("협업에서 가장 자주 막히는 부분은 어디인가요?"), { target: { value: "version-confusion" } });
}
function openReview() { fireEvent.click(screen.getByRole("button", { name: "답변 확인" })); }
function consentAndSend() {
  fireEvent.click(screen.getByRole("checkbox", { name: /위 항목의 수집·보관에 동의/ }));
  fireEvent.click(screen.getByRole("button", { name: "동의하고 보내기" }));
}

describe("제작 설정 안의 선택형 팀 수요 확인", () => {
  it("질문은 비어 있고 선택·검토만으로 전송하지 않으며 뒤로 가면 답변을 보존한다", async () => {
    await showForm();
    expect(screen.getAllByRole("combobox").every((element) => element instanceof HTMLSelectElement && element.value === "")).toBe(true);
    expect(screen.queryByRole("textbox", { name: "이메일", exact: true })).toBeNull();
    expect(submitParticipation).not.toHaveBeenCalled();
    selectTeam();
    fireEvent.click(screen.getByRole("checkbox", { name: "아직 주고받지 않아요" }));
    const chat = screen.getByRole("checkbox", { name: "메신저·채팅" });
    expect(chat instanceof HTMLInputElement && chat.checked).toBe(false);
    fireEvent.click(chat);
    const none = screen.getByRole("checkbox", { name: "아직 주고받지 않아요" });
    expect(none instanceof HTMLInputElement && none.checked).toBe(false);
    openReview();
    expect(screen.getByText("2–3명")).toBeTruthy();
    expect(screen.getByText("최신본·승인본 찾기")).toBeTruthy();
    expect(screen.getAllByText("건너뜀")).toHaveLength(2);
    expect(submitParticipation).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "답변 수정" }));
    expect(screen.getByLabelText("지금 함께 제작하는 인원은 몇 명인가요?")).toHaveProperty("value", "2-3");
    expect(screen.queryByText("다음 시즌의 계획을 독자에게 제안해 보고 싶나요?")).toBeNull();
  });

  it("최종 동의가 있어야 선택한 팀 답변만 보내고 서버 응답 전에는 접수 완료를 표시하지 않는다", async () => {
    const confirmation: { resolve?: () => void } = {};
    vi.mocked(submitParticipation).mockImplementationOnce((input) => new Promise((resolve) => {
      confirmation.resolve = () => resolve({ accepted: true, receiptId: input.submissionId });
    }));
    await showForm(); selectTeam(); openReview();
    fireEvent.click(screen.getByRole("button", { name: "동의하고 보내기" }));
    expect(await screen.findByRole("alert")).toHaveProperty("textContent", "내용을 보내려면 수집·보관 동의가 필요해요.");
    expect(submitParticipation).not.toHaveBeenCalled();
    consentAndSend();
    expect(await screen.findByRole("button", { name: "서버 확인 중…" })).toHaveProperty("disabled", true);
    expect(screen.queryByRole("heading", { name: "팀 협업 의견이 접수됐어요" })).toBeNull();
    const input = vi.mocked(submitParticipation).mock.calls.at(0)?.[0];
    expect(input).toMatchObject({ role: "creator", ageGroup: "undisclosed", consent: { storage: true, contact: false },
      answers: { teamSize: "2-3", collaborationTools: ["chat"], collaborationPain: "version-confusion" } });
    expect(input).not.toHaveProperty("contact");
    expect(input?.answers).not.toHaveProperty("handoffWait");
    expect(input).not.toHaveProperty("projectId");
    expect(readParticipationReceipts().receipts.at(0)?.status).toBe("pending");
    await act(async () => { confirmation.resolve?.(); });
    await screen.findByRole("heading", { name: "팀 협업 의견이 접수됐어요" });
    expect(readParticipationReceipts().receipts.at(0)?.status).toBe("accepted");
    expect(JSON.stringify(readParticipationReceipts())).not.toContain("version-confusion");
  });

  it("응답 유실 후 답변을 잠그고 같은 접수 번호와 내용으로 재시도한다", async () => {
    vi.mocked(submitParticipation).mockRejectedValueOnce(new AppApiError("응답 유실", { kind: "timeout" }));
    await showForm(); selectTeam(); openReview(); consentAndSend();
    const retry = await screen.findByRole("button", { name: "같은 내용으로 재시도" });
    expect(screen.queryByRole("heading", { name: "팀 협업 의견이 접수됐어요" })).toBeNull();
    expect(screen.getByRole("button", { name: "답변 수정" })).toHaveProperty("disabled", true);
    fireEvent.click(retry);
    await screen.findByRole("heading", { name: "팀 협업 의견이 접수됐어요" });
    expect(submitParticipation).toHaveBeenCalledTimes(2);
    expect(vi.mocked(submitParticipation).mock.calls.at(1)?.[0]).toBe(vi.mocked(submitParticipation).mock.calls.at(0)?.[0]);
    expect(readParticipationReceipts().receipts).toHaveLength(1);
  });

  it("접수 충돌 뒤에는 답변을 보존하고 새 동의를 받아 새 번호로 접수한다", async () => {
    vi.mocked(submitParticipation).mockRejectedValueOnce(new AppApiError("번호 충돌", { kind: "conflict", status: 409, code: "participation_conflict" }));
    await showForm(); selectTeam(); openReview(); consentAndSend();
    fireEvent.click(await screen.findByRole("button", { name: "답변을 유지하고 새 번호로 작성" }));
    expect(screen.getByLabelText("지금 함께 제작하는 인원은 몇 명인가요?")).toHaveProperty("value", "2-3");
    openReview();
    expect(screen.getByRole("checkbox", { name: /위 항목의 수집·보관에 동의/ })).toHaveProperty("checked", false);
    consentAndSend();
    await screen.findByRole("heading", { name: "팀 협업 의견이 접수됐어요" });
    expect(vi.mocked(submitParticipation).mock.calls.at(1)?.[0].submissionId).not.toBe(vi.mocked(submitParticipation).mock.calls.at(0)?.[0].submissionId);
    expect(readParticipationReceipts().receipts).toHaveLength(2);
  });

  it("연령과 별도 연락 동의가 있어야 이메일을 받으며 팀 정보나 개인정보를 미리 채우지 않는다", async () => {
    await showForm(); openReview();
    expect(screen.queryByLabelText("이메일")).toBeNull();
    fireEvent.change(screen.getByLabelText("연령대"), { target: { value: "18-29" } });
    expect(screen.queryByLabelText("이메일")).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: /연락 정보를 별도로 제공/ }));
    expect(screen.getByLabelText("이메일")).toHaveProperty("value", "");
    expect(screen.queryByLabelText("필명 (선택)")).toBeNull();
    expect(screen.queryByLabelText("포트폴리오 HTTPS 주소 (선택)")).toBeNull();
    fireEvent.change(screen.getByLabelText("이메일"), { target: { value: "team@example.test" } });
    fireEvent.change(screen.getByLabelText("연령대"), { target: { value: "under14" } });
    expect(screen.queryByLabelText("이메일")).toBeNull();
    consentAndSend();
    await screen.findByRole("heading", { name: "팀 협업 의견이 접수됐어요" });
    expect(vi.mocked(submitParticipation).mock.calls.at(0)?.[0]).not.toHaveProperty("contact");
  });

  it("서버 상태 오류에서는 전송을 막고 다시 확인한 뒤 계속한다", async () => {
    vi.mocked(getParticipationStatus).mockRejectedValueOnce(new Error("unavailable"));
    render(<MemoryRouter><TeamCollaborationFeedback /></MemoryRouter>);
    await screen.findByRole("button", { name: "서버 상태 다시 확인" });
    selectTeam(); openReview();
    expect(screen.getByRole("button", { name: "동의하고 보내기" })).toHaveProperty("disabled", true);
    expect(submitParticipation).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "서버 상태 다시 확인" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "동의하고 보내기" })).toHaveProperty("disabled", false));
  });

  it("화면을 새로 열면 초안은 사라지고 기존 철회증만 남는다", async () => {
    await showForm(); selectTeam();
    cleanup(); await showForm();
    expect(screen.getByLabelText("지금 함께 제작하는 인원은 몇 명인가요?")).toHaveProperty("value", "");
    expect(submitParticipation).not.toHaveBeenCalled();
    openReview(); consentAndSend();
    await screen.findByRole("heading", { name: "팀 협업 의견이 접수됐어요" });
    cleanup(); await showForm();
    expect(screen.getByText("서버 접수 확인")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "팀 협업 의견이 접수됐어요" })).toBeNull();
    expect(readParticipationReceipts().receipts).toHaveLength(1);
  });

  it("영어에서도 질문과 검토·전송 동작을 번역한다", async () => {
    useI18n.setState({ lang: "en" });
    render(<MemoryRouter><TeamCollaborationFeedback /></MemoryRouter>);
    await screen.findByText("The submission service is available");
    expect(screen.getByLabelText("How many people currently create together?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Review answers" }));
    expect(screen.getByRole("heading", { name: "Review your team collaboration answers" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Agree and send" })).toBeTruthy();
  });
});
