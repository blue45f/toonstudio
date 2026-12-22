import { communityStatusText } from "./community-status-i18n";
import { BadgeCheck, CalendarDays, Check, Clock3, Copy, Link2, MapPin, Megaphone, PenLine, ShieldCheck, Users } from "lucide-react";
import { useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";

import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";

import { FanCafePanel } from "./components/fan-cafe-panel";
import { CommunityEventsBoard } from "./components/community-events-board";
import { EventFormatChecklistVisualBar } from "./EventFormatChecklistVisualBar";

import "./community-workroom.css";

import { copyText } from "@/shared/lib/copy-text";
import { useDocumentTitle } from "@/shared/seo/use-document-title";
import { Container } from "@/shared/components/section";
import { SiteContextualSubNav } from "@/shared/components/site-contextual-subnav";
import { introItemProps } from "@/shared/components/page-intro/page-intro-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useApp } from "@/shared/lib/store";
import { requestAuthModalOpen } from "@/domains/auth/public/session/auth-modal-intent";

import { ATELIER_DOMAIN_PAGE_HEROES_24 } from "@/shared/audio/atelier-saturation-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { SceneHead } from "@/shared/components/scene/SceneHead";

const EVENTS_HERO = ATELIER_DOMAIN_PAGE_HEROES_24["community-events"];

const FIELD_ICONS = [CalendarDays, MapPin, Clock3, Link2] as const;

type EventFormatId = "all" | "exhibition" | "meetup" | "online-ama";

const EVENT_FORMAT_OPTIONS: readonly {
  readonly id: EventFormatId;
  readonly ko: string;
  readonly en: string;
  readonly templateKo: string;
  readonly templateEn: string;
}[] = [
  {
    id: "all",
    ko: "전체 행사 양식",
    en: "All formats",
    templateKo: "[행사 안내] 일시: YYYY-MM-DD / 장소: 온·오프라인 / 신청 마감: YYYY-MM-DD / 공식 링크: (개인 연락처·티켓 거래 기재 금지)",
    templateEn: "[Event Notice] Date: YYYY-MM-DD / Venue: Online or Offline / Deadline: YYYY-MM-DD / Official Link: (No personal contacts or ticket resales)",
  },
  {
    id: "exhibition",
    ko: "오프라인 전시·배포전",
    en: "Exhibition & Fair",
    templateKo: "[전시·배포전] 행사일: YYYY-MM-DD / 전시장·부스 위치: / 입장·사전예약 마감: / 주최 공식 페이지: (현장 개인 거래 금지)",
    templateEn: "[Exhibition & Fair] Date: YYYY-MM-DD / Hall & Booth: / RSVP Deadline: / Organizer Official URL: (No private ticket trades)",
  },
  {
    id: "meetup",
    ko: "창작자·독자 모임",
    en: "Creator & Fan Meetup",
    templateKo: "[창작·독자 모임] 일시: YYYY-MM-DD / 지역·공간: / 모집 정원 및 마감일: / 공식 신청 폼 링크: (개인 연락처 비공개)",
    templateEn: "[Creator & Fan Meetup] Date: YYYY-MM-DD / City & Venue: / Capacity & Deadline: / Official Form URL: (Keep personal contacts private)",
  },
  {
    id: "online-ama",
    ko: "온라인 드로잉·AMA",
    en: "Online Stream & AMA",
    templateKo: "[온라인 라이브·AMA] 방송 일시: YYYY-MM-DD HH:MM / 진행 채널: / 사전 질문 마감: / 공식 공지 URL:",
    templateEn: "[Online Stream & AMA] Time: YYYY-MM-DD HH:MM / Streaming Channel: / Question Deadline: / Official Notice URL:",
  },
];

function parseEventFormat(raw: string | null): EventFormatId {
  return raw === "exhibition" || raw === "meetup" || raw === "online-ama" ? raw : "all";
}

const EVENT_GUIDE = [
  {
    icon: Megaphone,
    title: "공식 이벤트와 구분",
    titleEn: "Official vs. community",
    summary: "운영 공지는 공식 이벤트 허브에서, 창작자·팬 소식은 이곳에서",
    summaryEn: "Official announcements live in the event hub; creator and fan news lives here",
    detail: "ToonStudio가 직접 운영하는 프로모션은 공식 이벤트 허브에서 확인하고, 이곳에서는 창작자와 팬, 행사 주최자가 정보를 나눠요.",
    detailEn: "Promotions run directly by ToonStudio appear in the official event hub; this board is where creators, fans, and organizers share information.",
  },
  {
    icon: CalendarDays,
    title: "일정 · 장소를 명확하게",
    titleEn: "Keep the date and place clear",
    summary: "날짜·장소·신청 마감·공식 링크를 함께 적어 주세요",
    summaryEn: "Include the date, venue, application deadline, and official link",
    detail: "행사 날짜, 지역, 신청 마감과 공식 안내 링크를 본문과 태그에 함께 적어 다른 사용자가 빠르게 확인할 수 있게 해주세요.",
    detailEn: "Add the event date, location, application deadline, and official info link to the body and tags so others can verify quickly.",
  },
  {
    icon: ShieldCheck,
    title: "안전한 참여",
    titleEn: "Participate safely",
    summary: "티켓 거래·연락처는 공개 글에 올리지 마세요",
    summaryEn: "Don't post ticket trades or contact info in public posts",
    detail: "티켓 거래·개인 연락처·미성년자 정보는 공개 게시물에 직접 올리지 말고, 신고 기능과 행사 주최자의 공식 채널을 우선 이용하세요.",
    detailEn: "Don't post ticket trades, personal contact details, or minors' information in public posts — use the report feature and the organizer's official channels first.",
  },
] as const;

function EventChannelCard({
  icon: Icon,
  badge,
  badgeTone,
  title,
  who,
  what,
  cta,
}: {
  readonly icon: typeof BadgeCheck;
  readonly badge: string;
  readonly badgeTone: string;
  readonly title: string;
  readonly who: string;
  readonly what: string;
  readonly cta: { readonly href: string; readonly label: string };
}) {
  return (
    <article className="flex flex-col rounded-2xl bg-raised/65 p-5 shadow-[inset_0_2px_0_var(--spectrum-pigment-collab)]">
      <div className="flex items-center justify-between gap-2">
        <span className={`rounded-md px-2.5 py-0.5 text-xs font-medium ${badgeTone}`}>{badge}</span>
        <Icon size={18} className="text-pigment-collab" aria-hidden="true" />
      </div>
      <h3 className="mt-3 text-base font-semibold text-fg">{title}</h3>
      <dl className="mt-3 space-y-2 text-sm">
        <div className="flex gap-2">
          <dt className="shrink-0 font-medium text-fg-3">누가</dt>
          <dd className="text-fg-2">{who}</dd>
        </div>
        <div className="flex gap-2">
          <dt className="shrink-0 font-medium text-fg-3">무엇을</dt>
          <dd className="text-fg-2">{what}</dd>
        </div>
      </dl>
      <Link
        to={cta.href}
        className="mt-4 inline-flex min-h-11 items-center justify-center rounded-lg bg-card px-4 text-sm font-medium text-fg transition-colors hover:bg-panel"
      >
        {cta.label}
      </Link>
    </article>
  );
}

export function CommunityEventsPage() {
  useDocumentTitle("이벤트 게시판 · 창작자와 팬이 만나는 일정");
  const t = useBilingual("domains.community.CommunityEventsPage");
  const userId = useApp((state) => state.userId);
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const selectedFormat = parseEventFormat(searchParams.get("format"));
  const [copyResult, setCopyResult] = useState<{ kind: "template" | "link"; value: string; ok: boolean } | null>(null);

  const activePreset = EVENT_FORMAT_OPTIONS.find((opt) => opt.id === selectedFormat) ?? EVENT_FORMAT_OPTIONS[0];
  const composerHref = "#fan-cafe-composer";
  const officialLabel = t("운영팀 공식 이벤트", "Official ToonStudio events");
  const writeLabel = userId ? t("행사 글 쓰기", "Write an event post") : t("로그인하고 행사 글 쓰기", "Sign in to write an event post");
  const composerLinkLabel = userId ? writeLabel : t("글쓰기 조건 보기", "See posting requirements");

  const template = t(activePreset.templateKo, activePreset.templateEn);
  const shareUrl = `${typeof window === "undefined" ? "" : window.location.origin}/community/events${selectedFormat === "all" ? "" : `?format=${selectedFormat}`}`;
  const currentCopy = copyResult?.value === (copyResult?.kind === "template" ? template : shareUrl) ? copyResult : null;
  const copiedTemplate = currentCopy?.ok && currentCopy.kind === "template";
  const copiedLink = currentCopy?.ok && currentCopy.kind === "link";

  const handleSelectFormat = (nextFormat: EventFormatId) => {
    setCopyResult(null);
    const next = new URLSearchParams(searchParams);
    if (nextFormat === "all") next.delete("format");
    else next.set("format", nextFormat);
    navigate(
      { pathname: location.pathname, search: next.toString(), hash: location.hash },
      { replace: true, preventScrollReset: true, state: location.state },
    );
  };

  const copySelection = async (kind: "template" | "link") => {
    const value = kind === "template" ? template : shareUrl;
    const ok = await copyText(value);
    setCopyResult({ kind, value, ok });
  };

  return (
    <Container size="wide" className="event-desk relative py-6 sm:py-8 lg:py-10">
      <SceneHead scene="fest" title={t("모임", "Events")} titleId="community-events-title" className="mb-5"
        corner={<SiteContextualSubNav />}
        action={userId
          ? { label: t("열기", "Host"), icon: PenLine, href: composerHref }
          : { label: t("열기", "Host"), icon: PenLine, onSelect: () => requestAuthModalOpen({ reason: "protected-action", source: "community-events", mode: "login" }) }}
        more={[{ label: officialLabel, icon: CalendarDays, to: "/events" }]} moreLabel={t("더보기", "More")} />

      <div className="mb-5">
        <AtelierPageVisualHero
          testId="community-events-visual-hero"
          imageSrc={EVENTS_HERO.src}
          imageAlt={t(EVENTS_HERO.altKo, EVENTS_HERO.altEn)}
          eyebrow={t(EVENTS_HERO.eyebrowKo, EVENTS_HERO.eyebrowEn)}
          title={t(EVENTS_HERO.titleKo, EVENTS_HERO.titleEn)}
          subtitle={t(EVENTS_HERO.subtitleKo, EVENTS_HERO.subtitleEn)}
          chips={EVENTS_HERO.chips.map((chip) => ({
            label: t(chip.labelKo, chip.labelEn),
            value: t(chip.valueKo, chip.valueEn),
          }))}
          disclosureLabel={t("행사 공지 필수 확인", "Event posting checklist")}
          disclosureCount={3}
        >
          <p className="m-0">{t("운영팀 프로모션은 공식 이벤트 허브에서, 창작자·팬 모임은 이 게시판에서 나눠요.", "Official ToonStudio promos live in the event hub; creator and fan meetups live here.")}</p>
          <p className="m-0">{t("날짜·장소·신청 마감·공식 안내 링크를 함께 적고, 개인 연락처나 티켓 거래는 올리지 마세요.", "Include date, venue, deadline, and official link; never post personal contacts or ticket trades.")}</p>
        </AtelierPageVisualHero>
      </div>

      <section aria-labelledby="community-events-feed-title" className="event-posts">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 id="community-events-feed-title" className="text-lg font-semibold text-fg">{t("커뮤니티 행사 글", "Community event posts")}</h2>
            <p className="mt-1 text-xs text-fg-2">{t("글에 표시된 날짜는 게시일이에요.", "The date shown on a post is its publication date.")}</p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5" aria-live="polite">
            <button
              type="button"
              data-testid="community-events-copy-template-btn"
              onClick={() => void copySelection("template")}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-medium text-fg-2 hover:bg-raised"
            >
              {copiedTemplate ? <Check size={13} className="text-good" aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
              <span>{copiedTemplate ? t("양식 복사됨", "Template copied") : t("필수 항목 양식 복사", "Copy post template")}</span>
            </button>
            <button
              type="button"
              data-testid="community-events-copy-link-btn"
              onClick={() => void copySelection("link")}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-medium text-fg-2 hover:bg-raised"
            >
              {copiedLink ? <Check size={13} className="text-good" aria-hidden="true" /> : <Link2 size={13} aria-hidden="true" />}
              <span>{copiedLink ? t("링크 복사됨", "Link copied") : t("게시판 링크 복사", "Copy board link")}</span>
            </button>
          </div>
        </div>

        <div
          data-testid="community-events-template-bar"
          role="group"
          aria-label={t("행사 유형별 작성 양식 프리셋", "Event post format presets")}
          className="event-template-choices"
        >
          {EVENT_FORMAT_OPTIONS.map((item) => {
            const active = item.id === selectedFormat;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={active}
                data-testid={`community-events-format-${item.id}`}
                onClick={() => handleSelectFormat(item.id)}
                className={
                  active
                    ? "min-h-11 rounded-full border border-accent/55 bg-accent-soft px-3.5 text-xs font-semibold text-accent"
                    : "min-h-11 rounded-full border border-line bg-card px-3.5 text-xs font-medium text-fg-2 hover:bg-raised"
                }
              >
                {t(item.ko, item.en)}
              </button>
            );
          })}
        </div>
        <EventFormatChecklistVisualBar
          formatId={selectedFormat}
          formatLabel={t(activePreset.ko, activePreset.en)}
          fieldCount={template.split(" / ").length}
        />
        <details className="event-template" key={selectedFormat} open={selectedFormat !== "all"}>
          <summary>{t("양식 미리보기", "Preview the template")}</summary>
          <ol>
            {template.split(" / ").map((field, index) => {
              const Icon = FIELD_ICONS[index] ?? Link2;
              return (
                <li key={field}>
                  <Icon size={18} aria-hidden="true" />
                  <span>{field}</span>
                </li>
              );
            })}
          </ol>
          <p>{t("양식을 복사한 뒤 글쓰기에서 붙여 넣고, 주최자의 공식 안내를 확인해 채워 주세요.", "Copy the template into the post editor. Fill in details from the organizer’s official notice.")}</p>
        </details>
        {currentCopy && !currentCopy.ok && (
          <label className="event-manual-copy">
            <span role="status">{t("복사하지 못했어요. 아래 내용을 직접 복사하세요.", "Copy failed. Select and copy the text below.")}</span>
            <textarea readOnly rows={currentCopy.kind === "template" ? 3 : 2} onFocus={(event) => event.currentTarget.select()} value={currentCopy.value} />
          </label>
        )}

        <FanCafePanel
          scope="pencafe"
          targetId="community-events"
          targetLabel="이벤트 게시판"
          initialKind="event"
          feedFirst
          emptyGuide={{
            icon: CalendarDays,
            title: communityStatusText("community.status.events.emptyTitle", "아직 올라온 이벤트 소식이 없어요"),
            description:
              t("날짜와 장소, 신청 방법을 적어 행사 소식을 공유해 보세요.", "Share an event with its date, location, and how to register."),
            primary: { href: composerHref, label: composerLinkLabel },
            secondary: { href: "/events", label: officialLabel },
          }}
        />
      </section>
      <SiteDisclosure title={t("운영팀 공식 일정 보기", "See the official schedule")} icon={CalendarDays} className="mt-5">
        <CommunityEventsBoard />
      </SiteDisclosure>
      <SiteDisclosure title={t("게시판 이용 안내 · 다른 행사 찾기", "Board guide and other events")} className="mt-5">
        <Link to="/ecosystem/fandom" className="inline-flex min-h-11 items-center rounded-lg border border-line px-4 text-sm font-medium text-fg-2 hover:text-fg">{t("팬덤 · 코스프레 허브", "Fandom and cosplay hub")}</Link>
      <section aria-label={t("공식 이벤트와 커뮤니티 게시판 비교", "Comparing official events and the community board")} className="mt-8">
        <h2 className="text-lg font-semibold tracking-tight text-fg">{t("두 채널은 이렇게 달라요", "The two channels at a glance")}</h2>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <EventChannelCard
            icon={BadgeCheck}
            badge={t("공식", "Official")}
            badgeTone="bg-accent-soft text-accent"
            title={t("공식 이벤트", "Official events")}
            who={t("ToonStudio 운영팀이 직접 진행", "Run directly by the ToonStudio team")}
            what={t("공모전·프로모션·업데이트 안내", "Contests, promotions, and update announcements")}
            cta={{ href: "/events", label: t("공식 이벤트 보기", "View official events") }}
          />
          <EventChannelCard
            icon={Users}
            badge={t("커뮤니티 · 현재 페이지", "Community · this page")}
            badgeTone="bg-pigment-collab/15 text-pigment-collab"
            title={t("이벤트 게시판", "Event board")}
            who={t("창작자·팬·행사 주최자가 자유롭게 공유", "Shared freely by creators, fans, and organizers")}
            what={t("전시·팬 행사·창작 모임 소식", "Exhibitions, fan events, and creator meetups")}
            cta={{ href: composerHref, label: composerLinkLabel }}
          />
        </div>
      </section>

      <section aria-label={t("게시판 이용 가이드", "Board usage guide")} className="mt-6 grid gap-4 md:grid-cols-3">
        {EVENT_GUIDE.map(({ icon: Icon, title, titleEn, summary, summaryEn, detail, detailEn }, index) => (
          <article key={title} className="rounded-2xl bg-raised/65 p-5" {...introItemProps(index)}>
            <Icon size={18} className="text-pigment-collab" aria-hidden="true" />
            <h2 className="mt-3 font-semibold text-fg">{t(title, titleEn)}</h2>
            <p className="mt-1 text-sm leading-6 text-fg-2">{t(summary, summaryEn)}</p>
            <details className="mt-3 rounded-lg bg-panel/80 px-3 py-2 text-xs leading-6 text-fg-3">
              <summary className="flex min-h-11 cursor-pointer items-center font-medium text-fg-2 marker:text-accent">
                {t("자세히", "Details")}
              </summary>
              <p className="mt-1.5 pb-1">{t(detail, detailEn)}</p>
            </details>
          </article>
        ))}
      </section>

      </SiteDisclosure>
    </Container>
  );
}
