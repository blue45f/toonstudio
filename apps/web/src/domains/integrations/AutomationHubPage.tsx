import { QueryInput } from "@/shared/components/QueryInput";
import {
  CheckCircle2,
  ChevronDown,
  Download,
  FileSpreadsheet,
  Headphones,
  Play,
  Save,
  Search,
  Workflow,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { getApiErrorMessage } from "@/platform/api";
import {
  getAuthUserId,
  listeners as authListeners,
  type Session,
} from "@/domains/auth/public/session/auth-session-state";
import {
  ATELIER_ECOSYSTEM_PAGE_HEROES_24,
  NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4,
} from "@/shared/audio/atelier-ecosystem-media-packs";
import { ActionableEmptyState } from "@/shared/components/ActionableEmptyState";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { ErrorState } from "@/shared/components/feedback/error-state";
import { LoadingState } from "@/shared/components/LoadingState";
import { PAGE_EXTRAS_PANEL } from "@/shared/components/scene/page-extras-host";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useI18n } from "@/shared/lib/i18n";
import { useStudioUiExperienceLevel } from "@/shared/lib/studio-ui-experience-level";

import { AutomationRecipeVisualHud } from "./AutomationRecipeVisualHud";
import { IntegrationPage } from "./IntegrationUi";
import {
  formatIntegrationAction,
  formatIntegrationEvent,
  formatProviderStatus,
} from "./integration-platform-copy";
import { integrationsStatusText } from "./integrations-status-i18n";
import { integrationPlatformClient } from "./integration-platform-client";
import {
  downloadIntegrationJson,
  loadIntegrationRecipes,
  saveIntegrationRecipes,
} from "./integration-platform-storage";
import type {
  IntegrationCatalogResponse,
  IntegrationRecipeDraft,
  IntegrationRecipesResponse,
  IntegrationRecipeValidation,
} from "./integration-platform-types";
import { buildAutomationRecipesCsv } from "./automation-recipes-csv";

const AUTOMATION_HERO = ATELIER_ECOSYSTEM_PAGE_HEROES_24["automation-hub"];
const AUTOMATION_AUDIO_GUIDE = NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4.find(
  (item) => item.id === "guide-automation-developer-api",
);
const AUDIO_TOGGLE_BTN_CLASS =
  "inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all]";

export type AutomationListFilter = "all" | "enabled" | "disabled";

function parseAutomationFilter(raw: string | null): AutomationListFilter {
  return raw === "enabled" || raw === "disabled" ? raw : "all";
}

export function AutomationHubPage() {
  const lang = useI18n((state) => state.lang);
  const ko = lang.startsWith("ko");
  const [searchParams, setSearchParams] = useSearchParams();
  const listFilter = parseAutomationFilter(searchParams.get("filter"));
  const searchQuery = searchParams.get("q") ?? "";

  const [catalog, setCatalog] = useState<IntegrationCatalogResponse | null>(null);
  const [definition, setDefinition] = useState<IntegrationRecipesResponse | null>(null);
  const [recipes, setRecipes] = useState<readonly IntegrationRecipeDraft[]>([]);
  const [validations, setValidations] = useState<Record<string, IntegrationRecipeValidation>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [validatingAll, setValidatingAll] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadNonce, setLoadNonce] = useState(0);
  const [audioOpen, setAudioOpen] = useState(false);
  const { level, isExpert } = useStudioUiExperienceLevel();
  const [pipelineHudOpen, setPipelineHudOpen] = useState(isExpert);
  const prevPipelineOpenRef = useRef(isExpert);
  const [ownerKey, setOwnerKey] = useState(() => getAuthUserId() ?? "guest");

  useEffect(() => {
    setPipelineHudOpen(isExpert);
  }, [isExpert]);

  useEffect(() => {
    const wasOpen = prevPipelineOpenRef.current;
    prevPipelineOpenRef.current = pipelineHudOpen;
    if (wasOpen && !pipelineHudOpen && typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  }, [pipelineHudOpen]);

  useEffect(() => {
    const syncOwner = (session: Session) => {
      setOwnerKey(session?.user.id ?? "guest");
    };
    authListeners.add(syncOwner);
    return () => {
      authListeners.delete(syncOwner);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoadError(null);
    void Promise.all([
      integrationPlatformClient.catalog(),
      integrationPlatformClient.recipes(),
    ])
      .then(([catalogResponse, recipeResponse]) => {
        if (cancelled) return;
        setCatalog(catalogResponse);
        setDefinition(recipeResponse);
      })
      .catch(async (error: unknown) => {
        if (!cancelled) {
          setLoadError(
            await getApiErrorMessage(
              error,
              integrationsStatusText("integrations.status.automation.loadFailed", "자동화 구성을 불러오지 못했어요."),
            ),
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [loadNonce]);

  useEffect(() => {
    if (!definition) return;
    setRecipes(loadIntegrationRecipes(definition.templates, undefined, ownerKey));
    setValidations({});
    setMessage(null);
  }, [definition, ownerKey]);

  const retryLoad = () => {
    setCatalog(null);
    setDefinition(null);
    setLoadNonce((n) => n + 1);
  };

  const providerOptions = useMemo(() => catalog?.providers ?? [], [catalog]);

  const filteredRecipes = useMemo(() => {
    const needle = searchQuery.trim().toLowerCase();
    return recipes.filter((recipe) => {
      if (listFilter === "enabled" && !recipe.enabled) return false;
      if (listFilter === "disabled" && recipe.enabled) return false;
      if (!needle) return true;
      const actionStr = recipe.actions.map((a) => `${a.type} ${a.providerId}`).join(" ");
      return `${recipe.name} ${recipe.trigger} ${actionStr}`.toLowerCase().includes(needle);
    });
  }, [listFilter, recipes, searchQuery]);

  const updateFilterParams = (patch: { filter?: AutomationListFilter; q?: string }) => {
    const next = new URLSearchParams(searchParams);
    const nextFilter = patch.filter ?? listFilter;
    const nextQ = patch.q ?? searchQuery;
    if (nextFilter === "all") next.delete("filter");
    else next.set("filter", nextFilter);
    if (!nextQ.trim()) next.delete("q");
    else next.set("q", nextQ);
    setSearchParams(next, { replace: true });
  };

  const updateRecipe = (id: string, update: (recipe: IntegrationRecipeDraft) => IntegrationRecipeDraft) => {
    setRecipes((current) => current.map((recipe) => (recipe.id === id ? update(recipe) : recipe)));
    setValidations((current) => {
      const next = { ...current };
      delete next[id];
      return next;
    });
  };

  const validate = async (recipe: IntegrationRecipeDraft) => {
    setBusyId(recipe.id);
    setMessage(null);
    try {
      const result = await integrationPlatformClient.validateRecipe(recipe);
      setValidations((current) => ({ ...current, [recipe.id]: result }));
    } catch (error) {
      setMessage(
        await getApiErrorMessage(
          error,
          integrationsStatusText("integrations.status.automation.validateFailed", "자동화 검증에 실패했어요."),
        ),
      );
    } finally {
      setBusyId(null);
    }
  };

  const validateAllVisible = async () => {
    if (filteredRecipes.length === 0 || validatingAll) return;
    setValidatingAll(true);
    setMessage(null);
    try {
      const pairs = await Promise.all(
        filteredRecipes.map(async (recipe) => [recipe.id, await integrationPlatformClient.validateRecipe(recipe)] as const),
      );
      setValidations((current) => {
        const next = { ...current };
        for (const [id, res] of pairs) next[id] = res;
        return next;
      });
      const executableCount = pairs.filter(([, res]) => res.executable).length;
      setMessage(
        ko
          ? `${pairs.length}개 레시피 검증 완료 · 즉시 실행 가능 ${executableCount}개`
          : `Validated ${pairs.length} recipes · ${executableCount} executable`,
      );
    } catch (error) {
      setMessage(
        await getApiErrorMessage(
          error,
          integrationsStatusText("integrations.status.automation.validateFailed", "자동화 검증에 실패했어요."),
        ),
      );
    } finally {
      setValidatingAll(false);
    }
  };

  const exportCsv = () => {
    if (filteredRecipes.length === 0) return;
    const csv = buildAutomationRecipesCsv(filteredRecipes, ko);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `toonstudio-automation-recipes-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 500);
  };

  const save = () => {
    saveIntegrationRecipes(recipes, undefined, ownerKey);
    setMessage(ko ? "이 브라우저에 자동화 구성을 저장했어요." : "Automation recipes saved in this browser.");
  };

  return (
    <IntegrationPage
      scene="relay"
      title={ko ? "자동화" : "Automation"}
      action={definition && catalog ? { label: ko ? "구성 저장" : "Save recipes", icon: Save, onSelect: save } : undefined}
      more={definition && catalog ? [
        ...(recipes.length > 0 ? [{
          id: "automation-validate-all",
          label: validatingAll ? (ko ? "전체 검증 중" : "Validating all") : (ko ? "전체 검증" : "Validate all"),
          icon: Play,
          disabled: validatingAll || filteredRecipes.length === 0,
          onSelect: () => void validateAllVisible(),
        }] : []),
        { id: "automation-json", label: ko ? "JSON 내보내기" : "Export JSON", icon: Download, onSelect: () => downloadIntegrationJson("toonstudio-automation-recipes.json", recipes) },
        ...(recipes.length > 0 ? [{
          id: "automation-csv", label: ko ? "CSV 내보내기" : "Export CSV", icon: FileSpreadsheet, disabled: filteredRecipes.length === 0, onSelect: exportCsv,
        }] : []),
      ] : undefined}
      description={
        ko
          ? "제작 이벤트를 일정·파일·알림·게시 작업과 연결하고 활성화 전 공급자 설정을 검증해요."
          : "Connect production events to calendar, file, notification, and publishing actions with preflight validation."
      }
    >
      <div data-testid="automation-hub-root" data-ui-experience={level} className="[word-break:keep-all]">
        {!definition || !catalog ? (
          loadError ? (
            <ErrorState
              title={loadError}
              message={ko ? "서버 연결 상태를 확인한 뒤 다시 시도해 주세요." : "Check the server connection, then try again."}
              onRetry={retryLoad}
            />
          ) : (
            <LoadingState
              variant="skeleton"
              label={ko ? "자동화 구성을 불러오는 중" : "Loading automation setup"}
            />
          )
        ) : null}
        {definition && catalog ? (
          <>
            {recipes.length > 0 ? (
              <div className="mb-5 flex flex-wrap items-center justify-between gap-2 border-b border-line pb-4">
                <div role="group" aria-label={ko ? "레시피 상태 필터" : "Recipe status filter"} className="flex flex-wrap gap-1.5">
                  {([
                    ["all", ko ? "전체" : "All"],
                    ["enabled", ko ? "사용 중" : "Enabled"],
                    ["disabled", ko ? "꺼짐" : "Disabled"],
                  ] as const).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      data-testid={`automation-filter-${key}`}
                      aria-pressed={listFilter === key}
                      onClick={() => updateFilterParams({ filter: key })}
                      className={`inline-flex min-h-11 cursor-pointer items-center rounded-full border px-3 text-xs font-semibold transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all] ${
                        listFilter === key
                          ? "border-accent/60 bg-accent-soft text-accent"
                          : "border-line bg-panel text-fg-2 hover:border-accent/45 hover:text-fg"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <label className="relative min-w-0 flex-1 sm:max-w-xs">
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-fg-3" aria-hidden />
                  <QueryInput
                    type="search"
                    data-testid="automation-recipe-search"
                    value={searchQuery}
                    onChange={(event) => updateFilterParams({ q: event.target.value })}
                    placeholder={ko ? "이름·트리거·액션 검색" : "Search name, trigger, or action"}
                    aria-label={ko ? "이름·트리거·액션 검색" : "Search name, trigger, or action"}
                    className="min-h-11 w-full rounded-xl border border-line bg-canvas pl-8 pr-3 text-xs text-fg outline-none transition-colors duration-150 focus:border-accent motion-reduce:transition-none"
                  />
                </label>
              </div>
            ) : null}

            {message ? (
              <p className="mb-5 rounded-xl border border-line bg-panel p-3 text-sm text-fg-2 [word-break:keep-all]" role="status">
                {message}
              </p>
            ) : null}

            <section className="space-y-4" aria-labelledby="automation-recipes-heading">
              <h2 id="automation-recipes-heading" className="sr-only">
                {ko ? "자동화 레시피" : "Automation recipes"}
              </h2>
              {recipes.length === 0 ? (
                <ActionableEmptyState
                  icon={Workflow}
                  title={ko ? "아직 준비된 자동화 레시피가 없어요" : "No automation recipes yet"}
                  description={
                    ko
                      ? "서버에서 제공하는 레시피 템플릿이 아직 없어요. 공급자 연동 상태를 연동 센터에서 먼저 확인해 보세요."
                      : "No recipe templates are available from the server yet. Check provider connections in the integration center first."
                  }
                  primary={{ href: "/settings/integrations", label: ko ? "연동 센터 열기" : "Open integration center" }}
                />
              ) : filteredRecipes.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-line bg-card p-8 text-center [word-break:keep-all]">
                  <p className="text-sm text-fg-2">{ko ? "선택한 조건에 맞는 자동화 레시피가 없어요." : "No recipes match these filters."}</p>
                  <button
                    type="button"
                    onClick={() => updateFilterParams({ filter: "all", q: "" })}
                    className={buttonClass({ variant: "outline", size: "sm", className: "mt-3 min-h-11" })}
                  >
                    {ko ? "필터 초기화" : "Reset filters"}
                  </button>
                </div>
              ) : null}
              {filteredRecipes.map((recipe) => {
                const validation = validations[recipe.id];
                return (
                  <article key={recipe.id} className="rounded-2xl border border-line bg-card p-5">
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div className="flex items-start gap-3">
                        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
                          <Workflow size={18} aria-hidden />
                        </span>
                        <div className="min-w-0">
                          <input
                            aria-label={ko ? "자동화 이름" : "Recipe name"}
                            value={recipe.name}
                            onChange={(event) => {
                              const name = event.currentTarget.value;
                              updateRecipe(recipe.id, (current) => ({ ...current, name }));
                            }}
                            className="min-h-11 w-full max-w-md border-0 bg-transparent p-0 text-lg font-bold text-fg outline-none"
                          />
                          <p className="mt-1 text-xs text-fg-2 [word-break:keep-all]">
                            {ko ? "시작 조건: " : "Trigger: "}
                            <span className="font-semibold text-fg">{formatIntegrationEvent(recipe.trigger, ko)}</span>
                          </p>
                        </div>
                      </div>
                      <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm font-semibold text-fg-2">
                        <input
                          type="checkbox"
                          checked={recipe.enabled}
                          onChange={(event) => {
                            const enabled = event.currentTarget.checked;
                            updateRecipe(recipe.id, (current) => ({ ...current, enabled }));
                          }}
                          className="accent-accent"
                        />
                        {ko ? "사용" : "Enabled"}
                      </label>
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl bg-panel/60 px-3 py-2 text-xs text-fg-2">
                      <span className="font-semibold text-accent">{ko ? "시작 조건" : "Start"}: {formatIntegrationEvent(recipe.trigger, ko)}</span>
                      <svg viewBox="0 0 28 12" className="h-3 w-7 shrink-0 text-fg-3" aria-hidden="true">
                        <path d="M2 6 L24 6 M20 2 L24 6 L20 10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                      <span className="font-medium text-fg">
                        {ko ? "자동 작업" : "Actions"}: {recipe.actions.map((a) => formatIntegrationAction(a.type, ko)).join(" → ")}
                      </span>
                    </div>
                    <div className="mt-4 grid gap-3 lg:grid-cols-2 xl:grid-cols-3">
                      {recipe.actions.map((action, index) => {
                        const actionLabel = formatIntegrationAction(action.type, ko);
                        return (
                          <div key={`${action.type}-${index}`} className="rounded-xl bg-panel/60 p-3">
                            <p className="text-xs font-semibold text-fg-2">{actionLabel}</p>
                            <select
                              value={action.providerId}
                              aria-label={`${actionLabel} ${ko ? "연결 서비스" : "provider"}`}
                              onChange={(event) => {
                                const providerId = event.currentTarget.value;
                                updateRecipe(recipe.id, (current) => ({
                                  ...current,
                                  actions: current.actions.map((item, actionIndex) =>
                                    actionIndex === index ? { ...item, providerId } : item,
                                  ),
                                }));
                              }}
                              className="mt-2 min-h-11 w-full rounded-lg border border-line bg-canvas px-2 text-sm text-fg"
                            >
                              {providerOptions.map((provider) => (
                                <option key={provider.id} value={provider.id}>
                                  {provider.name} · {formatProviderStatus(provider.status, ko)}
                                </option>
                              ))}
                            </select>
                          </div>
                        );
                      })}
                    </div>
                    <div className="mt-5 flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        disabled={busyId === recipe.id || validatingAll}
                        onClick={() => void validate(recipe)}
                        className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-line px-3 text-sm font-semibold text-fg transition-colors duration-150 hover:border-accent hover:text-accent motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50 [word-break:keep-all]"
                      >
                        <Play size={15} aria-hidden />
                        {busyId === recipe.id ? (ko ? "검증 중" : "Validating") : (ko ? "실행 가능성 검증" : "Validate")}
                      </button>
                      {validation ? (
                        <span
                          className={`inline-flex items-center gap-1.5 text-sm font-semibold ${
                            validation.executable ? "text-good" : validation.valid ? "text-warn" : "text-danger"
                          }`}
                        >
                          <CheckCircle2 size={15} aria-hidden />
                          {validation.executable
                            ? (ko ? "실행 가능" : "Executable")
                            : validation.valid
                              ? (ko ? "구성은 유효하지만 공급자 설정 필요" : "Valid, provider setup required")
                              : (ko ? "구성 오류" : "Invalid")}
                        </span>
                      ) : null}
                    </div>
                    {validation && (validation.errors.length > 0 || validation.warnings.length > 0) ? (
                      <ul className="mt-4 space-y-1 text-xs text-fg-3 [word-break:keep-all]">
                        {[...validation.errors, ...validation.warnings].map((item) => (
                          <li key={item}>• {item}</li>
                        ))}
                      </ul>
                    ) : null}
                  </article>
                );
              })}
            </section>

            {recipes.length > 0 ? (
              <details
                data-testid="automation-pipeline-hud-disclosure"
                className="group/automation-pipeline mt-6 rounded-2xl border border-line bg-panel/50 px-3.5 py-1"
                open={pipelineHudOpen}
                onToggle={(event) => setPipelineHudOpen(event.currentTarget.open)}
              >
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold text-fg transition-colors duration-150 hover:text-accent [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [word-break:keep-all]">
                  <span className="inline-flex flex-wrap items-center gap-2">
                    <span>{ko ? "레시피 파이프라인 현황 · 오디오 브리핑" : "Recipe pipeline status & audio brief"}</span>
                    <span className="rounded-full bg-raised px-2 py-0.5 text-xs font-semibold text-fg-2 tabular-nums">
                      {recipes.length}
                    </span>
                  </span>
                  <ChevronDown
                    size={16}
                    aria-hidden="true"
                    className="shrink-0 text-fg-2 transition-transform duration-150 group-open/automation-pipeline:rotate-180 motion-reduce:transition-none"
                  />
                </summary>
                <div className="border-t border-line/70 pb-3 pt-3" {...{ [PAGE_EXTRAS_PANEL]: "" }}>
                  <AutomationRecipeVisualHud
                    recipes={recipes}
                    validations={validations}
                    className="mb-0 rounded-none border-0 bg-transparent p-0 sm:p-0"
                  />
                </div>
              </details>
            ) : null}
          </>
        ) : null}

        <div className="mt-6">
          <AtelierPageVisualHero
            testId="automation-hub-atelier-visual-hero"
            imageSrc={AUTOMATION_HERO.src}
            imageAlt={ko ? AUTOMATION_HERO.altKo : AUTOMATION_HERO.altEn}
            eyebrow={ko ? AUTOMATION_HERO.eyebrowKo : AUTOMATION_HERO.eyebrowEn}
            title={ko ? AUTOMATION_HERO.titleKo : AUTOMATION_HERO.titleEn}
            subtitle={ko ? AUTOMATION_HERO.subtitleKo : AUTOMATION_HERO.subtitleEn}
            chips={AUTOMATION_HERO.chips.map((chip) => ({
              label: ko ? chip.labelKo : chip.labelEn,
              value: ko ? chip.valueKo : chip.valueEn,
            }))}
            disclosureLabel={ko ? "사전 검증 안내 · 오디오 가이드" : "Preflight checks & audio guide"}
            disclosureCount={2}
          >
            <p className="m-0 [word-break:keep-all]">
              {ko
                ? "레시피는 현재 로그인한 계정 범위로 격리해 저장되며, 전체 검증과 JSON·CSV 내보내기로 변경 이력을 남길 수 있어요."
                : "Recipes are stored strictly per active account partition, with batch preflight checks and JSON/CSV archive export."}
            </p>
            {AUTOMATION_AUDIO_GUIDE ? (
              <div className="grid gap-2 border-t border-line pt-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-fg [word-break:keep-all]">
                    {ko ? AUTOMATION_AUDIO_GUIDE.titleKo : AUTOMATION_AUDIO_GUIDE.titleEn}
                  </span>
                  <button
                    type="button"
                    data-testid="automation-hub-guide-audio-toggle"
                    aria-pressed={audioOpen}
                    onClick={() => setAudioOpen((open) => !open)}
                    className={`${AUDIO_TOGGLE_BTN_CLASS} ${
                      audioOpen
                        ? "border-accent/60 bg-accent-soft text-accent"
                        : "border-line bg-panel text-fg hover:border-accent hover:bg-accent-soft hover:text-accent"
                    }`}
                  >
                    {audioOpen ? <X size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
                    <Headphones size={14} aria-hidden="true" />
                    <span>{audioOpen ? (ko ? "오디오 닫기" : "Close audio") : (ko ? "오디오 가이드 듣기" : "Listen to audio guide")}</span>
                  </button>
                </div>
                {audioOpen ? (
                  <audio
                    data-testid="automation-hub-guide-audio-player"
                    controls
                    preload="none"
                    src={AUTOMATION_AUDIO_GUIDE.src}
                    aria-label={ko ? AUTOMATION_AUDIO_GUIDE.titleKo : AUTOMATION_AUDIO_GUIDE.titleEn}
                    className="w-full"
                  >
                    <track
                      kind="captions"
                      src={AUTOMATION_AUDIO_GUIDE.captionsSrc}
                      srcLang={ko ? "ko" : "en"}
                      label={ko ? "오디오 가이드 자막" : "Audio guide captions"}
                      default
                    />
                  </audio>
                ) : null}
              </div>
            ) : null}
          </AtelierPageVisualHero>
        </div>
      </div>
    </IntegrationPage>
  );
}
