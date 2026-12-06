/**
 * 모션 웹툰 숏폼형 플레이어.
 *
 * 컷 이미지 + 카메라 연출(CSS 애니메이션 + 커스텀 A→B 포커스 궤적) + BGM + 대사 음성 + 자막을
 * 함께 재생한다. 네이버 '컷츠'·릴스·쇼츠 숏폼 감상 경험을 목표로 한다.
 */

import { Clapperboard, Music, Volume2 } from "lucide-react";
import type { JSX } from "react";
import { useEffect, useRef, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { stripEmotionMarkup } from "@/shared/voice/voice-emotion-markup";

import "./motion-webtoon.css";
import { MotionWebtoonSafeZoneOverlay } from "./MotionWebtoonAspectSafeZoneBar";
import {
  DEFAULT_MOTION_ASPECT_RATIO,
  getMotionAspectRatioPreset,
  type MotionAspectRatioId,
} from "./motion-webtoon-aspect-safezone";
import {
  hasCustomCameraFocus,
  resolveCutFocusEndpoints,
} from "./motion-webtoon-camera-focus";
import { clampDuckingDb } from "./motion-webtoon-ducking-envelope";
import { motionEasingToCss } from "./motion-webtoon-easing";
import { PlayerSplashIllustration } from "./motion-webtoon-illustrations";
import {
  cameraTransformCss,
  resolveCutEasing,
  sampleCameraTransform,
} from "./motion-webtoon-keyframes";
import {
  CAMERA_MOVE_LABELS,
  CUT_TRANSITION_LABELS,
  MOTION_SCENE_MOOD_LABELS,
  MOTION_WEBTOON_UI_LABELS,
} from "./motion-webtoon-labels";
import { clampCutDuration, episodeDurationSeconds, type MotionEpisode } from "./motion-webtoon-model";
import { buildCutSfxCues } from "./motion-webtoon-sfx-auto";
import { playMotionSfxCues } from "./motion-webtoon-sfx-player";
import { useMotionWebtoonCountUp } from "./useMotionWebtoonCountUp";
import { useMotionWebtoonPlayer } from "./useMotionWebtoonPlayer";

export interface MotionWebtoonPlayerProps {
  readonly episode: MotionEpisode;
  readonly aspectRatio?: MotionAspectRatioId;
  readonly showSafeZone?: boolean;
  readonly bgmEnabled?: boolean;
  readonly voiceEnabled?: boolean;
  readonly onBgmEnabledChange?: (enabled: boolean) => void;
  readonly onVoiceEnabledChange?: (enabled: boolean) => void;
}

function labelText(
  t: (ko: string, en: string) => string,
  key: string,
  table: Record<string, { titleKo: string; titleEn: string }>,
): string {
  const entry = table[key];
  if (!entry) return key;
  return t(entry.titleKo, entry.titleEn);
}

const L = MOTION_WEBTOON_UI_LABELS;

export function MotionWebtoonPlayer(props: MotionWebtoonPlayerProps): JSX.Element {
  const {
    episode,
    aspectRatio = DEFAULT_MOTION_ASPECT_RATIO,
    showSafeZone = false,
    bgmEnabled = true,
    voiceEnabled = true,
    onBgmEnabledChange,
    onVoiceEnabledChange,
  } = props;
  const aspectPreset = getMotionAspectRatioPreset(aspectRatio);
  const t = useBilingual("motion-webtoon");
  const player = useMotionWebtoonPlayer({ episode, bgmEnabled, voiceEnabled });
  const { state, cutIndex, cut, cutCount, activeDialogue, reducedMotion } = player;

  const totalSeconds = episodeDurationSeconds(episode);
  const animatedTotal = useMotionWebtoonCountUp(totalSeconds);
  const progress = cutCount === 0 ? 0 : ((cutIndex + (state === "ended" ? 1 : 0)) / cutCount) * 100;

  const [transitionNonce, setTransitionNonce] = useState(0);
  const prevCutIndexRef = useRef(cutIndex);
  useEffect(() => {
    if (prevCutIndexRef.current !== cutIndex) {
      prevCutIndexRef.current = cutIndex;
      setTransitionNonce((n) => n + 1);
    }
  }, [cutIndex]);

  const lastSfxCutRef = useRef<string | null>(null);
  useEffect(() => {
    if (state === "idle") {
      lastSfxCutRef.current = null;
      return;
    }
    if (state !== "playing" || !cut) return;
    if (lastSfxCutRef.current === cut.id) return;
    lastSfxCutRef.current = cut.id;
    const cues =
      cut.sfxCues && cut.sfxCues.length > 0
        ? cut.sfxCues
        : buildCutSfxCues({
            dialogues: cut.dialogues.map((dialogue) => dialogue.text),
            moodHint: cut.bgm.sceneMood,
          });
    playMotionSfxCues(cues);
  }, [state, cut]);

  const [shareNotice, setShareNotice] = useState(false);
  const shareTimerRef = useRef<number | null>(null);
  useEffect(() => {
    return () => {
      if (shareTimerRef.current !== null) window.clearTimeout(shareTimerRef.current);
    };
  }, []);

  if (cutCount === 0) {
    return (
      <section
        className="mw-player mw-player-empty"
        aria-label={t(L.playerTitle.titleKo, L.playerTitle.titleEn)}
      >
        <PlayerSplashIllustration className="mw-splash-illus" />
        <p>{t(L.emptyEpisode.titleKo, L.emptyEpisode.titleEn)}</p>
      </section>
    );
  }

  const isPlaying = state === "playing";
  const isIdle = state === "idle";
  const isEnded = state === "ended";
  const cutDuration = cut ? clampCutDuration(cut.direction.durationSeconds) : 6;
  const customFocusActive = cut ? hasCustomCameraFocus(cut.direction) : false;
  const focusEndpoints = cut && customFocusActive ? resolveCutFocusEndpoints(cut.direction) : null;
  const cameraClass =
    cut && !reducedMotion
      ? customFocusActive
        ? "mw-cam-custom-focus"
        : `mw-cam-${cut.direction.cameraMove}`
      : "mw-cam-static";
  const transitionClass = cut ? `mw-tr-${cut.transitionIn}` : "mw-tr-cut";
  const activeDuckDb = cut ? clampDuckingDb(cut.bgm.duckingDb) : 0;
  const activeSfxCount = cut?.sfxCues?.length ?? 0;
  const splashMeta = t(L.splashMeta.titleKo, L.splashMeta.titleEn)
    .replace("{cuts}", String(cutCount))
    .replace("{seconds}", String(Math.round(animatedTotal)));

  const copyShareLink = async () => {
    const url = `${window.location.origin}${window.location.pathname}#motion-episode=${episode.id}`;
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      const textarea = document.createElement("textarea");
      textarea.value = url;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      textarea.remove();
    }
    setShareNotice(true);
    if (shareTimerRef.current !== null) window.clearTimeout(shareTimerRef.current);
    shareTimerRef.current = window.setTimeout(() => setShareNotice(false), 2600);
  };

  const characterName = (characterId: string): string => {
    const character = episode.characters.find((c) => c.id === characterId);
    if (!character) return characterId;
    return t(character.nameKo, character.nameEn);
  };

  return (
    <section className="mw-player" aria-label={t(L.playerTitle.titleKo, L.playerTitle.titleEn)}>
      <div
        data-testid="mw-player-stage"
        data-aspect-ratio={aspectPreset.id}
        className={`mw-stage mw-stage-${aspectPreset.slug}${isIdle || isEnded ? " mw-letterbox-hidden" : ""}`}
      >
        {cut && (
          <div
            key={cut.id}
            data-testid="mw-player-cutwrap"
            data-custom-focus={customFocusActive ? "true" : "false"}
            className={`mw-cutwrap ${cameraClass}`}
            style={{
              ["--mw-cut-duration" as string]: `${cutDuration}s`,
              ...(customFocusActive
                ? {
                    ["--mw-focus-from" as string]: cameraTransformCss(
                      sampleCameraTransform(cut.direction, 0),
                    ),
                    ["--mw-focus-to" as string]: cameraTransformCss(
                      sampleCameraTransform(cut.direction, cutDuration),
                    ),
                  }
                : {}),
              animationTimingFunction: motionEasingToCss(resolveCutEasing(cut.direction)),
            }}
          >
            {cut.imageUrl ? (
              <img
                className="mw-cutimg"
                src={cut.imageUrl}
                alt={t(cut.altKo, cut.altEn) || t(`컷 ${cutIndex + 1}`, `Cut ${cutIndex + 1}`)}
                draggable={false}
              />
            ) : (
              <div
                className="mw-cutimg mw-cutimg-empty"
                role="img"
                aria-label={t(`컷 ${cutIndex + 1}`, `Cut ${cutIndex + 1}`)}
              />
            )}
          </div>
        )}
        {transitionNonce > 0 && !reducedMotion && (
          <div key={transitionNonce} className={`mw-transition ${transitionClass}`} aria-hidden="true" />
        )}

        {!isIdle && !isEnded && (
          <>
            <div className="mw-vignette" aria-hidden="true" />
            <div className="mw-letterbox-top" aria-hidden="true" />
            <div className="mw-letterbox-bottom" aria-hidden="true" />
          </>
        )}

        {showSafeZone && <MotionWebtoonSafeZoneOverlay aspectRatio={aspectPreset.id} />}

        {isIdle && (
          <div className="mw-splash">
            <PlayerSplashIllustration className="mw-splash-illus" />
            <p className="mw-splash-title">{t(episode.titleKo, episode.titleEn)}</p>
            <p className="mw-splash-meta">{splashMeta}</p>
            <button
              type="button"
              className="mw-play-big"
              onClick={player.play}
              aria-label={t(L.play.titleKo, L.play.titleEn)}
            >
              <span className="mw-play-ring" aria-hidden="true" />
              <svg viewBox="0 0 24 24" fill="var(--color-on-accent)" aria-hidden="true">
                <path d="M8 5v14l11-7z" />
              </svg>
            </button>
            <span className="mw-splash-cta-label">{t(L.splashPlay.titleKo, L.splashPlay.titleEn)}</span>
          </div>
        )}

        {isEnded && (
          <div className="mw-ended" role="status">
            <p className="mw-splash-title">{t(L.endedMessage.titleKo, L.endedMessage.titleEn)}</p>
            <p className="mw-splash-meta">{splashMeta}</p>
            <button
              type="button"
              className="mw-play-big"
              onClick={player.play}
              aria-label={t(L.replay.titleKo, L.replay.titleEn)}
            >
              <span className="mw-play-ring" aria-hidden="true" />
              <svg viewBox="0 0 24 24" fill="var(--color-on-accent)" aria-hidden="true">
                <path d="M12 5V1L7 6l5 5V7c3.3 0 6 2.7 6 6s-2.7 6-6 6-6-2.7-6-6H4c0 4.4 3.6 8 8 8s8-3.6 8-8-3.6-8-8-8z" />
              </svg>
            </button>
            <span className="mw-splash-cta-label">{t(L.replay.titleKo, L.replay.titleEn)}</span>
          </div>
        )}

        {!isIdle && !isEnded && cut && (
          <div className="mw-cutbadge" aria-hidden="true">
            {t(L.cutLabel.titleKo, L.cutLabel.titleEn)} {cutIndex + 1}/{cutCount}
            {" · "}
            {labelText(t, cut.bgm.sceneMood, MOTION_SCENE_MOOD_LABELS)}
            {activeDuckDb < 0 ? ` (${activeDuckDb}dB)` : ""}
          </div>
        )}
      </div>

      <div className="mw-subtitles" aria-live="polite">
        {cut?.dialogues.map((dialogue) => {
          const isActive = activeDialogue?.id === dialogue.id;
          return (
            <p key={dialogue.id} className={`mw-subtitle${isActive ? " mw-subtitle-active" : ""}`}>
              <span className="mw-subtitle-speaker">{characterName(dialogue.characterId)}</span>
              <span className="mw-subtitle-text">{stripEmotionMarkup(dialogue.text)}</span>
            </p>
          );
        })}
      </div>

      <div
        className="mw-progress"
        role="progressbar"
        aria-valuenow={Math.round(progress)}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div className="mw-progress-fill" style={{ width: `${progress}%` }} />
      </div>

      <div className="mw-controls">
        <button
          type="button"
          className="mw-btn"
          onClick={player.prevCut}
          disabled={cutIndex === 0}
          aria-label={t(L.prevCut.titleKo, L.prevCut.titleEn)}
        >
          {"⏮"}
        </button>
        {isPlaying ? (
          <button
            type="button"
            className="mw-btn mw-btn-primary"
            onClick={player.pause}
            aria-label={t(L.pause.titleKo, L.pause.titleEn)}
          >
            {"⏸"}
          </button>
        ) : (
          <button
            type="button"
            className="mw-btn mw-btn-primary"
            onClick={player.play}
            aria-label={isEnded ? t(L.replay.titleKo, L.replay.titleEn) : t(L.play.titleKo, L.play.titleEn)}
          >
            {"▶"}
          </button>
        )}
        <button
          type="button"
          className="mw-btn"
          onClick={player.stop}
          aria-label={t(L.stop.titleKo, L.stop.titleEn)}
        >
          {"⏹"}
        </button>
        <button
          type="button"
          className="mw-btn"
          onClick={player.nextCut}
          disabled={cutIndex >= cutCount - 1}
          aria-label={t(L.nextCut.titleKo, L.nextCut.titleEn)}
        >
          {"⏭"}
        </button>
        <div className="mw-cutdots" role="group" aria-label={t(L.cutLabel.titleKo, L.cutLabel.titleEn)}>
          {episode.cuts.map((c, index) => (
            <button
              key={c.id}
              type="button"
              aria-current={index === cutIndex ? "true" : undefined}
              className={`mw-cutdot${index === cutIndex ? " mw-cutdot-active" : ""}`}
              onClick={() => player.seekCut(index)}
              aria-label={t(`컷 ${index + 1}`, `Cut ${index + 1}`)}
            />
          ))}
        </div>
      </div>

      <div className="mw-meta">
        <span
          className="mw-meta-item inline-flex items-center gap-1"
          title={t(L.bgmLabel.titleKo, L.bgmLabel.titleEn)}
        >
          <Music size={13} aria-hidden="true" />
          {cut ? labelText(t, cut.bgm.sceneMood, MOTION_SCENE_MOOD_LABELS) : ""}
        </span>
        <span
          className="mw-meta-item inline-flex items-center gap-1"
          title={t(L.directionLabel.titleKo, L.directionLabel.titleEn)}
        >
          <Clapperboard size={13} aria-hidden="true" />
          {cut ? labelText(t, cut.direction.cameraMove, CAMERA_MOVE_LABELS) : ""}
          {" · "}
          {cut ? labelText(t, cut.transitionIn, CUT_TRANSITION_LABELS) : ""}
        </span>
        {focusEndpoints && (
          <span
            data-testid="mw-player-focus-meta"
            className="mw-meta-item font-mono tabular-nums text-accent"
          >
            {`A(${Math.round(focusEndpoints.start.x * 100)}%,${Math.round(focusEndpoints.start.y * 100)}%)→B(${Math.round(focusEndpoints.end.x * 100)}%,${Math.round(focusEndpoints.end.y * 100)}%)`}
          </span>
        )}
        {(activeDuckDb < 0 || activeSfxCount > 0) && (
          <span
            data-testid="mw-player-audio-cue-meta"
            className="mw-meta-item inline-flex items-center gap-1 font-mono tabular-nums text-accent"
          >
            <Volume2 size={13} aria-hidden="true" />
            {activeDuckDb < 0 ? `${activeDuckDb}dB` : "0dB"}
            {activeSfxCount > 0 ? ` · SFX ${activeSfxCount}` : ""}
          </span>
        )}
        <span className="mw-meta-item">
          {t(`컷 ${cutIndex + 1} / ${cutCount}`, `Cut ${cutIndex + 1} / ${cutCount}`)}
        </span>
      </div>

      <div className="mw-toggles">
        <button
          type="button"
          className={`mw-toggle${bgmEnabled ? " mw-toggle-on" : ""}`}
          aria-pressed={bgmEnabled}
          onClick={() => onBgmEnabledChange?.(!bgmEnabled)}
        >
          {bgmEnabled ? t(L.bgmOff.titleKo, L.bgmOff.titleEn) : t(L.bgmOn.titleKo, L.bgmOn.titleEn)}
        </button>
        <button
          type="button"
          className={`mw-toggle${voiceEnabled ? " mw-toggle-on" : ""}`}
          aria-pressed={voiceEnabled}
          onClick={() => onVoiceEnabledChange?.(!voiceEnabled)}
        >
          {voiceEnabled ? t(L.voiceOff.titleKo, L.voiceOff.titleEn) : t(L.voiceOn.titleKo, L.voiceOn.titleEn)}
        </button>
        <button type="button" className="mw-toggle" onClick={copyShareLink}>
          {t(L.shareLabel.titleKo, L.shareLabel.titleEn)}
        </button>
        {shareNotice && (
          <span className="mw-share-notice" role="status">
            {t(L.shareCopied.titleKo, L.shareCopied.titleEn)} {t(L.shareNote.titleKo, L.shareNote.titleEn)}
          </span>
        )}
      </div>
    </section>
  );
}
