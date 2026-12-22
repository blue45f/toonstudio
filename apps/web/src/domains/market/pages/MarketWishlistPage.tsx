import {
  ArrowRight,
  FileSpreadsheet,
  FolderHeart,
  Heart,
  Search,
} from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import "../components/market-library-experience.css";

import { MarketNavHeader } from "../components/MarketNavHeader";

import { MarketWishlistMoodboardPanel } from "../components/MarketWishlistMoodboardPanel";
import { MarketWishlistResource } from "../components/MarketWishlistResource";
import { useMarketCollections } from "../hooks/use-market-collections";
import { useMarketWishlist } from "../hooks/use-market-wishlist";

import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";

import { ATELIER_DOMAIN_PAGE_HEROES_24 } from "@/shared/audio/atelier-saturation-media-packs";
import { ActionableEmptyState } from "@/shared/components/ActionableEmptyState";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { introItemProps } from "@/shared/components/page-intro/page-intro-utils";
import { Container } from "@/shared/components/section";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useI18n } from "@/shared/lib/i18n";
import Link from "@/shared/navigation/router-link";
import {
  useDocumentTitle,
  useMetaDescription,
} from "@/shared/seo/use-document-title";
import { buildMarketWishlistCsv } from "./market-wishlist-csv";

const MARKET_WISHLIST_HERO = ATELIER_DOMAIN_PAGE_HEROES_24["market-wishlist"];

export function MarketWishlistPage() {
  const bt = useBilingual("MarketWishlistPage");
  const lang = useI18n((state) => state.lang);
  const isKo = lang.startsWith("ko");
  const [searchParams, setSearchParams] = useSearchParams();
  const searchQuery = searchParams.get("q") ?? "";

  useDocumentTitle(bt("찜한 소재 · 소재 마켓", "Wishlist · Material Market"));
  useMetaDescription(
    bt(
      "내가 찜한 웹툰 소재 마켓 리소스들을 프로젝트별 무드보드 컬렉션으로 묶고, 공정 준비도와 출처 표기를 한 번에 점검하세요.",
      "Organize saved webtoon market resources into project moodboard collections, check episode stage readiness, and copy unified credits.",
    ),
  );

  const { wishlistIds, wishlistCount, removeFromWishlist, storageError } = useMarketWishlist();
  const {
    collections,
    memos,
    createCollection,
    renameCollection,
    deleteCollection,
    toggleResourceInCollection,
    setResourceMemo,
  } = useMarketCollections();

  const [visibleCount, setVisibleCount] = useState(12);
  const [activeCollectionId, setActiveCollectionId] = useState<string | null>(
    () => searchParams.get("collection"),
  );
  const [resolvedMap, setResolvedMap] = useState<
    Readonly<Record<string, CreatorMarketplaceResourceRecord>>
  >({});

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

  const handleExportCsv = () => {
    if (filteredIds.length === 0) return;
    const csv = buildMarketWishlistCsv(filteredIds, resolvedMap, collections, memos, isKo);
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

  return (
    <Container size="wide" className="market-library-page py-7 sm:py-10">
      <MarketNavHeader />

      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-line pb-6">
        <div className="flex items-center gap-2">
          <FolderHeart className="size-5 text-warn" />
          <h1 className="text-xl font-bold text-fg sm:text-2xl">{bt("찜한 소재", "Wishlist")}</h1>
          <span className="numeral tnum rounded-full bg-warn/15 px-2.5 py-0.5 text-xs font-bold text-fg">
            {bt(`${wishlistCount}개`, `${wishlistCount} items`)}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {wishlistIds.length > 0 ? (
            <button
              type="button"
              data-testid="market-wishlist-export-csv"
              disabled={filteredIds.length === 0}
              onClick={handleExportCsv}
              className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1.5" })}
            >
              <FileSpreadsheet className="size-3.5" aria-hidden="true" />
              {bt("무드보드 CSV 저장", "Export CSV")}
            </button>
          ) : null}
          <Link
            href="/market/browse"
            className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1.5" })}
          >
            <span>{bt("더 둘러보기", "Browse more")}</span>
            <ArrowRight className="size-3.5" />
          </Link>
        </div>
      </div>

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

      {storageError ? (
        <p role="alert" className="mt-4 rounded-xl border border-bad/30 bg-panel p-3 text-sm text-fg">
          {storageError}
        </p>
      ) : null}

      {wishlistIds.length === 0 ? (
        <ActionableEmptyState
          art="generic"
          className="mt-10"
          icon={Heart}
          title={bt("찜한 소재가 아직 없어요", "No saved assets yet")}
          description={bt(
            "마켓 카탈로그를 둘러보시면서 마음에 드는 소재 카드 좌측 상단의 하트 버튼을 눌러보세요.",
            "Browse the market catalog and tap the heart button at the top-left of any asset card you like.",
          )}
          primary={{ href: "/market/browse", label: bt("소재 탐색하러 가기", "Explore assets") }}
        />
      ) : (
        <section aria-label={bt("찜한 소재 목록", "Saved materials")}>
          <div
            data-testid="market-wishlist-quick-actions"
            role="group"
            aria-label={bt("찜한 소재 빠른 도구", "Wishlist quick tools")}
            className="mt-5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-panel/60 px-4 py-3"
          >
            <span className="text-xs font-semibold text-fg-2">
              {bt("구매 전 원고 컷 시험·스펙 비교", "Test on your cut or compare specs before buying")}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <label className="relative min-w-0 sm:w-56">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-fg-3" aria-hidden="true" />
                <input
                  type="search"
                  data-testid="market-wishlist-search"
                  value={searchQuery}
                  onChange={(event) => {
                    setVisibleCount(12);
                    syncWishlistParams({ q: event.target.value });
                  }}
                  placeholder={bt("이름·태그·제작 메모 검색", "Search name, tag, or memo")}
                  aria-label={bt("이름·태그·제작 메모 검색", "Search name, tag, or memo")}
                  className="min-h-11 w-full rounded-xl border border-line bg-card pl-8 pr-3 text-xs text-fg outline-none focus:border-accent"
                />
              </label>
              <Link
                href="/market/fit-lab"
                className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}
              >
                {bt("원고 위 시험 (Fit Lab)", "Test in Fit Lab")}
              </Link>
              <Link
                href="/market/compare"
                className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}
              >
                {bt("소재 나란히 비교", "Compare side by side")}
              </Link>
            </div>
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
              const created = createCollection(name, desc, visibleIds);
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
    </Container>
  );
}
