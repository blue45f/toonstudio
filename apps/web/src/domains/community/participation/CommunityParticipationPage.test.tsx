// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { COMMUNITY_PARTICIPATION_PRIVACY_VERSION } from "@toonstudio/contracts/community-participation";

import { AppApiError } from "@/platform/api";
import { useI18n } from "@/shared/lib/i18n";
import * as share from "@/shared/lib/share";

import { CommunityParticipationPage } from "./CommunityParticipationPage";
import { getParticipationStatus, submitParticipation, withdrawParticipation } from "./participation-api";
import { readParticipationReceipts } from "./participation-receipts";
import * as receipts from "./participation-receipts";

vi.mock("./participation-api", () => ({ getParticipationStatus: vi.fn(), submitParticipation: vi.fn(), withdrawParticipation: vi.fn() }));

const initialLanguage = useI18n.getState().lang;
beforeEach(() => {
  sessionStorage.clear();
  useI18n.setState({ lang: "ko" });
  vi.mocked(getParticipationStatus).mockResolvedValue({ available: true, privacyVersion: COMMUNITY_PARTICIPATION_PRIVACY_VERSION, retentionDays: 180 });
  vi.mocked(submitParticipation).mockImplementation(async (input) => ({ accepted: true, receiptId: input.submissionId }));
  vi.mocked(withdrawParticipation).mockImplementation(async (input) => ({ withdrawn: true, receiptId: input.submissionId }));
});
afterEach(() => {
  cleanup(); sessionStorage.clear(); vi.restoreAllMocks(); vi.resetAllMocks(); useI18n.setState({ lang: initialLanguage });
});

async function renderPage() {
  render(<MemoryRouter><CommunityParticipationPage /></MemoryRouter>);
  await screen.findByText("서버 접수를 이용할 수 있어요");
}
function openReader() { fireEvent.click(screen.getByRole("button", { name: "독자로 참여하기" })); }
function skipRemaining() {
  for (let index = 0; index < 10; index += 1) {
    const skip = screen.queryByRole("button", { name: "이 질문 건너뛰기" });
    if (!skip) return;
    fireEvent.click(skip);
  }
  throw new Error("설문 마지막 단계에 도달하지 못했어요.");
}
function consentAndSend() {
  fireEvent.click(screen.getByRole("checkbox", { name: /위 항목의 수집·보관에 동의/ }));
  fireEvent.click(screen.getByRole("button", { name: "동의하고 보내기" }));
}

describe("참여 화면의 명시적 입력·접수·철회", () => {
  it("한 항목을 골라도 자동 이동하지 않고 이전·닫기·역할 변경 뒤에 답변을 유지한다", async () => {
    await renderPage(); openReader();
    fireEvent.click(screen.getByRole("radio", { name: "만 18–29세" }));
    expect(screen.getByRole("heading", { name: "어느 연령대에 속하나요?" })).toBeTruthy();
    expect(screen.getByText("1/10 단계")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "다음" }));
    fireEvent.click(screen.getByRole("radio", { name: "꼭 필요해요" }));
    expect(screen.getByText("2/10 단계")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "다음" }));
    fireEvent.click(screen.getByRole("button", { name: "이전" }));
    fireEvent.click(screen.getByRole("button", { name: "닫고 다른 참여 보기" }));
    fireEvent.click(screen.getByRole("button", { name: "작가로 참여하기" }));
    expect(screen.getByText("1/9 단계")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "닫고 다른 참여 보기" }));
    openReader();
    const selected = screen.getByRole("radio", { name: "꼭 필요해요" });
    expect(selected instanceof HTMLInputElement && selected.checked).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "이 질문 건너뛰기" }));
    fireEvent.click(screen.getByRole("button", { name: "이전" }));
    const cleared = screen.getByRole("radio", { name: "꼭 필요해요" });
    expect(cleared instanceof HTMLInputElement && cleared.checked).toBe(false);
    expect(submitParticipation).not.toHaveBeenCalled();
  });

  it("만 14세 미만에게 연락 입력을 열지 않으며 저장 동의 없이 보내지 않는다", async () => {
    await renderPage(); openReader();
    fireEvent.click(screen.getByRole("radio", { name: "만 14세 미만" }));
    fireEvent.click(screen.getByRole("button", { name: "다음" }));
    skipRemaining();
    expect(screen.queryByLabelText("이메일")).toBeNull();
    expect(screen.queryByRole("checkbox", { name: /연락 정보를 별도로 제공/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "동의하고 보내기" }));
    expect(await screen.findByRole("alert")).toHaveProperty("textContent", "내용을 보내려면 수집·보관 동의가 필요해요.");
    expect(submitParticipation).not.toHaveBeenCalled();
    consentAndSend();
    await screen.findByRole("heading", { name: "서버에서 접수를 확인했어요" });
    const input = vi.mocked(submitParticipation).mock.calls.at(0)?.[0];
    expect(input).toMatchObject({ ageGroup: "under14", answers: {}, consent: { storage: true, contact: false } });
    expect(input).not.toHaveProperty("contact");
    expect(readParticipationReceipts().receipts).toHaveLength(1);
  });

  it("503 뒤에는 성공을 표시하지 않고 닫았다가 돌아와도 같은 요청·철회키·내용으로만 재시도한다", async () => {
    vi.mocked(submitParticipation).mockRejectedValueOnce(new AppApiError("일시 중단", { kind: "capability_unavailable", status: 503 }));
    await renderPage(); openReader(); skipRemaining(); consentAndSend();
    await screen.findByRole("button", { name: "같은 내용으로 재시도" });
    expect(screen.queryByRole("heading", { name: "서버에서 접수를 확인했어요" })).toBeNull();
    expect(readParticipationReceipts().receipts).toHaveLength(1);
    expect(readParticipationReceipts().receipts.at(0)?.status).toBe("pending");
    const original = vi.mocked(submitParticipation).mock.calls.at(0)?.[0];
    fireEvent.click(screen.getByRole("button", { name: "닫고 다른 참여 보기" }));
    openReader();
    const consent = screen.getByRole("checkbox", { name: /위 항목의 수집·보관에 동의/ });
    expect(consent.hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "같은 내용으로 재시도" }));
    await screen.findByRole("heading", { name: "서버에서 접수를 확인했어요" });
    expect(vi.mocked(submitParticipation).mock.calls.at(1)?.[0]).toBe(original);
    expect(submitParticipation).toHaveBeenCalledTimes(2);
    expect(readParticipationReceipts().receipts).toHaveLength(1);
    expect(readParticipationReceipts().receipts.at(0)?.status).toBe("accepted");
  });

  it("소식 신청은 연령·별도 연락 동의·이메일 검증을 통과해야 실제로 보낸다", async () => {
    await renderPage();
    fireEvent.click(screen.getByRole("button", { name: "소식만 받기" }));
    expect(screen.queryByLabelText("이메일")).toBeNull();
    fireEvent.change(screen.getByLabelText("연령대"), { target: { value: "18-29" } });
    expect(screen.queryByLabelText("이메일")).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: /연락 정보를 별도로 제공/ }));
    fireEvent.change(screen.getByLabelText("이메일"), { target: { value: "bad-address" } });
    consentAndSend();
    expect(await screen.findByRole("alert")).toHaveProperty("textContent", "연락 동의 후 올바른 이메일을 입력해 주세요.");
    expect(submitParticipation).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("이메일"), { target: { value: "reader@example.test" } });
    fireEvent.click(screen.getByRole("button", { name: "동의하고 보내기" }));
    await screen.findByRole("heading", { name: "서버에서 접수를 확인했어요" });
    expect(vi.mocked(submitParticipation).mock.calls.at(0)?.[0]).toMatchObject({ role: "updates", answers: {}, contact: { email: "reader@example.test" }, consent: { contact: true } });
    expect(JSON.stringify(readParticipationReceipts().receipts)).not.toContain("reader@example.test");
  });

  it("저장소가 차단되면 철회증 다운로드 전에는 POST를 보내지 않는다", async () => {
    await renderPage(); openReader(); skipRemaining();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("blocked", "SecurityError"); });
    const download = vi.spyOn(receipts, "downloadParticipationReceipt").mockReturnValue(true);
    consentAndSend();
    expect(submitParticipation).not.toHaveBeenCalled();
    expect(screen.getByText(/아직 서버에 보내지 않았어요/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "철회증 내려받기" }));
    expect(download).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "같은 내용으로 재시도" }));
    await screen.findByRole("heading", { name: "서버에서 접수를 확인했어요" });
    expect(submitParticipation).toHaveBeenCalledTimes(1);
  });

  it("철회는 별도 확인이 필요하고 실패하면 철회증을 유지하며 서버 확인 후에만 지운다", async () => {
    await renderPage(); openReader(); skipRemaining(); consentAndSend();
    await screen.findByRole("heading", { name: "서버에서 접수를 확인했어요" });
    vi.mocked(withdrawParticipation).mockRejectedValueOnce(new Error("network"));
    fireEvent.click(screen.getByRole("button", { name: "참여 철회" }));
    expect(withdrawParticipation).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "취소" }));
    expect(withdrawParticipation).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "참여 철회" }));
    fireEvent.click(screen.getByRole("button", { name: "확인하고 철회" }));
    await screen.findByRole("button", { name: "철회 다시 요청" });
    expect(readParticipationReceipts().receipts).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "철회 다시 요청" }));
    await screen.findByText("서버가 참여 철회를 확인했어요.");
    expect(readParticipationReceipts().receipts).toHaveLength(0);
    expect(vi.mocked(withdrawParticipation).mock.calls.at(1)?.[0]).toEqual(vi.mocked(withdrawParticipation).mock.calls.at(0)?.[0]);
  });

  it("상태 조회 503에서는 전송을 막고 상태 재확인 뒤에만 보낼 수 있다", async () => {
    vi.mocked(getParticipationStatus).mockRejectedValueOnce(new AppApiError("접수 불가", { kind: "capability_unavailable", status: 503 }));
    render(<MemoryRouter><CommunityParticipationPage /></MemoryRouter>);
    await screen.findByRole("button", { name: "서버 상태 다시 확인" });
    openReader(); skipRemaining();
    expect(screen.getByRole("button", { name: "동의하고 보내기" }).hasAttribute("disabled")).toBe(true);
    expect(submitParticipation).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "서버 상태 다시 확인" }));
    await screen.findByText("서버 접수를 이용할 수 있어요");
    await waitFor(() => expect(screen.getByRole("button", { name: "동의하고 보내기" }).hasAttribute("disabled")).toBe(false));
  });

  it("영어 설정에서 제목·참여 선택·진행 동작을 영어로 제공한다", async () => {
    useI18n.setState({ lang: "en" });
    render(<MemoryRouter><CommunityParticipationPage /></MemoryRouter>);
    await screen.findByText("The submission service is available");
    expect(screen.getByRole("heading", { name: "Tell us about your experience" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Participate as a reader" }));
    expect(screen.getByRole("heading", { name: "What is your age group?" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Skip this question" })).toBeTruthy();
  });

  it("공유 창과 복사에는 공개 참여 주소만 전달하고 작성 중인 연락처를 넣지 않는다", async () => {
    const copy = vi.spyOn(share, "copyShareLink").mockResolvedValue(true);
    await renderPage();
    fireEvent.click(screen.getByRole("button", { name: "소식만 받기" }));
    fireEvent.change(screen.getByLabelText("연령대"), { target: { value: "18-29" } });
    fireEvent.click(screen.getByRole("checkbox", { name: /연락 정보를 별도로 제공/ }));
    fireEvent.change(screen.getByLabelText("이메일"), { target: { value: "private@example.test" } });
    fireEvent.click(screen.getByRole("button", { name: "참여 페이지 공유" }));
    expect(await screen.findByRole("dialog")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /링크 복사/ }));
    await waitFor(() => expect(copy).toHaveBeenCalledTimes(1));
    const payload = copy.mock.calls.at(0)?.[0];
    expect(payload?.url).toBe("https://www.toonstudio.cloud/community/participate");
    expect(JSON.stringify(payload)).not.toContain("private@example.test");
    expect(JSON.stringify(payload)).not.toContain("withdrawalToken");
    expect(submitParticipation).not.toHaveBeenCalled();
  });
});
