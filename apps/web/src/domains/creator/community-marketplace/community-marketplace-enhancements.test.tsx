// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioMarketplaceApplyProvider } from "../assets/StudioMarketplaceApplyContext";
import { STUDIO_CREATOR_PACK_CATALOG } from "../workspace/creator-pack-catalog";
import { CommunityRecordApplyAction } from "./CommunityRecordApplyAction";
import { CommunityRecordCardView } from "./CommunityRecordCardView";
import {
  dispatchStudioMarketLibraryChanged,
  evictCachedMarketResource,
  STUDIO_COMMUNITY_PANEL_LIBRARY_EVENT_SOURCE,
  STUDIO_MARKET_LIBRARY_EVENT,
} from "./marketplace-constants";
import { loadMarketplacePage } from "./marketplace-listing-loader";
import {
  resolveCommunityRecordPricing,
  verifyCommunityRecordActionQuote,
} from "./paid-resource-gate";
import { runInstallPackAction } from "./record-install-controller";

import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";

afterEach(cleanup);

function sampleRecord(
  overrides: Partial<CreatorMarketplaceResourceRecord> = {},
): CreatorMarketplaceResourceRecord {
  return {
    schemaVersion: 1,
    id: "123e4567-e89b-42d3-a456-426614174000",
    packageId: "creator/brush/ink-pro",
    name: "유료 펜선 브러시",
    description: "테스트 설명",
    kind: "brush",
    resourceVersion: "1.0.0",
    minimumStudioVersion: "1.0.0",
    tags: ["브러시"],
    license: "toonstudio-standard",
    attributionText: "",
    containsAi: false,
    provenance: { origin: "original", authoredByPublisher: true },
    compatibility: { engines: ["canvas2d"] },
    entries: [],
    manifestHash: "a".repeat(64),
    manifestByteSize: 128,
    publisher: { id: "pub-1", name: "작가", avatar: null },
    createdAt: "2026-09-01T00:00:00.000Z",
    updatedAt: "2026-09-01T00:00:00.000Z",
    isOwner: false,
    access: "free",
    ...overrides,
  };
}

describe("community marketplace enhancements", () => {
  it("gates unowned paid resources with honest price badge and market checkout link", () => {
    const paid = sampleRecord({ catalog: { priceKrw: 4900 } });
    const pricing = resolveCommunityRecordPricing(paid);
    expect(pricing).toMatchObject({
      isPaid: true,
      priceKrw: 4900,
      isEntitled: false,
      requiresPurchase: true,
      priceBadgeLabel: "₩4,900",
      purchaseHref: `/market/resource/${paid.id}`,
    });

    const onInstall = vi.fn();
    render(
      <CommunityRecordCardView
        t={(key, fallback) => fallback ?? (key === "studio.community.record.free" ? "무료" : key)}
        record={paid}
        refreshToken={0}
        title={<h3>{paid.name}</h3>}
        reportAction={null}
        cloudMembershipPending={false}
        compatibilityPending={false}
        pendingCompatibilityReason=""
        assetProjection={{ assets: [], reason: null }}
        projectionStatus="installable"
        projectionReason={null}
        selectedAsset={null}
        onSelectAsset={vi.fn()}
        onUseAssetEnabled={false}
        assetActionButtonRef={{ current: null }}
        onUseAsset={vi.fn()}
        installActionButtonRef={{ current: null }}
        onInstall={onInstall}
        bundled={false}
        installed={false}
        installBlocked={false}
        installPending={false}
        cloudSyncPending={false}
        publicActionPending={null}
        installActionLabel="설치"
        cloudAuthenticated={false}
        cloudSyncIssue={null}
        cloudConfirmationNeeded={false}
        cloudSyncButtonRef={{ current: null }}
        onRetryCloudConfirmation={vi.fn()}
        applyAction={<button type="button">우회 적용</button>}
      />,
    );

    expect(screen.getByText("₩4,900")).toBeTruthy();
    expect(screen.queryByText("무료")).toBeNull();
    expect(screen.queryByRole("button", { name: "우회 적용" })).toBeNull();
    const link = screen.getByRole<HTMLAnchorElement>("link", { name: "₩4,900 · 마켓에서 구매" });
    expect(link.getAttribute("href")).toBe(`/market/resource/${paid.id}`);
    expect(onInstall).not.toHaveBeenCalled();

    const ownedPricing = resolveCommunityRecordPricing(sampleRecord({ catalog: { priceKrw: 4900 }, isOwner: true }));
    expect(ownedPricing).toMatchObject({ isPaid: true, isEntitled: true, requiresPurchase: false, priceBadgeLabel: "₩4,900" });
  });

  it("gates unowned records without catalog field when server commerce config is in paid mode and re-verifies quote before install", async () => {
    const newestWithoutCatalog = sampleRecord({ catalog: undefined, access: "free", isOwner: false });
    const paidCommerceConfig = { operationMode: "paid" as const, defaultMarketPriceKrw: 4900 };

    const pricing = resolveCommunityRecordPricing(newestWithoutCatalog, {
      commerceConfig: paidCommerceConfig,
    });
    expect(pricing).toMatchObject({
      isPaid: true,
      priceKrw: 4900,
      isEntitled: false,
      requiresPurchase: true,
      priceBadgeLabel: "₩4,900",
      purchaseHref: `/market/resource/${newestWithoutCatalog.id}`,
      purchaseActionLabel: "₩4,900 · 마켓에서 구매",
    });

    const explicitFreeInPaidMode = resolveCommunityRecordPricing(
      sampleRecord({ catalog: { priceKrw: 0 }, isOwner: false }),
      { commerceConfig: paidCommerceConfig },
    );
    expect(explicitFreeInPaidMode).toMatchObject({
      isPaid: false,
      requiresPurchase: false,
      priceBadgeLabel: null,
    });

    const onInstall = vi.fn();
    render(
      <CommunityRecordCardView
        t={(key, fallback) => fallback ?? (key === "studio.community.record.free" ? "무료" : key)}
        record={newestWithoutCatalog}
        commerceConfig={paidCommerceConfig}
        refreshToken={0}
        title={<h3>{newestWithoutCatalog.name}</h3>}
        reportAction={null}
        cloudMembershipPending={false}
        compatibilityPending={false}
        pendingCompatibilityReason=""
        assetProjection={{ assets: [], reason: null }}
        projectionStatus="installable"
        projectionReason={null}
        selectedAsset={null}
        onSelectAsset={vi.fn()}
        onUseAssetEnabled={false}
        assetActionButtonRef={{ current: null }}
        onUseAsset={vi.fn()}
        installActionButtonRef={{ current: null }}
        onInstall={onInstall}
        bundled={false}
        installed={false}
        installBlocked={false}
        installPending={false}
        cloudSyncPending={false}
        publicActionPending={null}
        installActionLabel="설치"
        cloudAuthenticated={false}
        cloudSyncIssue={null}
        cloudConfirmationNeeded={false}
        cloudSyncButtonRef={{ current: null }}
        onRetryCloudConfirmation={vi.fn()}
        applyAction={<button type="button">우회 적용</button>}
      />,
    );

    expect(screen.getByText("₩4,900")).toBeTruthy();
    expect(screen.queryByText("무료")).toBeNull();
    expect(screen.queryByRole("button", { name: "우회 적용" })).toBeNull();
    const link = screen.getByRole<HTMLAnchorElement>("link", { name: "₩4,900 · 마켓에서 구매" });
    expect(link.getAttribute("href")).toBe(`/market/resource/${newestWithoutCatalog.id}`);

    const blockedQuote = await verifyCommunityRecordActionQuote(newestWithoutCatalog, {
      commerceConfig: paidCommerceConfig,
      fetchQuote: async () => ({
        operationMode: "paid",
        checkoutRequired: true,
        alreadyEntitled: false,
        amount: 4900,
      }),
    });
    expect(blockedQuote.allowed).toBe(false);
    if (!blockedQuote.allowed) {
      expect(blockedQuote.message).toContain(`/market/resource/${newestWithoutCatalog.id}`);
    }

    const entitledQuote = await verifyCommunityRecordActionQuote(newestWithoutCatalog, {
      commerceConfig: paidCommerceConfig,
      fetchQuote: async () => ({
        operationMode: "paid",
        checkoutRequired: false,
        alreadyEntitled: true,
        amount: 0,
      }),
    });
    expect(entitledQuote).toEqual({ allowed: true });

    const failClosedQuote = await verifyCommunityRecordActionQuote(newestWithoutCatalog, {
      commerceConfig: paidCommerceConfig,
      fetchQuote: async () => {
        throw new Error("network down");
      },
    });
    expect(failClosedQuote.allowed).toBe(false);

    // P1-7: commerceConfig === null(미확인/실패) + 네트워크 오류(status === null) 또는 429는 fail-closed 차단한다.
    const nullConfigNetworkFail = await verifyCommunityRecordActionQuote(newestWithoutCatalog, {
      commerceConfig: null,
      fetchQuote: async () => {
        throw new Error("Failed to fetch");
      },
    });
    expect(nullConfigNetworkFail.allowed).toBe(false);

    const nullConfigRateLimited = await verifyCommunityRecordActionQuote(newestWithoutCatalog, {
      commerceConfig: null,
      fetchQuote: async () => {
        throw Object.assign(new Error("Too Many Requests"), { status: 429 });
      },
    });
    expect(nullConfigRateLimited.allowed).toBe(false);

    const nullConfigNotFound = await verifyCommunityRecordActionQuote(newestWithoutCatalog, {
      commerceConfig: null,
      fetchQuote: async () => {
        throw Object.assign(new Error("Not Found"), { status: 404 });
      },
    });
    expect(nullConfigNotFound.allowed).toBe(false);

    // 명시적으로 free 운영 모드가 확인된 무료 리소스만 견적 없이 통과한다.
    const confirmedFreeResult = await verifyCommunityRecordActionQuote(newestWithoutCatalog, {
      commerceConfig: { operationMode: "free", defaultMarketPriceKrw: 0 },
      fetchQuote: async () => {
        throw new Error("should not be called");
      },
    });
    expect(confirmedFreeResult).toEqual({ allowed: true });

    // free 모드라도 명시 유료 리소스의 429 오류는 fail-closed 차단한다.
    const freeModePaidRecordRateLimited = await verifyCommunityRecordActionQuote(
      sampleRecord({ catalog: { priceKrw: 3900 }, isOwner: false }),
      {
        commerceConfig: { operationMode: "free", defaultMarketPriceKrw: 0 },
        fetchQuote: async () => {
          throw Object.assign(new Error("Too Many Requests"), { status: 429 });
        },
      },
    );
    expect(freeModePaidRecordRateLimited.allowed).toBe(false);
  });

  it("paginates starter catalog past 12 items and falls back on empty-DB search", async () => {
    const fetchPublicResources = vi.fn(async () => ({
      items: [],
      nextCursor: null,
      hasMore: false,
    }));
    const fetchers = {
      fetchOwnedHeads: vi.fn(),
      fetchCloudLibrary: vi.fn(),
      fetchPublicResources,
    };
    const signal = new AbortController().signal;

    const page1 = await loadMarketplacePage(
      { view: "community", libraryView: "active", limit: 12 },
      signal,
      fetchers,
      true,
    );
    expect(page1.items).toHaveLength(12);
    expect(page1.hasMore).toBe(true);
    expect(page1.nextCursor).toBe("starter-offset:12");

    const page2 = await loadMarketplacePage(
      { view: "community", libraryView: "active", limit: 12, cursor: page1.nextCursor! },
      signal,
      fetchers,
      false,
    );
    expect(page2.items).toHaveLength(12);
    expect(page2.items[0]!.id).not.toBe(page1.items[0]!.id);
    expect(page2.nextCursor).toBe("starter-offset:24");
    expect(fetchPublicResources).toHaveBeenCalledTimes(1);

    const searchPage = await loadMarketplacePage(
      { view: "community", libraryView: "active", limit: 12, search: "한옥" },
      signal,
      fetchers,
      true,
    );
    expect(searchPage.items.some((item) => item.name.includes("한옥"))).toBe(true);
  });

  it("renders entry select for multi-entry bundled packs and forwards selectedEntryId", async () => {
    const templatePack = STUDIO_CREATOR_PACK_CATALOG.find(
      (pack) => pack.metadata.id === "ts-creator-pack-scene-templates",
    )!;
    const openBundledPack = vi.fn(async () => ({ status: "opened" as const, message: "열었어요." }));
    const onStatus = vi.fn();

    render(
      <StudioMarketplaceApplyProvider
        value={{
          applyInstalledPack: vi.fn(),
          openBundledPack,
          placeCc0ModelIn3d: vi.fn(async () => true),
        }}
      >
        <CommunityRecordApplyAction
          pack={templatePack}
          bundled
          installed={false}
          onStatus={onStatus}
        />
      </StudioMarketplaceApplyProvider>,
    );

    const select = screen.getByLabelText<HTMLSelectElement>(`${templatePack.metadata.name} 적용할 항목 선택`);
    fireEvent.change(select, { target: { value: "ts-template-action-chase" } });
    fireEvent.click(screen.getByRole("button", { name: "장면 템플릿 열기" }));

    expect(openBundledPack).toHaveBeenCalledWith(templatePack, "ts-template-action-chase");
  });

  it("reports full-library install status as an error rather than success", async () => {
    const onStatus = vi.fn();
    await runInstallPackAction({
      canRun: true,
      installed: false,
      cloudAuthenticated: false,
      recordName: "테스트 브러시",
      installActionButtonRef: { current: null },
      installFocusRestoreRef: { current: false },
      cloudOperationGenerationRef: { current: 0 },
      publicActionGenerationRef: { current: 0 },
      publicActionControllerRef: { current: null },
      setPublicActionPending: vi.fn(),
      setInstallPending: vi.fn(),
      setCloudSyncPending: vi.fn(),
      setCloudSyncIssue: vi.fn(),
      revalidateExactPublicRecord: vi.fn(async () => sampleRecord()),
      executePackMutation: vi.fn(async () => ({
        status: "full",
        message: "해당 Studio 라이브러리가 가득 차서 아무 항목도 설치하지 않았어요.",
      })),
      synchronizeVerifiedLocalInstall: vi.fn(async () => ""),
      onStatus,
      onInstallStateChanged: vi.fn(),
      formatSyncIssue: () => "",
      formatAltKeptSyncFailed: () => "",
      formatCaughtError: () => "",
    });

    expect(onStatus).toHaveBeenCalledWith(
      expect.stringContaining("가득 차서"),
      true,
    );
  });

  it("evicts both authoritative and legacy cached market resource keys and dispatches MARKET_LIBRARY_EVENT", () => {
    const id = "res-cache-sync-1";
    localStorage.setItem(`toonstudio.resource.authority.v2:${id}`, JSON.stringify({ savedAt: "2026-12-25T00:00:00Z" }));
    localStorage.setItem(`toonstudio.resource.v1:${id}`, JSON.stringify({ savedAt: "2026-12-25T00:00:00Z" }));

    evictCachedMarketResource(id);
    expect(localStorage.getItem(`toonstudio.resource.authority.v2:${id}`)).toBeNull();
    expect(localStorage.getItem(`toonstudio.resource.v1:${id}`)).toBeNull();

    const received: CustomEvent[] = [];
    const listener = (event: Event) => {
      if (event instanceof CustomEvent) received.push(event);
    };
    window.addEventListener(STUDIO_MARKET_LIBRARY_EVENT, listener);
    try {
      dispatchStudioMarketLibraryChanged("user-42");
    } finally {
      window.removeEventListener(STUDIO_MARKET_LIBRARY_EVENT, listener);
    }
    expect(received).toHaveLength(1);
    expect(received[0]?.detail).toEqual({
      userId: "user-42",
      source: STUDIO_COMMUNITY_PANEL_LIBRARY_EVENT_SOURCE,
    });
  });
});
