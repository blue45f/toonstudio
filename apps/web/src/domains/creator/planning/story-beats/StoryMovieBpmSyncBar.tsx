/**
 * 홍보 쇼츠 · 트레일러용 BPM 음악 정박 그리드 자동 동기화 및 Premiere/Audition 박자 마커(.csv) 출고 바.
 */
import { Download, Music2 } from "lucide-react";
import { useState } from "react";
import type { PlotrDocumentState } from "./story-beat-types";
import {
  MOVIE_BPM_PRESETS,
  buildBpmBeatMarkerCsv,
  syncMovieTimelineToBpmGrid,
  type MovieBpmPresetId,
} from "./story-bpm-beat-sync-director";
import { triggerStoryTextDownload } from "./story-motion-and-layered-export";
import type { StoryMovieTimelineState } from "./story-movie-timeline";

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
  );
}
