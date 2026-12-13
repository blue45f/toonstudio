import { ArrowRight, CalendarDays, MessageSquareText, PanelsTopLeft, Pause, PenLine, Play } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent } from "react";

import { useStudioQuickStartLink } from "@/domains/creator/public/studio-quick-start";
import { useAtelierMotion } from "@/shared/components/site-experience/use-atelier-motion";
import { usePointerTilt } from "@/shared/hooks/use-pointer-tilt";
import { useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";
import { takePublicOpening } from "@/shared/lib/public-opening";
import { PRODUCT_IDENTITY } from "@/shared/lib/product-identity";
import Link from "@/shared/navigation/router-link";

import { HomeNowCard } from "../HomeNowCard";
import { HomeQuickDrawBlockedNotice } from "../home-quick-draw/HomeQuickDrawBlockedNotice";
import {
  HOME_SCENE_REEL_FIRST_STROKE_KEY,
  HOME_SCENE_REEL_ONCE_MS,
  HOME_SCENE_REEL_SCENE_MS,
  HOME_SCENE_REEL_SCENES,
} from "./home-scene-reel-content";
import { ComicPlate } from "./ComicPlate";
import { HomeSceneStage } from "./HomeSceneStage";
import "./home-scene-reel.css";

/** 스크립트가 늦게 뜨거나 새 탭으로 열 때 주 행동이 가는 곳. */
const START_FALLBACK_HREF = "/create";
const SCENE_ICONS = { draw: PenLine, panel: PanelsTopLeft, story: MessageSquareText, finish: CalendarDays } as const;

/**
 * still: 끝 그림에 서 있다. once: 지금 장면을 한 번 그리고 끝 그림에서 멈춘다(다음 장면으로 넘어가지 않는다).
 * playing: 방문자가 재생을 눌러 장면이 차례로 돈다. paused: 재생 중에 멈췄다.
 */
type ReelPlayback = "still" | "once" | "playing" | "paused";

function firstStrokeSeen(): boolean {
  try {
    return typeof sessionStorage !== "undefined" && sessionStorage.getItem(HOME_SCENE_REEL_FIRST_STROKE_KEY) === "1";
  } catch {
    // 저장소를 막은 브라우저: 매번 첫 방문처럼 굴면 반복이 되므로 그리지 않는다.
    return true;
  }
}

function rememberFirstStroke() {
  try {
    sessionStorage.setItem(HOME_SCENE_REEL_FIRST_STROKE_KEY, "1");
  } catch {
    // 기록하지 못해도 이번 화면에서는 한 번만 그린다.
  }
}

/**
 * 홈 첫 화면. 처음 온 세션에는 첫 장을 한 번 펼치고 멈춘다(모션 허용·데이터 절약 아님·화면 안일 때).
 * 그 뒤 장면이 이어지는 것은 방문자가 재생을 누를 때뿐이다.
 */
export function HomeSceneReelHero() {
  useLayoutEffect(() => takePublicOpening("home"), []);
  const bi = useBilingualLocalizer("domains.marketing.ReferenceCreatorDashboard");
  // 주 행동은 탭 한 번에 새 웹툰 원고를 만들어 캔버스로 간다(마법사를 거치지 않는다).
  const quickDraw = useStudioQuickStartLink("webtoon");
  const quickDrawNoticeId = useId();
  const sceneDescriptionId = useId();
  const { hostRef, running, motionAllowed, saveData } = useAtelierMotion({ honorDefaultCalm: false });
  const stageTilt = usePointerTilt<HTMLElement>({
    maxTilt: 4.5,
    disabled: !motionAllowed || saveData,
    perspectivePx: 1120,
    enableSpecularRim: false,
  });
  const [playback, setPlayback] = useState<ReelPlayback>(() => (motionAllowed && !saveData && !firstStrokeSeen() ? "once" : "still"));
  const reelAuto = motionAllowed && playback !== "still";
  const reelRunning = running && (playback === "playing" || playback === "once");
  const [index, setIndex] = useState(0);
  const [unavailable, setUnavailable] = useState<ReadonlySet<string>>(() => new Set());
  const touchOrigin = useRef<{ x: number; y: number } | null>(null);
  // 포인터로 고른 장면은 잠깐 겹쳐 바꾸고, 방향키·Enter로 고른 장면은 바로 바꾼다.
  const [sceneSwap, setSceneSwap] = useState<"fade" | "cut">("cut");
  const scenesRef = useRef<HTMLDivElement | null>(null);
  // 장면 막대 네 칸은 Tab 한 번에 지나가고 안에서는 방향키로 옮긴다. 초점이 밖에 있을 때는 지금 장면이 정지점이다.
  const [sceneFocusIndex, setSceneFocusIndex] = useState<number | null>(null);
  const sceneCount = HOME_SCENE_REEL_SCENES.length;
  const scene = HOME_SCENE_REEL_SCENES[index] ?? HOME_SCENE_REEL_SCENES[0];
  const compact = saveData || unavailable.has(scene.id);
  const caption = compact && scene.lineArtPromise ? scene.lineArtPromise : scene.promise;
  const firstStroke = playback === "once" && index === 0 && sceneSwap === "cut";

  useEffect(() => {
    if (playback === "once" && reelRunning) rememberFirstStroke();
  }, [playback, reelRunning]);

  const reelStyle: CSSProperties & Record<`--${string}`, string> = {
    "--home-reel-scene-ms": `${playback === "once" ? HOME_SCENE_REEL_ONCE_MS : HOME_SCENE_REEL_SCENE_MS}ms`,
  };

  const chooseScene = (nextIndex: number, byPointer: boolean) => {
    setSceneSwap(byPointer && motionAllowed ? "fade" : "cut");
    // 포인터로 고른 장면은 그 장면을 한 번 그려 보여 준다(자동 재생 중이면 그대로 이어서 돈다).
    if (byPointer && motionAllowed && playback !== "playing") setPlayback("once");
    if (!byPointer && playback === "once") setPlayback("still");
    if (nextIndex !== index) setIndex(nextIndex);
  };

  const finishSceneProgress = () => {
    if (playback === "once") {
      setPlayback("still");
      return;
    }
    if (reelRunning) {
      setSceneSwap("cut");
      setIndex((index + 1) % sceneCount);
    }
  };

  const moveSceneFocus = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.nativeEvent.isComposing) return;
    const from = sceneFocusIndex ?? index;
    const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
    const to = event.key === (rtl ? "ArrowLeft" : "ArrowRight") || event.key === "ArrowDown" ? (from + 1) % sceneCount
      : event.key === (rtl ? "ArrowRight" : "ArrowLeft") || event.key === "ArrowUp" ? (from - 1 + sceneCount) % sceneCount
        : event.key === "Home" ? 0
          : event.key === "End" ? sceneCount - 1
            : null;
    if (to === null) return;
    event.preventDefault();
    setSceneFocusIndex(to);
    scenesRef.current?.querySelectorAll<HTMLButtonElement>("button")[to]?.focus();
  };

  return (
    <div ref={hostRef} data-hero-motion="true" data-motion={reelRunning ? "playing" : "paused"}>
      <section
        ref={stageTilt.ref}
        {...stageTilt.handlers}
        className="home-reel"
        aria-labelledby="creator-hero-title"
        data-reel-running={reelRunning ? "true" : "false"}
        data-motion-enabled={motionAllowed && !saveData}
        data-reel-auto={reelAuto ? "true" : "false"}
        data-reel-playback={playback}
        data-reel-scene={scene.id}
        data-scene-swap={sceneSwap}
        data-first-stroke={firstStroke ? "true" : undefined}
        style={reelStyle}
      >
        <div
          className="home-reel__stage"
          aria-hidden="true"
          onTouchStart={(event) => {
            const point = event.touches[0];
            touchOrigin.current = point && event.touches.length === 1 ? { x: point.clientX, y: point.clientY } : null;
          }}
          onTouchCancel={() => { touchOrigin.current = null; }}
          onTouchEnd={(event) => {
            const origin = touchOrigin.current;
            touchOrigin.current = null;
            const point = event.changedTouches[0];
            if (!point || !origin || event.touches.length) return;
            const dx = point.clientX - origin.x;
            const dy = point.clientY - origin.y;
            if (Math.abs(dx) < Math.max(44, 1.6 * Math.abs(dy))) return;
            const direction = getComputedStyle(event.currentTarget).direction === "rtl" ? -1 : 1;
            chooseScene((index - direction * Math.sign(dx) + sceneCount) % sceneCount, true);
          }}
        >
          <ComicPlate
            scene={scene.id}
            compact={compact}
            onUnavailable={(id) => setUnavailable((previous) => new Set(previous).add(id))}
          >
            <HomeSceneStage
              sceneId={scene.id}
              preload={playback === "playing"}
              swap={sceneSwap}
              dialogue={{ go: bi("좋아, 간다!", "Here we go!"), here: bi("여기야!", "Over here!") }}
            />
          </ComicPlate>
        </div>

        {HOME_SCENE_REEL_SCENES.map((item) => {
          const description = saveData || unavailable.has(item.id) ? item.lineArt : item.description;
          return <span hidden key={item.id} id={`${sceneDescriptionId}-${item.id}`}>{bi(description.ko, description.en)}</span>;
        })}
        <div className="home-reel__rail">
          <span aria-hidden="true" className="home-reel__folio">{String(index + 1).padStart(2, "0")}<i />{String(sceneCount).padStart(2, "0")}</span>
          <div
            ref={scenesRef}
            className="home-reel__scenes"
            role="toolbar"
            aria-orientation="horizontal"
            aria-label={bi("작업 장면", "Scenes")}
            onKeyDown={moveSceneFocus}
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) setSceneFocusIndex(null);
            }}
          >
            {HOME_SCENE_REEL_SCENES.map((item, itemIndex) => {
              const Icon = SCENE_ICONS[item.id];
              const state = itemIndex < index ? "done" : itemIndex === index ? "active" : "todo";
              return (
                <button
                  key={item.id}
                  type="button"
                  className="home-reel__scene min-h-11"
                  data-scene-tab={item.id}
                  data-state={state}
                  aria-current={state === "active" ? "true" : undefined}
                  aria-describedby={`${sceneDescriptionId}-${item.id}`}
                  tabIndex={itemIndex === (sceneFocusIndex ?? index) ? 0 : -1}
                  onFocus={() => setSceneFocusIndex(itemIndex)}
                  onClick={(event) => chooseScene(itemIndex, event.detail > 0)}
                >
                  <Icon className="home-reel__symbol" size={19} strokeWidth={1.8} aria-hidden="true" />
                  <span className="home-reel__label">{bi(item.label.ko, item.label.en)}</span>
                  <span className="home-reel__bar" aria-hidden="true">
                    <span
                      className="home-reel__fill"
                      onAnimationEnd={state === "active" && reelAuto ? finishSceneProgress : undefined}
                    />
                  </span>
                </button>
              );
            })}
          </div>
          {motionAllowed && (
            <button
              type="button"
              className="home-reel__pause min-h-11 min-w-11"
              aria-pressed={playback === "playing"}
              aria-label={bi("장면 자동 재생", "Autoplay scenes")}
              onClick={() => {
                setSceneSwap("cut");
                setPlayback((value) => value === "playing" ? "paused" : "playing");
              }}
            >
              {playback === "playing" ? <Pause size={18} aria-hidden="true" /> : <Play size={18} aria-hidden="true" />}
            </button>
          )}
        </div>

        <div className="home-reel__copy">
          {/* 라틴 문자 제목은 한글보다 글자 폭이 넓어 두 줄을 지키도록 크기를 따로 잡는다(CSS data-script). */}
          <h1 id="creator-hero-title" className="home-reel__title" data-script={bi("hangul", "latin")}>
            <span className="home-reel__line"><span>{bi(PRODUCT_IDENTITY.ko.headline[0], PRODUCT_IDENTITY.en.headline[0])}</span></span>{" "}
            <span className="home-reel__line home-reel__line--accent"><span>
              {bi(PRODUCT_IDENTITY.ko.headline[1], PRODUCT_IDENTITY.en.headline[1])}
              <svg className="home-reel__strokes" viewBox="0 0 72 62" aria-hidden="true" focusable="false">
                <path d="M4 48Q13 22 17 5L25 0Q26 11 4 48Z" />
                <path d="M11 51C27 32 44 13 61 6L57 18Q38 28 11 51Z" />
                <path d="M16 58Q46 45 70 44L67 50Q41 51 16 58Z" />
              </svg>
            </span></span>
          </h1>
          <p className="home-reel__promise" aria-live={playback === "playing" ? "off" : "polite"} aria-atomic="true">
            <span key={scene.id}>{bi(caption.ko, caption.en)}</span>
          </p>
          <div className="home-reel__actions">
            <HomeNowCard />
            <Link
              className="home-reel__start min-h-11"
              href={START_FALLBACK_HREF}
              prefetch={false}
              aria-busy={quickDraw.state === "starting" ? true : undefined}
              aria-describedby={quickDraw.state === "blocked" ? quickDrawNoticeId : undefined}
              onClick={quickDraw.onClick}
              onMouseEnter={quickDraw.warm}
              onFocus={quickDraw.warm}
              onTouchStart={quickDraw.warm}
            >
              <span className="home-reel__start-label">
                {bi("바로 그리기", "Start drawing")}
                {/* 첫 획의 꼬리가 여기서 밑줄로 멈춘다(장식). */}
                <svg className="home-reel__start-ink" viewBox="0 0 120 8" preserveAspectRatio="none" aria-hidden="true" focusable="false">
                  <path d="M2 5.2C26 3.4 58 3 86 3.8C98 4.2 109 4.9 118 5.6" pathLength="1" />
                </svg>
              </span>
              <ArrowRight size={20} strokeWidth={2.4} aria-hidden="true" />
            </Link>
            <Link className="home-reel__browse min-h-11" href="/discover">
              {bi("작품 둘러보기", "Browse webtoons")}
            </Link>
          </div>
          {quickDraw.state === "blocked" && (
            <HomeQuickDrawBlockedNotice id={quickDrawNoticeId} className="home-reel__notice" />
          )}
        </div>

      </section>
    </div>
  );
}
