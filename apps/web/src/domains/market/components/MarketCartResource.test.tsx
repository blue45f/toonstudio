// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MarketCartResource } from "./MarketCartResource";

import type { MarketplaceCommerceQuote } from "@toonstudio/contracts/commerce";
import type { MarketResourceDetail } from "../hooks/use-market-resource-detail";
import type { ResolvedMarketAcquisitionRecord } from "../models/market-acquisition-target";
import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";

const mocks = vi.hoisted(() => ({
  owner: "account:alice",
  detail: vi.fn<() => MarketResourceDetail>(),
  resolve: vi.fn<() => Promise<ResolvedMarketAcquisitionRecord>>(),
  quote: vi.fn<() => Promise<MarketplaceCommerceQuote>>(),
  reload: vi.fn(),
  remove: vi.fn(),
  login: vi.fn(),
}));
vi.mock("../hooks/use-market-resource-detail", () => ({ useMarketResourceDetail: mocks.detail }));
vi.mock("../hooks/use-market-cart", () => ({ getMarketCartOwnerKey: () => mocks.owner }));
vi.mock("../models/market-acquisition-target", () => ({ resolveCurrentMarketAcquisitionRecord: mocks.resolve }));
vi.mock("../commerce-api", () => ({ getMarketplaceCommerceQuote: mocks.quote }));
vi.mock("@/domains/auth/public/session/auth-modal-intent", () => ({ requestAuthModalOpen: mocks.login }));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));
vi.mock("../hooks/use-market-studio-handoff", () => ({ useMarketStudioHandoff: () => ({ href: "/studio", mode: "open-3d-asset-library" }) }));
vi.mock("./MarketResourceCover", () => ({ MarketResourceCover: () => <span aria-hidden="true" /> }));
vi.mock("./MarketAcquisitionModal", () => ({
  MarketAcquisitionModal: ({ record }: { record: CreatorMarketplaceResourceRecord }) => <div role="dialog" aria-label="소재 이용 조건 동의" data-release={record.id}>동의 후 받기</div>,
}));

const oldRecord: CreatorMarketplaceResourceRecord = {
  schemaVersion: 1,
  id: "123e4567-e89b-42d3-a456-426614174001",
  packageId: "original/3d-asset/city",
  name: "도시 배경",
  description: "장바구니용 3D 소재",
  kind: "3d-asset",
  resourceVersion: "1.0.0",
  minimumStudioVersion: "0.1.0",
  tags: [], license: "cc0-1.0", attributionText: "", containsAi: false,
  provenance: { origin: "original", authoredByPublisher: true },
  compatibility: { engines: ["canvas2d"] }, entries: [],
  manifestHash: "a".repeat(64), manifestByteSize: 200,
  publisher: { id: "publisher", name: "소재 제작자", avatar: null },
  createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z",
  isOwner: false, access: "free",
};
const currentRecord = { ...oldRecord, id: "123e4567-e89b-42d3-a456-426614174002", resourceVersion: "2.0.0" };
const resolution: ResolvedMarketAcquisitionRecord = {
  requestedReleaseId: oldRecord.id, targetReleaseId: currentRecord.id, redirectedToCurrentHead: true,
  record: currentRecord,
  target: {
    state: "available", requestReleaseId: oldRecord.id, publisherId: oldRecord.publisher.id,
    packageId: oldRecord.packageId, kind: oldRecord.kind, logicalPackId: `community:${"b".repeat(64)}`,
    currentHead: { id: currentRecord.id, resourceVersion: currentRecord.resourceVersion },
  },
};
const detail: MarketResourceDetail = { record: oldRecord, loading: false, notFound: false, error: null, staleSavedAt: null, reload: mocks.reload };
function quote(patch: Partial<MarketplaceCommerceQuote> = {}): MarketplaceCommerceQuote {
  return {
    resourceId: currentRecord.id, productId: `${currentRecord.publisher.id}/${currentRecord.packageId}`,
    productType: "market-resource", productName: currentRecord.name, operationMode: "paid",
    checkoutRequired: true, alreadyEntitled: false, amount: 4_900, currency: "KRW",
    provider: "mock", providerMode: "mock", checkoutEnabled: true, disabledReason: null,
    paymentMethods: ["card"], policyNotice: "개별 이용 조건 확인", ...patch,
  };
}
function deferred<T>() {
  let finish: ((value: T) => void) | undefined;
  const promise = new Promise<T>((resolve) => { finish = resolve; });
  return { promise, resolve: (value: T) => { if (!finish) throw new Error("미초기화 Promise"); finish(value); } };
}
function row(owner = mocks.owner) {
  return <MemoryRouter><MarketCartResource key={owner} resourceId={oldRecord.id} ownerKey={owner} onRemove={mocks.remove} /></MemoryRouter>;
}
beforeEach(() => {
  vi.clearAllMocks();
  mocks.owner = "account:alice";
  mocks.detail.mockReturnValue(detail);
  mocks.resolve.mockResolvedValue(resolution);
  mocks.quote.mockResolvedValue(quote());
});
afterEach(() => { cleanup(); });

describe("장바구니의 상품별 진행", () => {
  it("최신 공개 버전으로 견적을 확인하고 그 한 상품의 결제 경로만 연다", async () => {
    render(row());
    const action = await screen.findByRole("link", { name: "이 소재 결제하기" });
    expect(mocks.quote).toHaveBeenCalledWith(currentRecord.id, expect.any(AbortSignal));
    expect(action.getAttribute("href")).toBe(`/market/checkout/${currentRecord.id}`);
    expect(screen.getByText(/현재 공개 버전 v2.0.0/)).toBeTruthy();
    expect(screen.getByText("₩4,900")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(action);
    expect(mocks.remove).not.toHaveBeenCalled();
  });

  it("무료 소재는 사용자가 눌렀을 때만 기존 동의 모달로 넘긴다", async () => {
    mocks.quote.mockResolvedValue(quote({ operationMode: "free", checkoutRequired: false, amount: 0 }));
    render(row());
    const action = await screen.findByRole("button", { name: "무료로 받고 Studio 열기" });
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(action);
    expect(screen.getByRole("dialog").getAttribute("data-release")).toBe(currentRecord.id);
    expect(mocks.remove).not.toHaveBeenCalled();
  });

  it("이미 이용 권한이 있는 유료 소재에 추가 결제를 요구하지 않는다", async () => {
    mocks.quote.mockResolvedValue(quote({ alreadyEntitled: true, checkoutRequired: false }));
    render(row());
    expect(await screen.findByRole("button", { name: "내 소재에 추가하고 Studio 열기" })).toBeTruthy();
    expect(screen.getByText("추가 결제 없음")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "이 소재 결제하기" })).toBeNull();
  });

  it("게스트는 로그인 안내만 제공하며 구매나 무료 획득을 시작하지 않는다", async () => {
    mocks.owner = "guest";
    render(row());
    fireEvent.click(await screen.findByRole("button", { name: "로그인하고 진행" }));
    expect(mocks.login).toHaveBeenCalledWith({ reason: "protected-action", source: "market-cart", mode: "login" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("link", { name: "이 소재 결제하기" })).toBeNull();
  });

  it.each([Number.NaN, -1, 1.5, 10_000_001])("유효하지 않은 가격 %s를 무료나 결제 가능한 견적으로 표시하지 않는다", async (amount) => {
    mocks.quote.mockResolvedValue(quote({ amount }));
    render(row());
    expect((await screen.findByRole("alert")).textContent).toContain("가격과 이용 가능 여부를 확인하지 못했어요");
    expect(screen.queryByText("무료")).toBeNull();
    expect(screen.queryByRole("link", { name: "이 소재 결제하기" })).toBeNull();
    expect(mocks.remove).not.toHaveBeenCalled();
  });

  it("상세 재조회 실패나 비공개 응답이 오면 이전 견적의 진행 버튼도 즉시 숨긴다", async () => {
    const view = render(row());
    await screen.findByRole("link", { name: "이 소재 결제하기" });
    mocks.detail.mockReturnValue({ ...detail, error: "network" });
    view.rerender(row());
    expect(screen.queryByRole("link", { name: "이 소재 결제하기" })).toBeNull();
    expect(screen.getByRole("alert")).toBeTruthy();
    mocks.detail.mockReturnValue({ ...detail, notFound: true });
    view.rerender(row());
    expect(screen.queryByRole("link", { name: "이 소재 결제하기" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "다시 확인" }));
    expect(mocks.reload).toHaveBeenCalledOnce();
    expect(mocks.remove).not.toHaveBeenCalled();
  });

  it("과거 캐시만 남은 소재는 견적 요청과 진행을 막고 제거·재시도를 남긴다", () => {
    mocks.detail.mockReturnValue({ ...detail, staleSavedAt: "2026-12-01T00:00:00.000Z" });
    render(row());
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(mocks.resolve).not.toHaveBeenCalled();
    expect(mocks.quote).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "도시 배경 장바구니에서 제거" }));
    expect(mocks.remove).toHaveBeenCalledWith(oldRecord.id);
  });

  it("계정이 바뀌면 이전 계정의 늦은 대상 응답으로 개인 견적을 요청하지 않는다", async () => {
    const pending = deferred<ResolvedMarketAcquisitionRecord>();
    mocks.resolve.mockReturnValueOnce(pending.promise);
    const view = render(row());
    await waitFor(() => expect(mocks.resolve).toHaveBeenCalledOnce());
    mocks.owner = "account:bob";
    await act(async () => { pending.resolve(resolution); });
    expect(mocks.quote).not.toHaveBeenCalled();
    view.rerender(row());
    expect(await screen.findByRole("link", { name: "이 소재 결제하기" })).toBeTruthy();
    expect(mocks.quote).toHaveBeenCalledOnce();
  });

  it("결제가 꺼져 있거나 견적 조회가 실패하면 결제 링크를 만들지 않는다", async () => {
    mocks.quote.mockResolvedValueOnce(quote({ checkoutEnabled: false }));
    const view = render(row());
    expect(await screen.findByText(/현재 이 소재의 결제를 진행할 수 없어요/)).toBeTruthy();
    expect(screen.queryByRole("link", { name: "이 소재 결제하기" })).toBeNull();
    view.unmount();
    mocks.quote.mockRejectedValueOnce(new Error("offline"));
    render(row());
    expect(await screen.findByRole("button", { name: "다시 확인" })).toBeTruthy();
    expect(screen.queryByText("무료")).toBeNull();
    expect(mocks.remove).not.toHaveBeenCalled();
  });
});
