import { translateBilingualValueForActiveLocale, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import { ArrowRight, Check, Download, LayoutGrid, Link2, Map as MapIcon } from "lucide-react";
import { useMemo, useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";

import { SitePageHeader } from "@/domains/legal/public/site-page-header";
import { sitePageHeaderArtFor } from "@/domains/legal/public/site-page-header-art";

import { Container } from "@/shared/components/section";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useI18n } from "@/shared/lib/i18n";
import { resolveSiteRouteMetadata } from "@/shared/lib/site-route-metadata";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";
import { useDocumentTitle, useMetaDescription } from "@/shared/seo/use-document-title";

import { DocumentDownloadSection } from "./DocumentDownloadSection";
import {
  buildFeaturesOverviewCsv,
  downloadFeaturesOverviewCsv,
  filterFeatureCategories,
  parseFeaturesAreaParam,
  parseFeaturesQueryParam,
} from "./features-overview-csv";
import { StudioFeatureAtlasMenu } from "./flagship-showcase/StudioFeatureAtlasMenu";
import { buildFeaturesOverviewDocument } from "./technical-document-downloads";
import {
  FEATURE_OVERVIEW_CATEGORIES,
  FEATURE_OVERVIEW_CATALOG_PLATFORM_COUNT,
  FEATURE_OVERVIEW_CATALOG_SNAPSHOT_DATE,
  FEATURE_OVERVIEW_CATALOG_TITLES,
  FEATURE_OVERVIEW_CATALOG_WEBNOVEL_TITLES,
  FEATURE_OVERVIEW_CATALOG_WEBTOON_TITLES,
  FEATURE_OVERVIEW_PLATFORM_COUNT,
  type FeatureOverviewText,
} from "./features-overview-data";
import { WORKFLOW_STAGES } from "./public/workflow-stages";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("FeaturesOverviewPage", ko, en);

const text = (value: FeatureOverviewText): string => bi(value.ko, value.en);

const PAGE_COPY = {
  ko: {
    eyebrow: "기능",
    title: "툰스튜디오로 할 수 있는 일",
    description:
      "기획과 스토리, 2D 작화, 3D 배경, AI 보조, 제작 관리, 작품 발견과 커뮤니티까지 영역별로 나눠 적었어요. 모든 페이지는 사이트맵에서 찾을 수 있어요.",
    start: "새 작품 시작하기",
    sitemap: "전체 사이트맵",
    pageTitle: "ToonStudio 전체 기능 지도 · 기획에서 발견까지",
    metaDescription:
      "기획과 스토리, 2D 그리기, 3D, AI, 제작 관리, 배우기, 작품 발견과 커뮤니티까지 툰스튜디오의 기능을 영역별로 정리한 지도예요. 실험, 베타, 로그인 필요 같은 사용 조건도 함께 표시해요.",
    factsLabel: "서비스 규모",
    factTitles: "외부 플랫폼 작품 정보",
    factPlatforms: "카탈로그에 담긴 플랫폼",
    factCategories: "기능 영역",
    factFeatures: "이 페이지의 수록 기능",
    conditionsLabel: "사용 조건",
    conditionBadges: { beta: "베타", experimental: "실험", "sign-in": "로그인 필요", project: "프로젝트 필요", desktop: "데스크톱 권장" },
    conditionsNote: "베타나 실험 표시가 붙은 기능은 아직 검증 중이라 동작과 범위가 바뀔 수 있어요. 로그인이나 프로젝트가 필요한 기능, 데스크톱을 권장하는 기능도 카드에 함께 적었어요.",
    jumpLabel: "영역 바로가기",
    itemsUnit: "개 기능",
    ctaTitle: "찾는 기능이 여기 없나요?",
    ctaBody: "여기에는 영역별 핵심 기능만 추렸어요. 실험 도구와 세부 페이지까지 모두 찾으려면 사이트맵에서 검색해 보세요.",
    ctaSitemap: "사이트맵에서 전체 찾기",
    ctaSupport: "문의하기",
    workflowTitle: "기획에서 연재 운영까지 일곱 단계",
    workflowBody:
      "한 편의 웹툰은 일곱 단계를 차례로 거쳐요. 단계마다 여는 화면이 하나 있고, 앞 단계의 결과물을 다음 단계에서 이어 써요.",
    workflowOutputs: "결과물",
    workflowStageCta: "제작 과정에서 보기",
    workflowMore: "제작 과정 자세히 보기",
    downloadTitle: "기능 지도를 문서로 내려받기",
    downloadBody:
      "이 페이지의 영역별 기능과 제작 7단계, 사업계획서 기준(요금제·제품 규모·검증 목표)을 PDF·DOCX·Markdown 정리본으로 저장합니다.",
  },
  en: {
    eyebrow: "Features",
    title: "What you can do in ToonStudio",
    description:
      "Planning and story, drawing, 3D backgrounds, AI help, production management, discovery and community, grouped by area. Every page is listed in the sitemap.",
    start: "Start a new work",
    sitemap: "Full sitemap",
    pageTitle: "ToonStudio features at a glance · From planning to discovery",
    metaDescription:
      "A summary map of ToonStudio by area: planning and story, drawing, 3D, AI, production management, learning, discovery and community, with usage conditions such as experimental, beta and sign-in required.",
    factsLabel: "Service at a glance",
    factTitles: "External platform catalog entries",
    factPlatforms: "Platforms in the catalog",
    factCategories: "Feature areas",
    factFeatures: "Features listed here",
    conditionsLabel: "Usage conditions",
    conditionBadges: { beta: "Beta", experimental: "Experimental", "sign-in": "Sign-in required", project: "Project required", desktop: "Desktop recommended" },
    conditionsNote: "Features marked beta or experimental are still being validated, so behavior and scope may change. Features that need sign-in or a project, or that work best on desktop, are marked on their cards too.",
    jumpLabel: "Jump to an area",
    itemsUnit: "features",
    ctaTitle: "Can't find the feature you need?",
    ctaBody: "This page is a curated summary of the main features. The sitemap lets you search the complete directory, including experimental tools and detail pages.",
    ctaSitemap: "Search the full sitemap",
    ctaSupport: "Contact support",
    workflowTitle: "Seven stages from planning to release",
    workflowBody:
      "A webtoon moves through seven stages in order. Each stage opens one screen, and its output carries into the next stage.",
    workflowOutputs: "Outputs",
    workflowStageCta: "See it in the production flow",
    workflowMore: "See the full production flow",
    downloadTitle: "Download the feature map",
    downloadBody:
      "Save this page's features by area, the seven production stages and the business-plan basis (pricing, product scale, validation goals) as a PDF, DOCX or Markdown summary.",
  },
} as const;

type ConditionBadgeLabels = (typeof PAGE_COPY)["ko"]["conditionBadges"];

interface ConditionBadge {
  readonly key: keyof ConditionBadgeLabels;
  readonly tone: "accent" | "warning" | "neutral";
}

function conditionBadgesFor(href: string): readonly ConditionBadge[] {
  const metadata = resolveSiteRouteMetadata(href);
  const badges: ConditionBadge[] = [];
  if (metadata.maturity === "beta") badges.push({ key: "beta", tone: "accent" });
  if (metadata.maturity === "experimental") badges.push({ key: "experimental", tone: "warning" });
  if (metadata.access === "sign-in") badges.push({ key: "sign-in", tone: "neutral" });
  if (metadata.access === "project") badges.push({ key: "project", tone: "warning" });
  if (metadata.device === "desktop-first") badges.push({ key: "desktop", tone: "neutral" });
  return badges;
}

function ConditionBadges({
  href,
  label,
  labels,
}: {
  readonly href: string;
  readonly label: string;
  readonly labels: ConditionBadgeLabels;
}) {
  const badges = conditionBadgesFor(href);
  if (badges.length === 0) return null;
  return (
    <span className="mt-2 flex flex-wrap gap-1">
      <span className="sr-only">{label}: </span>
      {badges.map((badge) => (
        <small
          key={badge.key}
          data-condition={badge.key}
          data-tone={badge.tone}
          className="inline-flex min-h-5 items-center rounded border border-line bg-panel px-2 text-xs font-bold leading-none text-fg-3 data-[tone=accent]:border-accent/30 data-[tone=accent]:text-accent data-[tone=warning]:border-warn/40 data-[tone=warning]:bg-warning-soft data-[tone=warning]:text-fg"
        >
          {labels[badge.key]}
        </small>
      ))}
    </span>
  );
}

const VALID_CATEGORY_IDS = FEATURE_OVERVIEW_CATEGORIES.map((c) => c.id);

export function FeaturesOverviewPage() {
  useBilingualI18nRevision();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const areaFilter = parseFeaturesAreaParam(searchParams.get("area"), VALID_CATEGORY_IDS);
  const queryFilter = parseFeaturesQueryParam(searchParams.get("q"));
  const [copiedLink, setCopiedLink] = useState(false);
  const language = useI18n((state) => state.lang);
  const copy = bi((PAGE_COPY).ko, (PAGE_COPY).en);
  const isKo = language.toLowerCase().startsWith("ko");
  const locale = isKo ? "ko-KR" : "en-US";
  const docLocale: "ko" | "en" = isKo ? "ko" : "en";

  useDocumentTitle(copy.pageTitle);
  useMetaDescription(copy.metaDescription);

  const visibleCategories = useMemo(
    () => filterFeatureCategories(FEATURE_OVERVIEW_CATEGORIES, areaFilter, queryFilter, isKo),
    [areaFilter, isKo, queryFilter],
  );

  function updateAreaFilter(nextArea: string) {
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous);
      if (nextArea === "all") next.delete("area");
      else next.set("area", nextArea);
      return next;
    }, { replace: true });
  }

  function updateQueryFilter(value: string) {
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous);
      const trimmed = value.trim();
      if (trimmed) next.set("q", trimmed);
      else next.delete("q");
      return next;
    }, { replace: true });
  }

  async function handleCopyFeaturesLink() {
    try {
      await navigator.clipboard?.writeText(
        `${window.location.origin}${location.pathname}${location.search}${location.hash}`,
      );
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      setCopiedLink(false);
    }
  }

  function handleExportFeaturesCsv() {
    const csv = buildFeaturesOverviewCsv(visibleCategories, isKo);
    downloadFeaturesOverviewCsv("toonstudio-features-map.csv", csv);
  }

  const titles = FEATURE_OVERVIEW_CATALOG_TITLES.toLocaleString(locale);
  const webtoons = FEATURE_OVERVIEW_CATALOG_WEBTOON_TITLES.toLocaleString(locale);
  const webnovels = FEATURE_OVERVIEW_CATALOG_WEBNOVEL_TITLES.toLocaleString(locale);
  const snapshotNote = bi(
    `작품 정보 ${titles}건은 ${FEATURE_OVERVIEW_CATALOG_SNAPSHOT_DATE} 수집 스냅샷 기준이에요. 웹툰 ${webtoons}건, 웹소설 ${webnovels}건이에요. 서비스에 정의된 플랫폼은 ${FEATURE_OVERVIEW_PLATFORM_COUNT}곳이지만 이 카탈로그에 연재처가 기록된 곳은 ${FEATURE_OVERVIEW_CATALOG_PLATFORM_COUNT}곳이에요.`,
    `The ${titles} catalog entries are a ${FEATURE_OVERVIEW_CATALOG_SNAPSHOT_DATE} collection snapshot: ${webtoons} webtoons and ${webnovels} web novels. ${FEATURE_OVERVIEW_PLATFORM_COUNT} platforms are defined in the service, but this catalog records availability on ${FEATURE_OVERVIEW_CATALOG_PLATFORM_COUNT} of them.`,
  );

  const totalItems = FEATURE_OVERVIEW_CATEGORIES.reduce(
    (sum, category) => sum + category.items.length,
    0,
  );

  const facts: readonly { readonly value: string; readonly label: string }[] = [
    { value: titles, label: copy.factTitles },
    { value: String(FEATURE_OVERVIEW_CATALOG_PLATFORM_COUNT), label: copy.factPlatforms },
    { value: String(FEATURE_OVERVIEW_CATEGORIES.length), label: copy.factCategories },
    { value: String(totalItems), label: copy.factFeatures },
  ];

  return (
    <Container size="wide" className="py-7 sm:py-10 lg:py-12">
      <SitePageHeader
        size="hero"
        icon={LayoutGrid}
        eyebrow={copy.eyebrow}
        titleId="features-overview-title"
        title={copy.title}
        description={copy.description}
        art={sitePageHeaderArtFor("/features")}
        actions={
          <>
            <StudioFeatureAtlasMenu variant="page" />
            <Link href="/studio/new" className={buttonClass({ size: "md", className: "min-h-11" })}>
              {copy.start}
            </Link>
            <Link href="/sitemap" className={buttonClass({ variant: "outline", size: "md", className: "min-h-11" })}>
              <MapIcon size={16} aria-hidden="true" />
              {copy.sitemap}
            </Link>
            <button
              type="button"
              data-testid="features-overview-copy-link"
              onClick={() => void handleCopyFeaturesLink()}
              className={buttonClass({ variant: "outline", size: "md", className: "min-h-11 gap-1.5" })}
            >
              {copiedLink ? <Check size={15} className="text-good" aria-hidden="true" /> : <Link2 size={15} aria-hidden="true" />}
              {copiedLink ? bi("링크 복사됨", "Link copied") : bi("기능 지도 주소 복사", "Copy map link")}
            </button>
            <button
              type="button"
              data-testid="features-overview-export-csv"
              disabled={visibleCategories.length === 0}
              onClick={handleExportFeaturesCsv}
              className={buttonClass({ variant: "outline", size: "md", className: "min-h-11 gap-1.5" })}
            >
              <Download size={15} aria-hidden="true" />
              {bi("기능 목록 CSV", "Export features CSV")}
            </button>
          </>
        }
      />

      <section className="mt-8 sm:mt-10" aria-label={copy.factsLabel}>
        <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {facts.map((fact) => (
            <div key={fact.label} className="rounded-xl border border-line bg-card px-5 py-4">
              <dd className="font-display text-2xl font-bold tabular-nums tracking-[-0.03em] text-fg sm:text-3xl">
                {fact.value}
              </dd>
              <dt className="mt-1 text-xs leading-5 text-fg-2 [word-break:keep-all] sm:text-sm">{fact.label}</dt>
            </div>
          ))}
        </dl>
        <div className="mt-3 grid gap-1.5 text-xs leading-6 text-fg-2 [word-break:keep-all]">
          <p>{snapshotNote}</p>
          <p>{copy.conditionsNote}</p>
        </div>
      </section>

      <section className="mt-12 sm:mt-16" aria-labelledby="features-workflow-title">
        <h2
          id="features-workflow-title"
          className="break-keep text-xl font-bold tracking-[-0.02em] text-fg sm:text-2xl"
        >
          {copy.workflowTitle}
        </h2>
        <p className="mt-2 max-w-3xl break-keep text-sm leading-6 text-fg-2">
          {copy.workflowBody}
        </p>
        <ol className="mt-5 flex flex-nowrap gap-3 overflow-x-auto snap-x pb-2 [scrollbar-width:none] sm:grid sm:grid-cols-2 sm:overflow-visible sm:pb-0 lg:grid-cols-4">
          {WORKFLOW_STAGES.map((stage) => {
            const stageCopy = bi(stage.ko, stage.en);
            return (
              <li
                key={stage.id}
                data-testid={`features-workflow-stage-${stage.id}`}
                className="flex w-[82vw] max-w-[19rem] shrink-0 snap-start flex-col rounded-xl border border-line bg-card p-4 sm:w-auto sm:max-w-none"
              >
                <h3 className="break-keep text-sm font-bold leading-6 text-fg sm:text-base">
                  {stageCopy.title}
                </h3>
                <p className="mt-1 break-keep text-xs leading-5 text-fg-2 sm:text-sm">
                  {stageCopy.summary}
                </p>
                <p className="mt-2 border-t border-line/60 pt-2 text-xs leading-5 text-fg-3">
                  <strong className="font-semibold text-fg-2">{copy.workflowOutputs}: </strong>
                  {stageCopy.outputs.join(", ")}
                </p>
                <Link
                  href={`/about/workflow?stage=${stage.id}`}
                  className="mt-2 -mx-2 inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-xs font-bold text-fg-2 [word-break:keep-all] hover:text-fg hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
                >
                  {copy.workflowStageCta}
                  <ArrowRight size={13} aria-hidden="true" />
                </Link>
              </li>
            );
          })}
          <li className="flex w-[82vw] max-w-[19rem] shrink-0 snap-start flex-col justify-between rounded-xl border border-line bg-panel p-4 sm:w-auto sm:max-w-none">
            <Link
              href="/about/workflow"
              className={buttonClass({ variant: "outline", size: "md", className: "min-h-11 self-start [word-break:keep-all]" })}
            >
              {copy.workflowMore}
              <ArrowRight size={15} aria-hidden="true" />
            </Link>
          </li>
        </ol>
      </section>

      <nav
        className="sticky top-[calc(var(--site-header-height,64px)+8px)] z-10 mt-8 flex flex-nowrap gap-2 overflow-x-auto snap-x rounded-xl border border-line bg-canvas p-2 [scrollbar-width:none] sm:flex-wrap sm:overflow-visible"
        aria-label={copy.jumpLabel}
      >
        {FEATURE_OVERVIEW_CATEGORIES.map((category) => (
          <a
            key={category.id}
            href={`#features-${category.id}`}
            className="inline-flex min-h-11 shrink-0 snap-start items-center whitespace-nowrap rounded-lg border border-line bg-panel px-4 text-sm font-semibold text-fg-2 [word-break:keep-all] transition-colors hover:border-line-strong hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
          >
            {text(category.title)}
          </a>
        ))}
      </nav>

      <div
        data-testid="features-overview-filter-bar"
        className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-card p-3"
      >
        <div
          role="group"
          aria-label={bi("기능 영역 필터", "Feature area filter")}
          className="flex flex-wrap items-center gap-1.5"
        >
          <button
            type="button"
            aria-pressed={areaFilter === "all"}
            data-testid="features-area-filter-all"
            onClick={() => updateAreaFilter("all")}
            className={cn(
              "inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border px-3 text-xs font-semibold transition-colors",
              areaFilter === "all"
                ? "border-accent bg-accent text-on-accent"
                : "border-line bg-panel text-fg-2 hover:border-line-strong hover:text-fg",
            )}
          >
            {bi("전체 영역", "All areas")}
          </button>
          {FEATURE_OVERVIEW_CATEGORIES.map((category) => {
            const active = areaFilter === category.id;
            return (
              <button
                key={category.id}
                type="button"
                aria-pressed={active}
                data-testid={`features-area-filter-${category.id}`}
                onClick={() => updateAreaFilter(category.id)}
                className={cn(
                  "inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border px-3 text-xs font-semibold transition-colors",
                  active
                    ? "border-accent bg-accent text-on-accent"
                    : "border-line bg-panel text-fg-2 hover:border-line-strong hover:text-fg",
                )}
              >
                {text(category.title)}
              </button>
            );
          })}
        </div>
        <div className="flex items-center gap-2">
          <label className="sr-only" htmlFor="features-overview-search">
            {bi("기능명·경로 검색", "Search features or routes")}
          </label>
          <input
            id="features-overview-search"
            type="search"
            data-testid="features-overview-search-input"
            value={queryFilter}
            onChange={(event) => updateQueryFilter(event.target.value)}
            placeholder={bi("기능명·경로 필터", "Filter features")}
            className="min-h-11 rounded-lg border border-line bg-panel px-3 text-xs text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
          />
        </div>
      </div>

      {visibleCategories.map((category) => {
        const Icon = category.icon;
        const titleId = `features-${category.id}-title`;
        return (
          <section
            key={category.id}
            id={`features-${category.id}`}
            className="mt-12 scroll-mt-32 sm:mt-16"
            aria-labelledby={titleId}
          >
            <div className="rounded-xl border border-line bg-panel px-4 py-4 sm:px-5 sm:py-5">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div className="flex max-w-3xl items-start gap-4">
                  <span className="grid size-11 shrink-0 place-items-center rounded-lg border border-line bg-card text-fg-2">
                    <Icon size={20} aria-hidden="true" />
                  </span>
                  <div>
                    <h2 id={titleId} className="font-display text-2xl font-bold tracking-[-0.035em] text-fg [text-wrap:balance] [word-break:keep-all] sm:text-3xl">
                      {text(category.title)}
                    </h2>
                    <p className="mt-2 text-sm leading-6 text-fg-2 [word-break:keep-all]">{text(category.summary)}</p>
                  </div>
                </div>
                <span className="text-xs font-bold tabular-nums text-fg-2">
                  {category.items.length}
                  {copy.itemsUnit}
                </span>
              </div>
            </div>

            <ul className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {category.items.map((item) => (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    className="group flex h-full min-h-[5.5rem] items-start gap-3 rounded-xl border border-line bg-card p-4 transition-[border-color,background-color] duration-150 hover:border-accent/40 hover:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 motion-reduce:transition-none"
                  >
                    <span className="min-w-0 flex-1 pt-0.5">
                      <strong className="block text-sm font-bold text-fg [word-break:keep-all] transition-colors group-hover:text-accent">
                        {text(item.name)}
                      </strong>
                      <span className="mt-1 block text-xs leading-5 text-fg-2 [word-break:keep-all]">
                        {text(item.description)}
                      </span>
                      <ConditionBadges
                        href={item.href}
                        label={copy.conditionsLabel}
                        labels={copy.conditionBadges}
                      />
                    </span>
                    <ArrowRight
                      size={15}
                      className="mt-1 shrink-0 text-fg-2 transition-transform group-hover:translate-x-0.5 group-hover:text-accent"
                      aria-hidden="true"
                    />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        );
      })}

      <section
        className="mt-14 flex flex-col gap-4 rounded-xl border border-line bg-panel p-5 sm:mt-20 sm:flex-row sm:items-center sm:justify-between sm:p-6"
        aria-labelledby="features-overview-cta-title"
      >
        <div>
          <h2 id="features-overview-cta-title" className="font-display text-lg font-bold text-fg [text-wrap:balance] [word-break:keep-all]">
            {copy.ctaTitle}
          </h2>
          <p className="mt-1 max-w-2xl text-sm leading-6 text-fg-2 [word-break:keep-all]">{copy.ctaBody}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/sitemap" className={buttonClass({ variant: "outline", size: "md", className: "min-h-11" })}>
            <MapIcon size={16} aria-hidden="true" />
            {copy.ctaSitemap}
          </Link>
          <Link href="/support" className={buttonClass({ variant: "outline", size: "md", className: "min-h-11" })}>
            {copy.ctaSupport}
          </Link>
        </div>
      </section>

      <DocumentDownloadSection
        document={buildFeaturesOverviewDocument(docLocale)}
        locale={docLocale}
        heading={copy.downloadTitle}
        description={copy.downloadBody}
        testId="features-download"
      />
    </Container>
  );
}
