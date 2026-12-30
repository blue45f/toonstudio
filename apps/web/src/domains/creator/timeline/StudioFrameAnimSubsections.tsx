import { Download, Square } from "lucide-react";
import { useLayoutEffect, useRef } from "react";

import {
  FRAME_ANIM_EXPORT_SCALE_PRESETS,
  FRAME_ANIM_LOOP_COUNT_PRESETS,
  GIF_DITHER_PRESETS,
  type GifDitherMode,
} from "../export/studio-frame-animation-export";

import {
  FRAME_ANIM_FORMAT_OPTIONS,
  formatFrameAnimSeconds,
  type StudioFrameAnimExportFormat,
} from "./frame-animation-panel-helpers";

import type { StudioAnimFrame } from "./frame-animation";
import type { ReactNode } from "react";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { cn } from "@/shared/lib/utils";

export function StudioFrameAnimFilmstrip({
  frames,
  highlightId,
  onActiveFrameChange,
}: {
  readonly frames: readonly StudioAnimFrame[];
  readonly highlightId: string | undefined;
  readonly onActiveFrameChange: (frameId: string) => void;
}) {
  const strip = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const list = strip.current;
    const current = list?.querySelector<HTMLButtonElement>('[aria-selected="true"]');
    if (!list || !current) return;
    // 바깥 패널을 움직이지 않고 재생 중인 칸만 가로로 따라간다.
    const viewport = list.getBoundingClientRect();
    const frame = current.getBoundingClientRect();
    if (frame.left < viewport.left) list.scrollLeft += frame.left - viewport.left;
    else if (frame.right > viewport.right) list.scrollLeft += frame.right - viewport.right;
  }, [highlightId]);
  return (
    <div ref={strip} className="flex gap-1.5 overflow-x-auto pb-1" role="listbox" aria-label="프레임 목록" aria-orientation="horizontal">
      {frames.map((frame, index) => {
        const isHighlighted = frame.id === highlightId;
        return (
          <div key={frame.id} className="relative shrink-0">
            <button
              type="button"
              role="option"
              tabIndex={isHighlighted ? 0 : -1}
              aria-selected={isHighlighted}
              onClick={() => onActiveFrameChange(frame.id)}
              onKeyDown={event => {
                if (event.nativeEvent.isComposing || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
                const next = event.key === "Home" ? 0 : event.key === "End" ? frames.length - 1
                  : event.key === "ArrowRight" ? index + 1 : event.key === "ArrowLeft" ? index - 1 : null;
                if (next === null) return;
                event.preventDefault();
                event.stopPropagation();
                const target = frames[next];
                if (!target) return;
                strip.current?.querySelectorAll<HTMLButtonElement>('[role="option"]')[next]?.focus({ preventScroll: true });
                onActiveFrameChange(target.id);
              }}
              title={`프레임 ${index + 1}`}
              className={cn(
                "block size-14 overflow-hidden rounded-lg border-2 bg-card/40 transition-colors focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-fg",
                isHighlighted ? "border-accent" : "border-line hover:border-line-strong",
              )}
            >
              <img src={frame.src} alt={`프레임 ${index + 1}`} className="size-full object-contain" draggable={false} />
            </button>
            <span className="pointer-events-none absolute left-0.5 top-0.5 rounded bg-canvas/80 px-1 text-xs font-semibold tabular-nums text-fg-3">
              {index + 1}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export function StudioFrameAnimExportForm({
  format,
  onFormatChange,
  scaleId,
  onScaleIdChange,
  loopId,
  onLoopIdChange,
  ditherId,
  onDitherIdChange,
  transparentBg,
  onTransparentBgChange,
  background,
  onBackgroundChange,
  durationSec,
  loopDurationMs,
  exporting,
  preparing,
  supported,
  progressPct,
  statusLabel,
  unsupportedNotice,
  error,
  doneMsg,
  onCancel,
  onExport,
}: {
  readonly format: StudioFrameAnimExportFormat;
  readonly onFormatChange: (next: StudioFrameAnimExportFormat) => void;
  readonly scaleId: string;
  readonly onScaleIdChange: (next: string) => void;
  readonly loopId: string;
  readonly onLoopIdChange: (next: string) => void;
  readonly ditherId: GifDitherMode;
  readonly onDitherIdChange: (next: GifDitherMode) => void;
  readonly transparentBg: boolean;
  readonly onTransparentBgChange: (next: boolean) => void;
  readonly background: string;
  readonly onBackgroundChange: (next: string) => void;
  readonly durationSec: number;
  readonly loopDurationMs: number;
  readonly exporting: boolean;
  readonly preparing: boolean;
  readonly supported: boolean;
  readonly progressPct: number;
  readonly statusLabel: string;
  readonly unsupportedNotice: ReactNode;
  readonly error: string | null;
  readonly doneMsg: string | null;
  readonly onCancel: () => void;
  readonly onExport: () => void;
}) {
  return (
    <div className="flex flex-col gap-2.5 border-t border-line px-2.5 py-2.5">
      <label className="flex flex-col gap-1 text-xs text-fg-2">
        포맷
        <select
          value={format}
          onChange={(e) => onFormatChange(e.target.value as StudioFrameAnimExportFormat)}
          disabled={exporting}
          className="h-8 rounded-lg border border-line bg-canvas px-2 text-xs text-fg outline-none focus:border-accent/50 disabled:opacity-50"
        >
          {FRAME_ANIM_FORMAT_OPTIONS.map((option) => (
            <option key={option.id} value={option.id}>
              {option.label}
            </option>
          ))}
        </select>
      </label>

      <p className="text-xs text-fg-3">
        {format === "webm"
          ? `약 ${formatFrameAnimSeconds(durationSec)} 분량으로 내보내요.`
          : `한 루프 ${formatFrameAnimSeconds(loopDurationMs / 1000)} — 무한 반복으로 저장돼요.`}
      </p>

      <label className="flex flex-col gap-1 text-xs text-fg-2">
        화질
        <select
          value={scaleId}
          onChange={(e) => onScaleIdChange(e.target.value)}
          disabled={exporting}
          className="h-8 rounded-lg border border-line bg-canvas px-2 text-xs text-fg outline-none focus:border-accent/50 disabled:opacity-50"
        >
          {FRAME_ANIM_EXPORT_SCALE_PRESETS.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
      </label>

      {format === "webm" && (
        <label className="flex flex-col gap-1 text-xs text-fg-2">
          반복 횟수
          <select
            value={loopId}
            onChange={(e) => onLoopIdChange(e.target.value)}
            disabled={exporting}
            className="h-8 rounded-lg border border-line bg-canvas px-2 text-xs text-fg outline-none focus:border-accent/50 disabled:opacity-50"
          >
            {FRAME_ANIM_LOOP_COUNT_PRESETS.map((l) => (
              <option key={l.id} value={l.id}>
                {l.label}
              </option>
            ))}
          </select>
        </label>
      )}

      {format === "gif" && (
        <label className="flex flex-col gap-1 text-xs text-fg-2 [word-break:keep-all]">
          색상 점묘 보정 (256색을 점으로 섞어 부드럽게 표현)
          <select
            value={ditherId}
            onChange={(e) => onDitherIdChange(e.target.value as GifDitherMode)}
            disabled={exporting}
            className="h-8 rounded-lg border border-line bg-canvas px-2 text-xs text-fg outline-none focus:border-accent/50 disabled:opacity-50"
          >
            {GIF_DITHER_PRESETS.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.label}
              </option>
            ))}
          </select>
        </label>
      )}

      {format !== "webm" && (
        <label className="flex cursor-pointer items-center gap-1.5 text-xs text-fg-2">
          <input
            type="checkbox"
            checked={transparentBg}
            onChange={(e) => onTransparentBgChange(e.target.checked)}
            disabled={exporting}
            className="size-3.5 cursor-pointer accent-[var(--color-accent)]"
          />
          투명 배경으로 내보내기
        </label>
      )}

      {(format === "webm" || !transparentBg) && (
        <label className="flex items-center justify-between gap-2 text-xs text-fg-2">
          {format === "webm" ? "배경색 (WebM은 투명 배경을 지원하지 않아요)" : "배경색"}
          <input
            type="color"
            value={background}
            onChange={(e) => onBackgroundChange(e.target.value)}
            disabled={exporting}
            className="h-7 w-10 cursor-pointer rounded border border-line bg-canvas disabled:opacity-50"
          />
        </label>
      )}

      {exporting && (
        <div className="rounded-lg border border-line bg-panel/40 px-2 py-1.5">
          <div className="flex items-center justify-between text-xs text-fg-2">
            <span aria-live="polite">{statusLabel}</span>
            <span className="numeral">{progressPct}%</span>
          </div>
          <div
            role="progressbar"
            aria-label="애니메이션 내보내기 진행률"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progressPct}
            className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-raised"
          >
            <div
              className="h-full rounded-full bg-accent transition-[width] duration-150"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      )}

      {unsupportedNotice}
      {error && <p className="text-xs text-bad">{error}</p>}
      {doneMsg && !error && <p className="text-xs text-good">{doneMsg}</p>}

      <div className="flex items-center justify-end gap-2">
        {exporting && (
          <button
            type="button"
            onClick={onCancel}
            disabled={preparing}
            className={buttonClass({ size: "sm", variant: "outline", className: "gap-1.5" })}
          >
            <Square size={13} />
            취소
          </button>
        )}
        <button
          type="button"
          onClick={onExport}
          disabled={exporting || !supported}
          className={buttonClass({ size: "sm", variant: "solid", className: "gap-1.5" })}
        >
          <Download size={14} />
          {format === "webm" ? "영상 내보내기" : format === "gif" ? "GIF 내보내기" : format === "webp" ? "WebP 내보내기" : "APNG 내보내기"}
        </button>
      </div>
    </div>
  );
}
