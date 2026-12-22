/**
 * 컷츠 플레이어 — 9:16 세로형 클립을 브라우저에서 실시간 렌더링한다.
 *
 * MP4 파일을 재생하는 대신 클립 재생 명세(CutsClip)를 따라
 * 샷별 켄 번즈 카메라(Web Animations API) + 자막 + 내레이션(Web Speech)을
 * 동기화한다. 피드에서는 화면에 들어온(active) 클립만 재생하며,
 * 감정 템포 프리셋·배속·시네마 프레임·샷 점프·재생/일시정지를 지원한다.
 */

import { Play, Volume2, VolumeX } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent, ReactNode } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { shotIndexAt } from "./cuts-clip-builder";
import {
  getCutsRhythmPreset,
  type CutsPlaybackRate,
  type CutsRhythmPresetId,
} from "./cuts-rhythm-director";
import type { CutsClip, CutsShot, KenBurnsMove } from "./cuts-types";
import { useCutsNarration } from "./use-cuts-narration";

import "./cuts.css";
import "./cuts-rhythm-fx.css";

export type CutsMotionEngineMode = "rive-statemachine" | "kling-pikaframes" | "tooncrafter-cacani";
export type CutsDubbingMode = "rask-heygen-130lang" | "audio2face-rhubarb" | "lufs14-ducking";

interface CutsPlayerProps {
  readonly clip: CutsClip;
  /** 피드에서 화면에 들어와 재생해야 하는 상태. */
  readonly active: boolean;
  readonly muted: boolean;
  readonly onToggleMute: () => void;
  readonly rhythmPreset?: CutsRhythmPresetId;
  readonly playbackRate?: CutsPlaybackRate;
  readonly letterbox?: boolean;
  readonly motionEngine?: CutsMotionEngineMode;
  readonly dubbingMode?: CutsDubbingMode;
  /** 9:16 플레이어 프레임 안쪽에 정렬되는 오버레이 슬롯(메타·액션 레일). */
  readonly overlay?: ReactNode;
  readonly jumpRequest?: { readonly shotIndex: number; readonly nonce: number } | null;
  readonly onShotChange?: (shotIndex: number) => void;
}

function resolveMotionProfile(
  motionEngine: CutsMotionEngineMode,
  presetEasing: string,
): { readonly amplitude: number; readonly easing: string; readonly rateFactor: number } {
  switch (motionEngine) {
    case "kling-pikaframes":
      return { amplitude: 1.35, easing: "cubic-bezier(0.16, 1, 0.3, 1)", rateFactor: 1.05 };
    case "tooncrafter-cacani":
      return { amplitude: 0.82, easing: "cubic-bezier(0.37, 0, 0.63, 1)", rateFactor: 0.92 };
    default:
      return { amplitude: 1, easing: presetEasing, rateFactor: 1 };
  }
}

function kenBurnsKeyframes(move: KenBurnsMove, amplitude = 1): Keyframe[] {
  const scaleDelta = (move.to.scale - move.from.scale) * amplitude;
  const xDelta = (move.to.x - move.from.x) * amplitude;
  const yDelta = (move.to.y - move.from.y) * amplitude;
  const from = `scale(${move.from.scale}) translate(${move.from.x}%, ${move.from.y}%)`;
  const to = `scale(${(move.from.scale + scaleDelta).toFixed(3)}) translate(${(move.from.x + xDelta).toFixed(2)}%, ${(move.from.y + yDelta).toFixed(2)}%)`;
  return [{ transform: from }, { transform: to }];
}

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function ShotView({
  shot,
  visible,
  paused,
  easing,
  playbackRate,
  motionAmplitude,
  dubbingMode,
}: Readonly<{
  shot: CutsShot;
  visible: boolean;
  paused: boolean;
  easing: string;
  playbackRate: number;
  motionAmplitude: number;
  dubbingMode: CutsDubbingMode;
}>) {
  const imageRef = useRef<HTMLImageElement>(null);

  useEffect(() => {
    const image = imageRef.current;
    if (!image || !visible || paused) return;
    if (prefersReducedMotion()) return;
    if (typeof image.animate !== "function") return;
    const duration = Math.max(400, Math.round(shot.durationMs / playbackRate));
    const animation = image.animate(kenBurnsKeyframes(shot.kenBurns, motionAmplitude), {
      duration,
      easing,
      fill: "forwards",
    });
    return () => animation.cancel();
  }, [shot, visible, paused, easing, playbackRate, motionAmplitude]);

  return (
    <div className="cuts-shot" aria-hidden={!visible}>
      <img
        ref={imageRef}
        src={shot.imageUrl}
        alt={visible ? shot.alt : ""}
        className="cuts-shot__image"
        draggable={false}
      />
      {visible ? (
        <p
          key={shot.id}
          data-dubbing-mode={dubbingMode}
          className="cuts-shot__caption cuts-shot__caption--kinetic"
        >
          {shot.caption}
        </p>
      ) : null}
    </div>
  );
}

export function CutsPlayer({
  clip,
  active,
  muted,
  onToggleMute,
  rhythmPreset = "flutter",
  playbackRate = 1,
  letterbox = false,
  motionEngine = "rive-statemachine",
  dubbingMode = "rask-heygen-130lang",
  overlay,
  jumpRequest = null,
  onShotChange,
}: CutsPlayerProps) {
  const t = useBilingual("cuts");
  const narration = useCutsNarration();
  const [positionMs, setPositionMs] = useState(0);
  // 모션 감소 사용자는 자동재생 없이 일시정지 상태로 시작한다.
  const [paused, setPaused] = useState(() => prefersReducedMotion());
  const positionRef = useRef(0);
  const rafRef = useRef<number | null>(null);
  const lastTickRef = useRef(0);
  const loopCountRef = useRef(0);

  const preset = getCutsRhythmPreset(rhythmPreset);
  const motionProfile = resolveMotionProfile(motionEngine, preset.easing);
  const effectivePlaybackRate = playbackRate * motionProfile.rateFactor;
  const shotIndex = shotIndexAt(clip, positionMs);
  const shot = clip.shots[shotIndex];
  const playing = active && !paused;

  const jumpToShot = useCallback(
    (index: number) => {
      const target = clip.shots[index];
      if (!target) return;
      positionRef.current = target.startMs;
      setPositionMs(target.startMs);
    },
    [clip.shots],
  );

  // 구간 막대는 고르개 하나다. 누른 자리의 컷으로 가고, 좌우 화살표로 한 컷씩 넘긴다.
  const jumpToPointer = (event: ReactPointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    if (box.width <= 0) return;
    const ratio = (event.clientX - box.left) / box.width;
    jumpToShot(Math.min(clip.shots.length - 1, Math.max(0, Math.floor(ratio * clip.shots.length))));
  };
  const handleSegmentKey = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const last = clip.shots.length - 1;
    const next = event.key === "ArrowRight" ? Math.min(last, shotIndex + 1)
      : event.key === "ArrowLeft" ? Math.max(0, shotIndex - 1)
        : event.key === "Home" ? 0
          : event.key === "End" ? last : null;
    if (next === null) return;
    event.preventDefault();
    jumpToShot(next);
  };

  useEffect(() => {
    if (!jumpRequest) return;
    jumpToShot(jumpRequest.shotIndex);
  }, [jumpRequest, jumpToShot]);

  useEffect(() => {
    onShotChange?.(shotIndex);
  }, [shotIndex, onShotChange]);

  // 재생 루프 — playing일 때만 playbackRate 배속으로 position을 전진시키고 클립 끝에서 반복한다.
  useEffect(() => {
    if (!playing) {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
      return;
    }
    lastTickRef.current = performance.now();
    const tick = (now: number) => {
      const delta = (now - lastTickRef.current) * effectivePlaybackRate;
      lastTickRef.current = now;
      positionRef.current += delta;
      if (positionRef.current >= clip.durationMs) {
        positionRef.current = 0;
        loopCountRef.current += 1;
      }
      setPositionMs(positionRef.current);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    };
  }, [playing, clip.durationMs, effectivePlaybackRate]);

  // 샷이 바뀌면 내레이션 — 음소거 또는 일시정지 상태면 말하지 않는다.
  const loopCount = loopCountRef.current;
  useEffect(() => {
    if (!playing || muted || !shot) {
      if (!playing) narration.stop();
      return;
    }
    narration.speakShot(shot);
  }, [playing, muted, shot, loopCount, narration]);

  // 비활성화되면 내레이션 중지.
  useEffect(() => {
    if (!active) narration.stop();
  }, [active, narration]);

  const progress = clip.durationMs > 0 ? Math.min(1, positionMs / clip.durationMs) : 0;

  return (
    <div
      className="cuts-player"
      data-rhythm-preset={rhythmPreset}
      data-letterbox={letterbox ? "true" : "false"}
      data-motion-engine={motionEngine}
      data-dubbing-mode={dubbingMode}
      role="region"
      aria-label={`${clip.title} ${clip.episodeNumber}화 컷츠`}
    >
      <div className="cuts-player__stage">
        {clip.shots.map((candidate, index) => (
          <ShotView
            key={candidate.id}
            shot={candidate}
            visible={index === shotIndex && active}
            paused={paused}
            easing={motionProfile.easing}
            playbackRate={effectivePlaybackRate}
            motionAmplitude={motionProfile.amplitude}
            dubbingMode={dubbingMode}
          />
        ))}
        {!active ? (
          <img src={clip.thumbnailUrl} alt="" className="cuts-shot__image" draggable={false} />
        ) : null}
      </div>

      <span className="cuts-player__prism-rim" aria-hidden="true" />
      <span className="cuts-player__letterbox-top" aria-hidden="true" />
      <span className="cuts-player__letterbox-bottom" aria-hidden="true" />
      {overlay}

      {active && clip.shots.length > 1 ? (
        <div
          className="cuts-player__segments"
          role="slider"
          tabIndex={0}
          aria-label={t("컷 고르기", "Pick a shot")}
          aria-valuemin={1}
          aria-valuemax={clip.shots.length}
          aria-valuenow={shotIndex + 1}
          aria-valuetext={t(`컷 ${shotIndex + 1}: ${shot?.caption ?? ""}`, `Shot ${shotIndex + 1}: ${shot?.caption ?? ""}`)}
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture?.(event.pointerId);
            jumpToPointer(event);
          }}
          onPointerMove={(event) => {
            if (event.currentTarget.hasPointerCapture?.(event.pointerId)) jumpToPointer(event);
          }}
          onKeyDown={handleSegmentKey}
        >
          {clip.shots.map((candidate, index) => {
            const fillRatio =
              index < shotIndex
                ? 1
                : index > shotIndex
                  ? 0
                  : candidate.durationMs > 0
                    ? Math.max(0, Math.min(1, (positionMs - candidate.startMs) / candidate.durationMs))
                    : 0;
            return (
              <span key={candidate.id} className="cuts-player__segment-track" aria-hidden="true">
                <span className="cuts-player__segment-fill" style={{ transform: `scaleX(${fillRatio})` }} />
              </span>
            );
          })}
        </div>
      ) : null}

      <div
        className="cuts-player__progress"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(progress * 100)}
        aria-label={t("재생 진행률", "Playback progress")}
      >
        <div className="cuts-player__progress-bar" style={{ width: `${progress * 100}%` }} />
      </div>

      {/* 그림 전체가 멈춤·재생 단추다. 멈췄을 때만 표시가 뜬다. 지나친 클립과 다음 클립에는 조작을 두지 않는다. */}
      {active ? (
        <>
          <button
            type="button"
            className="cuts-player__play-toggle"
            onClick={() => setPaused((value) => !value)}
            aria-pressed={paused}
            aria-label={paused ? t("다시 재생", "Resume playback") : t("일시정지", "Pause playback")}
          >
            {paused ? <span className="cuts-player__play-mark"><Play size={28} fill="currentColor" aria-hidden="true" /></span> : null}
          </button>
          <button
            type="button"
            className="cuts-player__mute"
            onClick={onToggleMute}
            aria-pressed={!muted}
            aria-label={muted ? t("소리 켜기", "Unmute") : t("음소거", "Mute")}
          >
            {muted ? <VolumeX size={20} aria-hidden="true" /> : <Volume2 size={20} aria-hidden="true" />}
          </button>
        </>
      ) : null}
    </div>
  );
}
