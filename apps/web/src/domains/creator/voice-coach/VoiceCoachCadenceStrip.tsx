import { AudioLines, Headphones, Square, Volume2 } from "lucide-react";
import { useEffect, useRef, useState, type ReactElement } from "react";

import { findStudioAudiovisualArtwork } from "@/shared/audio/studio-audiovisual-packs";

import {
  VOICE_COACH_TONE_PROFILES,
  type VoiceCoachEmotionTone,
  type VoiceCoachLocale,
} from "./voice-coach-types";

export interface VoiceCoachCadenceStripProps {
  readonly locale: VoiceCoachLocale;
  readonly selectedTone: VoiceCoachEmotionTone;
  readonly playing: boolean;
  readonly totalPauseMs: number;
  readonly averagePitch: number;
}

const EMPTY_VTT_URI = "data:text/vtt;charset=utf-8,WEBVTT";

const CADENCE_CARDS = [
  {
    id: "cadence",
    artworkId: "av-voice-cadence" as const,
    fallbackImage: "/assets/atelier/rhythm-foley/foley-brass-vu-console.webp",
    audioSrc: "/audio/notebooklm-guides/guide-storyboard-pacing.mp3",
    captionSrc: "/audio/notebooklm-guides/guide-storyboard-pacing.vtt",
    actionKo: "호흡 케이던스 청음",
    actionEn: "Audition Voice Cadence",
  },
  {
    id: "ducking",
    artworkId: "av-ducking-stage" as const,
    fallbackImage: "/assets/atelier/rhythm-foley/foley-rainy-atelier-lamp.webp",
    audioSrc: "/audio/flow-cues/atelier-focus.mp3",
    captionSrc: EMPTY_VTT_URI,
    actionKo: "-9 dB 더킹 BGM 청음",
    actionEn: "Audition -9 dB Ducking BGM",
  },
] as const;

/**
 * 음성 코치 시각 호흡 케이던스 · -9 dB 더킹 스테이지 프리뷰 스트립.
 * - 초기 마운트에는 audio 요소 0건을 유지하고 클릭 시에만 preload="none"으로 마운트한다.
 * - EN 모드에서는 모든 텍스트·alt·aria-label에서 한글 0자를 보장한다.
 */
export function VoiceCoachCadenceStrip({
  locale,
  selectedTone,
  playing,
  totalPauseMs,
  averagePitch,
}: VoiceCoachCadenceStripProps): ReactElement {
  const isKo = locale === "ko";
  const pick = (ko: string, en: string): string => (isKo ? ko : en);

  const [activeAudioId, setActiveAudioId] = useState<string | null>(null);
  const [duckingActive, setDuckingActive] = useState<boolean>(true);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const toneProfile = VOICE_COACH_TONE_PROFILES[selectedTone];

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    el.volume = activeAudioId === "ducking" && duckingActive ? 0.35 : 0.9;
  }, [activeAudioId, duckingActive]);

  const activeCard = CADENCE_CARDS.find((card) => card.id === activeAudioId) ?? null;

  return (
    <div
      data-testid="vc-cadence-visual-strip"
      className="vc-section [word-break:keep-all]"
    >
      <div className="vc-section-head">
        <h3 className="vc-section-title">
          <AudioLines size={16} aria-hidden="true" />
          {pick("호흡 케이던스 · -9 dB 더킹 스테이지", "Voice Cadence & -9 dB Ducking Stage")}
        </h3>
        <span className="vc-badge vc-num" data-tone={toneProfile.semanticTone}>
          {isKo
            ? `${toneProfile.labelKo} · 휴지 ${totalPauseMs}ms · 피치 ${averagePitch.toFixed(2)}`
            : `${toneProfile.labelEn} · Breath ${totalPauseMs}ms · Pitch ${averagePitch.toFixed(2)}`}
        </span>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        {CADENCE_CARDS.map((card) => {
          const artwork = findStudioAudiovisualArtwork(card.artworkId);
          const isOpen = activeAudioId === card.id;
          return (
            <div
              key={card.id}
              data-testid={`vc-cadence-card-${card.id}`}
              className="flex flex-col gap-2 rounded-xl border border-line bg-panel p-2.5"
            >
              <div className="overflow-hidden rounded-lg border border-line bg-canvas">
                <img
                  src={artwork.src}
                  alt={pick(artwork.titleKo, artwork.titleEn)}
                  width={artwork.width}
                  height={artwork.height}
                  loading="lazy"
                  decoding="async"
                  onError={(event) => {
                    const target = event.currentTarget;
                    if (!target.dataset.fallbackApplied) {
                      target.dataset.fallbackApplied = "1";
                      target.src = card.fallbackImage;
                    } else {
                      target.style.display = "none";
                    }
                  }}
                  className="aspect-video w-full object-cover"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-fg">
                  {pick(artwork.titleKo, artwork.titleEn)}
                </span>
                <span className="vc-badge vc-num" data-tone="cool">
                  {pick(artwork.tagKo, artwork.tagEn)}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid={`vc-cadence-audition-${card.id}`}
                  aria-pressed={isOpen}
                  onClick={() => setActiveAudioId(isOpen ? null : card.id)}
                  className="vc-btn"
                >
                  {isOpen ? (
                    <Square size={13} aria-hidden="true" />
                  ) : (
                    <Headphones size={13} aria-hidden="true" />
                  )}
                  <span>
                    {isOpen
                      ? pick("청음 닫기", "Close Audition")
                      : pick(card.actionKo, card.actionEn)}
                  </span>
                </button>

                {card.id === "ducking" ? (
                  <button
                    type="button"
                    data-testid="vc-cadence-ducking-toggle"
                    aria-pressed={duckingActive}
                    onClick={() => setDuckingActive((prev) => !prev)}
                    className="vc-btn"
                  >
                    <Volume2 size={13} aria-hidden="true" />
                    <span className="tabular-nums">
                      {duckingActive
                        ? pick("-9 dB 낮춤 적용", "-9 dB Ducking On")
                        : pick("원음 0 dB", "Original 0 dB")}
                    </span>
                  </button>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>

      <div className="rounded-xl border border-line bg-panel p-2.5">
        <svg
          viewBox="0 0 320 56"
          role="img"
          aria-label={pick(
            "호흡 케이던스 및 대사 구간 -9 dB 더킹 파형 곡선",
            "Voice breathing cadence and -9 dB dialogue ducking contour",
          )}
          className="h-14 w-full"
        >
          <line x1={8} y1={14} x2={312} y2={14} className="stroke-line" strokeDasharray="4 4" strokeWidth={1} />
          <line x1={8} y1={42} x2={312} y2={42} className="stroke-line" strokeDasharray="4 4" strokeWidth={1} />
          <path
            d={
              duckingActive
                ? "M 8 16 L 68 16 C 84 16 90 40 108 40 L 212 40 C 230 40 236 16 252 16 L 312 16"
                : "M 8 16 L 312 16"
            }
            fill="none"
            strokeWidth={2.2}
            className={playing ? "stroke-accent" : "stroke-cool"}
          />
          <path
            d="M 104 30 Q 124 14 144 30 T 184 30 T 216 30"
            fill="none"
            strokeWidth={2}
            className="stroke-accent"
          />
        </svg>
        <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs text-fg-2 tabular-nums">
          <span>
            {pick(
              `이어콘: ${toneProfile.earconLabelKo}`,
              `Earcon: ${toneProfile.earconLabelEn}`,
            )}
          </span>
          <span>
            {duckingActive
              ? pick("대사 구간 배경음 -9 dB 자동 낮춤", "BGM ducked -9 dB on dialogue")
              : pick("배경음 기준 레벨 0 dB", "BGM reference level 0 dB")}
          </span>
        </div>
      </div>

      {activeCard ? (
        <div data-testid="vc-cadence-audio-slot" className="rounded-xl border border-line bg-panel p-2.5">
          <audio
            ref={audioRef}
            data-testid="vc-cadence-audition-audio"
            src={activeCard.audioSrc}
            controls
            preload="none"
            className="w-full"
            aria-label={pick(activeCard.actionKo, activeCard.actionEn)}
          >
            <track
              kind="captions"
              src={activeCard.captionSrc}
              srcLang={isKo ? "ko" : "en"}
              label={pick(activeCard.actionKo, activeCard.actionEn)}
            />
          </audio>
        </div>
      ) : null}
    </div>
  );
}
