/**
 * 24fps 실시간 조음 동화(Co-Articulation) 한국어 비젬(Viseme) 입모양 SVG 모니터 배지 ·
 * 조음 동화 립싱크 JSON · 2D 메쉬 리깅 8채널 페이셜 `.motion3.json` ·
 * 한국어 2-포먼트 가이드 보컬 WAV · MaxRects-BSSF 스프라이트 텍스처 아틀라스(`.json` + `.png`) 컨트롤.
 */
import { AudioWaveform, Captions, Compass, LayoutGrid, Mic, Smile, Volume2 } from "lucide-react";
import type { PlotrDocumentState } from "./story-beat-types";
import { compileBroadcastKaraokeWebVtt } from "./story-broadcast-cps-karaoke-vtt-master";
import { compileFacialRigMotion3Json } from "./story-facial-motion3-curve-exporter";
import {
  exportFoaAmbixSoundfieldRadarSvg,
  synthesizeFoaAmbixTimelineWav,
} from "./story-foa-ambix-spatial-audio-synthesizer";
import {
  exportFoleySpottingSheetTsv,
  extractFoleySpottingCues,
  synthesizeFoleyStemWavBytes,
} from "./story-foley-footstep-cloth-cue-synthesizer";
import {
  buildMovieRhubarbLipSyncJson,
  synthesizeKoreanFormantGuideWavBytes,
  type LiveMovieVisemeFrameState,
} from "./story-korean-formant-lipsync";
import { buildEpisodeSpriteTextureAtlas } from "./story-maxrects-sprite-atlas-exporter";
import { triggerStoryTextDownload } from "./story-motion-and-layered-export";
import { MAX_MOVIE_AUDIO_SECONDS, triggerStoryWavDownload } from "./story-movie-audio-wav";
import {
  analyzeMovieBreathGroupPacing,
  compileMovieAudioCueIndexSheet,
} from "./story-movie-breath-pause-cue-master";
import {
  analyzeMovieHaasStereoStage,
  exportHaasStereoStageJson,
  synthesizeHaasPrecedenceStereoWavBytes,
} from "./story-movie-haas-precedence-stereo-stage";
import {
  analyzeMovieSabineRoomAcoustics,
  exportSabineRoomAcousticsJson,
  synthesizeSabineRoomReverbWavBytes,
} from "./story-movie-room-impulse-reverb-convolver";
import type { StoryMovieTimelineState } from "./story-movie-timeline";

export interface StoryMovieVisemeMonitorProps {
  readonly viseme: LiveMovieVisemeFrameState;
}

const BTN =
  "plotr-btn-tactile inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40";

function triggerPngDownload(filename: string, dataUrl: string): void {
  if (typeof document === "undefined") return;
  try {
    const link = document.createElement("a");
    link.href = dataUrl;
    link.download = filename;
    link.click();
  } catch {
    // non-fatal in headless test environments
  }
}

export function StoryMovieVisemeMonitorBadge({ viseme }: StoryMovieVisemeMonitorProps) {
  const rx = Number((4 + viseme.lipSpreadRatio * 6.5).toFixed(2));
  const ry = Number((1 + viseme.jawOpenRatio * 5.8).toFixed(2));

  return (
    <span
      data-testid="story-movie-live-viseme-badge"
      data-viseme={viseme.koreanViseme}
      className="inline-flex items-center gap-1.5 rounded border border-line bg-panel px-2 py-0.5 text-xs text-fg tabular-nums"
    >
      <svg aria-hidden="true" viewBox="0 0 28 18" className="h-4 w-6 shrink-0">
        <ellipse
          cx={14}
          cy={9}
          rx={rx}
          ry={ry}
          fill={viseme.isSpeaking ? "var(--color-accent-soft)" : "none"}
          stroke="var(--color-accent)"
          strokeWidth={1.8}
        />
      </svg>
      <span>
        입모양 {viseme.koreanViseme}({viseme.rhubarbShape})
        {viseme.syllable ? ` · '${viseme.syllable}'` : ""}
      </span>
    </span>
  );
}

export function StoryMovieLipSyncExportButtons({
  projectTitle,
  timeline,
  document: storyDoc,
  totalSec,
  disabled = false,
  onStatus,
}: {
  readonly projectTitle: string;
  readonly timeline: StoryMovieTimelineState;
  readonly document?: PlotrDocumentState;
  readonly totalSec: number;
  readonly disabled?: boolean;
  readonly onStatus?: (messageKo: string) => void;
}) {
  const safeName = (projectTitle.trim() || "story-movie").replace(/[^가-힣A-Za-z0-9_-]+/gu, "-");
  const audioTooLong = totalSec > MAX_MOVIE_AUDIO_SECONDS;
  const breathReport = analyzeMovieBreathGroupPacing(timeline, storyDoc);
  const roomAcoustics = analyzeMovieSabineRoomAcoustics(timeline, storyDoc);
  const haasStage = analyzeMovieHaasStereoStage(timeline, storyDoc);

  const handleExportLipSyncJson = () => {
    if (disabled || timeline.clips.length === 0) return;
    const json = buildMovieRhubarbLipSyncJson(projectTitle, timeline, storyDoc);
    if (triggerStoryTextDownload(`${safeName}-lipsync-cues.json`, json, "application/json;charset=utf-8")) {
      onStatus?.("2D/3D 캐릭터 리깅 호환 24fps 한국어 조음 동화 립싱크(.json)를 내려받았어요.");
    }
  };

  const handleExportFacialMotion3 = () => {
    if (disabled || timeline.clips.length === 0) return;
    const motion3Json = compileFacialRigMotion3Json(projectTitle, timeline, storyDoc, {
      fps: 24,
    });
    if (
      triggerStoryTextDownload(
        `${safeName}-facial.motion3.json`,
        motion3Json,
        "application/json;charset=utf-8",
      )
    ) {
      onStatus?.(
        "2D 메쉬 리깅 호환 8채널 입모양·눈깜빡임·눈썹·고개 운율 모션(.motion3.json)을 내려받았어요.",
      );
    }
  };

  const handleExportBroadcastKaraokeVtt = () => {
    if (disabled || timeline.clips.length === 0) return;
    const compiled = compileBroadcastKaraokeWebVtt(projectTitle, timeline, storyDoc);
    if (
      triggerStoryTextDownload(
        `${safeName}-broadcast.karaoke.vtt`,
        compiled.karaokeVtt,
        "text/vtt;charset=utf-8",
      )
    ) {
      onStatus?.(
        `24fps 컷 가드밴드와 모라 어절 타임태그가 수록된 방송 자막(.karaoke.vtt, 최고 ${compiled.maxCharsPerSecond}CPS)을 내려받았어요.`,
      );
    }
  };

  const handleExportFormantGuideWav = () => {
    if (disabled || audioTooLong || timeline.clips.length === 0 || totalSec <= 0) return;
    const wavBytes = synthesizeKoreanFormantGuideWavBytes(timeline, 11_025, storyDoc);
    if (triggerStoryWavDownload(`${safeName}-korean-formant-guide.wav`, wavBytes)) {
      onStatus?.("한국어 대사 모음 포먼트(F1/F2) 가이드 보이스(.wav)를 내려받았어요.");
      return;
    }
    onStatus?.("포먼트 가이드 보이스(.wav)를 내려받지 못했어요.");
  };

  const handleExportFoaAmbixWav = () => {
    if (disabled || audioTooLong || timeline.clips.length === 0 || totalSec <= 0) return;
    const res = synthesizeFoaAmbixTimelineWav(timeline, storyDoc, 11_025);
    if (triggerStoryWavDownload(`${safeName}-foa-spatial.ambix.wav`, res.wavBytes)) {
      onStatus?.("1차 앰비소닉스 4채널(AmbiX ACN/SN3D W·Y·Z·X) 공간 음향(.ambix.wav)을 내려받았어요.");
      return;
    }
    onStatus?.("4채널 공간 음향(.ambix.wav)을 내려받지 못했어요.");
  };

  const handleExportFoaAmbixRadarSvg = () => {
    if (disabled || timeline.clips.length === 0) return;
    const res = synthesizeFoaAmbixTimelineWav(timeline, storyDoc, 8_000);
    const svg = exportFoaAmbixSoundfieldRadarSvg(projectTitle, res.clipCues);
    if (triggerStoryTextDownload(`${safeName}-foa-soundfield-radar.svg`, svg, "image/svg+xml;charset=utf-8")) {
      onStatus?.("360도 구면 조화 FOA AmbiX 공간 음장 레이더(.svg)를 내려받았어요.");
    }
  };

  const handleExportSpriteAtlas = () => {
    if (disabled || !storyDoc || storyDoc.cuts.length === 0) return;
    const pngName = `${safeName}-sprite-atlas.png`;
    const atlas = buildEpisodeSpriteTextureAtlas(storyDoc, { imageFileName: pngName });
    triggerPngDownload(pngName, atlas.atlasPngDataUrl);
    if (
      triggerStoryTextDownload(
        `${safeName}-sprite-atlas.json`,
        atlas.atlasJson,
        "application/json;charset=utf-8",
      )
    ) {
      onStatus?.(
        `MaxRects-BSSF ${atlas.atlasWidth}×${atlas.atlasHeight}px 스프라이트 아틀라스(충진율 ${Math.round(atlas.occupancyRatio * 100)}%)를 내려받았어요.`,
      );
    }
  };

  return (
    <>
      <button
        type="button"
        data-testid="story-movie-export-lipsync-json-btn"
        disabled={disabled || timeline.clips.length === 0}
        onClick={handleExportLipSyncJson}
        className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
      >
        <Mic className="size-3.5 text-accent" aria-hidden="true" />
        <span>립싱크(.json)</span>
      </button>
      <button
        type="button"
        data-testid="story-movie-export-facial-motion3-btn"
        disabled={disabled || timeline.clips.length === 0}
        onClick={handleExportFacialMotion3}
        className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
      >
        <Smile className="size-3.5 text-accent" aria-hidden="true" />
        <span>2D 페이셜 모션(.motion3.json)</span>
      </button>
      <button
        type="button"
        data-testid="story-movie-export-karaoke-vtt-btn"
        disabled={disabled || timeline.clips.length === 0}
        onClick={handleExportBroadcastKaraokeVtt}
        className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
      >
        <Captions className="size-3.5 text-accent" aria-hidden="true" />
        <span>방송 카라오케(.karaoke.vtt)</span>
      </button>
      <button
        type="button"
        data-testid="story-movie-export-formant-wav-btn"
        disabled={disabled || audioTooLong || timeline.clips.length === 0 || totalSec <= 0}
        onClick={handleExportFormantGuideWav}
        className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
      >
        <AudioWaveform className="size-3.5 text-accent" aria-hidden="true" />
        <span>포먼트 보이스(.wav)</span>
      </button>
      <button
        type="button"
        data-testid="story-movie-export-ambix-wav-btn"
        disabled={disabled || audioTooLong || timeline.clips.length === 0 || totalSec <= 0}
        onClick={handleExportFoaAmbixWav}
        className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
      >
        <Volume2 className="size-3.5 text-accent" aria-hidden="true" />
        <span>공간음향 FOA(.ambix.wav)</span>
      </button>
      <button
        type="button"
        data-testid="story-movie-export-ambix-radar-svg-btn"
        disabled={disabled || timeline.clips.length === 0}
        onClick={handleExportFoaAmbixRadarSvg}
        className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
      >
        <Compass className="size-3.5 text-accent" aria-hidden="true" />
        <span>음장 레이더(.svg)</span>
      </button>
      <span
        data-testid="story-movie-breath-pacing-badge"
        className={`inline-flex min-h-11 items-center rounded-lg border px-2.5 text-xs font-semibold tabular-nums ${
          breathReport.breathlessClipIds.length > 0
            ? "border-warn/45 bg-warn/10 text-warn"
            : "border-good/45 bg-good/10 text-good"
        }`}
      >
        {breathReport.summaryKo}
      </span>
      <button
        type="button"
        data-testid="story-movie-export-dubbing-cue-btn"
        disabled={disabled || timeline.clips.length === 0}
        onClick={() => {
          if (disabled || timeline.clips.length === 0) return;
          const cue = compileMovieAudioCueIndexSheet(projectTitle, timeline, {
            audioFileName: `${safeName}-master.wav`,
            ...(storyDoc ? { document: storyDoc } : {}),
          });
          if (triggerStoryTextDownload(`${safeName}-dubbing-index.cue`, cue, "text/plain;charset=utf-8")) {
            onStatus?.("75fps 성우 더빙 호흡 트랙 큐시트(.cue)를 내려받았어요.");
          }
        }}
        className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
      >
        <Mic className="size-3.5 text-accent" aria-hidden="true" />
        <span>75fps 더빙 큐(.cue)</span>
      </button>
      <button
        type="button"
        data-testid="story-movie-export-foley-wav-btn"
        disabled={disabled || audioTooLong || timeline.clips.length === 0 || totalSec <= 0}
        onClick={() => {
          if (disabled || audioTooLong || timeline.clips.length === 0 || totalSec <= 0) return;
          const foley = synthesizeFoleyStemWavBytes(timeline, storyDoc, 11_025);
          if (triggerStoryWavDownload(`${safeName}-foley-stem.foley.wav`, foley.wavBytes)) {
            onStatus?.(`지문 기반 물리 폴리 스템(.foley.wav · ${foley.cues.length}큐)을 내려받았어요.`);
          }
        }}
        className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
      >
        <Volume2 className="size-3.5 text-accent" aria-hidden="true" />
        <span>폴리 스템(.foley.wav)</span>
      </button>
      <button
        type="button"
        data-testid="story-movie-export-foley-tsv-btn"
        disabled={disabled || timeline.clips.length === 0}
        onClick={() => {
          if (disabled || timeline.clips.length === 0) return;
          const cues = extractFoleySpottingCues(timeline, storyDoc);
          if (triggerStoryTextDownload(`${safeName}-foley-spotting.foley.tsv`, exportFoleySpottingSheetTsv(cues), "text/tab-separated-values;charset=utf-8")) {
            onStatus?.("타임코드 폴리 효과음 스포팅 시트(.foley.tsv)를 내려받았어요.");
          }
        }}
        className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
      >
        <Captions className="size-3.5 text-accent" aria-hidden="true" />
        <span>폴리 스포팅(.tsv)</span>
      </button>
      <span
        data-testid="story-movie-sabine-rt60-badge"
        className="inline-flex min-h-11 items-center rounded-lg border border-line bg-panel px-2.5 text-xs font-semibold text-fg-2 tabular-nums"
      >
        {roomAcoustics.summaryKo}
      </span>
      <button
        type="button"
        data-testid="story-movie-export-sabine-reverb-wav-btn"
        disabled={disabled || audioTooLong || timeline.clips.length === 0 || totalSec <= 0}
        onClick={() => {
          if (disabled || audioTooLong || timeline.clips.length === 0 || totalSec <= 0) return;
          const reverb = synthesizeSabineRoomReverbWavBytes(timeline, storyDoc, 11_025);
          if (triggerStoryWavDownload(`${safeName}-sabine-room.reverb.wav`, reverb.wavBytes)) {
            onStatus?.(`장소 체적 기반 공간 잔향 스템(.reverb.wav · 평균 RT60 ${reverb.report.meanRt60Sec}s)을 내려받았어요.`);
          }
        }}
        className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
      >
        <Volume2 className="size-3.5 text-accent" aria-hidden="true" />
        <span>공간 잔향(.reverb.wav)</span>
      </button>
      <button
        type="button"
        data-testid="story-movie-export-sabine-acoustics-json-btn"
        disabled={disabled || timeline.clips.length === 0}
        onClick={() => {
          if (disabled || timeline.clips.length === 0) return;
          if (triggerStoryTextDownload(`${safeName}-sabine-room.acoustics.json`, exportSabineRoomAcousticsJson(projectTitle, timeline, storyDoc), "application/json;charset=utf-8")) {
            onStatus?.("장소별 Sabine RT60 공간 잔향 명세표(.acoustics.json)를 내려받았어요.");
          }
        }}
        className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
      >
        <Compass className="size-3.5 text-accent" aria-hidden="true" />
        <span>공간 잔향표(.json)</span>
      </button>
      <span
        data-testid="story-movie-haas-stage-badge"
        className="inline-flex min-h-11 items-center rounded-lg border border-line bg-panel px-2.5 text-xs font-semibold text-fg-2 tabular-nums"
      >
        {haasStage.summaryKo}
      </span>
      <button
        type="button"
        data-testid="story-movie-export-haas-stereo-wav-btn"
        disabled={disabled || audioTooLong || timeline.clips.length === 0 || totalSec <= 0}
        onClick={() => {
          if (disabled || audioTooLong || timeline.clips.length === 0 || totalSec <= 0) return;
          const haas = synthesizeHaasPrecedenceStereoWavBytes(timeline, storyDoc, 11_025);
          if (triggerStoryWavDownload(`${safeName}-haas-precedence.haas.wav`, haas.wavBytes)) {
            onStatus?.(`바이노럴 하스 선행음 2채널 스테레오(.haas.wav · 최대 ${haas.report.maxHaasDelayMs}ms)를 내려받았어요.`);
          }
        }}
        className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
      >
        <Volume2 className="size-3.5 text-accent" aria-hidden="true" />
        <span>하스 입체음(.haas.wav)</span>
      </button>
      <button
        type="button"
        data-testid="story-movie-export-haas-stage-json-btn"
        disabled={disabled || timeline.clips.length === 0}
        onClick={() => {
          if (disabled || timeline.clips.length === 0) return;
          if (triggerStoryTextDownload(`${safeName}-haas-stage.haas-stage.json`, exportHaasStereoStageJson(projectTitle, timeline, storyDoc), "application/json;charset=utf-8")) {
            onStatus?.("하스 선행음·두부 차폐 정위 명세표(.haas-stage.json)를 내려받았어요.");
          }
        }}
        className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
      >
        <Compass className="size-3.5 text-accent" aria-hidden="true" />
        <span>하스 정위표(.json)</span>
      </button>
      {storyDoc ? (
        <button
          type="button"
          data-testid="story-movie-export-sprite-atlas-btn"
          disabled={disabled || storyDoc.cuts.length === 0}
          onClick={handleExportSpriteAtlas}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <LayoutGrid className="size-3.5 text-accent" aria-hidden="true" />
          <span>텍스처 아틀라스(.json+.png)</span>
        </button>
      ) : null}
    </>
  );
}
