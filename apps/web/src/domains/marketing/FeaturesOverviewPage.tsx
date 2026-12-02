import { translateBilingualValueForActiveLocale, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import { ArrowRight, Film, LayoutGrid, Map as MapIcon } from "lucide-react";

import { SitePageHeader } from "@/domains/legal/public/site-page-header";
import { sitePageHeaderArtFor } from "@/domains/legal/public/site-page-header-art";

import { Container } from "@/shared/components/section";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useI18n } from "@/shared/lib/i18n";
import { resolveSiteRouteMetadata } from "@/shared/lib/site-route-metadata";
import Link from "@/shared/navigation/router-link";
import { useDocumentTitle, useMetaDescription } from "@/shared/seo/use-document-title";

import { FEATURES_AMBIENT_CLIP } from "./brand-clips";
import { DocumentDownloadSection } from "./DocumentDownloadSection";
import { StudioFeatureAtlasMenu } from "./flagship-showcase/StudioFeatureAtlasMenu";
import { buildFeaturesOverviewDocument } from "./technical-document-downloads";
import { featureOverviewCategoryClip } from "./tool-clips";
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
    eyebrow: "TOONSTUDIO FEATURES",
    title: "툰스튜디오 기능을 한곳에 모았어요.",
    description:
      "기획과 스토리부터 2D 작화, 3D 배경, AI 보조, 제작 관리, 작품 발견과 커뮤니티까지 웹툰 한 편이 독자에게 닿는 흐름을 영역별로 정리했어요. 세부 페이지와 실험 도구 전체는 사이트맵에서 바로 찾을 수 있어요.",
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
    ambientBadge: "생성형 AI 배경 영상",
    ctaSitemap: "사이트맵에서 전체 찾기",
    ctaSupport: "문의하기",
    workflowEyebrow: "SEVEN PRODUCTION STAGES",
    workflowTitle: "기획에서 연재 운영까지 일곱 단계",
    workflowBody:
      "기능은 영역별로 나뉘어 있지만, 한 편의 웹툰은 일곱 단계를 순서대로 거칩니다. 각 단계는 실제 작업공간 한 곳으로 이어지고, 단계의 결과물이 다음 담당자와 다음 작업공간의 입력이 돼요. 지금 있는 단계를 골라 바로 시작하세요.",
    workflowOutputs: "결과물",
    workflowStageCta: "제작 과정에서 보기",
    workflowMore: "제작 과정 자세히 보기",
    downloadTitle: "기능 지도를 문서로 내려받기",
    downloadBody:
      "이 페이지의 영역별 기능과 제작 7단계, 사업계획서 기준(요금제·제품 규모·검증 목표)을 PDF·DOCX·Markdown 정리본으로 저장합니다.",
  },
  en: {
    eyebrow: "TOONSTUDIO FEATURES",
    title: "Every ToonStudio feature at a glance.",
    description:
      "From planning and story to drawing, 3D, AI, production management, learning, discovery and community — the whole journey of a webtoon, from first idea to readers, in one place. This page is a summary map of the main features by area; the sitemap owns the complete list of every page you can open.",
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
    ambientBadge: "AI-generated backdrop",
    ctaSitemap: "Search the full sitemap",
    ctaSupport: "Contact support",
    workflowEyebrow: "SEVEN PRODUCTION STAGES",
    workflowTitle: "Seven stages from planning to release",
    workflowBody:
      "Features are grouped by area, but one webtoon moves through seven stages in order. Each stage leads to one real workspace, and each stage's output becomes the next owner's input. Pick the stage you are in and start there.",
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

/**
 * 항목의 사용 조건. 문구를 따로 적지 않고 사이트 라우트 메타데이터(성숙도·접근·기기)를 그대로 읽는다.
 * 같은 기준을 /sitemap의 조건 배지도 쓰므로 두 화면이 어긋나지 않는다.
 */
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
          className="inline-flex min-h-5 items-center rounded-full border border-line bg-panel px-2 text-xs font-bold leading-none text-fg-3 data-[tone=accent]:border-accent/30 data-[tone=accent]:text-accent data-[tone=warning]:border-warn/40 data-[tone=warning]:bg-warning-soft data-[tone=warning]:text-fg"
        >
          {labels[badge.key]}
        </small>
      ))}
    </span>
  );
}

/**
 * `/features` — 전체 기능·콘텐츠 요약 페이지.
 *
 * 역할 구분: 이 페이지는 "무엇을 할 수 있는 곳인지"를 영역별 요약으로 읽는
 * 지도이고, `/sitemap`은 "원하는 페이지를 찾는" 검색형 디렉터리다. 그래서
 * 여기서는 대표 기능만 추리고, 전수 목록은 사이트맵으로 위임한다.
 * 데이터는 features-overview-data.ts가 소유하고 링크 무결성은 그 테스트가 고정한다.
 */
export function FeaturesOverviewPage() {
  useBilingualI18nRevision();
  const language = useI18n((state) => state.lang);
  const copy = bi((PAGE_COPY).ko, (PAGE_COPY).en);
  const locale = language.toLowerCase().startsWith("ko") ? "ko-KR" : "en-US";
  const docLocale: "ko" | "en" = language.toLowerCase().startsWith("ko") ? "ko" : "en";

  useDocumentTitle(copy.pageTitle);
  useMetaDescription(copy.metaDescription);

  // 규모 수치의 정확한 범위: 건수는 수집 스냅샷이고 웹소설이 대부분이며, 정의된 플랫폼 수와 카탈로그에 실제로 담긴 수가 다르다.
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
          </>
        }
      />

      <section className="mt-8 sm:mt-10" aria-label={copy.factsLabel}>
        <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {facts.map((fact) => (
            <div key={fact.label} className="rounded-3xl border border-line bg-card/75 px-5 py-4">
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

      {/* 제작 7단계: 영역별 기능 지도를 한 편의 제작 흐름으로 이어 읽는다.
          단계·결과물·바로가기는 /about/workflow의 WORKFLOW_STAGES와 같은 원본이다. */}
      <section className="mt-12 sm:mt-16" aria-labelledby="features-workflow-title">
        <p className="font-display text-xs font-bold uppercase tracking-[0.12em] text-accent">
          {copy.workflowEyebrow}
        </p>
        <h2
          id="features-workflow-title"
          className="mt-1 break-keep text-xl font-bold tracking-[-0.02em] text-fg sm:text-2xl"
        >
          {copy.workflowTitle}
        </h2>
        <p className="mt-2 max-w-3xl break-keep text-sm leading-6 text-fg-2">
          {copy.workflowBody}
        </p>
        <ol className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {WORKFLOW_STAGES.map((stage, index) => {
            const stageCopy = bi(stage.ko, stage.en);
            return (
              <li
                key={stage.id}
                data-testid={`features-workflow-stage-${stage.id}`}
                className="flex flex-col rounded-3xl border border-line bg-card/75 p-4"
              >
                <p className="font-display text-xs font-bold tracking-[0.12em] text-accent">
                  {String(index + 1).padStart(2, "0")}
                </p>
                <h3 className="mt-1 break-keep text-sm font-bold leading-6 text-fg sm:text-base">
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
                  className="fx-press mt-2 -mx-2 inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-xs font-bold text-accent [word-break:keep-all] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
                >
                  {copy.workflowStageCta}
                  <ArrowRight size={13} aria-hidden="true" />
                </Link>
              </li>
            );
          })}
          <li className="flex flex-col justify-between rounded-3xl border border-accent/40 bg-panel p-4">
            <p className="break-keep text-sm font-bold leading-6 text-fg">
              {copy.workflowMore}
            </p>
            <Link
              href="/about/workflow"
              className={buttonClass({ variant: "outline", size: "md", className: "fx-press mt-3 min-h-11 self-start [word-break:keep-all]" })}
            >
              {copy.workflowMore}
              <ArrowRight size={15} aria-hidden="true" />
            </Link>
          </li>
        </ol>
      </section>

      <nav className="mt-8 flex flex-wrap gap-2" aria-label={copy.jumpLabel}>
        {FEATURE_OVERVIEW_CATEGORIES.map((category) => (
          <a
            key={category.id}
            href={`#features-${category.id}`}
            className="fx-press inline-flex min-h-11 items-center rounded-full border border-line bg-panel/70 px-4 text-sm font-semibold text-fg-2 [word-break:keep-all] transition-colors hover:border-accent/40 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
          >
            {text(category.title)}
          </a>
        ))}
      </nav>

      {FEATURE_OVERVIEW_CATEGORIES.map((category, categoryIndex) => {
        const Icon = category.icon;
        const titleId = `features-${category.id}-title`;
        const headerClip = featureOverviewCategoryClip(category.id);
        return (
          <section
            key={category.id}
            id={`features-${category.id}`}
            className="mt-12 scroll-mt-24 sm:mt-16"
            aria-labelledby={titleId}
          >
            {/* 카테고리 헤더 밴드: 대표 도구의 분위기를 그린 생성형 AI 영상을
                배경으로 깐다. 장식이라 본문 흐름에서 빼고, 움직임 최소화를
                선호하면 숨기며, 성격은 배지로 밝힌다(아래 CTA 밴드와 같은 계약). */}
            <div
              className={
                headerClip
                  ? "relative isolate overflow-hidden rounded-3xl border border-line/70 px-4 py-4 sm:px-5 sm:py-5"
                  : undefined
              }
            >
              {headerClip ? (
                <>
                  <video
                    autoPlay
                    muted
                    loop
                    playsInline
                    preload="none"
                    poster="/brand/atelier-editorial/pipeline-three-stage-transform.webp"
                    aria-hidden="true"
                    tabIndex={-1}
                    src={headerClip.src}
                    width={headerClip.width}
                    height={headerClip.height}
                    className="absolute inset-0 -z-10 h-full w-full object-cover opacity-35 motion-reduce:hidden"
                  />
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 -z-10 bg-gradient-to-r from-canvas/90 via-panel/80 to-panel/60"
                  />
                </>
              ) : null}
              <div className="relative flex flex-wrap items-end justify-between gap-3">
                <div className="flex max-w-3xl items-start gap-4">
                  <span className="grid size-11 shrink-0 place-items-center rounded-2xl border border-line bg-panel text-accent">
                    <Icon size={20} aria-hidden="true" />
                  </span>
                  <div>
                    <p className="font-display text-xs font-bold uppercase tracking-[0.15em] text-accent">
                      {String(categoryIndex + 1).padStart(2, "0")}
                    </p>
                    <h2 id={titleId} className="mt-1 font-display text-2xl font-bold tracking-[-0.035em] text-fg [text-wrap:balance] [word-break:keep-all] sm:text-3xl">
                      {text(category.title)}
                    </h2>
                    <p className="mt-2 text-sm leading-6 text-fg-2 [word-break:keep-all]">{text(category.summary)}</p>
                  </div>
                </div>
                <span className="flex flex-col items-end gap-2">
                  <span className="rounded-full border border-line bg-card px-3 py-1.5 text-xs font-bold tabular-nums text-fg-2">
                    {category.items.length}
                    {copy.itemsUnit}
                  </span>
                  {headerClip ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-line-strong bg-canvas/85 px-2.5 py-1 text-xs font-bold text-fg">
                      <Film size={13} aria-hidden="true" />
                      {copy.ambientBadge}
                    </span>
                  ) : null}
                </span>
              </div>
            </div>

            <ul className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {category.items.map((item) => (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    className="fx-lift fx-press group flex h-full min-h-[5.5rem] items-start gap-3 rounded-2xl border border-line bg-card/85 p-4 transition-[border-color,background-color] duration-150 hover:border-accent/40 hover:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 motion-reduce:transition-none"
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
        className="relative isolate mt-14 flex flex-col gap-4 overflow-hidden rounded-3xl border border-line/70 p-5 sm:mt-20 sm:flex-row sm:items-center sm:justify-between sm:p-6"
        aria-labelledby="features-overview-cta-title"
      >
        {/* 배경은 생성형 AI로 만든 개념 영상이다. 장식이라 본문 흐름에서 빼고,
            움직임 최소화를 선호하면 숨긴다(다른 표면의 장식 영상 계약과 동일). */}
        <video
          autoPlay
          muted
          loop
          playsInline
          preload="none"
          poster="/brand/atelier-editorial/hero-sunlit-atelier.webp"
          aria-hidden="true"
          tabIndex={-1}
          src={FEATURES_AMBIENT_CLIP.src}
          width={FEATURES_AMBIENT_CLIP.width}
          height={FEATURES_AMBIENT_CLIP.height}
          className="absolute inset-0 -z-10 h-full w-full object-cover opacity-35 motion-reduce:hidden"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 -z-10 bg-gradient-to-r from-canvas/90 via-panel/80 to-panel/55"
        />
        <div className="relative">
          <h2 id="features-overview-cta-title" className="font-display text-lg font-bold text-fg [text-wrap:balance] [word-break:keep-all]">
            {copy.ctaTitle}
          </h2>
          <p className="mt-1 max-w-2xl text-sm leading-6 text-fg-2 [word-break:keep-all]">{copy.ctaBody}</p>
          <span className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-line-strong bg-canvas/85 px-2.5 py-1 text-xs font-bold text-fg">
            <Film size={13} aria-hidden="true" />
            {copy.ambientBadge}
          </span>
        </div>
        <div className="relative flex flex-wrap gap-2">
          <Link href="/sitemap" className={buttonClass({ size: "md", className: "min-h-11" })}>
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
