import { ArrowRight, ChevronDown, Star, SlidersHorizontal, ShieldCheck, Trash2, Check, Download, Upload, Clock, SearchX, UserCog, ChevronRight, RefreshCw, LayoutGrid, Link2, Search, FileSpreadsheet } from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";

import { SiteTabPanel } from "@/domains/legal/public/site-section-tabs";
import { useSiteTabAnchors, useSiteTabs } from "@/domains/legal/public/site-tabs";

// account·settings·userProfile 사전은 셸 번들에서 분리돼 이 모듈 평가 시점에 동기 등록된다.
import "./account-i18n";
import "./settings-workspace.css";
import { AccountMergeSettings } from "./AccountMergeSettings";
import { ConnectedAccountsSettings } from "./ConnectedAccountsSettings";
import { SettingsAdvancedGroup } from "./SettingsAdvancedGroup";
import {
  SettingsAiPrivacyDisclosure,
  SettingsQuickCards,
  SettingsRelatedLinksDisclosure,
} from "./SettingsFirstScreenSections";
import { Choice, RELATED_SETTINGS, Row, SETTINGS_HASH_TABS, SETTINGS_TAB_PREFIX, SETTINGS_TABS, SavedStatus, SettingsSearchPanel, useStateOnceHydrated } from "./SettingsPageSubSections";
import type { SettingsTab } from "./SettingsPageSubSections";
import { SettingsLookPanel } from "./SettingsLookPanel";
import { SettingsTileTabs } from "./SettingsTileTabs";
import type { SettingsTileTab } from "./SettingsTileTabs";
import "./account-scene.css";
import { initialSettingsAdvancedOpen, saveSettingsAdvancedOpen, settingsAdvancedGroup, settingsDeepLinkGroup, toggleSettingsAdvancedGroup } from "./settings-surface-tiers";
import { DeleteAccountSection } from "./DeleteAccountSection";
import { ExperimentalFeatureSettingsSection } from "./ExperimentalFeatureSettingsSection";
import { LibraryBackupImport } from "./LibraryBackupImport";
import { AccountDataPortabilityPanel } from "./AccountDataPortabilityPanel";
import { buildSettingsLibrarySummaryCsv } from "./settings-library-csv";
import { useRegionSettingsSync } from "./use-region-settings-sync";
import { SettingsDataFootprintVisualHud } from "./settings-visual/SettingsDataFootprintVisualHud";
import { SettingsResetScope } from "./settings-visual/SettingsResetScope";

import { resolveAtelierHorizonHeroLocale } from "@/shared/audio/atelier-horizon-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { AppearanceSettings } from "@/shared/components/appearance/AppearanceSettings";
import { StudioPaperComfortToggle } from "@/domains/creator/public/studio-paper-comfort";
import { StudioInteractionSfxSettingsSection } from "@/domains/account/StudioInteractionSfxSettingsSection";
import { RegionalPreferences } from "@/shared/components/RegionalPreferences";
import { useSiteExperienceMode } from "@/shared/components/site-experience/use-site-experience-mode";
import { Container } from "@/shared/components/section";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import { Switch } from "@/shared/components/ui/switch";
import { useI18n, useT } from "@/shared/lib/i18n";
import { VoiceGuideSettingsSection } from "@/shared/voice";
import { AmbientSettingsSection } from "@/shared/ambient";
import { translateBilingualValueForActiveLocale } from "@/shared/lib/i18n-bilingual-copy";
import { formatCount } from "@/shared/lib/utils";
import { useApp, useHydrated, type RatingScale } from "@/shared/lib/store";
import { getRememberFlag, setRememberFlag, clearAllRememberedFilters } from "@/shared/lib/use-remembered-filters";

const ChromeWasm64PerformancePanel = lazy(() => import("@/domains/creator/public/chrome-wasm64-performance-panel").then((m) => m.loadChromeWasm64PerformancePanel()));

const RELATED_SETTINGS_GROUPS: Readonly<Record<string, string>> = {
  "/membership": "account",
  "/membership/usage": "account",
  "/settings/ai": "connections",
  "/settings/api-keys": "connections",
  "/settings/integrations": "connections",
  "/settings/notifications": "workspace",
  "/settings/role": "workspace",
};

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("SettingsPage", ko, en);

export function SettingsPage() {
  const location = useLocation();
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
  const ratingsCount = useApp((s) => Object.keys(s.ratings).length);
  const readsCount = useApp((s) => Object.keys(s.reads).length);
  const subscriptionsCount = useApp((s) => Object.values(s.subscriptions).filter(Boolean).length);
  const reviewsCount = useApp((s) => Object.keys(s.reviews).length);
  const collectionsCount = useApp((s) => s.collections.length);

  const [remember, setRemember] = useState(false);
  const [filtersCleared, setFiltersCleared] = useState(false);
  const [recentCleared, setRecentCleared] = useState(false);
  const [searchesCleared, setSearchesCleared] = useState(false);
  const [dataReset, setDataReset] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const linkCopied = copyState === "copied";
  const linkCopiedTimer = useRef<number | undefined>(undefined);
  const t = useT();
  const { regionPreferences, regionStatus, regionMessage, retryRegionSync, changeRegionPreference } = useRegionSettingsSync({ lang, setLang, userId });
  const [saveNotice, setSaveNotice] = useState(false);
  const [finderOpen, setFinderOpen] = useState(false);
  const saveNoticeTimer = useRef<number | undefined>(undefined);
  const scaleOptions: { id: RatingScale; label: string }[] = [
    { id: "star", label: t("settings.rating.star") },
    { id: "ten", label: t("settings.rating.ten") },
    { id: "hundred", label: t("settings.rating.hundred") },
  ];

  // 로컬 설정 저장 피드백 — 바뀐 그림이 곧 확인이고, 스크린리더에만 "저장됨"을 알린다.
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

  const { value: activeTab, select: selectTab, isMounted } = useSiteTabs({ ids: SETTINGS_TABS, fallback: "display", param: "view", serializeFallback: true, pushHistory: true });
  const { openAnchor } = useSiteTabAnchors(SETTINGS_HASH_TABS, activeTab, selectTab);
  const [showAll, setShowAll] = useState(false);
  const [engineOpen, setEngineOpen] = useState(() => location.hash === "#settings-wasm64");
  const [ratingScaleOpen, setRatingScaleOpen] = useState(() => location.hash === "#settings-scale");
  const [themesOpen, setThemesOpen] = useState(false);
  const [focusAnchor, setFocusAnchor] = useState<string | null>(null);

  const prepareAnchor = useCallback((anchor: string) => {
    if (!SETTINGS_HASH_TABS[anchor]) return;
    setShowAll(false);
    if (anchor === "#settings-wasm64") setEngineOpen(true);
    if (anchor === "#settings-scale") setRatingScaleOpen(true);
    setFocusAnchor(anchor);
  }, []);

  const handleOpenAnchor = useCallback((anchor: string) => {
    prepareAnchor(anchor);
    openAnchor(anchor);
  }, [openAnchor, prepareAnchor]);

  const copyCurrentSectionLink = useCallback(async () => {
    const shareUrl = `${window.location.origin}${location.pathname}${location.search}${location.hash}`;
    window.clearTimeout(linkCopiedTimer.current);
    try {
      if (typeof navigator.clipboard?.writeText === "function") {
        await navigator.clipboard.writeText(shareUrl);
        setCopyState("copied");
      } else setCopyState("failed");
    } catch {
      setCopyState("failed");
    }
    linkCopiedTimer.current = window.setTimeout(() => setCopyState("idle"), 3000);
  }, [location.hash, location.pathname, location.search]);

  // 고급 설정 펼침 상태 — 일상 설정만 기본 노출하고, 펼침 선택은 이 기기에 기억한다.
  // 고급 섹션 앵커로 직접 들어온 경우(딥링크)에는 해당 그룹이 열린 채로 시작한다.
  const [advancedOpen, setAdvancedOpen] = useState<readonly string[]>(() => {
    try {
      return initialSettingsAdvancedOpen(
        typeof window === "undefined" ? null : window.localStorage,
        location.hash,
      );
    } catch {
      return [];
    }
  });
  useEffect(() => {
    prepareAnchor(location.hash);
    const group = settingsDeepLinkGroup(location.hash);
    if (group) setAdvancedOpen((open) => open.includes(group) ? open : [...open, group]);
  }, [location.hash, prepareAnchor]);

  useEffect(() => {
    if (!focusAnchor || SETTINGS_HASH_TABS[focusAnchor] !== activeTab) return;
    const target = document.getElementById(focusAnchor.slice(1));
    if (!target || target.closest("[hidden]")) return;
    // 대상 영역만 선택한다. 초기화·탈퇴·계정 연결 등 내부 동작은 사용자가 직접 시작해야 한다.
    target.tabIndex = -1;
    target.focus({ preventScroll: true });
    setFocusAnchor(null);
  }, [activeTab, advancedOpen, engineOpen, focusAnchor, ratingScaleOpen]);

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
  const tabs = useMemo<readonly SettingsTileTab<SettingsTab>[]>(
    () => [
      { id: "display", art: "theme", label: bi("화면", "Display") },
      { id: "sound", art: "sound", label: bi("소리", "Sound") },
      { id: "region", art: "language", label: bi("언어", "Language") },
      { id: "data", art: "drawer", label: bi("데이터", "Data") },
      { id: "account", art: "mirror", label: bi("계정", "Account") },
    ],
    [],
  );
  const selectNavTab = useCallback((id: SettingsTab) => {
    setShowAll(false);
    selectTab(id);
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

  const more: MoreItem[] = [
    { label: bi("설정 찾기", "Find a setting"), icon: Search, group: "view", onSelect: () => setFinderOpen(true) },
    { label: showAll ? bi("탭으로 보기", "Switch to tabs") : bi("전체 보기", "View all"), icon: LayoutGrid, group: "view", active: showAll, onSelect: () => setShowAll((prev) => !prev) },
    { label: linkCopied ? bi("복사됨", "Copied") : bi("주소 복사", "Copy link"), icon: linkCopied ? Check : Link2, group: "view", onSelect: () => { void copyCurrentSectionLink(); } },
    { label: bi("프로필", "Profile"), group: "account", to: "/me?tab=profile" },
    ...RELATED_SETTINGS.map((item) => ({
      label: bi(...item.label),
      icon: item.icon,
      group: RELATED_SETTINGS_GROUPS[item.href] ?? "workspace",
      to: item.href,
    })),
  ];

  const settingsHero = useMemo(
    () => resolveAtelierHorizonHeroLocale("account-settings", lang),
    [lang],
  );

  return (
    <Container size="default" className="settings-workspace py-3 sm:py-6 [word-break:keep-all]">
      <SceneHead
        scene="adjust"
        size="strip"
        title={t("settings.title")}
        titleId="settings-page-title"
        action={{ label: bi("작업실 열기", "Open Studio"), icon: ArrowRight, to: "/studio" }}
        more={more}
        moreLabel={bi("더보기", "More")}
        className="settings-scene"
      />
      {copyState === "failed" ? (
        <p role="status" className="settings-copy-error [word-break:keep-all]">
          {bi("복사하지 못했어요. 주소창에서 복사해 주세요.", "Copy failed. Copy it from the address bar.")}
        </p>
      ) : null}
      {finderOpen ? (
        <SettingsSearchPanel
          focusOnOpen
          advancedOpen={advancedOpen}
          toggleAdvancedGroup={toggleAdvancedGroup}
          openAnchor={handleOpenAnchor}
        />
      ) : null}
      <div className="mb-4">
        <AtelierPageVisualHero
          {...settingsHero}
          testId="account-settings-atelier-hero"
        />
      </div>
      <SettingsQuickCards />
      <div className="settings-page-body">
      <SettingsTileTabs
        tabs={tabs}
        value={activeTab}
        onChange={selectNavTab}
        label={bi("설정 영역", "Settings areas")}
        idPrefix={SETTINGS_TAB_PREFIX}
      />
      <div className="settings-panels min-w-0">

      <SiteTabPanel idPrefix={SETTINGS_TAB_PREFIX} id="display" active={showAll || activeTab === "display"} mounted={showAll || isMounted("display")} className={showAll ? "mb-8 border-b border-line/60 pb-8" : undefined}>
      <div id="settings-display" className="scroll-mt-28">
        {showAll ? <h2 className="settings-panel-title">{bi("화면", "Display")}</h2> : null}
        <div id="settings-effects" data-testid="settings-core-workspace-card" className="scroll-mt-28">
          <SettingsLookPanel onSaved={flashSaved} />
        </div>
        <div id="settings-paper-comfort" className="mt-5 border-t border-line pt-4 scroll-mt-28">
          <StudioPaperComfortToggle onChange={flashSaved} />
        </div>
        <details
          data-testid="settings-rating-scale-disclosure"
          open={ratingScaleOpen}
          onToggle={(event) => setRatingScaleOpen(event.currentTarget.open)}
          className="group mt-5 border-t border-line pt-2 [word-break:keep-all]"
        >
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-1 py-2 text-sm font-semibold text-fg transition-[color] duration-150 hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [word-break:keep-all] [&::-webkit-details-marker]:hidden">
            <span>{t("settings.rating.title")}</span>
            <ChevronDown
              size={16}
              aria-hidden="true"
              className="shrink-0 text-fg-2 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
            />
          </summary>
          <section className="pb-2 pt-1" aria-label={t("settings.section.display")}>
            <div id="settings-scale" className="scroll-mt-28">
              <Row icon={Star} title={t("settings.rating.title")}>
                <Choice options={scaleOptions} value={ratingScale} label={t("settings.rating.title")} onChange={(next) => { setRatingScale(next); flashSaved(); }} />
              </Row>
            </div>
          </section>
        </details>
        <SettingsAiPrivacyDisclosure />
      </div>

      <SettingsAdvancedGroup
        id="display-themes"
        title={bi("테마 더보기", "More themes")}
        open={themesOpen}
        onToggle={() => setThemesOpen((prev) => !prev)}
      >
        <div className="py-3">
          <AppearanceSettings />
        </div>
      </SettingsAdvancedGroup>

      <SettingsAdvancedGroup
        id="display-engine"
        title={bi("성능 · 고속 캔버스 가속", "Performance & Canvas Acceleration")}
        description={bi(
          "개발자·고급 사용자용: 대용량 캔버스에 브라우저 고속 메모리(Wasm64)를 써요. 평소엔 기본값으로 두셔도 돼요.",
          "Advanced toggle: enables high-capacity browser memory (Wasm64) for large canvases. Keep default for everyday use.",
        )}
        open={engineOpen}
        onToggle={() => setEngineOpen((prev) => !prev)}
      >
        <div id="settings-wasm64" className="scroll-mt-28 py-3">
          <Suspense
            fallback={
              <section
                className="rounded-2xl border border-line bg-panel/40 p-5"
                aria-label={bi("고속 캔버스 가속 불러오는 중", "Loading Canvas Acceleration panel")}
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
          open={advancedOpen.includes(displayAdvancedMeta.id)}
          onToggle={() => toggleAdvancedGroup(displayAdvancedMeta.id)}
        >
          <div id="settings-ambient" className="scroll-mt-28">
            <AmbientSettingsSection />
          </div>

          <div id="settings-nextgen" className="mt-2 scroll-mt-28">
            <p className="mb-2 text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
              {bi(
                "실험 기능은 최신 브라우저에서만 먼저 켜 보는 선택 항목이에요. 꺼 두어도 기본 그리기와 저장은 그대로 동작해요.",
                "Experimental features are optional previews for newer browsers. Leaving them off keeps drawing and saving unchanged.",
              )}
            </p>
            <ExperimentalFeatureSettingsSection />
          </div>
        </SettingsAdvancedGroup>
      ) : null}

      </SiteTabPanel>

      <SiteTabPanel idPrefix={SETTINGS_TAB_PREFIX} id="sound" active={showAll || activeTab === "sound"} mounted={showAll || isMounted("sound")} className={showAll ? "mb-8 border-b border-line/60 pb-8" : undefined}>
        {showAll ? <h2 className="settings-panel-title">{bi("소리", "Sound")}</h2> : null}
        <div className="space-y-4">
          <div id="settings-sound" className="scroll-mt-28">
            <StudioInteractionSfxSettingsSection />
          </div>
          <div id="settings-voice" className="scroll-mt-28">
            <VoiceGuideSettingsSection />
          </div>
        </div>
      </SiteTabPanel>

      <SiteTabPanel idPrefix={SETTINGS_TAB_PREFIX} id="region" active={showAll || activeTab === "region"} mounted={showAll || isMounted("region")} className={showAll ? "mb-8 border-b border-line/60 pb-8" : undefined}>
      <div id="settings-region" className="scroll-mt-28">
        {showAll ? <h2 className="settings-panel-title">{bi("언어", "Language")}</h2> : null}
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
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-bad/30 bg-bad/5 px-4 py-3 [word-break:keep-all]" role="alert">
            <p className="text-sm text-bad [word-break:keep-all]">{regionMessage}</p>
            <button
              type="button"
              onClick={retryRegionSync}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line px-3 text-sm font-semibold text-fg-2 transition-colors hover:bg-raised [word-break:keep-all]"
            >
              <RefreshCw size={14} aria-hidden />
              {bi("다시 시도", "Retry")}
            </button>
          </div>
        )}
      </div>

      <div id="settings-filters" className="mt-6 scroll-mt-28">
        <h2 className="mb-2 text-sm font-semibold text-fg-2 [word-break:keep-all]">{t("settings.section.filters")}</h2>
        <section className="rounded-2xl border border-line bg-panel/40 px-5" aria-label={t("settings.section.filters")}>
          <Row
            icon={SlidersHorizontal}
            title={t("settings.filters.remember")}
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
          >
            <button
              type="button"
              onClick={clearFilters}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-sm font-medium text-fg-2 transition-colors hover:bg-raised hover:text-fg [word-break:keep-all]"
            >
              {filtersCleared ? <Check size={14} className="text-good" /> : <Trash2 size={14} />}
              {filtersCleared ? t("settings.data.clear") : t("settings.filters.clearNow")}
            </button>
          </Row>
        </section>
      </div>

      </SiteTabPanel>

      <SiteTabPanel idPrefix={SETTINGS_TAB_PREFIX} id="data" active={showAll || activeTab === "data"} mounted={showAll || isMounted("data")} className={showAll ? "mb-8 border-b border-line/60 pb-8" : undefined}>
      <div id="settings-data" className="scroll-mt-28">
        {showAll ? <h2 className="settings-panel-title">{bi("데이터", "Data")}</h2> : null}
        <SettingsDataFootprintVisualHud
          ratingsCount={ratingsCount}
          readsCount={readsCount}
          subscriptionsCount={subscriptionsCount}
          reviewsCount={reviewsCount}
          collectionsCount={collectionsCount}
          recentCount={recentCount + recentSearchCount}
        />
        <section className="rounded-2xl border border-line bg-panel/40 px-5" aria-label={t("settings.section.data")}>
          <Row icon={Download} title={t("settings.data.export")}>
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
          <Row icon={Upload} title={t("settings.data.import")}>
            <LibraryBackupImport onRestore={hydrateFromServer} locale={lang.toLowerCase().startsWith("ko") ? "ko" : "en"} ownerId={userId} />
          </Row>
          </section>
          {dataAdvancedMeta ? (
            <SettingsAdvancedGroup
              id={dataAdvancedMeta.id}
              title={bi(...dataAdvancedMeta.title)}
              open={advancedOpen.includes(dataAdvancedMeta.id)}
              onToggle={() => toggleAdvancedGroup(dataAdvancedMeta.id)}
            >
              <section id="settings-history" className="scroll-mt-28 px-0" aria-label={bi(...dataAdvancedMeta.title)}>
          <Row
            icon={Clock}
            title={t("settings.data.recent")}
            desc={recentCount > 0 ? `${t("settings.data.now")} ${formatCount(recentCount, lang)}` : undefined}
          >
            {recentCleared ? (
              <span className="inline-flex items-center gap-1.5 text-sm font-medium text-good [word-break:keep-all]">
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
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-sm font-medium text-fg-2 transition-colors hover:bg-raised disabled:opacity-40 disabled:hover:bg-transparent [word-break:keep-all]"
              >
                <Clock size={14} /> {t("settings.data.recent")}
              </button>
            )}
          </Row>
          <Row
            icon={SearchX}
            title={t("settings.data.search")}
            desc={recentSearchCount > 0 ? `${t("settings.data.now")} ${formatCount(recentSearchCount, lang)}` : undefined}
          >
            {searchesCleared ? (
              <span className="inline-flex items-center gap-1.5 text-sm font-medium text-good [word-break:keep-all]">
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
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-sm font-medium text-fg-2 transition-colors hover:bg-raised disabled:opacity-40 disabled:hover:bg-transparent [word-break:keep-all]"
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
              <span className="inline-flex items-center gap-1.5 text-sm font-medium text-good [word-break:keep-all]">
                <Check size={14} /> {t("settings.data.cleared")}
              </span>
            ) : confirmReset ? (
              <span className="inline-flex items-center gap-2">
                <button
                  type="button"
                  onClick={doReset}
                  className="inline-flex min-h-11 items-center rounded-lg bg-bad px-3 py-1.5 text-sm font-semibold text-on-accent transition-opacity hover:opacity-90 [word-break:keep-all]"
                >
                  {t("settings.data.confirmDelete")}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="inline-flex min-h-11 items-center rounded-lg border border-line px-3 py-1.5 text-sm font-medium text-fg-2 hover:bg-raised [word-break:keep-all]"
                >
                  {t("settings.data.cancel")}
                </button>
              </span>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-bad/50 px-3 py-1.5 text-sm font-medium text-bad transition-colors hover:bg-bad/10 [word-break:keep-all]"
              >
                <Trash2 size={14} /> {t("settings.data.confirmReset")}
              </button>
            )}
          </Row>
          <div className="border-t border-line/60 px-1 py-3">
            <SettingsResetScope />
          </div>
              </section>
            </SettingsAdvancedGroup>
          ) : null}
      </div>

      </SiteTabPanel>

      <SiteTabPanel idPrefix={SETTINGS_TAB_PREFIX} id="account" active={showAll || activeTab === "account"} mounted={showAll || isMounted("account")}>
      <div id="account-security" className="scroll-mt-28">
        {showAll ? <h2 className="settings-panel-title">{bi("계정", "Account")}</h2> : null}
        <section
          aria-label={t("settings.section.account")}
          className="rounded-2xl border border-line bg-panel/40 px-5"
        >
          <Row
            icon={UserCog}
            title={t("settings.account.title")}
          >
            <Link
              to="/me"
              className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line px-3 py-1.5 text-sm font-medium text-fg-2 transition-colors hover:bg-raised hover:text-fg [word-break:keep-all]"
            >
              {t("settings.account.toProfile")} <ChevronRight size={14} />
            </Link>
          </Row>
          <div id="settings-age" className="scroll-mt-28">
            <Row
              icon={ShieldCheck}
              title={t("settings.age.title")}
              desc={bi(
                "청소년보호법 제16조에 따라 공인 본인확인(PASS·아이핀 등) 연동 전에는 19세 이상 이용가 작품의 표지와 상세 정보를 노출하지 않습니다.",
                "Under Article 16 of the Youth Protection Act, covers and details of 19+ titles remain hidden until verified identity authentication is linked.",
              )}
            >
              <button
                type="button"
                onClick={openAgeGate}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-raised px-3 py-1.5 text-sm font-medium text-fg-2 transition-colors hover:bg-panel hover:text-fg [word-break:keep-all]"
              >
                {bi("19세 이상 차단 안내", "19+ restriction guide")}
              </button>
            </Row>
          </div>
        </section>
        {accountAdvancedMeta ? (
          <SettingsAdvancedGroup
            id={accountAdvancedMeta.id}
            title={bi(...accountAdvancedMeta.title)}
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
        <div id="settings-account-delete" className="mt-6 scroll-mt-28" role="group" aria-label={bi("계정 탈퇴 안내", "Account deletion information")}>
          <DeleteAccountSection
            userId={typeof userId === "string" && userId ? userId : null}
          />
        </div>
      </div>
      </SiteTabPanel>
      </div>
      </div>
      <SettingsRelatedLinksDisclosure />
      <SavedStatus visible={saveNotice} message={t("settings.filters.saved")} />
    </Container>
  );
}
