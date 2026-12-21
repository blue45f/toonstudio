/**
 * 웹툰 오디오 큐 디렉터 실음원 청음 · 대사 구간 -9 dB 더킹 · 컷 전환 스팅어 바.
 *
 * - 사용자 클릭 전까지 `<audio>` 요소를 마운트하지 않으며 `preload="none"`을 유지한다.
 * - 시맨틱 OKLCH 토큰만 사용하고 저장소 쓰기·초기 네트워크 요청을 수행하지 않는다.
 */

import { AudioWaveform, Headphones, Music2, Volume1, Volume2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactElement } from "react";

import {
  FLOW_STINGERS_12,
  getFlowAudioPreviewForBgmMood,
  type FlowMusicStingerTrack,
} from "@/shared/audio/flow-music-suite-catalog";

export interface WebtoonAudioCueLiveAuditionBarProps {
  readonly moodId: string;
  readonly hasDialogue: boolean;
  readonly cutLabel: string;
  readonly isEn: boolean;
}

const FULL_GAIN_VOLUME = 1.0;
const DUCKED_GAIN_VOLUME = 0.35;
const SILENT_CAPTION_VTT = "data:text/vtt;charset=utf-8,WEBVTT";

const CUE_DIRECTOR_MOOD_MAP: Readonly<Record<string, string>> = Object.freeze({
  "calm-daily": "healing_walk",
  "mystery-pulse": "mystery",
  "action-surge": "tense",
  "emotional-piano": "sad",
  "horror-drone": "horror",
  "silence-breath": "calm",
});

const CUT_STINGER_TRACKS: readonly FlowMusicStingerTrack[] = Object.freeze(
  FLOW_STINGERS_12.filter((item) => item.kind === "stinger"),
);

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-1 focus-visible:ring-offset-canvas";
const BTN_MOTION = "transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";
const BTN_BASE = `inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold [word-break:keep-all] ${BTN_MOTION} ${FOCUS_RING}`;
const BTN_SOLID = `${BTN_BASE} border-accent bg-accent text-on-accent`;
const BTN_ACTIVE = `${BTN_BASE} border-accent bg-accent-soft text-accent`;
const BTN_OUTLINE = `${BTN_BASE} border-line bg-card text-fg hover:bg-raised`;
const PILL_BASE = `inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors duration-150 motion-reduce:transition-none [word-break:keep-all] ${FOCUS_RING}`;

function resolveMoodPreviewKey(moodId: string): string {
  const normalized = moodId.trim().toLowerCase();
  return CUE_DIRECTOR_MOOD_MAP[normalized] ?? moodId;
}

export function WebtoonAudioCueLiveAuditionBar(props: WebtoonAudioCueLiveAuditionBarProps): ReactElement {
  const { moodId, hasDialogue, cutLabel, isEn } = props;
  const pick = (ko: string, en: string): string => (isEn ? en : ko);

  const preview = useMemo(() => getFlowAudioPreviewForBgmMood(resolveMoodPreviewKey(moodId)), [moodId]);

  const [bgmOpen, setBgmOpen] = useState<boolean>(false);
  const [stingerOpen, setStingerOpen] = useState<boolean>(false);
  const [duckOverride, setDuckOverride] = useState<{ readonly key: string; readonly value: boolean } | null>(null);
  const [stingerOverride, setStingerOverride] = useState<{ readonly moodKey: string; readonly stingerId: string } | null>(null);

  const cutDuckKey = `${cutLabel}::${hasDialogue ? "1" : "0"}`;
  const isDucked = duckOverride?.key === cutDuckKey ? duckOverride.value : hasDialogue;
  const liveVolume = isDucked ? DUCKED_GAIN_VOLUME : FULL_GAIN_VOLUME;

  const activeStinger = useMemo<FlowMusicStingerTrack>(() => {
    const targetId = stingerOverride?.moodKey === moodId ? stingerOverride.stingerId : preview.stinger.id;
    return CUT_STINGER_TRACKS.find((item) => item.id === targetId) ?? preview.stinger;
  }, [moodId, preview.stinger, stingerOverride]);

  const bgmAudioRef = useRef<HTMLAudioElement | null>(null);
  useEffect(() => {
    if (bgmAudioRef.current) {
      bgmAudioRef.current.volume = liveVolume;
    }
  }, [bgmOpen, liveVolume, preview.track.id]);

  const trackLabel = isEn ? preview.track.labelEn : preview.track.labelKo;
  const stingerLabel = isEn ? activeStinger.labelEn : activeStinger.labelKo;
  const captionLang = isEn ? "en" : "ko";
  const captionLabel = pick("자막", "Captions");

  return (
    <div data-testid="audio-cue-live-audition-bar" className="space-y-3 rounded-xl border border-line bg-panel p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Music2 className="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
          <span data-testid="audio-cue-live-track-label" className="text-sm font-bold text-fg [word-break:keep-all]">{trackLabel}</span>
          <span className="rounded-full border border-line bg-raised px-2 py-0.5 text-xs font-medium text-fg-2 [word-break:keep-all]">{cutLabel}</span>
          <span
            data-testid="audio-cue-live-lufs-badge"
            className="inline-flex items-center rounded-full border border-accent bg-accent-soft px-2.5 py-0.5 font-mono text-xs font-semibold text-accent tabular-nums"
          >
            {`Flow Music · ${preview.track.lufsTarget} LUFS · ${preview.track.bpm} BPM`}
          </span>
          <span
            data-testid="audio-cue-live-duck-badge"
            className={`inline-flex items-center rounded-full border px-2.5 py-0.5 font-mono text-xs font-semibold tabular-nums [word-break:keep-all] ${
              isDucked ? "border-accent bg-accent-soft text-accent" : "border-line bg-raised text-fg-2"
            }`}
          >
            {isDucked ? pick("-9 dB 적용", "-9 dB Active") : pick("0 dB 원음", "0 dB Full")}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="audio-cue-live-bgm-toggle"
            aria-expanded={bgmOpen}
            onClick={() => setBgmOpen((open) => !open)}
            className={bgmOpen ? BTN_SOLID : BTN_ACTIVE}
          >
            <Headphones className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{bgmOpen ? pick("실음원 닫기", "Hide BGM") : pick("실음원 청음", "Audition BGM")}</span>
          </button>

          <button
            type="button"
            data-testid="audio-cue-live-duck-toggle"
            aria-pressed={isDucked}
            onClick={() => setDuckOverride({ key: cutDuckKey, value: !isDucked })}
            className={isDucked ? BTN_ACTIVE : BTN_OUTLINE}
          >
            {isDucked ? <Volume1 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> : <Volume2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
            <span className="tabular-nums">{pick("대사 구간 -9 dB 더킹", "Dialogue -9 dB Duck")}</span>
          </button>

          <button
            type="button"
            data-testid="audio-cue-live-stinger-toggle"
            aria-expanded={stingerOpen}
            onClick={() => setStingerOpen((open) => !open)}
            className={stingerOpen ? BTN_SOLID : BTN_OUTLINE}
          >
            <AudioWaveform className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{stingerOpen ? pick("스팅어 닫기", "Hide Stinger") : pick("스팅어 청음", "Audition Stinger")}</span>
          </button>
        </div>
      </div>

      <div role="group" aria-label={pick("컷 전환 스팅어 6종", "6 Cut Transition Stingers")} className="flex flex-wrap items-center gap-1.5">
        {CUT_STINGER_TRACKS.map((stinger) => {
          const active = stinger.id === activeStinger.id;
          return (
            <button
              key={stinger.id}
              type="button"
              data-testid={`audio-cue-stinger-pill-${stinger.id}`}
              aria-pressed={active}
              onClick={() => setStingerOverride({ moodKey: moodId, stingerId: stinger.id })}
              className={`${PILL_BASE} ${active ? "border-accent bg-accent-soft text-accent" : "border-line bg-card text-fg-2 hover:bg-raised"}`}
            >
              <span>{isEn ? stinger.labelEn : stinger.labelKo}</span>
              <span className="font-mono text-fg-3 tabular-nums">{`${stinger.durationSec}s`}</span>
            </button>
          );
        })}
      </div>

      {bgmOpen ? (
        <div data-testid="audio-cue-live-bgm-player" className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-card p-3">
          <audio
            key={preview.track.id}
            ref={bgmAudioRef}
            data-testid="audio-cue-live-bgm-audio"
            data-volume={liveVolume.toFixed(2)}
            controls
            preload="none"
            src={preview.track.src}
            aria-label={pick(`${trackLabel} 실음원 청음`, `Audition ${trackLabel} BGM`)}
            className="h-11 min-w-0 flex-1"
          >
            <track kind="captions" src={SILENT_CAPTION_VTT} srcLang={captionLang} label={captionLabel} />
          </audio>
          <span data-testid="audio-cue-live-volume-readout" className="font-mono text-xs font-semibold text-fg-2 tabular-nums">
            {`${Math.round(liveVolume * 100)}% · ${isDucked ? "-9 dB" : "0 dB"}`}
          </span>
        </div>
      ) : null}

      {stingerOpen ? (
        <div data-testid="audio-cue-live-stinger-player" className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-card p-3">
          <audio
            key={activeStinger.id}
            data-testid="audio-cue-live-stinger-audio"
            controls
            preload="none"
            src={activeStinger.src}
            aria-label={pick(`${stingerLabel} 스팅어 청음`, `Audition ${stingerLabel} stinger`)}
            className="h-11 min-w-0 flex-1"
          >
            <track kind="captions" src={SILENT_CAPTION_VTT} srcLang={captionLang} label={captionLabel} />
          </audio>
          <span className="font-mono text-xs font-semibold text-fg-2 tabular-nums [word-break:keep-all]">
            {`${stingerLabel} · ${activeStinger.durationSec}s`}
          </span>
        </div>
      ) : null}
    </div>
  );
}
