// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { HandoffProofGuestDiffPanel } from "./HandoffProofGuestDiffPanel";

const api = vi.hoisted(() => ({ issueDeliveryRightsCertificate: vi.fn(), createGuestReviewLink: vi.fn(), revokeGuestReviewLink: vi.fn(), configureStudioByokPolicy: vi.fn() }));
vi.mock("@/platform/studio-ecosystem-client", () => ({ studioEcosystemClient: api }));
beforeEach(() => vi.resetAllMocks());

describe("납품 확인서와 외부 검수 결과", () => {
  it("실제 서버 회수가 실패하면 활성 상태와 재시도 수단을 유지한다", async () => {
    api.createGuestReviewLink.mockResolvedValue({ token: "test-token", status: "active", expiresAt: "2026-12-28T00:00:00Z" });
    api.revokeGuestReviewLink.mockRejectedValueOnce(new Error("network")).mockResolvedValueOnce({ status: "revoked" });
    render(<HandoffProofGuestDiffPanel workTitle="원고 납품" />);
    const workspace = screen.queryByLabelText("작업방 ID");
    if (workspace) fireEvent.change(workspace, { target: { value: "workspace-test" } });
    fireEvent.change(screen.getByLabelText("납품 회차명"), { target: { value: "2화" } });
    fireEvent.click(screen.getByTestId("create-guest-review-btn"));
    await screen.findByTestId("revoke-guest-review-btn");
    fireEvent.click(screen.getByTestId("revoke-guest-review-btn"));
    await waitFor(() => expect(api.revokeGuestReviewLink).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(/회수하지 못했어요/)).toBeTruthy();
    expect(screen.queryByText(/외부 열람 차단 완료/)).toBeNull();
    fireEvent.click(screen.getByTestId("revoke-guest-review-btn"));
    expect(await screen.findByText(/서버 회수 완료/)).toBeTruthy();
  });

  it("실제 입력과 명시 확인 없이 권리 확인서를 발급하거나 실패를 성공으로 표시하지 않는다", async () => {
    api.issueDeliveryRightsCertificate.mockRejectedValueOnce(new Error("network")).mockResolvedValueOnce({ shortVerifyCode: "REAL01", sha256Digest: "receipt" });
    render(<HandoffProofGuestDiffPanel workTitle="원고 납품" />);
    const issue = screen.getByTestId("issue-rights-cert-btn") as HTMLButtonElement;
    expect(issue.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("납품 작품명"), { target: { value: "실제 원고" } });
    fireEvent.change(screen.getByLabelText("납품 회차명"), { target: { value: "2화" } });
    fireEvent.change(screen.getByLabelText("작성자"), { target: { value: "제작자" } });
    fireEvent.change(screen.getByLabelText("소재 1 이름"), { target: { value: "내 배경" } });
    fireEvent.change(screen.getByLabelText("소재 1 사용권 근거"), { target: { value: "자체 제작" } });
    expect(issue.disabled).toBe(true);
    fireEvent.click(screen.getByLabelText("소재 1 사용권 확인"));
    fireEvent.click(screen.getByLabelText("무단 학습·미허가 생성물 미혼입 확인"));
    expect(issue.disabled).toBe(false);
    fireEvent.click(issue);
    expect(await screen.findByText(/확인서를 발급하지 못했어요/)).toBeTruthy();
    expect(screen.queryByText(/발급 완료/)).toBeNull();
    fireEvent.click(issue);
    expect(await screen.findByText(/발급 완료 #REAL01/)).toBeTruthy();
    expect(api.issueDeliveryRightsCertificate).toHaveBeenLastCalledWith(expect.objectContaining({
      workTitle: "실제 원고", creatorName: "제작자", episodeLabel: "2화",
      verifiedAssets: [expect.objectContaining({ assetName: "내 배경", licenseType: "자체 제작", licenseVerified: true })], zeroUnauthorizedAiConfirmed: true,
    }));
  });
});
