/**
 * 무비 라이브 스테이지 내 이어폰·헤드폰 청취 피로도 안전 배지 및 디하쉬 WAV·JSON 출고 리프 툴바.
 */
import { Download, Headphones } from "lucide-react";
import { useMemo } from "react";
import { triggerStoryTextDownload } from "./story-motion-and-layered-export";
import { MAX_MOVIE_AUDIO_SECONDS, triggerStoryWavDownload } from "./story-movie-audio-wav";
import {
  analyzeAndLimitEarFatigueWav,
  exportEarFatigueSafetyJson,
} from "./story-movie-headphone-ear-fatigue-limiter";
import type { StoryMovieTimelineState } from "./story-movie-timeline";

export interface StoryMovieEarFatigueToolbarProps {
  readonly projectTitle: string;
  readonly timeline: StoryMovieTimelineState;
  readonly totalSec: number;
  readonly disabled?: boolean;
  readonly onStatus?: (messageKo: string) => void;
}

const BTN =
  "plotr-btn-tactile inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40";

export function StoryMovieEarFatigueToolbar({
  projectTitle,
  timeline,
  totalSec,
  disabled = false,
  onStatus,
}: StoryMovieEarFatigueToolbarProps) {
  const audioTooLong = totalSec > MAX_MOVIE_AUDIO_SECONDS;
  const safeName = (projectTitle.trim() || "story-movie").replace(
    /[^가-힣A-Za-z0-9_-]+/gu,
    "-",
  );
  // 지원 길이를 넘으면 합성이 예외를 던진다. 그때는 재지 않고 두 단추를 끈다(까닭은 재생 화면 아래에 적혀 있다).
  const earSafety = useMemo(
    () => (audioTooLong ? null : analyzeAndLimitEarFatigueWav(timeline, 8_000).report),
    [audioTooLong, timeline],
  );

  return (
    <>
      {earSafety ? (
        <span
          data-testid="story-movie-ear-fatigue-badge"
          className="inline-flex min-h-11 items-center rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg-2 tabular-nums"
        >
          {earSafety.summaryKo}
        </span>
      ) : null}
      <button
        type="button"
        data-testid="story-movie-export-earsafe-wav-btn"
        disabled={disabled || audioTooLong || timeline.clips.length === 0 || totalSec <= 0}
        onClick={() => {
          if (disabled || audioTooLong || timeline.clips.length === 0 || totalSec <= 0) return;
          const res = analyzeAndLimitEarFatigueWav(timeline, 11_025);
          if (triggerStoryWavDownload(`${safeName}-headphone-safe.ear-safe.wav`, res.safeWavBytes)) {
            onStatus?.(
              `3.4kHz 외이도 공명 디하쉬·크레스트 팩터(${res.report.crestFactorDb}dB) 이어폰 보호 음원(.ear-safe.wav)을 내려받았어요.`,
            );
          }
        }}
        className={`${BTN} border-line bg-card text-fg hover:bg-raised`}
      >
        <Headphones className="size-3.5 text-accent" aria-hidden="true" />
        <span>이어폰 보호음(.ear-safe.wav)</span>
      </button>
      <button
        type="button"
        data-testid="story-movie-export-earsafe-json-btn"
        disabled={disabled || audioTooLong || timeline.clips.length === 0}
        onClick={() => {
          if (disabled || audioTooLong || timeline.clips.length === 0) return;
          if (
            triggerStoryTextDownload(
              `${safeName}-ear-fatigue.ear-safety.json`,
              exportEarFatigueSafetyJson(projectTitle, timeline),
              "application/json;charset=utf-8",
            )
          ) {
            onStatus?.("이어폰 청취 피로도·크레스트 팩터 진단표(.ear-safety.json)를 내려받았어요.");
          }
        }}
        className={`${BTN} border-line bg-card text-fg hover:bg-raised`}
      >
        <Download className="size-3.5 text-accent" aria-hidden="true" />
        <span>청취 안전표(.json)</span>
      </button>
    </>
  );
}
