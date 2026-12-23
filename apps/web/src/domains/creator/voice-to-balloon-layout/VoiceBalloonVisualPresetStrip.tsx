import { Headphones, MessageSquareText, Square, Volume2 } from "lucide-react";
import { useEffect, useRef, useState, type ReactElement } from "react";

import { findStudioAudiovisualArtwork } from "@/shared/audio/studio-audiovisual-packs";

import type { BalloonGeometryKind, LaidOutSpeechBalloon, VoiceScriptPreset } from "./types";

export interface VoiceBalloonVisualPresetStripProps {
  readonly isEn: boolean;
  readonly presets: readonly VoiceScriptPreset[];
  readonly activePresetId: string;
  readonly balloons: readonly LaidOutSpeechBalloon[];
  readonly onSelectPreset: (presetId: string) => void;
}

const FOCUS_RING =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const EMPTY_VTT_URI = "data:text/vtt;charset=utf-8,WEBVTT";

const PRESET_MEDIA: Readonly<
  Record<
    string,
    {
      readonly nameEn: string;
      readonly genreEn: string;
      readonly audioSrc: string;
      readonly audioKo: string;
      readonly audioEn: string;
      readonly peakTagKo: string;
      readonly peakTagEn: string;
      readonly geometryHint: BalloonGeometryKind;
    }
  >
> = {
  "action-duel": {
    nameEn: "Action Duel",
    genreEn: "Action · Confrontation",
    audioSrc: "/audio/flow-cues/murim-duel.mp3",
    audioKo: "액션 대결 BGM 청음",
    audioEn: "Audition Action Duel BGM",
    peakTagKo: "-1.8 dB 외침 뾰족형",
    peakTagEn: "-1.8 dB Shout Spike",
    geometryHint: "shout-spike",
  },
  "romance-whisper": {
    nameEn: "Romance Whisper",
    genreEn: "Romance · Confession",
    audioSrc: "/audio/flow-cues/rofan-waltz.mp3",
    audioKo: "로맨스 속삭임 BGM 청음",
    audioEn: "Audition Romance Whisper BGM",
    peakTagKo: "-21.5 dB 속삭임 점선형",
    peakTagEn: "-21.5 dB Whisper Dashed",
    geometryHint: "whisper-dashed",
  },
  "comedy-twist": {
    nameEn: "Comedy Twist",
    genreEn: "Comedy · Beat Drop",
    audioSrc: "/audio/flow-cues/comedy-bounce.mp3",
    audioKo: "코미디 반전 BGM 청음",
    audioEn: "Audition Comedy Twist BGM",
    peakTagKo: "휴지 900ms 반전 여백",
    peakTagEn: "900ms Twist Pause",
    geometryHint: "thought-cloud",
  },
};

function renderMiniSilhouettePath(kind: BalloonGeometryKind): string {
  switch (kind) {
    case "shout-spike":
      return "M 4 14 L 10 4 L 18 9 L 26 2 L 32 9 L 40 4 L 44 14 L 39 20 L 42 26 L 30 22 L 24 27 L 18 22 L 6 26 L 9 20 Z";
    case "whisper-dashed":
      return "M 8 6 H 40 A 4 4 0 0 1 44 10 V 20 A 4 4 0 0 1 40 24 H 8 A 4 4 0 0 1 4 20 V 10 A 4 4 0 0 1 8 6 Z";
    case "thought-cloud":
      return "M 12 22 C 6 22 5 14 10 12 C 10 6 19 4 24 8 C 29 4 38 6 38 12 C 43 14 42 22 36 22 Z";
    case "narration-rect":
      return "M 5 5 H 43 V 23 H 5 Z";
    default:
      return "M 10 5 H 38 A 6 6 0 0 1 44 11 V 17 A 6 6 0 0 1 38 23 H 10 A 6 6 0 0 1 4 17 V 11 A 6 6 0 0 1 10 5 Z";
  }
}

/**
 * 음성→말풍선 조판 시각 프리셋 · 375px 모바일 말풍선 실루엣 · -9 dB 더킹 청음 스트립.
 * - 초기 마운트에는 audio 요소를 두지 않고 클릭 시 preload="none"으로 마운트한다.
 * - 기존 프리셋 버튼 접근성 이름("액션 대결"·"로맨스 속삭임"·"코미디 반전")을 정확히 보존한다.
 */
export function VoiceBalloonVisualPresetStrip({
  isEn,
  presets,
  activePresetId,
  balloons,
  onSelectPreset,
}: VoiceBalloonVisualPresetStripProps): ReactElement {
  const pick = (ko: string, en: string): string => (isEn ? en : ko);
  const [auditionOpen, setAuditionOpen] = useState<boolean>(false);
  const [duckingOn, setDuckingOn] = useState<boolean>(true);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const duckingArt = findStudioAudiovisualArtwork("av-ducking-stage");
  const cadenceArt = findStudioAudiovisualArtwork("av-voice-cadence");
  const activeMedia = PRESET_MEDIA[activePresetId] ?? PRESET_MEDIA["action-duel"]!;

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    el.volume = duckingOn ? 0.35 : 0.9;
  }, [auditionOpen, duckingOn, activePresetId]);

  const previewBalloons = balloons.slice(0, 4);

  return (
    <div
      data-testid="voice-balloon-visual-preset-strip"
      className="mt-4 space-y-3 rounded-xl border border-line bg-card p-3.5 [word-break:keep-all]"
    >
      <div className="grid gap-3 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <div className="grid grid-cols-2 gap-2.5">
          {[
            {
              art: duckingArt,
              fallback: "/assets/atelier/rhythm-foley/foley-brass-vu-console.webp",
            },
            {
              art: cadenceArt,
              fallback: "/assets/atelier/rhythm-foley/foley-rainy-atelier-lamp.webp",
            },
          ].map(({ art, fallback }) => (
            <div
              key={art.id}
              className="overflow-hidden rounded-lg border border-line bg-panel"
            >
              <img
                src={art.src}
                alt={pick(art.titleKo, art.titleEn)}
                width={art.width}
                height={art.height}
                loading="lazy"
                decoding="async"
                onError={(event) => {
                  const target = event.currentTarget;
                  if (!target.dataset.fallbackApplied) {
                    target.dataset.fallbackApplied = "1";
                    target.src = fallback;
                  } else {
                    target.style.display = "none";
                  }
                }}
                className="aspect-video w-full object-cover"
              />
              <div className="flex items-center justify-between gap-1 px-2 py-1.5 text-xs">
                <span className="truncate font-semibold text-fg">
                  {pick(art.titleKo, art.titleEn)}
                </span>
                <span className="shrink-0 text-fg-3 tabular-nums">
                  {pick(art.tagKo, art.tagEn)}
                </span>
              </div>
            </div>
          ))}
        </div>

        <div className="flex flex-col justify-between gap-2 rounded-lg border border-line bg-panel p-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-fg">
              {pick("375px 모바일 말풍선 실루엣 · -9 dB 더킹", "375px Mobile Balloon Silhouette · -9 dB")}
            </span>
            <span className="font-semibold text-accent tabular-nums">
              {isEn ? `${balloons.length} balloons` : `${balloons.length}개 실루엣`}
            </span>
          </div>

          <svg
            viewBox="0 0 240 62"
            role="img"
            aria-label={pick(
              "375px 모바일 폭 기준 말풍선 실루엣과 -9 dB 배경음 낮춤 흐름",
              "375px mobile speech balloon silhouette and -9 dB ducking envelope",
            )}
            className="h-16 w-full rounded-md border border-line bg-canvas"
          >
            <rect x={8} y={6} width={76} height={50} rx={6} className="fill-panel stroke-line" strokeWidth={1.2} />
            {previewBalloons.map((b, idx) => {
              const bx = b.x > 360 ? 44 : b.x > 180 ? 28 : 14;
              const bw = Math.max(24, Math.min(34, Math.round((b.width / 800) * 68)));
              const by = 11 + idx * 11;
              return (
                <rect
                  key={b.id}
                  x={bx}
                  y={by}
                  width={bw}
                  height={8}
                  rx={b.geometry === "narration-rect" ? 1 : 4}
                  strokeDasharray={b.geometry === "whisper-dashed" ? "3 2" : undefined}
                  className={
                    b.geometry === "shout-spike"
                      ? "fill-bad-soft stroke-bad"
                      : b.geometry === "whisper-dashed"
                        ? "fill-info-soft stroke-cool"
                        : "fill-accent-soft stroke-accent"
                  }
                  strokeWidth={1.1}
                />
              );
            })}
            <path
              d={
                duckingOn
                  ? "M 98 18 L 128 18 C 138 18 142 44 154 44 L 194 44 C 206 44 210 18 220 18 L 234 18"
                  : "M 98 18 L 234 18"
              }
              fill="none"
              strokeWidth={2}
              className="stroke-accent"
            />
            <text x={166} y={32} textAnchor="middle" className="fill-fg-2 text-[11px] font-semibold tabular-nums">
              {duckingOn ? "-9 dB" : "0 dB"}
            </text>
          </svg>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="voice-balloon-audition-toggle"
              aria-pressed={auditionOpen}
              onClick={() => setAuditionOpen((prev) => !prev)}
              className={`inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors motion-reduce:transition-none ${FOCUS_RING} ${
                auditionOpen
                  ? "border-accent bg-accent-soft text-accent"
                  : "border-line bg-card text-fg hover:border-line-strong hover:bg-raised"
              }`}
            >
              {auditionOpen ? (
                <Square className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <Headphones className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              )}
              <span>
                {auditionOpen
                  ? pick("청음 닫기", "Close Audition")
                  : pick(activeMedia.audioKo, activeMedia.audioEn)}
              </span>
            </button>

            <button
              type="button"
              data-testid="voice-balloon-ducking-toggle"
              aria-pressed={duckingOn}
              onClick={() => setDuckingOn((prev) => !prev)}
              className={`inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold tabular-nums transition-colors motion-reduce:transition-none ${FOCUS_RING} ${
                duckingOn
                  ? "border-accent bg-accent-soft text-accent"
                  : "border-line bg-card text-fg-2 hover:border-line-strong hover:bg-raised hover:text-fg"
              }`}
            >
              <Volume2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{duckingOn ? pick("-9 dB 더킹", "-9 dB Ducking") : pick("원음 0 dB", "0 dB Ref")}</span>
            </button>
          </div>
        </div>
      </div>

      {auditionOpen ? (
        <div data-testid="voice-balloon-audio-slot" className="rounded-lg border border-line bg-panel p-2.5">
          <audio
            ref={audioRef}
            data-testid="voice-balloon-audition-audio"
            src={activeMedia.audioSrc}
            controls
            preload="none"
            className="w-full"
            aria-label={pick(activeMedia.audioKo, activeMedia.audioEn)}
          >
            <track
              kind="captions"
              src={EMPTY_VTT_URI}
              srcLang={isEn ? "en" : "ko"}
              label={pick(activeMedia.audioKo, activeMedia.audioEn)}
            />
          </audio>
        </div>
      ) : null}

      <div
        role="group"
        aria-label={pick("음성 대본 시나리오 프리셋", "Voice script scenario presets")}
        className="grid gap-2 sm:grid-cols-3"
      >
        {presets.map((preset) => {
          const isActive = preset.id === activePresetId;
          const meta = PRESET_MEDIA[preset.id] ?? PRESET_MEDIA["action-duel"]!;
          const label = isEn ? meta.nameEn : preset.nameKo;
          return (
            <button
              key={preset.id}
              type="button"
              aria-label={label}
              aria-pressed={isActive}
              onClick={() => onSelectPreset(preset.id)}
              className={`flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs font-semibold transition-colors motion-reduce:transition-none ${FOCUS_RING} ${
                isActive
                  ? "border-accent bg-accent-soft text-accent"
                  : "border-line bg-panel text-fg hover:border-line-strong hover:bg-raised"
              }`}
            >
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="inline-flex items-center gap-1.5">
                  <MessageSquareText className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{label}</span>
                </span>
                <span className="text-[11px] font-normal text-fg-2 tabular-nums">
                  {pick(meta.peakTagKo, meta.peakTagEn)}
                </span>
              </span>
              <svg
                viewBox="0 0 48 28"
                width={44}
                height={26}
                aria-hidden="true"
                className="shrink-0"
              >
                <path
                  d={renderMiniSilhouettePath(meta.geometryHint)}
                  strokeWidth={1.6}
                  strokeDasharray={meta.geometryHint === "whisper-dashed" ? "4 3" : undefined}
                  className={isActive ? "fill-panel stroke-accent" : "fill-card stroke-fg-2"}
                />
              </svg>
            </button>
          );
        })}
      </div>
    </div>
  );
}
