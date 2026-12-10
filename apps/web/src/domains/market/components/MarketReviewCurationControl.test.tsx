// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MarketReviewCurationBadge, MarketReviewCurationControl } from "./MarketReviewCurationControl";
import { deferredReviewPhoto } from "../test-fixtures/review-photos";
import { AppApiError } from "@/platform/api-error";
import type { CreatorMarketplaceReviewCurationState } from "@/shared/lib/creator-marketplace-review-curation-contract";

const mocks = vi.hoisted(() => ({
  owner: "curator-A", revision: 1,
  read: vi.fn(), write: vi.fn(), changed: vi.fn(),
}));
vi.mock("@/platform/creator-marketplace-review-curation-client", () => ({
  getMarketplaceReviewCuration: mocks.read, setMarketplaceReviewCuration: mocks.write,
}));
vi.mock("@/domains/auth/public/session/auth-session-store", () => ({ getAuthUserId: () => mocks.owner }));
vi.mock("@/domains/auth/public/session/auth-session-state", () => ({ getAuthSessionRevision: () => mocks.revision }));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));

const reviewId = "market-review-curation-sample";
function state(patch: Partial<CreatorMarketplaceReviewCurationState> = {}): CreatorMarketplaceReviewCurationState {
  return { reviewId, placement: "normal", revision: 4, reason: "지난 관리자 사유", updatedBy: "curator-A", updatedAt: "2026-12-10T00:00:00.000Z", ...patch };
}
function control() {
  return <MarketReviewCurationControl key={`${mocks.owner}:${mocks.revision}`} reviewId={reviewId} ownerId={mocks.owner} onChanged={mocks.changed} />;
}
async function open() {
  fireEvent.click(screen.getByRole("button", { name: "후기 배치 관리" }));
  await screen.findByRole("combobox", { name: "배치" });
}
function choose(placement = "featured", reason = "제작 활용을 구체적으로 설명한 후기") {
  fireEvent.change(screen.getByRole("combobox", { name: "배치" }), { target: { value: placement } });
  fireEvent.change(screen.getByRole("textbox", { name: "변경 사유 · 관리자 기록" }), { target: { value: reason } });
}
beforeEach(() => {
  vi.resetAllMocks(); mocks.owner = "curator-A"; mocks.revision = 1;
  mocks.read.mockResolvedValue(state());
  mocks.write.mockResolvedValue(state({ placement: "featured", revision: 5 }));
});
afterEach(cleanup);

describe("관리자 후기 배치 경계", () => {
  it("직접 열기 전 사유를 조회하지 않고 최신 revision과 새 사유로 저장한다", async () => {
    render(control());
    expect(mocks.read).not.toHaveBeenCalled();
    expect(screen.queryByText(/지난 관리자 사유/)).toBeNull();
    await open();
    expect(mocks.changed).not.toHaveBeenCalled();
    expect(screen.getByText(/지난 관리자 사유/)).toBeTruthy();
    choose("featured", "  활용 사례가 자세한 후기  ");
    fireEvent.click(screen.getByRole("button", { name: "배치 저장" }));
    await screen.findByRole("status");
    await waitFor(() => expect(mocks.changed).toHaveBeenCalledTimes(1));
    expect(mocks.write).toHaveBeenCalledWith(reviewId, { placement: "featured", expectedRevision: 4, reason: "활용 사례가 자세한 후기" }, expect.any(AbortSignal));
    expect((screen.getByRole("textbox", { name: "변경 사유 · 관리자 기록" }) as HTMLTextAreaElement).value).toBe("");
  });

  it("409 충돌은 자동 재저장하지 않고 최신 조회 후 새로운 결정만 허용한다", async () => {
    mocks.write.mockRejectedValueOnce(new AppApiError("conflict", { kind: "conflict", status: 409, code: "market_review_curation_conflict" }));
    render(control()); await open(); choose();
    fireEvent.click(screen.getByRole("button", { name: "배치 저장" }));
    expect((await screen.findByRole("alert")).textContent).toContain("다른 관리자가");
    expect(mocks.write).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "배치 저장" })).toBeNull();
    mocks.read.mockResolvedValueOnce(state({ placement: "deprioritized", revision: 7 }));
    fireEvent.click(screen.getByRole("button", { name: "최신 배치 다시 불러오기" }));
    await screen.findByRole("combobox", { name: "배치" });
    await waitFor(() => expect(mocks.changed).toHaveBeenCalledTimes(1));
    choose("normal", "재확인 후 기본 배치로 복원");
    fireEvent.click(screen.getByRole("button", { name: "배치 저장" }));
    await waitFor(() => expect(mocks.write).toHaveBeenCalledTimes(2));
    expect(mocks.write.mock.calls[1]?.[1]).toEqual({ placement: "normal", expectedRevision: 7, reason: "재확인 후 기본 배치로 복원" });
  });

  it("저장 응답이 유실돼도 성공이나 취소로 단정하지 않고 현재 상태를 다시 확인한다", async () => {
    mocks.write.mockRejectedValueOnce(new AppApiError("timeout", { kind: "timeout" }));
    render(control()); await open(); choose();
    fireEvent.click(screen.getByRole("button", { name: "배치 저장" }));
    expect((await screen.findByRole("alert")).textContent).toContain("저장 결과를 확인하지 못했어요");
    expect(mocks.changed).not.toHaveBeenCalled();
    expect(mocks.write).toHaveBeenCalledTimes(1);
    mocks.read.mockResolvedValueOnce(state({ placement: "featured", revision: 5 }));
    fireEvent.click(screen.getByRole("button", { name: "최신 배치 다시 불러오기" }));
    expect((await screen.findByRole("combobox", { name: "배치" }) as HTMLSelectElement).value).toBe("featured");
    await waitFor(() => expect(mocks.changed).toHaveBeenCalledTimes(1));
    expect(mocks.write).toHaveBeenCalledTimes(1);
  });

  it.each(["retry", "reopen"] as const)("재조회 실패 뒤 %s 성공까지 공개 목록의 재확인 필요 상태를 유지한다", async (mode) => {
    mocks.write.mockRejectedValueOnce(new AppApiError("timeout", { kind: "timeout" }));
    render(control()); await open(); choose();
    fireEvent.click(screen.getByRole("button", { name: "배치 저장" }));
    await screen.findByRole("alert");
    mocks.read.mockRejectedValueOnce(new AppApiError("offline", { kind: "network" }));
    fireEvent.click(screen.getByRole("button", { name: "최신 배치 다시 불러오기" }));
    await screen.findByRole("alert");
    expect(mocks.changed).not.toHaveBeenCalled();
    expect(mocks.write).toHaveBeenCalledTimes(1);
    mocks.read.mockResolvedValueOnce(state({ placement: "featured", revision: 5 }));
    if (mode === "reopen") {
      fireEvent.click(screen.getByRole("button", { name: "닫기" }));
      await open();
    } else {
      fireEvent.click(screen.getByRole("button", { name: "최신 배치 다시 불러오기" }));
    }
    await waitFor(() => expect(mocks.changed).toHaveBeenCalledTimes(1));
    expect(mocks.write).toHaveBeenCalledTimes(1);
  });

  it("렌더 전 계정이 바뀌면 이전 관리자의 클릭으로 쓰기를 시작하지 않는다", async () => {
    render(control()); await open(); choose();
    mocks.owner = "curator-B";
    fireEvent.click(screen.getByRole("button", { name: "배치 저장" }));
    expect(mocks.write).not.toHaveBeenCalled();
  });

  it.each(["account", "session"] as const)("%s 변경 뒤 늦은 비공개 조회를 새 관리자 화면에 표시하지 않는다", async (change) => {
    const pending = deferredReviewPhoto<CreatorMarketplaceReviewCurationState>();
    mocks.read.mockReturnValueOnce(pending.promise);
    const view = render(control());
    fireEvent.click(screen.getByRole("button", { name: "후기 배치 관리" }));
    const signal = mocks.read.mock.calls[0]?.[1] as AbortSignal;
    if (change === "account") mocks.owner = "curator-B";
    mocks.revision += 1; view.rerender(control());
    expect(signal.aborted).toBe(true);
    await act(async () => pending.resolve(state({ reason: "이전 세션 전용 사유" })));
    expect(screen.queryByText(/이전 세션 전용 사유/)).toBeNull();
    expect(screen.queryByRole("form")).toBeNull();
    expect(mocks.changed).not.toHaveBeenCalled();
  });

  it("저장 중 중복 submit을 막고 계정 전환 뒤 늦은 성공을 새 상태에 반영하지 않는다", async () => {
    const pending = deferredReviewPhoto<CreatorMarketplaceReviewCurationState>();
    mocks.write.mockReturnValueOnce(pending.promise);
    const view = render(control()); await open(); choose();
    const form = screen.getByRole("form", { name: "후기 배치 관리" });
    fireEvent.submit(form); fireEvent.submit(form);
    expect(mocks.write).toHaveBeenCalledTimes(1);
    mocks.owner = "curator-B"; mocks.revision += 1; view.rerender(control());
    await act(async () => pending.resolve(state({ placement: "featured", revision: 5 })));
    expect(mocks.changed).not.toHaveBeenCalled();
    expect(screen.queryByText("후기 배치와 변경 이력을 저장했어요.")).toBeNull();
  });

  it("공개 배지는 운영자 추천 여부만 표시한다", () => {
    const view = render(<MarketReviewCurationBadge curation={{ placement: "normal", revision: 0 }} />);
    expect(screen.queryByText("운영자 추천")).toBeNull();
    view.rerender(<MarketReviewCurationBadge curation={{ placement: "featured", revision: 3 }} />);
    expect(screen.getByText("운영자 추천")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
    view.rerender(<MarketReviewCurationBadge curation={{ placement: "deprioritized", revision: 4 }} />);
    expect(screen.queryByText("운영자 추천")).toBeNull();
  });
});
