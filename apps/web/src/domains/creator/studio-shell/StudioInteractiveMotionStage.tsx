import "./studio-interactive-motion-stage.css";

import {
  ATELIER_FLOW_FPS,
  ATELIER_FLOW_HEIGHT,
  ATELIER_FLOW_STAGES,
  ATELIER_FLOW_TOTAL_FRAMES,
  ATELIER_FLOW_WIDTH,
  AtelierVisualFlowClip,
  atelierFlowStageIndexAtFrame,
  type AtelierFlowLocale,
  type AtelierFlowStageId,
  type AtelierVisualFlowClipProps,
} from "@toonstudio/product-tour-film";
import { Player, type PlayerRef } from "@remotion/player";
import { Box, CheckCircle2, Pause, PenLine, Play } from "lucide-react";
import type { AnyZodObject } from "remotion";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";

import { usePointerTilt } from "@/shared/hooks/use-pointer-tilt";
import {
  translateBilingualValueForLocale,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

const STAGE_ICONS: Readonly<Record<AtelierFlowStageId, typeof PenLine>> = {
  draw: PenLine,
  stage3d: Box,
  publish: CheckCircle2,
};

function prefersReducedMotionNow(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

export interface StudioInteractiveMotionStageProps {
  readonly locale?: AtelierFlowLocale;
  readonly className?: string;
  readonly active?: boolean;
}

/**
 * 긴 설명 텍스트 대신 3D 시차 디오라마와 결정론적 Remotion 실시간 모션으로
 * 툰스튜디오 3단계 제작 흐름(드로잉 · 3D 구도 · 출고)을 직관적으로 보여주는 인터랙티브 쇼케이스.
 */
export function StudioInteractiveMotionStage({
  locale = "ko",
  className,
  active = true,
}: StudioInteractiveMotionStageProps) {
  useBilingualI18nRevision();
  const bt = (ko: string, en: string): string =>
    translateBilingualValueForLocale(locale, "StudioInteractiveMotionStage", ko, en);
  const baseId = useId();
  const playerRef = useRef<PlayerRef>(null);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const [reducedMotion, setReducedMotion] = useState<boolean>(prefersReducedMotionNow);
  const [activeIndex, setActiveIndex] = useState<0 | 1 | 2>(0);
  const [liveMotionActive, setLiveMotionActive] = useState<boolean>(false);
  const [playing, setPlaying] = useState<boolean>(false);
  const [playerFailed, setPlayerFailed] = useState<boolean>(false);

  const tilt = usePointerTilt<HTMLDivElement>({
    maxTilt: 4.5,
    disabled: reducedMotion || !active,
    perspectivePx: 1080,
    enableSpecularRim: true,
  });

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => {
      const next = mq.matches;
      setReducedMotion(next);
      if (next) {
        playerRef.current?.pause();
        setPlaying(false);
      }
    };
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  // 접힌 도구의 장면과 프레임은 보존하고 재생만 멈춘다. 다시 열어도 자동 재생하지 않는다.
  useEffect(() => {
    if (active && !reducedMotion) return;
    playerRef.current?.pause();
    setPlaying(false);
  }, [active, liveMotionActive, playerFailed, reducedMotion]);

  useEffect(() => {
    const player = playerRef.current;
    if (!player || !liveMotionActive || playerFailed || reducedMotion) return;
    const handleTimeUpdate = (event: { readonly detail: { readonly frame: number } }) => {
      const nextIdx = atelierFlowStageIndexAtFrame(event.detail.frame);
      setActiveIndex((prev) => (prev === nextIdx ? prev : nextIdx));
    };
    const handlePlay = () => {
      if (!active || reducedMotion) { player.pause(); return; }
      setPlaying(true);
    };
    const handlePause = () => setPlaying(false);
    const handleError = () => {
      setPlayerFailed(true);
      setPlaying(false);
    };
    player.addEventListener("timeupdate", handleTimeUpdate);
    player.addEventListener("play", handlePlay);
    player.addEventListener("pause", handlePause);
    player.addEventListener("error", handleError);
    return () => {
      player.removeEventListener("timeupdate", handleTimeUpdate);
      player.removeEventListener("play", handlePlay);
      player.removeEventListener("pause", handlePause);
      player.removeEventListener("error", handleError);
    };
  }, [active, liveMotionActive, playerFailed, reducedMotion]);

  const inputProps = useMemo<AtelierVisualFlowClipProps>(() => ({ locale }), [locale]);

  const selectStage = useCallback(
    (nextIndex: 0 | 1 | 2) => {
      setActiveIndex(nextIndex);
      const targetFrame = ATELIER_FLOW_STAGES[nextIndex].startFrame + 16;
      const player = playerRef.current;
      if (player && liveMotionActive && !playerFailed) {
        player.seekTo(targetFrame);
      }
    },
    [liveMotionActive, playerFailed],
  );

  const handleTabKeyDown = useCallback(
    (event: KeyboardEvent<HTMLButtonElement>) => {
      const count = ATELIER_FLOW_STAGES.length;
      let next: number | null = null;
      if (event.key === "ArrowRight" || event.key === "ArrowDown") {
        next = (activeIndex + 1) % count;
      } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
        next = (activeIndex - 1 + count) % count;
      } else if (event.key === "Home") {
        next = 0;
      } else if (event.key === "End") {
        next = count - 1;
      }
      if (next === null) return;
      event.preventDefault();
      const clamped = next as 0 | 1 | 2;
      selectStage(clamped);
      tabRefs.current[clamped]?.focus();
    },
    [activeIndex, selectStage],
  );

  const togglePlayback = useCallback(() => {
    if (!active || reducedMotion || playerFailed) return;
    if (!liveMotionActive) {
      setLiveMotionActive(true);
      setPlaying(true);
      return;
    }
    const player = playerRef.current;
    if (!player) return;
    if (player.isPlaying()) {
      player.pause();
      setPlaying(false);
    } else {
      player.play();
      setPlaying(true);
    }
  }, [active, liveMotionActive, playerFailed, reducedMotion]);

  const activeStage = ATELIER_FLOW_STAGES[activeIndex];
  const showRemotionPlayer = liveMotionActive && !reducedMotion && !playerFailed;
  const panelId = `${baseId}-panel`;
  const activeTabId = `${baseId}-tab-${activeStage.id}`;

  return (
    <section
      data-testid="studio-interactive-motion-stage"
      data-active-stage={activeStage.id}
      data-motion-mode={showRemotionPlayer ? (playing ? "remotion-playing" : "remotion-paused") : "diorama-3d"}
      aria-label={bt("인터랙티브 스튜디오 모션 프리뷰", "Interactive studio motion preview")}
      className={cn("sims-shell", className)}
    >
      <div className="sims-toolbar">
        <div
          className="sims-tabs"
          role="tablist"
          aria-orientation="horizontal"
          aria-label={bt("창작 공정 미리보기 단계", "Creation workflow preview stages")}
        >
          {ATELIER_FLOW_STAGES.map((stage, idx) => {
            const Icon = STAGE_ICONS[stage.id];
            const selected = idx === activeIndex;
            const stageIdx = idx as 0 | 1 | 2;
            const tabId = `${baseId}-tab-${stage.id}`;
            return (
              <button
                key={stage.id}
                ref={(el) => {
                  tabRefs.current[idx] = el;
                }}
                id={tabId}
                type="button"
                role="tab"
                tabIndex={selected ? 0 : -1}
                aria-selected={selected}
                aria-controls={panelId}
                data-stage-tab={stage.id}
                onKeyDown={handleTabKeyDown}
                onClick={() => selectStage(stageIdx)}
                className="sims-tab fx-press min-h-11"
              >
                <span className="sims-tab-num">{stage.indexLabel}</span>
                <Icon size={15} strokeWidth={1.8} aria-hidden="true" />
                <span>{stage.badge[locale]}</span>
              </button>
            );
          })}
        </div>

        {!reducedMotion && !playerFailed ? (
          <button
            type="button"
            onClick={togglePlayback}
            aria-pressed={playing}
            aria-label={
              playing
                ? bt("모션 릴 일시정지", "Pause motion reel")
                : bt("Remotion 모션 릴 재생", "Play Remotion motion reel")
            }
            className="sims-play-btn fx-sheen fx-press min-h-11"
          >
            {playing ? <Pause size={15} aria-hidden="true" /> : <Play size={15} aria-hidden="true" />}
            <span>{playing ? bt("일시정지", "Pause") : bt("모션 재생", "Play Motion")}</span>
          </button>
        ) : null}
      </div>

      <div className="sims-progress-rail" aria-hidden="true">
        {ATELIER_FLOW_STAGES.map((stage, idx) => (
          <span
            key={stage.id}
            className="sims-progress-segment"
            data-segment-state={idx < activeIndex ? "done" : idx === activeIndex ? "active" : "idle"}
            data-segment-stage={stage.id}
          />
        ))}
      </div>

      <div
        id={panelId}
        role="tabpanel"
        aria-labelledby={activeTabId}
        ref={tilt.ref}
        {...tilt.handlers}
        className="sims-viewport atelier-stage-3d"
        data-specular-rim="true"
      >
        {showRemotionPlayer ? (
          <div className="sims-remotion-wrap">
            <Player<AnyZodObject, AtelierVisualFlowClipProps>
              ref={playerRef}
              component={AtelierVisualFlowClip}
              inputProps={inputProps}
              durationInFrames={ATELIER_FLOW_TOTAL_FRAMES}
              compositionWidth={ATELIER_FLOW_WIDTH}
              compositionHeight={ATELIER_FLOW_HEIGHT}
              fps={ATELIER_FLOW_FPS}
              initialFrame={activeStage.startFrame + 12}
              autoPlay={active && playing}
              loop
              controls={false}
              clickToPlay
              acknowledgeRemotionLicense
              style={{ width: "100%", height: "100%" }}
              errorFallback={() => null}
            />
          </div>
        ) : (
          <div className="sims-diorama" key={activeStage.id}>
            <div className="sims-diorama-copy atelier-depth-mid">
              <span className="sims-diorama-badge">
                <span className="sims-diorama-dot" aria-hidden="true" />
                <span>{activeStage.indexLabel} · {activeStage.badge[locale]}</span>
              </span>
              <h3 className="sims-diorama-title">{activeStage.title[locale]}</h3>
              <ul className="sims-diorama-chips" aria-label={bt("핵심 도구", "Core capabilities")}>
                {activeStage.chips.map((chip) => (
                  <li key={chip.en} className="sims-diorama-chip">
                    {chip[locale]}
                  </li>
                ))}
              </ul>
            </div>

            <div className="sims-diorama-visual">
              <div className="sims-diorama-main atelier-depth-back">
                <img
                  src={activeStage.mainArtSrc}
                  alt=""
                  aria-hidden="true"
                  width={640}
                  height={420}
                  loading="lazy"
                  decoding="async"
                />
                <span className="sims-diorama-hud" aria-hidden="true">
                  {activeStage.hudTag[locale]}
                </span>
              </div>
              <div className="sims-diorama-sub atelier-depth-front">
                <img
                  src={activeStage.subArtSrc}
                  alt=""
                  aria-hidden="true"
                  width={320}
                  height={210}
                  loading="lazy"
                  decoding="async"
                />
              </div>
              <div className="sims-diorama-emblem atelier-depth-front">
                <img
                  src={activeStage.emblemSrc}
                  alt=""
                  aria-hidden="true"
                  width={64}
                  height={64}
                  loading="lazy"
                  decoding="async"
                />
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

export default StudioInteractiveMotionStage;
