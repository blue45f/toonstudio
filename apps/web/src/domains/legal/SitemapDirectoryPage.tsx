import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { formatI18nTemplate, translateCurrentStaticSourceText, translateBilingualValueForActiveLocale, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import {
  ArrowRight,
  Blocks,
  BookMarked,
  BookOpen,
  Check,
  CircleHelp,
  Compass,
  Download,
  Film,
  FlaskConical,
  FolderOpen,
  Link2,
  Map as MapIcon,
  Palette,
  Search,
  ShoppingBag,
  Target,
  UserRound,
  Users,
} from "lucide-react";

import { SitePageHeader } from "./public/site-page-header";
import { SiteDirectoryPersonalized } from "./SiteDirectoryPersonalized";
import { SiteDirectorySearch } from "./SiteDirectorySearch";
import {
  PERSONAL_DESTINATIONS,
  SITEMAP_CORE_DESTINATION_GROUPS,
  SITEMAP_DIRECTORY_ENTRIES,
  SITEMAP_EXTENDED_DESTINATION_GROUPS,
} from "./site-directory-data";
import {
  buildSitemapDirectoryCsv,
  downloadSitemapDirectoryCsv,
  parseSitemapTierParam,
} from "./sitemap-directory-csv";

import {
  siteNavigationLocale,
  siteNavigationText,
} from "@/shared/components/site-navigation";
import { Container } from "@/shared/components/section";
import { SiteContextualSubNav } from "@/shared/components/site-contextual-subnav";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useI18n, useT } from "@/shared/lib/i18n";
import { resolveSiteRouteMetadata } from "@/shared/lib/site-route-metadata";
import Link from "@/shared/navigation/router-link";
import {
  COMPETITOR_PLATFORM_REA_LEDGER,
  CONTEXTUAL_SUBNAV_GROUPS,
  CREATOR_STUDIO_PIPELINE_STEPS,
} from "@/shared/navigation/webtoon-platform-router-ux-model";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("SitemapPage", ko, en);

const PAGE_COPY = {
  ko: {
    eyebrow: "TOONSTUDIO DIRECTORY",
    title: "서비스 전체에서 필요한 화면을 찾아보세요.",
    description: "새 프로젝트를 시작할 때부터 드로잉, 3D, AI, 소재, 학습, 공유, 커뮤니티, 지원까지, 하고 싶은 일을 기준으로 가장 가까운 화면부터 찾을 수 있게 다시 정리했어요.",
    newProject: "작품 시작하기",
    projects: "내 작업",
    brandFilm: "제품 투어",
    search: "작품 검색",
    core: "목적별 빠른 시작",
    coreDescription: "제작 시작, 배우고 준비하기, 작품 발견, 함께하고 관리하기 네 흐름으로 자주 쓰는 목적지를 먼저 모았어요.",
    personal: "내 공간과 환경",
    extended: "전체 기능과 페이지",
    extendedDescription: "직접 열 수 있는 제작, 3D, AI, 학습, 소재, 리서치, 데이터, 지원 페이지는 필요할 때 펼쳐서 확인해요.",
    levels: "서비스 단계",
    levelsDescription: "핵심 제작 흐름은 항상 앞에 두고, 연결 서비스와 실험 도구는 필요할 때만 꺼내요.",
    statsLabel: "디렉터리 규모",
    statsDestinations: "전체 목적지",
    statsExtended: "전체 디렉터리 묶음",
  },
  en: {
    eyebrow: "TOONSTUDIO DIRECTORY",
    title: "See the whole service at a glance.",
    description: "From starting a project to drawing, 3D, AI, assets, learning, sharing, community and support, the directory is organized around what you want to do next.",
    newProject: "Start a work",
    projects: "My work",
    brandFilm: "Product tour",
    search: "Search stories",
    core: "Start by purpose",
    coreDescription: "Frequent destinations are grouped into four flows: create, prepare, discover, and connect or manage.",
    personal: "Your space and preferences",
    extended: "All features and pages",
    extendedDescription: "Open the complete creation, 3D, AI, learning, asset, research, data and support directory only when needed.",
    levels: "Service levels",
    levelsDescription: "Keep the core production flow first, then open connected services and experimental tools when they are useful.",
    statsLabel: "Directory at a glance",
    statsDestinations: "Destinations",
    statsExtended: "Directory groups",
  },
} as const;

const HUB_GROUP_META: Readonly<Record<string, { icon: typeof Compass; koBadge: string; enBadge: string }>> = {
  "promo-cuts-hub": { icon: Film, koBadge: "홍보 · 컷츠", enBadge: "Promo & Cuts" },
  "discover-hub": { icon: Compass, koBadge: "작품 탐색", enBadge: "Discover" },
  "community-hub": { icon: Users, koBadge: "커뮤니티", enBadge: "Community" },
  "studio-hub": { icon: Palette, koBadge: "창작 공정", enBadge: "Studio Flow" },
  "market-hub": { icon: ShoppingBag, koBadge: "소재 마켓", enBadge: "Assets" },
  "personal-library-hub": { icon: BookMarked, koBadge: "내 서재", enBadge: "Library" },
};

const CORE_GROUP_META: Readonly<Record<string, { icon: typeof Palette; koBadge: string; enBadge: string }>> = {
  "start-create": { icon: Palette, koBadge: "제작 시작", enBadge: "Create" },
  "learn-prepare": { icon: BookOpen, koBadge: "학습 · 자료", enBadge: "Prepare" },
  "discover-inspire": { icon: Compass, koBadge: "작품 발견", enBadge: "Explore" },
  "connect-manage": { icon: Users, koBadge: "연결 · 관리", enBadge: "Connect" },
};

function RouteConditionBadges({ href, locale: _locale }: { href: string; locale: "ko" | "en" }) {
  useBilingualI18nRevision();
  const metadata = resolveSiteRouteMetadata(href);
  const labels = bi({ beta: "베타", experimental: "실험", "sign-in": "로그인 필요", project: "프로젝트 필요", desktop: "데스크톱 권장" }, { beta: "Beta", experimental: "Experimental", "sign-in": "Sign-in required", project: "Project required", desktop: "Desktop recommended" });
  const badges = [
    metadata.maturity === "beta" ? { key: "beta", label: labels.beta, tone: "accent" } : null,
    metadata.maturity === "experimental" ? { key: "experimental", label: labels.experimental, tone: "warning" } : null,
    metadata.access === "sign-in" ? { key: "sign-in", label: labels["sign-in"], tone: "neutral" } : null,
    metadata.access === "project" ? { key: "project", label: labels.project, tone: "warning" } : null,
    metadata.device === "desktop-first" ? { key: "desktop", label: labels.desktop, tone: "neutral" } : null,
  ].filter((badge): badge is { key: string; label: string; tone: string } => badge !== null);
  if (!badges.length) return null;
  return (
    <span className="mt-2 flex flex-wrap gap-1" aria-label={bi("사용 조건", "Usage conditions")}>
      {badges.map((badge) => (
        <small
          key={badge.key}
          data-tone={badge.tone}
          className="inline-flex min-h-5 items-center rounded-full border border-line bg-panel px-2 text-xs font-bold leading-none text-fg-3 data-[tone=accent]:border-accent/30 data-[tone=accent]:text-accent data-[tone=warning]:border-warn/40 data-[tone=warning]:bg-warning-soft data-[tone=warning]:text-fg"
        >
          {badge.label}
        </small>
      ))}
    </span>
  );
}

export function SitemapDirectoryPage() {
  useBilingualI18nRevision();
  const language = useI18n((state) => state.lang);
  const locale = siteNavigationLocale(language);
  const copy = bi((PAGE_COPY).ko, (PAGE_COPY).en);
  const t = useT();
  const [searchParams] = useSearchParams();
  const activeTier = parseSitemapTierParam(searchParams.get("tier"));
  const [copiedLink, setCopiedLink] = useState(false);

  const handleCopyDirectoryLink = async () => {
    if (typeof window === "undefined") return;
    const shareUrl = `${window.location.origin}${window.location.pathname}${window.location.search}${window.location.hash}`;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        setCopiedLink(true);
      }
    } catch {
      setCopiedLink(false);
    }
  };

  const handleExportDirectoryCsv = () => {
    downloadSitemapDirectoryCsv(
      `toonstudio-sitemap-directory-${locale}.csv`,
      buildSitemapDirectoryCsv(SITEMAP_DIRECTORY_ENTRIES, locale),
    );
  };

  return (
    <Container size="wide" className="py-7 sm:py-10 lg:py-12">
      <Link href="/sitemap" className="mb-4 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-fg-2 hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
        {bi("전체 메뉴로 돌아가기", "Back to all menus")}
      </Link>
      <SiteContextualSubNav pathnameOverride="/sitemap" className="mb-5" />
      <SitePageHeader
        surface="plain"
        icon={MapIcon}
        eyebrow={copy.eyebrow}
        titleId="sitemap-title"
        title={copy.title}
        description={copy.description}
        actions={
          <>
            <Link href="/create" className={buttonClass({ size: "md", className: "min-h-11" })}>
              <Palette size={16} aria-hidden="true" />
              {copy.newProject}
            </Link>
            <Link href="/studio" className={buttonClass({ variant: "outline", size: "md", className: "min-h-11" })}>
              <FolderOpen size={16} aria-hidden="true" />
              {copy.projects}
            </Link>
            <Link href="/product-tour" className={buttonClass({ variant: "ghost", size: "md", className: "min-h-11 text-accent" })}>
              <Compass size={16} aria-hidden="true" />
              {copy.brandFilm}
            </Link>
            <Link href="/search" className={buttonClass({ variant: "ghost", size: "md", className: "min-h-11" })}>
              <Search size={16} aria-hidden="true" />
              {copy.search}
            </Link>
            <button
              type="button"
              data-testid="sitemap-directory-copy-link"
              onClick={() => void handleCopyDirectoryLink()}
              className={buttonClass({ variant: "outline", size: "md", className: "min-h-11 gap-1.5" })}
            >
              {copiedLink ? <Check size={15} className="text-good" aria-hidden="true" /> : <Link2 size={15} aria-hidden="true" />}
              {copiedLink ? bi("주소 복사됨", "Link copied") : bi("디렉터리 주소 복사", "Copy directory link")}
            </button>
            <button
              type="button"
              data-testid="sitemap-directory-export-csv"
              onClick={handleExportDirectoryCsv}
              className={buttonClass({ variant: "outline", size: "md", className: "min-h-11 gap-1.5" })}
            >
              <Download size={15} aria-hidden="true" />
              {bi("전체 경로 CSV", "Export directory CSV")}
            </button>
          </>
        }
      />

      <div id="sitemap-directory" className="scroll-mt-24">
        <SiteDirectorySearch entries={SITEMAP_DIRECTORY_ENTRIES} locale={locale} />
      </div>
      <SiteDirectoryPersonalized entries={SITEMAP_DIRECTORY_ENTRIES} locale={locale} />

      <section aria-label={copy.statsLabel} className="mt-8 grid gap-4 rounded-2xl border border-line/80 bg-panel/45 p-4 sm:grid-cols-[168px_minmax(0,1fr)] sm:items-center sm:p-5">
        <img
          src="/images/section-studio-lobby.webp"
          alt={bi("툰스튜디오 창작 작업실 및 서비스 디렉터리 안내 일러스트", "ToonStudio workspace and service directory banner")}
          loading="lazy"
          decoding="async"
          className="h-24 w-full rounded-xl border border-line object-cover"
        />
        <dl className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-3">
          <div className="min-w-0">
            <dt className="break-words text-xs font-semibold text-fg-3">{copy.statsDestinations}</dt>
            <dd className="numeral mt-1 text-2xl font-bold text-fg">{SITEMAP_DIRECTORY_ENTRIES.length}</dd>
          </div>
          <div className="min-w-0">
            <dt className="break-words text-xs font-semibold text-fg-3">{copy.core}</dt>
            <dd className="numeral mt-1 text-2xl font-bold text-fg">{SITEMAP_CORE_DESTINATION_GROUPS.length}</dd>
          </div>
          <div className="min-w-0">
            <dt className="break-words text-xs font-semibold text-fg-3">{copy.statsExtended}</dt>
            <dd className="numeral mt-1 text-2xl font-bold text-fg">{SITEMAP_EXTENDED_DESTINATION_GROUPS.length}</dd>
          </div>
        </dl>
      </section>

      <section
        aria-labelledby="sitemap-rea-hub-title"
        data-testid="sitemap-rea-hub-architecture"
        className="mt-6 rounded-2xl border border-line bg-panel p-4 sm:p-6"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-fg-3">
              {bi(`서비스 동선 구조 · ${COMPETITOR_PLATFORM_REA_LEDGER.length}개 플랫폼 비교 설계`, `Service flow map · ${COMPETITOR_PLATFORM_REA_LEDGER.length} platforms studied`)}
            </p>
            <h2 id="sitemap-rea-hub-title" className="mt-1 break-words text-lg font-semibold text-fg sm:text-xl">
              {bi("6대 핵심 맥락 허브 & 6단계 창작·홍보 순환 동선", "6 Contextual Hubs & 6-Stage Creator-Promo Flow")}
            </h2>
            <p className="mt-1 text-xs leading-5 text-fg-3 sm:text-sm">
              {bi(
                "첫 화면을 가볍게 하려고 대표 허브만 먼저 펼쳤어요. 나머지 허브와 6단계 파이프라인은 제목을 누르면 펼쳐져요",
                "To keep the first screen focused, the primary hub opens first while remaining hubs and the 6-stage pipeline expand on demand",
              )}
            </p>
          </div>
          <Link
            href="/promo-library"
            data-testid="sitemap-promo-hub-cta"
            className={buttonClass({
              variant: "outline",
              size: "md",
              className: "ink-arrow h-auto min-h-11 min-w-11 shrink-0 gap-1.5 rounded-lg px-4 py-2 text-xs font-medium focus-visible:ring-2 focus-visible:ring-accent/70",
            })}
          >
            <span>{bi("영상 홍보관 열기", "Open Promo Hub")}</span>
            <ArrowRight size={14} strokeWidth={1.5} aria-hidden="true" />
          </Link>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {CONTEXTUAL_SUBNAV_GROUPS.map((hub, hubIndex) => {
            const hubTitleId = `sitemap-hub-title-${hub.id}`;
            const hubMeta = HUB_GROUP_META[hub.id] ?? { icon: Compass, koBadge: "허브", enBadge: "Hub" };
            const HubIcon = hubMeta.icon;
            return (
              <details
                key={hub.id}
                open={hubIndex === 0}
                data-testid={`sitemap-hub-group-${hub.id}`}
                className="group rounded-xl border border-line bg-card/70 open:bg-card"
              >
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2.5 rounded-xl px-3.5 py-3 outline-none transition-colors hover:bg-raised/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/70 [&::-webkit-details-marker]:hidden">
                  <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-line bg-panel text-accent">
                    <HubIcon size={15} strokeWidth={1.75} aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-1.5 break-words font-display text-xs font-medium tabular-nums text-fg-3">
                      <span>0{hubIndex + 1}</span>
                      <span className="rounded-full border border-line bg-panel px-2 py-0.5 text-xs font-semibold text-fg-2">
                        {locale === "en" ? hubMeta.enBadge : hubMeta.koBadge}
                      </span>
                    </span>
                    <strong id={hubTitleId} className="mt-0.5 block break-words text-sm font-semibold text-fg">
                      {locale === "en" ? hub.enTitle : hub.koTitle}
                    </strong>
                  </span>
                  <span className="flex shrink-0 items-center gap-2">
                    <span className="font-display text-xs font-medium tabular-nums text-fg-3 group-open:text-accent">
                      {hub.items.length}
                    </span>
                    <span aria-hidden="true" className="text-base text-fg-3 transition-transform motion-reduce:transition-none group-open:rotate-45 group-open:text-accent">
                      ＋
                    </span>
                  </span>
                </summary>
                <div className="border-t border-line/70 px-3.5 pb-3.5 pt-2.5">
                  <ul aria-labelledby={hubTitleId} className="flex flex-wrap gap-2">
                    {hub.items.map((item) => (
                      <li key={`${hub.id}-${item.id}`} className="max-w-full">
                        <Link
                          href={item.href}
                          data-testid={`sitemap-hub-chip-${hub.id}-${item.id}`}
                          className="inline-flex min-h-11 min-w-11 max-w-full items-center gap-1.5 rounded-lg border border-line bg-panel px-3 py-2 text-xs font-medium text-fg-2 transition-colors hover:border-line-strong hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent focus-visible:ring-2 focus-visible:ring-accent/70"
                        >
                          <span className="min-w-0 break-words">{locale === "en" ? item.enLabel : item.koLabel}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              </details>
            );
          })}
        </div>

        <details
          data-testid="sitemap-pipeline-group"
          className="group mt-4 rounded-xl border border-line bg-card/70 open:bg-card"
        >
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-4 py-3 outline-none transition-colors hover:bg-raised/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/70 [&::-webkit-details-marker]:hidden">
            <span className="min-w-0 flex-1">
              <span className="block break-words text-xs font-medium text-fg-3">
                {bi("창작 흐름 6단계", "6-step creation flow")}
              </span>
              <strong id="sitemap-pipeline-title" className="mt-0.5 block break-words text-sm font-semibold text-fg">
                {bi("6단계 창작-홍보 파이프라인", "6-stage creator-promo pipeline")}
              </strong>
            </span>
            <span className="flex shrink-0 items-center gap-2">
              <span className="font-display text-xs font-medium tabular-nums text-fg-3 group-open:text-accent">
                {CREATOR_STUDIO_PIPELINE_STEPS.length}
              </span>
              <span aria-hidden="true" className="text-base text-fg-3 transition-transform motion-reduce:transition-none group-open:rotate-45 group-open:text-accent">
                ＋
              </span>
            </span>
          </summary>
          <div className="border-t border-line/70 px-3.5 pb-3.5 pt-3 sm:px-4 sm:pb-4">
            <ol
              aria-label={bi("6단계 창작-홍보 파이프라인", "6-stage creator-promo pipeline")}
              className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6"
            >
              {CREATOR_STUDIO_PIPELINE_STEPS.map((step) => (
                <li key={step.id} className="min-w-0">
                  <Link
                    href={step.toonstudioHref}
                    data-testid={`sitemap-pipeline-step-${step.stepNumber}`}
                    className="ink-frame flex h-full min-h-11 min-w-11 flex-col justify-between gap-1.5 rounded-lg border border-line bg-panel p-3 text-xs transition-colors hover:border-line-strong hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent focus-visible:ring-2 focus-visible:ring-accent/70"
                  >
                    <span className="font-display text-xs font-medium tabular-nums text-accent">
                      0{step.stepNumber}
                    </span>
                    <strong className="break-words font-semibold text-fg">
                      {locale === "en" ? step.enTitle : step.koTitle}
                    </strong>
                    <span className="line-clamp-2 break-words text-xs text-fg-3">
                      {locale === "en" ? step.enSummary : step.koSummary}
                    </span>
                  </Link>
                </li>
              ))}
            </ol>
          </div>
        </details>
      </section>

      <section className="mt-10 sm:mt-14" aria-labelledby="sitemap-levels-title">
        <div className="max-w-3xl">
          <p className="font-display text-xs font-medium tabular-nums text-fg-3">{bi("01 · 제품 계층", "01 · Product layers")}</p>
          <h2 id="sitemap-levels-title" className="mt-2 text-2xl font-semibold tracking-[-0.025em] text-fg sm:text-3xl" data-ink="line">
            {copy.levels}
          </h2>
          <p className="mt-3 text-sm leading-6 text-fg-2">{copy.levelsDescription}</p>
        </div>
        <div className="mt-6 grid gap-4 lg:grid-cols-3" data-ink-stagger>
          {[
            {
              tier: "core",
              icon: Target,
              title: bi("핵심 제작", "Core production"),
              body: bi("새 작품, 프로젝트, 제작 관리, 소재, 검토, 내보내기까지 이어지는 작업 흐름", "The complete path through new work, projects, production, assets, review and export"),
            },
            {
              tier: "ecosystem",
              icon: Blocks,
              title: bi("연결 생태계", "Connected ecosystem"),
              body: bi("학습, 리서치, 마켓, 협업, 커뮤니티, 작품 탐색을 지금 작업에 연결", "Connect learning, research, market, collaboration, community and discovery to the current work"),
            },
            {
              tier: "labs",
              icon: FlaskConical,
              title: bi("Labs · 자료", "Labs & resources"),
              body: bi("전문 3D·개인 AI·기술 자료처럼 선택적으로 사용하는 실험·고급 도구", "Optional experimental and advanced tools such as professional 3D, personal AI and engineering resources"),
            },
          ].map(({ tier, icon: Icon, title, body }) => (
            <Link
              key={tier}
              href={`/sitemap/all?tier=${tier}#sitemap-directory`}
              data-tier-active={activeTier === tier ? "true" : undefined}
              className={`ink-frame ink-arrow group flex min-h-11 flex-col rounded-2xl border bg-card p-5 transition-colors motion-reduce:transition-none hover:border-line-strong hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent focus-visible:ring-2 focus-visible:ring-accent/70 sm:min-h-40 max-sm:flex-row max-sm:flex-wrap max-sm:items-center max-sm:gap-3 ${activeTier === tier ? "border-accent ring-2 ring-accent/35" : "border-line"}`}
            >
              <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-line bg-panel text-fg-2 group-hover:text-accent">
                <Icon size={18} strokeWidth={1.5} aria-hidden="true" />
              </span>
              <strong className="min-w-0 flex-1 break-words text-base font-semibold text-fg sm:mt-4">{title}</strong>
              <span className="mt-2 break-words text-sm leading-6 text-fg-2 max-sm:hidden">{body}</span>
              <span className="mt-auto inline-flex items-center gap-1.5 pt-4 text-xs font-medium text-fg-2 group-hover:text-fg max-sm:ml-auto max-sm:pt-0">
                {bi("해당 단계만 보기", "View this level")}
                <ArrowRight size={14} strokeWidth={1.5} aria-hidden="true" />
              </span>
            </Link>
          ))}
        </div>
      </section>

      <section className="mt-12 sm:mt-16" aria-labelledby="sitemap-core-title">
        <div className="grid gap-4 sm:grid-cols-[1fr_auto] sm:items-end">
          <div>
            <p className="font-display text-xs font-medium tabular-nums text-fg-3">{bi("02 · 핵심 목적지", "02 · Core destinations")}</p>
            <h2 id="sitemap-core-title" className="mt-2 text-2xl font-semibold tracking-[-0.025em] text-fg sm:text-3xl" data-ink="line">
              {copy.core}
            </h2>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-fg-2">{copy.coreDescription}</p>
          </div>
          <span className="hidden text-xs font-medium text-fg-3 sm:block">
            {bi("만들기 · 배우기 · 작품 찾기 · 함께하기", "Create · Learn · Discover · Connect")}</span>
        </div>

        <div className="mt-6 grid gap-3 lg:grid-cols-2" data-ink-stagger>
          {SITEMAP_CORE_DESTINATION_GROUPS.map((group, groupIndex) => {
            const titleId = formatI18nTemplate(
              translateCurrentStaticSourceText("domains.legal.SitemapPage", "en", "sitemap-{v0}"),
              { v0: String(group.id) },
            );
            const groupMeta = CORE_GROUP_META[group.id] ?? { icon: Compass, koBadge: "흐름", enBadge: "Flow" };
            const GroupIcon = groupMeta.icon;
            return (
              <details
                key={group.id}
                open={groupIndex === 0}
                className="group rounded-2xl border border-line bg-panel open:bg-panel"
              >
                <summary className="flex min-h-20 cursor-pointer list-none items-start gap-3 rounded-2xl px-4 py-4 outline-none transition-colors hover:bg-card/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/70 sm:px-5 [&::-webkit-details-marker]:hidden">
                  <span className="grid size-9 shrink-0 place-items-center rounded-lg border border-line bg-card text-accent">
                    <GroupIcon size={17} strokeWidth={1.65} aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="mb-1 flex flex-wrap items-center gap-1.5 text-xs font-medium text-fg-3">
                      <span aria-hidden="true" className="font-display tabular-nums group-open:text-accent">
                        {String(groupIndex + 1).padStart(2, "0")}
                      </span>
                      <span className="rounded-full border border-line bg-card px-2 py-0.5 text-xs font-semibold text-fg-2">
                        {locale === "en" ? groupMeta.enBadge : groupMeta.koBadge}
                      </span>
                    </span>
                    <strong id={titleId} className="block break-words text-base font-semibold text-fg">
                      {siteNavigationText(group.label, locale)}
                    </strong>
                    <span className="mt-1 block break-words text-sm leading-6 text-fg-2">
                      {siteNavigationText(group.description, locale)}
                    </span>
                  </span>
                  <span className="shrink-0 font-display text-xs font-medium tabular-nums text-fg-3 group-open:text-accent">
                    {group.items.length}
                  </span>
                  <span aria-hidden="true" className="text-lg text-fg-3 transition-transform motion-reduce:transition-none group-open:rotate-45 group-open:text-accent">＋</span>
                </summary>
                <div className="border-t border-line px-4 pb-4 pt-3 sm:px-5 sm:pb-5">
                  <ul className="grid gap-2 sm:grid-cols-2" aria-labelledby={titleId}>
                    {group.items.map((item) => {
                      const Icon = item.icon;
                      return (
                        <li key={item.id} className="min-w-0">
                          <Link
                            href={item.href}
                            className="ink-frame group/link flex h-full min-h-[5rem] items-start gap-3 rounded-xl border border-line bg-card p-3.5 transition-colors motion-reduce:transition-none hover:border-line-strong hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent focus-visible:ring-2 focus-visible:ring-accent/70"
                          >
                            <span className="grid size-9 shrink-0 place-items-center rounded-lg border border-line bg-panel text-fg-3 transition-colors group-hover/link:text-accent">
                              <Icon size={17} strokeWidth={1.5} aria-hidden="true" />
                            </span>
                            <span className="min-w-0 flex-1 pt-0.5">
                              <strong className="block break-words text-sm font-medium text-fg">
                                {siteNavigationText(item.label, locale)}
                              </strong>
                              <span className="mt-1 block break-words text-xs leading-5 text-fg-3">
                                {siteNavigationText(item.description, locale)}
                              </span>
                              <RouteConditionBadges href={item.href} locale={locale} />
                            </span>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              </details>
            );
          })}
        </div>
      </section>

      <section
        className="mt-6 rounded-2xl border border-line bg-panel p-4 sm:p-5"
        aria-labelledby="sitemap-personal-title"
      >
        <div className="mb-4 flex items-center gap-3 px-1 sm:px-2">
          <span className="grid size-9 place-items-center rounded-lg border border-line bg-card text-fg-2">
            <UserRound size={17} strokeWidth={1.5} aria-hidden="true" />
          </span>
          <h2 id="sitemap-personal-title" className="text-base font-semibold text-fg">{copy.personal}</h2>
        </div>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
          {PERSONAL_DESTINATIONS.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.id}
                href={item.href}
                title={siteNavigationText(item.description, locale)}
                className="ink-frame ink-arrow group flex min-h-16 items-center gap-3 rounded-xl border border-line bg-card px-4 py-3 text-sm font-medium text-fg-2 transition-colors hover:border-line-strong hover:bg-raised hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent focus-visible:ring-2 focus-visible:ring-accent/70"
              >
                <Icon size={17} strokeWidth={1.5} className="shrink-0 text-fg-3 transition-colors group-hover:text-accent" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block break-words text-fg">{siteNavigationText(item.label, locale)}</span>
                  <span className="block truncate text-xs font-normal text-fg-3">{siteNavigationText(item.description, locale)}</span>
                  <RouteConditionBadges href={item.href} locale={locale} />
                </span>
                <ArrowRight size={15} strokeWidth={1.5} className="ml-auto shrink-0 text-fg-3" aria-hidden="true" />
              </Link>
            );
          })}
        </div>
      </section>

      <details className="group mt-12 border-t border-line pt-8 sm:mt-16 sm:pt-10">
        <summary className="flex min-h-20 cursor-pointer list-none items-center gap-4 rounded-2xl border border-line bg-panel px-5 py-4 outline-none transition-colors hover:bg-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent focus-visible:ring-2 focus-visible:ring-accent/70 [&::-webkit-details-marker]:hidden">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-line bg-card text-fg-2">
            <Blocks size={18} strokeWidth={1.5} aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="font-display text-xs font-medium tabular-nums text-fg-3">{bi("03 · 전체 디렉터리", "03 · Complete directory")}</span>
            <strong id="sitemap-extended-title" className="mt-1 block break-words text-xl font-semibold tracking-[-0.025em] text-fg sm:text-2xl">
              {copy.extended}
            </strong>
            <span className="mt-1 block break-words text-xs leading-5 text-fg-3 sm:text-sm">{copy.extendedDescription}</span>
          </span>
          <span className="hidden font-display text-xs font-medium tabular-nums text-fg-3 sm:inline-flex">
            {SITEMAP_DIRECTORY_ENTRIES.length}+
          </span>
          <span aria-hidden="true" className="text-xl text-fg-3 transition-transform motion-reduce:transition-none group-open:rotate-45 group-open:text-accent">＋</span>
        </summary>
        <div className="mt-6 grid gap-3 lg:grid-cols-2">
          {SITEMAP_EXTENDED_DESTINATION_GROUPS.map((group) => {
            const GroupIcon = group.icon;
            const titleId = formatI18nTemplate(
              translateCurrentStaticSourceText("domains.legal.SitemapPage", "en", "sitemap-extended-{v0}"),
              { v0: String(group.id) },
            );
            return (
              <details
                key={group.id}
                className="group rounded-3xl border border-line/70 bg-panel/35 open:bg-panel/55"
              >
                <summary className="flex min-h-20 cursor-pointer list-none items-center gap-3 rounded-3xl px-4 py-4 outline-none marker:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/70 sm:px-5 [&::-webkit-details-marker]:hidden">
                  <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-line bg-card text-fg-3 transition-colors group-open:border-accent/35 group-open:text-accent">
                    <GroupIcon size={18} aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <strong id={titleId} className="block break-words font-display text-base font-bold text-fg">
                      {siteNavigationText(group.label, locale)}
                    </strong>
                    <span className="mt-1 line-clamp-2 block break-words text-xs leading-5 text-fg-3">
                      {siteNavigationText(group.description, locale)}
                    </span>
                  </span>
                  <span className="shrink-0 rounded-full border border-line bg-card px-2.5 py-1 text-xs font-bold text-fg-3 group-open:border-accent/30 group-open:text-accent">
                    {group.items.length}
                  </span>
                  <span aria-hidden="true" className="text-lg text-fg-3 transition-transform motion-reduce:transition-none group-open:rotate-45 group-open:text-accent">＋</span>
                </summary>
                <div className="border-t border-line/70 px-3 pb-4 pt-3 sm:px-5 sm:pb-5">
                  <ul className="grid gap-x-3 gap-y-1 sm:grid-cols-2" aria-labelledby={titleId}>
                    {group.items.map((item) => (
                      <li key={item.href} className="min-w-0">
                        <Link
                          href={item.href}
                          className="group/link flex min-h-11 min-h-[4.25rem] items-center gap-3 rounded-xl px-3 py-2.5 transition-colors hover:bg-raised/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent focus-visible:ring-2 focus-visible:ring-accent/70"
                        >
                          <span aria-hidden="true" className="h-px w-2.5 shrink-0 rounded-full bg-line-strong transition-[background-color,border-color,color,transform,opacity] motion-reduce:transition-none group-hover/link:w-4 group-hover/link:bg-accent" />
                          <span className="min-w-0 flex-1">
                            <strong className="block break-words text-sm font-semibold text-fg-2 transition-colors group-hover/link:text-accent">
                              {siteNavigationText(item.label, locale)}
                            </strong>
                            <span className="mt-0.5 line-clamp-1 block break-words text-xs leading-5 text-fg-3">
                              {siteNavigationText(item.description, locale)}
                            </span>
                            <RouteConditionBadges href={item.href} locale={locale} />
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              </details>
            );
          })}
        </div>
      </details>

      <section className="mt-8 flex flex-col gap-4 rounded-2xl border border-line/70 bg-card/55 p-5 sm:flex-row sm:items-center sm:justify-between" aria-label={t("footer.link.support")}>
        <div className="flex items-start gap-3">
          <CircleHelp size={20} className="mt-0.5 shrink-0 text-accent" aria-hidden="true" />
          <p className="max-w-2xl text-sm leading-6 text-fg-2">
            {bi("원하는 메뉴를 찾기 어렵거나 기능 제안이 있다면 이용 문의와 제보·제안에서 바로 알려주세요.", "When a destination is hard to find or you have an idea, reach us through Support or Feedback.")}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/support" className={buttonClass({ variant: "outline", size: "md", className: "min-h-11" })}>
            {bi("이용 문의", "Support")}
          </Link>
          <Link href="/feedback" className={buttonClass({ size: "md", className: "min-h-11" })}>
            {bi("제보·제안", "Feedback")}<ArrowRight size={16} aria-hidden="true" />
          </Link>
        </div>
      </section>
    </Container>
  );
}
