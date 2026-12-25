// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { consumeCreatorMarketplaceAuthoringHandoff } from "@/shared/lib/creator-marketplace-authoring-workshop";
import type {
  CreatorMarketplaceOwnedRelease,
  CreatorMarketplaceResourceRecord,
} from "@/shared/lib/creator-marketplace-resource-contract";
import { CREATOR_MARKETPLACE_STARTER_RECORDS } from "@/shared/lib/creator-marketplace-starter-catalog";
import { StudioOwnedReleaseLifecycleActions } from "../StudioCommunityMarketplaceLifecycle";
import { StudioMarketplaceApplyProvider } from "../assets/StudioMarketplaceApplyContext";
import { decodeStudioBrushPicture } from "../brush/studio-brush-picture-codec";
import { encodeStudioBrushPicture } from "../brush/studio-brush-picture-encoder";
import { projectCreatorMarketplaceRecordToStudioPack } from "../workspace/community-marketplace";
import { CommunityRecordApplyAction } from "./CommunityRecordApplyAction";
import { loadMarketplacePage } from "./marketplace-listing-loader";
import { MarketplacePanelBrowseView } from "./MarketplacePanelBrowseView";
import { resolveCommunityRecordPricing, sanitizeStudioReturnToPath } from "./paid-resource-gate";

afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
  window.history.replaceState({}, "", "/");
});

const SAMPLE_RECORD: CreatorMarketplaceResourceRecord = CREATOR_MARKETPLACE_STARTER_RECORDS[0]!;

describe("In-Studio Community Marketplace continuity & UX", () => {
  it("온라인·오프라인 라이선스 필터가 toonstudio-standard와 toonspectrum-standard를 동등하게 매칭한다", async () => {
    const fetchPublicResources = vi.fn(async () => ({
      items: [],
      nextCursor: null,
      hasMore: false,
    }));
    const fetchOwnedHeads = vi.fn(async () => ({
      items: [],
      nextCursor: null,
      hasMore: false,
    }));
    const fetchCloudLibrary = vi.fn(async () => ({
      entries: [],
      nextCursor: null,
      hasMore: false,
    }));

    const stdPage = await loadMarketplacePage(
      { view: "community", libraryView: "active", limit: 24, license: "toonstudio-standard" },
      new AbortController().signal,
      { fetchPublicResources, fetchOwnedHeads, fetchCloudLibrary },
      true,
    );
    expect(fetchPublicResources).toHaveBeenCalledWith(
      expect.objectContaining({ license: "toonstudio-standard" }),
      expect.any(AbortSignal),
    );
    expect(stdPage.items.length).toBeGreaterThan(0);
    expect(
      stdPage.items.every(
        (item) => item.license === "toonstudio-standard" || item.license === "toonspectrum-standard",
      ),
    ).toBe(true);

    const cc0Page = await loadMarketplacePage(
      { view: "community", libraryView: "active", limit: 24, license: "cc0-1.0" },
      new AbortController().signal,
      { fetchPublicResources, fetchOwnedHeads, fetchCloudLibrary },
      true,
    );
    expect(cc0Page.items.every((item) => item.license === "cc0-1.0")).toBe(true);
  });

  it("MarketplacePanelBrowseView는 라이선스 필터 5종을 렌더링하고 선택 콜백을 호출한다", () => {
    const onSelectLicense = vi.fn();
    render(
      <MarketplacePanelBrowseView
        t={(_key, fallback) => fallback ?? _key}
        tabBaseId="market"
        searchId="market-search"
        view="community"
        libraryView="active"
        queryDraft=""
        kind="all"
        license="all"
        loading={false}
        loadingMore={false}
        hasMore={false}
        error={null}
        libraryEntries={[]}
        records={[]}
        compatibilityContext={{
          currentStudioVersion: "1.0.0",
          supportedEngines: ["canvas2d"],
          unverifiedEngines: [],
        }}
        compatibilityIssue={null}
        setLibraryViewButtonRef={() => {}}
        onSelectLibraryView={() => {}}
        onQueryDraftChange={() => {}}
        onClearSearch={() => {}}
        onApplySearch={(event) => event.preventDefault()}
        onSelectKind={() => {}}
        onSelectLicense={onSelectLicense}
        onReload={() => {}}
        onRetryCompatibility={() => {}}
        onLoadMore={() => {}}
        renderLibraryEntry={() => null}
        renderRecord={() => null}
      />,
    );
    const ccByButton = screen.getByRole("button", { name: "CC BY 4.0" });
    fireEvent.click(ccByButton);
    expect(onSelectLicense).toHaveBeenCalledWith("cc-by-4.0");
  });

  it("내 공유 Lifecycle에서 워크숍 새 버전 편집(초안 저장)과 마켓 상세 링크를 제공하고 숨김 헤드는 편집을 감춘다", () => {
    const release: CreatorMarketplaceOwnedRelease = {
      resource: SAMPLE_RECORD,
      releaseOrdinal: 1,
      hidden: false,
      delistedAt: null,
      packageModeration: { state: "active", revision: 0, hiddenAt: null },
    };
    const { rerender } = render(
      <StudioOwnedReleaseLifecycleActions
        release={release}
        onDelist={async () => true}
        onRelisted={() => {}}
      />,
    );
    const detailLink = screen.getByRole("link", { name: /마켓 상세 보기/u });
    expect(detailLink.getAttribute("href")).toBe(`/market/resource/${encodeURIComponent(SAMPLE_RECORD.id)}`);

    const editButton = screen.getByRole("button", { name: /워크숍에서 새 버전 편집/u });
    expect(editButton).toBeTruthy();

    // window.location.assign 호출 대신 초안 스테이징 확인
    fireEvent.click(editButton);
    const staged = consumeCreatorMarketplaceAuthoringHandoff();
    expect(staged?.source.sourceResourceId).toBe(SAMPLE_RECORD.id);
    expect(staged?.release.mode).toBe("update");

    rerender(
      <StudioOwnedReleaseLifecycleActions
        release={{ ...release, hidden: true }}
        onDelist={async () => true}
        onRelisted={() => {}}
      />,
    );
    expect(screen.queryByRole("button", { name: /워크숍에서 새 버전 편집/u })).toBeNull();
    expect(screen.getByRole("link", { name: /마켓 상세 보기/u })).toBeTruthy();
  });

  it("유료 리소스 purchaseHref는 /studio 경로에서 안전한 returnTo 쿼리를 붙이고 외부 URL은 차단한다", () => {
    const paidRecord = {
      ...SAMPLE_RECORD,
      isOwner: false,
      catalog: { ...SAMPLE_RECORD.catalog, priceKrw: 3900 },
    };
    expect(sanitizeStudioReturnToPath("/studio/work-1?page=2")).toBe("/studio/work-1?page=2");
    expect(sanitizeStudioReturnToPath("//evil.example/studio")).toBeNull();
    expect(sanitizeStudioReturnToPath("https://evil.example/studio")).toBeNull();
    expect(sanitizeStudioReturnToPath("/market")).toBeNull();

    const studioPricing = resolveCommunityRecordPricing(paidRecord, {
      currentStudioPath: "/studio/ep-3?panel=asset",
    });
    expect(studioPricing.purchaseHref).toBe(
      `/market/resource/${encodeURIComponent(paidRecord.id)}?returnTo=${encodeURIComponent("/studio/ep-3?panel=asset")}`,
    );

    const rootPricing = resolveCommunityRecordPricing(paidRecord, {
      currentStudioPath: "/",
    });
    expect(rootPricing.purchaseHref).toBe(`/market/resource/${encodeURIComponent(paidRecord.id)}`);
  });

  it("CommunityRecordApplyAction은 bundled뿐 아니라 installed 상태의 3D/템플릿 팩에도 열기 버튼을 노출한다", () => {
    const templateRecord = CREATOR_MARKETPLACE_STARTER_RECORDS.find((item) => item.kind === "template")!;
    const projected = projectCreatorMarketplaceRecordToStudioPack(templateRecord);
    expect(projected.status).toBe("installable");
    if (projected.status !== "installable") return;

    const openBundledPack = vi.fn(async () => ({ status: "opened" as const, message: "열림" }));
    render(
      <StudioMarketplaceApplyProvider
        value={{
          applyInstalledPack: vi.fn(async () => ({ status: "applied" as const, message: "적용" })),
          openBundledPack,
          placeCc0ModelIn3d: vi.fn(async () => true),
        }}
      >
        <CommunityRecordApplyAction
          pack={projected.pack}
          bundled={false}
          installed
          onStatus={() => {}}
        />
      </StudioMarketplaceApplyProvider>,
    );
    const openBtn = screen.getByRole("button", { name: /장면 템플릿 열기/u });
    fireEvent.click(openBtn);
    expect(openBundledPack).toHaveBeenCalledTimes(1);
  });

  it("내 공유 Lifecycle 워크숍 업데이트는 900자 초과 DCT alphaPicture를 코덱으로 리샘플링해 핸드오프한다", () => {
    const size = 128;
    const gray = new Uint8Array(size * size);
    for (let i = 0; i < gray.length; i += 1) gray[i] = 128 + ((i * 29) & 127);
    const largeTip = encodeStudioBrushPicture(size, size, gray, 2_400);
    expect(largeTip.data.length).toBeGreaterThan(900);

    const brushRecord: CreatorMarketplaceResourceRecord = {
      ...SAMPLE_RECORD,
      kind: "brush",
      entries: [{
        id: "brush/large-dct",
        kind: "brush",
        name: "DCT 팁 브러시",
        delivery: {
          mode: "portable-json",
          mediaType: "application/vnd.toonstudio.brush+json",
          byteSize: 2_500,
          sha256: "a".repeat(64),
          payload: {
            schemaVersion: 1,
            resourceKind: "brush",
            runtime: "studio-brush-v1",
            definition: {
              snapshot: {
                brushId: "ink-particle",
                brushDynamics: {
                  tip: { shape: "round", alphaPicture: { size, data: largeTip.data } },
                },
              },
            },
          },
        },
      }],
    };

    const release: CreatorMarketplaceOwnedRelease = {
      resource: brushRecord,
      releaseOrdinal: 1,
      hidden: false,
      delistedAt: null,
      packageModeration: { state: "active", revision: 0, hiddenAt: null },
    };
    render(
      <StudioOwnedReleaseLifecycleActions
        release={release}
        onDelist={async () => true}
        onRelisted={() => {}}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /워크숍에서 새 버전 편집/u }));
    const staged = consumeCreatorMarketplaceAuthoringHandoff();
    const alphaPicture = (
      (staged?.brush.originalSnapshot as Record<string, unknown>).brushDynamics as Record<
        string,
        Record<string, unknown>
      >
    ).tip.alphaPicture as { size: number; data: string } | undefined;
    expect(alphaPicture).toBeDefined();
    expect(alphaPicture!.data.length).toBeLessThanOrEqual(900);
    expect(decodeStudioBrushPicture({
      width: alphaPicture!.size,
      height: alphaPicture!.size,
      data: alphaPicture!.data,
    })).toHaveLength(alphaPicture!.size * alphaPicture!.size);
  });
});
