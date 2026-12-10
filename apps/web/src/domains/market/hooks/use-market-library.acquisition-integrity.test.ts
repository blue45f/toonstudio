// @vitest-environment jsdom

import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useMarketLibrary } from "./use-market-library";
import { AppApiError } from "@/platform/api";

import type { CreatorMarketplaceCloudLibraryPage } from "@/shared/lib/creator-marketplace-cloud-library-contract";
import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";

import {
  acquireCreatorMarketplaceCloudLibraryRelease,
  listCreatorMarketplaceCloudLibrary,
} from "@/platform/creator-marketplace-client";

const mocks = vi.hoisted(() => ({
  useSession: vi.fn(),
  acquire: vi.fn(),
  list: vi.fn(),
  revision: 1,
  sessionListeners: new Set<() => void>(),
}));

vi.mock("@/domains/auth/public/session/auth-session-store", () => ({
  useSession: mocks.useSession,
}));

vi.mock("@/domains/auth/public/session/auth-session-state", () => ({
  getAuthSessionRevision: () => mocks.revision,
  getAuthUserId: () => mocks.useSession()?.data?.user.id ?? null,
  listeners: mocks.sessionListeners,
}));

vi.mock("@/platform/creator-marketplace-client", () => ({
  acquireCreatorMarketplaceCloudLibraryRelease: mocks.acquire,
  listCreatorMarketplaceCloudLibrary: mocks.list,
}));

const acquireRelease = vi.mocked(acquireCreatorMarketplaceCloudLibraryRelease);
const listLibrary = vi.mocked(listCreatorMarketplaceCloudLibrary);

const USER_ID = "123e4567-e89b-42d3-a456-426614174010";
const RESOURCE_ID = "123e4567-e89b-42d3-a456-426614174001";
const LIBRARY_ID = "123e4567-e89b-42d3-a456-426614174003";
const PUBLISHER_ID = ["123e4567", "e89b", "42d3", "a456", "426614174002"].join("-");
const EXPECTED_LOGICAL_PACK_ID = `community:${"b".repeat(64)}`;

const record: CreatorMarketplaceResourceRecord = {
  schemaVersion: 1,
  id: RESOURCE_ID,
  packageId: "test/brush/inking",
  name: "테스트 잉킹 브러시",
  description: "획득 영수증 무결성 확인용 브러시",
  kind: "brush",
  resourceVersion: "1.0.0",
  minimumStudioVersion: "0.1.0",
  tags: ["잉킹", "테스트"],
  license: "toonspectrum-standard",
  attributionText: "",
  containsAi: false,
  provenance: { origin: "original", authoredByPublisher: true },
  compatibility: { engines: ["canvas2d"] },
  entries: [],
  manifestHash: "1".repeat(64),
  manifestByteSize: 200,
  publisher: {
    id: PUBLISHER_ID,
    name: "테스트 제작자",
    avatar: null,
  },
  createdAt: "2026-09-01T00:00:00.000Z",
  updatedAt: "2026-09-01T00:00:00.000Z",
  isOwner: false,
  access: "free",
};

function emptyPage(): CreatorMarketplaceCloudLibraryPage {
  return {
    items: [],
    limit: 50,
    hasMore: false,
    nextCursor: null,
  };
}

function acquiredPage(): CreatorMarketplaceCloudLibraryPage {
  return {
    items: [{
      id: LIBRARY_ID,
      logicalPackId: EXPECTED_LOGICAL_PACK_ID,
      packageId: record.packageId,
      name: record.name,
      kind: record.kind,
      membership: "active",
      addedFrom: {
        releaseId: record.id,
        resourceVersion: record.resourceVersion,
        releaseOrdinal: 1,
        manifestHash: record.manifestHash,
      },
      addedAt: "2026-09-16T00:00:00.000Z",
      archivedAt: null,
      confirmation: { state: "none" },
      catalog: {
        state: "available",
        head: {
          id: record.id,
          name: record.name,
          kind: record.kind,
          resourceVersion: record.resourceVersion,
          minimumStudioVersion: record.minimumStudioVersion,
          releaseOrdinal: 1,
          manifestHash: record.manifestHash,
        },
      },
      updateState: "no-account-confirmation",
    }],
    limit: 50,
    hasMore: false,
    nextCursor: null,
  };
}

function receipt(logicalPackId: string) {
  return {
    operation: "acquire" as const,
    changed: true,
    membership: "active" as const,
    libraryScope: "account" as const,
    libraryItemId: LIBRARY_ID,
    logicalPackId,
    updatedAt: "2026-09-16T00:00:00.000Z",
  };
}

describe("useMarketLibrary acquisition integrity", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.resetAllMocks();
    mocks.revision = 1;
    mocks.sessionListeners.clear();
    mocks.useSession.mockReturnValue({
      data: { user: { id: USER_ID } },
      ready: true,
      status: "authenticated",
    });
    listLibrary.mockResolvedValue(emptyPage());
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("does not cache a release when the account receipt identifies another package", async () => {
    acquireRelease.mockResolvedValue(receipt(`community:${"c".repeat(64)}`));
    const { result } = renderHook(() => useMarketLibrary());
    await waitFor(() => expect(result.current.hydrated).toBe(true));

    let acquired = true;
    await act(async () => {
      acquired = await result.current.acquireResource(
        record,
        EXPECTED_LOGICAL_PACK_ID,
      );
    });

    expect(acquired).toBe(false);
    expect(result.current.isAcquired(record.id)).toBe(false);
    expect(result.current.items).toEqual([]);
    expect(localStorage.length).toBe(0);
  });

  it.each(["unmount", "account", "session"])("성공 영수증은 %s 변경 후에도 환불 가능한 실패로 바꾸지 않는다", async (change) => {
    const pending = Promise.withResolvers<ReturnType<typeof receipt>>();
    acquireRelease.mockReturnValue(pending.promise);
    const view = renderHook(() => useMarketLibrary());
    await waitFor(() => expect(view.result.current.hydrated).toBe(true));
    const operation = view.result.current.acquireResourceWithOutcome(record, EXPECTED_LOGICAL_PACK_ID);
    const signal = acquireRelease.mock.calls[0]?.[1];
    if (change === "unmount") view.unmount();
    else if (change === "account") {
      mocks.useSession.mockReturnValue({ data: { user: { id: "another-account" } }, ready: true, status: "authenticated" });
      view.rerender();
    } else {
      mocks.revision += 1;
      for (const listener of mocks.sessionListeners) listener();
    }
    expect(signal?.aborted).toBe(true);
    await act(async () => {
      pending.resolve(receipt(EXPECTED_LOGICAL_PACK_ID));
      expect(await operation).toEqual({ state: "confirmed", current: false });
    });
    expect(localStorage.length).toBe(0);
    expect(mocks.sessionListeners.size).toBe(0);
  });

  it.each([
    [402, "commerce_payment_required"],
    [404, "commerce_market_resource_unavailable"],
    [409, "commerce_market_current_release_required"],
    [403, "creator_marketplace_library_active_account_required"],
    [404, "creator_marketplace_library_acquisition_not-found"],
    [404, "creator_marketplace_library_acquisition_moderated"],
    [404, "creator_marketplace_library_acquisition_owner-delisted"],
    [404, "creator_marketplace_library_acquisition_publisher-unavailable"],
    [404, "creator_marketplace_library_acquisition_superseded"],
  ] as const)("서버 쓰기 전 거절 %s/%s만 확정 실패로 반환한다", async (status, code) => {
    acquireRelease.mockRejectedValue(new AppApiError("취득 거절", { kind: "forbidden", status, code }));
    const { result } = renderHook(() => useMarketLibrary());
    await waitFor(() => expect(result.current.hydrated).toBe(true));
    await act(async () => {
      expect(await result.current.acquireResourceWithOutcome(record, EXPECTED_LOGICAL_PACK_ID)).toEqual({ state: "rejected" });
    });
    expect(listLibrary).toHaveBeenCalledTimes(1);
    expect(localStorage.length).toBe(0);
  });

  it.each([400, 401, 402, 403, 404, 409, 422, 429])("코드 없는 %s 응답을 확정 실패로 환불하지 않는다", async (status) => {
    acquireRelease.mockRejectedValue(new AppApiError("프록시 응답", { kind: "unknown", status }));
    const { result } = renderHook(() => useMarketLibrary());
    await waitFor(() => expect(result.current.hydrated).toBe(true));
    await act(async () => {
      expect(await result.current.acquireResourceWithOutcome(record, EXPECTED_LOGICAL_PACK_ID)).toEqual({ state: "unknown" });
    });
    expect(listLibrary).toHaveBeenCalledWith({ view: "active", limit: 50, logicalPackId: EXPECTED_LOGICAL_PACK_ID }, expect.any(AbortSignal));
  });

  it.each([
    [403, "unknown_gateway_error"],
    [503, "commerce_payment_required"],
  ] as const)("증명되지 않은 상태/코드 조합 %s/%s는 미확인으로 유지한다", async (status, code) => {
    acquireRelease.mockRejectedValue(new AppApiError("미확인 응답", { kind: "unknown", status, code }));
    const { result } = renderHook(() => useMarketLibrary());
    await waitFor(() => expect(result.current.hydrated).toBe(true));
    await act(async () => {
      expect(await result.current.acquireResourceWithOutcome(record, EXPECTED_LOGICAL_PACK_ID)).toEqual({ state: "unknown" });
    });
    expect(localStorage.length).toBe(0);
  });

  it.each(["timeout", "network", "server"])("%s 응답 미확인은 같은 계정의 기존 취득 조회로 복구한다", async (failure) => {
    const error = failure === "server"
      ? new AppApiError("서비스 일시 중단", { kind: "server", status: 503 })
      : new Error(failure);
    acquireRelease.mockRejectedValue(error);
    const { result } = renderHook(() => useMarketLibrary());
    await waitFor(() => expect(result.current.hydrated).toBe(true));
    listLibrary.mockResolvedValue(acquiredPage());
    await act(async () => {
      expect(await result.current.acquireResourceWithOutcome(record, EXPECTED_LOGICAL_PACK_ID)).toEqual({ state: "confirmed", current: true });
    });
    expect(acquireRelease).toHaveBeenCalledTimes(1);
    expect(listLibrary).toHaveBeenCalledWith({ view: "active", limit: 50, logicalPackId: EXPECTED_LOGICAL_PACK_ID }, expect.any(AbortSignal));
    expect(result.current.isAcquired(record.id)).toBe(true);
  });

  it("빈 조회는 미확인으로 보존하고 이후 읽기만으로 복구한다", async () => {
    acquireRelease.mockRejectedValue(new Error("connection closed"));
    const { result } = renderHook(() => useMarketLibrary());
    await waitFor(() => expect(result.current.hydrated).toBe(true));
    await act(async () => {
      expect(await result.current.acquireResourceWithOutcome(record, EXPECTED_LOGICAL_PACK_ID)).toEqual({ state: "unknown" });
    });
    expect(result.current.isAcquired(record.id)).toBe(false);
    expect(localStorage.length).toBe(0);
    listLibrary.mockResolvedValue(acquiredPage());
    await act(async () => {
      expect(await result.current.verifyResourceAcquisition(record, EXPECTED_LOGICAL_PACK_ID)).toEqual({ state: "confirmed", current: true });
    });
    expect(acquireRelease).toHaveBeenCalledTimes(1);
  });

  it("복구 조회 중 계정이 바뀌면 이전 계정 응답을 새 계정에 적용하지 않는다", async () => {
    const pending = Promise.withResolvers<CreatorMarketplaceCloudLibraryPage>();
    const view = renderHook(() => useMarketLibrary());
    await waitFor(() => expect(view.result.current.hydrated).toBe(true));
    listLibrary.mockReturnValueOnce(pending.promise);
    const operation = view.result.current.verifyResourceAcquisition(record, EXPECTED_LOGICAL_PACK_ID);
    mocks.useSession.mockReturnValue({ data: { user: { id: "another-account" } }, ready: true, status: "authenticated" });
    view.rerender();
    await act(async () => {
      pending.resolve(acquiredPage());
      expect(await operation).toEqual({ state: "unknown" });
    });
    expect(acquireRelease).not.toHaveBeenCalled();
    expect(view.result.current.items).toEqual([]);
    expect(localStorage.length).toBe(0);
  });

  it("다른 패키지 또는 릴리스의 목록은 복구 증거로 쓰지 않는다", async () => {
    const { result } = renderHook(() => useMarketLibrary());
    await waitFor(() => expect(result.current.hydrated).toBe(true));
    const page = acquiredPage();
    listLibrary.mockResolvedValue({ ...page, items: page.items.map((item) => ({ ...item, logicalPackId: `community:${"c".repeat(64)}` })) });
    await act(async () => {
      expect(await result.current.verifyResourceAcquisition(record, EXPECTED_LOGICAL_PACK_ID)).toEqual({ state: "unknown" });
    });
    listLibrary.mockResolvedValue({ ...page, items: page.items.map((item) => ({
      ...item, addedFrom: { ...item.addedFrom, releaseId: null }, catalog: { state: "unavailable" as const, reason: "removed" as const },
    })) });
    await act(async () => {
      expect(await result.current.verifyResourceAcquisition(record, EXPECTED_LOGICAL_PACK_ID)).toEqual({ state: "unknown" });
    });
    expect(acquireRelease).not.toHaveBeenCalled();
    expect(localStorage.length).toBe(0);
  });

  it("caches the exact release only after the expected active receipt", async () => {
    acquireRelease.mockResolvedValue(receipt(EXPECTED_LOGICAL_PACK_ID));
    const { result } = renderHook(() => useMarketLibrary());
    await waitFor(() => expect(result.current.hydrated).toBe(true));
    listLibrary.mockResolvedValue(acquiredPage());

    await act(async () => {
      expect(await result.current.acquireResource(
        record,
        EXPECTED_LOGICAL_PACK_ID,
      )).toBe(true);
    });

    expect(result.current.isAcquired(record.id)).toBe(true);
    expect(result.current.activeItems[0]?.resource.id).toBe(record.id);
  });
});
