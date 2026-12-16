/**
 * [자료 안내] 경쟁사 비교 페이지 중 제품 청중 대표본(/compare/studio)이다. 투자 청중 대표는 /about/compare, 기술 청중 대표는 /about/technology/drawing-compare이며, 나머지 비교 표면은 허브에서만 링크한다. 비교 수치는 단일 출처 데이터를 따른다.
 */

import {
  ArrowRight, CheckCircle2, Contrast, Cpu, Download, ExternalLink, Link2, RefreshCw, ShieldCheck,
} from "lucide-react";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";

import {
  BenchmarkDeviceSpriteCard,
  BenchmarkHeroVisualStage,
  BenchmarkToolScoreMatrix,
  type BenchmarkSpectrumDomain,
} from "./BenchmarkHeroVisualStage";
import { BenchmarkVisualMatrixSection } from "./BenchmarkVisualMatrixSection";
import {
  BENCHMARK_AXES, BENCHMARK_DEVICE_CARDS, BENCHMARK_PERSONAS, BENCHMARK_STATUS_COVERAGE_SCORE,
  BENCHMARK_STATUS_META, BENCHMARK_TOOLS, computeToolAverageCoverageIndex,
  getBenchmarkPersona, getBenchmarkTool,
  type BenchmarkAxisId, type BenchmarkPersonaId, type BenchmarkStatus, type BenchmarkToolId, type BilingualText,
} from "./competitor-benchmark-data";
import { DeepDomainCompareTabsSection } from "./DeepDomainCompareTabsSection";
import { EcosystemBenchmarkVisualDeck } from "./EcosystemBenchmarkVisualDeck";
import { probeBrowserNextGenWebApis, type NextGenWebApiProbeReport } from "./modern-tech-showcase-data";
import {
  installSpeculationRulesOnce, readMotionAndContrastPreferences, startSafeViewTransition,
} from "./web-platform-enhancer";
import { BENCHMARK_PAGE_COPY } from "./showcase-ui-copy";
import {
  buildStudioBenchmarkMatrixCsv, downloadStudioBenchmarkCsv,
  parseStudioBenchmarkAxisParam, parseStudioBenchmarkPersonaParam,
} from "./studio-benchmark-csv";
import { StudioBrushFilterMatrixSection } from "./StudioBrushFilterMatrixSection";
import { StudioMarketUpdateBriefSection } from "./StudioMarketUpdateBriefSection";
import { StudioNextGenInnovationsStrip } from "./StudioGenInnovationsStrip";

import { UiUxDesignComparisonSection } from "@/domains/marketing/public/ui-ux-design-comparison";
import { Container } from "@/shared/components/section";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useI18n } from "@/shared/lib/i18n";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

import "./showcase-modern-motion.css";

const LazyAiCollabApprovalCompareStage = lazyRetry(
  () => import("@/shared/components/collaboration/AiCollabApprovalCompareStage").then((m) => ({ default: m.AiCollabApprovalCompareStage })),
  "AiCollabApprovalCompareStage",
);

const BENCHMARK_TOOL_DOMAINS: Readonly<Record<BenchmarkToolId, BenchmarkSpectrumDomain>> = {
  toonstudio: "draw", csp: "3d", procreate: "character", photoshop: "3d",
  rebelle7: "market", blender: "collab", ibispaint: "character",
};

function pick(text: BilingualText, locale: "ko" | "en"): string {
  return locale === "ko" ? text.ko : text.en;
}

const STATUS_SYMBOLS: Record<BenchmarkStatus, string> = {
  current: "●", partial: "◐", target: "◎", "native-strength": "★", limited: "△", none: "—",
};

function renderStatusSymbol(status: BenchmarkStatus): string {
  return STATUS_SYMBOLS[status];
}

export function StudioCompetitorBenchmarkPage() {
  const lang = useI18n((state) => state.lang);
  const locale: "ko" | "en" = lang === "en" ? "en" : "ko";
  const copy = BENCHMARK_PAGE_COPY[locale];
  const [searchParams, setSearchParams] = useSearchParams();

  const [selectedPersona, setSelectedPersona] = useState<BenchmarkPersonaId>(
    () => parseStudioBenchmarkPersonaParam(searchParams.get("persona")),
  );
  const [selectedAxisId, setSelectedAxisId] = useState<BenchmarkAxisId>(
    () => parseStudioBenchmarkAxisParam(searchParams.get("axis")),
  );
  const [copiedMatrixLink, setCopiedMatrixLink] = useState(false);
  const [highContrast, setHighContrast] = useState<boolean>(
    () => readMotionAndContrastPreferences().forcedColors,
  );
  const [probeCount, setProbeCount] = useState(1);
  const [probe, setProbe] = useState<NextGenWebApiProbeReport>(() => probeBrowserNextGenWebApis());

  useEffect(() => {
    installSpeculationRulesOnce();
  }, []);

  const syncUrlParams = (personaId: BenchmarkPersonaId, axisId: BenchmarkAxisId) => {
    const next = new URLSearchParams(searchParams);
    if (personaId === "all") {
      next.delete("persona");
    } else {
      next.set("persona", personaId);
    }
    if (axisId === "install-device") {
      next.delete("axis");
    } else {
      next.set("axis", axisId);
    }
    setSearchParams(next, { replace: true });
  };

  const activePersona = getBenchmarkPersona(selectedPersona);
  const visibleAxes = activePersona
    ? BENCHMARK_AXES.filter((axis) => activePersona.priorityAxes.includes(axis.id))
    : BENCHMARK_AXES;
  const activeAxis =
    visibleAxes.find((axis) => axis.id === selectedAxisId) ?? visibleAxes[0] ?? BENCHMARK_AXES[0]!;

  const handleSelectPersona = (personaId: BenchmarkPersonaId) => {
    const nextPersona = getBenchmarkPersona(personaId);
    const nextAxisId =
      nextPersona && nextPersona.priorityAxes.length > 0
        ? nextPersona.priorityAxes[0]!
        : selectedAxisId;
    startSafeViewTransition(() => {
      setSelectedPersona(personaId);
      if (nextPersona && nextPersona.priorityAxes.length > 0) {
        setSelectedAxisId(nextAxisId);
      }
    });
    syncUrlParams(personaId, nextAxisId);
  };

  const handleSelectAxis = (axisId: BenchmarkAxisId) => {
    startSafeViewTransition(() => {
      setSelectedAxisId(axisId);
    });
    syncUrlParams(selectedPersona, axisId);
  };

  const handleCopyMatrixLink = async () => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams();
    if (selectedPersona !== "all") params.set("persona", selectedPersona);
    if (activeAxis.id !== "install-device") params.set("axis", activeAxis.id);
    const query = params.toString();
    const shareUrl = `${window.location.origin}${window.location.pathname}${query ? `?${query}` : ""}`;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        setCopiedMatrixLink(true);
      }
    } catch {
      setCopiedMatrixLink(false);
    }
  };

  const handleExportCsv = () => {
    const csv = buildStudioBenchmarkMatrixCsv(visibleAxes, BENCHMARK_TOOLS, locale);
    downloadStudioBenchmarkCsv(`toonstudio-benchmark-matrix-${locale}.csv`, csv);
  };

  const handleRefreshProbe = () => {
    setProbe(probeBrowserNextGenWebApis());
    setProbeCount((count) => count + 1);
  };

  const tierLabel =
    probe.readinessTier === "nextgen-ready"
      ? copy.probeTierNextgen
      : probe.readinessTier === "progressive"
        ? copy.probeTierProgressive
        : copy.probeTierBaseline;

  const copyMatrixLinkLabel =
    locale === "en"
      ? copiedMatrixLink
        ? "Link copied"
        : "Copy matrix link"
      : copiedMatrixLink
        ? "주소 복사됨"
        : "비교 주소 복사";
  const exportCsvLabel = locale === "en" ? "Export 7x9 CSV" : "7종×9축 CSV";

  const STATUS_LEGEND_ORDER: readonly BenchmarkStatus[] = [
    "current", "native-strength", "partial", "limited", "target", "none",
  ];
  const toolTelemetryRows = BENCHMARK_TOOLS.map((tool) => {
    const counts: Record<BenchmarkStatus, number> = {
      current: 0, "native-strength": 0, partial: 0, limited: 0, target: 0, none: 0,
    };
    for (const axis of visibleAxes) counts[axis.cells[tool.id].status] += 1;
    return {
      id: tool.id,
      name: tool.name,
      coverageIndex: computeToolAverageCoverageIndex(tool.id, visibleAxes),
      strongCount: counts.current + counts["native-strength"],
      partialCount: counts.partial + counts.target + counts.limited,
      counts,
      total: visibleAxes.length,
    };
  });

  return (
    <Container size="wide" className="py-7 sm:py-10 lg:py-12">
      <div
        data-testid="studio-benchmark-page"
        data-showcase-high-contrast={highContrast ? "true" : "false"}
        className="ts-showcase-root space-y-10 [word-break:keep-all] tabular-nums sm:space-y-12"
      >
        {/* 1. 비주얼 엠블럼 히어로 */}
        <header className="ts-showcase-hero rounded-3xl p-6 sm:p-8 lg:p-10">
          <div className="grid items-center gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.95fr)]">
            <div className="min-w-0">
              <h1 className="text-2xl font-bold tracking-[-0.03em] text-fg sm:text-4xl">
                {copy.title}
              </h1>
              <p className="mt-3 max-w-3xl text-sm leading-6 text-fg-2 sm:text-base">
                {copy.subtitle}
              </p>
              <div className="mt-6 flex flex-wrap items-center gap-2.5">
                <Link href="/studio/new" className={buttonClass({ size: "md", className: "min-h-11" })}>
                  {copy.startStudio}
                  <ArrowRight size={15} aria-hidden="true" />
                </Link>
                <Link
                  href="/tech"
                  className={buttonClass({ variant: "outline", size: "md", className: "min-h-11" })}
                >
                  <Cpu size={15} aria-hidden="true" />
                  {copy.openTechLab}
                </Link>
                <button
                  type="button"
                  data-testid="benchmark-high-contrast-toggle"
                  aria-pressed={highContrast}
                  onClick={() => setHighContrast((prev) => !prev)}
                  className={buttonClass({ variant: "outline", size: "md", className: "min-h-11" })}
                >
                  <Contrast size={15} aria-hidden="true" />
                  {highContrast ? copy.highContrastOn : copy.highContrastOff}
                </button>
                <button
                  type="button"
                  data-testid="studio-benchmark-copy-link"
                  onClick={() => {
                    void handleCopyMatrixLink();
                  }}
                  className={buttonClass({ variant: "outline", size: "md", className: "min-h-11" })}
                >
                  <Link2 size={15} aria-hidden="true" />
                  {copyMatrixLinkLabel}
                </button>
                <button
                  type="button"
                  data-testid="studio-benchmark-export-csv"
                  onClick={handleExportCsv}
                  className={buttonClass({ variant: "outline", size: "md", className: "min-h-11" })}
                >
                  <Download size={15} aria-hidden="true" />
                  {exportCsvLabel}
                </button>
              </div>
            </div>
            <BenchmarkHeroVisualStage locale={locale} axes={BENCHMARK_AXES} activeAxisId={activeAxis.id} />
          </div>

          <div
            data-testid="studio-benchmark-telemetry-card"
            className="mt-8 grid gap-4 border-t border-line pt-6"
          >
            <section
              data-testid="benchmark-top-coverage-chart"
              aria-label={locale === "ko" ? "9대 축 도구별 지원 분포" : "9-axis capability distribution across tools"}
              className="flex flex-col justify-between gap-4 rounded-2xl border border-line bg-card p-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="mt-0.5 text-sm font-bold text-fg sm:text-base">
                    {locale === "ko"
                      ? `7종 도구 × ${visibleAxes.length}개 핵심 축 공개 스펙 커버리지 지수`
                      : `7 tools × ${visibleAxes.length} core axes public-spec coverage index`}
                  </h2>
                </div>
                <span className="rounded-full border border-line bg-raised px-2.5 py-1 text-xs font-semibold text-fg-2">
                  {locale === "ko" ? "공식 스펙 지원 폭 지수 (0–100 · 실측 FPS 아님)" : "Verified spec breadth index (0–100 · not FPS)"}
                </span>
              </div>

              <ul
                data-testid="benchmark-top-status-legend"
                className="flex flex-wrap items-center gap-2 text-xs text-fg-2"
              >
                {STATUS_LEGEND_ORDER.map((status) => {
                  const meta = BENCHMARK_STATUS_META[status];
                  return (
                    <li key={status} className={cn("ts-status-pill", meta.toneClass)}>
                      <span aria-hidden="true">{renderStatusSymbol(status)}</span>
                      <span>{pick(meta.label, locale)}</span>
                      <span className="font-mono font-bold tabular-nums">{BENCHMARK_STATUS_COVERAGE_SCORE[status]}</span>
                    </li>
                  );
                })}
              </ul>

              <div className="space-y-2" role="list" aria-label={locale === "ko" ? "도구별 커버리지 지수 비교" : "Side-by-side tool coverage index"}>
                {toolTelemetryRows.map((row) => {
                  const isOwn = row.id === "toonstudio";
                  return (
                    <div
                      key={row.id}
                      role="listitem"
                      data-testid={`benchmark-coverage-row-${row.id}`}
                      data-coverage-index={row.coverageIndex}
                      className={cn(
                        "grid grid-cols-1 items-center gap-2 rounded-xl border px-3 py-2 sm:grid-cols-[9.5rem_minmax(0,1fr)_7.5rem]",
                        isOwn ? "border-accent/60 bg-raised/70" : "border-line/70 bg-panel/60",
                      )}
                    >
                      <span className={cn("truncate text-xs font-bold", isOwn ? "text-accent" : "text-fg")}>{row.name}</span>
                      <div className="flex items-center gap-2">
                        <div className="h-3 flex-1 overflow-hidden rounded-full bg-raised" aria-hidden="true">
                          <div
                            className={cn("h-full rounded-full", isOwn ? "bg-accent" : "bg-good")}
                            style={{ width: `${row.coverageIndex}%` }}
                          />
                        </div>
                      </div>
                      <div className="flex items-center justify-between gap-2 font-mono text-xs font-bold tabular-nums sm:justify-end">
                        <span className={isOwn ? "text-accent" : "text-fg"}>{row.coverageIndex}/100</span>
                        <span className="text-fg-3">({row.strongCount}/{row.total})</span>
                      </div>
                    </div>
                  );
                })}
              </div>

              <dl className="grid grid-cols-2 gap-2.5 border-t border-line/70 pt-3 sm:grid-cols-4">
                <div className="rounded-xl border border-line/70 bg-panel/75 px-3 py-2">
                  <dt className="text-xs text-fg-3">{copy.kpiTools}</dt>
                  <dd className="mt-0.5 font-display text-xl font-bold tabular-nums text-fg">{BENCHMARK_TOOLS.length}</dd>
                </div>
                <div className="rounded-xl border border-line/70 bg-panel/75 px-3 py-2">
                  <dt className="text-xs text-fg-3">{copy.kpiAxes}</dt>
                  <dd className="mt-0.5 font-display text-xl font-bold tabular-nums text-fg">{BENCHMARK_AXES.length}</dd>
                </div>
                <div className="rounded-xl border border-line/70 bg-panel/75 px-3 py-2">
                  <dt className="text-xs text-fg-3">{copy.kpiPersonas}</dt>
                  <dd className="mt-0.5 font-display text-xl font-bold tabular-nums text-fg">{BENCHMARK_PERSONAS.length}</dd>
                </div>
                <div className="rounded-xl border border-line/70 bg-panel/75 px-3 py-2">
                  <dt className="text-xs text-fg-3">{copy.kpiBeta}</dt>
                  <dd className="mt-0.5 font-display text-xl font-bold tabular-nums text-good">
                    {locale === "ko" ? "₩0" : "$0"}
                  </dd>
                </div>
              </dl>
            </section>

          </div>

          <div className="mt-4 flex items-start gap-2.5 rounded-2xl border border-line bg-card/75 px-4 py-3 text-xs leading-5 text-fg-2">
            <ShieldCheck size={16} className="mt-0.5 shrink-0 text-good" aria-hidden="true" />
            <div>
              <strong className="font-semibold text-fg">{copy.honestyTitle} — </strong>
              <span>{copy.honestyBody}</span>
            </div>
          </div>
        </header>

        <Suspense fallback={null}>
          <LazyAiCollabApprovalCompareStage id="ai-collab-compare" />
        </Suspense>

        {/* 2. 내 작업 스타일(페르소나) 필터 + 9대 핵심 축 비교 — 첫 화면 핵심 행동 */}
        <section
          data-testid="benchmark-persona-filters"
          aria-labelledby="benchmark-persona-heading"
          className="ts-showcase-reveal space-y-4"
        >
          <h2 id="benchmark-persona-heading" className="text-xl font-bold text-fg sm:text-2xl">
            {copy.personaHeading}
          </h2>

          <div className="flex flex-wrap gap-2" role="group" aria-label={copy.personaHeading}>
            <button
              type="button"
              data-testid="benchmark-persona-all"
              aria-pressed={selectedPersona === "all"}
              onClick={() => handleSelectPersona("all")}
              className={cn(
                "min-h-11 rounded-full border px-4 py-2 text-xs font-bold transition-colors sm:text-sm",
                selectedPersona === "all"
                  ? "border-accent bg-accent text-on-accent"
                  : "border-line bg-card text-fg-2 hover:border-line-strong hover:text-fg",
              )}
            >
              {copy.personaAll}
            </button>
            {BENCHMARK_PERSONAS.map((persona) => (
              <button
                key={persona.id}
                type="button"
                data-testid={`benchmark-persona-${persona.id}`}
                aria-pressed={selectedPersona === persona.id}
                onClick={() => handleSelectPersona(persona.id)}
                className={cn(
                  "min-h-11 rounded-full border px-4 py-2 text-xs font-bold transition-colors sm:text-sm",
                  selectedPersona === persona.id
                    ? "border-accent bg-accent text-on-accent"
                    : "border-line bg-card text-fg-2 hover:border-line-strong hover:text-fg",
                )}
              >
                {pick(persona.label, locale)}
              </button>
            ))}
          </div>

          {activePersona ? (
            <article
              data-testid={`benchmark-persona-spotlight-${activePersona.id}`}
              data-vt-stage="bench-persona"
              className="ts-showcase-stage rounded-3xl border border-accent/50 bg-panel p-5 sm:p-6"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="text-lg font-bold text-fg">{pick(activePersona.label, locale)}</h3>
                  <p className="mt-1 text-sm text-fg-2">{pick(activePersona.tagline, locale)}</p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-semibold text-fg-3">{copy.personaRecommended}:</span>
                  {activePersona.recommendedStack.map((toolId) => (
                    <span
                      key={toolId}
                      className={cn("ts-status-pill", toolId === "toonstudio" ? "ts-status-good" : "ts-status-neutral")}
                    >
                      {getBenchmarkTool(toolId).name}
                    </span>
                  ))}
                </div>
              </div>
              <div className="mt-4 grid gap-4 border-t border-line/60 pt-4 md:grid-cols-2">
                <div>
                  <p className="text-xs font-bold text-good">{copy.personaWhy}</p>
                  <p className="mt-1 text-sm leading-6 text-fg-2">{pick(activePersona.whyFit, locale)}</p>
                </div>
                <div>
                  <p className="text-xs font-bold text-warn">{copy.personaTradeoff}</p>
                  <p className="mt-1 text-sm leading-6 text-fg-2">{pick(activePersona.candidTradeoff, locale)}</p>
                </div>
              </div>
            </article>
          ) : null}
        </section>

        <section
          data-testid="benchmark-matrix"
          aria-labelledby="benchmark-matrix-heading"
          className="ts-showcase-reveal space-y-4"
        >
          <h2 id="benchmark-matrix-heading" className="text-xl font-bold text-fg sm:text-2xl">
            {copy.matrixHeading}
          </h2>
          <p className="max-w-3xl text-sm leading-6 text-fg-2">{copy.matrixSubtitle}</p>

          <div role="tablist" aria-label={copy.matrixHeading} className="flex flex-wrap gap-2">
            {visibleAxes.map((axis) => {
              const isSelected = axis.id === activeAxis.id;
              return (
                <button
                  key={axis.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  data-testid={`benchmark-axis-tab-${axis.id}`}
                  onClick={() => handleSelectAxis(axis.id)}
                  className={cn(
                    "min-h-11 rounded-2xl border px-3.5 py-2 text-xs font-bold transition-colors sm:text-sm",
                    isSelected
                      ? "border-accent bg-accent-soft text-accent"
                      : "border-line bg-card text-fg-2 hover:border-line-strong hover:text-fg",
                  )}
                >
                  {axis.order}. {pick(axis.shortLabel, locale)}
                </button>
              );
            })}
          </div>

          <div
            role="tabpanel"
            data-testid={`benchmark-axis-panel-${activeAxis.id}`}
            data-vt-stage="bench-matrix"
            className="ts-showcase-stage rounded-3xl border border-line bg-panel p-5 sm:p-6"
          >
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line/70 pb-4">
              <div>
                <h3 className="text-lg font-bold text-fg">{pick(activeAxis.title, locale)}</h3>
                <p className="mt-1 text-sm leading-6 text-fg-2">{pick(activeAxis.summary, locale)}</p>
              </div>
              <details className="rounded-xl border border-line/60 bg-card/60 px-3 py-1 text-xs text-fg-3">
                <summary className="cursor-pointer font-semibold text-fg-2 [word-break:keep-all]">{copy.matrixEvidenceLabel}</summary>
                <p className="mt-1 font-mono leading-relaxed">{activeAxis.evidencePaths.join(" · ")}</p>
              </details>
            </div>

            <div className="mt-5 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
              {BENCHMARK_TOOLS.map((tool) => {
                const cell = activeAxis.cells[tool.id];
                const meta = BENCHMARK_STATUS_META[cell.status];
                const domain = BENCHMARK_TOOL_DOMAINS[tool.id];
                return (
                  <article
                    key={tool.id}
                    data-testid={`benchmark-tool-cell-${tool.id}`}
                    data-spectrum-domain={domain}
                    className={cn(
                      "atelier-chromatic-card flex flex-col justify-between rounded-2xl p-4",
                      tool.id === "toonstudio" && "ring-1 ring-[var(--spectrum-domain-pigment,var(--color-accent))]",
                    )}
                  >
                    <div>
                      <span
                        aria-hidden="true"
                        className="mb-3 block h-1 w-full rounded-full bg-[var(--spectrum-domain-pigment,var(--color-accent))]"
                      />
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h4 className="text-sm font-bold text-fg">{tool.name}</h4>
                          <p className="truncate text-xs text-fg-3">{pick(tool.category, locale)}</p>
                        </div>
                        <span className={cn("ts-status-pill shrink-0 whitespace-nowrap", meta.toneClass)}>
                          <span aria-hidden="true">{renderStatusSymbol(cell.status)}</span>
                          {pick(meta.label, locale)}
                        </span>
                      </div>
                      <BenchmarkToolScoreMatrix status={cell.status} locale={locale} />
                      <p className="mt-2.5 text-sm font-semibold text-fg [word-break:keep-all]">{pick(cell.badge, locale)}</p>
                      <p className="mt-1 line-clamp-2 text-xs leading-5 text-fg-2 [word-break:keep-all]" title={pick(cell.note, locale)}>
                        {pick(cell.note, locale)}
                      </p>
                    </div>
                    <dl className="mt-3 space-y-1 border-t border-line/60 pt-2.5 text-xs text-fg-3">
                      <div className="truncate">
                        <dt className="inline font-semibold text-fg-2">{copy.toolBilling}: </dt>
                        <dd className="inline">{pick(tool.officialBilling, locale)}</dd>
                      </div>
                      <div className="truncate">
                        <dt className="inline font-semibold text-fg-2">{copy.toolInterop}: </dt>
                        <dd className="inline">{pick(tool.interopPath, locale)}</dd>
                      </div>
                    </dl>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        {/* 3. 심화 비교 모음 — 필요할 때만 펼쳐서 보는 점진적 공개 */}
        <details className="group rounded-3xl border border-line bg-panel/70 p-4 sm:p-5">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-sm font-bold text-fg [&::-webkit-details-marker]:hidden sm:text-base">
            <span>
              {locale === "ko"
                ? "7×9 시각 히트맵 · 1:1 맞대결 · 툴 체인 전환 비교 펼쳐 보기"
                : "Expand 7×9 visual heatmap, head-to-head & toolchain switch"}
            </span>
            <span className="rounded-full border border-line bg-card px-2.5 py-0.5 text-xs font-semibold text-fg-2">
              {locale === "ko" ? "시각 비교" : "Visual matrix"}
            </span>
          </summary>
          <div className="mt-5">
            <BenchmarkVisualMatrixSection locale={locale} onSelectAxis={handleSelectAxis} />
          </div>
        </details>

        <details className="group rounded-3xl border border-line bg-panel/70 p-4 sm:p-5">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-sm font-bold text-fg [&::-webkit-details-marker]:hidden sm:text-base">
            <span>
              {locale === "ko"
                ? "브러시 · 필터 · 드로잉 · 협업 · 3D 5대 영역 심층 비교 펼쳐 보기"
                : "Expand 5-domain deep comparison (brush · filter · collab · 3D)"}
            </span>
            <span className="rounded-full border border-line bg-card px-2.5 py-0.5 text-xs font-semibold text-fg-2">
              {locale === "ko" ? "5대 영역" : "5 domains"}
            </span>
          </summary>
          <div className="mt-5">
            <DeepDomainCompareTabsSection locale={locale} />
          </div>
        </details>

        <details className="group rounded-3xl border border-line bg-panel/70 p-4 sm:p-5">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-sm font-bold text-fg [&::-webkit-details-marker]:hidden sm:text-base">
            <span>
              {locale === "ko"
                ? "최근 주요 도구 업데이트 브리프 · 내 브라우저 지원 진단 · 기기 생태계"
                : "Expand recent tool update brief, browser capability probe & devices"}
            </span>
            <span className="rounded-full border border-line bg-card px-2.5 py-0.5 text-xs font-semibold text-fg-2">
              {locale === "ko" ? "업데이트·진단" : "Updates & probe"}
            </span>
          </summary>
          <div className="mt-5 space-y-8">
            <StudioMarketUpdateBriefSection locale={locale} />

            <section
              data-testid="benchmark-live-probe"
              aria-labelledby="benchmark-live-probe-heading"
              className="ts-showcase-reveal rounded-3xl border border-line bg-panel p-5 sm:p-6"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 id="benchmark-live-probe-heading" className="mt-1 text-lg font-bold text-fg sm:text-xl">
                    {copy.probeTitle}
                  </h2>
                  <p className="mt-1 text-xs leading-5 text-fg-2 sm:text-sm">{copy.probeSubtitle}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    data-testid="benchmark-probe-summary"
                    role="status"
                    className="ts-status-pill ts-status-cool shrink-0 whitespace-nowrap"
                  >
                    {tierLabel} ({probe.supportedCount}/{probe.totalCount})
                  </span>
                  <button
                    type="button"
                    data-testid="benchmark-probe-refresh"
                    onClick={handleRefreshProbe}
                    className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}
                  >
                    <RefreshCw size={14} aria-hidden="true" />
                    {copy.probeRefresh}
                  </button>
                  <span className="text-xs tabular-nums text-fg-3" aria-live="polite">
                    {locale === "ko" ? `측정 ${probeCount}회` : `Check ${probeCount}`}
                  </span>
                </div>
              </div>

              <div className="mt-4 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                {probe.items.map((item) => (
                  <div
                    key={item.id}
                    data-testid={`benchmark-probe-item-${item.id}`}
                    className="rounded-2xl border border-line bg-card px-3.5 py-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="inline-flex min-w-0 items-center gap-2 text-xs font-bold leading-4 text-fg">
                        <span
                          className={cn("ts-probe-dot shrink-0", item.supported ? "ts-probe-dot-on" : "ts-probe-dot-fallback")}
                          aria-hidden="true"
                        />
                        <span className="min-w-0">{item.name}</span>
                      </span>
                      <span
                        data-testid={`benchmark-probe-status-${item.id}`}
                        className={cn(
                          "shrink-0 whitespace-nowrap text-xs font-bold leading-4",
                          item.supported ? "text-good" : "text-warn",
                        )}
                      >
                        {item.supported ? copy.probeSupported : copy.probeFallback}
                      </span>
                    </div>
                    <p className="mt-1.5 font-mono text-xs text-fg-3">{item.detail}</p>
                  </div>
                ))}
              </div>

              <p className="mt-3 text-xs text-fg-3">
                <strong className="font-semibold text-fg-2">{copy.probeHardwarePrefix}: </strong>
                {copy.probeCores} {probe.hardware.cores ?? "N/A"} · {copy.probeTouch}{" "}
                {probe.hardware.maxTouchPoints} ·{" "}
                {probe.hardware.prefersReducedMotion ? copy.probeMotionReduced : copy.probeMotionNormal}
              </p>
            </section>

            <section
              data-testid="benchmark-device-ecosystem"
              aria-labelledby="benchmark-device-heading"
              className="ts-showcase-reveal space-y-4"
            >
              <h2 id="benchmark-device-heading" className="text-xl font-bold text-fg sm:text-2xl">
                {copy.deviceHeading}
              </h2>
              <p className="max-w-3xl text-sm leading-6 text-fg-2">{copy.deviceSubtitle}</p>

              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {BENCHMARK_DEVICE_CARDS.map((device) => (
                  <BenchmarkDeviceSpriteCard key={device.id} device={device} locale={locale} />
                ))}
              </div>
            </section>

            <StudioNextGenInnovationsStrip locale={locale} />
          </div>
        </details>

        <details className="group rounded-3xl border border-line bg-panel/70 p-4 sm:p-5">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-sm font-bold text-fg [&::-webkit-details-marker]:hidden sm:text-base">
            <span>
              {locale === "ko"
                ? "생태계 24개 도구 시각화 데크 펼쳐 보기"
                : "Expand 24-tool ecosystem visual deck"}
            </span>
            <span className="rounded-full border border-line bg-card px-2.5 py-0.5 text-xs font-semibold text-fg-2">
              {locale === "ko" ? "심화 비교" : "Deep dive"}
            </span>
          </summary>
          <div className="mt-5">
            <EcosystemBenchmarkVisualDeck locale={locale} />
          </div>
        </details>

        <details className="group rounded-3xl border border-line bg-panel/70 p-4 sm:p-5">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-sm font-bold text-fg [&::-webkit-details-marker]:hidden sm:text-base">
            <span>
              {locale === "ko"
                ? "브러시·필터 58종 상세 대조표 펼쳐 보기"
                : "Expand 58-brush & filter comparison matrix"}
            </span>
            <span className="rounded-full border border-line bg-card px-2.5 py-0.5 text-xs font-semibold text-fg-2">
              {locale === "ko" ? "58종 명세" : "58 items"}
            </span>
          </summary>
          <div className="mt-5">
            <StudioBrushFilterMatrixSection locale={locale} />
          </div>
        </details>

        <details className="group rounded-3xl border border-line bg-panel/70 p-4 sm:p-5">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-sm font-bold text-fg [&::-webkit-details-marker]:hidden sm:text-base">
            <span>
              {locale === "ko"
                ? "UI/UX 6대 축 비교와 시각 검수 기준 펼쳐 보기"
                : "Expand 6-axis UI/UX comparison & visual craft audit"}
            </span>
            <span className="rounded-full border border-line bg-card px-2.5 py-0.5 text-xs font-semibold text-fg-2">
              {locale === "ko" ? "UI/UX 상세" : "UI/UX details"}
            </span>
          </summary>
          <div className="mt-5">
            <UiUxDesignComparisonSection locale={locale} />
          </div>
        </details>

        {/* 8. 관련 허브 이동 */}
        <nav
          aria-label={copy.footerNavAria}
          className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-line bg-panel p-5"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-fg">
            <CheckCircle2 size={18} className="text-good" aria-hidden="true" />
            <span>{copy.footerHint}</span>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href="/tech" className={buttonClass({ size: "md", className: "min-h-11" })}>
              {copy.openTechLab}
              <ArrowRight size={15} aria-hidden="true" />
            </Link>
            <Link
              href="/about/compare"
              className={buttonClass({ variant: "outline", size: "md", className: "min-h-11" })}
            >
              {copy.deepCompareLink}
              <ExternalLink size={14} aria-hidden="true" />
            </Link>
            <Link
              href="/compare"
              className={buttonClass({ variant: "outline", size: "md", className: "min-h-11" })}
            >
              {copy.backToWorkCompare}
            </Link>
          </div>
        </nav>
      </div>
    </Container>
  );
}
