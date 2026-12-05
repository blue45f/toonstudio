import { Settings, Star, Sliders, SlidersHorizontal, ShieldCheck, Trash2, Check, Download, Upload, Clock, SearchX, UserCog, ChevronRight, RefreshCw, Languages, MonitorSmartphone, Database, LayoutGrid, Link2, FileSpreadsheet } from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";

import { SitePageHeader } from "@/domains/legal/public/site-page-header";
import { SiteTabPanel } from "@/domains/legal/public/site-section-tabs";
import { useSiteTabAnchors, useSiteTabs } from "@/domains/legal/public/site-tabs";

// account·settings·userProfile 사전은 셸 번들에서 분리돼 이 모듈 평가 시점에 동기 등록된다.
import "./account-i18n";
import { AccountMergeSettings } from "./AccountMergeSettings";
import { ConnectedAccountsSettings } from "./ConnectedAccountsSettings";
import { SettingsOverview } from "./SettingsOverview";
import { SettingsAdvancedGroup } from "./SettingsAdvancedGroup";
import { Choice, Row, SETTINGS_HASH_TABS, SETTINGS_TAB_PREFIX, SETTINGS_TABS, SavedToast, SettingsSearchAndRelatedPanel, useStateOnceHydrated } from "./SettingsPageSubSections";
import { initialSettingsAdvancedOpen, saveSettingsAdvancedOpen, settingsAdvancedGroup, toggleSettingsAdvancedGroup } from "./settings-surface-tiers";
import { DeleteAccountSection } from "./DeleteAccountSection";
import { NextgenLabSettingsSection } from "./NextgenLabSettingsSection";
import { LibraryBackupImport } from "./LibraryBackupImport";
import { AccountDataPortabilityPanel } from "./AccountDataPortabilityPanel";
import { useRegionSettingsSync } from "./use-region-settings-sync";

import { AppearanceSettings } from "@/shared/components/appearance/AppearanceSettings";
import { StudioInteractionSfxSettingsSection } from "@/domains/account/StudioInteractionSfxSettingsSection";
import { RevealOnScroll } from "@/shared/components/reveal-on-scroll";
import { RegionalPreferences } from "@/shared/components/RegionalPreferences";
import { useSiteExperienceMode } from "@/shared/components/site-experience/use-site-experience-mode";
import { Container } from "@/shared/components/section";
import { SectionArt } from "@/shared/components/section-art";
import { SectionNav, type SectionNavItem } from "@/shared/components/section-nav";
import { Switch } from "@/shared/components/ui/switch";
import { useI18n, useT } from "@/shared/lib/i18n";
import { VoiceGuideSettingsSection } from "@/shared/voice";
import { AmbientSettingsSection } from "@/shared/ambient";
import { translateBilingualValueForActiveLocale } from "@/shared/lib/i18n-bilingual-copy";
import { formatCount } from "@/shared/lib/utils";
import { useApp, useHydrated, type RatingScale } from "@/shared/lib/store";
import { getRememberFlag, setRememberFlag, clearAllRememberedFilters } from "@/shared/lib/use-remembered-filters";

const ChromeWasm64PerformancePanel = lazy(() => import("@/domains/creator/public/chrome-wasm64-performance-panel").then((m) => m.loadChromeWasm64PerformancePanel()));

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("SettingsPage", ko, en);

export interface SettingsLibrarySummaryCsvInput {
  exportedAt: string;
  ratingScale: RatingScale;
  experienceMode: string;
  ratings: Record<string, number>;
  reads: Record<string, string>;
  subscriptions: readonly string[];
  collections: ReadonlyArray<{ id: string; name?: string; titleIds?: readonly string[] }>;
  recentlyViewedCount: number;
  recentSearchesCount: number;
}

export function escapeSettingsCsvCell(raw: string): string {
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildSettingsLibrarySummaryCsv(input: SettingsLibrarySummaryCsvInput): string {
  const ratingEntries = Object.entries(input.ratings).sort(([a], [b]) => a.localeCompare(b));
  const readEntries = Object.entries(input.reads).sort(([a], [b]) => a.localeCompare(b));
  const rows: string[][] = [
    ["section", "itemKey", "value", "note"],
    ["summary", "exportedAt", input.exportedAt, "ISO-8601"],
    ["summary", "ratingScale", input.ratingScale, ""],
    ["summary", "experienceMode", input.experienceMode, ""],
    ["summary", "ratingsCount", String(ratingEntries.length), ""],
    ["summary", "readsCount", String(readEntries.length), ""],
    ["summary", "subscriptionsCount", String(input.subscriptions.length), ""],
    ["summary", "collectionsCount", String(input.collections.length), ""],
    ["summary", "recentlyViewedCount", String(input.recentlyViewedCount), ""],
    ["summary", "recentSearchesCount", String(input.recentSearchesCount), ""],
  ];

  for (const [titleId, score] of ratingEntries) rows.push(["rating", titleId, String(score), ""]);
  for (const [titleId, status] of readEntries) rows.push(["read", titleId, status, ""]);
  for (const titleId of input.subscriptions) rows.push(["subscription", titleId, "subscribed", ""]);
  for (const col of input.collections) rows.push(["collection", col.id, String(col.titleIds?.length ?? 0), col.name ?? ""]);
  return `\uFEFF${rows.map((cols) => cols.map(escapeSettingsCsvCell).join(",")).join("\r\n")}`;
}

export function SettingsPage() {
  const location = useLocation();
  const overview = new URLSearchParams(location.search).get("view") === "overview" && !location.hash;
  const hydrated = useHydrated();
  const experience = useSiteExperienceMode();
  const lang = useI18n((s) => s.lang);
  const userId = useApp((s) => s.userId);
  const setLang = useI18n((s) => s.setLang);
  const ratingScale = useApp((s) => s.ratingScale);
  const setRatingScale = useApp((s) => s.setRatingScale);
  const openAgeGate = useApp((s) => s.openAgeGate);
  const resetAll = useApp((s) => s.resetAll);
  const hydrateFromServer = useApp((s) => s.hydrateFromServer);
  const recentCount = useApp((s) => s.recentlyViewed.length);
  const clearRecentlyViewed = useApp((s) => s.clearRecentlyViewed);
  const recentSearchCount = useApp((s) => s.recentSearches.length);
  const clearRecentSearches = useApp((s) => s.clearRecentSearches);

  const [remember, setRemember] = useState(false);
  const [filtersCleared, setFiltersCleared] = useState(false);
  const [recentCleared, setRecentCleared] = useState(false);
  const [searchesCleared, setSearchesCleared] = useState(false);
  const [dataReset, setDataReset] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const linkCopiedTimer = useRef<number | undefined>(undefined);
  const t = useT();
  const { regionPreferences, regionStatus, regionMessage, retryRegionSync, changeRegionPreference } = useRegionSettingsSync({ lang, setLang, userId });
  const [saveNotice, setSaveNotice] = useState(false);
  const saveNoticeTimer = useRef<number | undefined>(undefined);
  const scaleOptions: { id: RatingScale; label: string }[] = [
    { id: "star", label: t("settings.rating.star") },
    { id: "ten", label: t("settings.rating.ten") },
    { id: "hundred", label: t("settings.rating.hundred") },
  ];

  // 로컬 설정 저장 피드백 — 토스트로 "저장됨"을 알린다.
  const flashSaved = useCallback(() => {
    setSaveNotice(true);
    window.clearTimeout(saveNoticeTimer.current);
    saveNoticeTimer.current = window.setTimeout(() => setSaveNotice(false), 2600);
  }, []);
  useEffect(
    () => () => {
      window.clearTimeout(saveNoticeTimer.current);
      window.clearTimeout(linkCopiedTimer.current);
    },
    [],
  );

  const { value: activeTab, select: selectTab, isMounted } = useSiteTabs({ ids: SETTINGS_TABS, fallback: "display", param: "view", serializeFallback: true });
  const { openAnchor } = useSiteTabAnchors(SETTINGS_HASH_TABS, activeTab, selectTab);
  const [showAll, setShowAll] = useState(false);
  const [audioOpen, setAudioOpen] = useState(() => location.hash === "#settings-voice");
  const [engineOpen, setEngineOpen] = useState(() => location.hash === "#settings-wasm64");

  useEffect(() => {
    if (location.hash === "#settings-voice") setAudioOpen(true);
    if (location.hash === "#settings-wasm64") setEngineOpen(true);
  }, [location.hash]);

  const handleOpenAnchor = useCallback(
    (anchor: string) => {
      setShowAll(false);
      if (anchor === "#settings-voice") setAudioOpen(true);
      if (anchor === "#settings-wasm64") setEngineOpen(true);
      openAnchor(anchor);
      if (anchor === "#settings-voice" || anchor === "#settings-wasm64") {
        requestAnimationFrame(() => {
          document.getElementById(anchor.slice(1))?.scrollIntoView?.({ block: "start", behavior: "auto" });
        });
      }
    },
    [openAnchor],
  );

  const copyCurrentSectionLink = useCallback(() => {
    const shareUrl = `${window.location.origin}${location.pathname}${location.search}${location.hash}`;
    void navigator.clipboard?.writeText?.(shareUrl);
    setLinkCopied(true);
    window.clearTimeout(linkCopiedTimer.current);
    linkCopiedTimer.current = window.setTimeout(() => setLinkCopied(false), 2200);
  }, [location.hash, location.pathname, location.search]);

  const previousOverview = useRef(overview);
  useEffect(() => {
    if (previousOverview.current === overview) return;
    previousOverview.current = overview;
    if (location.hash) return;
    const heading = document.getElementById("settings-page-title");
    heading?.setAttribute("tabindex", "-1");
    heading?.focus({ preventScroll: true });
  }, [overview, location.hash]);

  // 고급 설정 펼침 상태 — 일상 설정만 기본 노출하고, 펼침 선택은 이 기기에 기억한다.
  // 고급 섹션 앵커로 직접 들어온 경우(딥링크)에는 해당 그룹이 열린 채로 시작한다.
  const [advancedOpen, setAdvancedOpen] = useState<readonly string[]>(() => {
    try {
      return initialSettingsAdvancedOpen(
        typeof window === "undefined" ? null : window.localStorage,
        typeof window === "undefined" ? "" : window.location.hash,
      );
    } catch {
      return [];
    }
  });
  const displayAdvancedMeta = settingsAdvancedGroup("display-advanced");
  const dataAdvancedMeta = settingsAdvancedGroup("data-advanced");
  const accountAdvancedMeta = settingsAdvancedGroup("account-advanced");
  const toggleAdvancedGroup = useCallback(
    (groupId: string) => {
      setAdvancedOpen((current) => {
        const next = toggleSettingsAdvancedGroup(current, groupId);
        try {
          saveSettingsAdvancedOpen(
            typeof window === "undefined" ? null : window.localStorage,
            next,
          );
        } catch {
          // 위와 동일 — 세션 상태만으로 충분하다.
        }
        return next;
      });
    },
    [],
  );
  const tabs = useMemo<readonly SectionNavItem[]>(
    () => [
      { id: "display", icon: MonitorSmartphone, label: bi("화면·음성", "Display & voice") },
      { id: "region", icon: Languages, label: bi("지역·필터", "Region & filters") },
      { id: "age", icon: ShieldCheck, label: t("settings.section.age") },
      { id: "data", icon: Database, label: t("settings.section.data") },
      { id: "account", icon: UserCog, label: t("settings.section.account") },
    ],
    [t],
  );
  // 공용 SectionNav(표준 S-2)는 문자열 id로 알려 주므로 알려진 탭 id만 상태로 되돌린다.
  const selectNavTab = useCallback((id: string) => {
    const next = SETTINGS_TABS.find((tab) => tab === id);
    if (next) {
      setShowAll(false);
      selectTab(next);
    }
  }, [selectTab]);

  // 내 서재(별점·읽음·구독·컬렉션)는 이 브라우저에만 저장되므로 JSON 백업으로 내보내기/가져오기 지원.
  const doExport = () => {
    const s = useApp.getState();
    const payload = {
      _app: "toonstudio-library",
      version: 1,
      exportedAt: new Date().toISOString(),
      ratings: s.ratings,
      reads: s.reads,
      subscriptions: s.subscriptions,
      reviews: s.reviews,
      likedReviews: s.likedReviews,
      collections: s.collections,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `toonstudio-library-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.append(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const doExportCsv = () => {
    const s = useApp.getState();
    const nowIso = new Date().toISOString();
    const csv = buildSettingsLibrarySummaryCsv({
      exportedAt: nowIso,
      ratingScale: s.ratingScale,
      experienceMode: experience.mode,
      ratings: s.ratings,
      reads: s.reads,
      subscriptions: s.subscriptions,
      collections: s.collections,
      recentlyViewedCount: s.recentlyViewed.length,
      recentSearchesCount: s.recentSearches.length,
    });
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `toonstudio-library-summary-${nowIso.slice(0, 10)}.csv`;
    document.body.append(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    flashSaved();
  };

  // 클라이언트에서만 localStorage 기반 선호값 반영.
  useStateOnceHydrated(hydrated, () => setRemember(getRememberFlag()));

  const toggleRemember = () => {
    const next = !remember;
    setRemember(next);
    setRememberFlag(next);
    if (!next) setFiltersCleared(true);
    flashSaved();
  };
  const clearFilters = () => {
    clearAllRememberedFilters();
    setRemember(false);
    setFiltersCleared(true);
    flashSaved();
  };
  const doReset = () => {
    resetAll();
    setDataReset(true);
    setConfirmReset(false);
    flashSaved();
  };

  return (
    <Container size="default" className="py-6 sm:py-14">
      <div className="max-w-3xl">
      <SitePageHeader
        surface="plain"
        className="mb-6"
        icon={Settings}
        eyebrow={t("settings.eyebrow")}
        title={t("settings.title")}
        titleId="settings-page-title"
        description={overview ? bi("바꾸려는 항목을 고르세요.", "Choose what you want to change.") : t("settings.subtitle")}
        aside={
          <SectionArt
            image="studio-lobby"
            className="aspect-[16/10] w-full rounded-2xl border border-line object-cover"
          />
        }
        asideClassName="hidden lg:block"
      />

      {overview ? <SettingsOverview items={tabs} /> : null}
      <SettingsSearchAndRelatedPanel
        advancedOpen={advancedOpen}
        toggleAdvancedGroup={toggleAdvancedGroup}
        openAnchor={handleOpenAnchor}
      />
      </div>

      <div hidden={overview}>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Link
          to={`${location.pathname}?${(() => { const next = new URLSearchParams(location.search); next.set("view", "overview"); return next.toString(); })()}`}
          className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-line px-4 text-sm font-semibold text-fg-2 transition-colors duration-150 hover:border-line-strong hover:text-fg [word-break:keep-all] motion-reduce:transition-none"
        >
          {bi("설정 목록으로", "All settings")}
        </Link>
        <button
          type="button"
          data-testid="settings-view-all-toggle"
          aria-pressed={showAll}
          onClick={() => setShowAll((prev) => !prev)}
          className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-4 text-sm font-semibold transition-colors duration-150 [word-break:keep-all] motion-reduce:transition-none ${
            showAll
              ? "border-accent bg-accent-soft text-accent"
              : "border-line bg-card/70 text-fg-2 hover:border-line-strong hover:text-fg"
          }`}
        >
          <LayoutGrid size={15} strokeWidth={1.6} aria-hidden="true" />
          {showAll ? bi("탭으로 보기", "Switch to tabs") : bi("전체 보기", "View all")}
        </button>
        <button
          type="button"
          data-testid="settings-copy-section-link"
          onClick={copyCurrentSectionLink}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card/70 px-4 text-sm font-semibold text-fg-2 transition-colors duration-150 hover:border-line-strong hover:text-fg [word-break:keep-all] motion-reduce:transition-none"
        >
          {linkCopied ? <Check size={15} className="text-good" aria-hidden="true" /> : <Link2 size={15} aria-hidden="true" />}
          {linkCopied ? bi("탭 주소 복사됨", "Tab link copied") : bi("현재 탭 주소 복사", "Copy tab link")}
        </button>
      </div>
      {/* 직접 주소·검색·앵커가 선택한 설정 영역만 연다. 전체 보기를 켜면 다섯 영역을 한 화면에 모아 본다. */}
      <div className="md:grid md:grid-cols-[12rem_minmax(0,1fr)] md:items-start md:gap-5 lg:grid lg:grid-cols-[13.5rem_minmax(0,1fr)] lg:items-start lg:gap-6">
      <SectionNav
        mode="tabs"
        className="mb-6 md:sticky md:top-[5.5rem] md:mb-0 md:flex md:flex-col md:gap-1 md:overflow-visible md:rounded-xl md:border md:border-line md:bg-panel md:p-2.5 lg:mb-0 [&_button]:md:min-h-11 [&_button]:md:w-full [&_button]:md:flex-row [&_button]:md:justify-start [&_button]:md:rounded-lg [&_button]:md:px-2.5 [&_button]:md:py-1.5 [&_button]:md:text-left"
        items={tabs}
        value={activeTab}
        onChange={selectNavTab}
        label={bi("설정 영역", "Settings areas")}
        idPrefix={SETTINGS_TAB_PREFIX}
      />
      <div className="min-w-0 max-w-3xl">

      <SiteTabPanel idPrefix={SETTINGS_TAB_PREFIX} id="display" active={showAll || activeTab === "display"} mounted={showAll || isMounted("display")} className={showAll ? "mb-8 border-b border-line/60 pb-8" : undefined}>
      <RevealOnScroll variant="fade">
      <div id="settings-display" className="scroll-mt-28">
        <section className="mb-5 rounded-2xl border border-line bg-panel/40 p-5" aria-labelledby="appearance-heading">
          <h2 id="appearance-heading" className="mb-4 text-base font-semibold [word-break:keep-all]">
            {lang.startsWith("ko") ? "디자인 테마" : "Design themes"}
          </h2>
          <AppearanceSettings />
        </section>

        {/* 표시 설정 */}
        <section className="rounded-2xl border border-line bg-panel/40 px-5" aria-label={t("settings.section.display")}>
          <div id="settings-effects" className="scroll-mt-28 border-b border-line/60">
            <Row icon={Sliders}
              title={lang.startsWith("ko") ? "화면 효과" : "Appearance"}
              desc={lang.startsWith("ko") ? "화려한 색채와 차분한 화면 중에서 고르세요. 스튜디오 화면은 바뀌지 않아요." : "Choose a vivid or calm appearance. Studio remains unchanged."}>
              <Choice options={[
                { id: "vivid", label: lang.startsWith("ko") ? "화려하게" : "Vivid" },
                { id: "calm", label: lang.startsWith("ko") ? "차분하게" : "Calm" },
              ]} value={experience.mode} label={lang.startsWith("ko") ? "화면 효과" : "Appearance"} onChange={(next) => { experience.setMode(next); flashSaved(); }} />
            </Row>
          </div>
          <div id="settings-scale" className="scroll-mt-28">
            <Row icon={Star} title={t("settings.rating.title")} desc={t("settings.rating.desc")}>
              <Choice options={scaleOptions} value={ratingScale} label={t("settings.rating.title")} onChange={(next) => { setRatingScale(next); flashSaved(); }} />
            </Row>
          </div>
        </section>
      </div>
      </RevealOnScroll>

      {/* 효과음·읽어주기와 메모리64 성능 진단은 필요할 때만 펼쳐 첫 화면 스크롤을 줄인다. */}
      <SettingsAdvancedGroup
        id="display-audio"
        title={bi("소리 · 읽어주기 설정", "Sound effects & narration")}
        description={bi("클릭·드로잉 효과음 볼륨과 화면 읽어주기 나레이션을 조절해요.", "Adjust interaction sound effects and narration.")}
        open={audioOpen}
        onToggle={() => setAudioOpen((prev) => !prev)}
      >
        <div className="space-y-4 py-3">
          <StudioInteractionSfxSettingsSection />
          <div id="settings-voice" className="scroll-mt-28">
            <VoiceGuideSettingsSection />
          </div>
        </div>
      </SettingsAdvancedGroup>

      <SettingsAdvancedGroup
        id="display-engine"
        title={bi("성능 · 메모리64 가속", "Performance & Memory64 boost")}
        description={bi("브라우저 WebGPU·메모리64 캔버스 가속 진단과 벤치마크를 확인해요.", "Inspect WebGPU and Memory64 acceleration diagnostics.")}
        open={engineOpen}
        onToggle={() => setEngineOpen((prev) => !prev)}
      >
        <div id="settings-wasm64" className="scroll-mt-28 py-3">
          <Suspense
            fallback={
              <section
                className="rounded-2xl border border-line bg-panel/40 p-5"
                aria-label={bi("초고속 엔진 · 메모리64 가속 불러오는 중", "Loading Turbo Engine · Memory64 panel")}
              >
                <span className="skeleton block h-5 w-48 rounded" aria-hidden />
                <span className="skeleton mt-2 block h-4 w-72 max-w-full rounded" aria-hidden />
              </section>
            }
          >
            <ChromeWasm64PerformancePanel />
          </Suspense>
        </div>
      </SettingsAdvancedGroup>

      {displayAdvancedMeta ? (
        <SettingsAdvancedGroup
          id={displayAdvancedMeta.id}
          title={bi(...displayAdvancedMeta.title)}
          description={bi(...displayAdvancedMeta.description)}
          open={advancedOpen.includes(displayAdvancedMeta.id)}
          onToggle={() => toggleAdvancedGroup(displayAdvancedMeta.id)}
        >
          <div id="settings-ambient" className="scroll-mt-28">
            <AmbientSettingsSection />
          </div>

          <div id="settings-nextgen" className="mt-2 scroll-mt-28">
            <NextgenLabSettingsSection />
          </div>
        </SettingsAdvancedGroup>
      ) : null}

      </SiteTabPanel>

      <SiteTabPanel idPrefix={SETTINGS_TAB_PREFIX} id="region" active={showAll || activeTab === "region"} mounted={showAll || isMounted("region")} className={showAll ? "mb-8 border-b border-line/60 pb-8" : undefined}>
      <RevealOnScroll variant="fade">
      <div id="settings-region" className="scroll-mt-28">
        {regionStatus === "loading" ? (
          <div className="rounded-2xl border border-line bg-panel/40 p-5" role="status">
            <span className="skeleton block h-5 w-36 rounded" aria-hidden />
            <span className="skeleton mt-2 block h-4 w-72 max-w-full rounded" aria-hidden />
            <div className="mt-4 grid gap-4 sm:grid-cols-2" aria-hidden>
              {[0, 1, 2, 3].map((index) => (
                <span key={index} className="skeleton block h-11 rounded-xl" />
              ))}
            </div>
            <span className="sr-only">{bi("지역 설정을 불러오는 중…", "Loading region settings…")}</span>
          </div>
        ) : (
          <RegionalPreferences
            value={regionPreferences}
            disabled={regionStatus === "saving"}
            saved={regionStatus === "saved"}
            message={regionStatus === "error" ? null : regionMessage}
            onChange={changeRegionPreference}
          />
        )}
        {regionStatus === "error" && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-bad/30 bg-bad/5 px-4 py-3" role="alert">
            <p className="text-sm text-bad">{regionMessage}</p>
            <button
              type="button"
              onClick={retryRegionSync}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line px-3 text-sm font-semibold text-fg-2 transition-colors hover:bg-raised"
            >
              <RefreshCw size={14} aria-hidden />
              {bi("다시 시도", "Retry")}
            </button>
          </div>
        )}
      </div>
      </RevealOnScroll>

      {/* 필터 */}
      <RevealOnScroll variant="fade">
      <div id="settings-filters" className="mt-8 scroll-mt-28">
        <h2 className="mb-2 text-sm font-semibold text-fg-2">{t("settings.section.filters")}</h2>
        <section className="rounded-2xl border border-line bg-panel/40 px-5" aria-label={t("settings.section.filters")}>
          <Row
            icon={SlidersHorizontal}
            title={t("settings.filters.remember")}
            desc={t("settings.filters.remember.desc")}
          >
            <Switch
              checked={hydrated && remember}
              aria-label={t("settings.filters.remember")}
              onCheckedChange={toggleRemember}
              disabled={!hydrated}
            />
          </Row>
          <Row
            icon={Trash2}
            title={t("settings.filters.clear")}
            desc={t("settings.filters.clear.desc")}
          >
            <button
              type="button"
              onClick={clearFilters}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-sm font-medium text-fg-2 transition-colors hover:bg-raised hover:text-fg"
            >
              {filtersCleared ? <Check size={14} className="text-good" /> : <Trash2 size={14} />}
              {filtersCleared ? t("settings.data.clear") : t("settings.filters.clearNow")}
            </button>
          </Row>
        </section>
      </div>
      </RevealOnScroll>

      </SiteTabPanel>

      <SiteTabPanel idPrefix={SETTINGS_TAB_PREFIX} id="age" active={showAll || activeTab === "age"} mounted={showAll || isMounted("age")} className={showAll ? "mb-8 border-b border-line/60 pb-8" : undefined}>
      {/* 연령 확인 */}
      <RevealOnScroll variant="fade">
      <div id="settings-age" className="scroll-mt-28">
        <h2 className="mb-2 text-sm font-semibold text-fg-2">{t("settings.section.age")}</h2>
        <section className="rounded-2xl border border-line bg-panel/40 px-5" aria-label={t("settings.section.age")}>
          <Row
            icon={ShieldCheck}
            title={t("settings.age.title")}
            desc="청소년보호법 제16조에 따라 공인 본인확인(PASS·아이핀 등) 연동 전에는 19세 이상 이용가 작품의 표지와 상세 정보를 노출하지 않습니다."
          >
            <button
              type="button"
              onClick={openAgeGate}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-raised px-3 py-1.5 text-sm font-medium text-fg-2 transition-colors hover:bg-panel hover:text-fg"
            >
              19세 이상 차단 안내
            </button>
          </Row>
        </section>
      </div>
      </RevealOnScroll>

      </SiteTabPanel>

      <SiteTabPanel idPrefix={SETTINGS_TAB_PREFIX} id="data" active={showAll || activeTab === "data"} mounted={showAll || isMounted("data")} className={showAll ? "mb-8 border-b border-line/60 pb-8" : undefined}>
      {/* 내 데이터 */}
      <RevealOnScroll variant="fade">
      <div id="settings-data" className="scroll-mt-28">
        <h2 className="mb-2 text-sm font-semibold text-fg-2">{t("settings.section.data")}</h2>
        <section className="rounded-2xl border border-line bg-panel/40 px-5" aria-label={t("settings.section.data")}>
          <Row icon={Download} title={t("settings.data.export")} desc={t("settings.data.exportDesc")}>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={doExport}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-sm font-medium text-fg-2 transition-colors hover:bg-raised [word-break:keep-all]"
              >
                <Download size={14} /> {t("settings.data.export")}
              </button>
              <button
                type="button"
                data-testid="settings-export-library-csv"
                onClick={doExportCsv}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-sm font-medium text-fg-2 transition-colors hover:bg-raised [word-break:keep-all]"
              >
                <FileSpreadsheet size={14} aria-hidden="true" />
                {bi("서재 요약 CSV", "Library summary CSV")}
              </button>
            </div>
          </Row>
          <AccountDataPortabilityPanel
            userId={typeof userId === "string" && userId ? userId : null}
            locale={lang.toLowerCase().startsWith("ko") ? "ko" : "en"}
          />
          <Row icon={Upload} title={t("settings.data.import")} desc={t("settings.data.importDesc")}>
            <LibraryBackupImport onRestore={hydrateFromServer} locale={lang.toLowerCase().startsWith("ko") ? "ko" : "en"} ownerId={userId} />
          </Row>
          </section>
          {dataAdvancedMeta ? (
            <SettingsAdvancedGroup
              id={dataAdvancedMeta.id}
              title={bi(...dataAdvancedMeta.title)}
              description={bi(...dataAdvancedMeta.description)}
              open={advancedOpen.includes(dataAdvancedMeta.id)}
              onToggle={() => toggleAdvancedGroup(dataAdvancedMeta.id)}
            >
              <section className="px-0" aria-label={bi(...dataAdvancedMeta.title)}>
          <Row
            icon={Clock}
            title={t("settings.data.recent")}
            desc={`${t("settings.data.recentDesc")}${
              recentCount > 0 ? ` (${t("settings.data.now")} ${formatCount(recentCount, lang)})` : ""
            }`}
          >
            {recentCleared ? (
              <span className="inline-flex items-center gap-1.5 text-sm font-medium text-good">
                <Check size={14} /> {t("settings.data.clear")}
              </span>
            ) : (
              <button
                type="button"
                disabled={recentCount === 0}
                onClick={() => {
                  clearRecentlyViewed();
                  setRecentCleared(true);
                  flashSaved();
                }}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-sm font-medium text-fg-2 transition-colors hover:bg-raised disabled:opacity-40 disabled:hover:bg-transparent"
              >
                <Clock size={14} /> {t("settings.data.recent")}
              </button>
            )}
          </Row>
          <Row
            icon={SearchX}
            title={t("settings.data.search")}
            desc={`${t("settings.data.searchDesc")}${
              recentSearchCount > 0 ? ` (${t("settings.data.now")} ${formatCount(recentSearchCount, lang)})` : ""
            }`}
          >
            {searchesCleared ? (
              <span className="inline-flex items-center gap-1.5 text-sm font-medium text-good">
                <Check size={14} /> {t("settings.data.clear")}
              </span>
            ) : (
              <button
                type="button"
                disabled={recentSearchCount === 0}
                onClick={() => {
                  clearRecentSearches();
                  setSearchesCleared(true);
                  flashSaved();
                }}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-sm font-medium text-fg-2 transition-colors hover:bg-raised disabled:opacity-40 disabled:hover:bg-transparent"
              >
                <SearchX size={14} /> {t("settings.data.search")}
              </button>
            )}
          </Row>
          <Row
            icon={Trash2}
            title={t("settings.data.reset")}
            desc={t("settings.data.resetDesc")}
          >
            {dataReset ? (
              <span className="inline-flex items-center gap-1.5 text-sm font-medium text-good">
                <Check size={14} /> {t("settings.data.cleared")}
              </span>
            ) : confirmReset ? (
              <span className="inline-flex items-center gap-2">
                <button
                  type="button"
                  onClick={doReset}
                  className="inline-flex min-h-11 items-center rounded-lg bg-bad px-3 py-1.5 text-sm font-semibold text-on-accent transition-opacity hover:opacity-90"
                >
                  {t("settings.data.confirmDelete")}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="inline-flex min-h-11 items-center rounded-lg border border-line px-3 py-1.5 text-sm font-medium text-fg-2 hover:bg-raised"
                >
                  {t("settings.data.cancel")}
                </button>
              </span>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-bad/50 px-3 py-1.5 text-sm font-medium text-bad transition-colors hover:bg-bad/10"
              >
                <Trash2 size={14} /> {t("settings.data.confirmReset")}
              </button>
            )}
          </Row>
          <p className="border-t border-line/60 px-1 py-3 text-xs leading-5 text-fg-3">
            {bi(
              "초기화 범위는 서재 활동 데이터(별점, 리뷰, 읽음 상태, 구독, 컬렉션, 최근 기록)뿐이에요. 테마, 언어, 알림 같은 환경설정과 연령 확인 상태, 계정 정보는 그대로 남아요.",
              "This reset only covers library activity data (ratings, reviews, read state, subscriptions, collections, recent history). Preferences such as theme, language and notifications, your age-verification state, and your account stay as they are.",
            )}
          </p>
              </section>
            </SettingsAdvancedGroup>
          ) : null}
      </div>
      </RevealOnScroll>

      </SiteTabPanel>

      <SiteTabPanel idPrefix={SETTINGS_TAB_PREFIX} id="account" active={showAll || activeTab === "account"} mounted={showAll || isMounted("account")}>
      {/* 계정 */}
      <RevealOnScroll variant="fade">
      <div id="account-security" className="scroll-mt-28">
        <h2 className="mb-2 text-sm font-semibold text-fg-2">{t("settings.section.account")}</h2>
        <section
          aria-label={t("settings.section.account")}
          className="rounded-2xl border border-line bg-panel/40 px-5"
        >
          <Row
            icon={UserCog}
            title={t("settings.account.title")}
            desc={t("settings.account.desc")}
          >
            <Link
              to="/me"
              className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line px-3 py-1.5 text-sm font-medium text-fg-2 transition-colors hover:bg-raised hover:text-fg"
            >
              {t("settings.account.toProfile")} <ChevronRight size={14} />
            </Link>
          </Row>
        </section>
        {accountAdvancedMeta ? (
          <SettingsAdvancedGroup
            id={accountAdvancedMeta.id}
            title={bi(...accountAdvancedMeta.title)}
            description={bi(...accountAdvancedMeta.description)}
            open={advancedOpen.includes(accountAdvancedMeta.id)}
            onToggle={() => toggleAdvancedGroup(accountAdvancedMeta.id)}
          >
            <ConnectedAccountsSettings
              userId={typeof userId === "string" && userId ? userId : null}
            />
            <AccountMergeSettings
              userId={typeof userId === "string" && userId ? userId : null}
            />
          </SettingsAdvancedGroup>
        ) : null}
        {/* 탈퇴는 프로필 편집(/me)에서 분리해 계정 목적지에 모은다. */}
        <div className="mt-6">
          <DeleteAccountSection
            userId={typeof userId === "string" && userId ? userId : null}
          />
        </div>
      </div>
      </RevealOnScroll>
      </SiteTabPanel>
      </div>
      </div>
      </div>
      <SavedToast visible={saveNotice} message={t("settings.filters.saved")} />
    </Container>
  );
}
