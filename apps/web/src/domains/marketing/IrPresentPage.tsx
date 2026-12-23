import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";

import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { useI18n } from "@/shared/lib/i18n";
import { useDocumentTitle } from "@/shared/seo/use-document-title";
import { useModalFocus } from "@/shared/lib/use-modal-focus";
import { translateBilingualValueForActiveLocale } from "@/shared/lib/i18n-bilingual-copy";

import "./ir-present-page.css";
import "./ir-interactive-moat.css";

import {
  buildIrPresentCueSheetCsv,
  downloadIrPresentCsv,
  filterIrPresentScenes,
  parseInitialIrSceneIndex,
} from "./ir-present-csv";
import { SCENE_META, TOTAL } from "./ir-present-scene-data";
import { getIrNarrationSource, isIrNarrationCurrent } from "./ir-present-narration";
import { SCENE_NODES_A } from "./ir-present-scenes-a";
import { SCENE_NODES_B } from "./ir-present-scenes-b";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("ir-present", ko, en);

const SHARED_PRODUCT_TOUR_BGM_SRC = "/brand/product-tour/toonstudio-product-tour-bgm.m4a";
const BGM_BASE_VOLUME = 0.14;
const BGM_DUCK_VOLUME = 0.045;
const BGM_PREF_KEY = "ir-present-bgm-on";

const readBgmPref = (): boolean => {
  try {
    return window.localStorage.getItem(BGM_PREF_KEY) !== "off";
  } catch {
    return true;
  }
};

const SCENE_NODES = [...SCENE_NODES_A, ...SCENE_NODES_B];

export function IrPresentPage() {
  const presentLocale: "ko" | "en" = useI18n((state) => state.lang) === "en" ? "en" : "ko";
  useDocumentTitle(bi("툰스튜디오 IR · 발표 플레이어", "ToonStudio IR · Presentation player"));
  const narrationAvailable = isIrNarrationCurrent()
    && SCENE_META.every((scene) => getIrNarrationSource(scene.audio) !== null);

  const [idx, setIdx] = useState(() =>
    parseInitialIrSceneIndex(
      window.location.search || "",
      window.location.hash || "",
      TOTAL,
    ),
  );
  const [playing, setPlaying] = useState(false);
  const [soundOn, setSoundOn] = useState(true);
  const [bgmOn, setBgmOn] = useState<boolean>(readBgmPref);
  const [soundMode, setSoundMode] = useState<"on" | "narr" | "off">("on");
  const [chaptersOpen, setChaptersOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const toolsRef = useRef<HTMLDivElement>(null);
  const [chapterQuery, setChapterQuery] = useState("");
  const [copiedSceneLink, setCopiedSceneLink] = useState(false);
  const [toastState, setToastState] = useState<{ id: number; msg: string } | null>(null);
  const [backward, setBackward] = useState(false);

  const stageRef = useRef<HTMLDivElement>(null);
  const chaptersRef = useRef<HTMLDivElement>(null);
  useModalFocus(chaptersRef, chaptersOpen, {
    lockScroll: false,
    onEscape: () => setChaptersOpen(false),
  });
  const narrRef = useRef<HTMLAudioElement>(null);
  const bgmRef = useRef<HTMLAudioElement>(null);
  const idxRef = useRef(idx);
  const playingRef = useRef(false);
  const soundOnRef = useRef(true);
  const bgmOnRef = useRef(readBgmPref());
  const unlockedRef = useRef(false);
  const gapTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const narrFailedRef = useRef<Set<number>>(new Set());
  const narrSrcRef = useRef("");
  const countedRef = useRef(new WeakSet<Element>());
  const touchRef = useRef<{ x: number; y: number } | null>(null);

  const indexedScenes = useMemo(
    () =>
      SCENE_META.map((scene, index) => ({
        index,
        title: scene.title,
        kicker: scene.kicker,
        audio: scene.audio,
        dwell: scene.dwell,
      })),
    [],
  );
  const visibleChapters = useMemo(
    () => filterIrPresentScenes(indexedScenes, chapterQuery),
    [chapterQuery, indexedScenes],
  );

  const dwellMs = (i: number) => (SCENE_META[i]?.dwell ?? 15) * 1000;

  const showToast = (msg: string, ms = 2600) => {
    setToastState({ id: Date.now(), msg });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastState(null), ms);
  };

  const duck = (on: boolean) => {
    if (bgmRef.current) bgmRef.current.volume = on ? BGM_DUCK_VOLUME : BGM_BASE_VOLUME;
  };

  const unlockAudio = () => {
    if (unlockedRef.current) return;
    unlockedRef.current = true;
    if (soundOnRef.current && bgmOnRef.current) {
      const p = bgmRef.current?.play();
      if (p) p.catch(() => {});
    }
  };

  const clearGap = () => {
    if (gapTimerRef.current) {
      window.clearTimeout(gapTimerRef.current);
      gapTimerRef.current = null;
    }
  };

  const scheduleAdvance = (ms: number) => {
    clearGap();
    gapTimerRef.current = window.setTimeout(() => {
      if (!playingRef.current) return;
      if (idxRef.current < TOTAL - 1) {
        setIdx(idxRef.current + 1);
      } else {
        playingRef.current = false;
        setPlaying(false);
        duck(false);
        if (soundOnRef.current) setSoundMode("on");
        showToast(bi("발표가 끝났습니다 — 수고하셨습니다", "Presentation finished — thank you"));
      }
    }, ms);
  };

  const playSceneAudio = () => {
    clearGap();
    const i = idxRef.current;
    const narr = narrRef.current;
    if (!narrationAvailable || !soundOnRef.current || !narr || narrFailedRef.current.has(i)) {
      narr?.pause();
      duck(false);
      if (soundOnRef.current) setSoundMode("on");
      scheduleAdvance(dwellMs(i));
      return;
    }
    const src = getIrNarrationSource(SCENE_META[i].audio);
    if (!src) {
      scheduleAdvance(dwellMs(i));
      return;
    }
    if (narrSrcRef.current !== src) {
      narr.src = src;
      narrSrcRef.current = src;
    }
    narr.currentTime = 0;
    const p = narr.play();
    if (p) p.catch(() => { if (playingRef.current) scheduleAdvance(dwellMs(idxRef.current)); });
  };

  const applyPlaying = (on: boolean) => {
    playingRef.current = on;
    setPlaying(on);
    if (on) {
      unlockAudio();
      playSceneAudio();
    } else {
      narrRef.current?.pause();
      clearGap();
      duck(false);
      if (soundOnRef.current) setSoundMode("on");
    }
  };

  const goTo = (next: number) => {
    const clamped = Math.max(0, Math.min(TOTAL - 1, next));
    setBackward(clamped < idxRef.current);
    setIdx(clamped);
  };

  const step = (d: number) => {
    const target = idxRef.current + d;
    if (target < 0 || target >= TOTAL) return;
    goTo(target);
  };

  const applySound = (on: boolean) => {
    soundOnRef.current = on;
    setSoundOn(on);
    if (!on) {
      narrRef.current?.pause();
      bgmRef.current?.pause();
      duck(false);
      setSoundMode("off");
      if (playingRef.current) scheduleAdvance(dwellMs(idxRef.current));
    } else {
      setSoundMode("on");
      if (unlockedRef.current && bgmOnRef.current) {
        const p = bgmRef.current?.play();
        if (p) p.catch(() => {});
      }
      if (playingRef.current) playSceneAudio();
    }
  };

  const applyBgm = (on: boolean) => {
    bgmOnRef.current = on;
    setBgmOn(on);
    try {
      window.localStorage.setItem(BGM_PREF_KEY, on ? "on" : "off");
    } catch {
      /* 저장할 수 없는 환경에서는 이번 세션에만 적용한다. */
    }
    const bgm = bgmRef.current;
    if (!bgm) return;
    if (!on) {
      bgm.pause();
      return;
    }
    const narr = narrRef.current;
    bgm.volume = narr && !narr.paused && !narr.ended ? BGM_DUCK_VOLUME : BGM_BASE_VOLUME;
    if (soundOnRef.current && unlockedRef.current) {
      const p = bgm.play();
      if (p) p.catch(() => {});
    }
  };

  const toggleFullscreen = () => {
    try {
      if (document.fullscreenElement) void document.exitFullscreen();
      else {
        const p = stageRef.current?.requestFullscreen();
        if (p) p.catch(() => showToast(bi("이 브라우저에서는 전체화면이 제한됩니다", "Fullscreen is restricted in this browser")));
      }
    } catch {
      showToast(bi("이 브라우저에서는 전체화면이 제한됩니다", "Fullscreen is restricted in this browser"));
    }
  };

  async function handleCopySceneLink() {
    const url = `${window.location.origin}${window.location.pathname}?scene=${idx + 1}#s=${idx + 1}`;
    try {
      await navigator.clipboard?.writeText(url);
      setCopiedSceneLink(true);
      window.setTimeout(() => setCopiedSceneLink(false), 1800);
    } catch {
      setCopiedSceneLink(false);
    }
  }

  function handleExportCueSheetCsv() {
    const csv = buildIrPresentCueSheetCsv(visibleChapters);
    downloadIrPresentCsv("toonstudio-ir-present-cuesheet.csv", csv);
  }

  useEffect(() => {
    idxRef.current = idx;
    try {
      window.history.replaceState(null, "", `#s=${idx + 1}`);
    } catch {
      /* 해시를 쓸 수 없는 환경에서는 발표를 계속한다. */
    }
    const root = stageRef.current;
    const active = root?.querySelector(".scene.active");
    if (active) {
      active.scrollTop = 0;
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const timers: number[] = [];
      active.querySelectorAll(".rv").forEach((el, i) => {
        if (el.classList.contains("in")) return;
        if (reduced) {
          el.classList.add("in");
          return;
        }
        timers.push(window.setTimeout(() => el.classList.add("in"), Math.min(i * 70, 840)));
      });
      active.querySelectorAll("[data-count]").forEach((el) => {
        if (countedRef.current.has(el)) return;
        countedRef.current.add(el);
        const target = parseInt(el.getAttribute("data-count") ?? "0", 10);
        const fmt = (n: number) => n.toLocaleString("en-US");
        if (reduced) {
          el.textContent = fmt(target);
          return;
        }
        el.textContent = "0";
        const dur = 1300;
        let t0: number | null = null;
        const tick = (ts: number) => {
          if (!t0) t0 = ts;
          const progress = Math.min((ts - t0) / dur, 1);
          const eased = 1 - Math.pow(1 - progress, 3);
          el.textContent = fmt(Math.round(target * eased));
          if (progress < 1) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
      return () => {
        timers.forEach((t) => window.clearTimeout(t));
        active.querySelectorAll(".rv:not(.in)").forEach((el) => el.classList.add("in"));
      };
    }
    return undefined;
  }, [idx]);

  const onScenePlaybackEffect = useEffectEvent(() => {
    if (playingRef.current) playSceneAudio();
    else {
      narrRef.current?.pause();
      clearGap();
    }
  });

  useEffect(() => {
    onScenePlaybackEffect();
  }, [idx]);

  const setupPresentationEffect = useEffectEvent(() => {
    if (bgmRef.current) bgmRef.current.volume = BGM_BASE_VOLUME;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const unlock = () => unlockAudio();
    window.addEventListener("pointerdown", unlock, { passive: true });
    window.addEventListener("keydown", unlock);
    const introTimer = window.setTimeout(() => {
      if (!playingRef.current && window.innerWidth > 720) {
        showToast(bi("← → 이동 · Space 자동 발표 · F 전체화면 · M 소리 · B 배경음 · C 목차", "← → move · Space auto-play · F fullscreen · M sound · B music · C chapters"), 4200);
      }
    }, 900);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
      window.clearTimeout(introTimer);
      clearGap();
    };
  });

  useEffect(() => setupPresentationEffect(), []);

  const onKey = useEffectEvent((event: KeyboardEvent) => {
    const target = event.target instanceof HTMLElement ? event.target : null;
    if (
      target !== null &&
      (target.matches("input, select, textarea, button, a") ||
        (target.closest('[data-ir-interactive-control="true"]') !== null &&
          (event.key === " " ||
            event.key === "Spacebar" ||
            event.key === "ArrowLeft" ||
            event.key === "ArrowRight" ||
            event.key === "Home" ||
            event.key === "End")))
    ) {
      return;
    }
    const k = event.key;
    if (k === " " || k === "Spacebar") {
      event.preventDefault();
      if (!chaptersOpen) applyPlaying(!playingRef.current);
    } else if (k === "ArrowRight" || k === "PageDown") {
      event.preventDefault();
      unlockAudio();
      step(1);
    } else if (k === "ArrowLeft" || k === "PageUp") {
      event.preventDefault();
      unlockAudio();
      step(-1);
    } else if (k === "Home") {
      event.preventDefault();
      goTo(0);
    } else if (k === "End") {
      event.preventDefault();
      goTo(TOTAL - 1);
    } else if (k === "f" || k === "F") {
      toggleFullscreen();
    } else if (k === "m" || k === "M") {
      unlockAudio();
      const next = !soundOnRef.current;
      applySound(next);
      showToast(next ? bi("소리를 켰습니다", "Sound on") : bi("소리를 껐습니다 (M)", "Sound off (M)"));
    } else if (k === "b" || k === "B") {
      unlockAudio();
      const next = !bgmOnRef.current;
      applyBgm(next);
      showToast(next ? bi("배경음을 켰습니다", "Music on") : bi("배경음을 껐습니다 (B)", "Music off (B)"));
    } else if (k === "c" || k === "C") {
      setChaptersOpen((open) => !open);
    } else if (k === "Escape" && chaptersOpen) {
      setChaptersOpen(false);
    }
  });

  useEffect(() => {
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // 도구 모음은 Esc나 바깥을 누르면 닫힌다. Esc로 닫으면 연 단추로 초점을 돌린다.
  useEffect(() => {
    if (!toolsOpen) return;
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setToolsOpen(false);
      toolsRef.current?.querySelector("button")?.focus();
    };
    const onOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !toolsRef.current?.contains(event.target)) setToolsOpen(false);
    };
    window.addEventListener("keydown", onEscape);
    window.addEventListener("pointerdown", onOutside);
    return () => {
      window.removeEventListener("keydown", onEscape);
      window.removeEventListener("pointerdown", onOutside);
    };
  }, [toolsOpen]);

  const onStageStartClick = useEffectEvent((event: MouseEvent) => {
    if (!(event.target instanceof Element) || !event.target.closest(".js-start")) return;
    unlockAudio();
    applyPlaying(true);
    showToast(bi("자동 발표를 시작합니다 — Space로 언제든 멈출 수 있어요", "Auto-play started — press Space to pause anytime"));
  });

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    stage.addEventListener("click", onStageStartClick);
    return () => stage.removeEventListener("click", onStageStartClick);
  }, []);

  const onTouchStart = (event: React.TouchEvent) => {
    if (event.target instanceof HTMLElement && event.target.matches("input, select, textarea")) {
      touchRef.current = null;
      return;
    }
    touchRef.current = { x: event.changedTouches[0].clientX, y: event.changedTouches[0].clientY };
  };

  const onTouchEnd = (event: React.TouchEvent) => {
    const start = touchRef.current;
    touchRef.current = null;
    if (!start) return;
    const dx = event.changedTouches[0].clientX - start.x;
    const dy = event.changedTouches[0].clientY - start.y;
    if (Math.abs(dx) > 64 && Math.abs(dx) > Math.abs(dy) * 1.6) {
      unlockAudio();
      step(dx < 0 ? 1 : -1);
    }
  };

  const meta = SCENE_META[idx];

  return (
    <div className="ir-present">
      <div className="stage" ref={stageRef} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
        <div className="progress-top">
          <progress className="compact-progress" aria-label={bi("발표 진행", "Presentation progress")} max={TOTAL} value={idx + 1} />
          <div className="segments">
            {SCENE_META.map((sceneMeta, i) => (
              <span key={sceneMeta.title} aria-hidden="true" className={i < idx ? "done" : i === idx ? "now" : undefined} />
            ))}
            {/* 스물네 칸을 하나씩 단추로 두지 않고, 막대 하나를 누르거나 끌어 장면을 옮긴다. */}
            <input
              type="range"
              min={1}
              max={TOTAL}
              value={idx + 1}
              aria-label={bi("장면 고르기", "Choose a scene")}
              aria-valuetext={bi(`${idx + 1}번 씬 — ${meta.title}`, `Scene ${idx + 1} — ${meta.title}`)}
              onChange={(event) => { unlockAudio(); goTo(Number(event.target.value) - 1); }}
              onKeyDown={(event) => {
                // range의 기본 PageUp/PageDown은 발표 리모컨 방향과 반대라 발표 단축키와 같게 맞춘다.
                if (event.key !== "PageDown" && event.key !== "PageUp") return;
                event.preventDefault();
                unlockAudio();
                step(event.key === "PageDown" ? 1 : -1);
              }}
            />
          </div>
        </div>

        <div className="scenes">
          {SCENE_NODES.map((node, i) => (
            <section key={SCENE_META[i].title} aria-hidden={i !== idx} className={i === idx ? `scene active${backward ? " from-left" : ""}` : "scene"}>
              {node}
            </section>
          ))}
        </div>

        <button className="edge-nav edge-prev" type="button" aria-label={bi("이전 씬", "Previous scene")} disabled={idx === 0} onClick={() => { unlockAudio(); step(-1); }}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M15 5l-7 7 7 7" /></svg>
        </button>
        <button className="edge-nav edge-next" type="button" aria-label={bi("다음 씬", "Next scene")} disabled={idx === TOTAL - 1} onClick={() => { unlockAudio(); step(1); }}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M9 5l7 7-7 7" /></svg>
        </button>

        <div className={toastState ? "toast show" : "toast"} role="status" aria-live="polite">{toastState?.msg ?? ""}</div>

        <footer className="hud">
          <span className="brand">Toon<b>Studio</b></span>
          <span className="hud-counter"><b>{idx + 1}</b> / <span>{TOTAL}</span></span>
          <span className="hud-scene">{meta.title}</span>
          <div className="hud-center">
            <button className="hud-btn min-h-11" type="button" aria-label={bi("이전 씬", "Previous scene")} disabled={idx === 0} onClick={() => { unlockAudio(); step(-1); }}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M15 5l-7 7 7 7" /></svg>
              {bi("이전", "Previous")}
            </button>
            <button className="hud-btn primary min-h-11" type="button" aria-pressed={playing} onClick={() => { applyPlaying(!playingRef.current); }}>
              <svg viewBox="0 0 24 24" fill="currentColor">
                {playing ? <path d="M6.5 4.5h4v15h-4zM13.5 4.5h4v15h-4z" /> : <path d="M7 4.5v15l13-7.5z" />}
              </svg>
              <span>{playing ? bi("정지", "Pause") : bi("재생", "Play")}</span>
            </button>
            <button className="hud-btn min-h-11" type="button" aria-label={bi("다음 씬", "Next scene")} disabled={idx === TOTAL - 1} onClick={() => { unlockAudio(); step(1); }}>
              {bi("다음", "Next")}
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M9 5l7 7-7 7" /></svg>
            </button>
          </div>
          <span className={`sound-state ${soundMode}`} title={narrationAvailable ? undefined : bi("내레이션은 화면 문안과의 일치 확인 후 제공됩니다.", "Narration will be provided after it is checked against the on-screen text.")}><span className="led" /><span className="txt">{soundMode === "off" ? bi("소리 꺼짐", "Sound off") : !narrationAvailable ? bi("화면 문안으로 진행", "Following on-screen text") : soundMode === "narr" ? bi("내레이션 재생 중", "Narration playing") : bi("소리 켜짐", "Sound on")}</span></span>
          {/* 전체화면에서는 무대 밖 목록이 보이지 않으므로, 도구 모음을 무대 안에 둔다. */}
          <div className="hud-tools" ref={toolsRef}>
            <button className="hud-btn min-h-11 min-w-11 justify-center" type="button" aria-label={bi("발표 도구", "Presentation tools")} aria-expanded={toolsOpen} aria-controls="ir-present-tools" onClick={() => setToolsOpen((open) => !open)}>
              <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" /></svg>
            </button>
            <div id="ir-present-tools" className="hud-tools__panel" role="group" aria-label={bi("발표 도구", "Presentation tools")} hidden={!toolsOpen}>
              <button className="hud-btn min-h-11" type="button" aria-haspopup="dialog" aria-expanded={chaptersOpen} onClick={() => { toolsRef.current?.querySelector("button")?.focus(); setToolsOpen(false); setChaptersOpen((open) => !open); }}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M4 7h16M4 12h16M4 17h10" /></svg>
                {bi("목차", "Chapters")}
              </button>
              <button className="hud-btn min-h-11" type="button" aria-pressed={soundOn} aria-label={bi("소리 켜기/끄기 (M)", "Toggle sound (M)")} onClick={() => { unlockAudio(); const next = !soundOnRef.current; applySound(next); showToast(next ? bi("소리를 켰습니다", "Sound on") : bi("소리를 껐습니다 (M)", "Sound off (M)")); }}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M11 5 6 9H3v6h3l5 4z" fill="currentColor" stroke="none" /><path className="sw" style={{ display: soundOn ? undefined : "none" }} d="M15.5 8.5a5 5 0 0 1 0 7" /><path className="sw" style={{ display: soundOn ? undefined : "none" }} d="M18 6a8.5 8.5 0 0 1 0 12" /></svg>
                {bi("소리", "Sound")}
              </button>
              <button className="hud-btn min-h-11" type="button" aria-pressed={bgmOn} aria-label={bi("배경음 켜기/끄기 (B)", "Toggle music (B)")} onClick={() => { unlockAudio(); const next = !bgmOnRef.current; applyBgm(next); showToast(next ? bi("배경음을 켰습니다", "Music on") : bi("배경음을 껐습니다 (B)", "Music off (B)")); }}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 18.5v-13L19 3.5v13" /><circle cx="6.5" cy="18.5" r="2.5" /><circle cx="16.5" cy="16.5" r="2.5" /><path style={{ display: bgmOn ? "none" : undefined }} d="M4 4l16 16" /></svg>
                {bi("배경음", "Music")}
              </button>
              <button className="hud-btn min-h-11" type="button" aria-label={bi("전체화면 (F)", "Fullscreen (F)")} onClick={() => { toggleFullscreen(); }}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></svg>
                {bi("전체화면", "Fullscreen")}
              </button>
            </div>
          </div>
          <span className="hud-keys"><b>←</b> <b>→</b> {bi("이동", "move")} · <b>Space</b> {bi("재생", "play")} · <b>F</b> {bi("전체화면", "fullscreen")} · <b>M</b> {bi("소리", "sound")} · <b>B</b> {bi("배경음", "music")} · <b>C</b> {bi("목차", "chapters")}</span>
        </footer>

        <div
          ref={chaptersRef}
          hidden={!chaptersOpen}
          className={chaptersOpen ? "chapters-overlay open" : "chapters-overlay"}
          role="dialog"
          aria-modal="true"
          aria-label={bi("발표 목차", "Presentation chapters")}
        >
          <div className="chapters-panel">
            <h2>{bi("발표 목차", "Presentation chapters")}</h2>
            <p className="sub">{bi("씬을 누르면 바로 그 장면으로 이동합니다. (단축키 C 또는 Esc로 닫기)", "Select a scene to jump to it. (C or Esc to close)")}</p>
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <label className="sr-only" htmlFor="ir-present-chapter-search">
                {bi("발표 씬 검색", "Search scenes")}
              </label>
              <input
                id="ir-present-chapter-search"
                type="search"
                data-testid="ir-present-chapter-search"
                value={chapterQuery}
                onChange={(event) => setChapterQuery(event.target.value)}
                placeholder={bi("씬 번호·제목 검색", "Search scene number or title")}
                className="min-h-11 flex-1 rounded-xl border border-line bg-panel px-3 text-sm text-fg"
              />
              <button
                type="button"
                data-testid="ir-present-copy-link"
                onClick={() => void handleCopySceneLink()}
                className="btn btn-ghost min-h-11"
              >
                {copiedSceneLink ? bi("씬 주소 복사됨", "Scene link copied") : bi("현재 씬 주소 복사", "Copy scene link")}
              </button>
              <button
                type="button"
                data-testid="ir-present-export-csv"
                disabled={visibleChapters.length === 0}
                onClick={handleExportCueSheetCsv}
                className="btn btn-ghost min-h-11"
              >
                {bi("큐시트 CSV 저장", "Save cue sheet CSV")}
              </button>
            </div>
            <SurfaceTelemetryAudioHud
              testId="ir-present-telemetry-hud"
              locale={presentLocale}
              title={bi("발표 씬 진행·검색 분포", "Presentation scene progress & filter")}
              summaryBadge={`${idx + 1} / ${TOTAL}`}
              className="mb-3"
              segments={[
                { id: "done", label: bi("진행 완료", "Completed"), value: idx, tone: "good" },
                { id: "current", label: bi("현재 씬", "Current"), value: 1, tone: "accent" },
                { id: "remaining", label: bi("남은 씬", "Remaining"), value: Math.max(0, TOTAL - idx - 1), tone: "cool" },
              ]}
            />
            <div className="chapter-grid">
              {visibleChapters.map((sceneRow) => (
                <button
                  key={sceneRow.title}
                  type="button"
                  className={sceneRow.index === idx ? "chapter-item now min-h-11" : "chapter-item min-h-11"}
                  aria-current={sceneRow.index === idx ? "step" : undefined}
                  onClick={() => { unlockAudio(); setChaptersOpen(false); goTo(sceneRow.index); }}
                >
                  <span className="n">{String(sceneRow.index + 1).padStart(2, "0")}</span>
                  <span className="t">{sceneRow.title}{sceneRow.kicker ? <small>{sceneRow.kicker}</small> : null}</span>
                  <span className="dur">{bi(`약 ${sceneRow.dwell}초`, `~${sceneRow.dwell}s`)}</span>
                </button>
              ))}
            </div>
            <div className="chapters-close">
              <button className="btn btn-ghost min-h-11" type="button" onClick={() => setChaptersOpen(false)}>{bi("닫기", "Close")}</button>
            </div>
          </div>
        </div>

        {/* eslint-disable-next-line jsx-a11y/media-has-caption -- Scene narration for the presentation; the same content is shown as on-screen text in every scene. */}
        {narrationAvailable ? <audio
          ref={narrRef}
          preload="none"
          onPlay={() => { duck(true); if (soundOnRef.current) setSoundMode("narr"); }}
          onPause={() => { duck(false); if (soundOnRef.current) setSoundMode("on"); }}
          onEnded={() => {
            duck(false);
            if (soundOnRef.current) setSoundMode("on");
            if (playingRef.current) scheduleAdvance(1700);
          }}
          onError={() => {
            narrFailedRef.current.add(idxRef.current);
            duck(false);
            if (playingRef.current) scheduleAdvance(dwellMs(idxRef.current));
          }}
        /> : null}
        {/* eslint-disable-next-line jsx-a11y/media-has-caption -- Background music only; there is no speech to caption. */}
        <audio ref={bgmRef} src={SHARED_PRODUCT_TOUR_BGM_SRC} loop preload="auto" />
      </div>
    </div>
  );
}
