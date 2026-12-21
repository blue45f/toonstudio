import {
  ArrowRight,
  BookOpen,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  Code2,
  Contrast,
  Copy,
  Download,
  Film,
  Gauge,
  Layers,
  Link2,
  Plug,
  Presentation,
  RefreshCw,
  Scale,
  Terminal,
} from "lucide-react";
import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { useSearchParams } from "react-router-dom";

import type { BilingualText } from "./competitor-benchmark-data";
import {
  AI_HARNESS_PILLARS,
  REMOTION_CODE_RECIPES,
  REMOTION_PIPELINE_STEPS,
  TECH_ARCHITECTURE_CARDS,
  TECH_SHOWCASE_READING_GUIDE,
  probeBrowserNextGenWebApis,
  type NextGenWebApiProbeReport,
  type TechTabId,
} from "./modern-tech-showcase-data";
import {
  installSpeculationRulesOnce,
  readMotionAndContrastPreferences,
  startSafeViewTransition,
  type SpeculationRulesInstallResult,
  type ViewTransitionResult,
} from "./web-platform-enhancer";
import { TECH_SHOWCASE_PAGE_COPY } from "./showcase-ui-copy";
import {
  buildTechShowcaseCsv,
  downloadTechShowcaseCsv,
  parseTechShowcaseRecipeParam,
  parseTechShowcaseTabParam,
} from "./tech-showcase-csv";
import {
  TechChromeApiReadinessBar,
  TechHeroEmblemGauge,
  TechLayerArchitectureDiagram,
  type TechSpectrumDomain,
} from "./TechArchitectureVisualDeck";
import {
  TechLlmMcpApiPanel,
  TechResearchPapersAndUxPanel,
} from "./TechLlmMcpAndResearchTabs";
import { TechPresentationDeckSection } from "./TechPresentationDeckSection";
import { TechShowcaseTelemetryHud } from "./TechShowcaseTelemetryHud";

import { Container } from "@/shared/components/section";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useI18n } from "@/shared/lib/i18n";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";
import {
  DocumentDownloadSection,
  buildNextGenTechDocument,
} from "@/domains/marketing/public/technical-document-downloads";

import "./showcase-modern-motion.css";

const TECH_ARCH_CARD_DOMAINS: Readonly<Record<string, TechSpectrumDomain>> = {
  "webgpu-wasm64": "draw", "sqlite-opfs": "3d", "yjs-webrtc": "collab", "remotion-pipeline": "character",
  "ai-agent-harness": "market", "multi-device-io": "3d", "webaudio-foley": "character", "chrome-nextgen-apis": "draw",
};

function pick(text: BilingualText, locale: "ko" | "en"): string {
  return locale === "ko" ? text.ko : text.en;
}

export function ToonStudioTechShowcasePage() {
  const lang = useI18n((state) => state.lang);
  const locale: "ko" | "en" = lang === "en" ? "en" : "ko";
  const copy = TECH_SHOWCASE_PAGE_COPY[locale];
  const [searchParams, setSearchParams] = useSearchParams();

  const [activeTab, setActiveTab] = useState<TechTabId>(
    () => parseTechShowcaseTabParam(searchParams.get("tab")),
  );
  const [visitedTabs, setVisitedTabs] = useState<ReadonlySet<TechTabId>>(() => new Set([activeTab]));
  const [selectedRecipeId, setSelectedRecipeId] = useState<string>(
    () => parseTechShowcaseRecipeParam(searchParams.get("recipe")),
  );
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);
  const [copiedShowcaseLink, setCopiedShowcaseLink] = useState(false);
  const [highContrast, setHighContrast] = useState<boolean>(
    () => readMotionAndContrastPreferences().forcedColors,
  );
  const [probe, setProbe] = useState<NextGenWebApiProbeReport>(() => probeBrowserNextGenWebApis());
  const [speculationStatus, setSpeculationStatus] =
    useState<SpeculationRulesInstallResult["status"]>("unsupported");
  const [lastTransition, setLastTransition] = useState<ViewTransitionResult | null>(null);
  const [transitionPulse, setTransitionPulse] = useState(0);

  useEffect(() => {
    const result = installSpeculationRulesOnce();
    setSpeculationStatus(result.status);
  }, []);

  const syncUrlParams = (nextTab: TechTabId, nextRecipeId: string) => {
    const next = new URLSearchParams(searchParams);
    if (nextTab === "architecture") {
      next.delete("tab");
    } else {
      next.set("tab", nextTab);
    }
    const defaultRecipeId = REMOTION_CODE_RECIPES[0]?.id ?? "";
    if (!nextRecipeId || nextRecipeId === defaultRecipeId) {
      next.delete("recipe");
    } else {
      next.set("recipe", nextRecipeId);
    }
    setSearchParams(next, { replace: true });
  };

  const activeRecipe =
    REMOTION_CODE_RECIPES.find((recipe) => recipe.id === selectedRecipeId) ?? REMOTION_CODE_RECIPES[0]!;

  const handleTabChange = (nextTab: TechTabId) => {
    const selectTab = () => {
      setVisitedTabs((current) => current.has(nextTab) ? current : new Set([...current, nextTab]));
      setActiveTab(nextTab);
    };
    const result = startSafeViewTransition(() => {
      try { flushSync(selectTab); } catch { selectTab(); }
    });
    syncUrlParams(nextTab, selectedRecipeId);
    setLastTransition(result);
  };

  const handleSelectRecipe = (recipeId: string) => {
    setSelectedRecipeId(recipeId);
    setCopyFeedback(null);
    syncUrlParams(activeTab, recipeId);
  };

  const handleCopyShowcaseLink = async () => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams();
    if (activeTab !== "architecture") params.set("tab", activeTab);
    if (selectedRecipeId && selectedRecipeId !== REMOTION_CODE_RECIPES[0]?.id) {
      params.set("recipe", selectedRecipeId);
    }
    const query = params.toString();
    const shareUrl = `${window.location.origin}${window.location.pathname}${query ? `?${query}` : ""}`;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        setCopiedShowcaseLink(true);
      }
    } catch {
      setCopiedShowcaseLink(false);
    }
  };

  const handleExportCsv = () => {
    const csv = buildTechShowcaseCsv(TECH_ARCHITECTURE_CARDS, probe.items, locale);
    downloadTechShowcaseCsv(`toonstudio-tech-showcase-${locale}.csv`, csv);
  };

  const handleTestViewTransition = () => {
    const result = startSafeViewTransition(() => {
      try {
        flushSync(() => {
          setTransitionPulse((prev) => prev + 1);
        });
      } catch {
        setTransitionPulse((prev) => prev + 1);
      }
    });
    setLastTransition(result);
  };

  const handleCopyRecipe = async () => {
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(activeRecipe.code);
        setCopyFeedback(copy.copiedCode);
      } else {
        setCopyFeedback(copy.copyUnsupported);
      }
    } catch {
      setCopyFeedback(copy.copyUnsupported);
    }
  };

  const tabs: readonly { id: TechTabId; label: string; icon: typeof Layers }[] = [
    { id: "presentation", label: copy.tabPresentation, icon: Presentation },
    { id: "architecture", label: copy.tabArchitecture, icon: Layers },
    { id: "remotion", label: copy.tabRemotion, icon: Film },
    { id: "ai-skills", label: copy.tabAiSkills, icon: Bot },
    { id: "chrome-apis", label: copy.tabChromeApis, icon: Gauge },
    { id: "llm-mcp-api", label: copy.tabLlmMcpApi, icon: Plug },
    { id: "papers-rd", label: copy.tabPapersRd, icon: BookOpen },
  ];

  const copyLinkLabel =
    locale === "en"
      ? copiedShowcaseLink
        ? "Link copied"
        : "Copy showcase link"
      : copiedShowcaseLink
        ? "주소 복사됨"
        : "쇼케이스 주소 복사";
  const exportCsvLabel = locale === "en" ? "Export tech CSV" : "기술 명세 CSV";

  return (
    <Container size="wide" className="py-7 sm:py-10 lg:py-12">
      <div
        data-testid="tech-showcase-page"
        data-showcase-high-contrast={highContrast ? "true" : "false"}
        className="ts-showcase-root space-y-8 sm:space-y-10"
      >
        {/* 1. 기술 쇼케이스 히어로 */}
        <header className="ts-showcase-hero overflow-hidden rounded-3xl p-5 sm:p-7 lg:p-8">
          <div className="grid items-center gap-5 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
            <div className="min-w-0">
              <h1 className="text-2xl font-bold tracking-[-0.03em] text-fg sm:text-4xl">
                {copy.title}
              </h1>
              <p className="mt-3 max-w-3xl text-sm leading-6 text-fg-2 sm:text-base">
                {copy.subtitle}
              </p>
              <div className="mt-6 flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  data-testid="tech-hero-open-deck"
                  onClick={() => handleTabChange("presentation")}
                  className={buttonClass({ size: "md", className: "min-h-11 motion-reduce:transition-none" })}
                >
                  <Presentation size={15} aria-hidden="true" />
                  {copy.ctaPresentationDeck}
                </button>
                <Link
                  href="/product-tour"
                  className={buttonClass({ variant: "outline", size: "md", className: "min-h-11" })}
                >
                  <Film size={15} aria-hidden="true" />
                  {copy.ctaTour}
                </Link>
              </div>
              <details className="group mt-2" data-testid="tech-showcase-secondary-actions">
                <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg px-2 text-sm font-medium text-fg-2 hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
                  {locale === "en" ? "Compare · share · display" : "비교·공유·화면 설정"}
                  <ChevronDown size={15} aria-hidden="true" className="transition-transform group-open:rotate-180 motion-reduce:transition-none" />
                </summary>
                <div className="flex flex-wrap gap-2 pb-2 pt-1">
                  <Link
                    href="/compare/studio"
                    className={buttonClass({ variant: "outline", size: "md", className: "min-h-11" })}
                  >
                    <Scale size={15} aria-hidden="true" />
                    {copy.ctaCompare}
                  </Link>
                  <button
                    type="button"
                    data-testid="tech-high-contrast-toggle"
                    aria-pressed={highContrast}
                    onClick={() => setHighContrast((prev) => !prev)}
                    className={buttonClass({ variant: "outline", size: "md", className: "min-h-11" })}
                  >
                    <Contrast size={15} aria-hidden="true" />
                    {highContrast ? copy.highContrastOn : copy.highContrastOff}
                  </button>
                  <button
                    type="button"
                    data-testid="tech-showcase-copy-link"
                    onClick={() => {
                      void handleCopyShowcaseLink();
                    }}
                    className={buttonClass({ variant: "outline", size: "md", className: "min-h-11" })}
                  >
                    <Link2 size={15} aria-hidden="true" />
                    {copyLinkLabel}
                  </button>
                  <button
                    type="button"
                    data-testid="tech-showcase-export-csv"
                    onClick={handleExportCsv}
                    className={buttonClass({ variant: "outline", size: "md", className: "min-h-11" })}
                  >
                    <Download size={15} aria-hidden="true" />
                    {exportCsvLabel}
                  </button>
                </div>
              </details>
            </div>
            <TechHeroEmblemGauge locale={locale} probe={probe} />
          </div>
          <TechShowcaseTelemetryHud
            locale={locale}
            currentArchCount={TECH_ARCHITECTURE_CARDS.filter((c) => c.status === "current").length}
            expandingArchCount={TECH_ARCHITECTURE_CARDS.filter((c) => c.status !== "current").length}
            supportedApis={probe.supportedCount}
            totalApis={probe.totalCount}
            activeTab={activeTab}
          />
        </header>

        {/* 2. 인터랙티브 탭 내비게이션 (모바일 1줄 가로 스냅) */}
        <div
          role="tablist"
          aria-label={copy.tabsAria}
          className="flex flex-nowrap gap-2 overflow-x-auto snap-x pb-1 [scrollbar-width:none] sm:flex-wrap sm:overflow-visible"
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                id={`tech-tab-${tab.id}`}
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                aria-controls={`tech-panel-${tab.id}`}
                data-testid={`tech-tab-${tab.id}`}
                onClick={() => handleTabChange(tab.id)}
                onKeyDown={(event) => {
                  if (event.altKey || event.ctrlKey || event.metaKey || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
                  event.preventDefault();
                  event.stopPropagation();
                  const index = tabs.findIndex((item) => item.id === tab.id);
                  const nextIndex = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1
                    : (index + (event.key === "ArrowLeft" ? -1 : 1) + tabs.length) % tabs.length;
                  const next = tabs[nextIndex];
                  if (!next) return;
                  handleTabChange(next.id);
                  event.currentTarget.parentElement?.querySelector<HTMLButtonElement>(`#tech-tab-${next.id}`)?.focus();
                }}
                className={cn(
                  "inline-flex min-h-11 shrink-0 snap-start items-center gap-2 whitespace-nowrap rounded-lg border px-4 py-2.5 text-xs font-bold transition-colors sm:text-sm",
                  selected
                    ? "border-accent bg-card text-fg"
                    : "border-line bg-card text-fg-2 hover:border-line-strong hover:text-fg",
                )}
              >
                <Icon size={15} aria-hidden="true" />
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* 3. 탭 패널 콘텐츠 */}
        <div className="ts-showcase-stage" data-vt-stage="tech">
          {/* 미방문 패널도 참조 대상을 유지하고, 한 번 연 패널은 숨겨 입력·발표 상태를 보존한다. */}
          {tabs.filter((tab) => !visitedTabs.has(tab.id)).map((tab) => (
            <section key={tab.id} id={`tech-panel-${tab.id}`} role="tabpanel" aria-labelledby={`tech-tab-${tab.id}`} hidden />
          ))}
          {visitedTabs.has("presentation") ? (
            <TechPresentationDeckSection locale={locale} active={activeTab === "presentation"} labelledBy="tech-tab-presentation" />
          ) : null}

          {visitedTabs.has("architecture") ? (
            <section
              role="tabpanel"
              id="tech-panel-architecture"
              hidden={activeTab !== "architecture"}
              tabIndex={0}
              data-testid="tech-panel-architecture"
              aria-labelledby="tech-tab-architecture"
              className="space-y-6"
            >
              <div className="rounded-3xl border border-line bg-panel p-5 sm:p-6">
                <h2 id="tech-arch-heading" className="mt-1 text-xl font-bold text-fg sm:text-2xl">
                  {copy.archHeading}
                </h2>
                <p className="mt-1.5 max-w-3xl text-sm leading-6 text-fg-2">{copy.archSubtitle}</p>
                <TechLayerArchitectureDiagram locale={locale} />
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                {TECH_ARCHITECTURE_CARDS.map((card) => {
                  const domain = TECH_ARCH_CARD_DOMAINS[card.id] ?? "3d";
                  return (
                    <article
                      key={card.id}
                      data-testid={`tech-arch-card-${card.id}`}
                      data-spectrum-domain={domain}
                      className="atelier-chromatic-card ts-showcase-reveal flex flex-col justify-between rounded-3xl p-5"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex min-w-0 items-start gap-3">
                            {card.spritePath ? (
                              <span aria-hidden="true" data-spectrum-domain={domain} className="atelier-emblem-stage size-12 shrink-0 p-1.5">
                                <img src={card.spritePath} alt="" width={192} height={192} loading="lazy" decoding="async" className="size-full object-contain" />
                              </span>
                            ) : null}
                            <div className="min-w-0">
                              <span className="inline-flex items-center rounded-md border border-[var(--spectrum-domain-pigment-border,var(--color-line))] bg-[var(--spectrum-domain-pigment-soft,var(--color-raised))] px-2 py-0.5 font-display text-[0.6875rem] font-bold text-fg">
                                {card.indexLabel}
                              </span>
                              <h3 className="mt-1.5 text-base font-bold text-fg [word-break:keep-all] sm:text-lg">
                                {pick(card.title, locale)}
                              </h3>
                            </div>
                          </div>
                          <span
                            className={cn(
                              "ts-status-pill shrink-0",
                              card.status === "current" ? "ts-status-good" : "ts-status-warn",
                            )}
                          >
                            {card.status === "current" ? copy.archStatusCurrent : copy.archStatusExpanding}
                          </span>
                        </div>

                        <p className="mt-3 text-xs font-semibold leading-5 text-fg-2 [word-break:keep-all] sm:text-sm">
                          {pick(card.subtitle, locale)}
                        </p>
                      </div>

                      <div className="mt-4 space-y-2.5 border-t border-line/60 pt-3">
                        <div className="flex flex-wrap gap-1.5">
                          {card.stackTags.map((tag) => (
                            <span key={tag} className="ts-status-pill ts-status-neutral">
                              {tag}
                            </span>
                          ))}
                        </div>
                        <details className="rounded-lg bg-panel/70 px-2.5 py-1 text-xs text-fg-3">
                          <summary className="min-h-11 cursor-pointer rounded px-1 py-3 font-semibold text-fg-2 [word-break:keep-all] focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
                            {locale === "ko" ? "구현 모듈 위치" : "Implementation paths"}
                          </summary>
                          <p className="pb-1.5 text-xs leading-5 text-fg-2 [word-break:keep-all]">{pick(card.whyInteresting, locale)}</p>
                          <p className="pb-1.5 font-mono leading-relaxed">{card.repoPaths.join(" · ")}</p>
                        </details>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          ) : null}

          {visitedTabs.has("remotion") ? (
            <section
              role="tabpanel"
              id="tech-panel-remotion"
              hidden={activeTab !== "remotion"}
              tabIndex={0}
              data-testid="tech-panel-remotion"
              aria-labelledby="tech-tab-remotion"
              className="space-y-6"
            >
              <div className="rounded-3xl border border-line bg-panel p-5 sm:p-6">
                <div className="flex flex-wrap items-center gap-4">
                  <div className="min-w-0 flex-1">
                    <h2 id="tech-remotion-heading" className="text-xl font-bold text-fg sm:text-2xl">
                      {copy.remotionHeading}
                    </h2>
                    <p className="mt-1 text-sm leading-6 text-fg-2">{copy.remotionSubtitle}</p>
                  </div>
                </div>

                <ol className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  {REMOTION_PIPELINE_STEPS.map((item) => (
                    <li key={item.step} className="rounded-2xl border border-line bg-card p-4">
                      <p className="font-display text-xs font-bold tracking-[0.1em] text-accent">
                        {item.step}
                      </p>
                      <h3 className="mt-1 text-sm font-bold text-fg">{pick(item.title, locale)}</h3>
                      <p className="mt-1.5 text-xs leading-5 text-fg-2">{pick(item.detail, locale)}</p>
                    </li>
                  ))}
                </ol>
              </div>

              <div className="rounded-3xl border border-line bg-panel p-5 sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap gap-2" role="group" aria-label={copy.tabRemotion}>
                    {REMOTION_CODE_RECIPES.map((recipe) => (
                      <button
                        key={recipe.id}
                        type="button"
                        data-testid={`remotion-recipe-${recipe.id}`}
                        aria-pressed={activeRecipe.id === recipe.id}
                        onClick={() => handleSelectRecipe(recipe.id)}
                        className={cn(
                          "min-h-11 rounded-xl border px-3.5 py-2 text-xs font-bold transition-colors",
                          activeRecipe.id === recipe.id
                            ? "border-accent bg-accent-soft text-accent"
                            : "border-line bg-card text-fg-2 hover:text-fg",
                        )}
                      >
                        <Code2 size={13} className="mr-1.5 inline" aria-hidden="true" />
                        {pick(recipe.title, locale)}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    data-testid="remotion-copy-button"
                    onClick={() => {
                      void handleCopyRecipe();
                    }}
                    className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}
                  >
                    {copyFeedback === copy.copiedCode ? (
                      <Check size={14} aria-hidden="true" />
                    ) : (
                      <Copy size={14} aria-hidden="true" />
                    )}
                    {copyFeedback ?? copy.copyCode}
                  </button>
                </div>

                <div className="mt-4">
                  <p className="text-sm font-semibold text-fg">{pick(activeRecipe.subtitle, locale)}</p>
                  <p className="mt-0.5 font-mono text-xs text-fg-3">ref: {activeRecipe.sourceRef}</p>
                  <pre
                    data-testid="remotion-recipe-code"
                    // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- 가로 스크롤 영역의 키보드 접근성(WCAG 2.1.1 / scrollable-region-focusable) 보장
                    tabIndex={0}
                    role="region"
                    aria-label={locale === "ko" ? "레시피 코드" : "Recipe code"}
                    className="mt-3 overflow-x-auto rounded-2xl border border-line bg-canvas p-4 font-mono text-xs leading-6 text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  >
                    <code>{activeRecipe.code}</code>
                  </pre>
                </div>

                <p className="mt-4 text-xs leading-5 text-fg-3">{copy.remotionLicenseNote}</p>
              </div>
            </section>
          ) : null}

          {visitedTabs.has("ai-skills") ? (
            <section
              role="tabpanel"
              id="tech-panel-ai-skills"
              hidden={activeTab !== "ai-skills"}
              tabIndex={0}
              data-testid="tech-panel-ai-skills"
              aria-labelledby="tech-tab-ai-skills"
              className="space-y-6"
            >
              <div className="rounded-3xl border border-line bg-panel p-5 sm:p-6">
                <h2 id="tech-ai-heading" className="mt-1 text-xl font-bold text-fg sm:text-2xl">
                  {copy.aiHeading}
                </h2>
                <p className="mt-1.5 max-w-3xl text-sm leading-6 text-fg-2">{copy.aiSubtitle}</p>

                <div className="mt-5 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                  {AI_HARNESS_PILLARS.map((pillar) => (
                    <article
                      key={pillar.id}
                      data-testid={`ai-pillar-${pillar.id}`}
                      className="rounded-2xl border border-line bg-card p-4"
                    >
                      <h3 className="text-sm font-bold text-fg">{pick(pillar.title, locale)}</h3>
                      <p className="mt-2 flex items-center gap-1.5 rounded-xl bg-raised px-2.5 py-1.5 font-mono text-xs text-cool">
                        <Terminal size={12} className="shrink-0" aria-hidden="true" />
                        <span className="truncate">{pillar.command}</span>
                      </p>
                      <p className="mt-2 text-xs leading-5 text-fg-2">{pick(pillar.detail, locale)}</p>
                    </article>
                  ))}
                </div>
              </div>
            </section>
          ) : null}

          {visitedTabs.has("chrome-apis") ? (
            <section
              role="tabpanel"
              id="tech-panel-chrome-apis"
              hidden={activeTab !== "chrome-apis"}
              tabIndex={0}
              data-testid="tech-panel-chrome-apis"
              aria-labelledby="tech-tab-chrome-apis"
              className="space-y-6"
            >
              <div className="rounded-3xl border border-line bg-panel p-5 sm:p-6">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 id="tech-probe-heading" className="text-xl font-bold text-fg sm:text-2xl">
                      {copy.probeHeading}
                    </h2>
                    <p className="mt-1 max-w-3xl text-sm leading-6 text-fg-2">{copy.probeSubtitle}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      data-testid="tech-view-transition-demo"
                      onClick={handleTestViewTransition}
                      className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}
                    >
                      <Layers size={14} aria-hidden="true" />
                      {copy.probeTestTransition}
                    </button>
                    <button
                      type="button"
                      data-testid="tech-probe-refresh"
                      onClick={() => setProbe(probeBrowserNextGenWebApis())}
                      className={buttonClass({ size: "sm", className: "min-h-11" })}
                    >
                      <RefreshCw size={14} aria-hidden="true" />
                      {copy.probeRefresh}
                    </button>
                  </div>
                </div>

                <TechChromeApiReadinessBar locale={locale} probe={probe} />

                <div
                  data-testid="tech-probe-runtime-banner"
                  role="status"
                  className="mt-4 flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-card px-4 py-3 text-xs text-fg-2"
                >
                  <span className="ts-status-pill ts-status-cool">
                    {probe.supportedCount} / {probe.totalCount} APIs
                  </span>
                  <span>
                    <strong className="font-semibold text-fg">{copy.probeSpeculationLabel}: </strong>
                    <code className="font-mono text-cool">{speculationStatus}</code>
                  </span>
                  <span>
                    <strong className="font-semibold text-fg">{copy.probeTransitionLabel}: </strong>
                    <code className="font-mono text-accent">
                      {lastTransition ? `${lastTransition.reason} (#${transitionPulse})` : "idle"}
                    </code>
                  </span>
                </div>

                <div className="mt-5 grid gap-3 md:grid-cols-2">
                  {probe.items.map((api) => (
                    <article
                      key={api.id}
                      data-testid={`tech-chrome-api-${api.id}`}
                      className="rounded-2xl border border-line bg-card p-4"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h3 className="text-sm font-bold text-fg">{api.name}</h3>
                          <p className="font-mono text-xs text-fg-3">
                            {api.chromeSince} · {api.detail}
                          </p>
                        </div>
                        <span
                          className={cn("ts-status-pill shrink-0", api.supported ? "ts-status-good" : "ts-status-warn")}
                        >
                          <span
                            className={cn("ts-probe-dot", api.supported ? "ts-probe-dot-on" : "ts-probe-dot-fallback")}
                            aria-hidden="true"
                          />
                          {api.supported ? copy.probeSupported : copy.probeFallback}
                        </span>
                      </div>
                      <dl className="mt-3 space-y-1.5 border-t border-line/60 pt-2.5 text-xs leading-5">
                        <div>
                          <dt className="font-semibold text-fg-2">{copy.probeUseLabel}</dt>
                          <dd className="text-fg-2">{pick(api.useInToonStudio, locale)}</dd>
                        </div>
                        <div>
                          <dt className="font-semibold text-fg-3">{copy.probeFallbackLabel}</dt>
                          <dd className="text-fg-3">{pick(api.fallbackStrategy, locale)}</dd>
                        </div>
                      </dl>
                    </article>
                  ))}
                </div>
              </div>
            </section>
          ) : null}

          {visitedTabs.has("llm-mcp-api") ? <TechLlmMcpApiPanel locale={locale} active={activeTab === "llm-mcp-api"} labelledBy="tech-tab-llm-mcp-api" /> : null}
          {visitedTabs.has("papers-rd") ? <TechResearchPapersAndUxPanel locale={locale} active={activeTab === "papers-rd"} labelledBy="tech-tab-papers-rd" /> : null}
        </div>

        <details
          data-testid="tech-reading-guide"
          aria-labelledby="tech-reading-guide-heading"
          className="group rounded-3xl border border-line bg-panel px-5 py-3 sm:px-6"
        >
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-base font-bold text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent sm:text-lg [&::-webkit-details-marker]:hidden">
            <h2 id="tech-reading-guide-heading" className="m-0 text-base font-bold text-fg sm:text-lg">
              {pick(TECH_SHOWCASE_READING_GUIDE.title, locale)}
            </h2>
            <ChevronDown size={16} aria-hidden="true" className="text-fg-3 transition-transform group-open:rotate-180 motion-reduce:transition-none" />
          </summary>
          <div className="pb-2 pt-2">
            <ol className="grid gap-2 sm:grid-cols-2">
              {TECH_SHOWCASE_READING_GUIDE.steps.map((step, index) => (
                <li key={index} className="flex items-start gap-2.5 text-xs leading-5 text-fg-2 sm:text-sm">
                  <span
                    aria-hidden="true"
                    className="grid size-6 shrink-0 place-items-center rounded-full bg-raised font-display text-xs font-bold text-accent"
                  >
                    {index + 1}
                  </span>
                  <span className="break-keep">{pick(step, locale)}</span>
                </li>
              ))}
            </ol>
            <p className="mt-3 border-t border-line/60 pt-3 text-xs leading-5 text-fg-3">
              {pick(TECH_SHOWCASE_READING_GUIDE.statusNote, locale)}
            </p>
          </div>
        </details>

        <DocumentDownloadSection
          document={buildNextGenTechDocument(locale)}
          locale={locale}
          heading={copy.downloadTitle}
          description={copy.downloadBody}
          testId="tech-showcase-download"
        />

        {/* 4. 하단 크로스 링크 */}
        <nav
          aria-label={copy.footerNavAria}
          className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-line bg-panel p-5"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-fg">
            <CheckCircle2 size={18} className="text-good" aria-hidden="true" />
            <span>{copy.footerHint}</span>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href="/compare/studio" className={buttonClass({ size: "md", className: "min-h-11" })}>
              {copy.ctaCompare}
              <ArrowRight size={15} aria-hidden="true" />
            </Link>
            <Link
              href="/studio/new"
              className={buttonClass({ variant: "outline", size: "md", className: "min-h-11" })}
            >
              {copy.ctaStudio}
            </Link>
          </div>
        </nav>
      </div>
    </Container>
  );
}
