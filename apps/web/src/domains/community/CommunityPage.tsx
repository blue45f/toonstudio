import {
  ArrowRight,
  CalendarDays,
  Headphones,
  Images,
  LayoutGrid,
  Layers,
  Link2,
  Megaphone,
  MessageCircle,
  PenLine,
  PenTool,
  Play,
  PlayCircle,
  UsersRound,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import "./community-page-layout.css";
import "./community-workroom.css";
import { Navigate, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";

import {
  COMMUNITY_SCOPE_DESCRIPTION_KEYS,
  COMMUNITY_SCOPE_DIRECTORY_LABEL_KEYS,
  COMMUNITY_SCOPE_ICONS,
  COMMUNITY_SCOPE_LABEL_KEYS,
} from "./community-cafe-labels";
import {
  COMMUNITY_PAGE_COPY as COPY,
  COMMUNITY_PROMOTE_CARDS,
  LEAGUE_TIER_COPY_KEYS,
  LEAGUE_TIER_IMAGES,
} from "./community-page-copy";
import { CommunityActivityPreview } from "./components/community-activity-preview";
import { CommunityFanPulseStrip } from "./components/community-fan-pulse-strip";
import { CommunityScopeDirectory } from "./components/community-scope-directory";
import { FanCafePanel } from "./components/fan-cafe-panel";
import { normalizeFanCafeSearch } from "./components/use-fan-cafe-search";

import type { FanCafeScopeFilter } from "@/shared/lib/types";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";

import { SitePageHeader } from "@/domains/legal/public/site-page-header";
import {
  ATELIER_DOMAIN_PAGE_HEROES_24,
  FLOW_ATELIER_BGM_6,
  FLOW_ATELIER_VIDEO_CLIPS_10,
  NOTEBOOKLM_DOMAIN_AUDIO_GUIDES_3,
} from "@/shared/audio/atelier-saturation-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { PageEntrance } from "@/shared/components/page-entrance/PageEntrance";
import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import { PictureGrid, PictureTile } from "@/shared/components/scene/PictureTile";
import { SceneAction } from "@/shared/components/scene/SceneAction";
import { Container } from "@/shared/components/section";
import { SiteContextualSubNav } from "@/shared/components/site-contextual-subnav";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { COMMUNITY_SCOPE_DIRECTORIES } from "@/shared/lib/community-ui";
import { useT } from "@/shared/lib/i18n";
import {
  defineBilingualText,
  formatI18nTemplate,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";
import { COMMUNITY_PROMOTION_LEAGUE_TIERS } from "@/shared/navigation/webtoon-platform-router-ux-model";
import { useDocumentTitle } from "@/shared/seo/use-document-title";

const SCOPES = ["title", "author", "pencafe"] as const;
type SectionViewId = "feed" | "league" | "promote" | "all";
type CommunityHeroMediaId = "bgm" | "guide" | "reel";

const COMMUNITY_HERO = ATELIER_DOMAIN_PAGE_HEROES_24["community-lounge"];
const COMMUNITY_BGM = FLOW_ATELIER_BGM_6[2];
const COMMUNITY_AUDIO_GUIDE = NOTEBOOKLM_DOMAIN_AUDIO_GUIDES_3[2];
const COMMUNITY_REEL = FLOW_ATELIER_VIDEO_CLIPS_10[2];

const COMMUNITY_HERO_COPY = {
  alt: defineBilingualText("communityHero", "alt", COMMUNITY_HERO.altKo, COMMUNITY_HERO.altEn),
  eyebrow: defineBilingualText("communityHero", "eyebrow", COMMUNITY_HERO.eyebrowKo, COMMUNITY_HERO.eyebrowEn),
  title: defineBilingualText("communityHero", "title", COMMUNITY_HERO.titleKo, COMMUNITY_HERO.titleEn),
  subtitle: defineBilingualText("communityHero", "subtitle", COMMUNITY_HERO.subtitleKo, COMMUNITY_HERO.subtitleEn),
  chip0Label: defineBilingualText("communityHero", "chip0Label", COMMUNITY_HERO.chips[0].labelKo, COMMUNITY_HERO.chips[0].labelEn),
  chip0Value: defineBilingualText("communityHero", "chip0Value", COMMUNITY_HERO.chips[0].valueKo, COMMUNITY_HERO.chips[0].valueEn),
  chip1Label: defineBilingualText("communityHero", "chip1Label", COMMUNITY_HERO.chips[1].labelKo, COMMUNITY_HERO.chips[1].labelEn),
  chip1Value: defineBilingualText("communityHero", "chip1Value", COMMUNITY_HERO.chips[1].valueKo, COMMUNITY_HERO.chips[1].valueEn),
  chip2Label: defineBilingualText("communityHero", "chip2Label", COMMUNITY_HERO.chips[2].labelKo, COMMUNITY_HERO.chips[2].labelEn),
  chip2Value: defineBilingualText("communityHero", "chip2Value", COMMUNITY_HERO.chips[2].valueKo, COMMUNITY_HERO.chips[2].valueEn),
  disclosureLabel: defineBilingualText("communityHero", "disclosureLabel", "라운지 살롱 오디오 · 모션 릴", "Salon audio & motion reel"),
  disclosureNote: defineBilingualText("communityHero", "disclosureNote", "재생을 누른 항목만 가볍게 마운트해요.", "Each media player mounts only after you click play."),
  bgmTitle: defineBilingualText("communityHero", "bgmTitle", COMMUNITY_BGM?.titleKo ?? "창작자 살롱 보사노바", COMMUNITY_BGM?.titleEn ?? "Creator Salon Bossa"),
  bgmMood: defineBilingualText("communityHero", "bgmMood", COMMUNITY_BGM?.moodKo ?? "커뮤니티 BGM", COMMUNITY_BGM?.moodEn ?? "Community BGM"),
  guideTitle: defineBilingualText("communityHero", "guideTitle", COMMUNITY_AUDIO_GUIDE?.titleKo ?? "커뮤니티·커리어 오디오 브리핑", COMMUNITY_AUDIO_GUIDE?.titleEn ?? "Community & Career Briefing"),
  guideBadge: defineBilingualText("communityHero", "guideBadge", COMMUNITY_AUDIO_GUIDE?.badgeKo ?? "오디오 브리핑", COMMUNITY_AUDIO_GUIDE?.badgeEn ?? "Audio Briefing"),
  reelTitle: defineBilingualText("communityHero", "reelTitle", COMMUNITY_REEL?.titleKo ?? "창작자 합평 살롱 모션 릴", COMMUNITY_REEL?.titleEn ?? "Creator Critique Salon Reel"),
  reelBadge: defineBilingualText("communityHero", "reelBadge", COMMUNITY_REEL?.badgeKo ?? "커뮤니티 모션", COMMUNITY_REEL?.badgeEn ?? "Salon Reel"),
  listen: defineBilingualText("communityHero", "listen", "청음", "Listen"),
  watch: defineBilingualText("communityHero", "watch", "릴 재생", "Play reel"),
  close: defineBilingualText("communityHero", "close", "닫기", "Close"),
  captionLang: defineBilingualText("communityHero", "captionLang", "ko", "en"),
  captions: defineBilingualText("communityHero", "captions", "자막", "Captions"),
  koCaptions: defineBilingualText("communityHero", "koCaptions", "한국어 자막", "Korean captions"),
} as const;

function buildCommunityCaptionVtt(title: string, note: string): string {
  return `data:text/vtt;charset=utf-8,${encodeURIComponent(`WEBVTT\n\n00:00.000 --> 01:15.000\n${title} — ${note}\n`)}`;
}

function parseScope(raw: string | undefined): Exclude<FanCafeScopeFilter, "all" | "cafe"> | null {
  return SCOPES.find((scope) => scope === raw) ?? null;
}

function CommunityDisclosure({ title, children }: { title: string; children: ReactNode }) {
  const detailsRef = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const details = detailsRef.current;
    if (!details) return;
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key !== "Escape" || !details?.open || event.defaultPrevented || event.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      details.open = false;
      details.querySelector("summary")?.focus();
    }
    details.addEventListener("keydown", closeOnEscape);
    return () => details.removeEventListener("keydown", closeOnEscape);
  }, []);
  return (
    <details className="community-layout-disclosure" ref={detailsRef}>
      <summary>{title}</summary>
      <div className="community-layout-disclosure-body">{children}</div>
    </details>
  );
}

/** 커뮤니티 갈래 세 장: 대화·홍보·구인. 그림이 문 역할을 하고 이름표는 두 글자. */
const COMMUNITY_DOORS = [
  { id: "talk", href: "/community/cafes", scene: "crew", label: COPY.doorTalk },
  { id: "promote", href: "/community/promote/new", scene: "share", label: COPY.doorPromote },
  { id: "crew", href: "/collaborate", scene: "courier", label: COPY.doorHiring },
] as const;

/** 예전 빠른 길잡이의 일곱 갈래. 이제 더보기 안에 있다. */
const QUICK_ROUTES = [
  { href: "/reviews", label: COPY.quickReviews },
  { href: "/community/timelapses", label: COPY.quickTimelapse },
  { href: "/community/promote/new", label: COPY.quickPromoteNew },
  { href: "/showcase/promo", label: COPY.quickPromoVideo },
  { href: "/cuts", label: COPY.quickCuts },
  { href: "/newsletter", label: COPY.quickNewsletter },
  { href: "/community/participate", label: COPY.quickParticipate },
] as const;

export function CommunityPage() {
  useBilingualI18nRevision();
  const t = useT();
  useDocumentTitle(t(COPY.docTitle));
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const [stageIndex, setStageIndex] = useState(0);
  const [activeHeroMedia, setActiveHeroMedia] = useState<CommunityHeroMediaId | null>(null);
  const feedQuery = normalizeFanCafeSearch(searchParams.get("q") ?? "");
  const replaceSearch = useCallback((next: URLSearchParams) => {
    navigate(
      { pathname: location.pathname, search: next.toString(), hash: location.hash },
      { replace: true, preventScrollReset: true, state: location.state },
    );
  }, [location.hash, location.pathname, location.state, navigate]);
  const updateFeedQuery = useCallback((query: string) => {
    const next = new URLSearchParams(searchParams);
    if (query) next.set("q", query);
    else next.delete("q");
    if (next.toString() === searchParams.toString()) return;
    replaceSearch(next);
  }, [replaceSearch, searchParams]);

  const requestedView = searchParams.get("view");
  const sectionView: SectionViewId =
    requestedView === "all" || requestedView === "league" || requestedView === "promote"
      ? requestedView
      : "feed";

  const setSectionView = (view: SectionViewId) => {
    const next = new URLSearchParams(searchParams);
    if (view === "feed") next.delete("view");
    else next.set("view", view);
    navigate(
      { pathname: location.pathname, search: next.toString(), hash: location.hash },
      { state: location.state, preventScrollReset: true },
    );
  };

  const rawProvenance = searchParams.get("provenance");
  const activeProvenance: "human-verified" | "ai-assisted" | null =
    rawProvenance === "human-verified" || rawProvenance === "ai-assisted" ? rawProvenance : null;
  const [copiedViewLink, setCopiedViewLink] = useState(false);
  const [copyViewLinkFailed, setCopyViewLinkFailed] = useState(false);
  useEffect(() => {
    setCopiedViewLink(false);
    setCopyViewLinkFailed(false);
  }, [location.key]);
  const copyViewTimerRef = useRef<number | null>(null);
  useEffect(() => () => {
    if (copyViewTimerRef.current !== null) window.clearTimeout(copyViewTimerRef.current);
  }, []);

  const clearParam = useCallback((key: "q" | "provenance") => {
    const next = new URLSearchParams(searchParams);
    next.delete(key);
    replaceSearch(next);
  }, [replaceSearch, searchParams]);

  const copyViewLink = useCallback(async () => {
    setCopyViewLinkFailed(false);
    try {
      if (!navigator.clipboard?.writeText) throw new Error("clipboard-unavailable");
      await navigator.clipboard.writeText(`${window.location.origin}${location.pathname}${location.search}${location.hash}`);
      setCopiedViewLink(true);
      if (copyViewTimerRef.current !== null) window.clearTimeout(copyViewTimerRef.current);
      copyViewTimerRef.current = window.setTimeout(() => setCopiedViewLink(false), 2200);
    } catch {
      setCopiedViewLink(false);
      setCopyViewLinkFailed(true);
    }
  }, [location.hash, location.pathname, location.search]);

  const effectiveFeedQuery = feedQuery
    || (activeProvenance === "human-verified" ? "직접" : activeProvenance === "ai-assisted" ? "AI" : "");

  const showLeague = sectionView === "all" || sectionView === "league";
  const showFeed = sectionView === "all" || sectionView === "feed";
  const showPromote = sectionView === "all" || sectionView === "promote";

  const moreItems: MoreItem[] = [
    { label: t(COPY.feedSection), icon: MessageCircle, active: sectionView === "feed", onSelect: () => setSectionView("feed") },
    { label: t(COPY.leagueSection), icon: Layers, active: sectionView === "league", onSelect: () => setSectionView("league") },
    { label: t(COPY.promoteSection), icon: Megaphone, active: sectionView === "promote", onSelect: () => setSectionView("promote") },
    { label: t(COPY.allSections), icon: LayoutGrid, active: sectionView === "all", onSelect: () => setSectionView("all") },
    ...COMMUNITY_SCOPE_DIRECTORIES.map((entry) => ({
      label: t(COMMUNITY_SCOPE_DIRECTORY_LABEL_KEYS[entry.value]),
      icon: COMMUNITY_SCOPE_ICONS[entry.value],
      to: entry.href,
    })),
    { label: t(COPY.ctaGallery), icon: Images, to: "/showcase" },
    { label: t(COPY.ctaEvents), icon: CalendarDays, to: "/community/events" },
    { label: t(COPY.directoriesCta), icon: PenTool, to: "/studio/new" },
    ...QUICK_ROUTES.map((item) => ({ label: t(item.label), icon: ArrowRight, to: item.href })),
    { label: copiedViewLink ? t(COPY.copiedViewLink) : t(COPY.copyViewLink), icon: Link2, onSelect: () => void copyViewLink() },
  ];

  return (
    <PageEntrance variant="rise">
      <div data-spectrum-domain="collab">
        <Container size="wide" className="community-layout py-4 sm:py-6 lg:py-8">
          <header className="community-head">
            <h1 className="community-head__title">{t(COPY.heroTitle)}</h1>
            <SceneAction to="/community/cafes" icon={PenLine} label={t(COPY.writeCta)} />
            <MoreMenu label={t(COPY.moreMenu)} items={moreItems} />
          </header>
          {copyViewLinkFailed ? <p role="status" className="mt-2 text-xs text-fg-2">{t(COPY.copyViewLinkFailed)}</p> : null}

          <PictureGrid label={t(COPY.doorsLabel)} min="6rem" className="community-doors">
            {COMMUNITY_DOORS.map((door) => (
              <PictureTile key={door.id} scene={door.scene} ratio="square" to={door.href} label={t(door.label)} />
            ))}
          </PictureGrid>

          {feedQuery || activeProvenance ? (
            <div data-testid="community-active-query-bar" className="mt-4 flex flex-wrap items-center gap-1.5 text-xs">
              {feedQuery ? (
                <button
                  type="button"
                  data-testid="community-clear-query-chip"
                  onClick={() => clearParam("q")}
                  aria-label={formatI18nTemplate(t(COPY.clearSearchChip), { v0: feedQuery })}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-accent/45 bg-accent-soft px-3 text-xs font-medium text-accent transition-colors hover:bg-accent/20"
                >
                  <span>{feedQuery}</span>
                  <X size={13} aria-hidden="true" />
                </button>
              ) : null}
              {activeProvenance ? (
                <button
                  type="button"
                  data-testid="community-clear-provenance-chip"
                  onClick={() => clearParam("provenance")}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-accent/45 bg-accent-soft px-3 text-xs font-medium text-accent transition-colors hover:bg-accent/20"
                >
                  <span>
                    {activeProvenance === "human-verified" ? t(COPY.reaLinkHuman) : t(COPY.reaLinkAiProvenance)}
                  </span>
                  <X size={13} aria-hidden="true" />
                </button>
              ) : null}
            </div>
          ) : null}

          <div key={sectionView} className="ink-cascade space-y-6 pt-5">
            {showFeed ? (
              <>
                <section className="community-conversations" aria-label={t(COPY.unifiedFeedRegion)}>
                  <FanCafePanel scope="all" targetLabel={t(COPY.unifiedFeedLabel)} compact hideSpaceGuide collapseFilters routeSearch={{ query: effectiveFeedQuery, onChange: updateFeedQuery }} />
                </section>
                <CommunityFanPulseStrip />
                <AtelierPageVisualHero
                  testId="community-lounge-visual-hero"
                  imageSrc={COMMUNITY_HERO.src}
                  imageAlt={t(COMMUNITY_HERO_COPY.alt)}
                  eyebrow={t(COMMUNITY_HERO_COPY.eyebrow)}
                  title={t(COMMUNITY_HERO_COPY.title)}
                  subtitle={t(COMMUNITY_HERO_COPY.subtitle)}
                  chips={[
                    { label: t(COMMUNITY_HERO_COPY.chip0Label), value: t(COMMUNITY_HERO_COPY.chip0Value) },
                    { label: t(COMMUNITY_HERO_COPY.chip1Label), value: t(COMMUNITY_HERO_COPY.chip1Value) },
                    { label: t(COMMUNITY_HERO_COPY.chip2Label), value: t(COMMUNITY_HERO_COPY.chip2Value) },
                  ]}
                  disclosureLabel={t(COMMUNITY_HERO_COPY.disclosureLabel)}
                  disclosureCount={3}
                >
                  <p className="m-0">{t(COMMUNITY_HERO_COPY.disclosureNote)}</p>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                    {COMMUNITY_BGM ? (
                      <article className="flex min-w-0 flex-col gap-2 rounded-xl border border-line bg-card p-2.5">
                        <div className="flex items-center justify-between gap-2 text-[11px] text-fg-2">
                          <span className="inline-flex items-center gap-1 font-semibold text-accent">
                            <Headphones size={13} aria-hidden="true" />
                            {t(COMMUNITY_HERO_COPY.bgmMood)}
                          </span>
                          <span className="font-mono tabular-nums">{COMMUNITY_BGM.durationLabel}</span>
                        </div>
                        <strong className="text-xs font-semibold text-fg">{t(COMMUNITY_HERO_COPY.bgmTitle)}</strong>
                        <button
                          type="button"
                          aria-pressed={activeHeroMedia === "bgm"}
                          onClick={() => setActiveHeroMedia((prev) => (prev === "bgm" ? null : "bgm"))}
                          className="mt-auto inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-line bg-panel px-3 text-xs font-semibold text-fg transition-colors duration-150 hover:border-accent hover:text-accent motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                        >
                          {activeHeroMedia === "bgm" ? <X size={13} aria-hidden="true" /> : <Play size={13} aria-hidden="true" />}
                          <span>{activeHeroMedia === "bgm" ? t(COMMUNITY_HERO_COPY.close) : t(COMMUNITY_HERO_COPY.listen)}</span>
                        </button>
                        {activeHeroMedia === "bgm" ? (
                          <audio controls preload="none" src={COMMUNITY_BGM.src} aria-label={t(COMMUNITY_HERO_COPY.bgmTitle)} className="w-full">
                            <track
                              kind="captions"
                              src={buildCommunityCaptionVtt(t(COMMUNITY_HERO_COPY.bgmTitle), t(COMMUNITY_HERO_COPY.bgmMood))}
                              srcLang={t(COMMUNITY_HERO_COPY.captionLang)}
                              label={t(COMMUNITY_HERO_COPY.captions)}
                            />
                          </audio>
                        ) : null}
                      </article>
                    ) : null}
                    {COMMUNITY_AUDIO_GUIDE ? (
                      <article className="flex min-w-0 flex-col gap-2 rounded-xl border border-line bg-card p-2.5">
                        <div className="flex items-center justify-between gap-2 text-[11px] text-fg-2">
                          <span className="inline-flex items-center gap-1 font-semibold text-accent">
                            <Headphones size={13} aria-hidden="true" />
                            {t(COMMUNITY_HERO_COPY.guideBadge)}
                          </span>
                          <span className="font-mono tabular-nums">2:00</span>
                        </div>
                        <strong className="text-xs font-semibold text-fg">{t(COMMUNITY_HERO_COPY.guideTitle)}</strong>
                        <button
                          type="button"
                          aria-pressed={activeHeroMedia === "guide"}
                          onClick={() => setActiveHeroMedia((prev) => (prev === "guide" ? null : "guide"))}
                          className="mt-auto inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-line bg-panel px-3 text-xs font-semibold text-fg transition-colors duration-150 hover:border-accent hover:text-accent motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                        >
                          {activeHeroMedia === "guide" ? <X size={13} aria-hidden="true" /> : <Play size={13} aria-hidden="true" />}
                          <span>{activeHeroMedia === "guide" ? t(COMMUNITY_HERO_COPY.close) : t(COMMUNITY_HERO_COPY.listen)}</span>
                        </button>
                        {activeHeroMedia === "guide" ? (
                          <audio controls preload="none" src={COMMUNITY_AUDIO_GUIDE.src} aria-label={t(COMMUNITY_HERO_COPY.guideTitle)} className="w-full">
                            <track
                              kind="captions"
                              src={COMMUNITY_AUDIO_GUIDE.captionsSrc}
                              srcLang="ko"
                              label={t(COMMUNITY_HERO_COPY.koCaptions)}
                              default
                            />
                          </audio>
                        ) : null}
                      </article>
                    ) : null}
                    {COMMUNITY_REEL ? (
                      <article className="flex min-w-0 flex-col gap-2 rounded-xl border border-line bg-card p-2.5">
                        <div className="flex items-center justify-between gap-2 text-[11px] text-fg-2">
                          <span className="inline-flex items-center gap-1 font-semibold text-accent">
                            <PlayCircle size={13} aria-hidden="true" />
                            {t(COMMUNITY_HERO_COPY.reelBadge)}
                          </span>
                          <span className="font-mono tabular-nums">{COMMUNITY_REEL.durationLabel}</span>
                        </div>
                        <strong className="text-xs font-semibold text-fg">{t(COMMUNITY_HERO_COPY.reelTitle)}</strong>
                        <button
                          type="button"
                          aria-pressed={activeHeroMedia === "reel"}
                          onClick={() => setActiveHeroMedia((prev) => (prev === "reel" ? null : "reel"))}
                          className="mt-auto inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-line bg-panel px-3 text-xs font-semibold text-fg transition-colors duration-150 hover:border-accent hover:text-accent motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                        >
                          {activeHeroMedia === "reel" ? <X size={13} aria-hidden="true" /> : <Play size={13} aria-hidden="true" />}
                          <span>{activeHeroMedia === "reel" ? t(COMMUNITY_HERO_COPY.close) : t(COMMUNITY_HERO_COPY.watch)}</span>
                        </button>
                        {activeHeroMedia === "reel" ? (
                          <video
                            controls
                            preload="none"
                            playsInline
                            poster={COMMUNITY_REEL.posterSrc}
                            src={COMMUNITY_REEL.videoSrc}
                            aria-label={t(COMMUNITY_HERO_COPY.reelTitle)}
                            className="aspect-video w-full rounded-lg object-cover"
                          >
                            <track
                              kind="captions"
                              src={buildCommunityCaptionVtt(t(COMMUNITY_HERO_COPY.reelTitle), t(COMMUNITY_HERO_COPY.reelBadge))}
                              srcLang={t(COMMUNITY_HERO_COPY.captionLang)}
                              label={t(COMMUNITY_HERO_COPY.captions)}
                            />
                          </video>
                        ) : null}
                      </article>
                    ) : null}
                  </div>
                </AtelierPageVisualHero>
              </>
            ) : null}

            {showLeague ? (
              <section
                aria-label={t(COPY.leagueRegion)}
                data-testid="community-promotion-league-strip"
                className="community-stages"
              >
                <header>
                  <h2>{t(COPY.leagueSection)}</h2>
                </header>
                <div role="group" className="community-stage-steps" aria-label={t(COPY.leagueHeading)}>
                  {COMMUNITY_PROMOTION_LEAGUE_TIERS.map((tier, index) => (
                    <button
                      key={tier.id}
                      type="button"
                      aria-pressed={stageIndex === index}
                      aria-controls={`community-stage-${tier.id}`}
                      onClick={() => setStageIndex(index)}
                    >
                      {t(LEAGUE_TIER_COPY_KEYS[tier.id].badge)}
                    </button>
                  ))}
                </div>
                <div aria-live="polite" aria-atomic="true">
                  {COMMUNITY_PROMOTION_LEAGUE_TIERS.map((tier, index) => {
                    const labels = LEAGUE_TIER_COPY_KEYS[tier.id];
                    return (
                      <article
                        key={tier.id}
                        id={`community-stage-${tier.id}`}
                        hidden={index !== stageIndex}
                        className="community-stage atelier-chromatic-card p-4 sm:p-5"
                      >
                        <div className="community-stage-art rounded-lg" aria-hidden="true">
                          <span>{String(tier.stepNumber).padStart(2, "0")}</span>
                          <img
                            src={LEAGUE_TIER_IMAGES[tier.id]}
                            alt=""
                            width={640}
                            height={360}
                            loading="lazy"
                            decoding="async"
                            onError={(event) => { event.currentTarget.hidden = true; }}
                            className="object-cover"
                          />
                        </div>
                        <div>
                          <h3>{t(labels.label)}</h3>
                          <p>{t(labels.meter)}</p>
                          <Link className="ink-arrow" href={tier.route}>
                            {t(labels.cta)}
                            <ArrowRight size={16} aria-hidden="true" />
                          </Link>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            ) : null}
            {showLeague ? <CommunityActivityPreview /> : null}

            {showPromote ? (
              <section aria-labelledby="community-promote-heading" className="space-y-3">
                <h2 id="community-promote-heading" className="text-lg font-semibold text-fg [word-break:keep-all]">
                  {t(COPY.promoteSection)}
                </h2>
                <div data-testid="community-promote-visual-grid">
                <PictureGrid min="9rem" className="community-promote-grid">
                    {COMMUNITY_PROMOTE_CARDS.map((card) => (
                      <PictureTile
                        key={card.id}
                        to={card.href}
                        label={t(card.titleKey)}
                        description={t(card.descriptionKey)}
                        art={(
                          <img
                            src={card.src}
                            alt=""
                            width={640}
                            height={360}
                            loading="lazy"
                            decoding="async"
                            onError={(event) => { event.currentTarget.hidden = true; }}
                            className="h-full w-full object-cover"
                          />
                        )}
                      />
                    ))}
                </PictureGrid>
                </div>
                <CommunityDisclosure title={t(COPY.reaSupportSummary)}>
                  <div data-testid="community-rea-creator-showcase-bar" className="flex flex-wrap items-center gap-1.5 pt-2 text-xs">
                    {([
                      { href: "/community/timelapses", label: COPY.reaLinkTimelapse },
                      { href: "/community?provenance=human-verified", label: COPY.reaLinkHuman },
                      { href: "/community?provenance=ai-assisted", label: COPY.reaLinkAiProvenance },
                      { href: "/creator/membership", label: COPY.reaLinkMembership },
                      { href: "/team/recruiting", label: COPY.reaLinkRecruiting },
                    ] as const).map((item) => (
                      <Link
                        key={item.href}
                        href={item.href}
                        className="inline-flex min-h-11 items-center rounded-lg border border-line bg-card px-3 text-xs font-medium text-fg-2 transition-colors duration-150 hover:border-accent/45 hover:text-fg motion-reduce:transition-none"
                      >
                        {t(item.label)}
                      </Link>
                    ))}
                  </div>
                </CommunityDisclosure>
              </section>
            ) : null}
          </div>
        </Container>
      </div>
    </PageEntrance>
  );
}

export function CommunityScopePage() {
  useBilingualI18nRevision();
  const t = useT();
  const { scope: rawScope } = useParams();
  const scope = parseScope(rawScope);
  const scopeLabel = scope ? t(COMMUNITY_SCOPE_LABEL_KEYS[scope]) : "";
  useDocumentTitle(
    scope
      ? formatI18nTemplate(t(COPY.scopeDocTitleTemplate), { v0: scopeLabel })
      : t(COPY.scopeNotFoundTitle),
  );
  if (rawScope === "cafe" || rawScope === "cafes") return <Navigate to="/community/cafes" replace />;
  const backToCommunity = (
    <Link href="/community" className={buttonClass({ variant: scope ? "ghost" : "solid", size: "sm", className: "min-h-11 gap-1.5 rounded-lg" })}>
      <UsersRound size={15} aria-hidden="true" />
      {t(COPY.scopeNotFoundCta)}
    </Link>
  );
  if (!scope) {
    return (
      <Container size="wide" className="py-10 sm:py-14">
        <SitePageHeader surface="plain" icon={UsersRound} eyebrow={t(COPY.scopeEyebrow)} title={t(COPY.scopeNotFoundTitle)} actions={backToCommunity} />
      </Container>
    );
  }
  return (
    <Container size="wide" className="py-7 sm:py-10 lg:py-12">
      <SiteContextualSubNav pathnameOverride="/community" className="mb-5" />
      <SitePageHeader
        surface="plain"
        className="mb-6 sm:mb-8"
        icon={COMMUNITY_SCOPE_ICONS[scope]}
        eyebrow={t(COPY.scopeEyebrow)}
        title={formatI18nTemplate(t(COPY.scopeTitleTemplate), { v0: scopeLabel })}
        description={t(COMMUNITY_SCOPE_DESCRIPTION_KEYS[scope])}
        actions={backToCommunity}
      />
      <CommunityScopeDirectory key={scope} scope={scope} />
    </Container>
  );
}
