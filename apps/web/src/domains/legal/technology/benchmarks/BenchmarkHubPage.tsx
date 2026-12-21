import { ArrowRight, Check, CheckCircle2, ChevronDown, Copy, Download, FileCode2, GitCompareArrows, Scale, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";

import { AboutSectionNav } from "../../AboutSectionNav";
import { AtelierBeforeAfterSplitCurtain } from "./AtelierBeforeAfterSplitCurtain";
import { ALL_BENCHMARK_DATASETS, BENCHMARK_CATEGORY_ICONS } from "./benchmark-datasets";
import { downloadBenchmarkHubCsv, parseBenchmarkRoleParam } from "./benchmark-hub-csv";
import { CREATOR_BENCHMARK_ROLES, type CreatorBenchmarkRoleId } from "./benchmark-hub-roles-data";
import { BenchmarkHubRoleExplorer } from "./BenchmarkHubRoleExplorer";
import {
  BENCHMARK_CROSS_LINKS,
  BENCHMARK_SNAPSHOT_DATE,
  pickBenchmarkText,
  summarizeToolSupport,
  type BenchmarkLocale,
} from "./benchmark-types";
import { GlobalCompetitorLandscapeSection } from "./GlobalCompetitorLandscapeSection";

import { CompetitorTrademarkDisclaimer } from "@/domains/marketing/public/competitor-trademark-disclaimer";
import { UiUxDesignComparisonSection } from "@/domains/marketing/public/ui-ux-design-comparison";
import { EcosystemBenchmarkVisualDeck } from "@/domains/showcase/public/ecosystem-benchmark-deck";
import { PageShell } from "@/shared/components/layout/PageShell";
import { PageMotionExplainerBanner } from "@/shared/components/PageMotionExplainerBanner";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { useI18n } from "@/shared/lib/i18n";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";
import { useDocumentTitle, useMetaDescription } from "@/shared/seo/use-document-title";

const COPY = {
  ko: {
    eyebrow: `GRANULAR BENCHMARK SUITE · ${BENCHMARK_SNAPSHOT_DATE}`,
    title: "세부 항목별 기술 벤치마크 5종",
    subtitle:
      "브러시 15종, 필터 15종, 실시간 협업과 가상 오피스 14종, 3D/CAD/조형 15종, AI 보조와 저작권 12종을 실제 코드 근거와 경쟁 툴의 강점까지 함께 비교했습니다.",
    docTitle: "ToonStudio 세부 항목별 기술 벤치마크 5종",
    metaDescription:
      "브러시, 필터, 실시간 협업과 가상 오피스, 3D/CAD/조형, AI 보조와 Rights BOM을 경쟁 도구와 1:1로 실측 대조한 기술 벤치마크 허브입니다.",
    copyLink: "직군 링크 복사",
    linkCopied: "링크 복사됨",
    exportCsv: "5대 영역 요약 CSV",
    statAreas: "세부 벤치마크 영역",
    statItems: "1:1 실측 대조 항목",
    statTools: "비교 대상 도구 (중복 제외)",
    statEvidence: "검증된 코드베이스 근거 파일",
    telemetryEyebrow: "CODE-GROUNDED COVERAGE TELEMETRY",
    telemetryTitle: "5대 영역 실제 코드 지원 현황",
    telemetryLegendFull: "완전 지원",
    telemetryLegendPartial: "부분·확장 중",
    telemetryLegendGap: "미지원·타사 강점",
    atelierAlt: "웹툰 기획·작화·검수 5대 공정이 이어지는 ToonStudio 아틀리에 공정 일러스트",
    atelierCaption: "실제 저장소 파일 경로와 단위 테스트로 대조한 5대 공정 벤치마크 기준선",
    suitesEyebrow: "5 DEEP-DIVE BENCHMARKS",
    suitesTitle: "영역별 1:1 벤치마크 열기",
    suitesSubtitle:
      "페이지마다 경쟁 툴 열을 골라 비교하고, 항목마다 벤치마킹 원천과 저장소 코드 경로, 정직한 한계를 펼쳐 볼 수 있습니다.",
    openDetail: "세부 벤치마크 열기",
    itemsUnit: "항목",
    toolsUnit: "개 도구",
    fullLabel: "완전 지원",
    roleMatchBadge: "직군 핵심 추천",
    charterEyebrow: "BENCHMARK HONESTY CHARTER",
    charterTitle: "임의 점수나 과장 없이 세 가지 원칙으로 기록합니다",
    charter1Title: "1. 현재 구현(Current)과 한계의 분리",
    charter1Body:
      "코드로 동작하는 항목만 Current로 적고, `.skp` 256 MiB 브라우저 가드나 경량 스컬프 한계처럼 제약을 숨기지 않습니다.",
    charter2Title: "2. 전 항목 저장소 파일 경로 검증",
    charter2Body:
      "모든 비교 행마다 실제 코드베이스 경로를 붙이며, 테스트가 해당 파일 존재 여부를 자동 검증합니다.",
    charter3Title: "3. 경쟁 도구의 강점과 생태계도 그대로 적기",
    charter3Body:
      "CSP Assets, Rebelle 유화, Photoshop Firefly, Blender DCC, Shapr3D CAD, Nomad 스컬프 등 각 도구가 앞서는 영역을 그대로 밝힙니다.",
    crossEyebrow: "CROSS-LINKS",
    crossTitle: "종합 비교표와 기술 자료 허브로 이어 보기",
  },
  en: {
    eyebrow: `GRANULAR BENCHMARK SUITE · ${BENCHMARK_SNAPSHOT_DATE}`,
    title: "5-Domain Granular Technical Benchmark Suite",
    subtitle:
      "1:1 code-grounded comparisons across 15 brushes, 15 filters, 14 collaboration/virtual-office capabilities, 15 3D/CAD/sculpt items and 12 AI assist & rights controls.",
    docTitle: "ToonStudio 5-Domain Granular Technical Benchmarks",
    metaDescription:
      "Inspect granular 1:1 benchmarks across brushes, filters, realtime collaboration, 3D/CAD/sculpt and deterministic AI assist with verified codebase evidence.",
    copyLink: "Copy role link",
    linkCopied: "Link copied",
    exportCsv: "Export 5-suite CSV",
    statAreas: "Benchmark domains",
    statItems: "1:1 verified criteria",
    statTools: "Unique tools compared",
    statEvidence: "Verified repo evidence files",
    telemetryEyebrow: "CODE-GROUNDED COVERAGE TELEMETRY",
    telemetryTitle: "Live capability coverage across all 5 domains",
    telemetryLegendFull: "Full support",
    telemetryLegendPartial: "Partial / expanding",
    telemetryLegendGap: "Limit / rival edge",
    atelierAlt: "ToonStudio atelier process illustration across planning, drawing, and production review",
    atelierCaption: "5-domain benchmark baseline grounded in verified repository paths and unit tests",
    suitesEyebrow: "5 DEEP-DIVE BENCHMARKS",
    suitesTitle: "Open each 1:1 granular benchmark",
    suitesSubtitle:
      "Filter by sub-group, toggle competitor columns and expand every row to inspect benchmark origins, repository paths and honest tradeoffs.",
    openDetail: "Open benchmark",
    itemsUnit: "items",
    toolsUnit: "tools",
    fullLabel: "Full support",
    roleMatchBadge: "Role Top Pick",
    charterEyebrow: "BENCHMARK HONESTY CHARTER",
    charterTitle: "Three strict principles — zero fabricated scores",
    charter1Title: "1. Clear Current vs. Limit boundary",
    charter1Body:
      "Only live code is marked Current, and practical browser ceilings such as the 256 MiB `.skp` guard or lite sculpt scope are stated openly.",
    charter2Title: "2. Verified repository path per row",
    charter2Body:
      "Every criterion cites real repository files verified automatically by unit tests.",
    charter3Title: "3. Candid competitor advantages",
    charter3Body:
      "Each page explicitly credits where CSP, Rebelle, Photoshop, Blender, Shapr3D, Nomad, Magma, Gather or Tooning Plus hold an edge.",
    crossEyebrow: "CROSS-LINKS",
    crossTitle: "Continue to overview matrices & technology hub",
  },
} as const;

export function BenchmarkHubPage() {
  const lang = useI18n((state) => state.lang);
  const locale: BenchmarkLocale = lang === "en" ? "en" : "ko";
  const copy = COPY[locale];
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const [selectedRoleId, setSelectedRoleId] = useState<CreatorBenchmarkRoleId>(() =>
    parseBenchmarkRoleParam(searchParams.get("role")),
  );
  const [copied, setCopied] = useState(false);

  const handleSelectRole = (nextRole: CreatorBenchmarkRoleId) => {
    setSelectedRoleId(nextRole);
    const next = new URLSearchParams(searchParams);
    if (nextRole === "all") next.delete("role");
    else next.set("role", nextRole);
    setSearchParams(next, { replace: true });
  };

  const copyRoleLink = async () => {
    await navigator.clipboard?.writeText(`${window.location.origin}${location.pathname}${location.search}`);
    setCopied(true);
  };

  useDocumentTitle(copy.docTitle);
  useMetaDescription(copy.metaDescription);

  const activeRole =
    CREATOR_BENCHMARK_ROLES.find((role) => role.id === selectedRoleId) ?? CREATOR_BENCHMARK_ROLES[0];
  const highlightedGranularSet = new Set(activeRole.granularSuiteIds);

  const totalItems = ALL_BENCHMARK_DATASETS.reduce((sum, ds) => sum + ds.rows.length, 0);
  const uniqueToolNames = new Set(ALL_BENCHMARK_DATASETS.flatMap((ds) => ds.tools.map((tool) => tool.name)));
  const uniqueEvidencePaths = new Set(
    ALL_BENCHMARK_DATASETS.flatMap((ds) => ds.rows.flatMap((row) => row.evidencePaths)),
  );
  const telemetryRows = ALL_BENCHMARK_DATASETS.map((ds) => {
    const summary = summarizeToolSupport(ds.rows, "toonstudio");
    return {
      id: ds.id,
      label: pickBenchmarkText(ds.shortLabel, locale),
      full: summary.full,
      partial: summary.partial,
      total: summary.total,
    };
  });
  const totalFullItems = telemetryRows.reduce((acc, row) => acc + row.full, 0);
  const totalPartialItems = telemetryRows.reduce((acc, row) => acc + row.partial, 0);
  const totalGapItems = Math.max(0, totalItems - totalFullItems - totalPartialItems);

  return (
    <PageShell surfaceKind="explanation">
      <AboutSectionNav />

      <header className="mt-5 rounded-4xl border border-line/75 bg-panel/80 p-6 shadow-sm sm:p-8 lg:p-10">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="inline-flex items-center gap-2 font-display text-xs font-bold tracking-[0.025em] text-accent">
            <Scale size={15} aria-hidden="true" />
            {copy.eyebrow}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="benchmark-hub-copy-link"
              onClick={() => void copyRoleLink()}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3.5 text-xs font-bold text-fg-2 transition-colors hover:border-accent/45 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
              {copied ? copy.linkCopied : copy.copyLink}
            </button>
            <button
              type="button"
              data-testid="benchmark-hub-export-csv"
              onClick={() => downloadBenchmarkHubCsv(ALL_BENCHMARK_DATASETS, locale)}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3.5 text-xs font-bold text-fg-2 transition-colors hover:border-accent/45 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <Download size={14} aria-hidden="true" />
              {copy.exportCsv}
            </button>
          </div>
        </div>
        <h1 className="mt-3 max-w-4xl break-keep text-3xl font-bold tracking-tight text-fg sm:text-4xl">
          {copy.title}
        </h1>
        <p className="mt-3 max-w-3xl break-keep text-sm leading-7 text-fg-2 sm:text-base">
          {copy.subtitle}
        </p>

        <div
          data-testid="benchmark-hub-telemetry-card"
          className="mt-7 grid gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,0.85fr)]"
        >
          <section
            aria-label={copy.telemetryTitle}
            className="flex flex-col justify-between gap-4 rounded-2xl border border-line/80 bg-card p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-display text-xs font-bold tracking-[0.1em] text-accent">
                  {copy.telemetryEyebrow}
                </p>
                <h2 className="mt-0.5 break-keep text-base font-bold text-fg">
                  {copy.telemetryTitle}
                </h2>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-xs text-fg-2">
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2.5 rounded-full bg-good" aria-hidden="true" />
                  {copy.telemetryLegendFull}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2.5 rounded-full bg-warn" aria-hidden="true" />
                  {copy.telemetryLegendPartial}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2.5 rounded-full bg-line-strong" aria-hidden="true" />
                  {copy.telemetryLegendGap}
                </span>
              </div>
            </div>

            <svg
              role="img"
              aria-label={copy.telemetryTitle}
              viewBox="0 0 460 176"
              className="w-full overflow-visible"
              focusable="false"
            >
              {telemetryRows.map((row, idx) => {
                const y = 12 + idx * 33;
                const barX = 128;
                const barW = 264;
                const total = Math.max(1, row.total);
                const fullW = (row.full / total) * barW;
                const partialW = (row.partial / total) * barW;
                return (
                  <g key={row.id}>
                    <text x="0" y={y + 13} fill="var(--color-fg-2)" fontSize="11.5" fontWeight="600">
                      {row.label}
                    </text>
                    <rect x={barX} y={y + 2} width={barW} height="14" rx="7" fill="var(--color-raised)" />
                    {fullW > 0 ? (
                      <rect x={barX} y={y + 2} width={fullW} height="14" rx="7" fill="var(--color-good)" />
                    ) : null}
                    {partialW > 0 ? (
                      <rect x={barX + fullW} y={y + 2} width={partialW} height="14" rx="4" fill="var(--color-warn)" />
                    ) : null}
                    <text x={barX + barW + 10} y={y + 13} fill="var(--color-fg)" fontSize="11.5" fontWeight="700">
                      {row.full}/{row.total}
                    </text>
                  </g>
                );
              })}
            </svg>

            <dl className="grid grid-cols-2 gap-2.5 border-t border-line/70 pt-3.5 sm:grid-cols-4">
              <div className="rounded-xl border border-line/70 bg-panel/70 px-3 py-2">
                <dt className="break-keep text-xs font-medium text-fg-3">{copy.statAreas}</dt>
                <dd className="mt-0.5 font-display text-xl font-bold tabular-nums text-fg">
                  {ALL_BENCHMARK_DATASETS.length}
                </dd>
              </div>
              <div className="rounded-xl border border-line/70 bg-panel/70 px-3 py-2">
                <dt className="break-keep text-xs font-medium text-fg-3">{copy.statItems}</dt>
                <dd className="mt-0.5 font-display text-xl font-bold tabular-nums text-fg">
                  {totalItems}
                </dd>
              </div>
              <div className="rounded-xl border border-line/70 bg-panel/70 px-3 py-2">
                <dt className="break-keep text-xs font-medium text-fg-3">{copy.statTools}</dt>
                <dd className="mt-0.5 font-display text-xl font-bold tabular-nums text-fg">
                  {uniqueToolNames.size}
                </dd>
              </div>
              <div className="rounded-xl border border-line/70 bg-panel/70 px-3 py-2">
                <dt className="break-keep text-xs font-medium text-fg-3">{copy.statEvidence}</dt>
                <dd className="mt-0.5 font-display text-xl font-bold tabular-nums text-accent">
                  {uniqueEvidencePaths.size}
                </dd>
              </div>
            </dl>

            <SurfaceTelemetryAudioHud
              testId="benchmark-hub-telemetry-hud"
              audioButtonTestId="benchmark-hub-audio-btn"
              locale={locale}
              title={locale === "en" ? "5-suite verification pulse" : "5대 영역 실측 검증 브리핑"}
              summaryBadge={`${totalFullItems}/${totalItems}`}
              segments={[
                { id: "full", label: copy.telemetryLegendFull, value: totalFullItems, tone: "good" },
                { id: "partial", label: copy.telemetryLegendPartial, value: totalPartialItems, tone: "warn" },
                { id: "gap", label: copy.telemetryLegendGap, value: totalGapItems, tone: "muted" },
              ]}
            />
          </section>

          <figure className="flex flex-col overflow-hidden rounded-2xl border border-line/80 bg-card">
            <div className="relative aspect-[16/10] w-full flex-1 overflow-hidden bg-panel">
              <img
                src="/brand/atelier-process-960.webp"
                alt={copy.atelierAlt}
                width={960}
                height={540}
                loading="eager"
                decoding="async"
                className="size-full object-cover"
              />
            </div>
            <figcaption className="flex items-center justify-between gap-2 border-t border-line/75 bg-panel/70 px-4 py-3 text-xs leading-5 text-fg-2">
              <span className="break-keep">{copy.atelierCaption}</span>
              <span className="shrink-0 rounded-full border border-line bg-card px-2.5 py-0.5 font-mono text-xs font-semibold tabular-nums text-accent">
                {BENCHMARK_SNAPSHOT_DATE}
              </span>
            </figcaption>
          </figure>
        </div>
      </header>

      <PageMotionExplainerBanner
        id="benchmarks-motion-guide"
        locale={locale}
        domain="market"
        className="mt-8 sm:mt-10"
        heading={
          locale === "en"
            ? "Inspect 5 granular tool benchmarks with real codebase paths"
            : "5대 영역 1:1 벤치마크와 실제 코드 근거를 3단계로 확인하세요"
        }
        summary={
          locale === "en"
            ? "Compare brushes, filters, realtime collaboration, 3D staging, and AI assist side by side—including candid limits and competitor strengths."
            : "브러시·필터·협업·3D·AI 보조 항목마다 비교 도구를 직접 고르고, 실제 저장소 파일 경로와 정직한 한계까지 펼쳐 확인할 수 있습니다."
        }
        steps={
          locale === "en"
            ? [
                { id: "pick-domain", label: "Pick 1 of 5 suites", detail: "Choose brushes, filters, collaboration, 3D/CAD, or AI assist.", previewTimeSec: 0 },
                { id: "toggle-tools", label: "Toggle tool columns", detail: "Filter sub-groups and compare specific tools side by side.", previewTimeSec: 1.4 },
                { id: "verify-code", label: "Verify repo paths", detail: "Expand any row to inspect unit-tested codebase evidence and limits.", previewTimeSec: 2.8 },
              ]
            : [
                { id: "pick-domain", label: "5대 영역 선택", detail: "브러시·필터·실시간 협업·3D 배경·AI 보조 중 궁금한 분야를 고릅니다.", previewTimeSec: 0 },
                { id: "toggle-tools", label: "비교 툴 열 필터", detail: "원하는 비교 도구 열만 켜고 끄며 현재 지원 수준을 대조합니다.", previewTimeSec: 1.4 },
                { id: "verify-code", label: "저장소 코드 근거", detail: "행마다 자동 검증되는 코드 경로와 정직한 제약을 직접 확인합니다.", previewTimeSec: 2.8 },
              ]
        }
        cta={{
          label: locale === "en" ? "Explore 5 benchmark suites" : "영역별 1:1 벤치마크 보기",
          href: "#benchmark-suites-heading",
        }}
        videoSrc="/brand/page-guides/benchmarks-verify.mp4"
        posterSrc="/brand/atelier-editorial/pose-studio-character-card.webp"
        posterAlt={
          locale === "en"
            ? "4-second guide showing how to navigate 5 code-grounded benchmark suites"
            : "5대 기술 벤치마크 비교와 코드 근거 검증 흐름을 보여 주는 4초 안내 영상"
        }
      />

      <BenchmarkHubRoleExplorer
        locale={locale}
        granularSuiteCount={ALL_BENCHMARK_DATASETS.length}
        selectedRoleId={selectedRoleId}
        onSelectRole={handleSelectRole}
      />

      <EcosystemBenchmarkVisualDeck locale={locale} className="mt-10 sm:mt-12" />
      <AtelierBeforeAfterSplitCurtain locale={locale} className="mt-10 sm:mt-12" />
      <UiUxDesignComparisonSection locale={locale} className="mt-10 sm:mt-12" />

      <section className="mt-10 sm:mt-12" aria-labelledby="benchmark-suites-heading">
        <p className="font-display text-xs font-bold tracking-[0.025em] text-accent">
          {copy.suitesEyebrow}
        </p>
        <h2 id="benchmark-suites-heading" className="mt-1 break-keep text-2xl font-bold text-fg sm:text-3xl">
          {copy.suitesTitle}
        </h2>
        <p className="mt-2 max-w-3xl break-keep text-sm leading-6 text-fg-2">
          {copy.suitesSubtitle}
        </p>

        <ul className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {ALL_BENCHMARK_DATASETS.map((dataset) => {
            const Icon = BENCHMARK_CATEGORY_ICONS[dataset.id];
            const toonSummary = summarizeToolSupport(dataset.rows, "toonstudio");
            const coveragePct = toonSummary.total > 0
              ? Math.round((toonSummary.full / toonSummary.total) * 100)
              : 0;
            const competitors = dataset.tools.filter((tool) => tool.id !== "toonstudio");
            const domainAccent = dataset.id === "brushes"
              ? "draw"
              : dataset.id === "3d-studio"
                ? "3d"
                : dataset.id === "collab-office"
                  ? "collab"
                  : dataset.id === "ai-assist"
                    ? "character"
                    : "market";

            const isRoleHighlighted = selectedRoleId !== "all" && highlightedGranularSet.has(dataset.id);
            const isRoleDimmed = selectedRoleId !== "all" && !isRoleHighlighted;

            return (
              <li key={dataset.id} className="flex">
                <article
                  data-testid={`benchmark-hub-card-${dataset.id}`}
                  data-role-highlighted={isRoleHighlighted ? "true" : "false"}
                  data-spectrum-domain={domainAccent}
                  className={cn(
                    "spectrum-gallery-frame flex w-full flex-col gap-4 rounded-3xl border bg-card p-5 transition-[border-color,box-shadow,transform,opacity] duration-200 hover:-translate-y-0.5 sm:p-6 motion-reduce:transition-none",
                    isRoleHighlighted
                      ? "border-accent ring-1 ring-accent/40"
                      : "border-line/80 hover:border-line-strong",
                    isRoleDimmed && "opacity-60",
                  )}
                >
                  <div className="flex items-start justify-between gap-3">
                    <span className="grid size-11 shrink-0 place-items-center rounded-2xl border border-accent/35 bg-accent-soft text-accent">
                      <Icon size={20} aria-hidden="true" />
                    </span>
                    <div className="flex flex-wrap justify-end gap-1.5 text-xs font-bold tabular-nums">
                      {isRoleHighlighted ? (
                        <span className="rounded-full border border-accent bg-accent-soft px-2.5 py-0.5 text-accent">
                          {copy.roleMatchBadge}
                        </span>
                      ) : null}
                      <span className="rounded-full border border-line bg-panel px-2.5 py-0.5 text-fg-2">
                        {dataset.rows.length} {copy.itemsUnit}
                      </span>
                      <span className="rounded-full border border-line bg-panel px-2.5 py-0.5 text-fg-2">
                        {dataset.tools.length} {copy.toolsUnit}
                      </span>
                    </div>
                  </div>

                  <div>
                    <h3 className="break-keep text-lg font-bold tracking-tight text-fg">
                      {pickBenchmarkText(dataset.title, locale)}
                    </h3>
                    <p className="mt-2 break-keep text-sm leading-6 text-fg-2">
                      {pickBenchmarkText(dataset.subtitle, locale)}
                    </p>
                  </div>

                  <div className="space-y-1.5 rounded-2xl border border-line/70 bg-panel/75 p-3">
                    <div className="flex items-center justify-between gap-2 text-xs font-bold tabular-nums">
                      <span className="inline-flex items-center gap-1.5 text-good">
                        <CheckCircle2 size={14} aria-hidden="true" />
                        {copy.fullLabel} {toonSummary.full}/{toonSummary.total}
                      </span>
                      <span className="text-fg-2">{coveragePct}%</span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-raised" aria-hidden="true">
                      <span className="block h-full rounded-full bg-good" style={{ width: `${coveragePct}%` }} />
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {competitors.map((tool) => (
                      <span
                        key={tool.id}
                        className="rounded-full border border-line/75 bg-panel/75 px-2.5 py-0.5 text-xs font-semibold text-fg-3"
                      >
                        {tool.shortName}
                      </span>
                    ))}
                  </div>

                  <div className="mt-auto flex items-center justify-end gap-3 border-t border-line/60 pt-3.5">
                    <Link
                      href={dataset.path}
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-accent px-4 text-xs font-bold text-on-accent transition-colors hover:bg-accent-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    >
                      {copy.openDetail}
                      <ArrowRight size={14} aria-hidden="true" />
                    </Link>
                  </div>
                </article>
              </li>
            );
          })}
        </ul>
      </section>

      <GlobalCompetitorLandscapeSection locale={locale} className="mt-10 sm:mt-12" />

      <section className="mt-10 sm:mt-12" aria-labelledby="benchmark-charter-heading">
        <details className="group rounded-3xl border border-line/80 bg-panel/80 p-5 sm:p-6">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-4 [&::-webkit-details-marker]:hidden">
            <div className="space-y-1">
              <p className="font-display text-xs font-bold tracking-[0.025em] text-accent">
                {copy.charterEyebrow}
              </p>
              <h2 id="benchmark-charter-heading" className="break-keep text-lg font-bold text-fg sm:text-xl">
                {copy.charterTitle}
              </h2>
            </div>
            <ChevronDown
              size={18}
              className="shrink-0 text-fg-3 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
              aria-hidden="true"
            />
          </summary>
          <div className="mt-5 grid gap-4 border-t border-line/70 pt-5 md:grid-cols-3">
            <article className="rounded-2xl border border-line/75 bg-card p-5">
              <ShieldCheck size={20} className="text-accent" aria-hidden="true" />
              <h3 className="mt-3 break-keep text-base font-bold text-fg">{copy.charter1Title}</h3>
              <p className="mt-1.5 break-keep text-xs leading-6 text-fg-2">{copy.charter1Body}</p>
            </article>
            <article className="rounded-2xl border border-line/75 bg-card p-5">
              <FileCode2 size={20} className="text-accent" aria-hidden="true" />
              <h3 className="mt-3 break-keep text-base font-bold text-fg">{copy.charter2Title}</h3>
              <p className="mt-1.5 break-keep text-xs leading-6 text-fg-2">{copy.charter2Body}</p>
            </article>
            <article className="rounded-2xl border border-line/75 bg-card p-5">
              <Scale size={20} className="text-accent" aria-hidden="true" />
              <h3 className="mt-3 break-keep text-base font-bold text-fg">{copy.charter3Title}</h3>
              <p className="mt-1.5 break-keep text-xs leading-6 text-fg-2">{copy.charter3Body}</p>
            </article>
          </div>
        </details>
      </section>

      <CompetitorTrademarkDisclaimer locale={locale} snapshotDate={BENCHMARK_SNAPSHOT_DATE} className="mt-10" />

      <section
        className="mt-12 rounded-4xl border border-line/75 bg-panel/75 p-6 sm:p-8"
        aria-labelledby="benchmark-cross-heading"
      >
        <p className="font-display text-xs font-bold tracking-[0.025em] text-accent">
          {copy.crossEyebrow}
        </p>
        <h2 id="benchmark-cross-heading" className="mt-1 break-keep text-xl font-bold text-fg sm:text-2xl">
          {copy.crossTitle}
        </h2>
        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {BENCHMARK_CROSS_LINKS.map((link) => (
            <Link
              key={link.id}
              href={link.path}
              data-testid={`benchmark-cross-link-${link.id}`}
              className="group flex min-h-11 flex-col justify-between gap-2 rounded-2xl border border-line/70 bg-card/80 p-4 transition-colors hover:border-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <div>
                <span className="inline-flex items-center gap-1 rounded-full border border-line bg-panel px-2 py-0.5 text-xs font-bold text-fg-3">
                  <GitCompareArrows size={11} aria-hidden="true" />
                  {pickBenchmarkText(link.badge, locale)}
                </span>
                <p className="mt-2 break-keep text-sm font-bold text-fg group-hover:text-accent">
                  {pickBenchmarkText(link.label, locale)}
                </p>
                <p className="mt-1 break-keep text-xs leading-5 text-fg-3">
                  {pickBenchmarkText(link.description, locale)}
                </p>
              </div>
              <span className="inline-flex items-center gap-1 text-xs font-bold text-accent">
                <ArrowRight size={13} className="transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
              </span>
            </Link>
          ))}
        </div>
      </section>
    </PageShell>
  );
}
