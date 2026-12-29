import {
  BookOpen, Bot, Check, ChevronDown, Code2, Contrast, Copy, Download, Film,
  Gauge, Layers, Link2, PenTool, Plug, Presentation, RefreshCw, Scale, Terminal,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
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
} from "./TechArchitectureVisualDeck";
import { TechArchitectureCards } from "./TechArchitectureCards";
import {
  TechLlmMcpApiPanel,
  TechResearchPapersAndUxPanel,
} from "./TechLlmMcpAndResearchTabs";
import { TechPresentationDeckSection } from "./TechPresentationDeckSection";
import { TechShowcaseTelemetryHud } from "./TechShowcaseTelemetryHud";

import {
  FLOW_ATELIER_SHOWCASE_REELS_10,
  NOTEBOOKLM_ATLAS_COMICS_4,
  NOTEBOOKLM_ATLAS_VIDEO_OVERVIEWS_4,
  resolveAtelierUltraHeroLocale,
} from "@/shared/audio/atelier-ultra-media-packs";
import { AtelierDockedMediaDeck } from "@/shared/components/AtelierDockedMediaDeck";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { Container } from "@/shared/components/section";
import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useI18n } from "@/shared/lib/i18n";
import { useStudioUiExperienceLevel } from "@/shared/lib/studio-ui-experience-level";
import { toast } from "@/shared/lib/toast-store";
import { cn } from "@/shared/lib/utils";
import {
  DocumentDownloadSection,
  buildNextGenTechDocument,
} from "@/domains/marketing/public/technical-document-downloads";

import "./showcase-modern-motion.css";

const OUTLINE_ACTION_CLASS =
  "min-h-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all]";
const SOFT_ACCENT_ACTION_CLASS =
  `${OUTLINE_ACTION_CLASS} border-accent bg-accent-soft text-accent hover:bg-accent-soft/80 active:bg-accent-soft active:text-accent`;

function pick(text: BilingualText, locale: "ko" | "en"): string {
  return locale === "ko" ? text.ko : text.en;
}

export function ToonStudioTechShowcasePage() {
  const lang = useI18n((state) => state.lang);
  const locale: "ko" | "en" = lang === "en" ? "en" : "ko";
  const copy = TECH_SHOWCASE_PAGE_COPY[locale];
  const { level: experienceLevel, isExpert } = useStudioUiExperienceLevel();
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
  const [topicsOpen, setTopicsOpen] = useState(false);
  const [readingGuideOpen, setReadingGuideOpen] = useState<boolean>(isExpert);
  const topicButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setReadingGuideOpen(isExpert);
  }, [isExpert]);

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
        toast(locale === "en" ? "Link copied" : "주소를 복사했어요", { tone: "success" });
      }
    } catch {
      setCopiedShowcaseLink(false);
      toast(locale === "en" ? "Copy the link from the address bar" : "주소창에서 직접 복사해 주세요", { tone: "error" });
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

  const currentTab = tabs.find((tab) => tab.id === activeTab) ?? tabs[0]!;
  const CurrentTabIcon = currentTab.icon;
  const topicCount = `${tabs.indexOf(currentTab) + 1}/${tabs.length}`;

  const copyLinkLabel =
    locale === "en"
      ? copiedShowcaseLink
        ? "Link copied"
        : "Copy showcase link"
      : copiedShowcaseLink
        ? "주소 복사됨"
        : "쇼케이스 주소 복사";
  const exportCsvLabel = locale === "en" ? "Export tech CSV" : "기술 명세 CSV";
  const techHero = resolveAtelierUltraHeroLocale("eng-tech-showcase", locale);

  return (
    <Container size="wide" className="[word-break:keep-all] py-4 sm:py-8">
      <div
        data-testid="tech-showcase-page"
        data-showcase-high-contrast={highContrast ? "true" : "false"}
        data-ui-experience={experienceLevel}
        className="ts-showcase-root space-y-5"
      >
        <SceneHead
          scene="engine"
          size="strip"
          title={locale === "en" ? "Our technology" : "만든 기술"}
          titleId="tech-showcase-title"
          action={{ label: locale === "en" ? "Open the deck" : "발표 자료 보기", icon: Presentation, onSelect: () => handleTabChange("presentation") }}
          moreLabel={locale === "en" ? "More" : "더보기"}
          more={[
            { label: copy.ctaTour, icon: Film, to: "/product-tour" },
            { label: copy.ctaCompare, icon: Scale, to: "/compare/studio" },
            { label: copy.ctaStudio, icon: PenTool, to: "/studio/new" },
            { id: "copy-link", label: copyLinkLabel, icon: Link2, onSelect: () => void handleCopyShowcaseLink() },
            { id: "csv", label: exportCsvLabel, icon: Download, onSelect: handleExportCsv },
            { id: "contrast", label: locale === "en" ? "High contrast" : "고대비로 보기", icon: Contrast, active: highContrast, onSelect: () => setHighContrast((prev) => !prev) },
          ]}
        />
        <PageExtra>
          <p className="m-0 text-sm font-bold text-fg">{copy.title}</p>
          <p className="m-0 text-sm leading-6 text-fg-2">{copy.subtitle}</p>
          <TechHeroEmblemGauge locale={locale} probe={probe} />
          <TechShowcaseTelemetryHud
            locale={locale}
            currentArchCount={TECH_ARCHITECTURE_CARDS.filter((c) => c.status === "current").length}
            expandingArchCount={TECH_ARCHITECTURE_CARDS.filter((c) => c.status !== "current").length}
            supportedApis={probe.supportedCount}
            totalApis={probe.totalCount}
            activeTab={activeTab}
          />
        </PageExtra>

        {/* 지금 주제 하나만 보이고, 누르면 나머지 주제가 펼쳐진다. */}
        <div>
        <button
          ref={topicButton}
          type="button"
          data-testid="tech-topic-picker"
          aria-expanded={topicsOpen}
          aria-controls="tech-topics"
          aria-label={`${locale === "en" ? "Choose a topic, now" : "주제 고르기, 지금"} ${currentTab.label} ${topicCount}`}
          onClick={() => setTopicsOpen((open) => !open)}
          className="flex min-h-14 w-full items-center gap-3 rounded-2xl border border-line bg-card px-4 text-left text-base font-bold text-fg transition-colors duration-150 hover:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none sm:w-96 [word-break:keep-all]"
        >
          <CurrentTabIcon size={20} aria-hidden="true" className="shrink-0 text-accent" />
          <span className="min-w-0 flex-1 truncate">{currentTab.label}</span>{" "}
          <span className="text-sm font-medium tabular-nums text-fg-2">{topicCount}</span>
          <ChevronDown
            size={18}
            aria-hidden="true"
            className={cn("shrink-0 text-fg-3 transition-transform duration-150 motion-reduce:transition-none", topicsOpen && "rotate-180")}
          />
        </button>
        <div id="tech-topics" hidden={!topicsOpen}>
        <div
          role="tablist"
          aria-label={copy.tabsAria}
          className="mt-2 flex flex-wrap gap-2"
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
                onClick={() => {
                  handleTabChange(tab.id);
                  setTopicsOpen(false);
                  topicButton.current?.focus({ preventScroll: true });
                }}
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
                  "inline-flex min-h-11 shrink-0 snap-start items-center gap-2 whitespace-nowrap rounded-lg border px-4 py-2.5 text-xs font-bold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none sm:text-sm [word-break:keep-all]",
                  selected
                    ? "border-accent bg-accent-soft text-fg"
                    : "border-line bg-card text-fg-2 hover:border-line-strong hover:text-fg",
                )}
              >
                <Icon size={15} aria-hidden="true" />
                {tab.label}
              </button>
            );
          })}
        </div>
        </div>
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
              <h2 id="tech-arch-heading" className="sr-only">{copy.archHeading}</h2>
              <TechLayerArchitectureDiagram locale={locale} />
              <SiteDisclosure title={copy.archHeading} badge={<span className="text-sm font-semibold tabular-nums text-fg-2">{TECH_ARCHITECTURE_CARDS.length}</span>}>
                <p className="m-0 mb-4 text-sm leading-6 text-fg-2">{copy.archSubtitle}</p>
                <TechArchitectureCards locale={locale} currentLabel={copy.archStatusCurrent} expandingLabel={copy.archStatusExpanding} />
              </SiteDisclosure>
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
              <div className="rounded-3xl bg-panel p-5 sm:p-6">
                <div className="flex flex-wrap items-center gap-4">
                  <div className="min-w-0 flex-1">
                    <h2 id="tech-remotion-heading" className="text-xl font-bold text-fg sm:text-2xl [word-break:keep-all]">
                      {copy.remotionHeading}
                    </h2>
                    <p className="mt-1 text-sm leading-6 text-fg-2">{copy.remotionSubtitle}</p>
                  </div>
                </div>

                <ol className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  {REMOTION_PIPELINE_STEPS.map((item) => (
                    <li key={item.step} className="rounded-2xl border border-line bg-card p-4">
                      <p className="font-display text-xs font-bold tracking-[0.1em] tabular-nums text-accent">
                        {item.step}
                      </p>
                      <h3 className="mt-1 text-sm font-bold text-fg [word-break:keep-all]">{pick(item.title, locale)}</h3>
                      <p className="mt-1.5 text-xs leading-5 text-fg-2">{pick(item.detail, locale)}</p>
                    </li>
                  ))}
                </ol>
              </div>

              <div className="rounded-3xl bg-panel p-5 sm:p-6">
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
                          "min-h-11 rounded-xl border px-3.5 py-2 text-xs font-bold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [word-break:keep-all]",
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
                    onClick={() => void handleCopyRecipe()}
                    className={buttonClass({ variant: "outline", size: "sm", className: OUTLINE_ACTION_CLASS })}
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
              <div className="rounded-3xl bg-panel p-5 sm:p-6">
                <h2 id="tech-ai-heading" className="mt-1 text-xl font-bold text-fg sm:text-2xl [word-break:keep-all]">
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
              <div className="rounded-3xl bg-panel p-5 sm:p-6">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 id="tech-probe-heading" className="text-xl font-bold text-fg sm:text-2xl [word-break:keep-all]">
                      {copy.probeHeading}
                    </h2>
                    <p className="mt-1 max-w-3xl text-sm leading-6 text-fg-2">{copy.probeSubtitle}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      data-testid="tech-view-transition-demo"
                      onClick={handleTestViewTransition}
                      className={buttonClass({ variant: "outline", size: "sm", className: OUTLINE_ACTION_CLASS })}
                    >
                      <Layers size={14} aria-hidden="true" />
                      {copy.probeTestTransition}
                    </button>
                    <button
                      type="button"
                      data-testid="tech-probe-refresh"
                      onClick={() => setProbe(probeBrowserNextGenWebApis())}
                      className={buttonClass({ variant: "outline", size: "sm", className: SOFT_ACCENT_ACTION_CLASS })}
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
                  <span className="ts-status-pill ts-status-cool tabular-nums">
                    {probe.supportedCount} / {probe.totalCount} APIs
                  </span>
                  <span>
                    <strong className="font-semibold text-fg">{copy.probeSpeculationLabel}: </strong>
                    <code className="font-mono text-cool">{speculationStatus}</code>
                  </span>
                  <span>
                    <strong className="font-semibold text-fg">{copy.probeTransitionLabel}: </strong>
                    <code className="font-mono tabular-nums text-accent">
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

        <AtelierPageVisualHero
          {...techHero}
          testId="tech-showcase-visual-hero"
          actions={(
            <AtelierDockedMediaDeck
              ko={locale !== "en"}
              heroPreview={{ src: techHero.imageSrc, alt: techHero.imageAlt }}
              reel={FLOW_ATELIER_SHOWCASE_REELS_10[5]}
              overviewVideo={NOTEBOOKLM_ATLAS_VIDEO_OVERVIEWS_4[2]}
              visualCard={NOTEBOOKLM_ATLAS_COMICS_4[2]}
              testIdPrefix="tech-showcase-media"
            />
          )}
        />

        <details
          data-testid="tech-reading-guide"
          aria-labelledby="tech-reading-guide-heading"
          open={readingGuideOpen}
          onToggle={(event) => setReadingGuideOpen(event.currentTarget.open)}
          className="group/tech-guide rounded-2xl border border-line bg-panel/60 px-4 py-1.5 [word-break:keep-all]"
        >
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-base font-bold text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:text-lg [word-break:keep-all] [&::-webkit-details-marker]:hidden">
            <h2 id="tech-reading-guide-heading" className="m-0 text-base font-bold text-fg sm:text-lg [word-break:keep-all]">
              {pick(TECH_SHOWCASE_READING_GUIDE.title, locale)}
            </h2>
            <ChevronDown size={16} aria-hidden="true" className="shrink-0 text-fg-3 transition-transform duration-150 group-open/tech-guide:rotate-180 motion-reduce:transition-none" />
          </summary>
          <div className="pb-2 pt-2">
            <ol className="grid gap-2 sm:grid-cols-2">
              {TECH_SHOWCASE_READING_GUIDE.steps.map((step, index) => (
                <li key={index} className="flex items-start gap-2.5 text-xs leading-5 text-fg-2 sm:text-sm">
                  <span
                    aria-hidden="true"
                    className="grid size-6 shrink-0 place-items-center rounded-full bg-raised font-display text-xs font-bold tabular-nums text-accent"
                  >
                    {index + 1}
                  </span>
                  <span className="[word-break:keep-all]">{pick(step, locale)}</span>
                </li>
              ))}
            </ol>
            <p className="mt-3 border-t border-line/60 pt-3 text-xs leading-5 text-fg-3 [word-break:keep-all]">
              {pick(TECH_SHOWCASE_READING_GUIDE.statusNote, locale)}
            </p>
          </div>
        </details>

        <SiteDisclosure icon={Download} title={locale === "en" ? "Get it as a document" : "문서로 받기"}>
          <DocumentDownloadSection
            document={buildNextGenTechDocument(locale)}
            locale={locale}
            heading={copy.downloadTitle}
            description={copy.downloadBody}
            testId="tech-showcase-download"
          />
        </SiteDisclosure>

      </div>
    </Container>
  );
}
