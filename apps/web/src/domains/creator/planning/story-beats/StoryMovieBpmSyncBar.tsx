/**
 * 홍보 쇼츠 · 트레일러용 BPM 음악 정박 그리드 자동 동기화 · Premiere/Audition 박자 마커(.csv) ·
 * 방송 표준 EBU R128 게이팅 라우드니스(LUFS/LRA) & 4x 폴리페이즈 트루피크(dBTP) 음향 QC 리포트(.svg) ·
 * ITU-R BS.1770 피드포워드 사이드체인 대사 오토더킹(`.wav` / 엔벨로프 `.svg`) ·
 * Bodymovin/Lottie v5.7 모션 웹툰(`.lottie.json`) & SMPTE RP 219 컬러바 리더 슬레이트(`.svg`) 출고 바.
 */
import { Activity, Download, Film, Music2, Tv, Volume2 } from "lucide-react";
import { useState } from "react";
import { masterMovieTimelineWavBroadcastLufs } from "./story-audio-loudness-mastering";
import type { PlotrDocumentState } from "./story-beat-types";
import {
  MOVIE_BPM_PRESETS,
  buildBpmBeatMarkerCsv,
  syncMovieTimelineToBpmGrid,
  type MovieBpmPresetId,
} from "./story-bpm-beat-sync-director";
import {
  analyzeWavEbuR128AndTruePeak,
  exportEbuR128LoudnessQcSvg,
} from "./story-ebu-r128-truepeak-analyzer";
import {
  analyzeAndAutoDuckTimelineDialogueMix,
  exportSidechainDuckingEnvelopeSvg,
} from "./story-itu-bs1770-dialogue-autoducker";
import { triggerStoryTextDownload } from "./story-motion-and-layered-export";
import { MAX_MOVIE_AUDIO_SECONDS, triggerStoryWavDownload } from "./story-movie-audio-wav";
import {
  totalMovieTimelineDurationSec,
  type StoryMovieTimelineState,
} from "./story-movie-timeline";
import {
  buildSmpteRp219LeaderSlateSvg,
  compileMovieTimelineLottieJson,
} from "./story-smpte-bars-and-lottie-exporter";

export interface StoryMovieBpmSyncBarProps {
  readonly document: PlotrDocumentState;
  readonly timeline: StoryMovieTimelineState;
  readonly safeBaseName: string;
  readonly disabled?: boolean;
  readonly onApplyTimeline: (
    nextTimeline: StoryMovieTimelineState,
    statusKo: string,
  ) => void;
}

const BTN =
  "plotr-btn-tactile inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40";

export function StoryMovieBpmSyncBar({
  document: storyDoc,
  timeline,
  safeBaseName,
  disabled = false,
  onApplyTimeline,
}: StoryMovieBpmSyncBarProps) {
  const [activeBpm, setActiveBpm] = useState<number>(120);
  const totalSec = totalMovieTimelineDurationSec(timeline);
  const audioTooLong = totalSec > MAX_MOVIE_AUDIO_SECONDS;

  const handleApplyBpmPreset = (presetId: MovieBpmPresetId) => {
    if (disabled) return;
    const synced = syncMovieTimelineToBpmGrid(timeline, presetId, storyDoc);
    setActiveBpm(synced.bpm);
    onApplyTimeline(
      synced.timeline,
      `${synced.bpm} BPM 정박 그리드(총 ${synced.totalBars}마디 · ${synced.totalBeats}박 · 유클리드 강박 ${synced.accentClipCount}컷)로 클립 호흡과 줌인 액센트를 맞췄어요.`,
    );
  };

  const handleExportBeatCsv = () => {
    if (disabled || timeline.clips.length === 0) return;
    const csv = buildBpmBeatMarkerCsv(timeline, activeBpm);
    triggerStoryTextDownload(
      `${safeBaseName}-${activeBpm}bpm-markers.csv`,
      csv,
      "text/csv;charset=utf-8",
    );
  };

  const handleExportEbuR128QcSvg = () => {
    if (disabled || timeline.clips.length === 0 || audioTooLong || totalSec <= 0) return;
    const mastered = masterMovieTimelineWavBroadcastLufs(timeline, { sampleRate: 11_025 });
    const qc = analyzeWavEbuR128AndTruePeak(mastered.wavBytes);
    const svg = exportEbuR128LoudnessQcSvg(storyDoc.title, qc);
    triggerStoryTextDownload(
      `${safeBaseName}-ebu-r128-truepeak-qc.svg`,
      svg,
      "image/svg+xml;charset=utf-8",
    );
  };

  const handleExportAutoDuckedWav = () => {
    if (disabled || timeline.clips.length === 0 || audioTooLong || totalSec <= 0) return;
    const ducked = analyzeAndAutoDuckTimelineDialogueMix(timeline, { sampleRate: 11_025 });
    triggerStoryWavDownload(`${safeBaseName}-dialogue-autoducked.wav`, ducked.duckedWavBytes);
  };

  const handleExportAutoDuckSvg = () => {
    if (disabled || timeline.clips.length === 0 || audioTooLong || totalSec <= 0) return;
    const ducked = analyzeAndAutoDuckTimelineDialogueMix(timeline, { sampleRate: 11_025 });
    const svg = exportSidechainDuckingEnvelopeSvg(storyDoc.title, ducked);
    triggerStoryTextDownload(
      `${safeBaseName}-dialogue-autoduck.svg`,
      svg,
      "image/svg+xml;charset=utf-8",
    );
  };

  const handleExportLottieJson = () => {
    if (disabled || timeline.clips.length === 0) return;
    const lottieJson = compileMovieTimelineLottieJson(storyDoc.title, timeline, storyDoc, {
      frameRate: 24,
      includeRasterAssets: true,
    });
    triggerStoryTextDownload(
      `${safeBaseName}-animatic.lottie.json`,
      lottieJson,
      "application/json;charset=utf-8",
    );
  };

  const handleExportSmpteSlateSvg = () => {
    if (disabled || timeline.clips.length === 0) return;
    const slateSvg = buildSmpteRp219LeaderSlateSvg(storyDoc.title, timeline, storyDoc);
    triggerStoryTextDownload(
      `${safeBaseName}-smpte-rp219-slate.svg`,
      slateSvg,
      "image/svg+xml;charset=utf-8",
    );
  };

  return (
    <div
      data-testid="story-movie-bpm-sync-bar"
      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-card px-3 py-2 text-xs [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="inline-flex items-center gap-1 font-bold text-fg">
          <Music2 className="size-3.5 text-accent" aria-hidden="true" />
          <span>BPM 정박 쇼츠 자동 컷팅</span>
        </span>
        {MOVIE_BPM_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            data-testid={`story-movie-bpm-preset-${preset.id}`}
            disabled={disabled || timeline.clips.length === 0}
            onClick={() => handleApplyBpmPreset(preset.id)}
            className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
          >
            {preset.labelKo}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          data-testid="story-movie-export-autoduck-wav-btn"
          disabled={disabled || timeline.clips.length === 0 || audioTooLong || totalSec <= 0}
          onClick={handleExportAutoDuckedWav}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <Volume2 className="size-3.5 text-accent" aria-hidden="true" />
          <span>대사 오토더킹(.wav)</span>
        </button>
        <button
          type="button"
          data-testid="story-movie-export-autoduck-svg-btn"
          disabled={disabled || timeline.clips.length === 0 || audioTooLong || totalSec <= 0}
          onClick={handleExportAutoDuckSvg}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <Activity className="size-3.5 text-accent" aria-hidden="true" />
          <span>더킹 엔벨로프(.svg)</span>
        </button>
        <button
          type="button"
          data-testid="story-movie-export-lottie-json-btn"
          disabled={disabled || timeline.clips.length === 0}
          onClick={handleExportLottieJson}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <Film className="size-3.5 text-accent" aria-hidden="true" />
          <span>Lottie 모션(.lottie.json)</span>
        </button>
        <button
          type="button"
          data-testid="story-movie-export-smpte-slate-svg-btn"
          disabled={disabled || timeline.clips.length === 0}
          onClick={handleExportSmpteSlateSvg}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <Tv className="size-3.5 text-accent" aria-hidden="true" />
          <span>SMPTE 컬러바 리더(.svg)</span>
        </button>
        <button
          type="button"
          data-testid="story-movie-export-ebur128-qc-svg-btn"
          disabled={disabled || timeline.clips.length === 0 || audioTooLong || totalSec <= 0}
          onClick={handleExportEbuR128QcSvg}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <Activity className="size-3.5 text-accent" aria-hidden="true" />
          <span>EBU R128·트루피크 QC(.svg)</span>
        </button>
        <button
          type="button"
          data-testid="story-movie-export-beat-csv-btn"
          disabled={disabled || timeline.clips.length === 0}
          onClick={handleExportBeatCsv}
          className={`${BTN} border-accent/50 bg-accent-soft text-accent`}
        >
          <Download className="size-3.5" aria-hidden="true" />
          <span className="tabular-nums">박자 마커({activeBpm}BPM .csv)</span>
        </button>
      </div>
    </div>
  );
}
