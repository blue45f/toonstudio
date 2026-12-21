/**
 * 다중 컷 무비 · 애니매틱 타임라인 편집기
 * (실시간 애니매틱 모니터 · 4초/8초 일괄 길이 · 자르기/붙이기 · 속도·역방향·페이드 · 전역 자막 · 효과음 WAV · SRT/패키지 출력).
 */
import { ArrowDown, ArrowUp, ChevronDown, Clapperboard, Download, FileCode2, FileSpreadsheet, Film, LayoutGrid, Merge, Plus, Scissors, SlidersHorizontal, Subtitles, Trash2, Volume2 } from "lucide-react";
import { useMemo, useState } from "react";
import { hasSpeechSynthesisSupport } from "./story-browser-speech";
import { triggerStoryTextDownload } from "./story-motion-and-layered-export";
import type { PlotrDocumentState } from "./story-beat-types";
import { StoryMovieBpmSyncBar } from "./StoryMovieBpmSyncBar";
import { StoryMovieLiveStage } from "./StoryMovieLiveStage";
import {
  buildMovieTimelineCmx3600Edl,
  buildMovieTimelineFcpxml,
} from "./story-nle-fcpxml-edl-exporter";
import {
  buildAnimationExposureSheet24Fps,
  formatExposureSheetTableText,
  renderStoryboardContactSheetPng,
  type RenderedContactSheetPng,
} from "./story-xsheet-and-contact-sheet";
import {
  MOVIE_CAMERA_MOTION_LABELS,
  MOVIE_SFX_PRESET_LABELS,
  addGlobalMovieSubtitle,
  buildMovieTimelineFromDocument,
  buildMovieTimelineSrt,
  effectiveClipDurationSec,
  mergeMovieClipWithNext,
  moveMovieClip,
  removeGlobalMovieSubtitle,
  serializeMovieTimelinePackageJson,
  splitMovieClipAtMidpoint,
  totalMovieTimelineDurationSec,
  updateMovieClip,
  type MovieCameraMotionId,
  type MovieSfxPresetId,
  type StoryMovieTimelineState,
} from "./story-movie-timeline";

export interface StoryMovieTimelinePanelProps {
  readonly document: PlotrDocumentState;
  readonly disabled?: boolean;
}

const BTN =
  "plotr-btn-tactile inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40";

export function StoryMovieTimelinePanel({
  document,
  disabled = false,
}: StoryMovieTimelinePanelProps) {
  const cutSignature = useMemo(
    () => document.cuts.map((c) => `${c.id}:${Boolean(c.generatedImage)}`).join("|"),
    [document.cuts],
  );
  const [customTimeline, setCustomTimeline] = useState<{
    readonly sig: string;
    readonly state: StoryMovieTimelineState;
  } | null>(null);

  const timeline = useMemo(
    () =>
      customTimeline?.sig === cutSignature
        ? customTimeline.state
        : buildMovieTimelineFromDocument(document, 4),
    [customTimeline, cutSignature, document],
  );

  const setTimeline = (updater: (prev: StoryMovieTimelineState) => StoryMovieTimelineState) => {
    setCustomTimeline((prev) => {
      const base = prev?.sig === cutSignature ? prev.state : buildMovieTimelineFromDocument(document, 4);
      return { sig: cutSignature, state: updater(base) };
    });
  };

  const [globalStart, setGlobalStart] = useState("0");
  const [globalEnd, setGlobalEnd] = useState("6");
  const [globalText, setGlobalText] = useState("");
  const [statusKo, setStatusKo] = useState<string | null>(null);
  const [contactSheet, setContactSheet] = useState<RenderedContactSheetPng | null>(null);

  const totalSec = useMemo(() => totalMovieTimelineDurationSec(timeline), [timeline]);
  const readyImageClips = timeline.clips.filter((c) => Boolean(c.imageDataUrl)).length;
  const canSpeak = hasSpeechSynthesisSupport();
  const safeBaseName = (document.title.trim() || "story-movie").replace(/[^가-힣A-Za-z0-9_-]+/gu, "-");

  const handleBatchDuration = (sec: 4 | 8) => {
    setTimeline((prev) => ({
      ...prev,
      clips: prev.clips.map((c) => ({ ...c, durationSec: sec })),
    }));
    setStatusKo(`모든 클립 기본 재생 길이를 ${sec}초로 맞췄어요.`);
  };

  const handleAddGlobalSub = () => {
    if (!globalText.trim()) return;
    setTimeline((prev) =>
      addGlobalMovieSubtitle(prev, {
        startSec: Number(globalStart) || 0,
        endSec: Number(globalEnd) || 4,
        textKo: globalText,
      }),
    );
    setGlobalText("");
    setStatusKo("여러 컷에 걸쳐 이어지는 전역 자막을 타임라인에 얹었어요.");
  };

  const handleExportSrt = () => {
    triggerStoryTextDownload(`${safeBaseName}.srt`, buildMovieTimelineSrt(timeline));
    setStatusKo("컷 자막과 전역 자막을 합친 .srt 자막 파일을 내려받았어요.");
  };

  const handleExportTimelineBundle = () => {
    triggerStoryTextDownload(`${safeBaseName}-movie-timeline.json`, serializeMovieTimelinePackageJson(document.title, timeline));
    setStatusKo(`총 ${totalSec}초 분량 무비 타임라인·오디오·자막 패키지를 내려받았어요.`);
  };

  const handleExportXSheet = () => {
    const sheet = buildAnimationExposureSheet24Fps(document.title, timeline);
    triggerStoryTextDownload(`${safeBaseName}-24fps-xsheet.txt`, formatExposureSheetTableText(sheet), "text/plain;charset=utf-8");
    setStatusKo(`총 ${sheet.totalFrames}프레임(24fps) 한글 립싱크 타임시트(X-Sheet)를 내려받았어요.`);
  };

  const handleExportFcpxml = () => {
    triggerStoryTextDownload(`${safeBaseName}-24fps.fcpxml`, buildMovieTimelineFcpxml(document.title, timeline), "application/xml;charset=utf-8");
    setStatusKo("Final Cut Pro · DaVinci Resolve 호환 FCPXML v1.10 타임라인을 내려받았어요.");
  };

  const handleExportEdl = () => {
    triggerStoryTextDownload(`${safeBaseName}-cmx3600.edl`, buildMovieTimelineCmx3600Edl(document.title, timeline), "text/plain;charset=utf-8");
    setStatusKo("Premiere · DaVinci · Avid 호환 SMPTE 24fps CMX 3600 EDL을 내려받았어요.");
  };

  const handleRenderContactSheet = () => {
    const rendered = renderStoryboardContactSheetPng(document, { columns: 2 });
    setContactSheet(rendered);
    setStatusKo(`${rendered.cutCount}컷 스토리보드 콘택트 시트(${rendered.widthPx}×${rendered.heightPx}px)를 렌더링했어요.`);
  };

  const handleVoiceRehearsal = () => {
    const lines = [
      ...timeline.clips.map((c) => c.cutSubtitleKo).filter(Boolean),
      ...timeline.globalSubtitles.map((g) => g.textKo),
    ].join(". ");
    if (!lines.trim()) {
      setStatusKo("읽어 줄 대사나 전역 자막을 먼저 입력해 주세요.");
      return;
    }
    if (!hasSpeechSynthesisSupport()) {
      setStatusKo("이 브라우저에서는 음성 읽기를 지원하지 않아요.");
      return;
    }
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(lines);
    utter.lang = "ko-KR";
    window.speechSynthesis.speak(utter);
    setStatusKo("타임라인 대사와 자막 음성 리허설을 시작했어요.");
  };

  if (document.cuts.length === 0) return null;

  return (
    <section
      aria-label="컷 무비 타임라인 편집기"
      data-testid="story-movie-timeline-panel"
      className="space-y-3 rounded-xl border border-line bg-panel p-3.5 text-xs [word-break:keep-all]"
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="inline-flex items-center gap-1.5 text-sm font-bold text-fg">
            <Film className="size-4 text-accent" aria-hidden="true" />
            <span>무비 타임라인 · 사운드 믹스</span>
          </h3>
          <p className="mt-0.5 text-fg-2 tabular-nums">
            클립 {timeline.clips.length}개(작화 {readyImageClips}개) · 총 {totalSec}초 · {timeline.aspectRatio}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <select
            aria-label="무비 화면 비율"
            disabled={disabled}
            value={timeline.aspectRatio}
            onChange={(e) =>
              setTimeline((prev) => ({
                ...prev,
                aspectRatio: e.target.value as "16:9" | "9:16" | "1:1",
              }))
            }
            className="min-h-11 rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg"
          >
            <option value="16:9">16:9 가로</option>
            <option value="9:16">9:16 쇼츠</option>
            <option value="1:1">1:1 정사각</option>
          </select>
          {([4, 8] as const).map((sec) => (
            <button key={sec} type="button" disabled={disabled} onClick={() => handleBatchDuration(sec)} className={`${BTN} border-line bg-card text-fg hover:bg-raised`}>전체 {sec}초</button>
          ))}
          <button
            type="button"
            disabled={disabled || !canSpeak}
            title={!canSpeak ? "브라우저 음성 합성을 지원하지 않아요" : undefined}
            onClick={handleVoiceRehearsal}
            className={`${BTN} border-line bg-card text-fg hover:bg-raised`}
          >
            <Volume2 className="size-3.5 text-accent" aria-hidden="true" />
            <span>음성 리허설</span>
          </button>
        </div>
      </header>

      <StoryMovieLiveStage
        projectTitle={document.title}
        timeline={timeline}
        document={document}
        disabled={disabled}
        onStatus={setStatusKo}
      />

      <StoryMovieBpmSyncBar
        document={document}
        timeline={timeline}
        safeBaseName={safeBaseName}
        disabled={disabled}
        onApplyTimeline={(nextTl, msg) => {
          setTimeline(() => nextTl);
          setStatusKo(msg);
        }}
      />

      {/* 비례 길이 시각 타임라인 트랙 */}
      <div className="flex items-center gap-1 rounded-xl bg-card p-2" aria-hidden="true">
        {timeline.clips.map((clip, index) => {
          const sec = effectiveClipDurationSec(clip);
          return (
            <div
              key={clip.id}
              style={{ flexGrow: Math.max(1, Math.round(sec * 10)) }}
              className="flex min-w-0 items-center justify-between gap-1 rounded-md bg-accent-soft px-2 py-1 text-xs font-semibold tabular-nums text-accent"
            >
              <span className="truncate">#{index + 1}</span>
              <span className="shrink-0">{sec}s</span>
            </div>
          );
        })}
      </div>

      <ol aria-label="무비 타임라인 클립 목록" data-testid="story-movie-clip-list" className="grid gap-2">
        {timeline.clips.map((clip, idx) => (
          <li
            key={clip.id}
            data-testid={`story-movie-clip-${clip.id}`}
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-card p-2.5"
          >
            <div className="flex min-w-0 items-center gap-2">
              {clip.imageDataUrl ? (
                <img
                  src={clip.imageDataUrl}
                  alt={`${clip.labelKo} 클립 썸네일`}
                  className="size-10 shrink-0 rounded-lg border border-line object-cover"
                />
              ) : null}
              <div className="min-w-0">
                <p className="truncate font-bold text-fg tabular-nums">
                  {clip.labelKo} · {effectiveClipDurationSec(clip)}초
                </p>
                {clip.cutSubtitleKo ? <p className="truncate text-fg-2">{clip.cutSubtitleKo}</p> : null}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <select
                aria-label={`${clip.labelKo} 길이`}
                disabled={disabled}
                value={String(clip.durationSec)}
                onChange={(e) => setTimeline((prev) => updateMovieClip(prev, clip.id, { durationSec: Number(e.target.value) }))}
                className="min-h-11 rounded-lg border border-line bg-panel px-2 text-xs tabular-nums text-fg"
              >
                {[2, 4, 6, 8].map((sec) => <option key={sec} value={sec}>{sec}초</option>)}
              </select>

              <select
                aria-label={`${clip.labelKo} 카메라 움직임`}
                disabled={disabled}
                value={clip.cameraMotion}
                onChange={(e) => setTimeline((prev) => updateMovieClip(prev, clip.id, { cameraMotion: e.target.value as MovieCameraMotionId }))}
                className="min-h-11 rounded-lg border border-line bg-panel px-2 text-xs text-fg"
              >
                {(Object.keys(MOVIE_CAMERA_MOTION_LABELS) as MovieCameraMotionId[]).map((m) => (
                  <option key={m} value={m}>{MOVIE_CAMERA_MOTION_LABELS[m]}</option>
                ))}
              </select>

              <select
                aria-label={`${clip.labelKo} 배경 효과음`}
                disabled={disabled}
                value={clip.sfxPresetId}
                onChange={(e) => setTimeline((prev) => updateMovieClip(prev, clip.id, { sfxPresetId: e.target.value as MovieSfxPresetId }))}
                className="min-h-11 rounded-lg border border-line bg-panel px-2 text-xs text-fg"
              >
                {(Object.keys(MOVIE_SFX_PRESET_LABELS) as MovieSfxPresetId[]).map((s) => (
                  <option key={s} value={s}>{MOVIE_SFX_PRESET_LABELS[s]}</option>
                ))}
              </select>

              <details className="rounded-lg border border-line bg-panel">
                <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1 px-2.5 text-xs font-semibold text-fg-2 hover:text-fg">
                  <SlidersHorizontal className="size-3.5 text-accent" aria-hidden="true" />
                  <span>편집</span>
                </summary>
                <div className="flex flex-wrap items-center gap-1.5 border-t border-line p-2">
                  <select
                    aria-label={`${clip.labelKo} 재생 속도`}
                    disabled={disabled}
                    value={String(clip.speed)}
                    onChange={(e) => setTimeline((prev) => updateMovieClip(prev, clip.id, { speed: Number(e.target.value) }))}
                    className="min-h-11 rounded-lg border border-line bg-card px-2 text-xs tabular-nums text-fg"
                  >
                    <option value="0.5">0.5x 느리게</option>
                    <option value="1">1.0x 기본</option>
                    <option value="1.5">1.5x 빠르게</option>
                    <option value="2">2.0x 배속</option>
                  </select>
                  <button type="button" aria-pressed={clip.reversed} disabled={disabled} onClick={() => setTimeline((prev) => updateMovieClip(prev, clip.id, { reversed: !clip.reversed }))} className={`${BTN} ${clip.reversed ? "border-accent bg-accent-soft text-accent" : "border-line bg-card text-fg-2"}`}>역방향</button>
                  <button type="button" aria-pressed={clip.fadeIn || clip.fadeOut} disabled={disabled} onClick={() => setTimeline((prev) => updateMovieClip(prev, clip.id, { fadeIn: !clip.fadeIn, fadeOut: !clip.fadeOut }))} className={`${BTN} ${clip.fadeIn || clip.fadeOut ? "border-accent bg-accent-soft text-accent" : "border-line bg-card text-fg-2"}`}>페이드</button>
                  <button type="button" disabled={disabled || clip.durationSec < 1.5} data-testid={`story-movie-split-${clip.id}`} onClick={() => setTimeline((prev) => splitMovieClipAtMidpoint(prev, clip.id))} className={`${BTN} border-line bg-card text-fg hover:bg-raised`}><Scissors className="size-3.5" aria-hidden="true" /><span>자르기</span></button>
                  <button type="button" disabled={disabled || idx >= timeline.clips.length - 1} data-testid={`story-movie-merge-${clip.id}`} onClick={() => setTimeline((prev) => mergeMovieClipWithNext(prev, clip.id))} className={`${BTN} border-line bg-card text-fg hover:bg-raised`}><Merge className="size-3.5" aria-hidden="true" /><span>붙이기</span></button>
                  <button type="button" aria-label={`${clip.labelKo} 앞으로 이동`} disabled={disabled || idx === 0} onClick={() => setTimeline((prev) => moveMovieClip(prev, clip.id, -1))} className={`${BTN} min-w-11 border-line bg-card text-fg-2`}><ArrowUp className="size-3.5" aria-hidden="true" /></button>
                  <button type="button" aria-label={`${clip.labelKo} 뒤로 이동`} disabled={disabled || idx >= timeline.clips.length - 1} onClick={() => setTimeline((prev) => moveMovieClip(prev, clip.id, 1))} className={`${BTN} min-w-11 border-line bg-card text-fg-2`}><ArrowDown className="size-3.5" aria-hidden="true" /></button>
                </div>
              </details>
            </div>
          </li>
        ))}
      </ol>

      <details className="rounded-xl border border-line bg-card p-3">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 font-bold text-fg">
          <span className="inline-flex items-center gap-1.5">
            <Subtitles className="size-3.5 text-accent" aria-hidden="true" />
            <span>전역 자막 · 내레이션 ({timeline.globalSubtitles.length}건)</span>
          </span>
          <ChevronDown className="size-3.5 text-fg-3" aria-hidden="true" />
        </summary>
        <div className="mt-2.5 space-y-2 border-t border-line pt-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <input type="number" min={0} step={0.5} aria-label="전역 자막 시작 초" value={globalStart} onChange={(e) => setGlobalStart(e.target.value)} className="min-h-11 w-20 rounded-lg border border-line bg-panel px-2 text-xs tabular-nums text-fg" />
            <span className="text-fg-3">~</span>
            <input type="number" min={0.5} step={0.5} aria-label="전역 자막 종료 초" value={globalEnd} onChange={(e) => setGlobalEnd(e.target.value)} className="min-h-11 w-20 rounded-lg border border-line bg-panel px-2 text-xs tabular-nums text-fg" />
            <input
              type="text"
              data-testid="story-movie-global-sub-input"
              value={globalText}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === "Enter" && globalText.trim()) {
                  e.preventDefault();
                  handleAddGlobalSub();
                }
              }}
              onChange={(e) => setGlobalText(e.target.value)}
              placeholder="예: 그날 밤, 두 사람의 시계는 서로 다른 방향으로 돌기 시작했다"
              aria-label="전역 자막 문구"
              className="min-h-11 min-w-[12rem] flex-1 rounded-lg border border-line bg-panel px-2.5 text-xs text-fg"
            />
            <button type="button" data-testid="story-movie-add-global-sub-btn" disabled={disabled || !globalText.trim()} onClick={handleAddGlobalSub} className={`${BTN} border-accent bg-accent text-on-accent`}>
              <Plus className="size-3.5" aria-hidden="true" />
              <span>자막 추가</span>
            </button>
          </div>

          {timeline.globalSubtitles.length > 0 ? (
            <ul className="space-y-1">
              {timeline.globalSubtitles.map((gsub) => (
                <li key={gsub.id} className="flex items-center justify-between gap-2 rounded-lg border border-line bg-panel px-2.5 py-1.5">
                  <span className="tabular-nums text-fg">
                    <strong>{gsub.startSec}s–{gsub.endSec}s</strong> · {gsub.textKo}
                  </span>
                  <button type="button" aria-label={`${gsub.textKo} 전역 자막 삭제`} onClick={() => setTimeline((prev) => removeGlobalMovieSubtitle(prev, gsub.id))} className="min-h-11 rounded-md px-2 text-fg-2 hover:text-fg">
                    <Trash2 className="size-3.5" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      </details>

      {contactSheet ? (
        <figure data-testid="story-movie-contact-sheet-preview" className="space-y-1.5 rounded-xl border border-line bg-card p-2.5">
          <figcaption className="flex items-center justify-between text-xs font-semibold text-fg tabular-nums">
            <span>스토리보드 콘택트 시트 ({contactSheet.widthPx}×{contactSheet.heightPx}px · {contactSheet.cutCount}컷)</span>
            <a href={contactSheet.dataUrl} download="storyboard-contact-sheet.png" className="inline-flex min-h-11 items-center px-2 text-accent hover:underline">PNG 저장</a>
          </figcaption>
          <img src={contactSheet.dataUrl} alt="멀티컷 스토리보드 콘택트 시트 미리보기" className="max-h-56 w-full rounded border border-line object-contain" />
        </figure>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" data-testid="story-movie-export-bundle-btn" disabled={disabled} onClick={handleExportTimelineBundle} className={`${BTN} border-accent bg-accent text-on-accent`}>
            <Film className="size-3.5" aria-hidden="true" />
            <span>무비 타임라인 패키지</span>
          </button>
          <button type="button" data-testid="story-movie-export-srt-btn" disabled={disabled} onClick={handleExportSrt} className={`${BTN} border-line bg-card text-fg hover:bg-raised`}>
            <Download className="size-3.5 text-accent" aria-hidden="true" />
            <span>자막(.srt)</span>
          </button>

          <details className="rounded-lg border border-line bg-card">
            <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 px-3 text-xs font-semibold text-fg-2 hover:text-fg">
              <Clapperboard className="size-3.5 text-accent" aria-hidden="true" />
              <span>전문 편집기 포맷 (FCPXML · EDL · X-Sheet)</span>
              <ChevronDown className="size-3.5" aria-hidden="true" />
            </summary>
            <div className="flex flex-wrap items-center gap-1.5 border-t border-line p-2">
              <button type="button" data-testid="story-movie-export-xsheet-btn" disabled={disabled} onClick={handleExportXSheet} className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}>
                <FileSpreadsheet className="size-3.5 text-accent" aria-hidden="true" />
                <span>24fps X-Sheet</span>
              </button>
              <button type="button" data-testid="story-movie-render-contact-sheet-btn" disabled={disabled} onClick={handleRenderContactSheet} className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}>
                <LayoutGrid className="size-3.5 text-accent" aria-hidden="true" />
                <span>콘택트 시트(.png)</span>
              </button>
              <button type="button" data-testid="story-movie-export-fcpxml-btn" disabled={disabled} onClick={handleExportFcpxml} className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}>
                <FileCode2 className="size-3.5 text-accent" aria-hidden="true" />
                <span>FCPXML(.fcpxml)</span>
              </button>
              <button type="button" data-testid="story-movie-export-edl-btn" disabled={disabled} onClick={handleExportEdl} className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}>
                <Clapperboard className="size-3.5 text-accent" aria-hidden="true" />
                <span>CMX3600(.edl)</span>
              </button>
            </div>
          </details>
        </div>
        {statusKo ? <p role="status" className="text-fg-2">{statusKo}</p> : null}
      </div>
    </section>
  );
}
