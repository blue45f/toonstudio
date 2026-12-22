import {
  ArrowRight,
  CalendarDays,
  Check,
  Download,
  Gift,
  Headphones,
  Link2,
  Megaphone,
  MessagesSquare,
  ShieldCheck,
  X,
} from "lucide-react";
import { useMemo, useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";

import Link from "@/shared/navigation/router-link";
import {
  NOTEBOOKLM_HORIZON_AUDIO_GUIDES_4,
  resolveAtelierHorizonHeroLocale,
} from "@/shared/audio/atelier-horizon-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import { copyText } from "@/shared/lib/copy-text";
import { ActionableEmptyState } from "@/shared/components/ActionableEmptyState";
import { FanCafePanel } from "@/domains/community/public/fan-cafe-panel";
import { CampusObjectSource } from "@/shared/components/spatial-campus/CampusObjectSource";
import { normalizeLocaleCode, useI18n, useT } from "@/shared/lib/i18n";
import { cn } from "@/shared/lib/utils";
import {
  useDocumentTitle,
  useMetaDescription,
  usePageSocialMeta,
} from "@/shared/seo/use-document-title";

import { PeerBenchmarkVisualBriefHud } from "../components/PeerBenchmarkVisualBriefHud";
import { IntroTabs, type IntroTab } from "../public/intro-tabs";

import { EVENT_STATUS_I18N_KEY, MARKETING_EVENTS, resolveMarketingEventStatus } from "./event-catalog";
import { EventArtwork } from "./EventArtwork";
import { EventCard } from "./EventCard";
import {
  buildEventsHubCsv,
  downloadEventsHubCsv,
  filterMarketingEvents,
  parseEventsStatusFilterParam,
  type EventStatusFilter,
} from "./events-hub-csv";
import { useMarketingEventText } from "./marketing-event-copy";

import "../marketing-page.css";
import "./events-hub.css";

const GUIDE_CARDS = [
  { icon: Megaphone, titleKey: "page.events.guide.1.title", bodyKey: "page.events.guide.1.body" },
  { icon: CalendarDays, titleKey: "page.events.guide.2.title", bodyKey: "page.events.guide.2.body" },
  { icon: ShieldCheck, titleKey: "page.events.guide.3.title", bodyKey: "page.events.guide.3.body" },
] as const;

/** 이벤트 보드의 탭: 공식 이벤트 · 이벤트 가이드 · 커뮤니티 게시판. */
type EventsTab = "official" | "guide" | "community";

/** 예전 섹션 앵커(`/events#guide`, `/events#board`)를 탭으로 연다. */
const EVENTS_TAB_ANCHORS: Readonly<Record<string, EventsTab>> = { "#guide": "guide", "#board": "official" };
const TOUR_TECH_AUDIO_GUIDE = NOTEBOOKLM_HORIZON_AUDIO_GUIDES_4[3];

/** 공식 이벤트 카탈로그가 비었을 때의 안내 문구. 카탈로그는 시즌 따라 비워질 수 있다. */
const OFFICIAL_EMPTY = {
  title: { ko: "지금 진행 중인 공식 이벤트가 없어요", en: "No official events are running right now" },
  description: {
    ko: "새 이벤트가 열리면 이 자리에 가장 먼저 올라와요. 그전까지는 커뮤니티 이벤트 게시판에서 소식을 먼저 나눠 보세요.",
    en: "New events land here first when they open. Until then, share and find news on the community events board.",
  },
  primary: { ko: "커뮤니티 이벤트 게시판", en: "Community events board" },
} as const;

/**
 * /events — 소개·영상 페이지(.mk-page)와 같은 히어로 문법(눈썹 → 제목 → 리드 → 행동)을 쓴다.
 * 공식 이벤트 카드와 커뮤니티 게시판은 기존 구성요소를 그대로 재사용한다.
 */
export function EventsHubPage() {
  const text = useMarketingEventText();
  const t = useT();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const statusFilter = parseEventsStatusFilterParam(searchParams.get("status"));
  const searchQuery = (searchParams.get("q") ?? "").trim();
  const [copiedLink, setCopiedLink] = useState(false);
  const [showAudioGuide, setShowAudioGuide] = useState(false);
  const language = useI18n((state) => state.lang);
  const isKo = normalizeLocaleCode(language) === "ko";
  const heroCopy = resolveAtelierHorizonHeroLocale("events-hub", isKo ? "ko" : "en");
  const title = t("page.events.hero.title");
  const description = t("page.events.hero.lede");

  useDocumentTitle(title);
  useMetaDescription(description);
  usePageSocialMeta({ canonicalPath: "/events", title, description });

  const tabs: readonly IntroTab<EventsTab>[] = [
    { id: "official", label: t("page.events.board.official"), icon: CalendarDays },
    { id: "guide", label: t("page.events.guide.title"), icon: Megaphone },
    { id: "community", label: t("page.events.board.community"), icon: MessagesSquare },
  ];
  const featured = MARKETING_EVENTS[0];
  const featuredHref = featured ? `/events/${encodeURIComponent(featured.slug)}` : "/community/events";
  const visibleEvents = useMemo(
    () => filterMarketingEvents(MARKETING_EVENTS, statusFilter, searchQuery),
    [searchQuery, statusFilter],
  );

  const statusOptions: readonly { id: EventStatusFilter; label: string }[] = [
    { id: "all", label: text({ ko: "전체", en: "All" }) },
    { id: "active", label: text({ ko: "진행 중", en: "Active" }) },
    { id: "upcoming", label: text({ ko: "예정", en: "Upcoming" }) },
    { id: "ended", label: text({ ko: "종료", en: "Ended" }) },
  ];

  function updateStatusFilter(nextStatus: EventStatusFilter) {
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous);
      if (nextStatus === "all") next.delete("status");
      else next.set("status", nextStatus);
      return next;
    }, { replace: true });
  }

  function updateSearchQuery(value: string) {
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous);
      const trimmed = value.trim();
      if (trimmed) next.set("q", trimmed);
      else next.delete("q");
      return next;
    }, { replace: true });
  }

  async function handleCopyEventsLink() {
    try {
      if (!(await copyText(
        `${window.location.origin}${location.pathname}${location.search}${location.hash}`,
      ))) throw new Error("copy failed");
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      setCopiedLink(false);
    }
  }

  function handleExportEventsCsv() {
    const csv = buildEventsHubCsv(visibleEvents, isKo);
    downloadEventsHubCsv("toonstudio-events-schedule.csv", csv);
  }

  return (
    <div className="mk-page events-hub" lang={language}>
      <header className="mk-shell events-hub__hero">
        <SceneHead
          scene="fest"
          title={text({ ko: "이벤트", en: "Events" })}
          titleId="events-hub-title"
          action={{ label: text({ ko: "참여", en: "Join" }), to: featuredHref, icon: ArrowRight }}
          more={[{ label: t("page.events.hero.secondary"), to: "/community/events", icon: MessagesSquare }] satisfies MoreItem[]}
          moreLabel={text({ ko: "더보기", en: "More" })}
        />
        {featured ? (
          <Link className="events-hub__featured" href={featuredHref}>
            <EventArtwork event={featured} priority />
            <span className="events-hub__featured-copy">
              <span className="mk-badge"><Gift size={13} aria-hidden="true" />{t(EVENT_STATUS_I18N_KEY[resolveMarketingEventStatus(featured)])}</span>
              <small>{text(featured.eyebrow)}</small>
              <strong>{text(featured.title)}</strong>
              <span className="events-hub__featured-cta">{t("page.events.card.view")}<ArrowRight size={15} aria-hidden="true" /></span>
            </span>
          </Link>
        ) : null}
      </header>

      <div className="mk-shell mt-4">
        <AtelierPageVisualHero
          {...heroCopy}
          testId="events-hub-hero"
          actions={
            TOUR_TECH_AUDIO_GUIDE ? (
              <div className="grid w-full gap-2 [word-break:keep-all]">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    data-testid="events-hub-horizon-audio-toggle"
                    aria-pressed={showAudioGuide}
                    onClick={() => setShowAudioGuide((open) => !open)}
                    className={cn(
                      "inline-flex min-h-11 items-center gap-2 rounded-lg border px-3.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                      showAudioGuide
                        ? "border-accent bg-accent text-on-accent"
                        : "border-line bg-panel text-fg hover:border-accent hover:text-accent",
                    )}
                  >
                    {showAudioGuide ? (
                      <X size={15} aria-hidden="true" className="shrink-0" />
                    ) : (
                      <Headphones size={15} aria-hidden="true" className="shrink-0" />
                    )}
                    <span>
                      {showAudioGuide
                        ? text({ ko: "오디오 브리핑 닫기", en: "Close audio brief" })
                        : text({ ko: "한국어 오디오 브리핑 청음", en: "Listen to Korean audio brief" })}
                    </span>
                  </button>
                </div>
                {showAudioGuide ? (
                  <div className="rounded-xl border border-line bg-panel p-2.5">
                    <p className="m-0 mb-2 text-xs font-semibold text-fg [word-break:keep-all]">
                      {isKo ? TOUR_TECH_AUDIO_GUIDE.titleKo : TOUR_TECH_AUDIO_GUIDE.titleEn}
                    </p>
                    <audio
                      controls
                      preload="none"
                      src={TOUR_TECH_AUDIO_GUIDE.src}
                      aria-label={isKo ? TOUR_TECH_AUDIO_GUIDE.titleKo : TOUR_TECH_AUDIO_GUIDE.titleEn}
                      className="w-full"
                    >
                      <track
                        kind="captions"
                        src={TOUR_TECH_AUDIO_GUIDE.captionsSrc}
                        srcLang="ko"
                        label={text({ ko: "한국어 자막", en: "Korean captions" })}
                        default
                      />
                    </audio>
                  </div>
                ) : null}
              </div>
            ) : undefined
          }
        />
      </div>

      <CampusObjectSource objects={MARKETING_EVENTS.map((event) => ({
        id: event.id,
        title: text(event.title),
        href: `/events/${encodeURIComponent(event.slug)}`,
        kind: "event",
        exposure: "public",
      }))} />

      <section className="mk-shell events-hub__section" aria-labelledby="events-board-title">
        <div className="events-hub__board-head flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="mk-eyebrow">EVENTS</p>
            <h2 id="events-board-title" className="mk-h2">{t("page.events.board.title")}</h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="events-hub-copy-link"
              onClick={() => void handleCopyEventsLink()}
              className="mk-button min-h-11"
            >
              {copiedLink ? <Check size={15} aria-hidden="true" /> : <Link2 size={15} aria-hidden="true" />}
              {copiedLink
                ? text({ ko: "주소 복사됨", en: "Link copied" })
                : text({ ko: "이벤트 주소 복사", en: "Copy events link" })}
            </button>
            <button
              type="button"
              data-testid="events-hub-export-csv"
              disabled={visibleEvents.length === 0}
              onClick={handleExportEventsCsv}
              className="mk-button min-h-11"
            >
              <Download size={15} aria-hidden="true" />
              {text({ ko: "공식 일정 CSV", en: "Export schedule CSV" })}
            </button>
          </div>
        </div>
        <PeerBenchmarkVisualBriefHud
          locale={isKo ? "ko" : "en"}
          testId="events-hub-visual-hud"
          buttonTestId="events-hub-audio-btn"
          className="mt-4"
          title={
            text({
              ko: `공식 이벤트 현황 · ${visibleEvents.length}/${MARKETING_EVENTS.length}건 표시`,
              en: `Official events · ${visibleEvents.length}/${MARKETING_EVENTS.length} shown`,
            })
          }
          segments={[
            {
              id: "active",
              label: text({ ko: "진행 중", en: "Active" }),
              count: MARKETING_EVENTS.filter((e) => resolveMarketingEventStatus(e) === "active").length,
              tone: "good",
            },
            {
              id: "upcoming",
              label: text({ ko: "예정", en: "Upcoming" }),
              count: MARKETING_EVENTS.filter((e) => resolveMarketingEventStatus(e) === "upcoming").length,
              tone: "accent",
            },
            {
              id: "ended",
              label: text({ ko: "종료", en: "Ended" }),
              count: MARKETING_EVENTS.filter((e) => resolveMarketingEventStatus(e) === "ended").length,
              tone: "muted",
            },
          ]}
        />

        <IntroTabs
          tabs={tabs}
          fallback="official"
          label={t("page.events.board.title")}
          idPrefix="events-board"
          param="tab"
          anchors={EVENTS_TAB_ANCHORS}
          mount="visited"
          className="events-hub__tabs"
          panelClassName="mt-4"
        >
          {(id) => id === "official" ? (
            <>
              <div
                data-testid="events-hub-filter-bar"
                className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-card p-3"
              >
                <div
                  role="group"
                  aria-label={text({ ko: "이벤트 상태 필터", en: "Event status filter" })}
                  className="flex flex-wrap items-center gap-1.5"
                >
                  {statusOptions.map((option) => {
                    const active = statusFilter === option.id;
                    return (
                      <button
                        key={option.id}
                        type="button"
                        aria-pressed={active}
                        data-testid={`events-hub-status-${option.id}`}
                        onClick={() => updateStatusFilter(option.id)}
                        className={cn(
                          "inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border px-3 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70",
                          active
                            ? "border-accent bg-accent text-on-accent"
                            : "border-line bg-panel text-fg-2 hover:border-line-strong hover:text-fg",
                        )}
                      >
                        {option.label}
                      </button>
                    );
                  })}
                </div>
                <div className="flex items-center gap-2">
                  <label className="sr-only" htmlFor="events-hub-search">
                    {text({ ko: "공식 이벤트 검색", en: "Search official events" })}
                  </label>
                  <input
                    id="events-hub-search"
                    type="search"
                    data-testid="events-hub-search-input"
                    value={searchQuery}
                    onChange={(event) => updateSearchQuery(event.target.value)}
                    placeholder={text({ ko: "이벤트 제목·혜택 검색", en: "Search events" })}
                    className="min-h-11 rounded-lg border border-line bg-panel px-3 text-xs text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
                  />
                </div>
              </div>
              {visibleEvents.length > 0 ? (
                <div id="board" className="events-hub__cards">
                  {visibleEvents.map((event) => <EventCard key={event.id} event={event} />)}
                </div>
              ) : (
                statusFilter !== "all" || searchQuery ? (
                  <ActionableEmptyState
                    icon={CalendarDays}
                    art="search"
                    title={text({ ko: "조건에 맞는 이벤트가 없어요", en: "No events match these conditions" })}
                    description={text({ ko: "상태 필터나 검색어를 지우면 전체 이벤트를 다시 볼 수 있어요.", en: "Clear the status filter or search to see all events again." })}
                    primary={(
                      <button type="button" className="inline-flex min-h-11 items-center rounded-xl bg-accent px-4 text-sm font-bold text-on-accent" onClick={() => { updateStatusFilter("all"); updateSearchQuery(""); }}>
                        {text({ ko: "필터·검색어 초기화", en: "Clear filter and search" })}
                      </button>
                    )}
                  />
                ) : (
                  <ActionableEmptyState
                    icon={CalendarDays}
                    title={text(OFFICIAL_EMPTY.title)}
                    description={text(OFFICIAL_EMPTY.description)}
                    primary={{ href: "/community/events", label: text(OFFICIAL_EMPTY.primary) }}
                  />
                )
              )}
            </>
          ) : id === "guide" ? (
            <ol id="guide" className="events-hub__guide mk-rail">
              {GUIDE_CARDS.map(({ icon: Icon, titleKey, bodyKey }, index) => (
                <li key={titleKey} className="events-hub__guide-card mk-card">
                  <span className="events-hub__guide-step" aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
                  <Icon size={20} aria-hidden="true" />
                  <h3>{t(titleKey)}</h3>
                  <p>{t(bodyKey)}</p>
                </li>
              ))}
            </ol>
          ) : (
            <FanCafePanel
              scope="pencafe"
              targetId="events-hub"
              targetLabel={title}
              initialKind="event"
              compact
              emptyGuide={{
                icon: CalendarDays,
                title: t("page.events.empty.title"),
                description: t("page.events.empty.body"),
                primary: { href: "#fan-cafe-composer", label: t("page.events.empty.primary") },
                secondary: { href: "/community/events", label: t("page.events.empty.secondary") },
              }}
            />
          )}
        </IntroTabs>
      </section>
    </div>
  );
}

export default EventsHubPage;
