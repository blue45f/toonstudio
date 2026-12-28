import {
  ArrowRight,
  CalendarDays,
  ChevronDown,
  Headphones,
  Images,
  LayoutGrid,
  Layers,
  Link2,
  Megaphone,
  MessageCircle,
  PenLine,
  PenTool,
  PlayCircle,
  UsersRound,
  X,
} from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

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
import { CommunityUnderlineTabs } from "./components/community-underline-tabs";
import { FanCafePanel } from "./components/fan-cafe-panel";
import { normalizeFanCafeSearch } from "./components/use-fan-cafe-search";

import type { FanCafeScopeFilter } from "@/shared/lib/types";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";

import {
  ATELIER_DOMAIN_PAGE_HEROES_24,
  FLOW_ATELIER_BGM_6,
  FLOW_ATELIER_VIDEO_CLIPS_10,
  NOTEBOOKLM_DOMAIN_AUDIO_GUIDES_3,
} from "@/shared/audio/atelier-saturation-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { PageEntrance } from "@/shared/components/page-entrance/PageEntrance";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { PictureGrid, PictureTile } from "@/shared/components/scene/PictureTile";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { Container } from "@/shared/components/section";
import { SiteContextualSubNav } from "@/shared/components/site-contextual-subnav";
import { COMMUNITY_SCOPE_DIRECTORIES } from "@/shared/lib/community-ui";
import { useT } from "@/shared/lib/i18n";
import {
  defineBilingualText,
  formatI18nTemplate,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";
import { useStudioUiExperienceLevel } from "@/shared/lib/studio-ui-experience-level";
import { toast } from "@/shared/lib/toast-store";
import Link from "@/shared/navigation/router-link";
import { COMMUNITY_PROMOTION_LEAGUE_TIERS } from "@/shared/navigation/webtoon-platform-router-ux-model";
import { useDocumentTitle } from "@/shared/seo/use-document-title";

const COMMUNITY_SCOPE_SCENES = { title: "shelf", author: "desk", pencafe: "cafe" } as const;
const SCOPES = ["title", "author", "pencafe"] as const;
type SectionViewId = "feed" | "league" | "promote" | "all";
type CommunityHeroMediaId = "bgm" | "guide" | "reel";

const MEDIA_HAIRLINE_CLASS =
  "outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10 [[data-theme=light]_&]:outline-black/10 [[data-theme=dark]_&]:outline-white/10 [[data-design-theme=contrast]_&]:outline-line-strong forced-colors:outline-[CanvasText]";

const HERO_MEDIA_PILL_BASE =
  "inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium [word-break:keep-all] transition-[background-color,border-color,color] duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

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
  close: defineBilingualText("communityHero", "close", "닫기", "Close"),
  captionLang: defineBilingualText("communityHero", "captionLang", "ko", "en"),
  captions: defineBilingualText("communityHero", "captions", "자막", "Captions"),
  koCaptions: defineBilingualText("communityHero", "koCaptions", "한국어 자막", "Korean captions"),
  auxiliarySummary: defineBilingualText("communityHero", "auxiliarySummary", "커뮤니티 갈래 · 홍보 바로가기", "Community spaces & promo shortcuts"),
  auxiliaryPromoHeading: defineBilingualText("communityHero", "auxiliaryPromoHeading", "홍보 · 행사 바로가기", "Promotion & event shortcuts"),
} as const;

const COMMUNITY_AUX_PROMO_LINKS = [
  { href: "/community/promote?stage=amateur", label: COPY.promoteAmateur },
  { href: "/community/promote?kind=trailer", label: COPY.promoteTrailer },
  { href: "/showcase/promo", label: COPY.promoteStudio },
  { href: "/community/events", label: COPY.ctaEvents },
] as const;

const REA_SUPPORT_LINKS = [
  { href: "/community/timelapses", label: COPY.reaLinkTimelapse },
  { href: "/community?provenance=human-verified", label: COPY.reaLinkHuman },
  { href: "/community?provenance=ai-assisted", label: COPY.reaLinkAiProvenance },
  { href: "/creator/membership", label: COPY.reaLinkMembership },
  { href: "/team/recruiting", label: COPY.reaLinkRecruiting },
] as const;

function buildCommunityCaptionVtt(title: string, note: string): string {
  return `data:text/vtt;charset=utf-8,${encodeURIComponent(`WEBVTT\n\n00:00.000 --> 01:15.000\n${title} — ${note}\n`)}`;
}

function parseScope(raw: string | undefined): Exclude<FanCafeScopeFilter, "all" | "cafe"> | null {
  return SCOPES.find((scope) => scope === raw) ?? null;
}

function CommunityDisclosure({
  title,
  count,
  defaultOpen = false,
  testId,
  children,
}: {
  title: string;
  count?: number;
  defaultOpen?: boolean;
  testId?: string;
  children: ReactNode;
}) {
  const detailsRef = useRef<HTMLDetailsElement>(null);
  useLayoutEffect(() => {
    if (detailsRef.current) {
      detailsRef.current.open = defaultOpen;
    }
  }, [defaultOpen]);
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
    <details
      ref={detailsRef}
      open={defaultOpen || undefined}
      data-testid={testId}
      className="group/community-disclosure border-b border-line bg-transparent"
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 py-2.5 text-sm font-medium text-fg-2 transition-colors duration-150 hover:text-fg group-open/community-disclosure:font-semibold group-open/community-disclosure:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [word-break:keep-all] [&::-webkit-details-marker]:hidden">
        <span className="inline-flex min-w-0 items-center gap-2">
          <span>{title}</span>
          {typeof count === "number" ? (
            <span
              data-testid={testId ? `${testId}-count` : undefined}
              className="rounded-full bg-raised px-2 py-0.5 text-xs font-semibold text-fg-2 tabular-nums"
            >
              {count}
            </span>
          ) : null}
        </span>
        <ChevronDown
          size={16}
          aria-hidden="true"
          className="shrink-0 text-fg-2 transition-transform duration-150 group-open/community-disclosure:rotate-180 motion-reduce:transition-none"
        />
      </summary>
      <div className="min-w-0 pb-5 pt-2">{children}</div>
    </details>
  );
}

function CommunityHeroMediaControls({
  activeHeroMedia,
  onSelect,
  t,
}: {
  activeHeroMedia: CommunityHeroMediaId | null;
  onSelect: (next: CommunityHeroMediaId | null) => void;
  t: (key: string) => string;
}) {
  const items = [
    COMMUNITY_BGM
      ? {
          id: "bgm" as const,
          icon: Headphones,
          title: t(COMMUNITY_HERO_COPY.bgmTitle),
          meta: t(COMMUNITY_HERO_COPY.bgmMood),
          duration: COMMUNITY_BGM.durationLabel,
        }
      : null,
    COMMUNITY_AUDIO_GUIDE
      ? {
          id: "guide" as const,
          icon: Headphones,
          title: t(COMMUNITY_HERO_COPY.guideTitle),
          meta: t(COMMUNITY_HERO_COPY.guideBadge),
          duration: "2:00",
        }
      : null,
    COMMUNITY_REEL
      ? {
          id: "reel" as const,
          icon: PlayCircle,
          title: t(COMMUNITY_HERO_COPY.reelTitle),
          meta: t(COMMUNITY_HERO_COPY.reelBadge),
          duration: COMMUNITY_REEL.durationLabel,
        }
      : null,
  ].filter((entry): entry is NonNullable<typeof entry> => entry !== null);

  const activeItem = items.find((item) => item.id === activeHeroMedia) ?? null;

  return (
    <>
      <p className="m-0 text-xs text-fg-2 [word-break:keep-all]">{t(COMMUNITY_HERO_COPY.disclosureNote)}</p>
      <div role="group" aria-label={t(COMMUNITY_HERO_COPY.disclosureLabel)} className="flex flex-wrap gap-2">
        {items.map((item) => {
          const Icon = item.icon;
          const active = activeHeroMedia === item.id;
          return (
            <button
              key={item.id}
              type="button"
              data-testid={`community-hero-media-pill-${item.id}`}
              aria-pressed={active}
              onClick={() => onSelect(active ? null : item.id)}
              className={`${HERO_MEDIA_PILL_BASE} ${
                active
                  ? "border-accent/55 bg-accent-soft font-semibold text-accent"
                  : "border-line bg-panel text-fg hover:border-accent/55 hover:text-accent"
              }`}
            >
              <Icon size={14} aria-hidden="true" />
              <span>{item.title}</span>
              <span className="font-mono text-xs tabular-nums text-fg-2">{item.duration}</span>
            </button>
          );
        })}
      </div>

      {activeItem ? (
        <div
          data-testid={`community-hero-media-player-${activeItem.id}`}
          className="space-y-2 border-t border-line/70 pt-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-fg-2">
            <span className="font-semibold text-fg [word-break:keep-all]">
              {activeItem.title} · {activeItem.meta}
            </span>
            <div className="flex items-center gap-2">
              <span className="font-mono tabular-nums">{activeItem.duration}</span>
              <button
                type="button"
                onClick={() => onSelect(null)}
                className="inline-flex min-h-11 items-center gap-1 rounded-full px-2.5 text-xs font-medium text-fg-2 [word-break:keep-all] transition-colors duration-150 hover:text-fg motion-reduce:transition-none"
              >
                <X size={13} aria-hidden="true" />
                <span>{t(COMMUNITY_HERO_COPY.close)}</span>
              </button>
            </div>
          </div>
          {activeItem.id === "bgm" && COMMUNITY_BGM ? (
            <audio controls preload="none" src={COMMUNITY_BGM.src} aria-label={activeItem.title} className="w-full">
              <track
                kind="captions"
                src={buildCommunityCaptionVtt(activeItem.title, activeItem.meta)}
                srcLang={t(COMMUNITY_HERO_COPY.captionLang)}
                label={t(COMMUNITY_HERO_COPY.captions)}
              />
            </audio>
          ) : null}
          {activeItem.id === "guide" && COMMUNITY_AUDIO_GUIDE ? (
            <audio controls preload="none" src={COMMUNITY_AUDIO_GUIDE.src} aria-label={activeItem.title} className="w-full">
              <track
                kind="captions"
                src={COMMUNITY_AUDIO_GUIDE.captionsSrc}
                srcLang="ko"
                label={t(COMMUNITY_HERO_COPY.koCaptions)}
                default
              />
            </audio>
          ) : null}
          {activeItem.id === "reel" && COMMUNITY_REEL ? (
            <video
              controls
              preload="none"
              playsInline
              poster={COMMUNITY_REEL.posterSrc}
              src={COMMUNITY_REEL.videoSrc}
              aria-label={activeItem.title}
              className={`aspect-video w-full rounded-lg object-cover ${MEDIA_HAIRLINE_CLASS}`}
            >
              <track
                kind="captions"
                src={buildCommunityCaptionVtt(activeItem.title, activeItem.meta)}
                srcLang={t(COMMUNITY_HERO_COPY.captionLang)}
                label={t(COMMUNITY_HERO_COPY.captions)}
              />
            </video>
          ) : null}
        </div>
      ) : null}
    </>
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
  { href: "/community/cafes?topic=work-checkin", label: COPY.quickCheckin },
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
  const { level: experienceLevel, isExpert } = useStudioUiExperienceLevel();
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

  const clearParam = useCallback((key: "q" | "provenance") => {
    const next = new URLSearchParams(searchParams);
    next.delete(key);
    replaceSearch(next);
  }, [replaceSearch, searchParams]);

  const copyViewLink = useCallback(async () => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error("clipboard-unavailable");
      await navigator.clipboard.writeText(`${window.location.origin}${location.pathname}${location.search}${location.hash}`);
      toast(t(COPY.copiedViewLink), { tone: "success" });
    } catch {
      toast(t(COPY.copyViewLinkFailed), { tone: "error" });
    }
  }, [location.hash, location.pathname, location.search, t]);

  const effectiveFeedQuery = feedQuery
    || (activeProvenance === "human-verified" ? "직접" : activeProvenance === "ai-assisted" ? "AI" : "");

  const showLeague = sectionView === "all" || sectionView === "league";
  const showFeed = sectionView === "all" || sectionView === "feed";
  const showPromote = sectionView === "all" || sectionView === "promote";
  const heroMediaCount = [COMMUNITY_BGM, COMMUNITY_AUDIO_GUIDE, COMMUNITY_REEL].filter(Boolean).length;
  const auxiliaryCount = showPromote
    ? COMMUNITY_DOORS.length
    : COMMUNITY_DOORS.length + COMMUNITY_AUX_PROMO_LINKS.length;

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
    { label: t(COPY.copyViewLink), icon: Link2, onSelect: () => void copyViewLink() },
  ];

  return (
    <PageEntrance variant="rise">
      <div data-spectrum-domain="collab" data-ui-experience={experienceLevel}>
        <Container size="wide" className="community-layout py-4 [word-break:keep-all] sm:py-6 lg:py-8">
          <SceneHead scene="together" size="strip" title={t(COPY.heroTitle)}
            action={{ to: "/community/cafes", icon: PenLine, label: t(COPY.writeCta) }}
            more={moreItems} moreLabel={t(COPY.moreMenu)} />

          <div className="mt-3" data-testid="community-scope-tabs">
            <CommunityUnderlineTabs<SectionViewId>
              ariaLabel={t(COPY.sectionView)}
              layoutId="community-section-tabs"
              mode="group"
              value={sectionView}
              onChange={setSectionView}
              items={[
                { id: "feed", label: t(COPY.feedSection), icon: MessageCircle },
                { id: "league", label: t(COPY.leagueSection), icon: Layers },
                { id: "promote", label: t(COPY.promoteSection), icon: Megaphone },
                { id: "all", label: t(COPY.allSections), icon: LayoutGrid },
              ]}
            />
          </div>

          {feedQuery || activeProvenance ? (
            <div data-testid="community-active-query-bar" className="mt-4 flex flex-wrap items-center gap-1.5 text-xs">
              {feedQuery ? (
                <button
                  type="button"
                  data-testid="community-clear-query-chip"
                  onClick={() => clearParam("q")}
                  aria-label={formatI18nTemplate(t(COPY.clearSearchChip), { v0: feedQuery })}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-accent/45 bg-accent-soft px-3 text-xs font-medium text-accent [word-break:keep-all] transition-colors duration-150 hover:bg-accent/20 motion-reduce:transition-none"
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
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-accent/45 bg-accent-soft px-3 text-xs font-medium text-accent [word-break:keep-all] transition-colors duration-150 hover:bg-accent/20 motion-reduce:transition-none"
                >
                  <span>
                    {activeProvenance === "human-verified" ? t(COPY.reaLinkHuman) : t(COPY.reaLinkAiProvenance)}
                  </span>
                  <X size={13} aria-hidden="true" />
                </button>
              ) : null}
            </div>
          ) : null}

          <div key={sectionView} className="ink-cascade space-y-6 pt-4">
            {showFeed ? (
              <>
                <section className="community-conversations" aria-label={t(COPY.unifiedFeedRegion)}>
                  <FanCafePanel scope="all" targetLabel={t(COPY.unifiedFeedLabel)} compact hideSpaceGuide collapseFilters routeSearch={{ query: effectiveFeedQuery, onChange: updateFeedQuery }} />
                </section>

                <CommunityDisclosure
                  testId="community-auxiliary-disclosure"
                  title={t(COMMUNITY_HERO_COPY.auxiliarySummary)}
                  count={auxiliaryCount}
                  defaultOpen={isExpert}
                >
                  <PictureGrid label={t(COPY.doorsLabel)} min="6rem" className="community-doors">
                    {COMMUNITY_DOORS.map((door) => (
                      <PictureTile key={door.id} scene={door.scene} ratio="photo" to={door.href} label={t(door.label)} />
                    ))}
                  </PictureGrid>
                  {!showPromote ? (
                    <div className="mt-4 border-t border-line/70 pt-3">
                      <p className="mb-2 text-xs font-medium text-fg-2 [word-break:keep-all]">
                        {t(COMMUNITY_HERO_COPY.auxiliaryPromoHeading)}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {COMMUNITY_AUX_PROMO_LINKS.map((item) => (
                          <Link
                            key={item.href}
                            href={item.href}
                            className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-raised/75 px-3.5 text-xs font-medium text-fg [word-break:keep-all] transition-colors duration-150 hover:bg-accent-soft hover:text-accent motion-reduce:transition-none"
                          >
                            <span>{t(item.label)}</span>
                            <ArrowRight size={13} aria-hidden="true" />
                          </Link>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </CommunityDisclosure>

                <PageExtra><CommunityFanPulseStrip /></PageExtra>
                <AtelierPageVisualHero
                  testId="community-lounge-visual-hero"
                  imageSrc={COMMUNITY_HERO.src}
                  jewelIconSrc="/brand/toonstudio-premium-icons/community.webp"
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
                  disclosureCount={heroMediaCount}
                >
                  <CommunityHeroMediaControls
                    activeHeroMedia={activeHeroMedia}
                    onSelect={setActiveHeroMedia}
                    t={t}
                  />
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
                      className="min-h-11 [word-break:keep-all]"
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
                        <div className={`community-stage-art rounded-lg ${MEDIA_HAIRLINE_CLASS}`} aria-hidden="true">
                          <span className="tabular-nums">{String(tier.stepNumber).padStart(2, "0")}</span>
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
                          <Link
                            data-tone="line"
                            className="ink-arrow min-h-11 border! border-line! bg-panel! text-fg! [word-break:keep-all] transition-colors duration-150 hover:border-accent! hover:text-accent! motion-reduce:transition-none"
                            href={tier.route}
                          >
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
                            className={`h-full w-full object-cover ${MEDIA_HAIRLINE_CLASS}`}
                          />
                        )}
                      />
                    ))}
                  </PictureGrid>
                </div>
                <CommunityDisclosure
                  testId="community-rea-support-disclosure"
                  title={t(COPY.reaSupportSummary)}
                  count={REA_SUPPORT_LINKS.length}
                  defaultOpen={isExpert}
                >
                  <div data-testid="community-rea-creator-showcase-bar" className="flex flex-wrap items-center gap-1.5 pt-2 text-xs">
                    {REA_SUPPORT_LINKS.map((item) => (
                      <Link
                        key={item.href}
                        href={item.href}
                        className="inline-flex min-h-11 items-center rounded-full bg-raised/75 px-3.5 text-xs font-medium text-fg [word-break:keep-all] transition-colors duration-150 hover:bg-accent-soft hover:text-accent motion-reduce:transition-none"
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
  if (!scope) {
    return (
      <Container size="wide" className="py-6 [word-break:keep-all] sm:py-8">
        <SceneHead scene="gathering" title={t(COPY.scopeNotFoundTitle)}
          action={{ to: "/community", icon: UsersRound, label: t(COPY.scopeNotFoundCta) }} />
      </Container>
    );
  }
  return (
    <Container size="wide" className="py-6 [word-break:keep-all] sm:py-8">
      <SceneHead scene={COMMUNITY_SCOPE_SCENES[scope]} size="strip" className="mb-5"
        title={formatI18nTemplate(t(COPY.scopeTitleTemplate), { v0: scopeLabel })}
        corner={<SiteContextualSubNav pathnameOverride="/community" />}
        moreLabel={t(COPY.moreMenu)}
        more={[{ label: t(COPY.scopeNotFoundCta), icon: UsersRound, to: "/community" }]} />
      <PageExtra><p className="m-0">{t(COMMUNITY_SCOPE_DESCRIPTION_KEYS[scope])}</p></PageExtra>
      <CommunityScopeDirectory key={scope} scope={scope} />
    </Container>
  );
}
