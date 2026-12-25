import { QueryInput } from "@/shared/components/QueryInput";
import {
  ArrowUpRight,
  Calculator,
  ChevronDown,
  FileSpreadsheet,
  Film,
  Headphones,
  Plus,
  Search,
  Wand2,
} from "lucide-react";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";
import { StatePicture } from "@/domains/auth/public/StatePicture";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { SellerScreenMenu } from "../components/SellerScreenMenu";
import { useTaskScreen } from "@/shared/components/use-task-screen";

import { MarketFitVisualHeroStrip } from "../components/MarketFitVisualHeroStrip";
import { MarketGroupBuyCard } from "../components/MarketGroupBuyCard";
import { MarketNavHeader } from "../components/MarketNavHeader";
import { marketSellerMoreItems } from "../components/market-seller-more";
import { MarketSellerDashboard } from "../components/MarketSellerDashboard";
import { MarketSellerListingCard } from "../components/MarketSellerListingCard";
import { MarketplaceSellerSettlementPanel } from "../components/MarketplaceSellerSettlementPanel";
import { SellerSettlementVisualWaterfall } from "../components/SellerSettlementVisualWaterfall";
import { useMarketGroupBuy } from "../hooks/use-market-group-buy";
import { useMarketSeller } from "../hooks/use-market-seller";
import { MarketCreatorRevenueCalculator, type CreatorTier } from "../models/market-creator-revenue-calculator";
import { ownedListingIdsForBuyer, syncSucceededGroupBuyOwnership } from "../models/market-group-buy";
import { marketKindMeta } from "../models/market-kind";
import { buildSellerListingsCsv } from "../models/market-seller-listings-csv";
import "../components/market-library-experience.css";

import { requestAuthModalOpen } from "@/domains/auth/public/session/auth-modal-intent";
import {
  ATELIER_ECOSYSTEM_PAGE_HEROES_24,
  ATELIER_ECOSYSTEM_SHOWCASE_8,
  NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4,
  NOTEBOOKLM_ECOSYSTEM_VIDEO_OVERVIEWS_5,
} from "@/shared/audio/atelier-ecosystem-media-packs";
import {
  ATELIER_ULTRA_PAGE_HEROES_24,
  FLOW_ATELIER_SHOWCASE_REELS_10,
  NOTEBOOKLM_ATLAS_SLIDES_4,
} from "@/shared/audio/atelier-ultra-media-packs";
import { AtelierDockedMediaDeck } from "@/shared/components/AtelierDockedMediaDeck";
import { NowCard } from "@/shared/components/layout/NowCard";
import { deriveNowCard } from "@/shared/components/layout/now-card-model";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { Container } from "@/shared/components/section";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useI18n } from "@/shared/lib/i18n";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import Link from "@/shared/navigation/router-link";
import { useDocumentTitle, useMetaDescription } from "@/shared/seo/use-document-title";

const LazyStudioMarketplaceSellerPanel = lazyRetry(
  () => import("@/domains/creator/public/marketplace-seller-panel").then((m) => ({ default: m.StudioMarketplaceSellerPanel })),
  "StudioMarketplaceSellerPanel",
);
const SELLER_HERO_PREVIEW = ATELIER_ECOSYSTEM_PAGE_HEROES_24["market-seller"];
const SELLER_HERO = ATELIER_ULTRA_PAGE_HEROES_24["market-seller-counter"];
const SELLER_PACKAGING_ART =
  ATELIER_ECOSYSTEM_SHOWCASE_8.find((item) => item.id === "ecosystem-seller-packaging") ??
  ATELIER_ECOSYSTEM_SHOWCASE_8[3];
const SELLER_AUDIO_GUIDE =
  NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4.find((item) => item.id === "guide-production-serialization") ??
  NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4[0];
const SELLER_VIDEO_OVERVIEW =
  NOTEBOOKLM_ECOSYSTEM_VIDEO_OVERVIEWS_5.find((item) => item.id === "nbvid-market-fit-collab") ??
  NOTEBOOKLM_ECOSYSTEM_VIDEO_OVERVIEWS_5[2];
const SELLER_VIDEO_CAPTIONS_SRC = "/audio/notebooklm-guides/guide-market-fit-collab.vtt";
const MEDIA_KIT_BTN_CLASS =
  "inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all]";

function daysUntilFromToday(iso: string): number {
  const target = new Date(iso);
  const now = new Date();
  const dayStart = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  return Math.round((dayStart(target) - dayStart(now)) / 86_400_000);
}

export function MarketSellerPage() {
  const bt = useBilingual("MarketSellerPage");
  const lang = useI18n((state) => state.lang);
  const isKo = lang.startsWith("ko");
  useDocumentTitle(bt("포인트 판매 · 공동구매 · 소재 마켓", "Point sales & group buys · Material Market"));
  useMetaDescription(
    bt(
      "창작자가 직접 등록한 소재를 활동 포인트로 구매하고, 공동구매로 함께 확정하는 공간이에요.",
      "Buy creator-listed materials with activity points, or confirm them together through group buys.",
    ),
  );

  const seller = useMarketSeller();
  const groupBuy = useMarketGroupBuy();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const listingQuery = searchParams.get("listingQ") ?? "";
  const listingKind = searchParams.get("listingKind") ?? "all";

  const defaultScreen =
    location.hash === "#seller-group-buys"
      ? "group-buys"
      : location.hash === "#seller-revenue-simulator"
        ? "simulator"
        : location.hash === "#seller-tools"
          ? "manage"
          : "listings";
  const { activeScreen } = useTaskScreen({
    ids: ["listings", "group-buys", "manage", "simulator"] as const,
    defaultScreen,
  });

  function actionHref(href: string) {
    const target = new URL(href, "https://toonstudio.invalid");
    if (target.pathname !== "/market/seller" && !href.startsWith("#")) return href;
    const screen =
      target.hash === "#seller-group-buys"
        ? "group-buys"
        : target.hash === "#seller-revenue-simulator"
          ? "simulator"
          : target.hash === "#seller-tools"
            ? "manage"
            : null;
    if (!screen) return href;
    const params = new URLSearchParams(location.search);
    params.set("view", screen);
    return `${location.pathname}?${params}${target.hash}`;
  }

  const updateListingParams = (patch: { q?: string; kind?: string }) => {
    const next = new URLSearchParams(searchParams);
    const nextQ = patch.q ?? listingQuery;
    const nextKind = patch.kind ?? listingKind;
    if (!nextQ.trim()) next.delete("listingQ");
    else next.set("listingQ", nextQ);
    if (!nextKind || nextKind === "all") next.delete("listingKind");
    else next.set("listingKind", nextKind);
    setSearchParams(next, { replace: true });
  };

  const [revision, setRevision] = useState(0);
  const [studioDraftOpen, setStudioDraftOpen] = useState(false);
  const [activeMediaKit, setActiveMediaKit] = useState<"video" | "audio" | null>(null);
  const [simPriceKrw, setSimPriceKrw] = useState(15_000);
  const [simTier, setSimTier] = useState<CreatorTier>("standard-creator");
  const [simBoostTipKrw, setSimBoostTipKrw] = useState(0);
  const revenueCalculator = useMemo(() => new MarketCreatorRevenueCalculator(), []);
  const settlementBreakdown = useMemo(
    () =>
      revenueCalculator.calculate({
        priceKrw: simPriceKrw,
        creatorTier: simTier,
        boostTipKrw: simBoostTipKrw,
      }),
    [revenueCalculator, simBoostTipKrw, simPriceKrw, simTier],
  );
  const refreshAll = useCallback(() => {
    seller.refresh();
    groupBuy.refresh();
    setRevision((value) => value + 1);
  }, [seller, groupBuy]);

  const viewerId = seller.sellerId;
  useEffect(() => {
    if (!viewerId) return;
    if (syncSucceededGroupBuyOwnership(viewerId) > 0) {
      setRevision((value) => value + 1);
    }
  }, [groupBuy.campaigns, viewerId]);

  const ownedIds = useMemo(() => {
    void revision;
    return ownedListingIdsForBuyer(viewerId, groupBuy.campaigns);
  }, [groupBuy.campaigns, revision, viewerId]);

  const filteredListings = useMemo(() => {
    const needle = listingQuery.trim().toLowerCase();
    return seller.allListings.filter((item) => {
      if (listingKind !== "all" && item.kind !== listingKind) return false;
      if (!needle) return true;
      return `${item.title} ${item.description} ${item.sellerName} ${item.kind}`
        .toLowerCase()
        .includes(needle);
    });
  }, [listingKind, listingQuery, seller.allListings]);

  const listingKinds = useMemo(
    () => Array.from(new Set(seller.allListings.map((item) => item.kind))),
    [seller.allListings],
  );

  const handleExportCsv = () => {
    if (filteredListings.length === 0) return;
    const csv = buildSellerListingsCsv(filteredListings, isKo);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `toonstudio-seller-listings-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 500);
  };

  const listingById = useMemo(
    () => new Map(seller.allListings.map((listing) => [listing.id, listing])),
    [seller.allListings],
  );
  const visibleCampaigns = groupBuy.campaigns.slice(0, 12);

  const nowCard = useMemo(() => {
    if (!viewerId) return null;
    const openMine = seller.myCampaigns
      .filter((campaign) => campaign.status === "open")
      .sort((a, b) => new Date(a.deadlineAt).getTime() - new Date(b.deadlineAt).getTime());
    const activeCampaign = openMine.find((campaign) => campaign.participations.length > 0);
    const nearestCampaign = openMine[0];
    const campaignTitle = (campaign: { readonly listingId: string }) =>
      listingById.get(campaign.listingId)?.title ?? bt("내 리스팅", "My listing");
    const card = deriveNowCard(
      {
        resume: activeCampaign
          ? {
              href: "#seller-group-buys",
              projectTitle: campaignTitle(activeCampaign),
              summary: bt(
                `${campaignTitle(activeCampaign)} 공동구매에 ${activeCampaign.participations.length}명이 참여 중이에요.`,
                `${activeCampaign.participations.length} buyer(s) have joined the group buy for ${campaignTitle(activeCampaign)}.`,
              ),
              progress: bt(
                `참여 ${activeCampaign.participations.length}명 · 목표 ${activeCampaign.targetCount}명`,
                `${activeCampaign.participations.length} joined · target ${activeCampaign.targetCount}`,
              ),
            }
          : null,
        deadline: nearestCampaign
          ? {
              href: "#seller-group-buys",
              label: bt(`${campaignTitle(nearestCampaign)} 공동구매`, `Group buy for ${campaignTitle(nearestCampaign)}`),
              daysUntil: daysUntilFromToday(nearestCampaign.deadlineAt),
            }
          : null,
        recommendation:
          seller.myListings.length > 0 && openMine.length === 0
            ? {
                href: "#seller-tools",
                title: bt("새 공동구매를 열어 보세요", "Open a new group buy"),
                reason: bt(
                  "진행 중인 공동구매가 없어요. 판매 중인 리스팅에 공동구매를 열면 목표 인원이 모일 때 함께 확정돼요.",
                  "No group buy is running. Open one on a listed item and it confirms when the target joins.",
                ),
              }
            : null,
        hasProject: seller.myListings.length > 0,
        startHref: "#seller-tools",
        allClearHref: "#seller-tools",
      },
      bt,
    );
    return card && card.ruleId !== "start" && card.ruleId !== "all-clear" ? card : null;
  }, [viewerId, seller.myCampaigns, seller.myListings.length, listingById, bt]);

  return (
    <Container size="wide" className="market-library-page py-4 [word-break:keep-all] sm:py-6">
      <SceneHead
        scene="signboard"
        size="strip"
        title={bt("판매자 센터", "Seller center")}
        corner={<MarketNavHeader className="mb-0" />}
        action={{ label: bt("소재 등록", "Register asset"), icon: Plus, to: "/market/publish" }}
        moreLabel={bt("더보기", "More")}
        more={[
          { label: bt("명세서 만들기", "Build a manifest"), icon: Wand2, to: "/market/publish?section=publish#market-publish-preparation" },
          ...(viewerId ? [{ label: bt("내 스토어", "My storefront"), icon: ArrowUpRight, to: `/market/creator/${encodeURIComponent(viewerId)}` }] : []),
          ...(seller.allListings.length > 0 ? [{ id: "export-csv", label: bt("CSV 받기", "Download CSV"), icon: FileSpreadsheet, onSelect: handleExportCsv, disabled: filteredListings.length === 0 }] : []),
          ...marketSellerMoreItems(bt, "center"),
        ]}
      />

      <MarketFitVisualHeroStrip
        variant="seller"
        totalCount={seller.allListings.length}
        openCampaignCount={groupBuy.openCampaigns.length}
      />

      <PageExtra>
      <details
        data-testid="market-seller-media-kit"
        className="group/media mb-5 rounded-2xl border border-line bg-panel/70 px-3 py-1 [word-break:keep-all]"
      >
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-1 text-xs font-semibold text-fg-2 transition-colors duration-150 hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [&::-webkit-details-marker]:hidden">
          <span className="inline-flex items-center gap-2">
            <span>{bt("판매자 패키징 미디어 키트 · 동영상·오디오 브리핑", "Seller packaging media kit · video & audio briefing")}</span>
            <span className="rounded-md border border-line bg-card px-1.5 py-0.5 font-mono text-xs font-semibold text-accent tabular-nums">4</span>
          </span>
          <ChevronDown size={15} aria-hidden="true" className="shrink-0 transition-transform duration-150 group-open/media:rotate-180 motion-reduce:transition-none" />
        </summary>
        <div className="grid gap-3 border-t border-line/70 py-3">
          <div className="grid gap-3 md:grid-cols-2">
            <figure className="m-0 grid gap-2 rounded-xl border border-line bg-card p-3">
              <img src={SELLER_HERO_PREVIEW.src} alt={bt(SELLER_HERO_PREVIEW.altKo, SELLER_HERO_PREVIEW.altEn)} width={SELLER_HERO_PREVIEW.width} height={SELLER_HERO_PREVIEW.height} loading="lazy" decoding="async" className="aspect-video w-full rounded-lg bg-panel object-cover" />
              <figcaption className="grid gap-1">
                <span className="text-xs font-semibold text-accent">{bt(SELLER_HERO_PREVIEW.eyebrowKo, SELLER_HERO_PREVIEW.eyebrowEn)}</span>
                <p className="m-0 text-xs font-semibold text-fg">{bt(SELLER_HERO_PREVIEW.titleKo, SELLER_HERO_PREVIEW.titleEn)}</p>
                <p className="m-0 text-xs text-fg-2">{bt(SELLER_HERO_PREVIEW.subtitleKo, SELLER_HERO_PREVIEW.subtitleEn)}</p>
              </figcaption>
            </figure>
            <figure className="m-0 grid gap-2 rounded-xl border border-line bg-card p-3">
              <img src={SELLER_PACKAGING_ART.src} alt={bt(SELLER_PACKAGING_ART.titleKo, SELLER_PACKAGING_ART.titleEn)} width={SELLER_PACKAGING_ART.width} height={SELLER_PACKAGING_ART.height} loading="lazy" decoding="async" className="aspect-video w-full rounded-lg bg-panel object-cover" />
              <figcaption className="grid gap-1">
                <span className="text-xs font-semibold text-accent">{bt(SELLER_PACKAGING_ART.tagKo, SELLER_PACKAGING_ART.tagEn)}</span>
                <p className="m-0 text-xs font-semibold text-fg">{bt(SELLER_PACKAGING_ART.titleKo, SELLER_PACKAGING_ART.titleEn)}</p>
                <div className="flex flex-wrap gap-1.5 pt-0.5">
                  {SELLER_HERO_PREVIEW.chips.map((chip) => (
                    <span key={chip.labelEn} className="inline-flex items-center gap-1 rounded-md border border-line bg-panel px-2 py-0.5 text-xs text-fg-2">
                      <span>{bt(chip.labelKo, chip.labelEn)}</span>
                      <strong className="font-semibold text-fg">{bt(chip.valueKo, chip.valueEn)}</strong>
                    </span>
                  ))}
                </div>
              </figcaption>
            </figure>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" aria-pressed={activeMediaKit === "video"} onClick={() => setActiveMediaKit((prev) => (prev === "video" ? null : "video"))} className={`${MEDIA_KIT_BTN_CLASS} ${activeMediaKit === "video" ? "border-accent bg-accent text-on-accent" : "border-line bg-card text-fg hover:border-accent"}`}>
              <Film size={14} aria-hidden="true" />
              <span>{bt(`${SELLER_VIDEO_OVERVIEW.titleKo} (${SELLER_VIDEO_OVERVIEW.durationLabel})`, `${SELLER_VIDEO_OVERVIEW.titleEn} (${SELLER_VIDEO_OVERVIEW.durationLabel})`)}</span>
            </button>
            <button type="button" aria-pressed={activeMediaKit === "audio"} onClick={() => setActiveMediaKit((prev) => (prev === "audio" ? null : "audio"))} className={`${MEDIA_KIT_BTN_CLASS} ${activeMediaKit === "audio" ? "border-accent bg-accent text-on-accent" : "border-line bg-card text-fg hover:border-accent"}`}>
              <Headphones size={14} aria-hidden="true" />
              <span>{bt(SELLER_AUDIO_GUIDE.titleKo, SELLER_AUDIO_GUIDE.titleEn)}</span>
            </button>
          </div>
          {activeMediaKit === "video" ? (
            <div className="rounded-xl border border-line bg-card p-2.5">
              <video controls playsInline preload="none" poster={SELLER_VIDEO_OVERVIEW.posterSrc} src={SELLER_VIDEO_OVERVIEW.videoSrc} aria-label={bt(SELLER_VIDEO_OVERVIEW.titleKo, SELLER_VIDEO_OVERVIEW.titleEn)} className="aspect-video w-full rounded-lg bg-panel object-cover">
                <track kind="captions" src={SELLER_VIDEO_CAPTIONS_SRC} srcLang="ko" label={bt("한국어 자막", "Korean captions")} default />
              </video>
            </div>
          ) : null}
          {activeMediaKit === "audio" ? (
            <div className="rounded-xl border border-line bg-card p-2.5">
              <audio controls preload="none" src={SELLER_AUDIO_GUIDE.src} aria-label={bt(SELLER_AUDIO_GUIDE.titleKo, SELLER_AUDIO_GUIDE.titleEn)} className="w-full">
                <track kind="captions" src={SELLER_AUDIO_GUIDE.captionsSrc} srcLang="ko" label={bt("한국어 자막", "Korean captions")} default />
              </audio>
            </div>
          ) : null}
        </div>
      </details>
      <AtelierDockedMediaDeck
        ko={isKo}
        heroPreview={{ src: SELLER_HERO.src, alt: isKo ? SELLER_HERO.altKo : SELLER_HERO.altEn }}
        reel={FLOW_ATELIER_SHOWCASE_REELS_10[2]}
        visualCard={NOTEBOOKLM_ATLAS_SLIDES_4[0]}
        testIdPrefix="market-seller-media"
      />
      </PageExtra>

      <SellerScreenMenu
        label={bt("판매자 작업 화면", "Seller task screen")}
        items={[
          { id: "listings", label: bt("판매 리스팅", "Listings") },
          { id: "group-buys", label: bt("공동구매", "Group buys") },
          { id: "manage", label: bt("판매 관리", "Manage sales") },
          { id: "simulator", label: bt("정산 시뮬레이터", "Payout simulator") },
        ]}
        activeScreen={activeScreen}
        defaultScreen={defaultScreen}
      />
      <SurfaceTelemetryAudioHud
        testId="market-seller-telemetry-hud"
        locale={isKo ? "ko" : "en"}
        title={bt("판매자 리스팅·공동구매 활동 분포", "Seller listings & group-buy activity")}
        summaryBadge={bt(`표시 리스팅 ${filteredListings.length}건`, `${filteredListings.length} listings shown`)}
        className="mt-4"
        segments={[
          { id: "listings", label: bt("전체 리스팅", "Listings"), value: seller.allListings.length, tone: "accent" },
          { id: "groupbuys", label: bt("진행 공동구매", "Open group buys"), value: groupBuy.openCampaigns.length, tone: "good" },
          { id: "owned", label: bt("보유 교환", "Owned trades"), value: ownedIds.size, tone: "cool" },
        ]}
      />
      <div hidden={activeScreen !== "listings"}>
        <section aria-label={bt("판매자 리스팅", "Seller listings")} className="mt-8">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-bold text-fg">
              {bt("판매자 리스팅", "Seller listings")}{" "}
              <span className="numeral tnum text-sm text-fg-3">{seller.allListings.length}</span>
            </h2>
          </div>

          {seller.allListings.length > 0 ? (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <label className="relative min-w-0 flex-1 sm:max-w-xs">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-fg-3" aria-hidden="true" />
                <QueryInput
                  type="search"
                  data-testid="seller-listings-search"
                  value={listingQuery}
                  onChange={(event) => updateListingParams({ q: event.target.value })}
                  placeholder={bt("제목·판매자·설명 검색", "Search title, seller, or description")}
                  aria-label={bt("제목·판매자·설명 검색", "Search title, seller, or description")}
                  className="min-h-11 w-full rounded-xl border border-line bg-card pl-8 pr-3 text-base text-fg outline-none focus:border-accent sm:text-sm"
                />
              </label>
              <select
                data-testid="seller-listings-kind"
                value={listingKind}
                onChange={(event) => updateListingParams({ kind: event.target.value })}
                aria-label={bt("리스팅 종류 필터", "Filter listing kind")}
                className="min-h-11 rounded-xl border border-line bg-card px-3 text-base text-fg outline-none focus:border-accent sm:text-sm"
              >
                <option value="all">{bt("모든 종류", "All kinds")}</option>
                {listingKinds.map((kind) => (
                  <option key={kind} value={kind}>{marketKindMeta(kind).label}</option>
                ))}
              </select>
            </div>
          ) : null}

          {seller.allListings.length === 0 ? (
            <StatePicture className="mt-6" art="basket" title={bt("아직 등록된 판매 리스팅이 없어요", "No seller listings yet")} />
          ) : filteredListings.length === 0 ? (
            <div className="mt-4 rounded-2xl border border-dashed border-line bg-panel p-8 text-center">
              <p className="text-sm text-fg-2">{bt("조건에 맞는 판매 리스팅이 없어요.", "No listings match these filters.")}</p>
              <button
                type="button"
                onClick={() => updateListingParams({ q: "", kind: "all" })}
                className={buttonClass({ variant: "outline", size: "sm", className: "mt-3 min-h-11" })}
              >
                {bt("필터 초기화", "Reset filters")}
              </button>
            </div>
          ) : (
            <ul className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {filteredListings.map((listing) => (
                <li key={listing.id} className="min-w-0">
                  <MarketSellerListingCard
                    listing={listing}
                    viewerId={viewerId}
                    owned={ownedIds.has(listing.id)}
                    onChanged={refreshAll}
                  />
                </li>
              ))}
            </ul>
          )}
        </section>

        {nowCard ? (
          <div className="mt-8">
            <NowCard
              eyebrow={bt("지금 할 일", "Do this now")}
              title={nowCard.title}
              reason={nowCard.reason}
              progress={nowCard.progress}
              tone={nowCard.tone}
              dismissible={nowCard.dismissible}
              action={(
                <Link href={actionHref(nowCard.href)} className={buttonClass({ variant: "solid", size: "md", className: "min-h-11" })}>
                  {nowCard.actionLabel}
                </Link>
              )}
            />
          </div>
        ) : null}
      </div>

      <div hidden={activeScreen !== "group-buys"}>
        <section id="seller-group-buys" aria-label={bt("공동구매", "Group buys")} className="mt-10 scroll-mt-24">
          <h2 className="text-lg font-bold text-fg">
            {bt("공동구매", "Group buys")}{" "}
            <span className="numeral tnum text-sm text-fg-3">{groupBuy.openCampaigns.length}</span>
            <span className="ml-1 text-sm font-medium text-fg-3">{bt("진행 중", "open")}</span>
          </h2>
          <p className="mt-1 text-xs leading-5 text-fg-3">
            {bt(
              "참여 시 포인트 예약 → 목표 달성 즉시 확정(미달 시 100% 자동 환불).",
              "Points reserve on join → auto-confirms at target (100% refund if unmet).",
            )}
          </p>
          {groupBuy.campaigns.length === 0 ? (
            <p className="mt-4 rounded-xl border border-line bg-panel px-4 py-3 text-sm text-fg-2">
              {bt("아직 공동구매가 없어요. 판매자가 리스팅에 공동구매를 열면 여기에 표시돼요.", "No group buys yet. They appear here when a seller opens one on a listing.")}
            </p>
          ) : (
            <ul className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
              {visibleCampaigns.map((campaign) => (
                <li key={campaign.id} className="min-w-0">
                  <MarketGroupBuyCard
                    campaign={campaign}
                    listing={listingById.get(campaign.listingId) ?? null}
                    viewerId={viewerId}
                    viewerName={seller.sellerName}
                    onChanged={refreshAll}
                  />
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <div hidden={activeScreen !== "simulator"}>
        <section
          id="seller-revenue-simulator"
          aria-label={bt("유료 전환 시 창작자 정산 시뮬레이터", "Creator payout simulator for paid mode")}
          className="mt-10 rounded-2xl border border-line bg-card p-5 sm:p-6"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <Calculator className="size-4 text-accent" aria-hidden="true" />
                <h2 className="text-base font-bold text-fg sm:text-lg">
                  {bt("유료 운영 전환 시 예상 정산 시뮬레이터", "Creator payout simulator for paid operation")}
                </h2>
              </div>
              <p className="mt-1 max-w-2xl text-xs leading-relaxed text-fg-3">
                {bt(
                  "현재는 활동 포인트 체제이며, 유료 전환 시 플랫폼·PG(3.3%)·원천징수(3.3%) 공제 후 실수령액을 계산해요.",
                  "Currently point-based; simulates net payout after platform fee, 3.3% PG fee, and 3.3% withholding tax.",
                )}
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {([5_000, 15_000, 35_000, 59_000] as const).map((presetPrice) => (
                <button
                  key={presetPrice}
                  type="button"
                  aria-pressed={simPriceKrw === presetPrice}
                  onClick={() => setSimPriceKrw(presetPrice)}
                  className={buttonClass({
                    variant: simPriceKrw === presetPrice ? "solid" : "outline",
                    size: "sm",
                    className: "min-h-11 text-xs tabular-nums [word-break:keep-all]",
                  })}
                >
                  {revenueCalculator.formatKrw(presetPrice)}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-4 grid gap-4 lg:grid-cols-3">
            <label className="block rounded-xl border border-line bg-panel/60 p-3.5 text-xs font-semibold text-fg">
              {bt("시뮬레이션 판매가 (원)", "Simulated listing price (KRW)")}
              <input
                type="number"
                min={0}
                max={10_000_000}
                step={500}
                value={simPriceKrw}
                onChange={(event) =>
                  setSimPriceKrw(Math.max(0, Math.min(10_000_000, Math.floor(Number(event.target.value) || 0))))
                }
                className="numeral tnum mt-2 min-h-11 w-full rounded-lg border border-line bg-card px-3 text-base tabular-nums text-fg sm:text-sm"
              />
            </label>

            <div className="rounded-xl border border-line bg-panel/60 p-3.5">
              <p className="text-xs font-semibold text-fg">{bt("창작자 수수료 등급", "Creator fee tier")}</p>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  aria-pressed={simTier === "standard-creator"}
                  onClick={() => setSimTier("standard-creator")}
                  className={buttonClass({
                    variant: simTier === "standard-creator" ? "solid" : "outline",
                    size: "sm",
                    className: "min-h-11 text-xs [word-break:keep-all]",
                  })}
                >
                  {bt("일반 (수수료 20%)", "Standard (20%)")}
                </button>
                <button
                  type="button"
                  aria-pressed={simTier === "pro-partner"}
                  onClick={() => setSimTier("pro-partner")}
                  className={buttonClass({
                    variant: simTier === "pro-partner" ? "solid" : "outline",
                    size: "sm",
                    className: "min-h-11 text-xs [word-break:keep-all]",
                  })}
                >
                  {bt("프로 파트너 (10%)", "Pro Partner (10%)")}
                </button>
              </div>
            </div>

            <label className="block rounded-xl border border-line bg-panel/60 p-3.5 text-xs font-semibold text-fg">
              {bt("팬 응원 팁 · Creator Boost (원)", "Fan boost tip (KRW)")}
              <input
                type="number"
                min={0}
                max={1_000_000}
                step={1000}
                value={simBoostTipKrw}
                onChange={(event) =>
                  setSimBoostTipKrw(Math.max(0, Math.min(1_000_000, Math.floor(Number(event.target.value) || 0))))
                }
                className="numeral tnum mt-2 min-h-11 w-full rounded-lg border border-line bg-card px-3 text-base tabular-nums text-fg sm:text-sm"
              />
            </label>
          </div>

          <dl className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-xl border border-accent/40 bg-accent/10 p-3.5">
              <dt className="text-xs font-semibold text-fg-2">
                {bt("예상 창작자 실수령액", "Estimated net creator payout")}
              </dt>
              <dd className="numeral tnum mt-1 text-lg font-extrabold text-fg" data-testid="seller-sim-net-payout">
                {revenueCalculator.formatKrw(settlementBreakdown.netCreatorPayoutKrw)}
              </dd>
              <p className="numeral tnum mt-0.5 text-xs font-semibold text-accent">
                {bt(
                  `실효 정산율 ${settlementBreakdown.creatorEffectiveTakeRatePercent}%`,
                  `Effective take rate ${settlementBreakdown.creatorEffectiveTakeRatePercent}%`,
                )}
              </p>
            </div>
            <div className="rounded-xl border border-line bg-panel/40 p-3.5">
              <dt className="text-xs font-semibold text-fg-3">
                {bt(`플랫폼 수수료 (${settlementBreakdown.platformFeeRatePercent}%)`, `Platform fee (${settlementBreakdown.platformFeeRatePercent}%)`)}
              </dt>
              <dd className="numeral tnum mt-1 text-sm font-bold text-fg">
                -{revenueCalculator.formatKrw(settlementBreakdown.platformFeeKrw)}
              </dd>
            </div>
            <div className="rounded-xl border border-line bg-panel/40 p-3.5">
              <dt className="text-xs font-semibold text-fg-3">
                {bt("PG 결제대행 수수료 (3.3%)", "PG processing fee (3.3%)")}
              </dt>
              <dd className="numeral tnum mt-1 text-sm font-bold text-fg">
                -{revenueCalculator.formatKrw(settlementBreakdown.pgFeeKrw)}
              </dd>
            </div>
            <div className="rounded-xl border border-line bg-panel/40 p-3.5">
              <dt className="text-xs font-semibold text-fg-3">
                {bt("원천징수 세액 (3.3%)", "Withholding tax (3.3%)")}
              </dt>
              <dd className="numeral tnum mt-1 text-sm font-bold text-fg">
                -{revenueCalculator.formatKrw(settlementBreakdown.withholdingTaxKrw)}
              </dd>
            </div>
          </dl>
          <SellerSettlementVisualWaterfall breakdown={settlementBreakdown} isKo={isKo} />
        </section>
      </div>

      <div hidden={activeScreen !== "manage"}>
        <section
          id="seller-tools"
          aria-label={bt("판매 관리", "Seller tools")}
          className="mt-10 border-t border-line pt-8"
        >
          <h2 className="text-lg font-bold text-fg">{bt("판매 관리", "Seller tools")}</h2>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-panel px-4 py-3 text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
            <p className="m-0 max-w-2xl">
              {bt(
                "아래 리스팅·공동구매 도구는 이 브라우저에서 활동 포인트로 체험하는 로컬 미리보기예요. 실제 서버 소재 게시·버전 관리는 소재 등록과 패키지 관리에서, 실제 원화(KRW) 판매 정산은 아래 서버 정산 패널에서 확인하세요.",
                "The listing and group-buy tools below are local activity-point sandbox previews stored in this browser. Use Register asset and Package management for live server publishing, and the server payout panel below for live KRW settlements.",
              )}
            </p>
            <div className="flex flex-wrap gap-2">
              <Link href="/market/publish" className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}>
                {bt("서버 소재 등록", "Live publish")}
              </Link>
              <Link href="/market/manage" className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}>
                {bt("서버 패키지 관리", "Live packages")}
              </Link>
            </div>
          </div>
          {viewerId ? (
            <>
              <div className="mt-4">
                <p className="mb-2 text-xs font-semibold text-fg-3">
                  {bt("로컬 포인트 판매대·공동구매 미리보기 (이 브라우저 저장)", "Local activity-point listing & group-buy sandbox (browser only)")}
                </p>
                <MarketSellerDashboard surface={seller} onChanged={refreshAll} />
              </div>
              <div className="mt-6 border-t border-line pt-6">
                <p className="mb-2 text-xs font-semibold text-fg-3">
                  {bt("실제 서버 원화(KRW) 판매 정산", "Live server KRW settlement")}
                </p>
                <MarketplaceSellerSettlementPanel enabled={activeScreen === "manage"} />
              </div>
            </>
          ) : (
            <div className="mt-4 rounded-2xl border border-line bg-card p-8 text-center">
              <h3 className="text-base font-bold text-fg">
                {bt("로그인하면 판매자로 등록할 수 있어요", "Log in to sell as a creator")}
              </h3>
              <button
                type="button"
                onClick={() =>
                  requestAuthModalOpen({ reason: "protected-action", source: "market-seller", mode: "login" })
                }
                className={buttonClass({ variant: "solid", size: "md", className: "mt-5 min-h-11" })}
              >
                {bt("로그인하기", "Log in")}
              </button>
            </div>
          )}
        </section>
      </div>

      <details
        data-testid="market-seller-studio-submission-disclosure"
        className="group/draft mt-6 rounded-2xl border border-line bg-panel p-4"
        onToggle={(event) => {
          if (event.currentTarget.open) setStudioDraftOpen(true);
        }}
      >
        <summary
          onClick={() => setStudioDraftOpen(true)}
          className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-2 text-sm font-semibold text-fg transition-colors duration-150 hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent motion-reduce:transition-none [word-break:keep-all]"
        >
          <span>{bt("제출 전 점검", "Pre-submission check")}</span>
          <ChevronDown size={18} aria-hidden="true" className="shrink-0 transition-transform duration-150 group-open/draft:rotate-180 motion-reduce:transition-none" />
        </summary>
        {studioDraftOpen ? (
          <div className="mt-4 border-t border-line pt-4">
            {viewerId ? (
              <Suspense fallback={<p role="status" className="text-xs text-fg-2">{bt("스튜디오 소재 제출 패널을 여는 중…", "Opening studio submission panel…")}</p>}>
                <LazyStudioMarketplaceSellerPanel sellerId={viewerId} />
              </Suspense>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-card p-4 [word-break:keep-all]">
                <p className="m-0 text-xs leading-relaxed text-fg-2">
                  {bt(
                    "제출 전 점검 패널은 로그인한 창작자 계정에서만 열 수 있어요.",
                    "Sign in with your creator account to open the pre-submission check panel.",
                  )}
                </p>
                <button
                  type="button"
                  onClick={() =>
                    requestAuthModalOpen({
                      reason: "protected-action",
                      source: "market-seller-submission",
                      mode: "login",
                    })
                  }
                  className={buttonClass({ variant: "solid", size: "sm", className: "min-h-11" })}
                >
                  {bt("로그인하고 점검 열기", "Sign in to open check")}
                </button>
              </div>
            )}
          </div>
        ) : null}
      </details>

      <PageExtra>
        <p className="m-0 text-sm leading-relaxed text-fg-2 [word-break:keep-all]">
          {bt("로컬 활동 포인트 판매대와 공동구매를 관리하며, 서버 게시 소재는 소재 등록·패키지 관리에서 다뤄요.", "Manage local activity-point listings and group buys here, and server assets in Register asset and Package management.")}
        </p>
      </PageExtra>
    </Container>
  );
}
