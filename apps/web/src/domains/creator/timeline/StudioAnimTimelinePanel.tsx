/**
 * StudioAnimTimelinePanel — 페이지 하나의 다중 레이어 애니메이션 타임라인을 편집하는
 * 자체완결 플로팅 패널(StudioFrameAnimationPanel/StudioHistoryPanel과 같은 층위). 문서
 * 데이터(AnimationTimelineDoc)와 트랙 편집 자체는 전부 studio-anim-tracks(순수)가 소유하고,
 * 이 패널은 그 함수들을 호출해 새 문서를 만들어 상위(StudioPage)로 올려보내기만 한다 —
 * 로컬 상태는 전혀 없다(재생 미리보기조차 상위가 playing/playhead로 소유·전달).
 * 실제 캔버스 합성/래스터화 캡처는 StudioPage 몫이라 이 패널은 그리드/설정 UI만 그린다.
 */
import { ChevronLeft, ChevronRight, Download, FileText, GanttChartSquare, Ghost, Pause, Play, Plus, Printer, Trash2, X } from "lucide-react";
import { useEffect } from "react";

import { StudioAnimClipExposure } from "../animation/StudioAnimClipExposure";
import { StudioAnimProToolsDrawer } from "../animation/StudioAnimProToolsDrawer";
import { StudioTimelineTrackCopyBar } from "../canvas/StudioTimelineTrackCopyBar";
import { StudioToolHintTarget } from "../inspector/StudioToolHint";
import { frozenStatus5Text } from "../status-i18n/studio-viewport-chrome-status-i18n";
import { PANEL_LABEL_ROW, StudioSliderRow, StudioToggleChip } from "../studio-panel-ui";
import { confirmStudioDestructiveAction } from "../workspace/destructive-action-preview";
import { destructiveCommandText, studioRemoveTimelineTrackRequest } from "../workspace/destructive-command-catalog";

import { StudioAnimTimelineGrid } from "./StudioAnimTimelineGrid";
import {
  createTimelineClipId,
  downloadTimesheetFile,
  type StudioAnimTimelineRow,
} from "./anim-timeline-helpers";
import {
  deriveStudioAnimTimesheet,
  formatTimesheetFrameRange,
  formatTimesheetSeconds,
  renderStudioAnimTimesheetPrintHtml,
  renderStudioAnimTimesheetSvg,
  renderStudioAnimTimesheetText,
  type StudioAnimTimesheet,
} from "./anim-timesheet";
import {
  MAX_CLIP_NAME_LENGTH,
  MAX_TIMELINE_CLIPS,
  MAX_TIMELINE_FRAME_COUNT,
  MIN_TIMELINE_FRAME_COUNT,
  canAddKeyframe,
  hasTrack,
  isStudioAnimEase,
  onionSkinLayersForTrack,
  renameTimelineClip,
  setActiveTimelineClip,
  setDocFps,
  setFrameCount,
  setKeyframeEase,
  setTimelineClip,
  trackKeyframeIndexOf,
  type AnimationTimelineDoc,
  type StudioAnimEase,
} from "./anim-tracks";
import { MAX_FRAME_FPS, MIN_FRAME_FPS, type OnionSkinSettings } from "./frame-animation";

import type { ReactElement } from "react";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { cn } from "@/shared/lib/utils";

export type { StudioAnimTimelineRow };

const EASE_OPTIONS: ReadonlyArray<{ readonly value: StudioAnimEase; readonly label: string }> = [
  { value: "linear", label: "선형" },
  { value: "ease-in", label: "가속 (ease-in)" },
  { value: "ease-out", label: "감속 (ease-out)" },
  { value: "ease-in-out", label: "가감속 (ease-in-out)" },
];

function printTimesheet(sheet: StudioAnimTimesheet): void {
  const html = renderStudioAnimTimesheetPrintHtml(sheet);
  const printWindow = typeof window !== "undefined" ? window.open("", "_blank") : null;
  if (!printWindow) {
    // 팝업이 막히면 인쇄용 HTML 파일로라도 내려받아 브라우저에서 열어 인쇄할 수 있게 한다.
    downloadTimesheetFile("timesheet.html", html, "text/html;charset=utf-8");
    return;
  }
  try {
    const parsed = new DOMParser().parseFromString(html, "text/html");
    const targetDoc = printWindow.document;
    if (!parsed.documentElement || !targetDoc.documentElement) {
      throw new Error("타임시트 인쇄 문서를 구성하지 못했어요.");
    }
    targetDoc.replaceChild(targetDoc.importNode(parsed.documentElement, true), targetDoc.documentElement);
  } catch {
    downloadTimesheetFile("timesheet.html", html, "text/html;charset=utf-8");
    return;
  }
  printWindow.focus();
  printWindow.print();
}

export interface StudioAnimTimelinePanelProps {
  doc: AnimationTimelineDoc; // 이미 normalizeAnimationTimelineDoc 적용된 값
  rows: StudioAnimTimelineRow[]; // FRONT 먼저(레이어 패널과 동일 순서) — elements.slice().reverse() 기반
  playhead: number; // 0..doc.frameCount-1
  playing: boolean;
  focusedTrackId: string | null;
  onionSkin: OnionSkinSettings;
  onClose: () => void;
  onDocChange: (next: AnimationTimelineDoc) => void; // fps/frameCount — undo 1스텝
  onScrub: (frameIndex: number) => void; // 재생헤드 이동(칼럼 클릭/드래그)
  onTogglePlay: () => void;
  onFocusTrack: (trackId: string | null) => void;
  onAddKeyframe: (trackId: string) => void; // 캡처는 상위(StudioPage) 책임 — 항상 "현재 재생헤드" 위치에 찍는다
  onRemoveKeyframe: (trackId: string, frameIndex: number) => void;
  onMoveKeyframe: (trackId: string, fromFrameIndex: number, toFrameIndex: number) => void;
  onRemoveTrack: (trackId: string) => void;
  onOnionSkinChange: (settings: OnionSkinSettings) => void;
}

export function StudioAnimTimelinePanel({
  doc,
  rows,
  playhead,
  playing,
  focusedTrackId,
  onionSkin,
  onClose,
  onDocChange,
  onScrub,
  onTogglePlay,
  onFocusTrack,
  onAddKeyframe,
  onRemoveKeyframe,
  onMoveKeyframe,
  onRemoveTrack,
  onOnionSkinChange,
}: StudioAnimTimelinePanelProps): ReactElement {
  const focusedRow = focusedTrackId ? (rows.find((r) => r.id === focusedTrackId) ?? null) : null;
  const focusedTrack = focusedTrackId ? (doc.tracks[focusedTrackId] ?? []) : [];
  const focusedKeyframePos = trackKeyframeIndexOf(focusedTrack, playhead);
  const replacingKeyframe = focusedKeyframePos !== -1;
  const focusedKeyframe = focusedKeyframePos !== -1 ? focusedTrack[focusedKeyframePos] ?? null : null;
  const focusedKeyframeEase: StudioAnimEase = focusedKeyframe?.ease ?? "linear";
  const clips = doc.clips ?? [];
  const playbackDisabledReason =
    doc.frameCount < 2 ? "재생하려면 타임라인이 2프레임 이상이어야 해요." : undefined;
  const addKeyframeDisabledReason = !focusedRow
    ? undefined
    : !focusedRow.eligible
      ? "이미지 레이어이면서 단일 셀 프레임 애니메이션을 사용하지 않는 레이어에서만 키프레임을 만들 수 있어요."
      : focusedRow.locked
        ? "레이어 잠금을 풀면 키프레임을 추가할 수 있어요."
        : !replacingKeyframe && !canAddKeyframe(doc, focusedRow.id)
          ? `키프레임은 트랙당 최대 ${MAX_TIMELINE_FRAME_COUNT}장까지 만들 수 있어요.`
          : undefined;
  // 순수 계산이라 렌더마다 다시 구해도 무방(다른 패널들의 render-time 파생값 관례와 동일 —
  // 예: StudioFrameAnimationPanel의 planFrameAnimationExport). 온스킨 실제 렌더는 캔버스(StudioPage)
  // 몫이지만, "지금 몇 장이 겹쳐 보일지" 미리 안내하는 용도로만 여기서 계산한다.
  const onionPreview = focusedTrackId ? onionSkinLayersForTrack(focusedTrack, playhead, onionSkin) : [];
  // 타임시트(노출표) 도출 — 패널 그리드와 같은 문서·같은 순서(rows)로 도출하므로
  // 화면 배치와 시트 구간이 어긋나지 않는다. 순수 계산이라 렌더마다 다시 구해도 무방.
  const timesheet = deriveStudioAnimTimesheet(doc, {
    tracks: rows.map((row) => ({ id: row.id, label: row.label })),
  });

  // Esc 로 닫기 — 입력 필드 안의 Esc 는 각 필드의 몫(StudioFrameAnimationPanel/StudioHistoryPanel과 동일 규약).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "TEXTAREA" || target.tagName === "INPUT" || target.isContentEditable)) {
        return;
      }
      onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <section
      aria-label="다중 레이어 타임라인"
      data-studio-anim-timeline="true"
      className="absolute inset-x-2 top-2 z-40 flex max-h-[calc(100%-1rem)] w-auto flex-col overflow-hidden rounded-xl border border-line bg-panel shadow-xl [word-break:keep-all] sm:inset-x-auto sm:right-3 sm:top-3 sm:max-h-[calc(100%-5rem)] sm:w-[min(46rem,calc(100%-1.5rem))]"
    >
      {/* 헤더 */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-line/60 px-3 py-1">
        <p className="flex items-center gap-1.5 text-xs font-bold text-fg">
          <GanttChartSquare size={13} className="shrink-0 text-fg-3" aria-hidden />
          다중 레이어 타임라인
          <span className="font-medium text-fg-3">
            {doc.frameCount}프레임 · {doc.fps}fps
          </span>
        </p>
        <button
          type="button"
          onClick={onClose}
          aria-label="다중 레이어 타임라인 패널 닫기"
          className="grid size-11 shrink-0 place-items-center rounded-lg border border-line text-fg-2 transition-colors hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent pointer-coarse:size-11"
        >
          <X size={13} />
        </button>
      </div>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-2.5">
        {/* 툴바 */}
        <div className="space-y-1.5 rounded-xl border border-line bg-card/45 p-2.5">
          <StudioSliderRow
            label="재생 속도 (fps)"
            min={MIN_FRAME_FPS}
            max={MAX_FRAME_FPS}
            step={1}
            value={doc.fps}
            onChange={(next) => onDocChange(setDocFps(doc, next))}
            readout={`${doc.fps}`}
          />
          <label className={PANEL_LABEL_ROW}>
            프레임 길이
            <input
              type="number"
              min={MIN_TIMELINE_FRAME_COUNT}
              max={MAX_TIMELINE_FRAME_COUNT}
              value={doc.frameCount}
              onChange={(e) => {
                const raw = Number(e.target.value);
                if (Number.isFinite(raw)) onDocChange(setFrameCount(doc, raw));
              }}
              className="w-16 rounded-md border border-line bg-canvas px-2 py-1 text-right text-xs text-fg outline-none focus:border-accent/50 pointer-coarse:h-11"
            />
          </label>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => onScrub(Math.max(0, playhead - 1))}
                disabled={playhead <= 0}
                aria-label="이전 프레임"
                title="이전 프레임으로 이동"
                className={cn(buttonClass({ size: "sm", variant: "outline", className: "min-h-11 min-w-11" }), "px-2")}
              >
                <ChevronLeft size={13} aria-hidden />
              </button>
              <StudioToolHintTarget
                disabled={Boolean(playbackDisabledReason)}
                unavailableReason={playbackDisabledReason}
                preferredSide="bottom"
                hint={playing ? {
                id: "timeline-playback-pause",
                title: "타임라인 정지",
                description: "공유 재생헤드를 현재 프레임에 멈추고, 모든 레이어의 키프레임 상태를 함께 확인해요.",
                preview: "timeline",
                previewVariant: "pause",
                tip: "정지한 뒤 눈금이나 빈 프레임 칸을 눌러 원하는 위치로 스크럽할 수 있어요.",
              } : {
                id: "timeline-playback",
                title: "타임라인 재생",
                description: "공유 재생헤드를 움직여 모든 레이어의 키프레임을 같은 시간축에서 미리 봐요.",
                preview: "timeline",
                previewVariant: "play",
                tip: "재생 중에는 여러 레이어의 타이밍과 겹침을 한 번에 검토할 수 있어요.",
              }}
            >
              <button
                type="button"
                onClick={onTogglePlay}
                disabled={Boolean(playbackDisabledReason)}
                className={cn(buttonClass({ size: "sm", variant: "outline", className: "min-h-11 min-w-11" }), "gap-1.5")}
              >
                {playing ? <Pause size={13} /> : <Play size={13} />}
                {playing ? "정지" : "재생"}
              </button>
              </StudioToolHintTarget>
              <button
                type="button"
                onClick={() => onScrub(Math.min(doc.frameCount - 1, playhead + 1))}
                disabled={playhead >= doc.frameCount - 1}
                aria-label="다음 프레임"
                title="다음 프레임으로 이동"
                className={cn(buttonClass({ size: "sm", variant: "outline", className: "min-h-11 min-w-11" }), "px-2")}
              >
                <ChevronRight size={13} aria-hidden />
              </button>
            </div>
            <span className="text-xs tabular-nums text-fg-3">
              재생헤드 {playhead + 1} / {doc.frameCount}
            </span>
          </div>

          {/* Named clip exposure ranges — rename/select, and edit start/length (StudioAnimClipExposure). */}
          <div className="space-y-1.5 border-t border-line/60 pt-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-fg-3 uppercase tracking-wider">
                클립 ({clips.length}/{MAX_TIMELINE_CLIPS})
              </p>
              <button
                type="button"
                data-testid="timeline-clip-add"
                disabled={clips.length >= MAX_TIMELINE_CLIPS}
                title={
                  clips.length >= MAX_TIMELINE_CLIPS
                    ? `클립은 최대 ${MAX_TIMELINE_CLIPS}개까지 만들 수 있어요`
                    : "타임라인 전체를 덮는 이름 있는 클립을 추가해요"
                }
                onClick={() => {
                  const id = createTimelineClipId();
                  onDocChange(
                    setActiveTimelineClip(
                      setTimelineClip(doc, {
                        id,
                        name: `클립 ${clips.length + 1}`,
                        startFrame: 0,
                        endFrame: Math.max(0, doc.frameCount - 1),
                      }),
                      id,
                    ),
                  );
                }}
                className={cn(buttonClass({ size: "sm", variant: "outline", className: "min-h-11 min-w-11" }), "gap-1 text-xs")}
              >
                <Plus size={12} />
                클립 추가
              </button>
            </div>
            {clips.length === 0 ? (
              <p className="text-xs leading-relaxed text-fg-3" role="status">
                이름 있는 클립으로 노출 구간을 표시하고 고를 수 있어요. 키프레임 데이터와는 따로 관리돼요.
              </p>
            ) : (
              <ul className="space-y-1.5" data-testid="timeline-clip-list">
                {clips.map((clip) => {
                  const isActive = doc.activeClipId === clip.id;
                  return (
                    <li
                      key={clip.id}
                      className={cn(
                        "flex flex-wrap items-center gap-1.5 rounded-lg border px-2 py-1.5 [contain-intrinsic-block-size:auto_7.5rem] [content-visibility:auto] focus-within:[content-visibility:visible]",
                        isActive ? "border-accent/50 bg-accent-soft/40" : "border-line/60 bg-card/40",
                      )}
                    >
                      <button
                        type="button"
                        aria-pressed={isActive}
                        title={isActive ? "전체 타임라인으로 돌아가기" : "이 클립 구간을 활성 노출로 사용"}
                        onClick={() =>
                          onDocChange(setActiveTimelineClip(doc, isActive ? null : clip.id))
                        }
                        className={cn(
                          "shrink-0 rounded-md border px-1.5 py-0.5 text-xs font-semibold",
                          isActive
                            ? "border-accent/50 bg-accent text-on-accent"
                            : "border-line bg-canvas text-fg-2 hover:bg-raised",
                        )}
                      >
                        {isActive ? "활성" : "선택"}
                      </button>
                      <input
                        type="text"
                        value={clip.name}
                        maxLength={MAX_CLIP_NAME_LENGTH}
                        aria-label={`클립 ${clip.id} 이름`}
                        data-testid={`timeline-clip-rename-${clip.id}`}
                        onChange={(event) => {
                          onDocChange(renameTimelineClip(doc, clip.id, event.target.value));
                        }}
                        className="min-w-0 flex-1 rounded-md border border-line bg-canvas px-2 py-1 text-xs text-fg outline-none focus:border-accent/50"
                      />
                      <StudioAnimClipExposure doc={doc} clip={clip} onDocChange={onDocChange} />
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>

        {/* 그리드 */}
        {rows.length === 0 ? (
          <p className="text-xs leading-relaxed text-fg-3" role="status">{frozenStatus5Text("studio.frozenStatus5.anim.layersEmpty", "이 페이지에는 아직 레이어가 없어요.")}</p>
        ) : (
          <StudioAnimTimelineGrid
            doc={doc}
            rows={rows}
            playhead={playhead}
            focusedTrackId={focusedTrackId}
            onScrub={onScrub}
            onFocusTrack={onFocusTrack}
            onAddKeyframe={onAddKeyframe}
            onRemoveKeyframe={onRemoveKeyframe}
            onMoveKeyframe={onMoveKeyframe}
          />
        )}

        {focusedRow && focusedTrack.length > 0 && (
          <StudioTimelineTrackCopyBar key={focusedRow.id} doc={doc} focusedTrackId={focusedRow.id} rows={rows} onDocChange={onDocChange} />
        )}
        {/* 타임시트(노출표) — 타임라인 배치를 트랙·구간 표로 펼쳐 인쇄·공유한다.
            펼침 상태는 <details>가 소유해 패널의 무상태 규약을 지킨다. */}
        <details className="rounded-xl border border-line bg-card/45" data-testid="timeline-timesheet">
          <summary className="flex min-h-11 cursor-pointer items-center gap-1.5 px-2.5 py-2 text-xs font-semibold text-fg">
            타임시트(노출표)
            <span className="font-medium text-fg-3">
              셀 {timesheet.totalSegments}구간 · 클립 {timesheet.clips.length}개 · {timesheet.frameCount}프레임 {timesheet.fps}fps
            </span>
          </summary>
          <div className="space-y-2 px-2.5 pb-2.5">
            <p className="text-xs leading-relaxed text-fg-3 [word-break:keep-all]">
              각 트랙에서 어떤 그림이 몇 번째 프레임부터 몇 칸 동안 유지되는지 한눈에 정리한 작업표예요.
            </p>
            {timesheet.totalSegments === 0 ? (
              <p className="text-xs leading-relaxed text-fg-3" role="status">{frozenStatus5Text("studio.frozenStatus5.anim.cellsEmpty", "아직 키프레임이 없어 도출할 셀이 없어요. 키프레임을 추가하면 노출 구간이 표로 펼쳐져요.")}</p>
            ) : (
              <div className="overflow-auto rounded-lg border border-line/60" style={{ maxHeight: "14rem" }}>
                <table className="w-full border-collapse text-xs text-fg-2">
                  <thead>
                    <tr className="bg-panel text-left text-fg-3">
                      <th className="px-2 py-1 font-semibold">트랙</th>
                      <th className="px-2 py-1 font-semibold">셀</th>
                      <th className="px-2 py-1 font-semibold">구간</th>
                      <th className="px-2 py-1 font-semibold">길이</th>
                      <th className="px-2 py-1 font-semibold">시간</th>
                    </tr>
                  </thead>
                  <tbody>
                    {timesheet.tracks.flatMap((row) =>
                      row.segments.map((segment) => (
                        <tr key={`${row.trackId}-${segment.celId}-${segment.startFrame}`} className="border-t border-line/40">
                          <td className="max-w-28 truncate px-2 py-1">{row.label}</td>
                          <td className="px-2 py-1 tabular-nums">셀 {segment.celIndex}</td>
                          <td className="px-2 py-1 tabular-nums">
                            {formatTimesheetFrameRange(segment.startFrame, segment.endFrame)}
                          </td>
                          <td className="px-2 py-1 tabular-nums">{segment.durationFrames}프레임</td>
                          <td className="px-2 py-1 tabular-nums">
                            {formatTimesheetSeconds(segment.startSeconds)} · {formatTimesheetSeconds(segment.durationSeconds)}
                          </td>
                        </tr>
                      )),
                    )}
                  </tbody>
                </table>
              </div>
            )}
            {timesheet.clips.length > 0 && (
              <ul className="space-y-1" data-testid="timeline-timesheet-clips">
                {timesheet.clips.map((clip) => (
                  <li key={clip.clipId} className="flex flex-wrap items-center gap-1.5 text-xs text-fg-2">
                    <span className="font-semibold text-fg">{clip.name}</span>
                    {clip.isActive && (
                      <span className="rounded-md border border-accent/50 bg-accent-soft/40 px-1.5 py-0.5 text-xs font-semibold text-fg">
                        활성
                      </span>
                    )}
                    <span className="tabular-nums text-fg-3">
                      {formatTimesheetFrameRange(clip.startFrame, clip.endFrame)} · {clip.durationFrames}프레임
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                data-testid="timeline-timesheet-print"
                onClick={() => printTimesheet(timesheet)}
                className={cn(buttonClass({ size: "sm", variant: "outline", className: "min-h-11 min-w-11" }), "gap-1 text-xs")}
              >
                <Printer size={12} />
                인쇄·PDF
              </button>
              <button
                type="button"
                data-testid="timeline-timesheet-svg"
                onClick={() =>
                  downloadTimesheetFile("timesheet.svg", renderStudioAnimTimesheetSvg(timesheet), "image/svg+xml;charset=utf-8")
                }
                className={cn(buttonClass({ size: "sm", variant: "outline", className: "min-h-11 min-w-11" }), "gap-1 text-xs")}
              >
                <Download size={12} />
                이미지(SVG) 저장
              </button>
              <button
                type="button"
                data-testid="timeline-timesheet-text"
                onClick={() =>
                  downloadTimesheetFile("timesheet.txt", renderStudioAnimTimesheetText(timesheet), "text/plain;charset=utf-8")
                }
                className={cn(buttonClass({ size: "sm", variant: "outline", className: "min-h-11 min-w-11" }), "gap-1 text-xs")}
              >
                <FileText size={12} />
                텍스트 저장
              </button>
            </div>
            <p className="text-xs leading-relaxed text-fg-3">
              인쇄 창에서 프린터 대신 "PDF로 저장"을 고르면 PDF로 공유할 수 있어요. 구간은 다음 키프레임 직전까지 유지되는 노출 기준이에요.
            </p>
          </div>
        </details>

        {/* 포커스된 트랙 보조 영역 */}
        {focusedRow && (
          <div className="space-y-2 rounded-xl border border-line bg-card/45 p-2.5">
            <div className="flex items-center justify-between gap-2">
              <p className="truncate text-xs font-semibold text-fg">{focusedRow.label}</p>
              <button
                type="button"
                onClick={() => onFocusTrack(null)}
                className="shrink-0 text-xs text-fg-3 hover:text-fg"
              >
                선택 해제
              </button>
            </div>

            <StudioToolHintTarget
              className="w-full"
              disabled={Boolean(addKeyframeDisabledReason)}
              unavailableReason={addKeyframeDisabledReason}
              preferredSide="left"
              hint={{
                id: "timeline-keyframe-add",
                title: replacingKeyframe ? "현재 키프레임 갱신" : "현재 위치에 키프레임 추가",
                description: replacingKeyframe
                  ? "재생헤드 위치의 키프레임을 레이어의 지금 모습으로 다시 캡처해요."
                  : "재생헤드 위치의 레이어 모습을 캡처해 새 키프레임으로 남겨요.",
                preview: "keyframe",
                tip: "다른 프레임으로 이동해 모습을 바꾸고 키프레임을 더하면 타임라인에서 이어 재생할 수 있어요.",
              }}
            >
              <button
                type="button"
                onClick={() => onAddKeyframe(focusedRow.id)}
                disabled={Boolean(addKeyframeDisabledReason)}
                className={cn(buttonClass({ size: "sm", variant: "solid", className: "min-h-11 min-w-11" }), "w-full gap-1.5")}
              >
                <GanttChartSquare size={13} />
                현재 프레임({playhead + 1}) 키프레임 {replacingKeyframe ? "갱신" : "추가"}
              </button>
            </StudioToolHintTarget>

            {focusedKeyframe && focusedRow.eligible && !focusedRow.locked ? (
              <label className={PANEL_LABEL_ROW}>
                이징 (프레임 {playhead + 1})
                <select
                  value={focusedKeyframeEase}
                  aria-label={`프레임 ${playhead + 1} 키프레임 이징`}
                  data-testid="timeline-keyframe-ease"
                  onChange={(event) => {
                    const next = event.target.value;
                    if (!isStudioAnimEase(next)) return;
                    onDocChange(setKeyframeEase(doc, focusedRow.id, playhead, next));
                  }}
                  className="min-w-0 flex-1 rounded-md border border-line bg-canvas px-2 py-1 text-xs text-fg outline-none focus:border-accent/50"
                >
                  {EASE_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            {!focusedRow.eligible && (
              <p className="text-xs text-fg-3" role="status">
                이미지 레이어이면서 단일-셀 프레임 애니메이션을 쓰지 않을 때만 트랙을 만들 수 있어요.
              </p>
            )}
            {focusedRow.eligible && focusedRow.locked && (
              <p className="text-xs text-fg-3" role="status">
                잠긴 레이어예요. 잠금을 풀면 키프레임을 편집할 수 있어요.
              </p>
            )}
            {focusedRow.eligible && !focusedRow.locked && !canAddKeyframe(doc, focusedRow.id) && (
              <p className="text-xs text-fg-3" role="status">
                키프레임은 트랙당 최대 {MAX_TIMELINE_FRAME_COUNT}장까지 만들 수 있어요.
              </p>
            )}

            <button
              type="button"
              onClick={() => {
                if (!hasTrack(doc, focusedRow.id)) return;
                void (async () => {
                  if (
                    !(await confirmStudioDestructiveAction(
                      studioRemoveTimelineTrackRequest(focusedRow.autoNamed ? destructiveCommandText("name.image") : focusedRow.label)
                    ))
                  ) return;
                  onRemoveTrack(focusedRow.id);
                })();
              }}
              disabled={!hasTrack(doc, focusedRow.id)}
              title={hasTrack(doc, focusedRow.id) ? undefined : frozenStatus5Text("studio.frozenStatus5.anim.noKeyframeToDelete", "삭제할 키프레임이 없어요")}
              className={cn(buttonClass({ size: "sm", variant: "quiet", className: "min-h-11 min-w-11 gap-1.5 text-bad hover:text-bad" }), "w-full")}
            >
              <Trash2 size={13} />
              이 레이어 트랙 삭제
            </button>

            {/* 어니언스키닝 — StudioFrameAnimationPanel의 동일 블록을 이식(설정만 컨트롤, 실제 렌더는 StudioPage). */}
            <div className="space-y-1.5 border-t border-line/60 pt-2">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-fg-3 uppercase tracking-wider">
                <Ghost size={12} aria-hidden />
                어니언스키닝
              </p>
              <StudioToolHintTarget
                preferredSide="left"
                hint={{
                  id: "timeline-onion-skin",
                  title: "어니언스키닝",
                  description: "현재 키프레임 앞뒤의 레이어 모습을 반투명하게 겹쳐 보며 동작 간격을 맞춰요.",
                  preview: "onion-skin",
                  tip: "이전 프레임은 빨강, 다음 프레임은 파랑으로 구분하면 움직임 방향을 빠르게 읽을 수 있어요.",
                }}
              >
                <StudioToggleChip
                  active={onionSkin.enabled}
                  onClick={() => onOnionSkinChange({ ...onionSkin, enabled: !onionSkin.enabled })}
                >
                  어니언스키닝 사용
                </StudioToggleChip>
              </StudioToolHintTarget>
              {onionSkin.enabled && (
                <>
                  <StudioToolHintTarget
                    className="w-full [&>*]:w-full"
                    preferredSide="left"
                    hint={{
                      id: "timeline-onion-prev-count",
                      title: "이전 프레임 수",
                      description: "현재 위치보다 앞선 키프레임을 최대 3장까지 겹쳐 보여 줘요.",
                      preview: "onion-skin",
                    }}
                  >
                    <StudioSliderRow
                      label="이전 프레임 수"
                      min={0}
                      max={3}
                      step={1}
                      value={onionSkin.prevCount}
                      onChange={(next) => onOnionSkinChange({ ...onionSkin, prevCount: next })}
                    />
                  </StudioToolHintTarget>
                  <StudioToolHintTarget
                    className="w-full [&>*]:w-full"
                    preferredSide="left"
                    hint={{
                      id: "timeline-onion-next-count",
                      title: "다음 프레임 수",
                      description: "현재 위치보다 뒤에 있는 키프레임을 최대 3장까지 겹쳐 보여 줘요.",
                      preview: "onion-skin",
                    }}
                  >
                    <StudioSliderRow
                      label="다음 프레임 수"
                      min={0}
                      max={3}
                      step={1}
                      value={onionSkin.nextCount}
                      onChange={(next) => onOnionSkinChange({ ...onionSkin, nextCount: next })}
                    />
                  </StudioToolHintTarget>
                  <StudioToolHintTarget
                    className="w-full [&>*]:w-full"
                    preferredSide="left"
                    hint={{
                      id: "timeline-onion-opacity",
                      title: "어니언스킨 투명도",
                      description: "앞뒤 키프레임이 현재 그림을 가리지 않게 겹침 강도를 조절해요.",
                      preview: "onion-skin",
                    }}
                  >
                    <StudioSliderRow
                      label="투명도"
                      min={0.1}
                      max={0.8}
                      step={0.05}
                      value={onionSkin.opacity}
                      onChange={(next) => onOnionSkinChange({ ...onionSkin, opacity: next })}
                      readout={`${Math.round(onionSkin.opacity * 100)}%`}
                    />
                  </StudioToolHintTarget>
                  <StudioToolHintTarget
                    className="w-full [&>*]:w-full"
                    preferredSide="left"
                    hint={{
                      id: "timeline-onion-tint",
                      title: "앞뒤 프레임 색 구분",
                      description: "이전 키프레임은 빨강, 다음 키프레임은 파랑으로 표시해 시간 방향을 구분해요.",
                      preview: "onion-skin",
                    }}
                  >
                    <label className="flex cursor-pointer items-center gap-1.5 text-xs text-fg-2">
                      <input
                        type="checkbox"
                        checked={onionSkin.tint}
                        onChange={(e) => onOnionSkinChange({ ...onionSkin, tint: e.target.checked })}
                        className="size-3.5 cursor-pointer accent-[var(--color-accent)]"
                      />
                      색으로 구분 (이전=빨강 · 다음=파랑)
                    </label>
                  </StudioToolHintTarget>
                  <p className="text-xs text-fg-3" role="status">
                    지금 위치 기준 {onionPreview.length}장이 겹쳐 보여요.
                  </p>
                </>
              )}
            </div>
            <StudioAnimProToolsDrawer doc={doc} activeTrackId={focusedRow.id} onDocChange={onDocChange} />
          </div>
        )}
      </div>
    </section>
  );
}
