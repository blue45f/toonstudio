/**
 * 홍보 쇼츠 · 트레일러용 BPM 음악 정박 그리드 자동 동기화 · Premiere/Audition 박자 마커(.csv) ·
 * Ken Burns 2.5D 교차 로밍 카메라 안무 & 무여백 오버스캔 W3C WAAPI 키프레임(`.keyframes.json`) ·
 * 방송 표준 EBU R128 게이팅 라우드니스(LUFS/LRA) & 4x 폴리페이즈 트루피크(dBTP) 음향 QC 리포트(.svg) ·
 * ITU-R BS.1770 피드포워드 사이드체인 대사 오토더킹(`.wav` / 엔벨로프 `.svg`) ·
 * Bodymovin/Lottie v5.7 모션 웹툰(`.lottie.json`) & SMPTE RP 219 컬러바 리더 슬레이트(`.svg`) 출고 바.
 */
import { Activity, Camera, Download, Film, Music2, Tv, Volume2 } from "lucide-react";
import { useMemo, useState } from "react";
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
  choreographAlternatingKenBurnsTimeline,
  compileKenBurnsWaapiKeyframes,
} from "./story-movie-kenburns-roaming-camera";
import {
  compileMovieLeitmotifMidiBytes,
  triggerStoryMidiDownload,
} from "./story-movie-leitmotif-midi-composer";
import {
  analyzeMovieShutterAndSakugaImpact,
  applySakugaHitStopCadenceToTimeline,
  exportShutterSakugaTimingJson,
} from "./story-movie-shutter-sakuga-impact-director";
import {
  totalMovieTimelineDurationSec,
  type StoryMovieTimelineState,
} from "./story-movie-timeline";
import {
  auditShortsFirst3SecAndLoopSeam,
  exportShortsFirst3SecLoopJson,
  optimizeShortsFirst3SecThumbStopAndLoop,
} from "./story-shorts-hook-retention-first3sec-director";
import {
  applyJCutLCutBridgeToTimeline,
  exportMovieSplitEditScheduleJson,
  planMovieJCutLCutTransitions,
} from "./story-shorts-jcut-lcut-transition-planner";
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
  const kenBurns = useMemo(
    () => compileKenBurnsWaapiKeyframes(storyDoc.title, timeline, storyDoc),
    [storyDoc, timeline],
  );
  const splitEdit = useMemo(
    () => planMovieJCutLCutTransitions(timeline, storyDoc),
    [storyDoc, timeline],
  );
  const shortsHook = useMemo(
    () => auditShortsFirst3SecAndLoopSeam(timeline),
    [timeline],
  );
  const sakugaTiming = useMemo(() => analyzeMovieShutterAndSakugaImpact(timeline, storyDoc), [storyDoc, timeline]);

  const handleApplyBpmPreset = (presetId: MovieBpmPresetId) => {
    if (disabled) return;
    const synced = syncMovieTimelineToBpmGrid(timeline, presetId, storyDoc);
    setActiveBpm(synced.bpm);
    onApplyTimeline(
      synced.timeline,
      `${synced.bpm} BPM 정박 그리드(총 ${synced.totalBars}마디 · ${synced.totalBeats}박 · 유클리드 강박 ${synced.accentClipCount}컷)로 클립 호흡과 줌인 액센트를 맞췄어요.`,
    );
  };

  const handleChoreographKenBurns = () => {
    if (disabled || timeline.clips.length === 0) return;
    const res = choreographAlternatingKenBurnsTimeline(storyDoc.title, timeline, storyDoc);
    onApplyTimeline(
      res.timeline,
      `연속 동일 모션 ${res.beforeReport.monotonousRunCount}구간을 교차 팬·줌 안무로 재배치해 멀미 없는 시네마틱 카메라 흐름을 맞췄어요.`,
    );
  };

  const handleExportWaapiJson = () => {
    if (disabled || timeline.clips.length === 0) return;
    triggerStoryTextDownload(
      `${safeBaseName}-kenburns-waapi.keyframes.json`,
      kenBurns.waapiJson,
      "application/json;charset=utf-8",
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

  const handleExportLeitmotifMidi = () => {
    if (disabled || timeline.clips.length === 0) return;
    const midiBytes = compileMovieLeitmotifMidiBytes(timeline, {
      bpm: activeBpm,
      document: storyDoc,
    });
    triggerStoryMidiDownload(`${safeBaseName}-${activeBpm}bpm-leitmotif.mid`, midiBytes);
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
        <span
          data-testid="story-movie-kenburns-badge"
          className={`rounded border px-1.5 py-0.5 font-semibold tabular-nums ${
            kenBurns.monotonousRunCount > 0
              ? "border-warn/45 bg-warn/10 text-warn"
              : "border-good/45 bg-good/10 text-good"
          }`}
        >
          {kenBurns.monotonousRunCount > 0
            ? `단조 모션 ${kenBurns.monotonousRunCount}곳`
            : "교차 팬·줌 균형"}
        </span>
        <span
          data-testid="story-movie-jcut-lcut-badge"
          className="rounded border border-line bg-panel px-1.5 py-0.5 font-semibold text-fg-2 tabular-nums"
        >
          J-Cut {splitEdit.jCutCount} · L-Cut {splitEdit.lCutCount}
        </span>
        <span
          data-testid="story-movie-first3sec-badge"
          className={`rounded border px-1.5 py-0.5 font-semibold tabular-nums ${
            shortsHook.isThumbStopAndLoopOptimal
              ? "border-good/45 bg-good/10 text-good"
              : "border-warn/45 bg-warn/10 text-warn"
          }`}
        >
          {shortsHook.summaryKo}
        </span>
        <span data-testid="story-movie-sakuga-shutter-badge" className="rounded border border-line bg-panel px-1.5 py-0.5 font-semibold text-fg-2 tabular-nums">
          {sakugaTiming.summaryKo}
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
          data-testid="story-movie-choreograph-kenburns-btn"
          disabled={disabled || timeline.clips.length <= 1}
          onClick={handleChoreographKenBurns}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <Camera className="size-3.5 text-accent" aria-hidden="true" />
          <span>교차 팬·줌 안무</span>
        </button>
        <button
          type="button"
          data-testid="story-movie-export-waapi-json-btn"
          disabled={disabled || timeline.clips.length === 0}
          onClick={handleExportWaapiJson}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <Download className="size-3.5 text-accent" aria-hidden="true" />
          <span>WAAPI 키프레임(.json)</span>
        </button>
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
          data-testid="story-movie-export-leitmotif-midi-btn"
          disabled={disabled || timeline.clips.length === 0}
          onClick={handleExportLeitmotifMidi}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <Music2 className="size-3.5 text-accent" aria-hidden="true" />
          <span>라이트모티프 스코어(.mid)</span>
        </button>
        <button
          type="button"
          data-testid="story-movie-apply-jcut-lcut-btn"
          disabled={disabled || timeline.clips.length <= 1}
          onClick={() => {
            if (disabled || timeline.clips.length <= 1) return;
            const bridged = applyJCutLCutBridgeToTimeline(timeline, storyDoc);
            onApplyTimeline(
              bridged.timeline,
              `장소·화자 전환에 J-Cut(${bridged.report.jCutCount}곳)·L-Cut(${bridged.report.lCutCount}곳) 오디오 브리지를 적용했어요.`,
            );
          }}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <Film className="size-3.5 text-accent" aria-hidden="true" />
          <span>J·L컷 오디오 브리지</span>
        </button>
        <button
          type="button"
          data-testid="story-movie-export-split-edit-json-btn"
          disabled={disabled || timeline.clips.length === 0}
          onClick={() => {
            if (disabled || timeline.clips.length === 0) return;
            triggerStoryTextDownload(
              `${safeBaseName}-jcut-lcut.split-edit.json`,
              exportMovieSplitEditScheduleJson(storyDoc.title, timeline, storyDoc),
              "application/json;charset=utf-8",
            );
          }}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <Download className="size-3.5 text-accent" aria-hidden="true" />
          <span>J·L컷 스케줄(.json)</span>
        </button>
        <button
          type="button"
          data-testid="story-movie-optimize-first3sec-loop-btn"
          disabled={disabled || timeline.clips.length <= 1}
          onClick={() => {
            if (disabled || timeline.clips.length <= 1) return;
            const optimized = optimizeShortsFirst3SecThumbStopAndLoop(timeline);
            onApplyTimeline(
              optimized.timeline,
              `첫 3초 ${optimized.afterReport.first3SecClipCount}컷 초동 타격과 무한 재생 루프 배율(편차 ${optimized.afterReport.loopSeamZoomGap})을 정합했어요.`,
            );
          }}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <Film className="size-3.5 text-accent" aria-hidden="true" />
          <span>첫 3초 훅·루프 정합</span>
        </button>
        <button
          type="button"
          data-testid="story-movie-export-first3sec-json-btn"
          disabled={disabled || timeline.clips.length === 0}
          onClick={() => {
            if (disabled || timeline.clips.length === 0) return;
            triggerStoryTextDownload(
              `${safeBaseName}-first3sec-loop.shorts-hook.json`,
              exportShortsFirst3SecLoopJson(storyDoc.title, timeline, storyDoc),
              "application/json;charset=utf-8",
            );
          }}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <Download className="size-3.5 text-accent" aria-hidden="true" />
          <span>초동 3초·루프(.json)</span>
        </button>
        <button
          type="button"
          data-testid="story-movie-apply-sakuga-cadence-btn"
          disabled={disabled || timeline.clips.length === 0}
          onClick={() => {
            if (disabled || timeline.clips.length === 0) return;
            const res = applySakugaHitStopCadenceToTimeline(timeline, storyDoc);
            onApplyTimeline(res.timeline, `고긴장 타격 ${res.updatedClipCount}컷에 45° 스타카토 셔터·24fps 히트스톱 호흡을 반영했어요.`);
          }}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <Film className="size-3.5 text-accent" aria-hidden="true" />
          <span>셔터·히트스톱 조율</span>
        </button>
        <button
          type="button"
          data-testid="story-movie-export-sakuga-json-btn"
          disabled={disabled || timeline.clips.length === 0}
          onClick={() => {
            if (disabled || timeline.clips.length === 0) return;
            triggerStoryTextDownload(`${safeBaseName}-shutter-sakuga.sakuga-timing.json`, exportShutterSakugaTimingJson(storyDoc.title, timeline, storyDoc), "application/json;charset=utf-8");
          }}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <Download className="size-3.5 text-accent" aria-hidden="true" />
          <span>셔터·히트스톱(.json)</span>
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
