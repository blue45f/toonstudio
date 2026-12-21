import { SITE_URL } from "@toonstudio/contracts/business";
import {
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  Brush,
  CalendarClock,
  Check,
  Download,
  Gift,
  Infinity as InfinityIcon,
  Link2,
  Compass,
  UserPlus,
} from "lucide-react";
import { useMemo, useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";

import { requestAuthModalOpen } from "@/domains/auth/public/session/auth-modal-intent";
import { useSession } from "@/domains/auth/public/session/auth-session-store";
import Link from "@/shared/navigation/router-link";
import { copyText } from "@/shared/lib/copy-text";
import { Container } from "@/shared/components/container";
import { normalizeLocaleCode, useI18n } from "@/shared/lib/i18n";
import { cn } from "@/shared/lib/utils";
import {
  useDocumentTitle,
  useJsonLd,
  useMetaDescription,
  usePageSocialMeta,
} from "@/shared/seo/use-document-title";

import { PeerBenchmarkVisualBriefHud } from "../components/PeerBenchmarkVisualBriefHud";

import {
  buildBetaOpenEventCsv,
  downloadBetaOpenEventCsv,
  filterBetaOpenBenefits,
  parseBetaBenefitFilterParam,
  type BetaBenefitFilterId,
} from "./beta-open-event-csv";
import { BETA_OPEN_EVENT } from "./event-catalog";
import { useMarketingEventText } from "./marketing-event-copy";
import "./beta-open-event.css";

const BENEFIT_ICONS = [InfinityIcon, UserPlus, Brush] as const;

export function BetaOpenEventPage() {
  const text = useMarketingEventText();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const benefitFilter = parseBetaBenefitFilterParam(searchParams.get("benefit"));
  const [copiedLink, setCopiedLink] = useState(false);
  const lang = useI18n((state) => state.lang);
  const isKo = normalizeLocaleCode(lang) === "ko";
  const { status, ready } = useSession();
  const authenticated = status === "authenticated";
  const signupMonths = BETA_OPEN_EVENT.signupFreeMonths;
  const creatorMonths = BETA_OPEN_EVENT.publicCreatorFreeMonths;
  const publicContentCount = BETA_OPEN_EVENT.minimumPublicContentCount;
  const publicDays = BETA_OPEN_EVENT.minimumPublicDays;
  const pageTitle = text({ ko: "베타 오픈 · 최대 1년 무료", en: "Beta Open · Up to 1 year free" });
  const description = text(BETA_OPEN_EVENT.summary);
  const visibleBenefits = useMemo(
    () => filterBetaOpenBenefits(BETA_OPEN_EVENT.benefits, benefitFilter),
    [benefitFilter],
  );

  useDocumentTitle(pageTitle);
  useMetaDescription(description);
  usePageSocialMeta({
    canonicalPath: "/events/beta-open",
    title: pageTitle,
    description,
  });
  useJsonLd({
    "@context": "https://schema.org",
    "@type": "Event",
    name: text(BETA_OPEN_EVENT.title),
    description,
    startDate: BETA_OPEN_EVENT.startsAt,
    eventStatus: "https://schema.org/EventScheduled",
    eventAttendanceMode: "https://schema.org/OnlineEventAttendanceMode",
    location: {
      "@type": "VirtualLocation",
      url: `${SITE_URL}/events/beta-open`,
    },
    offers: {
      "@type": "Offer",
      price: 0,
      priceCurrency: "KRW",
      availability: "https://schema.org/InStock",
      url: `${SITE_URL}/events/beta-open`,
    },
  });

  const openSignup = () => {
    requestAuthModalOpen({
      reason: "beta-event",
      source: "beta-event-page",
      mode: "signup",
    });
  };

  const benefitFilterOptions: readonly { id: BetaBenefitFilterId; label: string }[] = [
    { id: "all", label: text({ ko: "전체 혜택", en: "All benefits" }) },
    { id: "beta-unlimited", label: text({ ko: "베타 무료", en: "Beta free" }) },
    { id: "signup-six-months", label: text({ ko: "가입 6개월", en: "Signup 6M" }) },
    { id: "creator-one-year", label: text({ ko: "공개 창작 1년", en: "Creator 1Y" }) },
  ];

  function handleSelectBenefitFilter(nextFilter: BetaBenefitFilterId) {
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous);
      if (nextFilter === "all") next.delete("benefit");
      else next.set("benefit", nextFilter);
      return next;
    }, { replace: true });
  }

  async function handleCopyCampaignLink() {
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

  function handleExportCampaignCsv() {
    const csv = buildBetaOpenEventCsv(BETA_OPEN_EVENT, visibleBenefits, isKo);
    downloadBetaOpenEventCsv("toonstudio-beta-open-benefits.csv", csv);
  }

  return (
    // 캠페인 예외: Beta Open 2026 이벤트 랜딩은 의도적 다크 시네마틱 디자인.
    // 일반 페이지와 달리 라이트모드에서도 다크 유지. QA M5 승인.
    // 배경·전경·글로우 색은 beta-open-event.css의 --campaign-* 토큰이 정본이다.
    <div className="campaign-beta-open relative min-h-dvh overflow-hidden">
      <div aria-hidden className="campaign-beta-open__glow pointer-events-none absolute inset-0" />
      <Container size="wide" className="relative pb-20 pt-6 sm:pb-28">
        <nav className="flex flex-wrap items-center justify-between gap-3" aria-label={text({ ko: "이벤트 탐색", en: "Event navigation" })}>
          <Link href="/events" className="inline-flex min-h-11 items-center gap-2 rounded-xl px-3 text-sm font-bold text-on-scrim/85 hover:bg-on-scrim/10 hover:text-on-scrim">
            <ArrowLeft size={16} aria-hidden />{text({ ko: "전체 이벤트", en: "All events" })}
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="beta-open-copy-link"
              onClick={() => void handleCopyCampaignLink()}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-on-scrim/20 bg-on-scrim/10 px-3 text-xs font-bold text-on-scrim/90 hover:bg-on-scrim/15"
            >
              {copiedLink ? <Check size={14} aria-hidden /> : <Link2 size={14} aria-hidden />}
              {copiedLink
                ? text({ ko: "링크 복사됨", en: "Link copied" })
                : text({ ko: "캠페인 링크 복사", en: "Copy link" })}
            </button>
            <button
              type="button"
              data-testid="beta-open-export-csv"
              onClick={handleExportCampaignCsv}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-on-scrim/20 bg-on-scrim/10 px-3 text-xs font-bold text-on-scrim/90 hover:bg-on-scrim/15"
            >
              <Download size={14} aria-hidden />
              {text({ ko: "혜택 안내 CSV", en: "Export benefits CSV" })}
            </button>
            <span className="rounded-full border border-on-scrim/20 bg-on-scrim/10 px-3 py-1.5 text-xs font-bold tracking-wide text-on-scrim/90">BETA OPEN 2026</span>
          </div>
        </nav>

        <section className="grid min-h-[72dvh] items-center gap-12 py-12 lg:grid-cols-[1.15fr_0.85fr] lg:py-20">
          <div>
            <p className="inline-flex items-center gap-2 rounded-full border border-scrim-accent/30 bg-scrim-accent/15 px-3 py-1.5 text-xs font-bold tracking-wide text-scrim-accent">
              <Compass size={14} aria-hidden /> {text(BETA_OPEN_EVENT.eyebrow)}
            </p>
            <h1 className="mt-6 max-w-5xl font-display text-[clamp(3rem,7vw,6.8rem)] font-bold leading-[0.92] tracking-[-0.065em] text-on-scrim">
              {text(BETA_OPEN_EVENT.title)}
            </h1>
            <p className="mt-7 max-w-2xl text-base leading-8 text-on-scrim/85 sm:text-xl">{description}</p>

            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              {!ready ? (
                <span
                  role="status"
                  className="inline-flex min-h-14 items-center justify-center gap-2 rounded-2xl bg-on-scrim/20 px-6 text-sm font-bold text-on-scrim/85"
                >
                  {text({ ko: "로그인 상태 확인 중…", en: "Checking your session…" })}
                </span>
              ) : authenticated ? (
                <Link href="/studio/new" className="inline-flex min-h-14 items-center justify-center gap-2 rounded-2xl bg-on-scrim px-6 text-sm font-bold text-scrim shadow-2xl shadow-black/30 transition-transform hover:-translate-y-0.5">
                  {text(BETA_OPEN_EVENT.secondaryCta)}<ArrowRight size={17} aria-hidden />
                </Link>
              ) : (
                <button type="button" onClick={openSignup} className="inline-flex min-h-14 items-center justify-center gap-2 rounded-2xl bg-on-scrim px-6 text-sm font-bold text-scrim shadow-2xl shadow-black/30 transition-transform hover:-translate-y-0.5">
                  {text(BETA_OPEN_EVENT.primaryCta)}<ArrowRight size={17} aria-hidden />
                </button>
              )}
              <a href="#benefits" className="inline-flex min-h-14 items-center justify-center rounded-2xl border border-on-scrim/25 bg-on-scrim/10 px-6 text-sm font-bold text-on-scrim hover:bg-on-scrim/15">
                {text({ ko: "혜택 자세히 보기", en: "Explore benefits" })}
              </a>
            </div>

            <p className="mt-4 flex items-center gap-2 text-xs leading-5 text-on-scrim/80">
              <CalendarClock size={14} aria-hidden />
              {text({ ko: "베타 종료일은 추후 안내해요. 확정된 무료 이용 기간은 그대로 보장해요.", en: "The beta end date will be announced later. Confirmed free periods remain honored." })}
            </p>
          </div>

          <div className="relative mx-auto w-full max-w-lg">
            <div aria-hidden className="absolute -inset-6 rounded-[3rem] bg-on-scrim/5 blur-2xl" />
            <figure aria-hidden className="relative mb-5 overflow-hidden rounded-4xl border border-on-scrim/15">
              <img
                src="/images/hero-studio.webp"
                alt=""
                className="aspect-[16/8] w-full object-cover object-[center_60%]"
                loading="lazy"
                decoding="async"
              />
            </figure>
            <div className="relative overflow-hidden rounded-[2.5rem] border border-on-scrim/20 bg-on-scrim/10 p-6 shadow-xl shadow-black/30 sm:p-8">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-bold tracking-wide text-on-scrim/85">{text({ ko: "베타 가입자 혜택", en: "BETA MEMBER BENEFIT" })}</p>
                  <p className="mt-2 font-display text-5xl font-bold tracking-[-0.05em] text-on-scrim">{creatorMonths}</p>
                  <p className="mt-1 text-sm font-bold text-on-scrim/85">{text({ ko: "개월 · 최대 무료 이용", en: "months · maximum free access" })}</p>
                </div>
                <span className="grid size-16 place-items-center rounded-3xl bg-on-scrim/12 text-on-scrim"><Gift size={30} aria-hidden /></span>
              </div>
              <div className="mt-8 grid gap-3">
                <div className="rounded-2xl bg-scrim/45 p-4">
                  <p className="text-xs font-bold text-on-scrim/80">{text({ ko: "회원가입", en: "Create an account" })}</p>
                  <p className="mt-1 text-xl font-bold text-on-scrim">
                    {text({
                      ko: `${signupMonths}개월 대상 서비스 무료`,
                      en: `${signupMonths} months of eligible services free`,
                    })}
                  </p>
                </div>
                <div className="rounded-2xl bg-scrim-accent/15 p-4">
                  <p className="text-xs font-bold text-scrim-accent">
                    {text({
                      ko: `+ 공개 작품 ${publicContentCount}개 · ${publicDays}일 유지`,
                      en: `+ ${publicContentCount} public work · keep it public ${publicDays} days`,
                    })}
                  </p>
                  <p className="mt-1 text-xl font-bold text-scrim-accent">{text({ ko: "최대 1년으로 확대", en: "Extended to up to 1 year" })}</p>
                </div>
              </div>
              <p className="mt-4 text-xs leading-5 text-on-scrim/80">{text({ ko: "6개월 + 1년을 합산하지 않아요. 조건 충족 시 가입일 기준 최대 1년으로 확대돼요.", en: "Benefits do not stack. Meeting the creator condition extends access to a maximum of one year from signup." })}</p>
            </div>
          </div>
        </section>

        <section id="benefits" aria-labelledby="benefits-title" className="scroll-mt-28 border-t border-on-scrim/15 py-16 sm:py-20">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="max-w-3xl">
              <p className="text-xs font-bold tracking-wide text-on-scrim/80">{text({ ko: "초기 창작자 혜택", en: "FOUNDING CREATOR BENEFITS" })}</p>
              <h2 id="benefits-title" className="mt-3 font-display text-3xl font-bold tracking-[-0.035em] text-on-scrim sm:text-5xl">
                {text({ ko: "베타에 먼저 온 사람에게 더 오래.", en: "More time for the creators who arrive first." })}
              </h2>
            </div>
            <div
              role="group"
              aria-label={text({ ko: "혜택 구분 필터", en: "Benefit category filter" })}
              data-testid="beta-open-benefit-filter-bar"
              className="flex flex-wrap items-center gap-2"
            >
              {benefitFilterOptions.map((option) => {
                const active = benefitFilter === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    aria-pressed={active}
                    data-testid={`beta-open-benefit-${option.id}`}
                    onClick={() => handleSelectBenefitFilter(option.id)}
                    className={cn(
                      "inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border px-3.5 text-xs font-bold transition-colors",
                      active
                        ? "border-on-scrim bg-on-scrim text-scrim"
                        : "border-on-scrim/20 bg-on-scrim/10 text-on-scrim/90 hover:bg-on-scrim/15",
                    )}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          </div>
          <PeerBenchmarkVisualBriefHud
            locale={isKo ? "ko" : "en"}
            testId="beta-open-visual-hud"
            buttonTestId="beta-open-audio-btn"
            className="mt-6 border-on-scrim/20 bg-on-scrim/10"
            title={
              text({
                ko: `베타 혜택 기간 비율 · 표시 혜택 ${visibleBenefits.length}/${BETA_OPEN_EVENT.benefits.length}`,
                en: `Beta free duration ratio · ${visibleBenefits.length}/${BETA_OPEN_EVENT.benefits.length} benefits shown`,
              })
            }
            segments={[
              { id: "signup", label: text({ ko: "가입 무료(개월)", en: "Signup months" }), count: signupMonths, tone: "accent" },
              { id: "extended", label: text({ ko: "창작 추가 확대(개월)", en: "Creator bonus months" }), count: Math.max(0, creatorMonths - signupMonths), tone: "good" },
              { id: "cards", label: text({ ko: "표시 혜택", en: "Shown benefits" }), count: visibleBenefits.length, tone: "warn" },
            ]}
          />
          <div className="mt-8 grid gap-4 lg:grid-cols-3">
            {visibleBenefits.map((benefit) => {
              const originalIndex = BETA_OPEN_EVENT.benefits.findIndex((b) => b.id === benefit.id);
              const Icon = BENEFIT_ICONS[originalIndex] ?? BadgeCheck;
              return (
                <article key={benefit.id} className="rounded-4xl border border-on-scrim/15 bg-on-scrim/[0.07] p-6 sm:p-7">
                  <span className="grid size-11 place-items-center rounded-2xl bg-on-scrim/12 text-on-scrim"><Icon size={20} aria-hidden /></span>
                  <p className="mt-6 text-xs font-bold tracking-[0.08em] text-scrim-accent">{text(benefit.emphasis)}</p>
                  <h3 className="mt-2 font-display text-2xl font-bold tracking-[-0.025em] text-on-scrim">{text(benefit.title)}</h3>
                  <p className="mt-3 text-sm leading-7 text-on-scrim/82">{text(benefit.body)}</p>
                </article>
              );
            })}
          </div>
        </section>

        <section className="grid gap-8 border-t border-on-scrim/15 py-16 lg:grid-cols-[0.7fr_1.3fr] lg:py-20" aria-labelledby="event-notice-title">
          <div>
            <p className="text-xs font-bold tracking-wide text-on-scrim/80">{text({ ko: "투명한 운영 기준", en: "FAIR & CLEAR" })}</p>
            <h2 id="event-notice-title" className="mt-3 font-display text-3xl font-bold tracking-[-0.035em] text-on-scrim">
              {text({ ko: "무료 혜택, 이렇게 운영해요.", en: "How the free benefit works." })}
            </h2>
          </div>
          <details open className="rounded-3xl border border-on-scrim/15 bg-on-scrim/[0.04] p-4">
            <summary className="flex min-h-11 cursor-pointer items-center text-sm font-bold text-on-scrim/90">
              {text({ ko: `운영 기준 ${BETA_OPEN_EVENT.notices.length}가지 펼치기·접기`, en: `Toggle ${BETA_OPEN_EVENT.notices.length} operating rules` })}
            </summary>
            <ul className="mt-3 grid gap-3">
              {BETA_OPEN_EVENT.notices.map((notice) => (
                <li key={notice.ko} className="flex gap-3 rounded-2xl border border-on-scrim/14 bg-on-scrim/[0.05] p-4 text-sm leading-7 text-on-scrim/85">
                  <BadgeCheck size={18} className="mt-1 shrink-0 text-scrim-good" aria-hidden />
                  <span>{text(notice)}</span>
                </li>
              ))}
            </ul>
          </details>
        </section>

        <section className="rounded-[2.5rem] border border-on-scrim/18 bg-on-scrim/[0.08] p-7 text-center shadow-2xl shadow-black/20 sm:p-12">
          <p className="text-xs font-bold tracking-wide text-scrim-accent">{text({ ko: "베타 기간 무료 시작", en: "START DURING BETA" })}</p>
          <h2 className="mx-auto mt-3 max-w-4xl font-display text-3xl font-bold tracking-[-0.04em] text-on-scrim sm:text-5xl">
            {text({ ko: "베타 기간에는 주요 기능을 무료로 쓸 수 있어요.", en: "Core features are free during the beta." })}
          </h2>
          <p className="mx-auto mt-4 max-w-2xl text-sm leading-7 text-on-scrim/82">{description}</p>
          <div className="mt-7 flex justify-center">
            {!ready ? (
              <span
                role="status"
                className="inline-flex min-h-14 items-center gap-2 rounded-2xl bg-on-scrim/20 px-6 text-sm font-bold text-on-scrim/85"
              >
                {text({ ko: "로그인 상태 확인 중…", en: "Checking your session…" })}
              </span>
            ) : authenticated ? (
              <Link href="/studio/new" className="inline-flex min-h-14 items-center gap-2 rounded-2xl bg-on-scrim px-6 text-sm font-bold text-scrim">
                {text(BETA_OPEN_EVENT.secondaryCta)}<ArrowRight size={17} aria-hidden />
              </Link>
            ) : (
              <button type="button" onClick={openSignup} className="inline-flex min-h-14 items-center gap-2 rounded-2xl bg-on-scrim px-6 text-sm font-bold text-scrim">
                {text(BETA_OPEN_EVENT.primaryCta)}<ArrowRight size={17} aria-hidden />
              </button>
            )}
          </div>
        </section>
      </Container>
    </div>
  );
}

export default BetaOpenEventPage;
