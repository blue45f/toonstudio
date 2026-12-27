import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  formatI18nTemplate,
  translateBilingualValueForActiveLocale,
  translateCurrentStaticSourceText,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";
import {
  ArrowLeft,
  ArrowRight,
  Blocks,
  BookMarked,
  BookOpen,
  CircleHelp,
  Compass,
  Download,
  Film,
  FlaskConical,
  FolderOpen,
  Link2,
  Palette,
  Search,
  ShoppingBag,
  SquarePen,
  Target,
  UserRound,
  Users,
} from "lucide-react";

import { SiteDirectoryPersonalized } from "./SiteDirectoryPersonalized";
import { SiteDirectorySearch } from "./SiteDirectorySearch";
import { useLegalHashDisclosure } from "./use-legal-hash-disclosure";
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
import { copyPageAddress } from "./copy-page-address";

import {
  siteNavigationLocale,
  siteNavigationText,
} from "@/shared/components/site-navigation";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { SpectrumNavIcon } from "@/shared/components/icons/SpectrumNavIcon";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useI18n, useT } from "@/shared/lib/i18n";
import { resolveSiteRouteMetadata } from "@/shared/lib/site-route-metadata";
import Link from "@/shared/navigation/router-link";
import {
  COMPETITOR_PLATFORM_REA_LEDGER,
  CONTEXTUAL_SUBNAV_GROUPS,
  CREATOR_STUDIO_PIPELINE_STEPS,
} from "@/shared/navigation/webtoon-platform-router-ux-model";

import "./legal-scene.css";
import "./sitemap-menu.css";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("SitemapPage", ko, en);

const PAGE_COPY = {
  ko: {
    eyebrow: "TOONSTUDIO DIRECTORY",
    title: "서비스 전체에서 필요한 화면을 찾아보세요.",
    description: "세 가지 핵심 여정과 한 줄 빠른 찾기로 자주 쓰는 화면에 바로 닿고, 전체 목록은 필요할 때만 펼쳐 확인해요.",
    newProject: "작품 시작하기",
    projects: "내 작업",
    brandFilm: "제품 투어",
    search: "작품 검색",
    core: "목적별 빠른 시작",
    coreDescription: "제작 시작, 배우고 준비하기, 작품 발견, 함께하고 관리하기 네 흐름으로 자주 쓰는 목적지를 모았어요.",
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
    description: "Jump in through three core journeys and one-line search, and open the full directory only when needed.",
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

const CORE_JOURNEY_CARDS = [
  {
    id: "create",
    href: "/create",
    badgeKo: "만들기",
    badgeEn: "Create",
    titleKo: "원고와 컷을 바로 시작하기",
    titleEn: "Start pages and panels",
    summaryKo: "새 원고·스튜디오·3D 배경 도구로 바로 이어가요.",
    summaryEn: "Open a new work, Studio, or 3D background tools.",
    src: "/brand/atelier-editorial/about-manuscript-start.webp",
    width: 1280,
    height: 720,
    altKo: "햇빛이 드는 화실 책상에서 원고를 시작하는 일러스트",
    altEn: "Illustration of starting a manuscript at a sunlit desk",
    icon: Palette,
  },
  {
    id: "explore",
    href: "/product-tour",
    badgeKo: "보기",
    badgeEn: "Explore",
    titleKo: "제품 투어와 추천 작품 보기",
    titleEn: "Browse the tour and stories",
    summaryKo: "작품 흐름과 주요 기능 구성을 그림으로 훑어봐요.",
    summaryEn: "Preview workflows and featured stories visually.",
    src: "/brand/atelier-editorial/about-manuscript-story.webp",
    width: 1280,
    height: 720,
    altKo: "이야기 흐름과 장면을 정리하는 원고 보드 일러스트",
    altEn: "Illustration of arranging story flow and scenes",
    icon: Compass,
  },
  {
    id: "together",
    href: "/community",
    badgeKo: "함께하기",
    badgeEn: "Together",
    titleKo: "독자·팀원과 연결하기",
    titleEn: "Connect with readers and teams",
    summaryKo: "커뮤니티, 팀 작업실, 문의를 한곳에서 찾아요.",
    summaryEn: "Find community, team spaces, and support in one place.",
    src: "/brand/atelier-editorial/about-manuscript-together.webp",
    width: 1280,
    height: 720,
    altKo: "여러 창작자가 함께 원고를 검토하는 화실 일러스트",
    altEn: "Illustration of creators reviewing a manuscript together",
    icon: Users,
  },
] as const;

const PIPELINE_STEP_MEDIA: readonly { readonly src: string; readonly width: number; readonly height: number }[] = [
  { src: "/brand/atelier-editorial/start-story-planning.webp", width: 1280, height: 720 },
  { src: "/brand/atelier-editorial/start-cut-storyboard.webp", width: 1280, height: 720 },
  { src: "/brand/atelier-editorial/production-ink-stage.webp", width: 960, height: 540 },
  { src: "/brand/atelier-editorial/pipeline-three-stage-transform.webp", width: 960, height: 536 },
  { src: "/brand/atelier-editorial/flow-team-02-review.webp", width: 1280, height: 720 },
  { src: "/brand/atelier-editorial/export-webtoon-platform.webp", width: 1280, height: 720 },
];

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

function AtelierThumb({
  src,
  alt,
  width,
  height,
  className,
  fallbackIcon: FallbackIcon = Compass,
}: {
  readonly src: string;
  readonly alt: string;
  readonly width: number;
  readonly height: number;
  readonly className: string;
  readonly fallbackIcon?: typeof Compass;
}) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <span aria-hidden="true" className={`${className} grid place-items-center bg-raised text-fg-3`}>
        <FallbackIcon size={20} strokeWidth={1.6} />
      </span>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      width={width}
      height={height}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      className={`${className} bg-raised object-cover`}
    />
  );
}

function RouteConditionBadges({ href, locale: _locale }: { href: string; locale: "ko" | "en" }) {
  useBilingualI18nRevision();
  const metadata = resolveSiteRouteMetadata(href);
  const labels = bi(
    { beta: "베타", experimental: "실험", "sign-in": "로그인 필요", project: "프로젝트 필요", desktop: "데스크톱 권장" },
    { beta: "Beta", experimental: "Experimental", "sign-in": "Sign-in required", project: "Project required", desktop: "Desktop recommended" },
  );
  const badges = [
    metadata.maturity === "beta" ? { key: "beta", label: labels.beta, tone: "accent" } : null,
    metadata.maturity === "experimental" ? { key: "experimental", label: labels.experimental, tone: "warning" } : null,
    metadata.access === "sign-in" ? { key: "sign-in", label: labels["sign-in"], tone: "neutral" } : null,
    metadata.access === "project" ? { key: "project", label: labels.project, tone: "warning" } : null,
    metadata.device === "desktop-first" ? { key: "desktop", label: labels.desktop, tone: "neutral" } : null,
  ].filter((badge): badge is { key: string; label: string; tone: string } => badge !== null);
  if (!badges.length) return null;
  return (
    <span className="mt-1.5 flex flex-wrap gap-1" aria-label={bi("사용 조건", "Usage conditions")}>
      {badges.map((badge) => (
        <small
          key={badge.key}
          data-tone={badge.tone}
          className="inline-flex items-center rounded-full bg-raised px-2 py-0.5 text-xs font-semibold leading-none text-fg-2 data-[tone=accent]:bg-accent-soft data-[tone=accent]:text-accent data-[tone=warning]:bg-warning-soft data-[tone=warning]:text-fg"
        >
          {badge.label}
        </small>
      ))}
    </span>
  );
}

export function SitemapDirectoryPage() {
  useLegalHashDisclosure();
  useBilingualI18nRevision();
  const language = useI18n((state) => state.lang);
  const locale = siteNavigationLocale(language);
  const copy = bi(PAGE_COPY.ko, PAGE_COPY.en);
  const t = useT();
  const [searchParams] = useSearchParams();
  const activeTier = parseSitemapTierParam(searchParams.get("tier"));

  const handleCopyDirectoryLink = async () => {
    if (typeof window === "undefined") return;
    const shareUrl = `${window.location.origin}${window.location.pathname}${window.location.search}${window.location.hash}`;
    await copyPageAddress(shareUrl);
  };

  const handleExportDirectoryCsv = () => {
    downloadSitemapDirectoryCsv(
      `toonstudio-sitemap-directory-${locale}.csv`,
      buildSitemapDirectoryCsv(SITEMAP_DIRECTORY_ENTRIES, locale),
    );
  };

  const more: MoreItem[] = [
    { label: copy.projects, to: "/studio", icon: FolderOpen },
    { label: copy.brandFilm, to: "/product-tour", icon: Compass },
    { label: copy.search, to: "/search", icon: Search },
    { label: bi("디렉터리 주소 복사", "Copy directory link"), icon: Link2, onSelect: () => void handleCopyDirectoryLink() },
    { label: bi("전체 경로 CSV", "Export directory CSV"), icon: Download, onSelect: handleExportDirectoryCsv },
  ];

  return (
    <div className="legal-scene sitemap-all">
      <SceneHead
        scene="townmap"
        size="strip"
        title={bi("전체 기능", "All features")}
        titleId="sitemap-title"
        corner={(
          <Link href="/sitemap" className="sitemap-menu-back">
            <ArrowLeft size={18} aria-hidden="true" />{bi("전체 메뉴", "All menus")}
          </Link>
        )}
        action={{ label: copy.newProject, to: "/create", icon: SquarePen }}
        more={more}
        moreLabel={bi("더보기", "More")}
      />

      <PageExtra>
        <p className="m-0 text-xs font-medium text-fg-3">{copy.eyebrow}</p>
        <p className="m-0 font-bold text-fg">{copy.title}</p>
        <p className="m-0 text-sm leading-6 text-fg-2">{copy.description}</p>
      </PageExtra>

      <div id="sitemap-directory" className="scroll-mt-24">
        <SiteDirectorySearch entries={SITEMAP_DIRECTORY_ENTRIES} locale={locale} />
      </div>
      <SiteDirectoryPersonalized entries={SITEMAP_DIRECTORY_ENTRIES} locale={locale} />

      <section aria-labelledby="sitemap-journey-title" className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="sitemap-journey-title" className="m-0 text-lg font-bold text-fg [word-break:keep-all]">
            {bi("세 가지 여정으로 바로 시작", "Start in three journeys")}
          </h2>
          <span className="text-xs font-semibold text-fg-3 tabular-nums">
            {bi(`전체 ${SITEMAP_DIRECTORY_ENTRIES.length}개 화면`, `${SITEMAP_DIRECTORY_ENTRIES.length} pages`)}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {CORE_JOURNEY_CARDS.map((card) => (
            <Link
              key={card.id}
              href={card.href}
              className="group flex min-h-11 flex-col overflow-hidden rounded-2xl border border-line bg-card transition-colors motion-reduce:transition-none hover:border-line-strong hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent focus-visible:ring-2 focus-visible:ring-accent/70"
            >
              <AtelierThumb
                src={card.src}
                alt={locale === "en" ? card.altEn : card.altKo}
                width={card.width}
                height={card.height}
                fallbackIcon={card.icon}
                className="aspect-video w-full"
              />
              <span className="flex flex-1 flex-col gap-1 p-4 [word-break:keep-all]">
                <span className="text-xs font-bold text-accent">
                  {locale === "en" ? card.badgeEn : card.badgeKo}
                </span>
                <strong className="break-words text-base font-bold text-fg">
                  {locale === "en" ? card.titleEn : card.titleKo}
                </strong>
                <span className="text-xs leading-5 text-fg-2">
                  {locale === "en" ? card.summaryEn : card.summaryKo}
                </span>
              </span>
            </Link>
          ))}
        </div>

        <ol
          aria-label={bi("단계별 그림 미리보기", "Step-by-step visual preview")}
          className="m-0 grid list-none grid-cols-2 gap-2.5 p-0 sm:grid-cols-3 lg:grid-cols-6"
        >
          {CREATOR_STUDIO_PIPELINE_STEPS.map((step, index) => {
            const media = PIPELINE_STEP_MEDIA[index] ?? PIPELINE_STEP_MEDIA[0]!;
            return (
              <li key={step.id} className="min-w-0">
                <Link
                  href={step.toonstudioHref}
                  className="group flex h-full min-h-11 flex-col gap-1.5 rounded-xl bg-panel p-2 transition-colors motion-reduce:transition-none hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent focus-visible:ring-2 focus-visible:ring-accent/70"
                >
                  <AtelierThumb
                    src={media.src}
                    alt={locale === "en" ? step.enTitle : step.koTitle}
                    width={media.width}
                    height={media.height}
                    className="aspect-video w-full rounded-lg"
                  />
                  <span className="flex items-baseline gap-1.5 px-0.5 text-xs font-bold text-fg [word-break:keep-all]">
                    <span className="shrink-0 font-display text-accent tabular-nums">0{step.stepNumber}</span>
                    <span className="min-w-0 break-words">
                      {(locale === "en" ? step.enTitle : step.koTitle).replace(/^0\d\s*·\s*/u, "")}
                    </span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ol>
      </section>

      <details className="legal-fold">
        <summary>{copy.statsLabel}<span className="legal-fold__count">{SITEMAP_DIRECTORY_ENTRIES.length}</span></summary>
        <div className="legal-doc-fold__body">
          <section aria-label={copy.statsLabel} className="grid gap-4 sm:grid-cols-[168px_minmax(0,1fr)] sm:items-center">
            <AtelierThumb
              src="/brand/atelier-editorial/home-daylight-desk.webp"
              alt={bi("툰스튜디오 창작 작업실 및 서비스 디렉터리 안내 일러스트", "ToonStudio workspace and service directory banner")}
              width={1280}
              height={720}
              className="aspect-video w-full rounded-xl"
            />
            <dl className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-3">
              <div className="min-w-0">
                <dt className="break-words text-xs font-semibold text-fg-3">{copy.statsDestinations}</dt>
                <dd className="numeral mt-1 text-2xl font-bold tabular-nums text-fg">{SITEMAP_DIRECTORY_ENTRIES.length}</dd>
              </div>
              <div className="min-w-0">
                <dt className="break-words text-xs font-semibold text-fg-3">{copy.core}</dt>
                <dd className="numeral mt-1 text-2xl font-bold tabular-nums text-fg">{SITEMAP_CORE_DESTINATION_GROUPS.length}</dd>
              </div>
              <div className="min-w-0">
                <dt className="break-words text-xs font-semibold text-fg-3">{copy.statsExtended}</dt>
                <dd className="numeral mt-1 text-2xl font-bold tabular-nums text-fg">{SITEMAP_EXTENDED_DESTINATION_GROUPS.length}</dd>
              </div>
            </dl>
          </section>
        </div>
      </details>

      <details className="legal-fold" open={activeTier !== "all" ? true : undefined}>
        <summary>{copy.levels}<span className="legal-fold__count">3</span></summary>
        <div className="legal-doc-fold__body">
          <section aria-labelledby="sitemap-levels-title">
            <div className="max-w-3xl">
              <h2 id="sitemap-levels-title" className="m-0 text-lg font-bold text-fg [word-break:keep-all]">{copy.levels}</h2>
              <p className="mt-1.5 text-sm leading-6 text-fg-2 [word-break:keep-all]">{copy.levelsDescription}</p>
            </div>
            <div className="mt-4 grid gap-3 lg:grid-cols-3">
              {[
                {
                  tier: "core",
                  icon: Target,
                  title: bi("핵심 제작", "Core production"),
                  body: bi("원고를 그리고 검수한 뒤 파일을 받거나 연재 일정 확인하기", "Draw and review pages, export files and check release dates"),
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
                  className={`group flex min-h-11 flex-col gap-2 rounded-2xl p-4 transition-colors motion-reduce:transition-none hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent focus-visible:ring-2 focus-visible:ring-accent/70 ${activeTier === tier ? "bg-accent-soft ring-2 ring-accent" : "bg-card"}`}
                >
                  <SpectrumNavIcon id={tier} fallbackIcon={Icon} size={18} strokeWidth={1.65} badge scale="lg" />
                  <strong className="break-words text-base font-semibold text-fg">{title}</strong>
                  <span className="break-words text-sm leading-6 text-fg-2">{body}</span>
                  <span className="mt-auto inline-flex items-center gap-1.5 pt-2 text-xs font-medium text-fg-2 group-hover:text-fg">
                    {bi("해당 단계만 보기", "View this level")}
                    <ArrowRight size={14} strokeWidth={1.5} aria-hidden="true" />
                  </span>
                </Link>
              ))}
            </div>
          </section>
        </div>
      </details>

      <section
        aria-labelledby="sitemap-rea-hub-title"
        data-testid="sitemap-rea-hub-architecture"
        className="space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h2 id="sitemap-rea-hub-title" className="m-0 break-words text-lg font-bold text-fg [word-break:keep-all]">
              {bi("허브와 제작 동선", "Hubs and production flow")}
            </h2>
            <p className="mt-0.5 text-xs leading-5 text-fg-3 [word-break:keep-all]">
              {bi(
                `${COMPETITOR_PLATFORM_REA_LEDGER.length}개 플랫폼 비교 기준으로 정리한 6대 맥락 허브와 6단계 동선이에요.`,
                `6 contextual hubs and 6 pipeline steps organized from ${COMPETITOR_PLATFORM_REA_LEDGER.length} platform benchmarks.`,
              )}
            </p>
          </div>
          <Link
            href="/promo-library"
            data-testid="sitemap-promo-hub-cta"
            className={buttonClass({
              variant: "outline",
              size: "md",
              className: "h-auto min-h-11 min-w-11 shrink-0 gap-1.5 rounded-lg px-4 py-2 text-xs font-medium focus-visible:ring-2 focus-visible:ring-accent/70",
            })}
          >
            <span>{bi("영상 홍보관 열기", "Open Promo Hub")}</span>
            <ArrowRight size={14} strokeWidth={1.5} aria-hidden="true" />
          </Link>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {CONTEXTUAL_SUBNAV_GROUPS.map((hub, hubIndex) => {
            const hubTitleId = `sitemap-hub-title-${hub.id}`;
            const hubMeta = HUB_GROUP_META[hub.id] ?? { icon: Compass, koBadge: "허브", enBadge: "Hub" };
            const HubIcon = hubMeta.icon;
            return (
              <details
                key={hub.id}
                open={hubIndex === 0}
                data-testid={`sitemap-hub-group-${hub.id}`}
                className="group rounded-xl border border-line bg-panel open:bg-card"
              >
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2.5 rounded-xl px-3.5 py-2.5 outline-none transition-colors motion-reduce:transition-none hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/70 [&::-webkit-details-marker]:hidden">
                  <SpectrumNavIcon id={hub.id} fallbackIcon={HubIcon} size={17} strokeWidth={1.75} badge />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-1.5 font-display text-xs font-medium tabular-nums text-fg-3">
                      <span>0{hubIndex + 1}</span>
                      <span>{locale === "en" ? hubMeta.enBadge : hubMeta.koBadge}</span>
                    </span>
                    <strong id={hubTitleId} className="block break-words text-sm font-semibold text-fg">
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
                <div className="border-t border-line px-3.5 pb-3.5 pt-2.5">
                  <ul aria-labelledby={hubTitleId} className="flex flex-wrap gap-2">
                    {hub.items.map((item) => (
                      <li key={`${hub.id}-${item.id}`} className="max-w-full">
                        <Link
                          href={item.href}
                          data-testid={`sitemap-hub-chip-${hub.id}-${item.id}`}
                          className="inline-flex min-h-11 min-w-11 max-w-full items-center gap-1.5 rounded-lg bg-raised px-3 py-2 text-xs font-medium text-fg-2 transition-colors motion-reduce:transition-none hover:bg-accent-soft hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent focus-visible:ring-2 focus-visible:ring-accent/70"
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
          className="group rounded-xl border border-line bg-panel open:bg-card"
        >
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-4 py-3 outline-none transition-colors motion-reduce:transition-none hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/70 [&::-webkit-details-marker]:hidden">
            <span className="min-w-0 flex-1">
              <strong id="sitemap-pipeline-title" className="block break-words text-sm font-semibold text-fg">
                {bi("창작·홍보 동선 목록", "Creation and promotion flow")}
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
          <div className="border-t border-line px-3.5 pb-3.5 pt-3 sm:px-4 sm:pb-4">
            <ol
              aria-label={bi("창작·홍보 동선 목록", "Creation and promotion flow")}
              className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6"
            >
              {CREATOR_STUDIO_PIPELINE_STEPS.map((step) => (
                <li key={step.id} className="min-w-0">
                  <Link
                    href={step.toonstudioHref}
                    data-testid={`sitemap-pipeline-step-${step.stepNumber}`}
                    className="flex h-full min-h-11 min-w-11 flex-col justify-between gap-1.5 rounded-lg bg-raised p-3 text-xs transition-colors motion-reduce:transition-none hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent focus-visible:ring-2 focus-visible:ring-accent/70"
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

      <details className="legal-fold">
        <summary>{copy.core}<span className="legal-fold__count">{SITEMAP_CORE_DESTINATION_GROUPS.length}</span></summary>
        <div className="legal-doc-fold__body space-y-6">
          <p className="m-0 max-w-2xl text-sm leading-6 text-fg-2 [word-break:keep-all]">{copy.coreDescription}</p>
          <div className="grid gap-6 lg:grid-cols-2">
            {SITEMAP_CORE_DESTINATION_GROUPS.map((group, groupIndex) => {
              const titleId = formatI18nTemplate(
                translateCurrentStaticSourceText("domains.legal.SitemapPage", "en", "sitemap-{v0}"),
                { v0: String(group.id) },
              );
              const groupMeta = CORE_GROUP_META[group.id] ?? { icon: Compass, koBadge: "흐름", enBadge: "Flow" };
              const GroupIcon = groupMeta.icon;
              return (
                <section key={group.id} aria-labelledby={titleId} className="border-t border-line pt-4">
                  <div className="flex items-start gap-3">
                    <SpectrumNavIcon id={group.id} fallbackIcon={GroupIcon} size={18} strokeWidth={1.65} badge />
                    <div className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-1.5 font-display text-xs font-medium tabular-nums text-fg-3">
                        <span>{String(groupIndex + 1).padStart(2, "0")}</span>
                        <span>{locale === "en" ? groupMeta.enBadge : groupMeta.koBadge}</span>
                      </span>
                      <h3 id={titleId} className="m-0 break-words text-base font-bold text-fg">
                        {siteNavigationText(group.label, locale)}
                      </h3>
                      <p className="mt-1 break-words text-xs leading-5 text-fg-2">
                        {siteNavigationText(group.description, locale)}
                      </p>
                    </div>
                    <span className="shrink-0 font-display text-xs font-semibold tabular-nums text-fg-3">
                      {group.items.length}
                    </span>
                  </div>
                  <ul className="mt-3 grid gap-2 sm:grid-cols-2" aria-labelledby={titleId}>
                    {group.items.map((item) => {
                      const Icon = item.icon;
                      return (
                        <li key={item.id} className="min-w-0">
                          <Link
                            href={item.href}
                            className="flex h-full min-h-11 items-start gap-2.5 rounded-xl bg-card p-3 transition-colors motion-reduce:transition-none hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent focus-visible:ring-2 focus-visible:ring-accent/70"
                          >
                            <SpectrumNavIcon id={item.id} href={item.href} fallbackIcon={Icon} size={16} strokeWidth={1.65} badge />
                            <span className="min-w-0 flex-1">
                              <strong className="block break-words text-sm font-semibold text-fg">
                                {siteNavigationText(item.label, locale)}
                              </strong>
                              <span className="mt-0.5 block break-words text-xs leading-5 text-fg-3">
                                {siteNavigationText(item.description, locale)}
                              </span>
                              <RouteConditionBadges href={item.href} locale={locale} />
                            </span>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              );
            })}
          </div>
        </div>
      </details>

      <details className="legal-fold">
        <summary>{copy.personal}<span className="legal-fold__count">{PERSONAL_DESTINATIONS.length}</span></summary>
        <div className="legal-doc-fold__body">
          <div className="mb-3 flex items-center gap-2.5">
            <SpectrumNavIcon id="personal" fallbackIcon={UserRound} size={18} strokeWidth={1.65} badge />
            <h2 id="sitemap-personal-title" className="m-0 text-base font-bold text-fg">{copy.personal}</h2>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
            {PERSONAL_DESTINATIONS.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.id}
                  href={item.href}
                  title={siteNavigationText(item.description, locale)}
                  className="flex min-h-11 items-center gap-2.5 rounded-xl bg-card px-3.5 py-2.5 text-sm font-medium text-fg-2 transition-colors motion-reduce:transition-none hover:bg-raised hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent focus-visible:ring-2 focus-visible:ring-accent/70"
                >
                  <SpectrumNavIcon id={item.id} href={item.href} fallbackIcon={Icon} size={16} strokeWidth={1.65} badge scale="sm" />
                  <span className="min-w-0 flex-1">
                    <span className="block break-words text-fg">{siteNavigationText(item.label, locale)}</span>
                    <span className="block truncate text-xs font-normal text-fg-3">{siteNavigationText(item.description, locale)}</span>
                    <RouteConditionBadges href={item.href} locale={locale} />
                  </span>
                </Link>
              );
            })}
          </div>
        </div>
      </details>

      <details className="legal-fold">
        <summary id="sitemap-extended-title">{copy.extended}<span className="legal-fold__count">{SITEMAP_DIRECTORY_ENTRIES.length}</span></summary>
        <div className="legal-doc-fold__body space-y-6">
          <p className="m-0 text-sm leading-6 text-fg-2 [word-break:keep-all]">{copy.extendedDescription}</p>
          <div className="grid gap-6 lg:grid-cols-2">
            {SITEMAP_EXTENDED_DESTINATION_GROUPS.map((group) => {
              const GroupIcon = group.icon;
              const titleId = formatI18nTemplate(
                translateCurrentStaticSourceText("domains.legal.SitemapPage", "en", "sitemap-extended-{v0}"),
                { v0: String(group.id) },
              );
              return (
                <section key={group.id} aria-labelledby={titleId} className="border-t border-line pt-4">
                  <div className="flex items-center gap-3">
                    <SpectrumNavIcon id={group.id} href={group.items[0]?.href} fallbackIcon={GroupIcon} size={18} strokeWidth={1.65} badge scale="lg" />
                    <div className="min-w-0 flex-1">
                      <h3 id={titleId} className="m-0 break-words font-display text-base font-bold text-fg">
                        {siteNavigationText(group.label, locale)}
                      </h3>
                      <p className="mt-0.5 line-clamp-2 break-words text-xs leading-5 text-fg-3">
                        {siteNavigationText(group.description, locale)}
                      </p>
                    </div>
                    <span className="shrink-0 font-display text-xs font-bold tabular-nums text-fg-3">
                      {group.items.length}
                    </span>
                  </div>
                  <ul className="mt-3 grid gap-1.5 sm:grid-cols-2" aria-labelledby={titleId}>
                    {group.items.map((item) => (
                      <li key={item.href} className="min-w-0">
                        <Link
                          href={item.href}
                          className="group/link flex min-h-11 items-center gap-2.5 rounded-xl px-3 py-2 transition-colors motion-reduce:transition-none hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent focus-visible:ring-2 focus-visible:ring-accent/70"
                        >
                          <span aria-hidden="true" className="h-px w-2.5 shrink-0 rounded-full bg-line-strong transition-colors motion-reduce:transition-none group-hover/link:bg-accent" />
                          <span className="min-w-0 flex-1">
                            <strong className="block break-words text-sm font-semibold text-fg-2 group-hover/link:text-accent">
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
                </section>
              );
            })}
          </div>
        </div>
      </details>

      <nav className="sitemap-help" aria-label={t("footer.link.support")}>
        <CircleHelp size={18} aria-hidden="true" />
        <Link href="/support">{bi("이용 문의", "Support")}</Link>
        <Link href="/feedback">{bi("제보·제안", "Feedback")}</Link>
      </nav>
    </div>
  );
}
