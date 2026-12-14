import {
  ArrowRight,
  CalendarDays,
  Check,
  Clapperboard,
  LayoutGrid,
  Layers,
  Link2,
  Megaphone,
  MessageCircle,
  UsersRound,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import "./community-page-layout.css";
import "./community-workroom.css";
import { Navigate, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";

import {
  COMMUNITY_SCOPE_DESCRIPTION_KEYS,
  COMMUNITY_SCOPE_DIRECTORY_DESCRIPTION_KEYS,
  COMMUNITY_SCOPE_DIRECTORY_LABEL_KEYS,
  COMMUNITY_SCOPE_ICONS,
  COMMUNITY_SCOPE_LABEL_KEYS,
} from "./community-cafe-labels";
import {
  COMMUNITY_DIRECTORY_VISUALS,
  COMMUNITY_PAGE_COPY as COPY,
  COMMUNITY_PROMOTE_CARDS,
  LEAGUE_TIER_COPY_KEYS,
  LEAGUE_TIER_IMAGES,
  type CommunityPromoteCardSpec,
} from "./community-page-copy";
import { CommunityPlazaHeroStage } from "./CommunityPlazaHeroStage";
import { CommunityActivityPreview } from "./components/community-activity-preview";
import { CommunityFanPulseStrip } from "./components/community-fan-pulse-strip";
import { CommunityScopeDirectory } from "./components/community-scope-directory";
import { CommunityUnderlineTabs } from "./components/community-underline-tabs";
import { FanCafePanel } from "./components/fan-cafe-panel";
import { normalizeFanCafeSearch } from "./components/use-fan-cafe-search";

import type { FanCafeScopeFilter } from "@/shared/lib/types";

import { SitePageHeader } from "@/domains/legal/public/site-page-header";
import { PageEntrance } from "@/shared/components/page-entrance/PageEntrance";
import { Container, Section } from "@/shared/components/section";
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

const PROMOTE_CARD_ICONS: Readonly<Record<CommunityPromoteCardSpec["id"], typeof UsersRound>> = {
  amateur: UsersRound,
  trailer: Clapperboard,
  studio: Clapperboard,
  new: Megaphone,
};

function parseScope(raw: string | undefined): Exclude<FanCafeScopeFilter, "all" | "cafe"> | null {
  return SCOPES.find((scope) => scope === raw) ?? null;
}

function CommunityDisclosure({ title, children, initiallyOpen = false }: {
  title: string;
  children: ReactNode;
  initiallyOpen?: boolean;
}) {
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
    <details className="community-layout-disclosure" ref={detailsRef} open={initiallyOpen}>
      <summary>{title}</summary>
      <div className="community-layout-disclosure-body">{children}</div>
    </details>
  );
}

export function CommunityPage() {
  useBilingualI18nRevision();
  const t = useT();
  useDocumentTitle(t(COPY.docTitle));
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const [stageIndex, setStageIndex] = useState(0);
  const feedQuery = normalizeFanCafeSearch(searchParams.get("q") ?? "");
  const updateFeedQuery = useCallback((query: string) => {
    const next = new URLSearchParams(searchParams);
    if (query) next.set("q", query);
    else next.delete("q");
    if (next.toString() === searchParams.toString()) return;
    navigate(
      { pathname: location.pathname, search: next.toString(), hash: location.hash },
      { replace: true, preventScrollReset: true, state: location.state },
    );
  }, [location.hash, location.pathname, location.state, navigate, searchParams]);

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

  const clearQueryParam = useCallback(() => {
    const next = new URLSearchParams(searchParams);
    next.delete("q");
    navigate(
      { pathname: location.pathname, search: next.toString(), hash: location.hash },
      { replace: true, preventScrollReset: true, state: location.state },
    );
  }, [location.hash, location.pathname, location.state, navigate, searchParams]);

  const clearProvenanceParam = useCallback(() => {
    const next = new URLSearchParams(searchParams);
    next.delete("provenance");
    navigate(
      { pathname: location.pathname, search: next.toString(), hash: location.hash },
      { replace: true, preventScrollReset: true, state: location.state },
    );
  }, [location.hash, location.pathname, location.state, navigate, searchParams]);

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
  const heroSummaryKey =
    sectionView === "league"
      ? COPY.stageSummary
      : sectionView === "promote"
        ? COPY.promoteSummary
        : COPY.heroSummary;

  return (
    <PageEntrance variant="rise">
      <div data-spectrum-domain="collab">
        <Container size="wide" className="community-layout py-6 sm:py-8 lg:py-10">
          <CommunityPlazaHeroStage summaryKey={heroSummaryKey} />

          <div className="community-switch mt-3">
            <p className="sr-only">{t(COPY.tagline)}</p>
            <CommunityUnderlineTabs<SectionViewId>
              mode="group"
              ariaLabel={t(COPY.sectionView)}
              layoutId="community-main-section-underline"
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

          <CommunityDisclosure title={t(COPY.browseMenu)}>
            <div className="community-layout-actions">
              <Link href="/showcase" className={buttonClass({ size: "md", className: "min-h-11 rounded-lg [word-break:keep-all]" })}>
                {t(COPY.ctaGallery)}
                <ArrowRight size={16} aria-hidden="true" />
              </Link>
              <Link href="/collaborate" className={buttonClass({ variant: "outline", size: "md", className: "min-h-11 rounded-lg [word-break:keep-all]" })}>
                <MessageCircle size={16} aria-hidden="true" />
                {t(COPY.ctaCollab)}
              </Link>
              <Link href="/community/events" className={buttonClass({ variant: "ghost", size: "md", className: "min-h-11 rounded-lg [word-break:keep-all]" })}>
                <CalendarDays size={16} aria-hidden="true" />
                {t(COPY.ctaEvents)}
              </Link>
              <Link href="/studio/new" className={buttonClass({ variant: "ghost", size: "md", className: "min-h-11 rounded-lg [word-break:keep-all]" })}>
                {t(COPY.directoriesCta)}
                <ArrowRight size={16} aria-hidden="true" />
              </Link>
            </div>
            <nav className="community-layout-directory" aria-labelledby="community-directory-heading">
              <h2 id="community-directory-heading" className="sr-only">{t(COPY.directoriesTitle)}</h2>
              {COMMUNITY_SCOPE_DIRECTORIES.map((entry) => {
                const Icon = COMMUNITY_SCOPE_ICONS[entry.value];
                const visual = COMMUNITY_DIRECTORY_VISUALS[entry.value];
                const labelText = t(COMMUNITY_SCOPE_DIRECTORY_LABEL_KEYS[entry.value]);
                return (
                  <Link
                    key={entry.value}
                    href={entry.href}
                    data-spectrum-domain={visual.domain}
                    className="atelier-chromatic-card group flex min-h-11 flex-col overflow-hidden text-left no-underline [word-break:keep-all]"
                  >
                    <div className="relative aspect-video w-full overflow-hidden border-b border-line/60 bg-panel">
                      <img
                        src={visual.src}
                        alt=""
                        aria-hidden="true"
                        width={640}
                        height={360}
                        loading="lazy"
                        decoding="async"
                        onError={(event) => { event.currentTarget.hidden = true; }}
                        className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03] motion-reduce:transition-none motion-reduce:group-hover:scale-100"
                      />
                    </div>
                    <div className="flex flex-1 flex-col gap-1 p-3">
                      <span className="flex items-center gap-1.5 text-sm font-bold text-fg">
                        <Icon size={16} aria-hidden="true" className="shrink-0 text-[var(--spectrum-domain-pigment,var(--color-accent))]" />
                        <span>{labelText}</span>
                      </span>
                      <span className="line-clamp-1 text-xs leading-5 text-fg-2">
                        {t(COMMUNITY_SCOPE_DIRECTORY_DESCRIPTION_KEYS[entry.value])}
                      </span>
                    </div>
                  </Link>
                );
              })}
            </nav>
          </CommunityDisclosure>

          {feedQuery || activeProvenance ? (
            <div
              data-testid="community-active-query-bar"
              className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-panel/60 px-3 py-2 text-xs"
            >
              <div className="flex flex-wrap items-center gap-1.5">
                {feedQuery ? (
                  <button
                    type="button"
                    data-testid="community-clear-query-chip"
                    onClick={clearQueryParam}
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
                    onClick={clearProvenanceParam}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-accent/45 bg-accent-soft px-3 text-xs font-medium text-accent transition-colors hover:bg-accent/20"
                  >
                    <span>
                      {activeProvenance === "human-verified" ? t(COPY.reaLinkHuman) : t(COPY.reaLinkAiProvenance)}
                    </span>
                    <X size={13} aria-hidden="true" />
                  </button>
                ) : null}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid="community-copy-view-link"
                  onClick={() => void copyViewLink()}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-medium text-fg-2 transition-colors hover:border-line-strong hover:text-fg"
                >
                  {copiedViewLink ? <Check size={13} className="text-good" aria-hidden="true" /> : <Link2 size={13} aria-hidden="true" />}
                  <span>{copiedViewLink ? t(COPY.copiedViewLink) : t(COPY.copyViewLink)}</span>
                </button>
                {copyViewLinkFailed ? (
                  <span role="status" className="text-xs text-fg-2">{t(COPY.copyViewLinkFailed)}</span>
                ) : null}
              </div>
            </div>
          ) : null}

          <div key={sectionView} className="ink-cascade space-y-6 pt-5">
            {showFeed ? (
              <>
                <section className="community-conversations" aria-label={t(COPY.unifiedFeedRegion)}>
                  <FanCafePanel scope="all" targetLabel={t(COPY.unifiedFeedLabel)} compact hideSpaceGuide routeSearch={{ query: effectiveFeedQuery, onChange: updateFeedQuery }} />
                </section>
                <CommunityFanPulseStrip />
                <CommunityDisclosure title={t(COPY.guideSection)}>
                  <section
                    aria-label={t(COPY.quickGuideRegion)}
                    data-testid="community-quick-guide"
                    className="mt-5 rounded-xl bg-raised/65 p-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-medium text-fg-2 [word-break:keep-all]">
                        {t(COPY.quickGuidePrompt)}
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {([
                          { href: "/reviews", label: COPY.quickReviews, accent: false },
                          { href: "/community/timelapses", label: COPY.quickTimelapse, accent: false },
                          { href: "/community/promote/new", label: COPY.quickPromoteNew, accent: true },
                          { href: "/showcase/promo", label: COPY.quickPromoVideo, accent: false },
                          { href: "/cuts", label: COPY.quickCuts, accent: false },
                          { href: "/newsletter", label: COPY.quickNewsletter, accent: false },
                          { href: "/community/participate", label: COPY.quickParticipate, accent: false },
                        ] as const).map((item) => (
                          <Link
                            key={item.href}
                            href={item.href}
                            className={
                              item.accent
                                ? "atelier-kinetic-pill ink-arrow min-h-11 text-xs font-semibold [word-break:keep-all]"
                                : "ink-arrow inline-flex min-h-11 items-center gap-1 rounded-lg bg-card px-3 text-xs font-medium text-fg-2 transition-colors duration-150 hover:bg-panel hover:text-fg motion-reduce:transition-none [word-break:keep-all]"
                            }
                          >
                            {t(item.label)}
                            <ArrowRight size={12} aria-hidden="true" />
                          </Link>
                        ))}
                      </div>
                    </div>
                  </section>
                </CommunityDisclosure>
              </>
            ) : null}

            {showLeague ? (
              <CommunityDisclosure key={`league-${sectionView}`} title={t(COPY.leagueSection)} initiallyOpen={sectionView === "league"}>
                <section
                  aria-label={t(COPY.leagueRegion)}
                  data-testid="community-promotion-league-strip"
                  className="community-stages"
                >
                  <header>
                    <p>{t(COPY.leagueEyebrow)}</p>
                    <h2>{t(COPY.leagueHeading)}</h2>
                    <p>{t(COPY.stageHelp)}</p>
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
                            <p>{t(labels.meter)}</p>
                            <h3>{t(labels.label)}</h3>
                            <p>{t(labels.description)}</p>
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

                <CommunityActivityPreview />
              </CommunityDisclosure>
            ) : null}

            {showPromote ? (
              <CommunityDisclosure key={`promote-${sectionView}`} title={t(COPY.promoteSection)} initiallyOpen={sectionView === "promote"}>
                <Section
                  className="mt-4 sm:mt-6"
                  eyebrow={t(COPY.promoteEyebrow)}
                  title={t(COPY.promoteTitle)}
                  desc={t(COPY.promoteDescription)}
                >
                  <div
                    data-testid="community-promote-visual-grid"
                    className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4"
                    data-ink-stagger
                  >
                    {COMMUNITY_PROMOTE_CARDS.map((card) => {
                      const Icon = PROMOTE_CARD_ICONS[card.id];
                      return (
                        <Link
                          key={card.id}
                          href={card.href}
                          data-spectrum-domain={card.domain}
                          className="atelier-chromatic-card group flex min-h-11 flex-col overflow-hidden text-left no-underline [word-break:keep-all]"
                        >
                          <div className="relative aspect-video w-full overflow-hidden border-b border-line/60 bg-panel">
                            <img
                              src={card.src}
                              alt=""
                              aria-hidden="true"
                              width={640}
                              height={360}
                              loading="lazy"
                              decoding="async"
                              onError={(event) => { event.currentTarget.hidden = true; }}
                              className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03] motion-reduce:transition-none motion-reduce:group-hover:scale-100"
                            />
                          </div>
                          <div className="flex flex-1 flex-col gap-1.5 p-3.5">
                            <span className="flex items-center gap-1.5 text-sm font-bold text-fg">
                              <Icon size={16} aria-hidden="true" className="shrink-0 text-[var(--spectrum-domain-pigment,var(--color-accent))]" />
                              <span>{t(card.titleKey)}</span>
                            </span>
                            <span className="line-clamp-1 flex-1 text-xs leading-5 text-fg-2">
                              {t(card.descriptionKey)}
                            </span>
                            <span className="mt-1 inline-flex items-center gap-1 text-xs font-bold text-[var(--spectrum-domain-pigment,var(--color-accent))]">
                              <span>{t(card.ctaKey)}</span>
                              <ArrowRight size={13} aria-hidden="true" className="transition-transform duration-150 group-hover:translate-x-0.5 motion-reduce:transition-none" />
                            </span>
                          </div>
                        </Link>
                      );
                    })}
                  </div>
                  <details className="mt-4 rounded-xl border border-line bg-panel/45 px-4 py-1 open:pb-3">
                    <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 py-2 text-xs font-medium text-fg-2 [&::-webkit-details-marker]:hidden">
                      <span>{t(COPY.reaSupportSummary)}</span>
                    </summary>
                    <div
                      data-testid="community-rea-creator-showcase-bar"
                      className="space-y-2.5 border-t border-line/70 pt-3 text-xs"
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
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
                    </div>
                  </details>
                </Section>
              </CommunityDisclosure>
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
