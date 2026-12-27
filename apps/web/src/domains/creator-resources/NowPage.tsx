import { ArrowRight, Bookmark, Copy, Download, Headphones, Link2, Music, PenLine, Play, RotateCcw, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";

import {
  buildStoryBeats,
  calculateStreak,
  createEmptyNowState,
  getKstDay,
  getMode,
  getThemeForDay,
  makeBriefText,
  NOW_PROGRESS_STEPS,
  NOW_STORAGE_KEY,
  parseNowState,
  serializeNowState,
  type NowModeId,
  type NowProgressStepId,
  type NowState,
} from "./now";
import {
  buildNowMissionProgressCsv,
  parseArchiveFilterParam,
  parseSessionPresetParam,
} from "./now-mission-progress-csv";
import {
  ARCHIVE_DAYS,
  makeShareUrl,
  SESSION_PRESETS,
  trimDates,
  WEEKLY_WINDOW_DAYS,
  type ArchiveEntry,
  type ArchiveFilterId,
  type SessionPresetId,
} from "./now-page/config";
import { NowCreationBoard, Storyboard } from "./now-page/NowCreationBoard";
import { NowFlowArchive } from "./now-page/NowFlowArchive";
import { FocusSprint, ResearchLaunchpad } from "./now-page/NowFocusResearch";
import { NowPlanning } from "./now-page/NowPlanning";
import { NowSceneHero } from "./now-page/NowSceneHero";
import { NowVariationLab } from "./now-page/NowVariationLab";
import { LocalSaveNotice, ResourceLayout } from "./ResourceLayout";
import { downloadText } from "./workspace";

import { SiteTabPanel } from "@/domains/legal/public/site-section-tabs";
import { ResearchAreaMenu, type ResearchArea } from "./ResearchAreaMenu";
import { useSiteTabAnchors, useSiteTabs } from "@/domains/legal/public/site-tabs";
import {
  FLOW_CLARITY_BGM_7,
  NOTEBOOKLM_CLARITY_AUDIO_GUIDES_4,
  resolveAtelierClarityHeroLocale,
} from "@/shared/audio/atelier-clarity-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { toast } from "@/shared/lib/toast-store";

import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import { resourceStatusText } from "./resource-status-i18n";

type NowTab = "mission" | "plan" | "variation" | "archive";
const NOW_TABS: readonly NowTab[] = ["mission", "plan", "variation", "archive"];
const NOW_TAB_PREFIX = "now-desk";
const NOW_AUDIO_GUIDE = NOTEBOOKLM_CLARITY_AUDIO_GUIDES_4[1];
const NOW_BGM = FLOW_CLARITY_BGM_7[1];

function buildCaptionVtt(title: string, note: string): string {
  return `data:text/vtt;charset=utf-8,${encodeURIComponent(`WEBVTT\n\n00:00.000 --> 01:30.000\n${title} — ${note}\n`)}`;
}

/**
 * 예전 섹션 앵커(제작 흐름 줄의 `#storyboard` 등)를 해당 탭으로 연다 — 공유 링크와
 * 머리말의 "다음 단계" 버튼이 탭 뒤에 숨은 목적지로 바로 이어지게 한다.
 */
const NOW_HASH_TABS: Readonly<Record<string, NowTab>> = {
  "#scene-ingredients": "mission",
  "#creation-loop": "mission",
  "#storyboard": "plan",
  "#session-plan": "plan",
  "#directing-mode": "plan",
  "#focus-sprint": "plan",
  "#variation-lab": "variation",
  "#spark-archive": "archive",
};

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 86_400_000;

function msUntilNextKstMidnight(now = new Date()): number {
  const kstTime = now.getTime() + KST_OFFSET_MS;
  const elapsedToday = ((kstTime % DAY_MS) + DAY_MS) % DAY_MS;
  return Math.max(50, DAY_MS - elapsedToday + 20);
}

function readStoredState(): NowState {
  if (typeof window === "undefined") return createEmptyNowState();
  try {
    return parseNowState(window.localStorage.getItem(NOW_STORAGE_KEY));
  } catch {
    return createEmptyNowState();
  }
}

/**
 * 오늘의 영감 — 머리말(오늘의 장면·바로 할 일)과 네 개의 탭(오늘 미션·시간과 연출·변주 실험·지난 영감).
 * 예전에는 브리프·세션·연출·변주·재료·5컷·진행률이 한 줄로 이어져 모바일에서 20화면을 넘었다.
 * 기능은 그대로 두고 "지금 할 일"이 먼저 보이도록 탭으로 묶었다. 5컷 비트 보드는 연출 방식에 따라
 * 달라지므로 연출 탭에 두고, 한 번 연 탭은 숨김만 바꿔 타이머·메모 입력이 탭 전환으로 끊기지 않는다.
 */
export function NowPage() {
  const bt = useBilingual("NowPage");
  const heroLang: "ko" | "en" = bt("ko", "en") === "en" ? "en" : "ko";
  const [kstDayIso, setKstDayIso] = useState(() => getKstDay().iso);
  const [showAudioGuide, setShowAudioGuide] = useState(false);
  const [showBgm, setShowBgm] = useState(false);

  useEffect(() => {
    let timerId: number | undefined;
    const syncKstDay = () => {
      const nextIso = getKstDay().iso;
      setKstDayIso((prev) => (prev === nextIso ? prev : nextIso));
    };
    const scheduleNextMidnight = () => {
      if (timerId !== undefined) window.clearTimeout(timerId);
      timerId = window.setTimeout(() => {
        syncKstDay();
        scheduleNextMidnight();
      }, msUntilNextKstMidnight());
    };
    const onResume = () => {
      if (document.visibilityState === "hidden") return;
      syncKstDay();
      scheduleNextMidnight();
    };
    syncKstDay();
    scheduleNextMidnight();
    document.addEventListener("visibilitychange", onResume);
    window.addEventListener("focus", onResume);
    return () => {
      if (timerId !== undefined) window.clearTimeout(timerId);
      document.removeEventListener("visibilitychange", onResume);
      window.removeEventListener("focus", onResume);
    };
  }, []);

  const archive = useMemo<ArchiveEntry[]>(() => {
    const anchor = new Date(`${kstDayIso}T03:00:00.000Z`);
    return Array.from({ length: ARCHIVE_DAYS }, (_, offset) => {
      const day = getKstDay(anchor, offset);
      return { day, theme: getThemeForDay(day) };
    });
  }, [kstDayIso]);
  const [searchParams, setSearchParams] = useSearchParams();
  const [state, setState] = useState<NowState>(readStoredState);
  const [storageError, setStorageError] = useState("");
  const archiveFilter = parseArchiveFilterParam(searchParams.get("archiveFilter"));
  const sessionPresetId = parseSessionPresetParam(searchParams.get("preset"));
  const { value: activeTab, select: selectTab, isMounted } = useSiteTabs({ ids: NOW_TABS, fallback: "mission", param: "view" });
  const { openAnchor } = useSiteTabAnchors(NOW_HASH_TABS, activeTab, selectTab);

  const requestedDay = searchParams.get("day");
  const requestedOffset = requestedDay ? archive.findIndex(({ day }) => day.iso === requestedDay) : 0;
  const selectedOffset = requestedOffset >= 0 ? requestedOffset : 0;
  const [todayEntry] = archive;
  const selected = archive[selectedOffset] ?? todayEntry;
  if (!selected || !todayEntry) throw new Error(resourceStatusText("resources.status.now.archiveEmpty", "오늘의 영감 아카이브가 비어 있어요."));
  const today = todayEntry.day;
  const theme = selected.theme;
  const mode = getMode(state.mode);
  const storyBeats = buildStoryBeats(theme, mode);
  const selectedProgress = state.progressByDate[selected.day.iso] ?? [];
  const progressPercent = Math.round((selectedProgress.length / NOW_PROGRESS_STEPS.length) * 100);
  const nextProgressStep = NOW_PROGRESS_STEPS.find((step) => !selectedProgress.includes(step.id));
  const nextStepLabel = nextProgressStep?.label ?? bt("완주 리뷰", "Wrap-up review");
  const streak = calculateStreak(state.completedDates, today.iso);
  const isSaved = state.savedDates.includes(selected.day.iso);
  const completedThisWeek = archive
    .slice(0, WEEKLY_WINDOW_DAYS)
    .filter(({ day }) => state.completedDates.includes(day.iso)).length;
  const savedInArchive = archive.filter(({ day }) => state.savedDates.includes(day.iso)).length;
  const sessionPreset = SESSION_PRESETS.find((preset) => preset.id === sessionPresetId) ?? SESSION_PRESETS[1];
  const assetHref = `/research/assets?q=${encodeURIComponent(theme.assetQuery)}&page=1`;
  const bookHref = `/research/books?q=${encodeURIComponent(theme.bookQuery)}&page=1`;

  useEffect(() => {
    try {
      window.localStorage.setItem(NOW_STORAGE_KEY, serializeNowState(state));
      setStorageError("");
    } catch {
      setStorageError(resourceStatusText("resources.status.now.storageWriteFailed", "브라우저 저장 공간에 기록하지 못했어요. 비공개 모드 또는 저장 용량을 확인하세요."));
    }
  }, [state]);

  useEffect(() => {
    function syncFromAnotherTab(event: StorageEvent) {
      if (event.key === NOW_STORAGE_KEY) setState(parseNowState(event.newValue));
    }
    window.addEventListener("storage", syncFromAnotherTab);
    return () => window.removeEventListener("storage", syncFromAnotherTab);
  }, []);

  function selectArchiveOffset(offset: number) {
    const entry = archive[offset];
    if (!entry) return;
    // 탭(`view`) 등 다른 주소 값은 그대로 두고 날짜만 바꾼다.
    setSearchParams((current) => {
      const nextParams = new URLSearchParams(current);
      if (offset === 0) nextParams.delete("day");
      else nextParams.set("day", entry.day.iso);
      return nextParams;
    });
  }

  function selectSessionPreset(nextPreset: SessionPresetId) {
    setSearchParams((current) => {
      const nextParams = new URLSearchParams(current);
      if (nextPreset === "focus") nextParams.delete("preset");
      else nextParams.set("preset", nextPreset);
      return nextParams;
    }, { replace: true });
  }

  function selectArchiveFilter(nextFilter: ArchiveFilterId) {
    setSearchParams((current) => {
      const nextParams = new URLSearchParams(current);
      if (nextFilter === "all") nextParams.delete("archiveFilter");
      else nextParams.set("archiveFilter", nextFilter);
      return nextParams;
    }, { replace: true });
  }

  function setMode(modeId: NowModeId) {
    setState((current) => ({ ...current, mode: modeId }));
  }

  function toggleSaved() {
    setState((current) => {
      const saved = current.savedDates.includes(selected.day.iso)
        ? current.savedDates.filter((date) => date !== selected.day.iso)
        : trimDates([...current.savedDates, selected.day.iso], 60);
      return { ...current, savedDates: saved };
    });
  }

  function toggleProgress(stepId: NowProgressStepId) {
    setState((current) => {
      const completedSteps = new Set(current.progressByDate[selected.day.iso] ?? []);
      if (completedSteps.has(stepId)) completedSteps.delete(stepId);
      else completedSteps.add(stepId);

      const nextSteps = NOW_PROGRESS_STEPS.map((step) => step.id).filter((id) => completedSteps.has(id));
      const progressByDate = { ...current.progressByDate };
      if (nextSteps.length > 0) progressByDate[selected.day.iso] = nextSteps;
      else delete progressByDate[selected.day.iso];

      const completedDates = new Set(current.completedDates);
      if (nextSteps.length === NOW_PROGRESS_STEPS.length) completedDates.add(selected.day.iso);
      else completedDates.delete(selected.day.iso);

      return {
        ...current,
        progressByDate,
        completedDates: trimDates([...completedDates], 400),
      };
    });
  }

  const copyWithToast = async (text: string, done: string) => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(text);
      toast(done, { tone: "success" });
    } catch {
      toast(resourceStatusText("resources.status.nowHero.copyFailed", "클립보드에 복사하지 못했어요. 브라우저 권한을 확인하세요."), { tone: "error" });
    }
  };
  const copyBrief = () => void copyWithToast(makeBriefText(selected.day, theme, mode), bt("브리프를 복사했어요.", "Brief copied."));
  const copyShareLink = () => void copyWithToast(makeShareUrl(selected.day.iso, today.iso), bt("영감 링크를 복사했어요.", "Spark link copied."));
  const exportProgressCsv = () => {
    const csv = buildNowMissionProgressCsv({
      selectedDay: selected.day,
      theme,
      mode,
      sessionPreset,
      storyBeats,
      selectedProgress,
      archive,
      state,
      streak,
    });
    downloadText(`toonstudio-now-mission-${selected.day.iso}.csv`, csv, "text/csv;charset=utf-8");
  };

  const more: readonly MoreItem[] = [
    { id: "next-step", label: `${bt("다음 단계", "Next step")} · ${nextStepLabel}`, icon: ArrowRight, onSelect: () => openAnchor("#creation-loop") },
    ...(selectedOffset > 0 ? [{ id: "today", label: bt("오늘로 돌아가기", "Back to today"), icon: RotateCcw, onSelect: () => selectArchiveOffset(0) }] : []),
    { id: "save", label: bt("영감 저장", "Save spark"), icon: Bookmark, active: isSaved, onSelect: toggleSaved },
    { id: "brief", label: bt("브리프 복사", "Copy brief"), icon: Copy, onSelect: copyBrief },
    { id: "link", label: bt("링크 복사", "Copy link"), icon: Link2, onSelect: copyShareLink },
    { id: "csv", label: bt("진행 CSV 내보내기", "Export progress CSV"), icon: Download, onSelect: exportProgressCsv },
  ];
  const areas: readonly ResearchArea<NowTab>[] = [
    { id: "mission", label: bt("미션", "Mission"), scene: "draw", badge: `${progressPercent}%` },
    { id: "plan", label: bt("연출", "Directing"), scene: "filming" },
    { id: "variation", label: bt("변주", "Variations"), scene: "twobrushes" },
    { id: "archive", label: bt("지난 장면", "Past"), scene: "history", badge: savedInArchive || undefined },
  ];

  return (
    <ResourceLayout
      title={selectedOffset === 0 ? bt("오늘의 장면", "Today") : bt("지난 장면", "Past scene")}
      intro={bt("한 장면, 다섯 컷", "One scene, five panels")}
      width="wide"
      action={{ label: bt("그리기 시작", "Start drawing"), icon: PenLine, href: "/studio" }}
      more={more}
    >
      <AtelierPageVisualHero
        {...resolveAtelierClarityHeroLocale("atelier-now-bulletin", heroLang)}
        testId="atelier-now-visual-hero"
        disclosureCount={2}
      >
        <div className="grid gap-3 md:grid-cols-2">
          {NOW_AUDIO_GUIDE ? (
            <div className="grid gap-2 rounded-xl border border-line bg-card p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-semibold text-fg">
                  <Headphones size={14} aria-hidden="true" className="shrink-0 text-accent" />
                  <span>{bt(NOW_AUDIO_GUIDE.titleKo, NOW_AUDIO_GUIDE.titleEn)}</span>
                </span>
                <span className="shrink-0 text-xs text-fg-3">{bt(NOW_AUDIO_GUIDE.badgeKo, NOW_AUDIO_GUIDE.badgeEn)}</span>
              </div>
              <button
                type="button"
                aria-pressed={showAudioGuide}
                onClick={() => setShowAudioGuide((prev) => !prev)}
                className="inline-flex min-h-11 w-fit items-center gap-1.5 rounded-lg border border-line bg-panel px-3 py-2 text-xs font-semibold text-fg transition-colors hover:border-accent hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                {showAudioGuide ? <X size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
                <span>{showAudioGuide ? bt("오디오 가이드 닫기", "Close audio guide") : bt("오디오 가이드 듣기", "Play audio guide")}</span>
              </button>
              {showAudioGuide ? (
                <audio
                  controls
                  preload="none"
                  src={NOW_AUDIO_GUIDE.src}
                  aria-label={bt(NOW_AUDIO_GUIDE.titleKo, NOW_AUDIO_GUIDE.titleEn)}
                  className="w-full"
                >
                  <track
                    kind="captions"
                    src={NOW_AUDIO_GUIDE.captionsSrc}
                    srcLang={heroLang}
                    label={bt("가이드 자막", "Guide captions")}
                  />
                </audio>
              ) : null}
            </div>
          ) : null}
          {NOW_BGM ? (
            <div className="grid gap-2 rounded-xl border border-line bg-card p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-semibold text-fg">
                  <Music size={14} aria-hidden="true" className="shrink-0 text-accent" />
                  <span>{bt(NOW_BGM.titleKo, NOW_BGM.titleEn)}</span>
                </span>
                <span className="shrink-0 font-mono text-xs text-fg-3 tabular-nums">{NOW_BGM.durationLabel}</span>
              </div>
              <button
                type="button"
                aria-pressed={showBgm}
                onClick={() => setShowBgm((prev) => !prev)}
                className="inline-flex min-h-11 w-fit items-center gap-1.5 rounded-lg border border-line bg-panel px-3 py-2 text-xs font-semibold text-fg transition-colors hover:border-accent hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                {showBgm ? <X size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
                <span>{showBgm ? bt("배경 음악 닫기", "Close background music") : bt("배경 음악 듣기", "Play background music")}</span>
              </button>
              {showBgm ? (
                <audio
                  controls
                  preload="none"
                  src={NOW_BGM.src}
                  aria-label={bt(NOW_BGM.titleKo, NOW_BGM.titleEn)}
                  className="w-full"
                >
                  <track
                    kind="captions"
                    src={buildCaptionVtt(bt(NOW_BGM.titleKo, NOW_BGM.titleEn), bt(NOW_BGM.moodKo, NOW_BGM.moodEn))}
                    srcLang={heroLang}
                    label={bt("연주곡 자막", "Instrumental captions")}
                  />
                </audio>
              ) : null}
            </div>
          ) : null}
        </div>
      </AtelierPageVisualHero>

      <NowSceneHero
        selectedOffset={selectedOffset}
        day={selected.day}
        theme={theme}
        streak={streak}
        completedThisWeek={completedThisWeek}
        savedInArchive={savedInArchive}
        progressPercent={progressPercent}
      />

      <section className="scroll-mt-24 space-y-5" aria-label={bt("오늘의 영감 작업 영역", "Daily spark workspace")}>
        <ResearchAreaMenu areas={areas} value={activeTab} onChange={selectTab} label={bt("오늘의 영감 작업 영역", "Daily spark workspace")} idPrefix={NOW_TAB_PREFIX} />

        <SiteTabPanel idPrefix={NOW_TAB_PREFIX} id="mission" active={activeTab === "mission"} mounted={isMounted("mission")} className="space-y-6">
          <NowCreationBoard
            day={selected.day}
            theme={theme}
            mode={mode}
            sessionPreset={sessionPreset}
            selectedProgress={selectedProgress}
            progressPercent={progressPercent}
            onToggleProgress={toggleProgress}
          />
          <ResearchLaunchpad assetHref={assetHref} bookHref={bookHref} />
        </SiteTabPanel>

        <SiteTabPanel idPrefix={NOW_TAB_PREFIX} id="plan" active={activeTab === "plan"} mounted={isMounted("plan")} className="space-y-6">
          <NowPlanning
            sessionPreset={sessionPreset}
            mode={mode}
            modeId={state.mode}
            onSessionPresetChange={selectSessionPreset}
            onModeChange={setMode}
          />
          <Storyboard mode={mode} storyBeats={storyBeats} onCopyBrief={copyBrief} />
          <FocusSprint key={sessionPreset.id} preset={sessionPreset} />
        </SiteTabPanel>

        <SiteTabPanel idPrefix={NOW_TAB_PREFIX} id="variation" active={activeTab === "variation"} mounted={isMounted("variation")}>
          <NowVariationLab day={selected.day} theme={theme} mode={mode} sessionPreset={sessionPreset} />
        </SiteTabPanel>

        <SiteTabPanel idPrefix={NOW_TAB_PREFIX} id="archive" active={activeTab === "archive"} mounted={isMounted("archive")}>
          <NowFlowArchive
            archive={archive}
            selectedOffset={selectedOffset}
            state={state}
            archiveFilter={archiveFilter}
            onArchiveFilterChange={selectArchiveFilter}
            onSelectOffset={selectArchiveOffset}
          />
        </SiteTabPanel>
      </section>

      <PageExtra>
        <p className="m-0 max-w-[60ch] break-keep text-sm leading-6 text-fg-2">
          {`${bt("기준일", "Issue date")}: ${selected.day.iso} · ${bt("기록은 이 브라우저에만 저장돼요.", "Records stay in this browser.")}`}{" "}
          {bt(
            "주제·미션·연출 가이드는 ToonStudio 오리지널 에디토리얼이에요. 외부 자료는 Studio에 자동으로 넣지 않으니 원문·출처·이용조건을 확인한 뒤 쓰세요.",
            "Themes, missions and directing guides are ToonStudio originals. External sources are never inserted into Studio automatically — check the source and its terms first.",
          )}
        </p>
      </PageExtra>
      <LocalSaveNotice error={storageError || undefined} writable={!storageError} />
    </ResourceLayout>
  );
}
