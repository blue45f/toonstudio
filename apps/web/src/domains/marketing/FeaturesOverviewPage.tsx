import { QueryInput } from "@/shared/components/QueryInput";
import { translateBilingualValueForActiveLocale, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import { ArrowRight, Check, Download, Headphones, LayoutGrid, Link2, Map as MapIcon, Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";

import { PageExtra } from "@/shared/components/scene/PageExtras";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { PictureTile } from "@/shared/components/scene/PictureTile";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import type { SceneId } from "@/shared/components/scene/scene-media";

import {
  NOTEBOOKLM_HORIZON_AUDIO_GUIDES_4,
  resolveAtelierHorizonHeroLocale,
} from "@/shared/audio/atelier-horizon-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { Container } from "@/shared/components/section";
import { useI18n } from "@/shared/lib/i18n";
import { resolveSiteRouteMetadata } from "@/shared/lib/site-route-metadata";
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
import { CollabFigureBand } from "./collab-figure-band";
import { FeatureMapVisualHud } from "./FeatureMapVisualHud";
import { FeatureWorkflowStrip } from "./FeatureWorkflowStrip";
import "./public/intro-panels.css";

/** 첫 화면의 도구 칸. 모두 기능 지도에 실린 실제 경로다. */
const FEATURE_TILES: readonly { href: string; scene: SceneId; ko: string; en: string }[] = [
  { href: "/studio/canvas", scene: "attic", ko: "캔버스", en: "Canvas" },
  { href: "/studio/comic", scene: "panel", ko: "컷 나누기", en: "Panels" },
  { href: "/studio/assets/brushes/new", scene: "brushes", ko: "브러시", en: "Brushes" },
  { href: "/story-lab", scene: "puppets", ko: "콘티", en: "Storyboard" },
  { href: "/studio/poser", scene: "pose", ko: "포즈", en: "Pose" },
  { href: "/studio/bg3d", scene: "model", ko: "3D 배경", en: "3D sets" },
  { href: "/studio/ai-lab", scene: "wand", ko: "AI 보조", en: "AI assist" },
  { href: "/production", scene: "crew", ko: "제작 관리", en: "Production" },
  { href: "/studio/publish", scene: "share", ko: "내보내기", en: "Export" },
  { href: "/learn", scene: "lesson", ko: "배우기", en: "Learn" },
  { href: "/market", scene: "stall", ko: "소재 마켓", en: "Market" },
  { href: "/community", scene: "together", ko: "커뮤니티", en: "Community" },
];

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("FeaturesOverviewPage", ko, en);

const text = (value: FeatureOverviewText): string => bi(value.ko, value.en);

const PAGE_COPY = {
  ko: {
    eyebrow: "기능",
    title: "툰스튜디오로 할 수 있는 일",
    description:
      "기획부터 팀 검수·승인, 출고까지 — 그리는 순서대로 살펴보거나 지금 필요한 도구를 찾아보세요.",
    start: "새 작품 시작하기",
    pageTitle: "전체 기능 지도 · 웹툰 제작과 연재 관리",
    metaDescription:
      "툰스튜디오에서 콘티, 작화, 3D 배경, 검수와 연재 관리에 필요한 도구를 찾고 사용 조건을 확인하세요.",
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
    downloadTitle: "기능 지도를 문서로 내려받기",
    downloadBody:
      "이 페이지의 영역별 기능과 제작 5단계, 사업계획서 기준(요금제·제품 규모·검증 목표)을 PDF·DOCX·Markdown 정리본으로 저장합니다.",
  },
  en: {
    eyebrow: "Features",
    title: "What you can do in ToonStudio",
    description:
      "From planning and team review to publishing — browse in workflow order, or search for the tool you need.",
    start: "Start a new work",
    pageTitle: "Feature map · Create webtoons and manage your series",
    metaDescription:
      "Find tools for storyboards, drawing, 3D backgrounds, reviews and release schedules. Check the requirements for each one.",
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
    downloadTitle: "Download the feature map",
    downloadBody:
      "Save this page's features by area, the five production stages and the business-plan basis (pricing, product scale, validation goals) as a PDF, DOCX or Markdown summary.",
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
const TOUR_TECH_AUDIO_GUIDE = NOTEBOOKLM_HORIZON_AUDIO_GUIDES_4[3];

export function FeaturesOverviewPage() {
  useBilingualI18nRevision();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const areaFilter = parseFeaturesAreaParam(searchParams.get("area"), VALID_CATEGORY_IDS);
  const queryFilter = parseFeaturesQueryParam(searchParams.get("q"));
  const rawQuery = (searchParams.get("q") ?? "").slice(0, 80);
  const filtering = areaFilter !== "all" || Boolean(queryFilter);
  const input = useRef<HTMLInputElement>(null);
  const [copiedLink, setCopiedLink] = useState("");
  const [manualLink, setManualLink] = useState("");
  const [showAudioGuide, setShowAudioGuide] = useState(false);
  const sharePath = new URLSearchParams();
  if (areaFilter !== "all") sharePath.set("area", areaFilter);
  if (queryFilter) sharePath.set("q", queryFilter);
  const path = location.pathname + (filtering ? "?" + sharePath.toString() : "");
  useEffect(() => {
    if (!copiedLink) return;
    const timer = window.setTimeout(() => setCopiedLink(""), 1800);
    return () => window.clearTimeout(timer);
  }, [copiedLink]);
  const language = useI18n((state) => state.lang);
  const copy = bi((PAGE_COPY).ko, (PAGE_COPY).en);
  const isKo = language.toLowerCase().startsWith("ko");
  const locale = isKo ? "ko-KR" : "en-US";
  const docLocale: "ko" | "en" = isKo ? "ko" : "en";
  const heroCopy = resolveAtelierHorizonHeroLocale("features-overview", docLocale);

  useDocumentTitle(copy.pageTitle);
  useMetaDescription(copy.metaDescription);

  const visibleCategories = useMemo(
    () => filterFeatureCategories(FEATURE_OVERVIEW_CATEGORIES, areaFilter, queryFilter, isKo),
    [areaFilter, isKo, queryFilter],
  );

  function updateFilters(area: string, query: string) {
    setManualLink("");
    setCopiedLink("");
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous);
      if (area === "all") next.delete("area");
      else next.set("area", area);
      // 입력 중의 공백은 두고, 검색과 공유할 때만 다듬는다.
      if (query) next.set("q", query.slice(0, 80));
      else next.delete("q");
      return next;
    }, { replace: true, preventScrollReset: true });
  }

  function resetFilters() {
    updateFilters("all", "");
    input.current?.focus({ preventScroll: true });
  }

  async function handleCopyFeaturesLink() {
    setCopiedLink("");
    setManualLink("");
    try {
      if (!navigator.clipboard?.writeText) {
        setManualLink(path);
        return;
      }
      await navigator.clipboard.writeText(window.location.origin + path);
      setCopiedLink(path);
    } catch {
      setManualLink(path);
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

  const matches = visibleCategories.reduce((sum, category) => sum + category.items.length, 0);
  const facts: readonly { readonly value: string; readonly label: string }[] = [
    { value: titles, label: copy.factTitles },
    { value: String(FEATURE_OVERVIEW_CATALOG_PLATFORM_COUNT), label: copy.factPlatforms },
    { value: String(FEATURE_OVERVIEW_CATEGORIES.length), label: copy.factCategories },
    { value: String(totalItems), label: copy.factFeatures },
  ];

  const more: MoreItem[] = [
    {
      label: copiedLink === path ? bi("링크 복사됨", "Link copied") : filtering ? bi("검색 주소 복사", "Copy search link") : bi("기능 지도 주소 복사", "Copy map link"),
      icon: copiedLink === path ? Check : Link2,
      onSelect: () => void handleCopyFeaturesLink(),
    },
    { label: filtering ? bi("검색 결과 CSV 받기", "Export results CSV") : bi("기능 목록 CSV 받기", "Export features CSV"), icon: Download, onSelect: handleExportFeaturesCsv, disabled: !matches },
    { label: copy.ctaSitemap, to: "/sitemap", icon: MapIcon },
    { label: copy.ctaSupport, to: "/support", icon: LayoutGrid },
  ];

  return (
    <Container size="wide" className="intro-page">
      <SceneHead
        scene="feature-atelier"
        title={bi("기능", "Features")}
        titleId="features-overview-title"
        action={{ label: bi("그려 보기", "Draw"), to: "/create", icon: ArrowRight }}
        more={more}
        moreLabel={bi("더보기", "More")}
        corner={<StudioFeatureAtlasMenu variant="page" />}
      >
        <div className="grid min-w-0 gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-center" role="search" aria-label={bi("기능 찾기", "Find a feature")} data-testid="features-overview-filter-bar">
          <label className="flex min-h-11 min-w-0 items-center gap-2 rounded-lg border border-line bg-panel px-3 text-fg-2 focus-within:border-accent">
            <Search className="shrink-0" size={16} aria-hidden="true" />
            <span className="sr-only">{bi("기능명·경로 검색", "Search features or routes")}</span>
            <QueryInput id="features-overview-search" ref={input} type="search" data-testid="features-overview-search-input" value={rawQuery} maxLength={80}
              onChange={(event) => updateFilters(areaFilter, event.target.value)} placeholder={bi("찾기", "Find")}
              className="min-h-11 w-full min-w-0 bg-transparent text-base text-fg placeholder:text-fg-2 focus:outline-none" />
          </label>
          <select aria-label={bi("기능 영역 필터", "Feature area filter")} value={areaFilter} onChange={(event) => updateFilters(event.target.value, rawQuery)}
            className="min-h-11 min-w-0 rounded-lg border border-line bg-panel px-3 text-base text-fg sm:text-sm">
            <option value="all">{bi("전체 영역", "All areas")}</option>
            {FEATURE_OVERVIEW_CATEGORIES.map((category) => <option key={category.id} value={category.id}>{text(category.title)}</option>)}
          </select>
          {filtering && (
            <button type="button" className="min-h-11 px-2 text-sm font-bold text-fg-2 underline active:translate-y-px" onClick={resetFilters}>
              {bi("검색 초기화", "Reset search")}
            </button>
          )}
        </div>
      </SceneHead>

      <AtelierPageVisualHero
        {...heroCopy}
        testId="features-overview-hero"
        actions={
          TOUR_TECH_AUDIO_GUIDE ? (
            <div className="grid w-full gap-2 [word-break:keep-all]">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid="features-overview-audio-toggle"
                  aria-pressed={showAudioGuide}
                  onClick={() => setShowAudioGuide((open) => !open)}
                  className={
                    showAudioGuide
                      ? "inline-flex min-h-11 items-center gap-2 rounded-lg border border-accent bg-accent px-3.5 text-xs font-semibold text-on-accent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                      : "inline-flex min-h-11 items-center gap-2 rounded-lg border border-line bg-panel px-3.5 text-xs font-semibold text-fg transition-colors hover:border-accent hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  }
                >
                  {showAudioGuide ? (
                    <X size={15} aria-hidden="true" className="shrink-0" />
                  ) : (
                    <Headphones size={15} aria-hidden="true" className="shrink-0" />
                  )}
                  <span>
                    {showAudioGuide
                      ? bi("오디오 브리핑 닫기", "Close audio brief")
                      : bi("한국어 오디오 브리핑 청음", "Listen to Korean audio brief")}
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
                      label={bi("한국어 자막", "Korean captions")}
                      default
                    />
                  </audio>
                </div>
              ) : null}
            </div>
          ) : undefined
        }
      />

      <PageExtra>
      <FeatureMapVisualHud
        locale={docLocale}
        visibleCategories={visibleCategories}
        totalCategoryCount={FEATURE_OVERVIEW_CATEGORIES.length}
        matchedFeatureCount={matches}
        totalFeatureCount={totalItems}
      />
      </PageExtra>

      {filtering ? (
        <p role="status" className="text-sm font-semibold text-fg-2">
          {matches === 0
            ? bi("일치하는 기능이 없어요. 다른 이름을 쓰거나 영역을 바꿔 보세요.", "No matching tools. Try another name or area.")
            : bi(`기능 ${matches}개`, `${matches} ${matches === 1 ? "feature" : "features"}`)}
        </p>
      ) : null}
      {manualLink === path && (
        <label className="block text-sm text-fg-2">
          <span role="status">{bi("주소를 직접 복사해 주세요.", "Copy this link manually.")}</span>
          <input readOnly value={window.location.origin + path} onFocus={(event) => event.target.select()}
            className="mt-2 min-h-11 w-full rounded border border-line bg-panel px-3 text-base text-fg" />
        </label>
      )}

      {!filtering && (
        <div className="intro-panels" data-cols="4" role="group" aria-label={bi("주요 도구", "Main tools")}>
          {FEATURE_TILES.map((tile, index) => (
            <PictureTile key={tile.href} to={tile.href} scene={tile.scene} label={bi(tile.ko, tile.en)}
              ratio={index % 5 === 0 ? "wide" : "square"} className={index % 5 === 0 ? "intro-panels__wide" : undefined} />
          ))}
        </div>
      )}

      <details className="intro-more" open={filtering || undefined}>
        <summary>{bi("전체 목록", "Full list")}</summary>
        <div className="intro-more__body">
          {visibleCategories.length > 1 && (
            <nav className="flex flex-wrap gap-x-5 gap-y-1 border-b border-line pb-2" aria-label={copy.jumpLabel}>
              {visibleCategories.map((category) => (
                <a key={category.id} href={`#features-${category.id}`} className="inline-flex min-h-11 items-center text-sm font-semibold text-fg-2 underline-offset-4 hover:text-fg hover:underline">
                  {text(category.title)}
                </a>
              ))}
            </nav>
          )}
          {visibleCategories.map((category) => {
            const titleId = `features-${category.id}-title`;
            return (
              <section key={category.id} id={`features-${category.id}`} className="scroll-mt-32" aria-labelledby={titleId}>
                <h2 id={titleId} className="font-display text-xl font-bold text-fg [word-break:keep-all]">
                  {text(category.title)} <span aria-hidden="true" className="text-xs font-bold tabular-nums text-fg-3">{category.items.length}{copy.itemsUnit}</span>
                </h2>
                <ul className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {category.items.map((item) => (
                    <li key={item.href}>
                      <Link href={item.href} title={text(item.description)}
                        className="group flex h-full min-h-11 items-start gap-2 rounded-lg border border-line bg-card px-3 py-2 hover:border-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 active:translate-y-px">
                        <span className="min-w-0 flex-1">
                          <strong className="block text-sm font-bold text-fg group-hover:text-accent">{text(item.name)}</strong>
                          <span className="sr-only">{text(item.description)}</span>
                          <ConditionBadges href={item.href} label={copy.conditionsLabel} labels={copy.conditionBadges} />
                        </span>
                        <ArrowRight size={15} className="mt-1 shrink-0 text-fg-2" aria-hidden="true" />
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      </details>

      <details className="intro-more">
        <summary>{bi("만드는 순서", "How it flows")}</summary>
        <div className="intro-more__body">
          <FeatureWorkflowStrip />
          <CollabFigureBand />
        </div>
      </details>

      <details className="intro-more">
        <summary>{bi("규모와 조건", "Scale & terms")}</summary>
        <div className="intro-more__body">
          <section aria-label={copy.factsLabel}>
            <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {facts.map((fact) => (
                <div key={fact.label} className="rounded-lg border border-line bg-card px-4 py-3">
                  <dt className="text-xs leading-5 text-fg-2">{fact.label}</dt>
                  <dd className="mt-1 font-display text-2xl font-bold tabular-nums text-fg">{fact.value}</dd>
                </div>
              ))}
            </dl>
            <div className="mt-3 grid gap-1.5 text-xs leading-6 text-fg-2">
              <p>{snapshotNote}</p>
              <p>{copy.conditionsNote}</p>
            </div>
          </section>
          <section aria-labelledby="features-overview-cta-title">
            <h2 id="features-overview-cta-title" className="text-base font-bold text-fg">{copy.ctaTitle}</h2>
            <Link href="/sitemap" className="inline-flex min-h-11 items-center gap-2 text-sm font-bold underline"><MapIcon size={16} aria-hidden="true" />{copy.ctaSitemap}</Link>
          </section>
          <DocumentDownloadSection document={buildFeaturesOverviewDocument(docLocale)} locale={docLocale}
            heading={copy.downloadTitle} description={copy.downloadBody} testId="features-download" />
        </div>
      </details>
    </Container>
  );
}
