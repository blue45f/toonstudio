import { AlertCircle, Award, Compass, Film, Gauge, GitCompareArrows, Layers3, PenTool, Scale, Table2, Users } from "lucide-react";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";

import {
  buildDrawingToolComparisonCsv,
  downloadDrawingToolComparisonCsv,
  parseDrawingFocusToolParam,
} from "./drawing-tool-comparison-csv";
import {
  COMPETITOR_ADVANTAGES,
  DRAWING_COMPARE_SNAPSHOT_DATE,
  DRAWING_COMPARISON_CATEGORIES,
  DRAWING_TOOL_PROFILES,
  TOONSTUDIO_HONEST_LIMITATIONS,
  countDrawingCriteria,
  countToolSupportStats,
  getDrawingToolProfile,
  type BilingualText,
  type DrawingToolId,
} from "./drawing-tool-comparison-data";
import { DrawingBenchmarkTelemetrySvgChart } from "./benchmarks/DrawingBenchmarkTelemetrySvgChart";
import { DrawingToolComparisonMatrix } from "./DrawingToolComparisonMatrix";
import { EngineeringFold } from "./EngineeringFold";
import { csvItem } from "./engineering-page-menu";
import { EngineeringSupportBars } from "./EngineeringSupportBars";
import { EngineeringPageFrame, EngineeringPageIntro } from "./EngineeringStoryUi";

import {
  NOTEBOOKLM_CLARITY_VIDEO_OVERVIEWS_4,
  resolveAtelierClarityHeroLocale,
} from "@/shared/audio/atelier-clarity-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { useI18n } from "@/shared/lib/i18n";
import Link from "@/shared/navigation/router-link";
import { useDocumentTitle, useMetaDescription } from "@/shared/seo/use-document-title";

const COMPARE_VIDEO_OVERVIEW = NOTEBOOKLM_CLARITY_VIDEO_OVERVIEWS_4[3];
const EMPTY_CAPTIONS_VTT = "data:text/vtt;charset=utf-8,WEBVTT";
const HERO_MEDIA_BTN_CLASS =
  "inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors duration-150 motion-reduce:transition-none [word-break:keep-all] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

function pick(text: BilingualText, locale: "ko" | "en"): string {
  return locale === "ko" ? text.ko : text.en;
}

const COPY = {
  ko: {
    docTitle: "드로잉 툴 8종 기술 비교 · 브러시, 필터, 안료 물리, 협업",
    metaDescription:
      "ToonStudio와 Clip Studio Paint 5.2, Krita 5.3/6.0, Magma Studio, Procreate 5.4/5.5, Rebelle 8.3/8.4, Photoshop 2026, ibisPaint 14.1/MediBang의 브러시 엔진, 안료 물리, 필터, 선화, 만화 도구, 실시간 협업을 37개 항목으로 비교합니다.",
    title: "드로잉 도구 8종 비교",
    description:
      "ToonStudio와 Clip Studio Paint 5.2, Krita 5.3/6.0, Magma Studio, Procreate 5.4/5.5, Rebelle 8.3/8.4, Photoshop 2026, ibisPaint 14.1/MediBang을 7개 기술 영역, 37개 세부 기능으로 비교했습니다. 항목을 펼치면 실제 저장소의 구현 근거와 경쟁 툴 사이의 아키텍처 차이를 바로 볼 수 있습니다.",
    kpiAria: "드로잉 툴 비교 기준 요약",
    kpiToolsLabel: "비교 대상 드로잉 툴",
    kpiCriteriaLabel: "세부 기술 비교 항목 (7개 영역)",
    kpiCurrentLabel: "ToonStudio 지원 / 부분 지원",
    kpiCostLabel: "브라우저 로컬 베타 비용",
    methodologyNote:
      `기준일 ${DRAWING_COMPARE_SNAPSHOT_DATE} 코드·문서 실측 기준입니다. 허위 FPS나 추정 원화 단가 대신 실제 저장소 파일과 2026년 10~12월 경쟁앱 공식 지원 범위만 적었으며, 현재 실측과 향후 목표 및 ToonStudio의 한계를 분리해 밝힙니다.`,
    profilesTitle: "도구별 정보",
    profilesSubtitle:
      "아래 수치는 이 표의 37개 항목을 단순 집계한 분포이며 절대적인 우열 점수가 아닙니다. 작업 목적에 맞는 강점 영역을 함께 보는 편이 좋습니다.",
    engineLabel: "엔진",
    platformLabel: "플랫폼",
    pricingLabel: "과금 구조",
    strengthLabel: "핵심 강점",
    interopLabel: "파일·포맷 연동",
    honestyTitle: "ToonStudio의 정직한 한계",
    honestySubtitle:
      "모든 면에서 기존 데스크톱·전용 앱을 앞선다고 말하지 않습니다. 경쟁 도구의 검증된 우위를 먼저 인정하고, 브라우저 로컬 WebGPU가 푸는 차별점만 선명하게 대비합니다.",
    competitorStrengthsTitle: "각 경쟁 도구가 실제로 앞서는 영역",
    toonLimitsTitle: "ToonStudio의 현재 한계 vs 브라우저 WebGPU 차별점",
    limitBadge: "현재 한계 (Honest limit)",
    edgeBadge: "브라우저 WebGPU 차별점",
    nextTitle: "이어서 볼 문서",
    nextBody:
      "브러시와 3D, 협업 아키텍처의 내부 설계, 채택한 라이브러리와 라이선스 감사, 3D와 제작 관리 도구까지 넣은 전체 비교표로 이어집니다.",
    nextAllCompare: "전체 제작 도구 비교 (/about/compare)",
    nextArch: "기술 아키텍처 해설",
    nextLibs: "라이브러리 선택 이유",
    nextLicenses: "오픈소스·라이선스 감사",
  },
  en: {
    docTitle: "8 Drawing Tools Deep Technical Comparison · Brushes, Filters, Pigments & Collab",
    metaDescription:
      "Compare ToonStudio with Clip Studio Paint 5.2, Krita 5.3/6.0, Magma Studio, Procreate 5.4/5.5, Rebelle 8.3/8.4, Photoshop 2026 and ibisPaint 14.1/MediBang across 7 technical domains and 37 drawing criteria.",
    title: "8 drawing tools compared",
    description:
      "A factual 7-domain, 37-criterion technical comparison of ToonStudio against Clip Studio Paint 5.2, Krita 5.3/6.0, Magma Studio, Procreate 5.4/5.5, Rebelle 8.3/8.4, Photoshop 2026 and ibisPaint 14.1/MediBang. Expand any row to inspect repository paths and architectural differences.",
    kpiAria: "Drawing tool comparison summary",
    kpiToolsLabel: "Drawing tools compared",
    kpiCriteriaLabel: "Detailed criteria across 7 domains",
    kpiCurrentLabel: "ToonStudio supported / partial",
    kpiCostLabel: "Local browser beta cost",
    methodologyNote:
      `Grounded in the ${DRAWING_COMPARE_SNAPSHOT_DATE} repository, benchmark runs and Oct–Dec 2026 competitor releases. No invented FPS claims; Current Measured scope is explicitly separated from Target Roadmap milestones and peer strengths.`,
    profilesTitle: "About each tool",
    profilesSubtitle:
      "Counts below summarize this 37-row matrix transparently rather than acting as an absolute score. Evaluate each tool by its standout strength.",
    engineLabel: "Engine",
    platformLabel: "Platforms",
    pricingLabel: "Pricing",
    strengthLabel: "Standout strength",
    interopLabel: "Format interop",
    honestyTitle: "ToonStudio's honest limitations",
    honestySubtitle:
      "ToonStudio does not claim universal superiority over native desktop or iPad apps. Here is where each peer leads and what browser-local WebGPU uniquely solves.",
    competitorStrengthsTitle: "Where each peer drawing tool genuinely leads",
    toonLimitsTitle: "ToonStudio's honest limits vs. browser WebGPU edge",
    limitBadge: "Honest limit",
    edgeBadge: "Browser WebGPU edge",
    nextTitle: "Read next",
    nextBody:
      "Inspect the underlying architecture, library choices, commercial license audit or the broader production comparison including Blender, Creco and ACON3D.",
    nextAllCompare: "Full production compare (/about/compare)",
    nextArch: "Architecture guide",
    nextLibs: "Library choices",
    nextLicenses: "Open-source & licenses",
  },
} as const;

export function DrawingToolComparisonPage() {
  const lang = useI18n((state) => state.lang);
  const locale: "ko" | "en" = lang === "en" ? "en" : "ko";
  const copy = COPY[locale];
  const [searchParams, setSearchParams] = useSearchParams();
  const [focusTool, setFocusTool] = useState<DrawingToolId | "">(
    () => parseDrawingFocusToolParam(searchParams.get("tool")),
  );
  const [overviewVideoOpen, setOverviewVideoOpen] = useState(false);
  const overviewVideoTitle = locale === "ko" ? COMPARE_VIDEO_OVERVIEW.titleKo : COMPARE_VIDEO_OVERVIEW.titleEn;

  useDocumentTitle(copy.docTitle);
  useMetaDescription(copy.metaDescription);

  const toggleFocusTool = (toolId: DrawingToolId) => {
    const nextTool = focusTool === toolId ? "" : toolId;
    setFocusTool(nextTool);
    const next = new URLSearchParams(searchParams);
    if (nextTool) next.set("tool", nextTool);
    else next.delete("tool");
    setSearchParams(next, { replace: true });
  };

  const handleExportMatrixCsv = () => {
    const csv = buildDrawingToolComparisonCsv(
      DRAWING_COMPARISON_CATEGORIES,
      DRAWING_TOOL_PROFILES,
      locale,
    );
    downloadDrawingToolComparisonCsv(`toonstudio-drawing-compare-${locale}.csv`, csv);
  };

  const totalCriteria = countDrawingCriteria();
  const toonStats = countToolSupportStats("toonstudio");

  const summaryFacts = [
    {
      value: locale === "ko" ? `${DRAWING_TOOL_PROFILES.length}종` : String(DRAWING_TOOL_PROFILES.length),
      label: copy.kpiToolsLabel,
    },
    {
      value: locale === "ko"
        ? `${DRAWING_COMPARISON_CATEGORIES.length}영역 · ${totalCriteria}항목`
        : `${DRAWING_COMPARISON_CATEGORIES.length} domains · ${totalCriteria}`,
      label: copy.kpiCriteriaLabel,
    },
    {
      value: `${toonStats.supported} / ${toonStats.partial}`,
      label: copy.kpiCurrentLabel,
    },
    {
      value: locale === "ko" ? "₩0" : "KRW 0",
      label: copy.kpiCostLabel,
    },
  ];

  return (
    <EngineeringPageFrame
      pageId="drawing-compare"
      action={{ label: locale === "ko" ? "그려 보기" : "Try drawing", icon: PenTool, to: "/studio/new" }}
      more={[csvItem(handleExportMatrixCsv)]}
    >
      <EngineeringPageIntro
        pageId="drawing-compare"
        title={copy.title}
        description={copy.description}
        aside={(
          <section aria-label={copy.kpiAria} className="grid gap-3">
            <dl className="grid grid-cols-2 gap-3">
              {summaryFacts.map((fact) => (
                <div key={fact.label}>
                  <dd className="font-display text-2xl font-bold tracking-tight tabular-nums text-fg ">
                    {fact.value}
                  </dd>
                  <dt className="mt-1 break-keep text-xs leading-5 text-fg-3">{fact.label}</dt>
                </div>
              ))}
            </dl>
            <p className="break-keep text-xs leading-6 text-fg-3">{copy.methodologyNote}</p>
          </section>
        )}
      />

      <AtelierPageVisualHero
        {...resolveAtelierClarityHeroLocale("drawing-engine-compare", locale)}
        disclosureCount={1}
        testId="drawing-compare-visual-hero"
      >
        <div className="flex flex-wrap gap-2 pt-1">
          <button
            type="button"
            aria-pressed={overviewVideoOpen}
            onClick={() => setOverviewVideoOpen((open) => !open)}
            className={`${HERO_MEDIA_BTN_CLASS} ${overviewVideoOpen ? "border-accent bg-accent text-on-accent" : "border-line bg-card text-fg hover:border-accent"}`}
          >
            <Film size={14} aria-hidden="true" />
            <span>{`${overviewVideoTitle} (${COMPARE_VIDEO_OVERVIEW.durationLabel})`}</span>
          </button>
        </div>
        {overviewVideoOpen ? (
          <div className="rounded-xl border border-line bg-card p-2.5">
            <video controls playsInline preload="none" poster={COMPARE_VIDEO_OVERVIEW.posterSrc} src={COMPARE_VIDEO_OVERVIEW.videoSrc} aria-label={overviewVideoTitle} className="aspect-video w-full rounded-lg bg-panel object-cover">
              <track kind="captions" src={EMPTY_CAPTIONS_VTT} srcLang={locale} label={locale === "ko" ? "자막" : "Captions"} />
            </video>
          </div>
        ) : null}
      </AtelierPageVisualHero>

      <EngineeringSupportBars className="mt-6" locale={locale} value={focusTool} onSelect={toggleFocusTool} />

      <div className="mt-6 grid gap-3">
        <EngineeringFold
          id="drawing-profiles"
          titleId="drawing-profiles-heading"
          title={copy.profilesTitle}
          badge={DRAWING_TOOL_PROFILES.length}
          icon={Users}
          open={focusTool !== ""}
        >
          <p className="break-keep text-sm leading-6 text-fg-2">{copy.profilesSubtitle}</p>
          <div className="mt-5 grid gap-8 md:grid-cols-2">
            {DRAWING_TOOL_PROFILES.map((profile) => {
              const isToonStudio = profile.id === "toonstudio";
              const isFocused = focusTool === profile.id;
              const stats = countToolSupportStats(profile.id);
              return (
                <article
                  key={profile.id}
                  data-testid={`drawing-profile-${profile.id}`}
                  data-focused={isFocused ? "true" : undefined}
                  className={isFocused ? "border-l-4 border-accent pl-4" : isToonStudio ? "border-l-4 border-line-strong pl-4" : "border-l-4 border-line pl-4"}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h3 className="text-base font-bold text-fg">{profile.name}</h3>
                      <p className="mt-0.5 break-keep text-xs text-fg-3">
                        {pick(profile.engineSummary, locale)}
                      </p>
                    </div>
                    <span className="text-xs font-bold leading-6 tabular-nums text-fg-3">
                      {locale === "ko"
                        ? `지원 ${stats.supported} · 부분 ${stats.partial}${stats.plugin > 0 ? ` · 외부 ${stats.plugin}` : ""}`
                        : `Full ${stats.supported} · Partial ${stats.partial}${stats.plugin > 0 ? ` · Plugin ${stats.plugin}` : ""}`}
                    </span>
                  </div>

                  <dl className="mt-4 space-y-2.5 border-t border-line/60 pt-3.5 text-xs leading-5">
                    <div>
                      <dt className="font-bold text-fg-3">{copy.platformLabel}</dt>
                      <dd className="mt-0.5 break-keep text-fg-2">{pick(profile.platforms, locale)}</dd>
                    </div>
                    <div>
                      <dt className="font-bold text-fg-3">{copy.pricingLabel}</dt>
                      <dd className="mt-0.5 break-keep text-fg">{pick(profile.pricing, locale)}</dd>
                    </div>
                    <div>
                      <dt className="font-bold text-fg-3">{copy.strengthLabel}</dt>
                      <dd className="mt-0.5 break-keep text-fg-2">{pick(profile.standoutStrength, locale)}</dd>
                    </div>
                    <div>
                      <dt className="font-bold text-fg-3">{copy.interopLabel}</dt>
                      <dd className="mt-0.5 break-keep text-fg-2">{pick(profile.interopSummary, locale)}</dd>
                    </div>
                  </dl>
                </article>
              );
            })}
          </div>
        </EngineeringFold>

        <EngineeringFold id="drawing-matrix" titleId="drawing-matrix-heading" title={locale === "ko" ? "기능별 대조표" : "Feature matrix"} badge={totalCriteria} icon={Table2}>
          <DrawingToolComparisonMatrix locale={locale} />
        </EngineeringFold>

        <EngineeringFold id="drawing-benchmarks" titleId="drawing-benchmarks-heading" title={locale === "ko" ? "브러시 성능" : "Brush performance"} icon={Gauge}>
          <DrawingBenchmarkTelemetrySvgChart locale={locale} />
        </EngineeringFold>

        <EngineeringFold id="drawing-limits" titleId="drawing-honesty-heading" title={copy.honestyTitle} badge={TOONSTUDIO_HONEST_LIMITATIONS.length} icon={Scale}>
          <div data-testid="drawing-honest-limits-section">
            <p className="break-keep text-sm leading-6 text-fg-2">
              {copy.honestySubtitle}
            </p>

            <div className="mt-6">
              <h3 className="flex items-center gap-2 text-sm font-bold text-fg sm:text-base">
                <Award size={16} className="text-cool" aria-hidden="true" />
                <span>{copy.competitorStrengthsTitle}</span>
              </h3>
              <div className="mt-3 grid gap-3 md:grid-cols-2">
                {COMPETITOR_ADVANTAGES.map((note) => {
                  const profile = getDrawingToolProfile(note.toolId);
                  return (
                    <article
                      key={note.toolId}
                      data-testid={`drawing-peer-lead-${note.toolId}`}
                      className="py-1"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="rounded-full border border-cool/35 bg-cool/10 px-2.5 py-0.5 text-xs font-bold text-cool">
                          {profile.name}
                        </span>
                      </div>
                      <h4 className="mt-2 break-keep text-sm font-bold text-fg">
                        {pick(note.advantageTitle, locale)}
                      </h4>
                      <p className="mt-1.5 break-keep text-xs leading-6 text-fg-2">
                        {pick(note.detail, locale)}
                      </p>
                    </article>
                  );
                })}
              </div>
            </div>

            <div className="mt-8 border-t border-line/70 pt-6">
              <h3 className="flex items-center gap-2 text-sm font-bold text-fg sm:text-base">
                <Layers3 size={16} className="text-accent" aria-hidden="true" />
                <span>{copy.toonLimitsTitle}</span>
              </h3>
              <div className="mt-4 divide-y divide-line/70">
                {TOONSTUDIO_HONEST_LIMITATIONS.map((item) => (
                  <div
                    key={item.id}
                    data-testid={`drawing-honest-limit-${item.id}`}
                    className="grid gap-3 py-4 lg:grid-cols-[13.5rem_minmax(0,1fr)_minmax(0,1fr)]"
                  >
                    <div>
                      <h4 className="break-keep text-sm font-bold text-fg">{pick(item.area, locale)}</h4>
                      <ul className="mt-2 space-y-1 font-mono text-xs text-fg-3">
                        {item.repoPaths.map((repoPath) => (
                          <li key={repoPath} className="break-all">
                            {repoPath}
                          </li>
                        ))}
                      </ul>
                    </div>
                    <div>
                      <div className="flex items-center gap-1.5 text-xs font-bold text-warn">
                        <AlertCircle size={14} aria-hidden="true" />
                        <span>{copy.limitBadge}</span>
                      </div>
                      <p className="mt-1.5 break-keep text-xs leading-6 text-fg-2">
                        {pick(item.honestLimit, locale)}
                      </p>
                    </div>
                    <div>
                      <div className="flex items-center gap-1.5 text-xs font-bold text-accent">
                        <Compass size={14} aria-hidden="true" />
                        <span>{copy.edgeBadge}</span>
                      </div>
                      <p className="mt-1.5 break-keep text-xs leading-6 text-fg-2">
                        {pick(item.browserWebGpuEdge, locale)}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </EngineeringFold>

        <EngineeringFold titleId="drawing-next-heading" title={copy.nextTitle} icon={GitCompareArrows}>
          <p className="break-keep text-sm leading-6 text-fg-2">
            {copy.nextBody}
          </p>
          <nav
            aria-label={locale === "ko" ? "관련 기술 문서 이동" : "Related engineering destinations"}
            className="mt-4 flex flex-wrap gap-2"
          >
            <Link
              href="/about/compare"
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line-strong bg-panel px-4 py-2 text-xs font-bold text-fg-2 transition-colors hover:border-accent/45 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:text-sm"
            >
              <GitCompareArrows size={15} aria-hidden="true" />
              <span>{copy.nextAllCompare}</span>
            </Link>
            <Link
              href="/about/technology/architecture"
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line-strong bg-panel px-4 py-2 text-xs font-bold text-fg-2 transition-colors hover:border-accent/45 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:text-sm"
            >
              {copy.nextArch}
            </Link>
            <Link
              href="/about/technology/libraries"
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line-strong bg-panel px-4 py-2 text-xs font-bold text-fg-2 transition-colors hover:border-accent/45 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:text-sm"
            >
              {copy.nextLibs}
            </Link>
            <Link
              href="/about/technology/licenses"
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line-strong bg-panel px-4 py-2 text-xs font-bold text-fg-2 transition-colors hover:border-accent/45 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:text-sm"
            >
              {copy.nextLicenses}
            </Link>
          </nav>
        </EngineeringFold>
      </div>
    </EngineeringPageFrame>
  );
}
