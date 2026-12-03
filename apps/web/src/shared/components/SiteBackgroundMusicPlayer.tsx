import { createPortal } from "react-dom";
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
} from "@toonstudio/core/fx";
import {
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Music2,
  Pause,
  Play,
  SkipForward,
  Volume2,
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

import { resolveCampusLocation } from "@/app/spatial-campus/campus-route-adapter";

import { isPublicCreativeRoute } from "./site-public-routes";
import { SiteOstTrackSelect } from "./SiteOstTrackSelect";
import { useSiteOstPanelPlacement } from "./use-site-ost-panel-placement";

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
const INTENSITY_OPTIONS: readonly { value: SiteOstIntensity; ko: string; en: string }[] = [
  { value: "chill", ko: "차분", en: "Chill" },
  { value: "normal", ko: "균형", en: "Normal" },
  { value: "epic", ko: "웅장", en: "Epic" },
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
  // 휴대폰에서 지난 방문의 펼친 패널을 되살리면 첫 화면 본문을 덮으므로 넓은 화면에서만 복원한다.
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

  // 모바일 설정 묶음의 OST 버튼이 보내는 요청. 열면 패널로, 닫으면 진입점으로 초점을 옮긴다.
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

  // Esc는 OST 영역 안에서 눌렀을 때만 패널을 닫는다(다른 대화상자의 Esc를 가로채지 않는다).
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
  const suspended = externallySuspended || experience.suspended || focusedTask;
  useSiteOstPanelPlacement(panelRef, expanded && !suspended, dock);
  const hasPublishedOst = playlistTracks.length > 0;
  // 접힌 알약이 떠 있는 동안 그 높이를 게시해 본문 하단 여백(--floating-stack-clearance)이
  // 알약까지 포함한 스택 총높이를 보장하게 한다. 펼친 패널은 하단 모서리를 통째로 쓰므로 제외한다.
  useElementHeight(asideRef, SITE_OST_PILL_HEIGHT_PROPERTY, !dock && !expanded);
  const playbackEpoch = useRef(0);
  // Async unlocks belong to this route and catalogue, not to a later screen or user intent.
  useEffect(() => () => { playbackEpoch.current += 1; }, [pathname, search, suspended, hasPublishedOst]);


  useEffect(() => {
    if (suspended) suspendBgmForContext(SITE_ROUTE_SUSPENSION);
    else resumeBgmForContext(SITE_ROUTE_SUSPENSION);
  }, [suspended]);

  useEffect(() => () => resumeBgmForContext(SITE_ROUTE_SUSPENSION), []);

  useEffect(() => {
    const controller = new AbortController();
    setSourceError("");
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
        setSourceError(reason instanceof Error ? reason.message : (korean ? "오리지널 OST를 불러오지 못했어요." : "Could not load the original OST."));
      });
    return () => controller.abort();
  }, [korean, setBgmEnabled]);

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
  const themeDescription = korean ? experience.description : experience.descriptionEn;
  const activePlaylistIndex = bgmMoodId.startsWith("playlist:")
    ? Number.parseInt(bgmMoodId.slice("playlist:".length), 10)
    : -1;
  const activeOstTrack = (Number.isInteger(activePlaylistIndex) && activePlaylistIndex >= 0 ? playlistTracks[activePlaylistIndex] : undefined)
    ?? playlistTracks.find((track) => track.title === bgmMood)
    ?? null;
  const activeLabel = activeOstTrack?.title || (hasPublishedOst ? themeLabel : (korean ? "오리지널 OST 준비 중" : "Original OST in production"));
  const playing = hasPublishedOst && bgmEnabled && !audio.muted;
  // 재생 중이 아닐 때는 알약을 아이콘 크기로 접어 하단 알림 열이 첫 화면 본문을 덮는 폭을 줄인다.
  // 곡 정보는 화면 읽기 전용으로 남기고, 펼치면(패널) 전체 정보를 그대로 보여 준다.
  const compactPill = !playing;
  // 헤더가 없는 보호 화면(404·로그인·결제 등)에는 알약이 붙을 자리가 없다. 재생 중이 아니면 띄우지 않는다
  // (음악을 켜는 길은 헤더가 있는 화면의 더보기 시트 '배경 음악'에 그대로 있다).
  const headerlessProtected = !isPublicCreativeRoute(pathname) && resolveCampusLocation(pathname, search)?.surface === "protected";
  if (!dock && headerlessProtected && !playing && !expanded) return null;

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
        <div ref={panelRef} data-site-ost-panel="true" className={cn("flex w-[min(26rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-line bg-panel/95 shadow-2xl backdrop-blur-xl", dock ? "md:absolute md:right-0 md:top-14" : "mb-2")}>
          <div className="flex shrink-0 items-start justify-between gap-3 border-b border-line px-4 py-3">
            <div className="min-w-0">
              <p className="flex flex-wrap items-center gap-2 text-xs font-black uppercase tracking-[0.06em] text-accent [word-break:keep-all]">
                <Music2 className="size-3.5 shrink-0" aria-hidden="true" />
                <span className="whitespace-nowrap">TOONSTUDIO</span>
                <span>ORIGINAL OST</span>
              </p>
              <p className="mt-1 truncate text-sm font-black text-fg">{themeLabel}</p>
              <p className="mt-1 text-xs leading-5 text-fg-2">{themeDescription}</p>
            </div>
            <button ref={panelClose} type="button" onClick={() => changeExpanded(false, "entry")} className="grid size-11 shrink-0 place-items-center rounded-full border border-line text-fg-2 hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" aria-label={korean ? "OST 플레이어 접기" : "Collapse OST player"}>
              <ChevronDown className="size-4" aria-hidden="true" />
            </button>
          </div>

          <div className="min-h-0 max-h-[min(65dvh,38rem,calc(100dvh-var(--service-status-overlay-clearance,0px)-12rem))] space-y-4 overflow-y-auto overscroll-contain p-4">
            <div className="rounded-xl border border-accent/25 bg-accent/5 px-3 py-2 text-xs leading-5 text-fg-2">
              <span className="font-black text-accent">{korean ? "오리지널 전용" : "Original only"}</span>
              <span>{korean ? " · 레퍼런스/스톡/브라우저 합성 BGM으로 자동 대체하지 않아요." : " · No automatic fallback to reference, stock, or browser-synthesized music."}</span>
            </div>

            <label className="flex min-h-10 items-center justify-between gap-3 rounded-xl border border-line bg-card px-3 py-2 text-xs font-semibold text-fg-2">
              <span>{korean ? "페이지 역할에 맞춰 OP · 테마 · ED 자동 전환" : "Follow page role with opening, theme and ending"}</span>
              <input type="checkbox" checked={followRoute} onChange={(event) => chooseFollowRoute(event.target.checked)} className="size-4 accent-[var(--color-accent)]" />
            </label>

            <div className="grid grid-cols-3 gap-2">
              <label className="text-[0.6875rem] font-semibold text-fg-2">
                {korean ? "스타일" : "Style"}
                <select aria-label={korean ? "OST 스타일" : "OST style"} className="mt-1 min-h-10 w-full rounded-xl border border-line bg-card px-2 text-xs text-fg outline-none focus:border-accent" value={style} onChange={(event) => chooseStyle(event.target.value as SiteOstStylePreference)}>
                  {STYLE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{korean ? option.ko : option.en}</option>)}
                </select>
              </label>
              <label className="text-[0.6875rem] font-semibold text-fg-2">
                {korean ? "강도" : "Intensity"}
                <select aria-label={korean ? "OST 강도" : "OST intensity"} className="mt-1 min-h-10 w-full rounded-xl border border-line bg-card px-2 text-xs text-fg outline-none focus:border-accent" value={intensity} onChange={(event) => chooseIntensity(event.target.value as SiteOstIntensity)}>
                  {INTENSITY_OPTIONS.map((option) => <option key={option.value} value={option.value}>{korean ? option.ko : option.en}</option>)}
                </select>
              </label>
              <label className="text-[0.6875rem] font-semibold text-fg-2">
                {korean ? "보컬" : "Vocal"}
                <select aria-label={korean ? "OST 보컬" : "OST vocal"} className="mt-1 min-h-10 w-full rounded-xl border border-line bg-card px-2 text-xs text-fg outline-none focus:border-accent" value={vocals} onChange={(event) => chooseVocals(event.target.value as SiteOstVocalPreference)}>
                  {VOCAL_OPTIONS.map((option) => <option key={option.value} value={option.value}>{korean ? option.ko : option.en}</option>)}
                </select>
              </label>
            </div>

            <SiteOstTrackSelect tracks={playlistTracks} activeTrack={activeOstTrack} korean={korean} onSelect={(id) => {
              const index = playlistTracks.findIndex((track) => track.id === id);
              if (index < 0) return;
              chooseFollowRoute(false);
              setBgmMood(`playlist:${index}`);
            }} />

            <label className="block text-xs font-semibold text-fg-2">
              <span className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5"><Volume2 className="size-3.5" aria-hidden="true" />{korean ? "OST 음량" : "OST volume"}</span>
                <span className="font-black text-fg">{Math.round(bgmVolume * 100)}%</span>
              </span>
              <input aria-label={korean ? "OST 음량" : "OST volume"} type="range" min={0} max={1} step={0.05} value={bgmVolume} onChange={(event) => setBgmVolume(Number(event.target.value))} className="mt-2 w-full accent-[var(--color-accent)]" disabled={!hasPublishedOst} />
            </label>

            <div className="flex items-center gap-2">
              <button type="button" onClick={() => void togglePlayback()} disabled={!hasPublishedOst} className={cn("inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl px-4 text-sm font-black focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent", hasPublishedOst ? "bg-accent text-on-accent hover:opacity-90" : "cursor-not-allowed bg-raised text-fg-3")}>
                {playing ? <Pause className="size-4" aria-hidden="true" /> : <Play className="size-4" aria-hidden="true" />}
                {playing ? (korean ? "잠시 멈춤" : "Pause") : hasPublishedOst ? (korean ? "음악 재생" : "Play music") : (korean ? "OST 제작 중" : "OST in production")}
              </button>
              <button type="button" disabled={!hasPublishedOst} onClick={() => { chooseFollowRoute(false); nextBgm(); }} className="grid size-11 shrink-0 place-items-center rounded-xl border border-line bg-card text-fg-2 hover:bg-raised hover:text-fg disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" aria-label={korean ? "다음 OST" : "Next OST"}>
                <SkipForward className="size-4" aria-hidden="true" />
              </button>
            </div>

            <div className="rounded-xl border border-line bg-card px-3 py-3 text-xs leading-5 text-fg-2" aria-live="polite">
              {activeOstTrack ? (
                <div className="mb-2 flex flex-wrap gap-1.5">
                  <span className="rounded-full border border-accent/30 bg-accent/10 px-2 py-0.5 font-black text-accent">{roleLabel(activeOstTrack.role, korean)}</span>
                  <span className="rounded-full border border-good/30 bg-good/10 px-2 py-0.5 font-black text-good">오리지널</span>
                  <span className="rounded-full border border-line px-2 py-0.5 text-fg-3">{activeOstTrack.vocalMode === "vocal" ? (korean ? "보컬" : "Vocal") : (korean ? "인스트루멘털" : "Instrumental")}</span>
                  <span className="rounded-full border border-line px-2 py-0.5 text-fg-3">{activeOstTrack.bpm} BPM</span>
                </div>
              ) : null}
              <p className="truncate font-bold text-fg">{playing ? "● " : "○ "}{activeLabel}</p>
              {activeOstTrack?.summary ? <p className="mt-1 text-fg-3">{activeOstTrack.summary}</p> : null}
              {bgmArtist ? <p className="mt-1 truncate">{bgmArtist}</p> : null}
              {activeOstTrack ? <p className="mt-1 text-fg-3">{activeOstTrack.provider === "ace-step" ? "ACE-Step 1.5 · Local generation recorded" : "Eleven Music v2.5 · C2PA requested"} · SHA {activeOstTrack.sha256.slice(0, 10)}…</p> : null}
              {bgmCreditUrl ? (
                <a href={bgmCreditUrl} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex min-h-7 items-center gap-1 text-accent underline underline-offset-4">
                  {korean ? "생성 출처·이용 조건" : "Generation provenance and terms"}<ExternalLink className="size-3" aria-hidden="true" />
                </a>
              ) : null}
              {sourceError ? <p className="mt-2 text-warn">{sourceError}</p> : null}
            </div>

            <Link to="/studio/assets/audio" className="inline-flex min-h-9 items-center gap-1.5 text-xs font-bold text-accent underline underline-offset-4">
              <Music2 className="size-3.5" aria-hidden="true" />
              {korean ? "내 작품의 오리지널 애니 OST 만들기" : "Create an original anime OST for my story"}
            </Link>
          </div>
        </div>
      ) : null}

      {dock ? <button ref={dockToggle} type="button" onClick={toggleExpanded} className="grid size-11 place-items-center rounded-lg border border-line bg-panel text-fg-2" aria-expanded={expanded} aria-label={korean ? "OST 설정" : "OST settings"}><Music2 size={18} aria-hidden="true" /></button> : <div data-site-ost-pill data-site-ost-pill-compact={compactPill || undefined} className={cn("flex items-center gap-1 rounded-full border border-line bg-panel/95 p-1.5 shadow-xl backdrop-blur-xl max-md:w-[6.625rem] max-md:max-w-none", compactPill ? "w-[6.625rem] max-w-none" : "max-w-[min(22rem,calc(100vw-2rem))]")}>
        <button type="button" onClick={() => void togglePlayback()} disabled={!hasPublishedOst} className={cn("grid size-11 shrink-0 place-items-center rounded-full transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent", !hasPublishedOst ? "cursor-not-allowed bg-raised text-fg-3" : playing ? "bg-accent text-on-accent" : "bg-raised text-fg-2 hover:text-fg")} aria-label={playing ? (korean ? "OST 일시정지" : "Pause OST") : (korean ? "OST 재생" : "Play OST")} aria-pressed={playing}>
          {playing ? <Pause className="size-4" aria-hidden="true" /> : <Play className="size-4" aria-hidden="true" />}
        </button>
        <button ref={pillToggle} type="button" onClick={toggleExpanded} className={cn("flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-full px-2 text-left hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent max-md:size-11 max-md:flex-none max-md:justify-center max-md:px-0", compactPill && "size-11 flex-none justify-center px-0")} aria-expanded={expanded}>
          <Music2 className={compactPill ? "size-4 shrink-0 text-fg-2" : "hidden size-4 shrink-0 text-fg-2 max-md:block"} aria-hidden="true" />
          <span className={cn("size-2 shrink-0 rounded-full", compactPill ? "hidden" : "max-md:hidden", playing ? "bg-good" : hasPublishedOst ? "bg-fg-3" : "bg-warn")} aria-hidden="true" />
          <span className={compactPill ? "sr-only" : "min-w-0 flex-1 max-md:sr-only"}>
            <span className="block truncate text-[0.6875rem] font-bold text-fg-3">{korean ? "오리지널 애니·웹툰 OST" : "Original animation · webtoon OST"}</span>
            <span className="block truncate text-xs font-black text-fg">{activeLabel}</span>
          </span>
          {expanded ? <ChevronDown className={cn("size-4 shrink-0 text-fg-3 max-md:hidden", compactPill && "hidden")} aria-hidden="true" /> : <ChevronUp className={cn("size-4 shrink-0 text-fg-3 max-md:hidden", compactPill && "hidden")} aria-hidden="true" />}
        </button>
      </div>}
    </aside>
  );
  return dock ? createPortal(player, dock) : player;
}

export default SiteBackgroundMusicPlayer;
