import { createPortal } from "react-dom";
import { LoadErrorLine } from "@/shared/components/feedback/load-error-line";
import { workspaceTaskRoute } from "./workspace/workspace-task-route";
import {
  isBgmEnabled,
  registerBgmPlaylist,
  resumeAudio,
  resumeBgmForContext,
  setMuted,
  suspendBgmForContext,
  useAmbientBgm,
  useAudioState,
  useClickSfx,
} from "@/shared/fx";
import {
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Music2,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";

import {
  loadSiteOstManifest,
  readSiteBgmPreferences,
  resolveSiteBgmExperience,
  resolveSiteOstTrackIndex,
  SITE_OST_PANEL_OPEN_EVENT,
  SITE_OST_PANEL_TOGGLE_EVENT,
  siteOstTrackToPlaylistEntry,
  type SiteOstIntensity,
  type SiteOstStylePreference,
  type SiteOstTrack,
  type SiteOstVocalPreference,
  writeSiteBgmExpanded,
  writeSiteBgmFollowRoute,
  writeSiteBgmIntensity,
  writeSiteBgmStyle,
  writeSiteBgmVocals,
} from "@/shared/lib/site-background-music";
import { useI18n } from "@/shared/lib/i18n";
import {
  SITE_OST_PILL_HEIGHT_PROPERTY,
  useElementHeight,
} from "@/shared/lib/overlay-clearance";
import { cn } from "@/shared/lib/utils";

import { AudioSpectrumMeter } from "./AudioSpectrumMeter";
import { SiteOstTrackSelect } from "./SiteOstTrackSelect";
import { useSiteOstPanelPlacement } from "./use-site-ost-panel-placement";

/** 앨범 그림. 턴테이블에서 음악이 솟는 장면의 작은 판이다. */
const TRACK_PICTURE = "/brand/ink-tide/scenes/record-small.webp";
const PANEL_ICON_BUTTON = "grid size-11 shrink-0 place-items-center rounded-full text-fg-2 transition-colors hover:bg-raised hover:text-fg disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const SITE_ROUTE_SUSPENSION = "site-route-audio-conflict";
/** 하단 탭이 있는 휴대폰 폭. 이 폭에서는 지난 방문의 펼친 패널을 되살리지 않는다. */
const NARROW_VIEWPORT_QUERY = "(max-width: 767px)";

type PanelFocusTarget = "panel" | "entry";

function narrowViewport(): boolean {
  return typeof window !== "undefined"
    && typeof window.matchMedia === "function"
    && window.matchMedia(NARROW_VIEWPORT_QUERY).matches;
}

/** CSS로 숨긴 진입점(모바일의 OST 알약 등)에는 초점을 보내지 않는다. 미지원 환경은 연결 여부만 본다. */
function isRendered(element: HTMLElement | null | undefined): element is HTMLElement {
  if (!element?.isConnected) return false;
  return typeof element.checkVisibility === "function" ? element.checkVisibility() : true;
}

/** 패널을 닫은 뒤 보이는 진입점(알약·작업 도크 버튼, 없으면 모바일 설정 묶음)으로 초점을 돌려준다. */
function focusOstEntryPoint(preferred: HTMLElement | null): void {
  if (isRendered(preferred)) {
    preferred.focus();
    return;
  }
  const menuToggle = document.querySelector<HTMLElement>("[data-site-mobile-menu-trigger]");
  if (isRendered(menuToggle)) { menuToggle.focus(); return; }
  const moreToggle = document.querySelector<HTMLElement>(".workspace-more-trigger");
  if (isRendered(moreToggle)) { moreToggle.focus(); return; }
  const settingsToggle = document.querySelector<HTMLElement>("[data-floating-controls-toggle]");
  if (isRendered(settingsToggle)) settingsToggle.focus();
}

const STYLE_OPTIONS: readonly { value: SiteOstStylePreference; ko: string; en: string }[] = [
  { value: "auto", ko: "자동", en: "Auto" },
  { value: "animation", ko: "애니메이션", en: "Animation" },
  { value: "webtoon", ko: "웹툰", en: "Webtoon" },
  { value: "lofi", ko: "Lo-fi", en: "Lo-fi" },
  { value: "cinematic", ko: "시네마틱", en: "Cinematic" },
  { value: "fantasy", ko: "판타지", en: "Fantasy" },
  { value: "citypop", ko: "시티팝", en: "City Pop" },
];
const INTENSITY_OPTIONS: readonly { value: SiteOstIntensity; ko: string; en: string; bars: 1 | 2 | 3 }[] = [
  { value: "chill", ko: "차분", en: "Chill", bars: 1 },
  { value: "normal", ko: "균형", en: "Normal", bars: 2 },
  { value: "epic", ko: "웅장", en: "Epic", bars: 3 },
];
const VOCAL_OPTIONS: readonly { value: SiteOstVocalPreference; ko: string; en: string }[] = [
  { value: "auto", ko: "자동", en: "Auto" },
  { value: "vocal", ko: "보컬", en: "Vocal" },
  { value: "instrumental", ko: "인스트루멘털", en: "Instrumental" },
];

function roleLabel(role: SiteOstTrack["role"], korean: boolean): string {
  const labels: Record<SiteOstTrack["role"], readonly [string, string]> = {
    opening: ["오프닝", "Opening"], creator: ["창작자 테마", "Creator theme"],
    story: ["메인 테마", "Main theme"], action: ["액션 테마", "Action theme"],
    romance: ["캐릭터 송", "Character song"], ending: ["엔딩", "Ending"],
  };
  return labels[role][korean ? 0 : 1];
}

export interface SiteBackgroundMusicPlayerProps {
  readonly suspended?: boolean;
}

export function SiteBackgroundMusicPlayer({ suspended: externallySuspended = false }: SiteBackgroundMusicPlayerProps = {}) {
  const { pathname, search } = useLocation();
  const taskRoute = workspaceTaskRoute(pathname, search);
  const focusedTask = taskRoute?.chrome === "focused";
  const [dock, setDock] = useState<HTMLElement | null>(null);
  useEffect(() => {
    if (focusedTask) {
      setDock(null);
      return;
    }
    const syncDock = () => {
      const next = document.getElementById("workspace-audio-dock");
      setDock((current) => (current === next ? current : next));
    };
    syncDock();
    if (typeof MutationObserver === "undefined" || !document.body) return;
    const observer = new MutationObserver(syncDock);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [focusedTask, pathname, search, taskRoute]);
  const lang = useI18n((state) => state.lang);
  const korean = lang.startsWith("ko");
  const experience = useMemo(() => resolveSiteBgmExperience(pathname), [pathname]);
  const initial = useMemo(() => readSiteBgmPreferences(), []);
  const {
    enabled: bgmEnabled,
    mood: bgmMood,
    moodId: bgmMoodId,
    artist: bgmArtist,
    creditUrl: bgmCreditUrl,
    volume: bgmVolume,
    setEnabled: setBgmEnabled,
    next: nextBgm,
    setMood: setBgmMood,
    setVolume: setBgmVolume,
  } = useAmbientBgm();
  const audio = useAudioState();
  useClickSfx({ enabled: audio.sfxEnabled && !audio.muted });
  const [expanded, setExpanded] = useState(() => initial.expanded && !narrowViewport());
  const asideRef = useRef<HTMLElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const dockToggle = useRef<HTMLButtonElement>(null);
  const pillToggle = useRef<HTMLButtonElement>(null);
  const panelClose = useRef<HTMLButtonElement>(null);
  const pendingFocus = useRef<PanelFocusTarget | null>(null);

  const changeExpanded = useCallback((next: boolean, focus: PanelFocusTarget | null = null) => {
    setExpanded(next);
    writeSiteBgmExpanded(next);
    pendingFocus.current = focus;
  }, []);

  useEffect(() => {
    const focus = pendingFocus.current;
    if (!focus) return;
    pendingFocus.current = null;
    if (focus === "panel") panelClose.current?.focus();
    else focusOstEntryPoint(dockToggle.current ?? pillToggle.current);
  }, [expanded]);

  useEffect(() => {
    const togglePanel = () => changeExpanded(!expanded, expanded ? "entry" : "panel");
    const openPanel = () => {
      if (expanded) panelClose.current?.focus();
      else changeExpanded(true, "panel");
    };
    window.addEventListener(SITE_OST_PANEL_TOGGLE_EVENT, togglePanel);
    window.addEventListener(SITE_OST_PANEL_OPEN_EVENT, openPanel);
    return () => {
      window.removeEventListener(SITE_OST_PANEL_TOGGLE_EVENT, togglePanel);
      window.removeEventListener(SITE_OST_PANEL_OPEN_EVENT, openPanel);
    };
  }, [changeExpanded, expanded]);

  useEffect(() => {
    const container = dock ?? asideRef.current;
    if (!container || !expanded) return;
    const close = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing || event.defaultPrevented
        || !(event.target instanceof Node) || !container.contains(event.target)) return;
      event.stopPropagation();
      changeExpanded(false, "entry");
    };
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  }, [changeExpanded, dock, expanded]);

  const [followRoute, setFollowRoute] = useState(initial.followRoute);
  const [style, setStyle] = useState<SiteOstStylePreference>(initial.style);
  const [intensity, setIntensity] = useState<SiteOstIntensity>(initial.intensity);
  const [vocals, setVocals] = useState<SiteOstVocalPreference>(initial.vocals);
  const [playlistTracks, setPlaylistTracks] = useState<readonly SiteOstTrack[]>([]);
  const [sourceError, setSourceError] = useState("");
  const [sourceFailed, setSourceFailed] = useState(false);
  const [sourceAttempt, setSourceAttempt] = useState(0);
  const suspended = externallySuspended || experience.suspended || focusedTask;
  useSiteOstPanelPlacement(panelRef, expanded && !suspended, dock);
  const hasPublishedOst = playlistTracks.length > 0;
  useElementHeight(asideRef, SITE_OST_PILL_HEIGHT_PROPERTY, !dock && !expanded);
  const playbackEpoch = useRef(0);
  useEffect(() => () => { playbackEpoch.current += 1; }, [pathname, search, suspended, hasPublishedOst]);

  useEffect(() => {
    if (suspended) suspendBgmForContext(SITE_ROUTE_SUSPENSION);
    else resumeBgmForContext(SITE_ROUTE_SUSPENSION);
  }, [suspended]);

  useEffect(() => () => resumeBgmForContext(SITE_ROUTE_SUSPENSION), []);

  useEffect(() => {
    const controller = new AbortController();
    setSourceError("");
    setSourceFailed(false);
    void loadSiteOstManifest(controller.signal)
      .then((tracks) => {
        if (controller.signal.aborted) return;
        setPlaylistTracks(tracks);
        registerBgmPlaylist(tracks.map(siteOstTrackToPlaylistEntry));
        if (tracks.length === 0) {
          setBgmEnabled(false);
          setSourceError(korean ? "검수 완료된 오리지널 OST가 아직 게시되지 않았어요." : "No reviewed original OST has been published yet.");
        }
      })
      .catch((reason: unknown) => {
        if (controller.signal.aborted) return;
        registerBgmPlaylist([]);
        setPlaylistTracks([]);
        setBgmEnabled(false);
        setSourceFailed(true);
        setSourceError(reason instanceof Error ? reason.message : (korean ? "오리지널 OST를 불러오지 못했어요." : "Could not load the original OST."));
      });
    return () => controller.abort();
  }, [korean, setBgmEnabled, sourceAttempt]);

  useEffect(() => {
    if (!followRoute || suspended || playlistTracks.length === 0) return;
    const index = resolveSiteOstTrackIndex(playlistTracks, experience, { style, intensity, vocals });
    setBgmMood(`playlist:${index}`);
  }, [setBgmMood, experience, followRoute, playlistTracks, style, intensity, vocals, suspended]);

  useEffect(() => {
    if (!bgmEnabled || suspended || !hasPublishedOst) return;
    let active = true;
    let latestAttempt = 0;
    const removeUnlock = () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
    const unlock = () => {
      const attempt = ++latestAttempt;
      const epoch = playbackEpoch.current;
      void resumeAudio().then(() => {
        if (!active || attempt !== latestAttempt || playbackEpoch.current !== epoch || !isBgmEnabled()) return;
        setBgmEnabled(true);
        removeUnlock();
      }, () => {
        // Keep the listeners active so the next explicit gesture can retry the unlock.
      });
    };
    window.addEventListener("pointerdown", unlock, { passive: true });
    window.addEventListener("keydown", unlock);
    return () => { active = false; removeUnlock(); };
  }, [bgmEnabled, hasPublishedOst, setBgmEnabled, suspended]);

  if (suspended) return null;

  const themeLabel = korean ? experience.label : experience.labelEn;
  const activePlaylistIndex = bgmMoodId.startsWith("playlist:")
    ? Number.parseInt(bgmMoodId.slice("playlist:".length), 10)
    : -1;
  const activeOstTrack = (Number.isInteger(activePlaylistIndex) && activePlaylistIndex >= 0 ? playlistTracks[activePlaylistIndex] : undefined)
    ?? playlistTracks.find((track) => track.title === bgmMood)
    ?? null;
  const activeLabel = activeOstTrack?.title || (hasPublishedOst ? themeLabel : (korean ? "오리지널 OST 준비 중" : "Original OST in production"));
  const playing = hasPublishedOst && bgmEnabled && !audio.muted;
  const activeBpm = activeOstTrack?.bpm ?? 120;
  const compactPill = !playing;
  // 떠 있는 알약은 없어도 전체 메뉴의 배경 음악 단추는 이 표지를 보고 열 수 있음을 안다.
  // 더보기에 배경 음악이 있는 작업 머리(data-idle="hidden")는 소리가 날 때만 음표를 보인다.
  if ((!dock || dock.dataset.idle === "hidden") && !playing && !expanded) return <span hidden data-site-ost-entry="ready" />;

  const togglePlayback = async () => {
    if (!hasPublishedOst) return;
    const epoch = ++playbackEpoch.current;
    if (playing) {
      setBgmEnabled(false);
      return;
    }
    if (audio.muted) setMuted(false);
    setSourceError("");
    try {
      await resumeAudio();
      if (playbackEpoch.current === epoch) setBgmEnabled(true);
    } catch {
      if (playbackEpoch.current !== epoch) return;
      setBgmEnabled(false);
      setSourceError(korean ? "음악 재생을 시작하지 못했어요. 재생 버튼을 다시 눌러 주세요." : "Could not start playback. Press play to try again.");
    }
  };

  const chooseFollowRoute = (value: boolean) => {
    setFollowRoute(value);
    writeSiteBgmFollowRoute(value);
    if (value && playlistTracks.length > 0) {
      setBgmMood(`playlist:${resolveSiteOstTrackIndex(playlistTracks, experience, { style, intensity, vocals })}`);
    }
  };

  const playPrevious = () => {
    chooseFollowRoute(false);
    const from = activePlaylistIndex >= 0 ? activePlaylistIndex : 0;
    setBgmMood(`playlist:${(from - 1 + playlistTracks.length) % playlistTracks.length}`);
  };

  const chooseStyle = (value: SiteOstStylePreference) => {
    setStyle(value);
    writeSiteBgmStyle(value);
  };
  const chooseIntensity = (value: SiteOstIntensity) => {
    setIntensity(value);
    writeSiteBgmIntensity(value);
  };
  const chooseVocals = (value: SiteOstVocalPreference) => {
    setVocals(value);
    writeSiteBgmVocals(value);
  };

  const toggleExpanded = () => changeExpanded(!expanded);

  const player = (
    <aside
      ref={asideRef}
      data-testid="site-background-music-player"
      data-site-ost="mounted"
      data-site-ost-expanded={expanded || undefined}
      data-site-ost-enabled={(playing && !sourceError) || undefined}
      className={dock ? (expanded ? "fixed right-3 top-20 z-50 md:relative md:right-auto md:top-auto" : "relative z-50") : "fixed bottom-[max(1rem,var(--service-status-overlay-clearance,0px))] left-4 z-50 max-w-[calc(100vw-2rem)] max-md:bottom-[max(var(--site-float-base),var(--service-status-overlay-clearance,0px))] max-md:left-3"}
      aria-label={korean ? "툰스튜디오 오리지널 OST" : "ToonStudio original OST"}
    >
      {expanded ? (
        <div ref={panelRef} data-site-ost-panel="true" className={cn("flex w-[min(25rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-line bg-panel shadow-[var(--elevation-2)]", dock ? "md:absolute md:right-0 md:top-14" : "mb-2")}>
          <div className="flex shrink-0 items-center gap-3 px-3 pt-3">
            <img src={TRACK_PICTURE} alt="" width={56} height={56} decoding="async" className="size-14 shrink-0 rounded-xl object-cover" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-base font-bold text-fg">{activeLabel}</p>
              <AudioSpectrumMeter active={playing && !sourceError} bpm={activeBpm} bars={14} mode="ost" size="default" />
            </div>
            <button ref={panelClose} type="button" onClick={() => changeExpanded(false, "entry")} className={PANEL_ICON_BUTTON} aria-label={korean ? "OST 플레이어 접기" : "Collapse OST player"}>
              <ChevronDown className="size-5" aria-hidden="true" />
            </button>
          </div>

          {/* 폰에서는 머리까지 합쳐 화면의 45%를 넘지 않는다. */}
          <div className="min-h-0 max-h-[min(65dvh,36rem,calc(100dvh-var(--service-status-overlay-clearance,0px)-12rem))] overflow-y-auto overscroll-contain px-3 pb-2 pt-1 max-md:max-h-[calc(45dvh-5.5rem)]">
            <div className="flex items-center justify-center gap-4">
              <button type="button" disabled={!hasPublishedOst} onClick={playPrevious} className={PANEL_ICON_BUTTON} aria-label={korean ? "이전 OST" : "Previous OST"}>
                <SkipBack className="size-5" aria-hidden="true" />
              </button>
              <button type="button" onClick={() => void togglePlayback()} disabled={!hasPublishedOst}
                aria-label={playing ? (korean ? "잠시 멈춤" : "Pause") : hasPublishedOst ? (korean ? "음악 재생" : "Play music") : (korean ? "OST 제작 중" : "OST in production")}
                className={cn("grid size-12 shrink-0 place-items-center rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent", hasPublishedOst ? "bg-accent text-on-accent hover:opacity-90" : "cursor-not-allowed bg-raised text-fg-3")}>
                {playing ? <Pause className="size-5" aria-hidden="true" /> : <Play className="size-5" aria-hidden="true" />}
              </button>
              <button type="button" disabled={!hasPublishedOst} onClick={() => { chooseFollowRoute(false); nextBgm(); }} className={PANEL_ICON_BUTTON} aria-label={korean ? "다음 OST" : "Next OST"}>
                <SkipForward className="size-5" aria-hidden="true" />
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-pressed={audio.muted}
                aria-label={audio.muted ? (korean ? "음소거 해제" : "Unmute") : (korean ? "전체 음소거" : "Mute all")}
                onClick={() => setMuted(!audio.muted)}
                className={cn(PANEL_ICON_BUTTON, audio.muted && "text-warn")}
              >
                {audio.muted ? <VolumeX className="size-5" aria-hidden="true" /> : <Volume2 className="size-5" aria-hidden="true" />}
              </button>
              <input aria-label={korean ? "OST 음량" : "OST volume"} type="range" min={0} max={1} step={0.05} value={bgmVolume} onChange={(event) => setBgmVolume(Number(event.target.value))} className="min-h-11 min-w-0 flex-1 accent-[var(--color-accent)]" disabled={!hasPublishedOst} />
              <span className="w-10 shrink-0 text-end text-xs font-bold tabular-nums text-fg-2">{Math.round(bgmVolume * 100)}%</span>
            </div>

            <div className="text-xs text-fg-2" aria-live="polite">
              {sourceFailed ? (
                <LoadErrorLine
                  title={korean ? "오리지널 OST를 불러오지 못했어요." : "Could not load the original OST."}
                  detail={sourceError}
                  onRetry={() => setSourceAttempt((attempt) => attempt + 1)}
                />
              ) : sourceError ? <p className="text-warn">{sourceError}</p> : null}
            </div>
            <details data-site-ost-more="true" className="group">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-center gap-1 rounded-lg text-sm font-semibold text-fg-2 hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
                {korean ? "더보기" : "More"}
                <ChevronDown className="size-4 transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
              </summary>
              <div className="space-y-3 pb-2 pt-1">
                <p className="flex items-center justify-between gap-2 text-xs font-semibold text-fg-2">
                  <span className="truncate">{themeLabel}</span>
                  <span className="shrink-0 tabular-nums">{activeBpm} BPM</span>
                </p>

                <SiteOstTrackSelect tracks={playlistTracks} activeTrack={activeOstTrack} korean={korean} onSelect={(id) => {
                  const index = playlistTracks.findIndex((track) => track.id === id);
                  if (index < 0) return;
                  chooseFollowRoute(false);
                  setBgmMood(`playlist:${index}`);
                }} />

                {/* 시각 에너지(강도) 1탭 칩 + 스타일·보컬 선택 */}
                <div className="grid grid-cols-3 gap-1.5" role="group" aria-label={korean ? "OST 에너지" : "OST energy"}>
                  {INTENSITY_OPTIONS.map((option) => {
                    const active = intensity === option.value;
                    return (
                      <button
                        key={option.value}
                        type="button"
                        aria-pressed={active}
                        onClick={() => chooseIntensity(option.value)}
                        className={cn(
                          "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border px-2 text-xs font-semibold transition-colors",
                          active ? "border-accent bg-accent-soft text-accent" : "border-line bg-card text-fg-2 hover:text-fg",
                        )}
                      >
                        <span className="inline-flex items-end gap-0.5" aria-hidden="true">
                          {[1, 2, 3].map((step) => (
                            <span
                              key={step}
                              style={{ height: `${5 + step * 3}px` }}
                              className={cn("w-1 rounded-full", step <= option.bars ? "bg-current" : "bg-line")}
                            />
                          ))}
                        </span>
                        <span>{korean ? option.ko : option.en}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <label className="text-xs font-semibold text-fg-2">
                    {korean ? "스타일" : "Style"}
                    <select aria-label={korean ? "OST 스타일" : "OST style"} className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-2 text-xs text-fg outline-none focus:border-accent" value={style} onChange={(event) => chooseStyle(event.target.value as SiteOstStylePreference)}>
                      {STYLE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{korean ? option.ko : option.en}</option>)}
                    </select>
                  </label>
                  <label className="text-xs font-semibold text-fg-2">
                    {korean ? "보컬" : "Vocal"}
                    <select aria-label={korean ? "OST 보컬" : "OST vocal"} className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-2 text-xs text-fg outline-none focus:border-accent" value={vocals} onChange={(event) => chooseVocals(event.target.value as SiteOstVocalPreference)}>
                      {VOCAL_OPTIONS.map((option) => <option key={option.value} value={option.value}>{korean ? option.ko : option.en}</option>)}
                    </select>
                  </label>
                </div>

                <label className="flex min-h-11 items-center justify-between gap-3 rounded-xl bg-card px-3 py-2 text-xs font-semibold text-fg-2">
                  <span>{korean ? "페이지 역할에 맞춰 자동 전환" : "Follow page role automatically"}</span>
                  <input type="checkbox" checked={followRoute} onChange={(event) => chooseFollowRoute(event.target.checked)} className="size-4 accent-[var(--color-accent)]" />
                </label>

                <div className="space-y-1.5 border-t border-line pt-2.5 text-xs text-fg-2">
                  {activeOstTrack ? (
                    <div className="flex flex-wrap gap-1.5">
                      <span className="rounded-full bg-accent-soft px-2 py-0.5 font-bold text-accent">{roleLabel(activeOstTrack.role, korean)}</span>
                      <span className="rounded-full bg-good/12 px-2 py-0.5 font-bold text-good">{korean ? "오리지널" : "Original"}</span>
                      <span className="rounded-full bg-card px-2 py-0.5 text-fg-2">{activeOstTrack.vocalMode === "vocal" ? (korean ? "보컬" : "Vocal") : (korean ? "인스트루멘털" : "Instrumental")}</span>
                    </div>
                  ) : null}
                  {bgmArtist ? <p className="truncate text-fg-2">{bgmArtist}</p> : null}
                  {activeOstTrack ? (
                    <p className="truncate text-fg-3">
                      {activeOstTrack.provider === "ace-step" ? "ACE-Step 1.5 · Local generation recorded" : "Eleven Music v2.5 · C2PA requested"} · SHA {activeOstTrack.sha256.slice(0, 10)}…
                    </p>
                  ) : null}
                  {bgmCreditUrl ? (
                    <a href={bgmCreditUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-1 text-accent underline underline-offset-4">
                      {korean ? "출처·이용 조건" : "Provenance & terms"}<ExternalLink className="size-3" aria-hidden="true" />
                    </a>
                  ) : null}
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-line pt-2">
                  <Link to="/studio/assets/audio" className="inline-flex min-h-11 items-center gap-1.5 text-xs font-bold text-accent underline underline-offset-4">
                    <Music2 className="size-3.5" aria-hidden="true" />
                    {korean ? "오리지널 OST 만들기" : "Create original OST"}
                  </Link>
                  <Link to="/settings?view=sound" className="inline-flex min-h-11 items-center text-xs font-semibold text-fg-2 hover:text-fg">
                    {korean ? "효과음 설정" : "SFX settings"}
                  </Link>
                </div>
              </div>
            </details>
          </div>
        </div>
      ) : null}

      {dock ? (
        <button ref={dockToggle} type="button" onClick={toggleExpanded} className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg border border-line bg-panel px-2.5 text-fg-2 hover:bg-raised hover:text-fg" aria-expanded={expanded} aria-label={korean ? "OST 설정" : "OST settings"}>
          {playing ? <AudioSpectrumMeter active bpm={activeBpm} bars={4} size="compact" mode="ost" /> : <Music2 size={18} aria-hidden="true" />}
        </button>
      ) : (
        <div data-site-ost-pill data-site-ost-pill-compact={compactPill || undefined} className={cn("flex items-center gap-1 rounded-full border border-line bg-panel/95 p-1.5 shadow-xl max-md:w-[6.625rem] max-md:max-w-none", compactPill ? "w-[6.625rem] max-w-none" : "max-w-[min(22rem,calc(100vw-2rem))]")}>
          <button type="button" onClick={() => void togglePlayback()} disabled={!hasPublishedOst} className={cn("grid size-11 shrink-0 place-items-center rounded-full transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent", !hasPublishedOst ? "cursor-not-allowed bg-raised text-fg-3" : playing ? "bg-accent text-on-accent" : "bg-raised text-fg-2 hover:text-fg")} aria-label={playing ? (korean ? "OST 일시정지" : "Pause OST") : (korean ? "OST 재생" : "Play OST")} aria-pressed={playing}>
            {playing ? <Pause className="size-4" aria-hidden="true" /> : <Play className="size-4" aria-hidden="true" />}
          </button>
          <button ref={pillToggle} type="button" onClick={toggleExpanded} className={cn("flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-full px-2 text-left hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent max-md:size-11 max-md:flex-none max-md:justify-center max-md:px-0", compactPill && "size-11 flex-none justify-center px-0")} aria-expanded={expanded}>
            {playing && !compactPill ? (
              <AudioSpectrumMeter active bpm={activeBpm} bars={4} size="compact" mode="ost" className="max-md:hidden" />
            ) : (
              <Music2 className={compactPill ? "size-4 shrink-0 text-fg-2" : "hidden size-4 shrink-0 text-fg-2 max-md:block"} aria-hidden="true" />
            )}
            <Music2 className={!compactPill && playing ? "hidden size-4 shrink-0 text-accent max-md:block" : "hidden"} aria-hidden="true" />
            <span className={compactPill ? "sr-only" : "min-w-0 flex-1 max-md:sr-only"}>
              <span className="block truncate text-xs font-bold text-fg-3">{korean ? "오리지널 애니·웹툰 OST" : "Original animation · webtoon OST"}</span>
              <span className="block truncate text-xs font-bold text-fg">{activeLabel}</span>
            </span>
            {expanded ? <ChevronDown className={cn("size-4 shrink-0 text-fg-3 max-md:hidden", compactPill && "hidden")} aria-hidden="true" /> : <ChevronUp className={cn("size-4 shrink-0 text-fg-3 max-md:hidden", compactPill && "hidden")} aria-hidden="true" />}
          </button>
        </div>
      )}
    </aside>
  );
  return dock ? createPortal(player, dock) : player;
}

export default SiteBackgroundMusicPlayer;
