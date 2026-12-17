/**
 * [자료 안내] 경쟁사 비교 페이지 중 제품 청중 대표본(/compare/studio)이다. 투자 청중 대표는 /about/compare, 기술 청중 대표는 /about/technology/drawing-compare이며, 나머지 비교 표면은 허브에서만 링크한다. 비교 수치는 단일 출처 데이터를 따른다.
 */

import {
  ArrowRight, ChevronDown, Contrast, Cpu, Download, Link2, RefreshCw, Scale, Shapes,
} from "lucide-react";
import type { ReactNode } from "react";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { BenchmarkDotPlot } from "./BenchmarkDotPlot";
import { BenchmarkDeviceSpriteCard, type BenchmarkSpectrumDomain } from "./BenchmarkHeroVisualStage";
import { BenchmarkVisualMatrixSection } from "./BenchmarkVisualMatrixSection";
import {
  BENCHMARK_AXES, BENCHMARK_DEVICE_CARDS, BENCHMARK_PERSONAS,
  BENCHMARK_STATUS_META, BENCHMARK_TOOLS,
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
import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { Container } from "@/shared/components/section";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useI18n } from "@/shared/lib/i18n";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { cn } from "@/shared/lib/utils";

import "./showcase-modern-motion.css";
import "./benchmark-dot-plot.css";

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

/** 접힌 묶음 하나. 이름표만 보이고 내용은 펼칠 때 나온다. */
function BenchFold({ id, title, children }: { readonly id?: string; readonly title: string; readonly children: ReactNode }) {
  return (
    <details id={id} className="bench-fold">
      <summary className="bench-fold__summary">
        <span>{title}</span>
        <ChevronDown className="bench-fold__chevron" size={18} aria-hidden="true" />
      </summary>
      <div className="bench-fold__body">{children}</div>
    </details>
  );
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
  const [selectedToolId, setSelectedToolId] = useState<BenchmarkToolId>("toonstudio");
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

  const ko = locale === "ko";
  const more: MoreItem[] = [
    { label: ko ? "웹 기술 보기" : "Web technology", icon: Cpu, to: "/tech" },
    { label: ko ? "투자자용 비교" : "Investor compare", icon: Scale, to: "/about/compare" },
    { label: ko ? "작업 비교" : "Work compare", icon: Shapes, to: "/compare" },
    {
      label: ko ? "고대비" : "High contrast",
      icon: Contrast,
      active: highContrast,
      onSelect: () => setHighContrast((prev) => !prev),
    },
    {
      label: copiedMatrixLink ? (ko ? "복사됨" : "Copied") : (ko ? "주소 복사" : "Copy link"),
      icon: Link2,
      onSelect: () => { void handleCopyMatrixLink(); },
    },
    { label: ko ? "CSV 받기" : "Download CSV", icon: Download, onSelect: handleExportCsv },
  ];

  const handleDotSelect = (axisId: BenchmarkAxisId, toolId: BenchmarkToolId) => {
    setSelectedToolId(toolId);
    if (axisId !== activeAxis.id) handleSelectAxis(axisId);
  };

  return (
    <Container size="wide" className="py-3 sm:py-6">
      <div
        data-testid="studio-benchmark-page"
        data-showcase-high-contrast={highContrast ? "true" : "false"}
        className="ts-showcase-root bench-scene [word-break:keep-all] tabular-nums"
      >
        <SceneHead
          scene="drawer"
          size="strip"
          title={ko ? "도구 비교" : "Compare tools"}
          action={{ label: ko ? "무료로 시작" : "Start free", icon: ArrowRight, to: "/studio/new" }}
          more={more}
          moreLabel={ko ? "더보기" : "More"}
        />

        <BenchmarkDotPlot
          axes={visibleAxes}
          activeAxisId={activeAxis.id}
          activeToolId={selectedToolId}
          onSelect={handleDotSelect}
          locale={locale}
        />

        <div className="bench-folds">
          <BenchFold title={ko ? "작업 스타일" : "Work style"}>
            <div className="flex flex-wrap gap-2" role="group" aria-label={ko ? "작업 스타일" : "Work style"} data-testid="benchmark-persona-filters">
              <button
                type="button"
                data-testid="benchmark-persona-all"
                aria-pressed={selectedPersona === "all"}
                onClick={() => handleSelectPersona("all")}
                className={cn("bench-chip", selectedPersona === "all" && "bench-chip--on")}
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
                  className={cn("bench-chip", selectedPersona === persona.id && "bench-chip--on")}
                >
                  {pick(persona.label, locale)}
                </button>
              ))}
            </div>
            {activePersona ? (
              <article data-testid={`benchmark-persona-spotlight-${activePersona.id}`} className="bench-card">
                <p className="text-sm font-bold text-fg">{pick(activePersona.label, locale)}</p>
                <div className="flex flex-wrap items-center gap-1.5">
                  {activePersona.recommendedStack.map((toolId) => (
                    <span key={toolId} className={cn("ts-status-pill", toolId === "toonstudio" ? "ts-status-good" : "ts-status-neutral")}>
                      {getBenchmarkTool(toolId).name}
                    </span>
                  ))}
                </div>
                <p className="text-sm text-fg-2"><strong className="text-good">{copy.personaWhy}</strong> {pick(activePersona.whyFit, locale)}</p>
                <p className="text-sm text-fg-2"><strong className="text-warn">{copy.personaTradeoff}</strong> {pick(activePersona.candidTradeoff, locale)}</p>
              </article>
            ) : null}
          </BenchFold>

          <BenchFold id="benchmark-matrix" title={ko ? "칸별 자세히" : "Cell details"}>
            <div role="tablist" aria-label={ko ? "비교 축 자세히" : "Axis details"} className="flex flex-wrap gap-2">
              {visibleAxes.map((axis) => (
                <button
                  key={axis.id}
                  type="button"
                  role="tab"
                  aria-selected={axis.id === activeAxis.id}
                  data-testid={`benchmark-axis-tab-${axis.id}`}
                  onClick={() => handleSelectAxis(axis.id)}
                  className={cn("bench-chip", axis.id === activeAxis.id && "bench-chip--on")}
                >
                  {pick(axis.shortLabel, locale)}
                </button>
              ))}
            </div>
            <div role="tabpanel" data-testid={`benchmark-axis-panel-${activeAxis.id}`} className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
              {BENCHMARK_TOOLS.map((tool) => {
                const cell = activeAxis.cells[tool.id];
                const meta = BENCHMARK_STATUS_META[cell.status];
                return (
                  <article
                    key={tool.id}
                    data-testid={`benchmark-tool-cell-${tool.id}`}
                    data-spectrum-domain={BENCHMARK_TOOL_DOMAINS[tool.id]}
                    className={cn("bench-card", tool.id === "toonstudio" && "bench-card--own")}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-sm font-bold text-fg">{tool.name}</h3>
                      <span className={cn("ts-status-pill shrink-0 whitespace-nowrap", meta.toneClass)}>
                        <span aria-hidden="true">{renderStatusSymbol(cell.status)}</span>
                        {pick(meta.label, locale)}
                      </span>
                    </div>
                    <p className="text-sm font-semibold text-fg">{pick(cell.badge, locale)}</p>
                    <p className="text-xs leading-5 text-fg-2">{pick(cell.note, locale)}</p>
                    <dl className="space-y-1 border-t border-line/60 pt-2 text-xs text-fg-3">
                      <div><dt className="inline font-semibold text-fg-2">{copy.toolBilling}: </dt><dd className="inline">{pick(tool.officialBilling, locale)}</dd></div>
                      <div><dt className="inline font-semibold text-fg-2">{copy.toolInterop}: </dt><dd className="inline">{pick(tool.interopPath, locale)}</dd></div>
                    </dl>
                  </article>
                );
              })}
            </div>
            <p className="font-mono text-xs text-fg-3">{activeAxis.evidencePaths.join(" · ")}</p>
            <p className="text-xs text-fg-3">{copy.honestyBody}</p>
          </BenchFold>

          <BenchFold title={ko ? "더 깊은 비교" : "Deeper comparisons"}>
            <BenchmarkVisualMatrixSection locale={locale} onSelectAxis={handleSelectAxis} />
            <DeepDomainCompareTabsSection locale={locale} />
            <EcosystemBenchmarkVisualDeck locale={locale} />
            <StudioBrushFilterMatrixSection locale={locale} />
            <UiUxDesignComparisonSection locale={locale} />
            <Suspense fallback={null}>
              <LazyAiCollabApprovalCompareStage id="ai-collab-compare" />
            </Suspense>
          </BenchFold>

          <BenchFold title={ko ? "업데이트·내 브라우저" : "Updates & my browser"}>
            <StudioMarketUpdateBriefSection locale={locale} />
            <section data-testid="benchmark-live-probe" aria-labelledby="benchmark-live-probe-heading" className="bench-card">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 id="benchmark-live-probe-heading" className="text-base font-bold text-fg">{ko ? "내 브라우저" : "My browser"}</h2>
                <div className="flex flex-wrap items-center gap-2">
                  <span data-testid="benchmark-probe-summary" role="status" className="ts-status-pill ts-status-cool shrink-0 whitespace-nowrap">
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
                    {ko ? `측정 ${probeCount}회` : `Check ${probeCount}`}
                  </span>
                </div>
              </div>
              <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                {probe.items.map((item) => (
                  <div key={item.id} data-testid={`benchmark-probe-item-${item.id}`} className="rounded-2xl border border-line bg-card px-3.5 py-3">
                    <div className="flex items-start justify-between gap-2">
                      <span className="inline-flex min-w-0 items-center gap-2 text-xs font-bold leading-4 text-fg">
                        <span className={cn("ts-probe-dot shrink-0", item.supported ? "ts-probe-dot-on" : "ts-probe-dot-fallback")} aria-hidden="true" />
                        <span className="min-w-0">{item.name}</span>
                      </span>
                      <span
                        data-testid={`benchmark-probe-status-${item.id}`}
                        className={cn("shrink-0 whitespace-nowrap text-xs font-bold leading-4", item.supported ? "text-good" : "text-warn")}
                      >
                        {item.supported ? copy.probeSupported : copy.probeFallback}
                      </span>
                    </div>
                    <p className="mt-1.5 font-mono text-xs text-fg-3">{item.detail}</p>
                  </div>
                ))}
              </div>
              <p className="text-xs text-fg-3">
                {copy.probeCores} {probe.hardware.cores ?? "N/A"} · {copy.probeTouch} {probe.hardware.maxTouchPoints} ·{" "}
                {probe.hardware.prefersReducedMotion ? copy.probeMotionReduced : copy.probeMotionNormal}
              </p>
            </section>
            <section data-testid="benchmark-device-ecosystem" aria-label={ko ? "기기" : "Devices"} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {BENCHMARK_DEVICE_CARDS.map((device) => (
                <BenchmarkDeviceSpriteCard key={device.id} device={device} locale={locale} />
              ))}
            </section>
            <StudioNextGenInnovationsStrip locale={locale} />
          </BenchFold>
        </div>
      </div>
    </Container>
  );
}
