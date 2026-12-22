import { copyText } from "@/shared/lib/copy-text";
import {
  ArrowRight,
  Check,
  FileSpreadsheet,
  Headphones,
  Link2,
  Play,
  RefreshCw,
  Search,
  SearchX,
  X,
  Zap,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";

import {
  ATELIER_ECOSYSTEM_PAGE_HEROES_24,
  ATELIER_ECOSYSTEM_SHOWCASE_8,
  NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4,
} from "@/shared/audio/atelier-ecosystem-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { Container } from "@/shared/components/container";
import { TaskScreenNavigation } from "@/shared/components/task-screen-navigation";
import { useTaskScreen } from "@/shared/components/use-task-screen";
import { useI18n } from "@/shared/lib/i18n";

import {
  IntegrationError,
  IntegrationLoading,
  ProviderCard,
} from "./IntegrationUi";
import { categoryKeys, useIntegrationCopy } from "./integration-center-i18n";
import { IntegrationArtistGuide } from "./IntegrationArtistGuide";
import { IntegrationProviderVisualHud } from "./IntegrationProviderVisualHud";
import "./integration-center.css";
import { IntegrationRuntimeWorkbench } from "./IntegrationRuntimeWorkbench";
import { IpfsContentAddressPanel } from "./IpfsContentAddressPanel";
import type { IntegrationCategory, IntegrationProviderStatusKind } from "./integration-platform-types";
import { useIntegrationCatalog } from "./use-integration-catalog";
import { buildIntegrationProvidersCsv } from "./integration-providers-csv";

const INTEGRATION_HERO = ATELIER_ECOSYSTEM_PAGE_HEROES_24["integration-center"];
const WEBHOOK_CONSOLE_ART = ATELIER_ECOSYSTEM_SHOWCASE_8.find(
  (item) => item.id === "ecosystem-webhook-console",
);
const INTEGRATION_AUDIO_GUIDE = NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4.find(
  (item) => item.id === "guide-automation-developer-api",
);
const AUDIO_TOGGLE_BTN_CLASS =
  "inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all]";

const ALL = "all" as const;
type CategoryFilter = IntegrationCategory | typeof ALL;
type StatusFilter = IntegrationProviderStatusKind | typeof ALL;

const VALID_STATUSES: readonly IntegrationProviderStatusKind[] = [
  "ready",
  "manual",
  "configuration-required",
  "approval-required",
];

function parseStatusFilter(raw: string | null): StatusFilter {
  return raw && (VALID_STATUSES as readonly string[]).includes(raw)
    ? (raw as IntegrationProviderStatusKind)
    : ALL;
}

export function IntegrationCenterPage() {
  const text = useIntegrationCopy();
  const lang = useI18n((state) => state.lang);
  const ko = lang.startsWith("ko");
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const { activeScreen, navigateScreen } = useTaskScreen({ ids: ["providers", "runtime", "content", "guide"], defaultScreen: "providers" });
  const [summaryRequested, setSummaryRequested] = useState(false);
  const { catalog, error, loading, refresh } = useIntegrationCatalog(
    activeScreen === "providers" || (activeScreen === "guide" && summaryRequested),
  );

  const [query, setQuery] = useState(() => searchParams.get("q") ?? "");
  const [category, setCategory] = useState<CategoryFilter>(
    () => (searchParams.get("category") as CategoryFilter | null) ?? ALL,
  );
  const [status, setStatus] = useState<StatusFilter>(() => parseStatusFilter(searchParams.get("status")));
  const [execOnly, setExecOnly] = useState(() => searchParams.get("execOnly") === "1");
  const [linkCopied, setLinkCopied] = useState(false);
  const [linkCopyFailed, setLinkCopyFailed] = useState(false);
  const [audioOpen, setAudioOpen] = useState(false);

  useEffect(() => {
    const urlQ = searchParams.get("q");
    const urlCat = searchParams.get("category") as CategoryFilter | null;
    const urlStatus = parseStatusFilter(searchParams.get("status"));
    const urlExec = searchParams.get("execOnly") === "1";
    // Apply explicit filter parameters and preserve the draft when only the tab changes.
    if (urlQ !== null) setQuery(urlQ);
    if (urlCat) setCategory(urlCat);
    if (searchParams.has("status")) setStatus(urlStatus);
    if (searchParams.has("execOnly")) setExecOnly(urlExec);
  }, [searchParams]);

  const syncFilterUrl = (patch: {
    q?: string;
    category?: CategoryFilter;
    status?: StatusFilter;
    execOnly?: boolean;
  }) => {
    const nextQ = patch.q ?? query;
    const nextCat = patch.category ?? category;
    const nextStatus = patch.status ?? status;
    const nextExec = patch.execOnly ?? execOnly;
    const next = new URLSearchParams(searchParams);
    if (!nextQ.trim()) next.delete("q");
    else next.set("q", nextQ);
    if (nextCat === ALL) next.delete("category");
    else next.set("category", nextCat);
    if (nextStatus === ALL) next.delete("status");
    else next.set("status", nextStatus);
    if (!nextExec) next.delete("execOnly");
    else next.set("execOnly", "1");
    if (next.toString() !== searchParams.toString()) {
      setSearchParams(next, { replace: true });
    }
  };

  const visibleProviders = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase();
    return (catalog?.providers ?? []).filter((provider) => {
      if (category !== ALL && catalog?.categories.includes(category) && provider.category !== category) {
        return false;
      }
      if (status !== ALL && provider.status !== status) return false;
      if (execOnly && !provider.executable) return false;
      if (!normalized) return true;
      return [provider.name, provider.summary, provider.id, ...provider.capabilities]
        .join(" ")
        .toLocaleLowerCase()
        .includes(normalized);
    });
  }, [catalog, category, execOnly, query, status]);

  const counters = useMemo(() => {
    const providers = catalog?.providers ?? [];
    return {
      total: providers.length,
      ready: providers.filter((provider) => provider.status === "ready").length,
      manual: providers.filter((provider) => provider.status === "manual").length,
      pending: providers.filter((provider) => provider.status === "configuration-required" || provider.status === "approval-required").length,
    };
  }, [catalog]);

  const resetAllFilters = () => {
    setQuery("");
    setCategory(ALL);
    setStatus(ALL);
    setExecOnly(false);
    syncFilterUrl({ q: "", category: ALL, status: ALL, execOnly: false });
  };

  const copyFilteredLink = async () => {
    const copied = await copyText(`${window.location.origin}${location.pathname}${location.search}${location.hash}`);
    setLinkCopied(copied);
    setLinkCopyFailed(!copied);
    if (copied) window.setTimeout(() => setLinkCopied(false), 1800);
  };

  const exportCsv = () => {
    if (visibleProviders.length === 0) return;
    const csv = buildIntegrationProvidersCsv(visibleProviders, ko);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `toonstudio-integrations-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 500);
  };

  return (
    <Container size="standard" className="integration-desk">
      <header className="integration-desk-header" data-site-page-header-size="default">
        <h1>{text("title")}</h1>
        <TaskScreenNavigation label={text("toolMenu")} activeScreen={activeScreen} defaultScreen="providers" items={[
          { id: "providers", label: text("services") },
          { id: "guide", label: text("guide") },
          { id: "runtime", label: text("runtime") },
          { id: "content", label: text("content") },
        ]} />
      </header>
      {activeScreen === "guide" && (
        <IntegrationArtistGuide status={
          loading ? <IntegrationLoading message={text("loading")} /> :
          error ? <IntegrationError message={error} onRetry={() => { setSummaryRequested(true); refresh(); }} /> :
          catalog ? (
            <dl className="integration-guide-totals">
              {(["total", "ready", "manual", "pending"] as const).map((key) => (
                <div key={key}>
                  <dt>{text(key === "total" ? "all" : key)}</dt>
                  <dd>{counters[key]}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <button type="button" className="integration-desk-button" onClick={() => setSummaryRequested(true)}>
              <RefreshCw size={16} aria-hidden /> {text("checkStatus")}
            </button>
          )
        } />
      )}
      <div hidden={activeScreen !== "providers"}>
        {activeScreen === "providers" && (
          <>
            <button className="integration-desk-preview" type="button" onClick={() => navigateScreen("guide")}>
              <img src="/brand/ink-tide/storyboard-small.jpg" width={768} height={512} alt="" decoding="async" />
              <img src="/brand/ink-tide/sunset-small.jpg" width={768} height={512} alt="" decoding="async" />
              <span>
                <strong>Google Flow · Google AI Studio</strong>
                <span>{text("teaser")}</span>
              </span>
              <ArrowRight size={21} aria-hidden />
            </button>
            <div className="mb-4">
              <AtelierPageVisualHero
                testId="integration-center-atelier-visual-hero"
                imageSrc={INTEGRATION_HERO.src}
                imageAlt={ko ? INTEGRATION_HERO.altKo : INTEGRATION_HERO.altEn}
                eyebrow={ko ? INTEGRATION_HERO.eyebrowKo : INTEGRATION_HERO.eyebrowEn}
                title={ko ? INTEGRATION_HERO.titleKo : INTEGRATION_HERO.titleEn}
                subtitle={ko ? INTEGRATION_HERO.subtitleKo : INTEGRATION_HERO.subtitleEn}
                chips={INTEGRATION_HERO.chips.map((chip) => ({
                  label: ko ? chip.labelKo : chip.labelEn,
                  value: ko ? chip.valueKo : chip.valueEn,
                }))}
                disclosureLabel={ko ? "연동 구조 미리보기 · 오디오 가이드" : "Integration console preview & audio guide"}
                disclosureCount={2}
              >
                {WEBHOOK_CONSOLE_ART ? (
                  <div className="grid items-center gap-3 rounded-xl border border-line bg-card p-3 sm:grid-cols-[minmax(0,200px)_minmax(0,1fr)]">
                    <div className="overflow-hidden rounded-lg border border-line bg-panel">
                      <img
                        src={WEBHOOK_CONSOLE_ART.src}
                        alt={ko ? WEBHOOK_CONSOLE_ART.titleKo : WEBHOOK_CONSOLE_ART.titleEn}
                        width={WEBHOOK_CONSOLE_ART.width}
                        height={WEBHOOK_CONSOLE_ART.height}
                        loading="lazy"
                        decoding="async"
                        className="aspect-[4/3] w-full object-cover"
                      />
                    </div>
                    <div className="grid gap-1">
                      <span className="inline-flex w-fit rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-semibold text-accent">
                        {ko ? WEBHOOK_CONSOLE_ART.tagKo : WEBHOOK_CONSOLE_ART.tagEn}
                      </span>
                      <strong className="text-xs font-semibold text-fg">
                        {ko ? WEBHOOK_CONSOLE_ART.titleKo : WEBHOOK_CONSOLE_ART.titleEn}
                      </strong>
                    </div>
                  </div>
                ) : null}
                {INTEGRATION_AUDIO_GUIDE ? (
                  <div className="grid gap-2 rounded-xl border border-line bg-card p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-fg">
                        {ko ? INTEGRATION_AUDIO_GUIDE.titleKo : INTEGRATION_AUDIO_GUIDE.titleEn}
                      </span>
                      <button
                        type="button"
                        data-testid="integration-center-guide-audio-toggle"
                        aria-pressed={audioOpen}
                        onClick={() => setAudioOpen((open) => !open)}
                        className={`${AUDIO_TOGGLE_BTN_CLASS} ${
                          audioOpen
                            ? "border-accent bg-accent text-on-accent"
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
                        data-testid="integration-center-guide-audio-player"
                        controls
                        preload="none"
                        src={INTEGRATION_AUDIO_GUIDE.src}
                        aria-label={ko ? INTEGRATION_AUDIO_GUIDE.titleKo : INTEGRATION_AUDIO_GUIDE.titleEn}
                        className="w-full"
                      >
                        <track
                          kind="captions"
                          src={INTEGRATION_AUDIO_GUIDE.captionsSrc}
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
          </>
        )}
        {catalog && catalog.providers.length > 0 ? (
          <IntegrationProviderVisualHud providers={catalog.providers} />
        ) : null}
        <section className="integration-desk-filters">
          <div className="integration-desk-search">
            <label className="relative block">
              <span className="sr-only">{text("search")}</span>
              <Search className="pointer-events-none absolute left-3 top-3 text-fg-3" size={17} aria-hidden />
              <input
                value={query}
                onChange={(event) => {
                  const next = event.currentTarget.value;
                  setQuery(next);
                  syncFilterUrl({ q: next });
                }}
                placeholder={text("searchHint")}
                className="integration-desk-query"
              />
            </label>
            <select
              value={category}
              onChange={(event) => {
                const next = event.currentTarget.value as CategoryFilter;
                setCategory(next);
                syncFilterUrl({ category: next });
              }}
              className="integration-desk-select"
              aria-label={text("category")}
            >
              <option value={ALL}>{text("allCategories")}</option>
              {catalog?.categories.map((item) => (
                <option key={item} value={item}>{text(categoryKeys[item])}</option>
              ))}
            </select>
            <select
              value={status}
              onChange={(event) => {
                const next = event.currentTarget.value as StatusFilter;
                setStatus(next);
                syncFilterUrl({ status: next });
              }}
              className="integration-desk-select"
              aria-label={text("status")}
            >
              <option value={ALL}>{text("allStates")}</option>
              <option value="ready">{text("ready")}</option>
              <option value="manual">{text("manual")}</option>
              <option value="configuration-required">{text("configuration")}</option>
              <option value="approval-required">{text("approval")}</option>
            </select>
            <button
              type="button"
              onClick={refresh}
              className="integration-desk-button"
            >
              <RefreshCw size={16} aria-hidden /> {text("refresh")}
            </button>
          </div>

          <div className="integration-desk-tools">
            <button
              type="button"
              data-testid="integration-exec-only-toggle"
              aria-pressed={execOnly}
              onClick={() => {
                const next = !execOnly;
                setExecOnly(next);
                syncFilterUrl({ execOnly: next });
              }}
              className="integration-desk-button"
            >
              <Zap size={13} aria-hidden />
              {text("execution")}
            </button>
            <div className="integration-desk-export">
              <button
                type="button"
                data-testid="integration-copy-link"
                onClick={() => void copyFilteredLink()}
                className="integration-desk-button"
              >
                {linkCopied ? <Check size={14} aria-hidden /> : <Link2 size={14} aria-hidden />}
                {text(linkCopied ? "copiedLink" : "copyLink")}
              </button>
              {linkCopyFailed ? (
                <span role="status" className="text-xs text-fg-2">
                  {text("manualLink")}
                </span>
              ) : null}
              <button
                type="button"
                data-testid="integration-export-csv"
                disabled={visibleProviders.length === 0}
                onClick={exportCsv}
                className="integration-desk-button"
              >
                <FileSpreadsheet size={14} aria-hidden />
                {text("csv")}
              </button>
            </div>
          </div>
        </section>

        {loading ? <IntegrationLoading message={text("loading")} /> : null}
        {error ? <IntegrationError message={error} onRetry={refresh} /> : null}
        {catalog && visibleProviders.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-line bg-card px-6 py-12 text-center">
            <span className="mx-auto grid size-12 place-items-center rounded-full bg-raised text-fg-3">
              <SearchX size={22} aria-hidden />
            </span>
            <p className="mt-4 text-base font-bold text-fg">
              {text("empty")}
            </p>
            <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-fg-2">
              {text("tryReset")}
            </p>
            <button
              type="button"
              onClick={resetAllFilters}
              className="mt-5 inline-flex min-h-11 items-center rounded-xl bg-accent px-5 text-sm font-bold text-on-accent"
            >
              {text("reset")}
            </button>
          </div>
        ) : null}
        {catalog && visibleProviders.length > 0 ? (
          <section className="integration-desk-services" aria-label={text("serviceList")}>
            {visibleProviders.map((provider) => (
              <ProviderCard key={provider.id} provider={provider} />
            ))}
          </section>
        ) : null}
      </div>
      <section hidden={activeScreen !== "runtime"} aria-label={text("runtimeRegion")}>
        <IntegrationRuntimeWorkbench active={activeScreen === "runtime"} />
      </section>
      <section hidden={activeScreen !== "content"} aria-label={text("contentRegion")}>
        <IpfsContentAddressPanel />
      </section>
      <section
        data-testid="integration-gemini-subscription-banner"
        aria-labelledby="integration-gemini-subscription-heading"
        className="mt-6 flex flex-col gap-3 rounded-2xl border border-line bg-card p-4 sm:flex-row sm:items-center sm:justify-between [word-break:keep-all]"
      >
        <div className="min-w-0 space-y-1">
          <h2 id="integration-gemini-subscription-heading" className="text-sm font-bold text-fg">
            {ko ? "Gemini · Google AI 구독 제작 연결" : "Gemini & Google AI Subscription Workflow"}
          </h2>
          <p className="text-xs leading-5 text-fg-2">
            {ko
              ? "구독 한도를 직접 확인하고 체크리스트·Flow 제작 팩으로 이어가세요(계정 잔액이나 결제 설정을 조회하지 않아요)."
              : "Check your subscription allowances directly and continue with the checklist and Flow pack (does not query balances or billing settings)."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/studio/ai-lab#ai-credit-playbook"
            data-testid="integration-credit-playbook-link"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3.5 text-xs font-bold text-fg transition-[background-color,border-color,color,transform] duration-150 hover:bg-raised active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none [word-break:keep-all]"
          >
            <span>{ko ? "구독 혜택 활용 체크리스트" : "Subscription benefit checklist"}</span>
            <ArrowRight size={14} aria-hidden />
          </Link>
          <Link
            to="/showcase/promo"
            data-testid="integration-flow-pack-link"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-accent-soft px-3.5 text-xs font-bold text-accent transition-[background-color,border-color,color,transform] duration-150 hover:bg-accent-soft/80 active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none [word-break:keep-all]"
          >
            <span>{ko ? "Google Flow 제작 팩" : "Google Flow production pack"}</span>
            <ArrowRight size={14} aria-hidden />
          </Link>
        </div>
      </section>
      <nav aria-label={text("others")} className="integration-desk-related">
        <Link to="/automation">{text("automate")}</Link>
        <Link to="/publish">{text("publish")}</Link>
        <Link to="/developers">{text("developer")}</Link>
      </nav>
    </Container>
  );
}
