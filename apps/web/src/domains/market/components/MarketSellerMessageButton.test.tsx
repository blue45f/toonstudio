// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { CreatorMarketplaceResourceIdentity } from "@/shared/lib/creator-marketplace-resource-contract";
import { CREATOR_MARKETPLACE_STARTER_RECORDS } from "@/shared/lib/creator-marketplace-starter-catalog";
import type { MarketSellerResource } from "../models/market-seller-message";
import { MarketSellerMessageButton } from "./MarketSellerMessageButton";

const mocks = vi.hoisted(() => ({
  owner: "buyer" as string | null,
  getIdentity: vi.fn<(id: string, signal?: AbortSignal) => Promise<CreatorMarketplaceResourceIdentity>>(),
  getProfile: vi.fn<(id: string, signal?: AbortSignal) => Promise<{ id: string; name: string }>>(),
  navigate: vi.fn(), requestAuth: vi.fn(), createRequest: vi.fn(), sendMessage: vi.fn(),
}));
vi.mock("react-router-dom", () => ({ useNavigate: () => mocks.navigate }));
vi.mock("@/domains/auth/public/session/auth-session-store", () => ({
  getAuthUserId: () => mocks.owner,
  useSession: () => ({ ready: true, status: mocks.owner ? "authenticated" : "unauthenticated", data: mocks.owner ? { user: { id: mocks.owner } } : null }),
}));
vi.mock("@/domains/auth/public/session/auth-modal-intent", () => ({ requestAuthModalOpen: mocks.requestAuth }));
vi.mock("@/platform/creator-marketplace-client", () => ({ getCreatorMarketplaceResourceIdentity: mocks.getIdentity }));
vi.mock("@/platform/creator-client", () => ({ getCreatorProfile: mocks.getProfile }));
vi.mock("@/platform/messaging-client", () => ({ messagingClient: { createRequest: mocks.createRequest, sendMessage: mocks.sendMessage } }));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));

const resourceId = ["123e4567", "e89b", "42d3", "a456", "426614174001"].join("-");
const record: MarketSellerResource = { id: resourceId, name: "교실 소품", packageId: "original/desk", kind: "3d-asset", publisher: { id: "seller-account", name: "판매 작가", avatar: null } };
const identity: CreatorMarketplaceResourceIdentity = { id: record.id, publisherId: record.publisher.id, packageId: record.packageId, kind: record.kind, availability: "listed" };
function pendingProfile() {
  let complete: (value: { id: string; name: string }) => void = () => { throw new Error("프로필 promise 준비 전 호출"); };
  const promise = new Promise<{ id: string; name: string }>((resolve) => { complete = resolve; });
  return { promise, resolve: (value: { id: string; name: string }) => complete(value) };
}
beforeEach(() => {
  vi.clearAllMocks();
  mocks.owner = "buyer";
  mocks.getIdentity.mockResolvedValue(identity);
  mocks.getProfile.mockResolvedValue({ id: "seller-account", name: "서버 판매자" });
});
afterEach(cleanup);

describe("판매자 비공개 문의 초안 버튼", () => {
  it("공식 기본 소재의 synthetic 배급자에게는 문의 CTA나 조회를 만들지 않는다", () => {
    const official = CREATOR_MARKETPLACE_STARTER_RECORDS.at(0);
    if (!official) throw new Error("공식 기본 소재 fixture 없음");
    render(<MarketSellerMessageButton record={official} />);
    expect(screen.getByText("공식 기본 소재 문의는 비공개 고객지원을 이용해 주세요.")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
    expect(mocks.getIdentity).not.toHaveBeenCalled();
    expect(mocks.getProfile).not.toHaveBeenCalled();
  });

  it("렌더는 조회·전송하지 않고 명시적 클릭도 계정 확인 후 초안 경로만 연다", async () => {
    render(<MarketSellerMessageButton record={record} />);
    expect(mocks.getIdentity).not.toHaveBeenCalled();
    expect(mocks.getProfile).not.toHaveBeenCalled();
    const button = screen.getByRole("button", { name: "판매자 비공개 문의 초안" });
    expect(button.className).toContain("min-h-11");
    expect(button.className).toContain("keep-all");
    fireEvent.click(button);
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledTimes(1));
    expect(mocks.getIdentity).toHaveBeenCalledWith(record.id, expect.any(AbortSignal));
    expect(mocks.getProfile).toHaveBeenCalledWith("seller-account", expect.any(AbortSignal));
    expect(mocks.navigate).toHaveBeenCalledWith(expect.stringContaining("/messages/new?to=seller-account"));
    expect(mocks.createRequest).not.toHaveBeenCalled();
    expect(mocks.sendMessage).not.toHaveBeenCalled();
  });

  it("게스트는 로그인 안내만 열고 자기 자신에게는 문의 버튼을 제공하지 않는다", () => {
    mocks.owner = null;
    const view = render(<MarketSellerMessageButton record={record} />);
    fireEvent.click(screen.getByRole("button", { name: "판매자 비공개 문의 초안" }));
    expect(mocks.requestAuth).toHaveBeenCalledWith(expect.objectContaining({ source: "market-seller-message" }));
    expect(mocks.getIdentity).not.toHaveBeenCalled();
    mocks.owner = record.publisher.id;
    view.rerender(<MarketSellerMessageButton record={record} />);
    expect(screen.getByText("내 소재에는 판매자 문의를 보낼 수 없어요.")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("비활성 배급자·프로필 조회 실패는 이동 없이 안내하고 다시 확인할 수 있다", async () => {
    mocks.getIdentity.mockResolvedValueOnce({ ...identity, availability: "publisher-unavailable" });
    render(<MarketSellerMessageButton record={record} />);
    fireEvent.click(screen.getByRole("button", { name: "판매자 비공개 문의 초안" }));
    await screen.findByRole("alert");
    expect(mocks.getProfile).not.toHaveBeenCalled();
    mocks.getProfile.mockRejectedValueOnce(new Error("프로필 없음"));
    fireEvent.click(screen.getByRole("button", { name: "문의할 판매자 다시 확인" }));
    await waitFor(() => expect(mocks.getProfile).toHaveBeenCalledTimes(1));
    await screen.findByRole("button", { name: "문의할 판매자 다시 확인" });
    expect(mocks.navigate).not.toHaveBeenCalled();
    expect(mocks.createRequest).not.toHaveBeenCalled();
  });

  it("계정 변경 직후 렌더 전이라도 이전 계정의 늦은 응답을 무시한다", async () => {
    const pending = pendingProfile();
    mocks.getProfile.mockReturnValueOnce(pending.promise);
    render(<MarketSellerMessageButton record={record} />);
    fireEvent.click(screen.getByRole("button", { name: "판매자 비공개 문의 초안" }));
    await waitFor(() => expect(mocks.getProfile).toHaveBeenCalledTimes(1));
    mocks.owner = "other-buyer";
    await act(async () => pending.resolve({ id: "seller-account", name: "판매자" }));
    expect(mocks.navigate).not.toHaveBeenCalled();
  });

  it.each(["resource", "unmount"] as const)("%s 변경 후 프로필 응답이 늦게 와도 이동하지 않는다", async (change) => {
    const pending = pendingProfile();
    mocks.getProfile.mockReturnValueOnce(pending.promise);
    const view = render(<MarketSellerMessageButton record={record} />);
    fireEvent.click(screen.getByRole("button", { name: "판매자 비공개 문의 초안" }));
    await waitFor(() => expect(mocks.getProfile).toHaveBeenCalledTimes(1));
    const signal = mocks.getProfile.mock.calls.at(0)?.[1];
    if (change === "unmount") view.unmount();
    else view.rerender(<MarketSellerMessageButton record={{ ...record, id: "123e4567-e89b-42d3-a456-426614174002" }} />);
    expect(signal?.aborted).toBe(true);
    await act(async () => pending.resolve({ id: "seller-account", name: "판매자" }));
    expect(mocks.navigate).not.toHaveBeenCalled();
  });
});
