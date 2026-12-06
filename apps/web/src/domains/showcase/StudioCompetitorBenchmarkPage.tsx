import {
  ArrowRight, CheckCircle2, Contrast, Cpu, Download, ExternalLink, Link2, RefreshCw, ShieldCheck,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { BenchmarkVisualMatrixSection } from "./BenchmarkVisualMatrixSection";
import {
  BENCHMARK_AXES, BENCHMARK_DEVICE_CARDS, BENCHMARK_PERSONAS, BENCHMARK_STATUS_META, BENCHMARK_TOOLS,
  getBenchmarkPersona, getBenchmarkTool,
  type BenchmarkAxisId, type BenchmarkPersonaId, type BenchmarkStatus, type BilingualText,
} from "./competitor-benchmark-data";
import { DeepDomainCompareTabsSection } from "./DeepDomainCompareTabsSection";
import { EcosystemBenchmarkVisualDeck } from "./EcosystemBenchmarkVisualDeck";
import { probeBrowserNextGenWebApis, type NextGenWebApiProbeReport } from "./nextgen-tech-showcase-data";
import {
  installSpeculationRulesOnce, readMotionAndContrastPreferences, startSafeViewTransition,
} from "./nextgen-web-platform-enhancer";
import { BENCHMARK_PAGE_COPY } from "./showcase-ui-copy";
import {
  buildStudioBenchmarkMatrixCsv, downloadStudioBenchmarkCsv,
  parseStudioBenchmarkAxisParam, parseStudioBenchmarkPersonaParam,
} from "./studio-benchmark-csv";
import { StudioBrushFilterMatrixSection } from "./StudioBrushFilterMatrixSection";
import { StudioMarketUpdateBriefSection } from "./StudioMarketUpdateBriefSection";
import { StudioNextGenInnovationsStrip } from "./StudioNextGenInnovationsStrip";

import { UiUxDesignComparisonSection } from "@/domains/marketing/public/ui-ux-design-comparison";
import { Container } from "@/shared/components/section";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useI18n } from "@/shared/lib/i18n";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

import "./showcase-nextgen-motion.css";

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

  const toolTelemetryRows = BENCHMARK_TOOLS.map((tool) => {
    let strongCount = 0;
    let partialCount = 0;
    for (const axis of BENCHMARK_AXES) {
      const status = axis.cells[tool.id].status;
      if (status === "current" || status === "native-strength") strongCount += 1;
      else if (status === "partial" || status === "target") partialCount += 1;
    }
    return {
      id: tool.id,
      name: tool.name,
      strongCount,
      partialCount,
      total: BENCHMARK_AXES.length,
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
          <div className="grid items-center gap-6">
            <div>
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
          </div>

          <div
            data-testid="studio-benchmark-telemetry-card"
            className="mt-8 grid gap-4 border-t border-line pt-6"
          >
            <section
              aria-label={locale === "ko" ? "9대 축 도구별 지원 분포" : "9-axis capability distribution across tools"}
              className="flex flex-col justify-between gap-4 rounded-2xl border border-line bg-card p-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="mt-0.5 text-sm font-bold text-fg sm:text-base">
                    {locale === "ko" ? "7종 도구 × 9대 핵심 축 실측 지원 분포" : "7 tools × 9 core axes verified coverage"}
                  </h2>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-xs text-fg-2">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2.5 rounded-full bg-good" aria-hidden="true" />
                    {locale === "ko" ? "지원·고유 강점" : "Live / native edge"}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2.5 rounded-full bg-warn" aria-hidden="true" />
                    {locale === "ko" ? "부분·확장" : "Partial / target"}
                  </span>
                </div>
              </div>

              <svg
                role="img"
                aria-label={locale === "ko" ? "7종 도구별 9대 축 지원 분포 막대 차트" : "Segmented 9-axis capability bar chart across 7 creative tools"}
                viewBox="0 0 460 198"
                className="w-full overflow-visible"
                focusable="false"
              >
                {toolTelemetryRows.map((row, idx) => {
                  const y = 6 + idx * 27;
                  const barX = 136;
                  const barW = 262;
                  const strongW = (row.strongCount / row.total) * barW;
                  const partialW = (row.partialCount / row.total) * barW;
                  const isOwn = row.id === "toonstudio";
                  return (
                    <g key={row.id}>
                      <text
                        x="0"
                        y={y + 12}
                        fill={isOwn ? "var(--color-accent)" : "var(--color-fg-2)"}
                        fontSize="11"
                        fontWeight={isOwn ? "700" : "600"}
                      >
                        {row.name}
                      </text>
                      <rect x={barX} y={y + 2} width={barW} height="12" rx="6" fill="var(--color-raised)" />
                      {strongW > 0 ? (
                        <rect
                          x={barX}
                          y={y + 2}
                          width={strongW}
                          height="12"
                          rx="6"
                          fill={isOwn ? "var(--color-accent)" : "var(--color-good)"}
                        />
                      ) : null}
                      {partialW > 0 ? (
                        <rect
                          x={barX + strongW}
                          y={y + 2}
                          width={partialW}
                          height="12"
                          rx="4"
                          fill="var(--color-warn)"
                        />
                      ) : null}
                      <text
                        x={barX + barW + 10}
                        y={y + 12}
                        fill="var(--color-fg)"
                        fontSize="11"
                        fontWeight="700"
                      >
                        {row.strongCount}/{row.total}
                      </text>
                    </g>
                  );
                })}
              </svg>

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
              <div className="text-xs text-fg-3">
                <span className="font-semibold text-fg-2">{copy.matrixEvidenceLabel}: </span>
                <span className="font-mono">{activeAxis.evidencePaths.join(" · ")}</span>
              </div>
            </div>

            <div className="mt-5 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
              {BENCHMARK_TOOLS.map((tool) => {
                const cell = activeAxis.cells[tool.id];
                const meta = BENCHMARK_STATUS_META[cell.status];
                return (
                  <article
                    key={tool.id}
                    data-testid={`benchmark-tool-cell-${tool.id}`}
                    className={cn(
                      "ts-showcase-sprite-card flex flex-col justify-between rounded-2xl p-4",
                      tool.id === "toonstudio" ? "border-accent/70 bg-raised/65" : "bg-card",
                    )}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h4 className="text-sm font-bold text-fg">{tool.name}</h4>
                          <p className="text-xs text-fg-3">{pick(tool.category, locale)}</p>
                        </div>
                        <span className={cn("ts-status-pill shrink-0 whitespace-nowrap", meta.toneClass)}>
                          <span aria-hidden="true">{renderStatusSymbol(cell.status)}</span>
                          {pick(meta.label, locale)}
                        </span>
                      </div>
                      <p className="mt-3 text-sm font-semibold text-fg">{pick(cell.badge, locale)}</p>
                      <p className="mt-1 text-xs leading-5 text-fg-2">{pick(cell.note, locale)}</p>
                    </div>
                    <dl className="mt-3 space-y-1 border-t border-line/60 pt-2.5 text-xs text-fg-3">
                      <div>
                        <dt className="inline font-semibold text-fg-2">{copy.toolBilling}: </dt>
                        <dd className="inline">{pick(tool.officialBilling, locale)}</dd>
                      </div>
                      <div>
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
                {BENCHMARK_DEVICE_CARDS.map((device) => {
                  const meta = BENCHMARK_STATUS_META[device.maturity];
                  return (
                    <article
                      key={device.id}
                      data-testid={`benchmark-device-card-${device.id}`}
                      className="ts-showcase-sprite-card flex items-start gap-4 rounded-xl p-4"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <h3 className="text-sm font-bold text-fg">{pick(device.name, locale)}</h3>
                          <span className={cn("ts-status-pill shrink-0 whitespace-nowrap", meta.toneClass)}>
                            {pick(meta.label, locale)}
                          </span>
                        </div>
                        <p className="mt-1 font-mono text-xs text-cool">{device.webApi}</p>
                        <p className="mt-1.5 text-xs leading-5 text-fg-2">{pick(device.role, locale)}</p>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>

            <StudioNextGenInnovationsStrip locale={locale} />
          </div>
        </details>

        <details className="group rounded-3xl border border-line bg-panel/70 p-4 sm:p-5">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-sm font-bold text-fg [&::-webkit-details-marker]:hidden sm:text-base">
            <span>
              {locale === "ko"
                ? "생태계 25개 도구 시각화 데크 펼쳐 보기"
                : "Expand 25-tool ecosystem visual deck"}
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
