// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { COMMUNITY_PARTICIPATION_PRIVACY_VERSION, CommunityParticipationSchema, CommunityParticipationWithdrawalSchema, type CommunityParticipationInput } from "@toonstudio/contracts/community-participation";

import { useI18n } from "@/shared/lib/i18n";

import { CommunityParticipationPage } from "./CommunityParticipationPage";
import { readParticipationReceipts } from "./participation-receipts";

const originalLanguage = useI18n.getState().lang;
const json = (value: unknown) => new Response(JSON.stringify(value), { headers: { "Content-Type": "application/json" } });

afterEach(() => {
  cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); sessionStorage.clear(); useI18n.setState({ lang: originalLanguage });
});

describe("참여 전송의 응답 유실 복구", () => {
  it("서버 저장 직후 실제 HTTP 타임아웃을 거쳐 새로 연 화면에서도 개인정보 없이 철회한다", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    useI18n.setState({ lang: "ko" }); sessionStorage.clear();
    const server: { saved: CommunityParticipationInput | null; writes: number; withdrawals: number } = { saved: null, writes: 0, withdrawals: 0 };
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      if (!(input instanceof Request)) throw new Error("공유 API Request가 필요해요.");
      const pathname = new URL(input.url).pathname;
      if (pathname.endsWith("/status")) return json({ available: true, privacyVersion: COMMUNITY_PARTICIPATION_PRIVACY_VERSION, retentionDays: 180 });
      const raw: unknown = await input.clone().json();
      if (pathname.endsWith("/withdraw")) {
        const credential = CommunityParticipationWithdrawalSchema.parse(raw);
        expect(credential).toEqual({ submissionId: server.saved?.submissionId, withdrawalToken: server.saved?.withdrawalToken });
        server.withdrawals += 1;
        return json({ withdrawn: true, receiptId: credential.submissionId });
      }
      server.saved = CommunityParticipationSchema.parse(raw); server.writes += 1;
      expect(readParticipationReceipts().receipts.at(0)).toMatchObject({ submissionId: server.saved.submissionId, status: "pending" });
      return new Promise<Response>((_resolve, reject) => {
        input.signal.addEventListener("abort", () => reject(input.signal.reason), { once: true });
      });
    }));

    const showPage = () => render(<MemoryRouter><CommunityParticipationPage /></MemoryRouter>);
    showPage();
    await screen.findByText("서버 접수를 이용할 수 있어요");
    fireEvent.click(screen.getByRole("button", { name: "소식만 받기" }));
    fireEvent.change(screen.getByLabelText("연령대"), { target: { value: "18-29" } });
    fireEvent.click(screen.getByRole("checkbox", { name: /연락 정보를 별도로 제공/ }));
    fireEvent.change(screen.getByLabelText("이메일"), { target: { value: "private@example.test" } });
    fireEvent.click(screen.getByRole("checkbox", { name: /위 항목의 수집·보관에 동의/ }));
    fireEvent.click(screen.getByRole("button", { name: "동의하고 보내기" }));
    await waitFor(() => expect(server.writes).toBe(1));
    await act(async () => { await vi.advanceTimersByTimeAsync(30_001); });
    await screen.findByRole("button", { name: "같은 내용으로 재시도" });
    expect(screen.queryByRole("heading", { name: "서버에서 접수를 확인했어요" })).toBeNull();
    expect(JSON.stringify(readParticipationReceipts())).not.toContain("private@example.test");

    cleanup(); showPage();
    await screen.findByText("서버 접수를 이용할 수 있어요");
    expect(screen.getByText("접수 여부 미확인")).toBeTruthy();
    expect(screen.queryByLabelText("이메일")).toBeNull();
    expect(server.writes).toBe(1);
    fireEvent.click(screen.getByRole("button", { name: "참여 철회" }));
    fireEvent.click(screen.getByRole("button", { name: "확인하고 철회" }));
    await screen.findByText("서버가 참여 철회를 확인했어요.");
    expect(server.withdrawals).toBe(1);
    expect(readParticipationReceipts().receipts).toHaveLength(0);
  });
});
