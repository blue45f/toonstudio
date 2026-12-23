import { SITE_URL } from "@toonstudio/contracts/business";
import {
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  Brush,
  Download,
  Infinity as InfinityIcon,
  Link2,
  ScrollText,
  UserPlus,
} from "lucide-react";
import { useMemo } from "react";
import { useLocation, useSearchParams } from "react-router-dom";

import { requestAuthModalOpen } from "@/domains/auth/public/session/auth-modal-intent";
import { useSession } from "@/domains/auth/public/session/auth-session-store";
import { copyText } from "@/shared/lib/copy-text";
import { Container } from "@/shared/components/container";
import { normalizeLocaleCode, useI18n } from "@/shared/lib/i18n";
import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { toast } from "@/shared/lib/toast-store";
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

const BENEFIT_ICONS = [InfinityIcon, UserPlus, Brush] as const;

export function BetaOpenEventPage() {
  const text = useMarketingEventText();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const benefitFilter = parseBetaBenefitFilterParam(searchParams.get("benefit"));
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
      toast(text({ ko: "주소를 복사했어요", en: "Link copied" }), { tone: "success" });
    } catch {
      toast(text({ ko: "주소 표시줄에서 복사하세요", en: "Copy it from the address bar" }), { tone: "error" });
    }
  }

  function handleExportCampaignCsv() {
    const csv = buildBetaOpenEventCsv(BETA_OPEN_EVENT, visibleBenefits, isKo);
    downloadBetaOpenEventCsv("toonstudio-beta-open-benefits.csv", csv);
  }

  const extendedMonths = Math.max(0, creatorMonths - signupMonths);
  const action = !ready
    ? undefined
    : authenticated
      ? { label: text(BETA_OPEN_EVENT.secondaryCta), icon: ArrowRight, to: "/studio/new" }
      : { label: text(BETA_OPEN_EVENT.primaryCta), icon: ArrowRight, onSelect: openSignup };

  return (
    <Container size="wide" className="pb-20 pt-6 sm:pb-28">
      <SceneHead
        scene="door"
        title={text({ ko: "베타 오픈", en: "Beta open" })}
        action={action}
        moreLabel={text({ ko: "더보기", en: "More" })}
        more={[
          { id: "beta-events", label: text({ ko: "전체 이벤트", en: "All events" }), icon: ArrowLeft, to: "/events" },
          { id: "beta-copy", label: text({ ko: "주소 복사", en: "Copy link" }), icon: Link2, onSelect: () => void handleCopyCampaignLink() },
          { id: "beta-csv", label: text({ ko: "혜택 안내 CSV", en: "Export benefits CSV" }), icon: Download, onSelect: handleExportCampaignCsv },
        ]}
      >
        {ready ? null : (
          <span role="status" className="inline-flex min-h-11 items-center text-sm font-bold text-fg-2">
            {text({ ko: "로그인 상태 확인 중…", en: "Checking your session…" })}
          </span>
        )}
      </SceneHead>

      <PageExtra>
        <PeerBenchmarkVisualBriefHud
          locale={isKo ? "ko" : "en"}
          testId="beta-open-visual-hud"
          buttonTestId="beta-open-audio-btn"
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
      </PageExtra>

      <section className="mt-6 grid items-center gap-5 sm:grid-cols-[auto_minmax(0,1fr)] sm:gap-10" aria-label={text({ ko: "무료 기간", en: "Free period" })}>
        <p className="m-0 flex items-baseline gap-2 text-fg">
          <span className="font-display text-7xl font-bold leading-none tabular-nums tracking-[-0.05em] sm:text-8xl">{creatorMonths}</span>
          <span className="text-lg font-bold">{text({ ko: "개월까지 무료", en: "months free, at most" })}</span>
        </p>
        <ol className="m-0 flex list-none gap-1.5 p-0">
          <li className="min-w-0" style={{ flexGrow: signupMonths, flexBasis: 0 }}>
            <span aria-hidden className="block h-4 rounded-l-full bg-accent" />
            <span className="mt-2 flex items-center gap-1.5 text-sm font-bold text-fg [word-break:keep-all]">
              <UserPlus size={16} aria-hidden className="shrink-0" />
              {text({ ko: `가입 ${signupMonths}개월`, en: `Sign up · ${signupMonths} mo` })}
            </span>
          </li>
          <li className="min-w-0" style={{ flexGrow: extendedMonths, flexBasis: 0 }}>
            <span aria-hidden className="block h-4 rounded-r-full bg-good" />
            <span className="mt-2 flex items-center gap-1.5 text-sm font-bold text-fg [word-break:keep-all]">
              <Brush size={16} aria-hidden className="shrink-0" />
              {text({ ko: `작품 공개 +${extendedMonths}개월`, en: `Publish · +${extendedMonths} mo` })}
            </span>
            <span className="mt-0.5 block text-sm text-fg-2 [word-break:keep-all]">
              {text({
                ko: `${publicContentCount}편 · ${publicDays}일 유지`,
                en: `${publicContentCount} work · public ${publicDays} days`,
              })}
            </span>
          </li>
        </ol>
      </section>

      <section id="benefits" aria-labelledby="benefits-title" className="mt-10 scroll-mt-28">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h2 id="benefits-title" className="m-0 font-display text-2xl font-bold tracking-[-0.03em] text-fg">
            {text({ ko: "혜택", en: "Benefits" })}
          </h2>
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
                    "inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border px-3.5 text-sm font-bold transition-colors",
                    active
                      ? "border-accent bg-accent-soft text-fg"
                      : "border-line bg-panel text-fg-2 hover:bg-raised",
                  )}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
        </div>
        <div className="mt-4 grid items-start gap-3 lg:grid-cols-3">
          {visibleBenefits.map((benefit) => {
            const originalIndex = BETA_OPEN_EVENT.benefits.findIndex((b) => b.id === benefit.id);
            return (
              <SiteDisclosure key={benefit.id} title={text(benefit.title)} icon={BENEFIT_ICONS[originalIndex] ?? BadgeCheck}>
                <p className="m-0 text-sm font-bold text-accent">{text(benefit.emphasis)}</p>
                <p className="m-0 mt-2 text-sm leading-7 text-fg-2">{text(benefit.body)}</p>
              </SiteDisclosure>
            );
          })}
        </div>
      </section>

      <SiteDisclosure
        className="mt-3"
        title={text({ ko: "운영 기준", en: "How it works" })}
        icon={ScrollText}
        badge={<span className="text-sm tabular-nums text-fg-2">{BETA_OPEN_EVENT.notices.length + 3}</span>}
      >
        <ul className="m-0 grid gap-3 pl-5 text-sm leading-7 text-fg-2">
          <li>{description}</li>
          <li>{text({ ko: "6개월 + 1년을 합산하지 않아요. 조건 충족 시 가입일 기준 최대 1년으로 확대돼요.", en: "Benefits do not stack. Meeting the creator condition extends access to a maximum of one year from signup." })}</li>
          <li>{text({ ko: "베타 종료일은 추후 안내해요. 확정된 무료 이용 기간은 그대로 보장해요.", en: "The beta end date will be announced later. Confirmed free periods remain honored." })}</li>
          {BETA_OPEN_EVENT.notices.map((notice) => <li key={notice.ko}>{text(notice)}</li>)}
        </ul>
      </SiteDisclosure>
    </Container>
  );
}

export default BetaOpenEventPage;
