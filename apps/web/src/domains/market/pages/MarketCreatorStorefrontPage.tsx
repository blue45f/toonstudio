import {
  ArrowDownWideNarrow,
  ArrowLeft,
  BadgeCheck,
  ChartPie,
  Check,
  Copy,
  FileSpreadsheet,
  LayoutGrid,
  Library,
  MailPlus,
  RefreshCw,
  Search,
  ShieldCheck,
  ShoppingCart,
  Store,
  User,
  UserCheck,
  UserPlus,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";

import { useSession } from "@/domains/auth/public/session/auth-session-store";

import { MarketCoverGrid, MarketCoverTile } from "../components/MarketCoverTile";
import { MarketNavHeader } from "../components/MarketNavHeader";
import { MarketQuickPreviewDialog } from "../components/MarketQuickPreviewDialog";
import { MarketRecentlyViewedStrip } from "../components/MarketRecentlyViewedStrip";
import { MarketResourceCard } from "../components/MarketResourceCard";
import { StaleNoticeBar } from "../components/StaleNoticeBar";
import { useMarketFollowedCreators } from "../hooks/use-market-followed-creators";
import { useMarketResources } from "../hooks/use-market-resources";
import { copyWithNotice } from "../models/market-copy-notice";
import { MARKET_KINDS, marketKindMeta } from "../models/market-kind";
import "../components/market-detail-head.css";
import "../components/market-store.css";

import {
  CREATOR_MARKETPLACE_RESOURCE_QUERY_SEARCH_MAX_CHARACTERS,
  CreatorMarketplaceResourceKindSchema,
  CreatorMarketplaceResourcePublisherQuerySchema,
  type CreatorMarketplaceResourceKind,
  type CreatorMarketplaceResourceRecord,
  type CreatorMarketplaceResourceSort,
} from "@/shared/lib/creator-marketplace-resource-contract";
import {
  FLOW_ATELIER_SHOWCASE_REELS_10,
  GEMINI_ULTRA_STUDIO_VIGNETTES_16,
  resolveAtelierUltraHeroLocale,
} from "@/shared/audio/atelier-ultra-media-packs";
import { AtelierDockedMediaDeck } from "@/shared/components/AtelierDockedMediaDeck";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { MoreMenu, type MoreItem } from "@/shared/components/scene/MoreMenu";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { Container } from "@/shared/components/section";
import { normalizeLocaleCode, useI18n } from "@/shared/lib/i18n";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";
import { useDocumentTitle, useMetaDescription } from "@/shared/seo/use-document-title";
import { buildStorefrontCatalogCsv } from "./market-storefront-catalog-csv";

const OFFICIAL_PUBLISHER_ID = [
  "00000000",
  "0000",
  "4000",
  "8000",
  "000000000001",
].join("-");
const VERIFIED_CC0_PUBLISHER_ID = [
  "00000000",
  "0000",
  "4000",
  "8000",
  "0000000000c0",
].join("-");
const PAGE_SIZE = 12;

/** 찾기 칸은 방금 연 것이므로 바로 쓸 수 있게 한다. */
function focusOnOpen(input: HTMLInputElement | null) {
  if (input && !input.value) input.focus();
}

type StorefrontSortMode = "newest" | "name" | "relevance";

interface MarketCreatorStorefrontPageProps {
  readonly onQuickPreview?: (record: CreatorMarketplaceResourceRecord) => void;
}

export function MarketCreatorStorefrontPage({
  onQuickPreview,
}: MarketCreatorStorefrontPageProps = {}) {
  const t = useBilingual("MarketCreatorStorefrontPage");
  const isKo = normalizeLocaleCode(useI18n((state) => state.lang)) === "ko";
  const locale: "ko" | "en" = isKo ? "ko" : "en";
  const storefrontHero = resolveAtelierUltraHeroLocale("market-creator-booth", locale);
  const session = useSession();
  const viewerUserId = session.ready && session.status === "authenticated"
    ? (session.data.user.id?.trim().toLowerCase() || null)
    : null;
  const { publisherId: rawPublisherId } = useParams<{ publisherId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const parsedPublisher = useMemo(() => {
    if (!rawPublisherId) return null;
    const lowered = rawPublisherId.trim().toLowerCase();
    if (lowered === "official") return OFFICIAL_PUBLISHER_ID;
    if (lowered === "cc0") return VERIFIED_CC0_PUBLISHER_ID;
    const res = CreatorMarketplaceResourcePublisherQuerySchema.safeParse(rawPublisherId);
    return res.success ? res.data.toLowerCase() : null;
  }, [rawPublisherId]);

  const rawKind = searchParams.get("kind");
  const activeKind: CreatorMarketplaceResourceKind | undefined = useMemo(() => {
    if (!rawKind) return undefined;
    const parsed = CreatorMarketplaceResourceKindSchema.safeParse(rawKind);
    return parsed.success ? parsed.data : undefined;
  }, [rawKind]);

  const urlSearch = searchParams.get("q") ?? "";
  const [searchDraft, setSearchDraft] = useState(urlSearch);
  useEffect(() => {
    setSearchDraft(urlSearch);
  }, [urlSearch]);
  const activeSearch = urlSearch.trim() || undefined;
  const noAiOnly = searchParams.get("containsAi") === "false";
  const commercialOnly = searchParams.get("commercial") === "true";
  const activeSort: StorefrontSortMode =
    searchParams.get("sort") === "name"
      ? "name"
      : activeSearch && searchParams.get("sort") === "relevance"
        ? "relevance"
        : "newest";
  const serverSort: CreatorMarketplaceResourceSort =
    activeSort === "relevance" && activeSearch
      ? "relevance"
      : activeSort === "name"
        ? "nameAsc"
        : "newest";

  const [copiedLink, setCopiedLink] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [numbersOpen, setNumbersOpen] = useState(false);
  const [detailedCards, setDetailedCards] = useState(false);
  const [failedAvatarUrl, setFailedAvatarUrl] = useState<string | null>(null);
  const copyTimerRef = useRef<number | undefined>(undefined);
  const [quickPreviewRecord, setQuickPreviewRecord] =
    useState<CreatorMarketplaceResourceRecord | null>(null);
  const {
    followedCreators,
    followError,
    isFollowPending,
    isFollowingCreator,
    toggleFollowCreator,
  } = useMarketFollowedCreators();

  useEffect(() => () => window.clearTimeout(copyTimerRef.current), []);

  const page = useMarketResources(
    parsedPublisher
      ? {
        publisher: parsedPublisher,
        kind: activeKind,
        search: activeSearch,
        ...(noAiOnly ? { containsAi: false } : {}),
        ...(commercialOnly ? { commercial: true } : {}),
        sort: serverSort,
        limit: PAGE_SIZE,
      }
      : null,
  );

  // 서버 페이지네이션 순서를 그대로 유지해 "더 보기" 클릭 시 기존 목록이 재배치되지 않게 한다.
  const displayedItems = page.items;

  const resolvedPublisher = useMemo(() => {
    const fromItem = page.items[0]?.publisher;
    if (fromItem) return fromItem;
    if (parsedPublisher) {
      const fromFollowed = followedCreators.find((item) => item.id === parsedPublisher);
      if (fromFollowed) {
        return {
          id: fromFollowed.id,
          name: fromFollowed.name,
          avatar: fromFollowed.avatar,
        };
      }
      if (parsedPublisher === OFFICIAL_PUBLISHER_ID) {
        return {
          id: OFFICIAL_PUBLISHER_ID,
          name: "ToonStudio 공식",
          avatar: "#b4532a",
        };
      }
      if (parsedPublisher === VERIFIED_CC0_PUBLISHER_ID) {
        return {
          id: VERIFIED_CC0_PUBLISHER_ID,
          name: "ToonStudio 검수 CC0",
          avatar: "#3b82f6",
        };
      }
    }
    return {
      id: parsedPublisher ?? "",
      name: t("크리에이터 스토어", "Creator Storefront"),
      avatar: null,
    };
  }, [followedCreators, page.items, parsedPublisher, t]);

  const isOfficial =
    parsedPublisher === OFFICIAL_PUBLISHER_ID ||
    parsedPublisher === VERIFIED_CC0_PUBLISHER_ID;
  const following = parsedPublisher ? isFollowingCreator(parsedPublisher) : false;

  useDocumentTitle(
    t(
      `${resolvedPublisher.name} · 배급자 스토어`,
      `${resolvedPublisher.name} · Creator Storefront`,
    ),
  );
  useMetaDescription(
    t(
      `${resolvedPublisher.name} 배급자가 공개한 웹툰 브러시·3D·템플릿·팔레트 패키지와 라이선스 조건을 한곳에서 확인하세요.`,
      `Browse webtoon brushes, 3D assets, templates, and palettes published by ${resolvedPublisher.name}.`,
    ),
  );

  const stats = useMemo(() => {
    let noAiCount = 0;
    let commercialCount = 0;
    const byKind = new Map<CreatorMarketplaceResourceKind, number>();
    for (const item of page.items) {
      if (!item.containsAi) noAiCount += 1;
      if (item.license !== "cc-by-nc-4.0") commercialCount += 1;
      byKind.set(item.kind, (byKind.get(item.kind) ?? 0) + 1);
    }
    return {
      loadedCount: page.items.length,
      noAiCount,
      commercialCount,
      byKind,
    };
  }, [page.items]);

  function updateParam(mutator: (next: URLSearchParams) => void): void {
    const next = new URLSearchParams(searchParams);
    mutator(next);
    setSearchParams(next, { replace: true });
  }

  async function handleCopyStoreLink(): Promise<void> {
    const copied = await copyWithNotice(
      window.location.href,
      t("주소를 복사했어요", "Link copied"),
      t("복사하지 못했어요. 주소창에서 직접 복사해 주세요.", "Could not copy. Copy the link from the address bar."),
    );
    window.clearTimeout(copyTimerRef.current);
    setCopiedLink(copied);
    if (copied) copyTimerRef.current = window.setTimeout(() => setCopiedLink(false), 2000);
  }

  function handleExportCatalogCsv(): void {
    if (!parsedPublisher || displayedItems.length === 0) return;
    const nowIso = new Date().toISOString();
    const csv = buildStorefrontCatalogCsv(parsedPublisher, resolvedPublisher.name, displayedItems);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `toonstudio-storefront-${parsedPublisher.slice(0, 8)}-${nowIso.slice(0, 10)}.csv`;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  if (!parsedPublisher) {
    return (
      <Container size="wide" className="py-7 sm:py-10">
        <MarketNavHeader />
        <section className="py-16 text-center">
          <Store size={40} className="mx-auto text-fg-3" aria-hidden="true" />
          <h1 className="mt-3 text-lg font-bold text-fg">
            {t("올바르지 않은 배급자 주소예요", "Invalid publisher storefront URL")}
          </h1>
          <Link
            href="/market/browse"
            className={buttonClass({ variant: "solid", size: "md", className: "mt-5 min-h-11" })}
          >
            {t("전체 소재 둘러보기", "Browse all assets")}
          </Link>
        </section>
      </Container>
    );
  }

  const hasValidImageAvatar = Boolean(
    resolvedPublisher.avatar
      && failedAvatarUrl !== resolvedPublisher.avatar
      && /^(?:https?:\/\/|\/(?!\/))/iu.test(resolvedPublisher.avatar),
  );

  const kindLabel = activeKind ? marketKindMeta(activeKind).label : t("전체", "All");
  const pickLabel = [
    kindLabel,
    noAiOnly ? t("AI 없음", "No AI") : null,
    commercialOnly ? t("상업 가능", "Commercial") : null,
  ].filter(Boolean).join(" · ");
  const sortOptions: readonly { readonly id: StorefrontSortMode; readonly label: string }[] = [
    { id: "newest", label: t("최신 릴리스순", "Newest releases") },
    { id: "name", label: t("이름순", "Name") },
    ...(activeSearch ? [{ id: "relevance" as const, label: t("검색 관련도순", "Relevance") }] : []),
  ];
  const picks: MoreItem[] = [
    { id: "all", label: t("전체 종류", "All kinds"), active: activeKind === undefined, onSelect: () => updateParam((next) => next.delete("kind")) },
    ...MARKET_KINDS.map((meta) => ({
      id: meta.kind, label: meta.label, icon: meta.icon, active: activeKind === meta.kind,
      onSelect: () => updateParam((next) => {
        if (activeKind === meta.kind) next.delete("kind");
        else next.set("kind", meta.kind);
      }),
    })),
    { id: "no-ai", label: t("AI 미포함만", "No-AI only"), icon: BadgeCheck, active: noAiOnly, onSelect: () => updateParam((next) => {
      if (noAiOnly) next.delete("containsAi");
      else next.set("containsAi", "false");
    }) },
    { id: "commercial", label: t("상업 이용 허용", "Commercial OK"), icon: ShieldCheck, active: commercialOnly, onSelect: () => updateParam((next) => {
      if (commercialOnly) next.delete("commercial");
      else next.set("commercial", "true");
    }) },
  ];
  const more: MoreItem[] = [
    { label: t("이름으로 찾기", "Find by name"), icon: Search, opensPanel: true, onSelect: () => setSearchOpen(true) },
    ...sortOptions.map((option) => ({
      id: `sort-${option.id}`, label: option.label, icon: ArrowDownWideNarrow, active: activeSort === option.id,
      onSelect: () => updateParam((next) => {
        if (option.id === "newest") next.delete("sort");
        else next.set("sort", option.id);
      }),
    })),
    { label: t("자세한 카드", "Detailed cards"), icon: LayoutGrid, active: detailedCards, onSelect: () => setDetailedCards(!detailedCards) },
    { label: t("숫자로 보기", "By the numbers"), icon: ChartPie, active: numbersOpen, onSelect: () => setNumbersOpen(!numbersOpen) },
    { label: copiedLink ? t("링크 복사됨", "Copied") : t("스토어 링크 복사", "Copy link"), icon: copiedLink ? Check : Copy, onSelect: () => void handleCopyStoreLink() },
    { label: t("카탈로그 CSV", "Export catalog CSV"), icon: FileSpreadsheet, disabled: displayedItems.length === 0, onSelect: handleExportCatalogCsv },
    { label: t("마켓 홈", "Market home"), icon: Store, to: "/market" },
    { label: t("내 소재", "My assets"), icon: Library, to: "/market/library" },
    { label: t("장바구니", "Cart"), icon: ShoppingCart, to: "/market/cart" },
  ];
  const storefrontSearch = searchParams.toString();
  const returnTo = `/market/creator/${encodeURIComponent(parsedPublisher)}${storefrontSearch ? `?${storefrontSearch}` : ""}`;

  return (
    <Container size="wide" className="market-store py-2 sm:py-5">
      <nav className="market-detail-head__bar" aria-label={t("마켓", "Market")}>
        <Link href="/market/browse" className="market-detail-head__back" aria-label={t("목록 · 전체 마켓으로 돌아가기", "List · Back to all market resources")}>
          <ArrowLeft size={20} aria-hidden="true" />
          <span aria-hidden="true">{t("목록", "List")}</span>
        </Link>
        <MoreMenu label={t("더보기", "More")} items={more} />
      </nav>

      <header className="market-store__head">
        {hasValidImageAvatar && resolvedPublisher.avatar ? (
          <img
            src={resolvedPublisher.avatar}
            alt=""
            className="market-store__face"
            onError={() => setFailedAvatarUrl(resolvedPublisher.avatar)}
          />
        ) : (
          <span
            aria-hidden="true"
            className={cn(
              "market-store__face",
              parsedPublisher === OFFICIAL_PUBLISHER_ID && "market-store__face--official bg-accent/15 text-accent",
              parsedPublisher === VERIFIED_CC0_PUBLISHER_ID && "market-store__face--cc0 bg-cool/15 text-cool",
            )}
          >
            {resolvedPublisher.name.slice(0, 2).toUpperCase()}
          </span>
        )}
        <h1>
          {resolvedPublisher.name}
        </h1>
        {isOfficial ? (
          <span className="market-store__official" title={t("공식 스타터 배급자", "Official Starter Publisher")}>
            <BadgeCheck size={22} aria-hidden="true" />
            <span className="sr-only">{t("공식 스타터 배급자", "Official Starter Publisher")}</span>
          </span>
        ) : null}
        <div className="market-store__head-actions">
          {!isOfficial ? (
            <Link
              href={`/u/${encodeURIComponent(parsedPublisher)}`}
              className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1.5 [word-break:keep-all]" })}
            >
              <User className="size-4 shrink-0" aria-hidden="true" />
              <span>{t("작가 프로필", "Creator profile")}</span>
            </Link>
          ) : null}
          {!isOfficial && viewerUserId !== parsedPublisher ? (
            <Link
              href={`/messages/new?${new URLSearchParams({
                to: parsedPublisher,
                name: resolvedPublisher.name,
                category: "general",
                contextType: "general",
                contextLabel: resolvedPublisher.name,
              }).toString()}`}
              className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1.5 [word-break:keep-all]" })}
            >
              <MailPlus className="size-4 shrink-0" aria-hidden="true" />
              <span>{t("문의하기", "Message")}</span>
            </Link>
          ) : null}
          <button
            type="button"
            disabled={isFollowPending(parsedPublisher)}
            aria-pressed={following}
            aria-label={following ? t("팔로잉 중", "Following") : t("배급자 팔로우", "Follow creator")}
            onClick={() =>
              toggleFollowCreator({
                id: parsedPublisher,
                name: resolvedPublisher.name,
                avatar: resolvedPublisher.avatar,
              })
            }
            className={buttonClass({ variant: following ? "outline" : "solid", size: "sm", className: "min-h-11 gap-1.5 [word-break:keep-all]" })}
          >
            {following ? <UserCheck className="size-4" aria-hidden="true" /> : <UserPlus className="size-4" aria-hidden="true" />}
            {following ? t("팔로잉", "Following") : t("팔로우", "Follow")}
          </button>
        </div>
      </header>
      {followError ? (
        <p
          role="alert"
          data-testid="market-storefront-follow-error"
          className="m-0 rounded-xl border border-bad/40 bg-bad/10 px-3.5 py-2.5 text-xs leading-5 text-bad [word-break:keep-all]"
        >
          {followError}
        </p>
      ) : null}

      <AtelierPageVisualHero
        {...storefrontHero}
        testId="market-creator-storefront-visual-hero"
        actions={
          <AtelierDockedMediaDeck
            ko={isKo}
            reel={FLOW_ATELIER_SHOWCASE_REELS_10[0]}
            visualCard={GEMINI_ULTRA_STUDIO_VIGNETTES_16[0]}
            testIdPrefix="market-storefront-media"
          />
        }
      />

      {numbersOpen ? (
        <section className="market-store__numbers" aria-label={t("이 상점의 숫자", "Store numbers")}>
          <p>{t("공개된 소재 정보에서 센 값이에요.", "Counted from published resource data.")}</p>
          {[
            { id: "commercial", label: t("상업 가능", "Commercial-ready"), value: stats.commercialCount },
            { id: "no-ai", label: t("AI 없음", "No AI"), value: stats.noAiCount },
            ...[...stats.byKind.entries()].map(([kind, count]) => ({ id: kind as string, label: marketKindMeta(kind).label, value: count })),
          ].map((row) => (
            <div key={row.id} className="market-store__bar">
              <span>{row.label}</span>
              <meter min={0} max={Math.max(1, stats.loadedCount)} value={row.value} aria-label={row.label} />
              <strong>{row.value}<small>/{stats.loadedCount}{page.hasMore ? "+" : ""}</small></strong>
            </div>
          ))}
          <SurfaceTelemetryAudioHud
            testId="market-storefront-telemetry-hud"
            locale={isKo ? "ko" : "en"}
            title={t("라이선스와 AI", "License and AI")}
            summaryBadge={t(`표시 ${displayedItems.length}건`, `${displayedItems.length} shown`)}
            segments={[
              { id: "commercial", label: t("상업 가능", "Commercial-ready"), value: stats.commercialCount, tone: "good" },
              { id: "noai", label: t("AI 미포함", "No-AI"), value: stats.noAiCount, tone: "accent" },
              { id: "shown", label: t("현재 표시", "Displayed"), value: displayedItems.length, tone: "cool" },
            ]}
          />
        </section>
      ) : null}

      <div className="market-store__pick">
        <MoreMenu label={t(`고르기: ${pickLabel}`, `Filter: ${pickLabel}`)} text={pickLabel} items={picks} />
        {searchOpen || activeSearch ? (
          <form
            role="search"
            onSubmit={(event) => {
              event.preventDefault();
              updateParam((next) => {
                const trimmed = searchDraft.trim();
                if (trimmed) next.set("q", trimmed);
                else next.delete("q");
              });
            }}
          >
            <Search size={18} aria-hidden="true" />
            <input
              ref={focusOnOpen}
              type="search"
              value={searchDraft}
              onChange={(event) => setSearchDraft(event.target.value)}
              maxLength={CREATOR_MARKETPLACE_RESOURCE_QUERY_SEARCH_MAX_CHARACTERS}
              aria-label={t("배급자 스토어 내 검색", "Search within creator storefront")}
              placeholder={t("소재 이름", "Resource name")}
              className="text-base sm:text-sm"
            />
            <button
              type="button"
              onClick={() => {
                setSearchDraft("");
                setSearchOpen(false);
                updateParam((next) => next.delete("q"));
              }}
              aria-label={t("스토어 검색어 지우기", "Clear storefront search")}
              className="inline-flex min-h-11 min-w-11 items-center justify-center"
            >
              <X size={18} aria-hidden="true" />
            </button>
          </form>
        ) : null}
      </div>

      {page.stale ? (
        <StaleNoticeBar
          savedAt={page.staleSavedAt ?? undefined}
          onRetry={page.reload}
          className="mt-4 flex flex-wrap items-center gap-x-2.5 gap-y-1 rounded-xl border border-warn/40 bg-warn/10 px-3 py-2 text-xs text-fg-2"
        />
      ) : null}

      {page.loading ? (
        <div
          aria-hidden="true"
          className="market-cover-grid"
        >
          {Array.from({ length: 8 }, (_, index) => (
            <div
              key={index}
              className="skeleton aspect-square rounded-2xl"
            />
          ))}
        </div>
      ) : page.error ? (
        <div
          role="status"
          className="py-16 text-center"
        >
          <p className="text-sm font-bold text-fg">
            {t("배급자 카탈로그를 불러오지 못했어요", "Could not load creator catalog")}
          </p>
          <p className="mt-1 text-sm text-fg-2">{page.error}</p>
          <button
            type="button"
            onClick={page.reload}
            className={buttonClass({ variant: "outline", size: "sm", className: "mt-4 min-h-11 gap-1.5" })}
          >
            <RefreshCw className="size-3.5" aria-hidden="true" />
            {t("다시 시도", "Try again")}
          </button>
        </div>
      ) : page.items.length === 0 ? (
        <div className="py-16 text-center">
          <Store size={36} className="mx-auto text-fg-3" aria-hidden="true" />
          <p className="mt-3 text-sm font-bold text-fg">
            {t("조건에 맞는 공개 패키지가 없어요", "No public packages match these filters")}
          </p>
          {(activeKind || activeSearch || noAiOnly || commercialOnly) ? (
            <button
              type="button"
              onClick={() => {
                setSearchDraft("");
                setSearchParams(new URLSearchParams(), { replace: true });
              }}
              className={buttonClass({ variant: "outline", size: "sm", className: "mt-4 min-h-11" })}
            >
              {t("스토어 필터 초기화", "Reset storefront filters")}
            </button>
          ) : null}
        </div>
      ) : detailedCards ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {displayedItems.map((record) => (
            <MarketResourceCard
              key={record.id}
              record={record}
              returnTo={returnTo}
              onQuickPreview={onQuickPreview ?? setQuickPreviewRecord}
            />
          ))}
        </div>
      ) : (
        <MarketCoverGrid label={t("소재", "Resources")}>
          {displayedItems.map((record) => <li key={record.id}><MarketCoverTile record={record} returnTo={returnTo} /></li>)}
        </MarketCoverGrid>
      )}

      {page.loadMoreError && !page.stale ? (
        <div
          role="alert"
          className="mt-4 flex flex-wrap items-center justify-center gap-3 rounded-xl border border-warn/40 bg-warn/10 px-4 py-3 text-xs text-fg [word-break:keep-all]"
        >
          <span>{page.loadMoreError}</span>
          <button
            type="button"
            onClick={page.loadMore}
            disabled={page.loadingMore}
            className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1.5" })}
          >
            <RefreshCw
              className={cn("size-3.5", page.loadingMore && "animate-spin motion-reduce:animate-none")}
              aria-hidden="true"
            />
            {t("다시 불러오기", "Try loading again")}
          </button>
        </div>
      ) : page.hasMore && !page.stale ? (
        <div className="flex justify-center">
          <button
            type="button"
            onClick={page.loadMore}
            disabled={page.loadingMore}
            className={buttonClass({ variant: "outline", size: "md", className: "min-h-11 gap-1.5" })}
          >
            {page.loadingMore ? <RefreshCw className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : null}
            {page.loadingMore ? t("불러오는 중", "Loading") : t("더 보기", "Show more")}
          </button>
        </div>
      ) : null}

      <MarketRecentlyViewedStrip />
      <MarketQuickPreviewDialog
        record={quickPreviewRecord}
        items={displayedItems}
        onPreview={setQuickPreviewRecord}
        returnTo={returnTo}
        onClose={() => setQuickPreviewRecord(null)}
      />
    </Container>
  );
}
