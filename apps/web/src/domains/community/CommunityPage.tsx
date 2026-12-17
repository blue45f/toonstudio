import {
  ArrowRight,
  CalendarDays,
  Images,
  LayoutGrid,
  Layers,
  Link2,
  Megaphone,
  MessageCircle,
  PenLine,
  Sparkles,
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
  formatI18nTemplate,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";
import { COMMUNITY_PROMOTION_LEAGUE_TIERS } from "@/shared/navigation/webtoon-platform-router-ux-model";
import { useDocumentTitle } from "@/shared/seo/use-document-title";

const SCOPES = ["title", "author", "pencafe"] as const;
type SectionViewId = "feed" | "league" | "promote" | "all";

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
    { label: t(COPY.directoriesCta), icon: Sparkles, to: "/studio/new" },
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
