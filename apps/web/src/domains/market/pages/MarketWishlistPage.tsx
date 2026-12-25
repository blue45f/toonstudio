import { QueryInput } from "@/shared/components/QueryInput";
import { FileSpreadsheet, FlaskConical, GitCompareArrows, Search } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import "../components/market-library-experience.css";

import { MarketGuestStorageImportBanner } from "../components/MarketGuestStorageImportBanner";
import { MarketNavHeader } from "../components/MarketNavHeader";
import { MarketQuickPreviewDialog } from "../components/MarketQuickPreviewDialog";

import { MarketWishlistMoodboardPanel } from "../components/MarketWishlistMoodboardPanel";
import { MarketWishlistResource } from "../components/MarketWishlistResource";
import { useMarketCollections } from "../hooks/use-market-collections";
import { useMarketWishlist } from "../hooks/use-market-wishlist";
import { marketResultHref } from "../models/market-result-navigation";
import { getCreatorMarketplaceResource } from "../remotes/market-resource-remote";

import { StatePicture } from "@/domains/auth/public/StatePicture";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";

import { ATELIER_DOMAIN_PAGE_HEROES_24 } from "@/shared/audio/atelier-saturation-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { introItemProps } from "@/shared/components/page-intro/page-intro-utils";
import { Container } from "@/shared/components/section";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useI18n } from "@/shared/lib/i18n";
import { useDocumentTitle, useMetaDescription } from "@/shared/seo/use-document-title";
import { buildMarketWishlistCsv } from "./market-wishlist-csv";

const MARKET_WISHLIST_HERO = ATELIER_DOMAIN_PAGE_HEROES_24["market-wishlist"];

export function MarketWishlistPage() {
  const bt = useBilingual("MarketWishlistPage");
  const lang = useI18n((state) => state.lang);
  const isKo = lang.startsWith("ko");
  const [searchParams, setSearchParams] = useSearchParams();
  const searchQuery = searchParams.get("q") ?? "";
  const wishlistReturnTo = marketResultHref({
    pathname: "/market/wishlist",
    search: searchParams.toString(),
  });

  useDocumentTitle(bt("찜한 소재 · 소재 마켓", "Wishlist · Material Market"));
  useMetaDescription(
    bt(
      "내가 찜한 웹툰 소재 마켓 리소스들을 프로젝트별 무드보드 컬렉션으로 묶고, 공정 준비도와 출처 표기를 한 번에 점검하세요.",
      "Organize saved webtoon market resources into project moodboard collections, check episode stage readiness, and copy unified credits.",
    ),
  );

  const {
    ownerKey,
    wishlistIds,
    wishlistCount,
    guestWishlistCount,
    removeFromWishlist,
    importGuestWishlist,
    discardGuestWishlist,
    storageError,
  } = useMarketWishlist();
  const {
    collections,
    memos,
    guestCollectionsCount,
    createCollection,
    renameCollection,
    deleteCollection,
    toggleResourceInCollection,
    setResourceMemo,
    importGuestCollections,
    discardGuestCollections,
  } = useMarketCollections();

  const [visibleCount, setVisibleCount] = useState(12);
  const [activeCollectionId, setActiveCollectionId] = useState<string | null>(
    () => searchParams.get("collection"),
  );
  const [resolvedMap, setResolvedMap] = useState<
    Readonly<Record<string, CreatorMarketplaceResourceRecord>>
  >({});
  const [resolvingRemaining, setResolvingRemaining] = useState(false);
  const [exportingCsv, setExportingCsv] = useState(false);
  const [quickPreviewRecord, setQuickPreviewRecord] =
    useState<CreatorMarketplaceResourceRecord | null>(null);
  const mountedRef = useRef(true);
  const attemptedFetchRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const syncWishlistParams = (patch: { collection?: string | null; q?: string }) => {
    const next = new URLSearchParams(searchParams);
    const nextCol = patch.collection !== undefined ? patch.collection : activeCollectionId;
    const nextQ = patch.q !== undefined ? patch.q : searchQuery;
    if (!nextCol) next.delete("collection");
    else next.set("collection", nextCol);
    if (!nextQ.trim()) next.delete("q");
    else next.set("q", nextQ);
    setSearchParams(next, { replace: true });
  };

  const selectCollection = (id: string | null) => {
    setActiveCollectionId(id);
    setVisibleCount(12);
    syncWishlistParams({ collection: id });
  };

  const handleResolved = useCallback(
    (resourceId: string, record: CreatorMarketplaceResourceRecord | null) => {
      setResolvedMap((prev) => {
        if (!record) {
          if (!(resourceId in prev)) return prev;
          const next = { ...prev };
          delete next[resourceId];
          return next;
        }
        if (prev[resourceId] === record) return prev;
        return { ...prev, [resourceId]: record };
      });
    },
    [],
  );

  const activeCollection = useMemo(
    () => collections.find((item) => item.id === activeCollectionId) ?? null,
    [activeCollectionId, collections],
  );

  const collectionFilteredIds = useMemo(() => {
    if (!activeCollection) return wishlistIds;
    const allowed = new Set(activeCollection.resourceIds);
    return wishlistIds.filter((id) => allowed.has(id));
  }, [activeCollection, wishlistIds]);

  // 검색어가 입력되면 첫 12개 밖의 찜 소재도 서버에서 확인해 이름·태그까지 전체 검색한다.
  useEffect(() => {
    if (!searchQuery.trim()) {
      setResolvingRemaining(false);
      return;
    }
    const missing = collectionFilteredIds.filter(
      (id) => !(id in resolvedMap) && !attemptedFetchRef.current.has(id),
    );
    if (missing.length === 0) return;
    const controller = new AbortController();
    for (const id of missing) attemptedFetchRef.current.add(id);
    setResolvingRemaining(true);
    void Promise.allSettled(
      missing.map(async (id) => ({
        id,
        record: await getCreatorMarketplaceResource(id, controller.signal),
      })),
    ).then((results) => {
      if (controller.signal.aborted || !mountedRef.current) return;
      const additions: Record<string, CreatorMarketplaceResourceRecord> = {};
      for (const result of results) {
        if (result.status === "fulfilled" && result.value.record) {
          additions[result.value.id] = result.value.record;
        }
      }
      if (Object.keys(additions).length > 0) {
        setResolvedMap((prev) => ({ ...prev, ...additions }));
      }
      setResolvingRemaining(false);
    });
    return () => {
      controller.abort();
      setResolvingRemaining(false);
    };
  }, [collectionFilteredIds, resolvedMap, searchQuery]);

  const filteredIds = useMemo(() => {
    const needle = searchQuery.trim().toLowerCase();
    if (!needle) return collectionFilteredIds;
    return collectionFilteredIds.filter((id) => {
      const rec = resolvedMap[id];
      const memo = memos[id] ?? "";
      return `${id} ${rec?.name ?? ""} ${(rec?.tags ?? []).join(" ")} ${memo}`
        .toLowerCase()
        .includes(needle);
    });
  }, [collectionFilteredIds, memos, resolvedMap, searchQuery]);

  const visibleIds = useMemo(
    () => filteredIds.slice(0, visibleCount),
    [filteredIds, visibleCount],
  );

  const activeResolvedRecords = useMemo(() => {
    const records: CreatorMarketplaceResourceRecord[] = [];
    for (const id of filteredIds) {
      const record = resolvedMap[id];
      if (record) records.push(record);
    }
    return records;
  }, [filteredIds, resolvedMap]);

  const downloadWishlistCsv = (
    ids: readonly string[],
    recordsById: Readonly<Record<string, CreatorMarketplaceResourceRecord>>,
  ) => {
    const csv = buildMarketWishlistCsv(ids, recordsById, collections, memos, isKo);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `toonstudio-wishlist-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 500);
  };

  const handleExportCsv = () => {
    if (filteredIds.length === 0 || exportingCsv) return;
    const missing = filteredIds.filter((id) => !(id in resolvedMap));
    if (missing.length === 0) {
      downloadWishlistCsv(filteredIds, resolvedMap);
      return;
    }
    setExportingCsv(true);
    void Promise.allSettled(
      missing.map(async (id) => ({
        id,
        record: await getCreatorMarketplaceResource(id),
      })),
    ).then((results) => {
      const merged: Record<string, CreatorMarketplaceResourceRecord> = { ...resolvedMap };
      for (const result of results) {
        if (result.status === "fulfilled" && result.value.record) {
          merged[result.value.id] = result.value.record;
        }
      }
      if (mountedRef.current) {
        setResolvedMap(merged);
        setExportingCsv(false);
      }
      downloadWishlistCsv(filteredIds, merged);
    });
  };

  return (
    <Container size="wide" className="market-library-page py-4 sm:py-6">
      <SceneHead
        scene="window"
        size="strip"
        title={bt("찜한 소재", "Wishlist")}
        corner={<MarketNavHeader className="mb-0" />}
        action={{ label: wishlistIds.length === 0 ? bt("소재 찾기", "Find materials") : bt("더 찾기", "Find more"), icon: Search, to: "/market/browse" }}
        moreLabel={bt("더보기", "More")}
        more={wishlistIds.length === 0 ? [] : [
          { label: bt("원고에 올려 보기", "Try on a page"), icon: FlaskConical, to: "/market/fit-lab" },
          { label: bt("나란히 비교", "Compare"), icon: GitCompareArrows, to: "/market/compare" },
          { id: "export-csv", label: exportingCsv ? bt("CSV 준비 중…", "Preparing CSV…") : bt("CSV 받기", "Download CSV"), icon: FileSpreadsheet, onSelect: handleExportCsv, disabled: filteredIds.length === 0 || exportingCsv },
        ]}
      />

      <div className="mt-5">
        <AtelierPageVisualHero
          testId="market-wishlist-visual-hero"
          imageSrc={MARKET_WISHLIST_HERO.src}
          imageAlt={bt(MARKET_WISHLIST_HERO.altKo, MARKET_WISHLIST_HERO.altEn)}
          eyebrow={bt(MARKET_WISHLIST_HERO.eyebrowKo, MARKET_WISHLIST_HERO.eyebrowEn)}
          title={bt(MARKET_WISHLIST_HERO.titleKo, MARKET_WISHLIST_HERO.titleEn)}
          subtitle={bt(MARKET_WISHLIST_HERO.subtitleKo, MARKET_WISHLIST_HERO.subtitleEn)}
          disclosureLabel={bt("저장 위치 · 사용권 확인 안내", "Storage & license note")}
          disclosureCount={1}
        >
          <p className="m-0">
            {bt(
              "이 브라우저에 저장된 찜·무드보드이며 공개 상태와 사용권은 상세에서 확인해요.",
              "Browser-saved wishlist & moodboards; check live availability and license on each item.",
            )}
          </p>
        </AtelierPageVisualHero>
      </div>

      {ownerKey !== "guest" && (guestWishlistCount > 0 || guestCollectionsCount > 0) ? (
        <MarketGuestStorageImportBanner
          kind="wishlist"
          guestCount={guestWishlistCount > 0 ? guestWishlistCount : guestCollectionsCount}
          onImport={() => {
            const importedWishlist = importGuestWishlist();
            const importedCollections = importGuestCollections();
            return guestWishlistCount > 0 ? importedWishlist : importedCollections;
          }}
          onDiscard={() => {
            const discardedWishlist = discardGuestWishlist();
            const discardedCollections = discardGuestCollections();
            return discardedWishlist || discardedCollections;
          }}
        />
      ) : null}

      {storageError ? (
        <p role="alert" className="mt-4 rounded-xl border border-bad/30 bg-panel p-3 text-sm text-fg">
          {storageError}
        </p>
      ) : null}

      {wishlistIds.length === 0 ? (
        <>
          <StatePicture className="mt-8" art="basket" title={bt("찜한 소재가 아직 없어요", "No saved assets yet")} />
          <PageExtra>
            <p className="m-0 text-sm leading-6 text-fg-2">
              {bt("소재 카드의 하트를 누르면 여기에 모여요.", "Tap the heart on any asset card to collect it here.")}
            </p>
          </PageExtra>
        </>
      ) : (
        <section aria-label={bt("찜한 소재 목록", "Saved materials")}>
          <div
            data-testid="market-wishlist-quick-actions"
            role="group"
            aria-label={bt("찜한 소재 빠른 도구", "Wishlist quick tools")}
            className="mt-5"
          >
              <label className="relative block min-w-0 sm:max-w-sm">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-fg-3" aria-hidden="true" />
                <QueryInput
                  type="search"
                  data-testid="market-wishlist-search"
                  value={searchQuery}
                  onChange={(event) => {
                    setVisibleCount(12);
                    syncWishlistParams({ q: event.target.value });
                  }}
                  placeholder={bt("이름·태그·제작 메모 검색", "Search name, tag, or memo")}
                  aria-label={bt("이름·태그·제작 메모 검색", "Search name, tag, or memo")}
                  className="min-h-11 w-full rounded-xl border border-line bg-card pl-8 pr-3 text-base text-fg outline-none focus:border-accent sm:text-sm"
                />
              </label>
              {resolvingRemaining ? (
                <p role="status" className="mt-2 text-xs text-fg-2 [word-break:keep-all]">
                  {bt("전체 찜 목록의 나머지 소재 이름을 확인하는 중이에요…", "Checking remaining saved materials for search…")}
                </p>
              ) : null}
          </div>

          <SurfaceTelemetryAudioHud
            testId="market-wishlist-telemetry-hud"
            audioButtonTestId="market-wishlist-audio-btn"
            locale={isKo ? "ko" : "en"}
            className="mt-4"
            title={bt("찜·무드보드·메모 현황", "Wishlist & moodboard pulse")}
            summaryBadge={bt(`${filteredIds.length}/${wishlistCount}개`, `${filteredIds.length}/${wishlistCount} items`)}
            segments={[
              { id: "saved", label: bt("찜 보관", "Saved items"), value: wishlistCount, tone: "accent" },
              { id: "boards", label: bt("무드보드", "Moodboards"), value: collections.length, tone: "good" },
              { id: "memos", label: bt("제작 메모", "Craft memos"), value: Object.values(memos).filter((m) => Boolean(m?.trim())).length, tone: "cool" },
            ]}
          />

          <MarketWishlistMoodboardPanel
            allWishlistCount={wishlistCount}
            collections={collections}
            activeCollectionId={activeCollection?.id ?? null}
            onSelectCollection={selectCollection}
            onCreateCollection={(name, desc) => {
              const created = createCollection(name, desc, []);
              if (created) selectCollection(created.id);
            }}
            onRenameCollection={(id, name, desc) => {
              renameCollection(id, name, desc);
            }}
            onDeleteCollection={(id) => {
              deleteCollection(id);
              if (activeCollectionId === id) selectCollection(null);
            }}
            resolvedRecords={activeResolvedRecords}
            memos={memos}
          />

          {collectionFilteredIds.length === 0 && activeCollection ? (
            <div className="mt-6 rounded-2xl border border-dashed border-line bg-panel p-8 text-center">
              <p className="text-sm font-bold text-fg">
                {bt(
                  `“${activeCollection.name}” 컬렉션에 배정된 찜 소재가 아직 없어요`,
                  `No saved items assigned to “${activeCollection.name}” yet`,
                )}
              </p>
              <p className="mt-1 text-xs text-fg-2">
                {bt(
                  "전체 찜 탭에서 각 카드 하단의 컬렉션 칩을 눌러 이 무드보드에 담아보세요.",
                  "Switch to the All saved tab and click the collection chip below any card to assign it here.",
                )}
              </p>
              <button
                type="button"
                onClick={() => selectCollection(null)}
                className={buttonClass({ variant: "outline", size: "sm", className: "mt-4 min-h-11" })}
              >
                {bt("전체 찜 보기", "View all saved")}
              </button>
            </div>
          ) : filteredIds.length === 0 ? (
            <div className="mt-6 rounded-2xl border border-dashed border-line bg-panel p-8 text-center">
              <p className="text-sm font-bold text-fg">
                {bt("검색어와 일치하는 찜 소재가 없어요", "No saved assets match this search")}
              </p>
              <button
                type="button"
                onClick={() => syncWishlistParams({ q: "" })}
                className={buttonClass({ variant: "outline", size: "sm", className: "mt-4 min-h-11" })}
              >
                {bt("검색 초기화", "Clear search")}
              </button>
            </div>
          ) : (
            <ul
              aria-label={bt("찜한 소재 목록", "Saved materials")}
              className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3"
            >
              {visibleIds.map((id, index) => (
                <li
                  key={id}
                  aria-label={bt(`찜한 소재 ${index + 1}`, `Saved material ${index + 1}`)}
                  className="min-w-0"
                  {...introItemProps(index)}
                >
                  <MarketWishlistResource
                    resourceId={id}
                    onRemove={removeFromWishlist}
                    onResolved={handleResolved}
                    collections={collections}
                    onToggleInCollection={toggleResourceInCollection}
                    memo={memos[id] ?? ""}
                    onSaveMemo={setResourceMemo}
                    onQuickPreview={setQuickPreviewRecord}
                    returnTo={wishlistReturnTo}
                  />
                </li>
              ))}
            </ul>
          )}

          {filteredIds.length > visibleCount ? (
            <div className="mt-6 text-center">
              <button
                type="button"
                onClick={() => setVisibleCount((count) => count + 12)}
                className={buttonClass({ variant: "outline", size: "md", className: "min-h-11" })}
              >
                {bt("찜한 소재 더 보기", "Load more saved materials")}
              </button>
            </div>
          ) : null}
        </section>
      )}
      <MarketQuickPreviewDialog
        record={quickPreviewRecord}
        items={activeResolvedRecords}
        returnTo={wishlistReturnTo}
        onPreview={setQuickPreviewRecord}
        onClose={() => setQuickPreviewRecord(null)}
      />
    </Container>
  );
}
