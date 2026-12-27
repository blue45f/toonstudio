import { BookmarkCheck, Cloud, History, RotateCcw, Trash2 } from "lucide-react";
import { useEffect, useId, useRef } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cx } from "@/shared/lib/cx";

import type { StudioCheckpoint } from "../studio-checkpoints";
import type { StudioSessionResumeState } from "./studio-session-resume";

export interface StudioFilmstripServerRevision {
  readonly revision: number;
  readonly restoredFromRevision: number | null;
  readonly createdAt: string;
}

export type StudioSessionResumeNotice =
  | "saved"
  | "save-failed"
  | "no-page"
  | "scroll-restored"
  | "missing-cut"
  | "cleared";

interface StudioHistoryFilmstripBarProps {
  readonly mode: "local" | "server";
  readonly interactionLocked: boolean;
  readonly checkpoints: readonly StudioCheckpoint[];
  readonly selectedCheckpointId: string | null;
  readonly onSelectCheckpointId: (id: string | null) => void;
  readonly onRestoreCheckpoint: (checkpoint: StudioCheckpoint) => void;
  readonly serverRevisions: readonly StudioFilmstripServerRevision[];
  readonly serverCurrentRevision?: number;
  readonly selectedServerRevisionNumber: number | null;
  readonly onSelectServerRevisionNumber: (revision: number | null) => void;
  readonly onReviewServerRevision: (revision: StudioFilmstripServerRevision) => void;
  readonly resumeState: StudioSessionResumeState | null;
  readonly resumePageLabel: string | null;
  readonly resumeNotice: StudioSessionResumeNotice | null;
  readonly canSaveResume: boolean;
  readonly canRestoreResume: boolean;
  readonly restoreResumeUnavailableReason: string | null;
  readonly onSaveResume: () => void;
  readonly onRestoreResume: (state: StudioSessionResumeState) => void;
  readonly onClearResume: () => void;
}

interface MiniShape {
  readonly kind: "frame" | "bubble" | "text" | "media" | "stroke" | "lines";
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly points?: string;
}

interface MiniPreviewData {
  readonly bg: string;
  readonly pageCount: number;
  readonly shapes: readonly MiniShape[];
}

const SAFE_BG_RE = /^(?:#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})|(?:oklch|rgb|hsl)a?\([^)]+\))$/u;
const FRAME_W = 44;
const FRAME_H = 56;
const MAX_SHAPES = 18;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function finiteNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function extractMiniPreview(payload: unknown): MiniPreviewData {
  const empty: MiniPreviewData = { bg: "var(--color-canvas)", pageCount: 0, shapes: [] };
  if (!isRecord(payload) || !Array.isArray(payload.pagesList)) return empty;
  const pages = payload.pagesList.filter(isRecord);
  if (pages.length === 0) return empty;
  const preferredId = typeof payload.currentPageId === "string" ? payload.currentPageId : "";
  const page = pages.find((candidate) => candidate.id === preferredId) ?? pages[0]!;
  const rawBg = typeof page.bg === "string" ? page.bg.trim() : "";
  const bg = SAFE_BG_RE.test(rawBg) ? rawBg : "var(--color-canvas)";
  const canvasW = Math.max(100, finiteNumber(page.canvasW, 800));
  const canvasH = Math.max(100, finiteNumber(page.canvasH, 1200));
  const scaleX = FRAME_W / canvasW;
  const scaleY = FRAME_H / canvasH;
  const elements = Array.isArray(page.elements) ? page.elements.filter(isRecord) : [];
  const shapes: MiniShape[] = [];

  for (const element of elements.slice(0, MAX_SHAPES)) {
    const type = typeof element.type === "string" ? element.type : "";
    const x = clamp(finiteNumber(element.x, 0) * scaleX, 1, FRAME_W - 3);
    const y = clamp(finiteNumber(element.y, 0) * scaleY, 1, FRAME_H - 3);
    const rawW = finiteNumber(element.width, type === "text" ? canvasW * 0.5 : canvasW * 0.28);
    const rawH = finiteNumber(element.height, type === "text" ? canvasH * 0.08 : canvasH * 0.16);
    const w = clamp(rawW * scaleX, 4, FRAME_W - x);
    const h = clamp(rawH * scaleY, 3, FRAME_H - y);

    if (type === "draw" && Array.isArray(element.points) && element.points.length >= 4) {
      const pairs: string[] = [];
      const totalPairs = Math.floor(element.points.length / 2);
      const stride = Math.max(1, Math.ceil(totalPairs / 12));
      for (let pairIndex = 0; pairIndex < totalPairs; pairIndex += stride) {
        const px = clamp(finiteNumber(element.points[pairIndex * 2], 0) * scaleX, 1, FRAME_W - 1);
        const py = clamp(finiteNumber(element.points[pairIndex * 2 + 1], 0) * scaleY, 1, FRAME_H - 1);
        pairs.push(`${px.toFixed(1)},${py.toFixed(1)}`);
      }
      if (pairs.length >= 2) {
        shapes.push({ kind: "stroke", x, y, w, h, points: pairs.join(" ") });
        continue;
      }
    }
    if (type === "frame") shapes.push({ kind: "frame", x, y, w, h });
    else if (type === "bubble") shapes.push({ kind: "bubble", x, y, w, h });
    else if (type === "text") shapes.push({ kind: "text", x, y, w, h });
    else if (type === "focusLines" || type === "speedLines") shapes.push({ kind: "lines", x, y, w, h });
    else shapes.push({ kind: "media", x, y, w, h });
  }

  return { bg, pageCount: pages.length, shapes };
}

function formatShortTime(value: string): string {
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return value;
  const date = new Date(time);
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

function MiniFrameSvg({ preview }: { readonly preview: MiniPreviewData }) {
  return (
    <svg
      viewBox={`0 0 ${FRAME_W} ${FRAME_H}`}
      aria-hidden="true"
      className="h-14 w-11 shrink-0 rounded-md ring-1 ring-line/80"
      style={{ backgroundColor: preview.bg }}
    >
      {preview.shapes.length === 0 ? (
        <>
          <rect x="6" y="7" width="32" height="42" rx="3" fill="var(--color-panel)" opacity="0.45" stroke="var(--color-line-strong)" strokeWidth="1" strokeDasharray="3 2" />
          <text
            x={FRAME_W / 2}
            y={FRAME_H / 2 + 4}
            textAnchor="middle"
            fontSize="12"
            fontWeight="700"
            fill="var(--color-fg-2)"
          >
            {preview.pageCount > 0 ? `${preview.pageCount}p` : "—"}
          </text>
        </>
      ) : (
        preview.shapes.map((shape, index) => {
          if (shape.kind === "stroke" && shape.points) {
            return (
              <polyline
                key={index}
                points={shape.points}
                fill="none"
                stroke="var(--color-fg-2)"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            );
          }
          if (shape.kind === "frame") {
            return (
              <rect
                key={index}
                x={shape.x}
                y={shape.y}
                width={shape.w}
                height={shape.h}
                rx="1.5"
                fill="none"
                stroke="var(--color-line-strong)"
                strokeWidth="1.4"
              />
            );
          }
          if (shape.kind === "bubble") {
            return (
              <rect
                key={index}
                x={shape.x}
                y={shape.y}
                width={shape.w}
                height={shape.h}
                rx={Math.min(shape.w, shape.h) / 2}
                fill="var(--color-panel)"
                stroke="var(--color-fg-2)"
                strokeWidth="1"
              />
            );
          }
          if (shape.kind === "text") {
            return (
              <rect
                key={index}
                x={shape.x}
                y={shape.y}
                width={shape.w}
                height={Math.min(4, shape.h)}
                rx="1"
                fill="var(--color-accent)"
                opacity="0.78"
              />
            );
          }
          if (shape.kind === "lines") {
            return (
              <line
                key={index}
                x1={shape.x}
                y1={shape.y}
                x2={shape.x + shape.w}
                y2={shape.y + shape.h}
                stroke="var(--color-fg-3)"
                strokeWidth="1"
              />
            );
          }
          return (
            <rect
              key={index}
              x={shape.x}
              y={shape.y}
              width={shape.w}
              height={shape.h}
              rx="1.5"
              fill="var(--color-raised)"
              opacity="0.88"
            />
          );
        })
      )}
    </svg>
  );
}

/**
 * 저장 기록 목록 위에 붙는 작업 위치 1클릭 복원 바 + 시각 썸네일 필름스트립 슬라이더.
 * 중첩 테두리 없이 배경 톤과 단면 헤어라인만으로 계층을 구분한다.
 */
export function StudioHistoryFilmstripBar({
  mode,
  interactionLocked,
  checkpoints,
  selectedCheckpointId,
  onSelectCheckpointId,
  onRestoreCheckpoint,
  serverRevisions,
  serverCurrentRevision,
  selectedServerRevisionNumber,
  onSelectServerRevisionNumber,
  onReviewServerRevision,
  resumeState,
  resumePageLabel,
  resumeNotice,
  canSaveResume,
  canRestoreResume,
  restoreResumeUnavailableReason,
  onSaveResume,
  onRestoreResume,
  onClearResume,
}: StudioHistoryFilmstripBarProps) {
  const bt = useBilingual("StudioHistoryFilmstripBar");
  const sliderId = useId();
  const activeTileRef = useRef<HTMLButtonElement | null>(null);

  const localFrames = [...checkpoints].reverse();
  const serverFrames = [...serverRevisions].reverse();

  const localSelectedIndex = localFrames.length === 0
    ? -1
    : selectedCheckpointId
      ? Math.max(0, localFrames.findIndex((item) => item.id === selectedCheckpointId))
      : localFrames.length - 1;
  const activeLocalFrame = localSelectedIndex >= 0 ? localFrames[localSelectedIndex] ?? null : null;
  const isLocalOlderPreview = localFrames.length > 0 && localSelectedIndex < localFrames.length - 1;

  const serverSelectedIndex = serverFrames.length === 0
    ? -1
    : selectedServerRevisionNumber !== null
      ? Math.max(0, serverFrames.findIndex((item) => item.revision === selectedServerRevisionNumber))
      : serverFrames.length - 1;
  const activeServerFrame = serverSelectedIndex >= 0 ? serverFrames[serverSelectedIndex] ?? null : null;
  const isServerOlderPreview = serverFrames.length > 0 && serverSelectedIndex < serverFrames.length - 1;

  useEffect(() => {
    activeTileRef.current?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [localSelectedIndex, serverSelectedIndex, mode]);

  const selectLocalByIndex = (index: number) => {
    const clamped = clamp(index, 0, Math.max(0, localFrames.length - 1));
    const target = localFrames[clamped];
    if (!target) return;
    onSelectCheckpointId(clamped === localFrames.length - 1 ? null : target.id);
  };

  const selectServerByIndex = (index: number) => {
    const clamped = clamp(index, 0, Math.max(0, serverFrames.length - 1));
    const target = serverFrames[clamped];
    if (!target) return;
    onSelectServerRevisionNumber(clamped === serverFrames.length - 1 ? null : target.revision);
  };

  const handleLocalKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (localFrames.length === 0 || interactionLocked) return;
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      selectLocalByIndex(localSelectedIndex - 1);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      selectLocalByIndex(localSelectedIndex + 1);
    } else if (event.key === "Home") {
      event.preventDefault();
      selectLocalByIndex(0);
    } else if (event.key === "End") {
      event.preventDefault();
      selectLocalByIndex(localFrames.length - 1);
    } else if (event.key === "Escape" && isLocalOlderPreview) {
      event.preventDefault();
      event.stopPropagation();
      onSelectCheckpointId(null);
    }
  };

  const handleServerKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (serverFrames.length === 0 || interactionLocked) return;
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      selectServerByIndex(serverSelectedIndex - 1);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      selectServerByIndex(serverSelectedIndex + 1);
    } else if (event.key === "Home") {
      event.preventDefault();
      selectServerByIndex(0);
    } else if (event.key === "End") {
      event.preventDefault();
      selectServerByIndex(serverFrames.length - 1);
    } else if (event.key === "Escape" && isServerOlderPreview) {
      event.preventDefault();
      event.stopPropagation();
      onSelectServerRevisionNumber(null);
    }
  };

  if (mode === "server" && serverFrames.length === 0) return null;

  const toolLabel = resumeState?.activeTool === "select"
    ? bt("선택", "Select")
    : resumeState?.activeTool === "hand"
      ? bt("손", "Hand")
      : resumeState?.activeTool === "draw"
        ? bt("펜", "Pen")
        : null;
  const hasScroll = resumeState?.scrollLeft !== undefined && resumeState?.scrollTop !== undefined;
  const hasToolDetail = Boolean(toolLabel || resumeState?.penSize !== undefined || resumeState?.penColor);

  const noticeText = resumeNotice === "saved"
    ? bt("현재 작업 위치를 기억했어요.", "Saved current view state.")
    : resumeNotice === "save-failed"
      ? bt("기기 저장 공간을 쓰지 못했어요.", "Could not write to device storage.")
      : resumeNotice === "no-page"
        ? bt("현재 열린 컷을 확인하지 못했어요.", "Could not determine the active cut.")
        : resumeNotice === "scroll-restored"
          ? bt("스크롤 위치를 불러왔어요.", "Restored viewport scroll position.")
          : resumeNotice === "missing-cut"
            ? bt("이동할 컷을 찾지 못했어요.", "Could not find the saved cut in this work.")
            : resumeNotice === "cleared"
              ? bt("기억된 위치를 지웠어요.", "Cleared saved view state.")
              : null;

  return (
    <div className="mb-3 space-y-2.5 border-b border-line pb-3">
      {mode === "local" ? (
        <div
          data-testid="studio-session-resume-bar"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-card/55 px-3 py-2"
        >
          <div className="min-w-0 flex-1">
            <p className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-fg [word-break:keep-all]">
              <BookmarkCheck size={13} className="shrink-0 text-accent" aria-hidden="true" />
              <span>{bt("이전 작업 위치", "Last session view")}</span>
              {resumeState ? (
                <span className="inline-flex flex-wrap items-center gap-1.5 font-medium tabular-nums text-fg-2">
                  <span>{resumePageLabel ?? resumeState.lastPageId}</span>
                  {resumeState.zoom !== undefined ? (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{Math.round(resumeState.zoom * 100)}%</span>
                    </>
                  ) : null}
                  {hasScroll ? (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{resumeState.scrollLeft},{resumeState.scrollTop}</span>
                    </>
                  ) : null}
                  {hasToolDetail ? (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1">
                        {resumeState.penColor ? (
                          <span
                            aria-hidden="true"
                            className="size-2.5 shrink-0 rounded-full ring-1 ring-line-strong"
                            style={{ backgroundColor: resumeState.penColor }}
                          />
                        ) : null}
                        {toolLabel}
                        {resumeState.penSize !== undefined ? ` ${resumeState.penSize}px` : null}
                      </span>
                    </>
                  ) : null}
                </span>
              ) : (
                <span className="font-normal text-fg-3">
                  {bt("기억된 위치 없음", "No saved view yet")}
                </span>
              )}
            </p>
            {noticeText ? (
              <p role="status" className="mt-1 text-xs text-fg-2 [word-break:keep-all]">
                {noticeText}
              </p>
            ) : null}
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-1.5">
            {resumeState ? (
              <button
                type="button"
                disabled={interactionLocked || !canRestoreResume}
                title={!canRestoreResume ? (restoreResumeUnavailableReason ?? undefined) : undefined}
                onClick={() => onRestoreResume(resumeState)}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-accent px-3 text-xs font-semibold text-on-accent transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-45 motion-reduce:transition-none [word-break:keep-all] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <RotateCcw size={13} aria-hidden="true" />
                {bt("이어 열기", "Resume view")}
              </button>
            ) : null}
            <button
              type="button"
              disabled={interactionLocked || !canSaveResume}
              onClick={onSaveResume}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-panel px-3 text-xs font-semibold text-fg-2 transition-colors hover:bg-raised hover:text-fg disabled:cursor-not-allowed disabled:opacity-45 motion-reduce:transition-none [word-break:keep-all] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              {bt("위치 기억", "Remember view")}
            </button>
            {resumeState ? (
              <button
                type="button"
                disabled={interactionLocked}
                onClick={onClearResume}
                aria-label={bt("작업 위치 기록 지우기", "Clear saved view state")}
                className="grid size-11 place-items-center rounded-lg bg-panel text-fg-3 transition-colors hover:bg-bad/10 hover:text-bad disabled:cursor-not-allowed disabled:opacity-45 motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bad"
              >
                <Trash2 size={13} aria-hidden="true" />
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {mode === "local" && localFrames.length > 0 && activeLocalFrame ? (
        <div
          role="group"
          aria-label={bt("저장 기록 필름스트립", "Saved snapshot filmstrip")}
          data-testid="studio-history-filmstrip"
          className="space-y-2 rounded-xl bg-card/45 px-3 py-2.5"
        >
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor={sliderId} className="shrink-0 text-xs font-semibold text-fg-2 [word-break:keep-all]">
              {bt("시점 탐색", "Scrub history")}
            </label>
            <input
              id={sliderId}
              type="range"
              min={0}
              max={Math.max(0, localFrames.length - 1)}
              step={1}
              value={localSelectedIndex}
              disabled={interactionLocked || localFrames.length < 2}
              onChange={(event) => selectLocalByIndex(Number(event.target.value))}
              onKeyDown={handleLocalKeyDown}
              aria-label={bt("저장 시점 슬라이더", "Snapshot timeline slider")}
              aria-valuetext={`${localSelectedIndex + 1}/${localFrames.length} · ${activeLocalFrame.name}`}
              className="min-h-11 min-w-28 flex-1 cursor-pointer accent-[var(--color-accent)] disabled:cursor-not-allowed disabled:opacity-45"
            />
            <span className="shrink-0 text-xs font-semibold tabular-nums text-fg-2">
              {localSelectedIndex + 1}/{localFrames.length}
            </span>
          </div>

          <div className="flex gap-1.5 overflow-x-auto pb-1">
            {localFrames.map((frame, index) => {
              const selected = index === localSelectedIndex;
              const isLatest = index === localFrames.length - 1;
              return (
                <button
                  key={frame.id}
                  ref={selected ? activeTileRef : undefined}
                  type="button"
                  disabled={interactionLocked}
                  aria-pressed={selected}
                  onClick={() => selectLocalByIndex(index)}
                  onKeyDown={handleLocalKeyDown}
                  className={cx(
                    "flex min-h-11 w-20 shrink-0 flex-col items-center gap-1 rounded-lg px-1.5 py-1.5 text-center transition-colors motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                    selected
                      ? "bg-accent-soft/45 text-fg ring-2 ring-accent"
                      : "bg-panel text-fg-2 hover:bg-raised hover:text-fg",
                  )}
                >
                  <MiniFrameSvg preview={extractMiniPreview(frame.payload)} />
                  <span className="w-full truncate text-xs font-semibold tabular-nums">
                    {isLatest ? bt("최신", "Latest") : `#${index + 1}`}
                  </span>
                  <span className="w-full truncate text-xs tabular-nums text-fg-3">
                    {formatShortTime(frame.createdAt)}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <p className="min-w-0 flex-1 truncate text-xs font-medium text-fg-2">
              <span className="tabular-nums text-fg-3">#{localSelectedIndex + 1}</span>{" "}
              {activeLocalFrame.name}
            </p>
            <div className="flex shrink-0 items-center gap-1.5">
              {isLocalOlderPreview ? (
                <button
                  type="button"
                  disabled={interactionLocked}
                  onClick={() => onSelectCheckpointId(null)}
                  className="inline-flex min-h-11 items-center rounded-lg bg-panel px-3 text-xs font-semibold text-fg-2 transition-colors hover:bg-raised hover:text-fg motion-reduce:transition-none [word-break:keep-all] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  {bt("최신으로", "Latest")}
                </button>
              ) : null}
              <button
                type="button"
                disabled={interactionLocked}
                onClick={() => onRestoreCheckpoint(activeLocalFrame)}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-accent px-3 text-xs font-semibold text-on-accent transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-45 motion-reduce:transition-none [word-break:keep-all] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <RotateCcw size={13} aria-hidden="true" />
                {bt("선택 시점 복원", "Restore selected")}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {mode === "server" && serverFrames.length > 0 && activeServerFrame ? (
        <div
          role="group"
          aria-label={bt("계정 기록 타임라인", "Account history timeline")}
          data-testid="studio-server-filmstrip"
          className="space-y-2 rounded-xl bg-card/45 px-3 py-2.5"
        >
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor={sliderId} className="shrink-0 text-xs font-semibold text-fg-2 [word-break:keep-all]">
              {bt("버전 탐색", "Scrub versions")}
            </label>
            <input
              id={sliderId}
              type="range"
              min={0}
              max={Math.max(0, serverFrames.length - 1)}
              step={1}
              value={serverSelectedIndex}
              disabled={interactionLocked || serverFrames.length < 2}
              onChange={(event) => selectServerByIndex(Number(event.target.value))}
              onKeyDown={handleServerKeyDown}
              aria-label={bt("계정 버전 슬라이더", "Account version slider")}
              aria-valuetext={`#${activeServerFrame.revision}`}
              className="min-h-11 min-w-28 flex-1 cursor-pointer accent-[var(--color-accent)] disabled:cursor-not-allowed disabled:opacity-45"
            />
            <span className="shrink-0 text-xs font-semibold tabular-nums text-fg-2">
              {serverSelectedIndex + 1}/{serverFrames.length}
            </span>
          </div>

          <div className="flex gap-1.5 overflow-x-auto pb-1">
            {serverFrames.map((item, index) => {
              const selected = index === serverSelectedIndex;
              const isCurrent = item.revision === serverCurrentRevision;
              return (
                <button
                  key={item.revision}
                  ref={selected ? activeTileRef : undefined}
                  type="button"
                  disabled={interactionLocked}
                  aria-pressed={selected}
                  onClick={() => selectServerByIndex(index)}
                  onKeyDown={handleServerKeyDown}
                  className={cx(
                    "flex min-h-11 shrink-0 flex-col items-center justify-center rounded-lg px-3 py-1.5 text-center transition-colors motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                    selected
                      ? "bg-accent-soft/45 text-fg ring-2 ring-accent"
                      : "bg-panel text-fg-2 hover:bg-raised hover:text-fg",
                  )}
                >
                  <span className="inline-flex items-center gap-1 text-xs font-semibold tabular-nums">
                    <Cloud size={12} aria-hidden="true" />
                    #{item.revision}
                  </span>
                  <span className="text-xs tabular-nums text-fg-3">
                    {isCurrent ? bt("현재", "Current") : formatShortTime(item.createdAt)}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <p className="min-w-0 flex-1 truncate text-xs font-medium tabular-nums text-fg-2">
              #{activeServerFrame.revision} · {formatShortTime(activeServerFrame.createdAt)}
            </p>
            <div className="flex shrink-0 items-center gap-1.5">
              {isServerOlderPreview ? (
                <button
                  type="button"
                  disabled={interactionLocked}
                  onClick={() => onSelectServerRevisionNumber(null)}
                  className="inline-flex min-h-11 items-center rounded-lg bg-panel px-3 text-xs font-semibold text-fg-2 transition-colors hover:bg-raised hover:text-fg motion-reduce:transition-none [word-break:keep-all] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  {bt("최신으로", "Latest")}
                </button>
              ) : null}
              <button
                type="button"
                disabled={interactionLocked || activeServerFrame.revision === serverCurrentRevision}
                onClick={() => onReviewServerRevision(activeServerFrame)}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-accent px-3 text-xs font-semibold text-on-accent transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-45 motion-reduce:transition-none [word-break:keep-all] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <History size={13} aria-hidden="true" />
                {bt("선택 버전 검토", "Review selected")}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
