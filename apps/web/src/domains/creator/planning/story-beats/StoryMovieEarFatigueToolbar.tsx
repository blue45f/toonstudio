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
import { totalMovieTimelineDurationSec, type StoryMovieTimelineState } from "./story-movie-timeline";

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
  // Use the synth's actual timeline duration as well as the parent value so a stale prop
  // cannot start an analysis above its allocation limit or produce a misleading report.
  const durationSec = totalMovieTimelineDurationSec(timeline);
  const audioTooLong = Math.max(totalSec, durationSec) > MAX_MOVIE_AUDIO_SECONDS;
  const invalidDuration = !Number.isFinite(totalSec) || !Number.isFinite(durationSec);
  const analysisUnavailable = audioTooLong || invalidDuration;
  const canExport = !disabled && !analysisUnavailable && timeline.clips.length > 0 && totalSec > 0 && durationSec > 0;
  const safeName = (projectTitle.trim() || "story-movie").replace(
    /[^가-힣A-Za-z0-9_-]+/gu,
    "-",
  );
  const earSafety = useMemo(
    () => analysisUnavailable ? null : analyzeAndLimitEarFatigueWav(timeline, 8_000).report,
    [analysisUnavailable, timeline],
  );

  return (
    <>
      <span
        data-testid="story-movie-ear-fatigue-badge"
        role="status"
        className="inline-flex min-h-11 items-center rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg-2 tabular-nums"
      >
        {invalidDuration ? "사운드트랙 길이를 확인할 수 없어 청취 분석을 건너뛰었어요."
          : earSafety?.summaryKo ?? `청취 분석·보호 음원은 ${MAX_MOVIE_AUDIO_SECONDS}초까지만 지원해요. 원본은 자르지 않아요.`}
      </span>
      <button
        type="button"
        data-testid="story-movie-export-earsafe-wav-btn"
        disabled={!canExport}
        onClick={() => {
          if (!canExport) return;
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
        disabled={!canExport}
        onClick={() => {
          if (!canExport) return;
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
