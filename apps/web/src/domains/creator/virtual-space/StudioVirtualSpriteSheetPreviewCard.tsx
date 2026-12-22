import { Crosshair, Layers, Pause, Play, SkipBack, SkipForward } from "lucide-react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import {
  STUDIO_MOTION_KINDS,
  STUDIO_MOTION_PROFILES,
  type StudioMotionKind,
} from "./studio-virtual-space-character-motion";
import type { StudioSpriteDirection } from "./studio-virtual-space-sprite";
import type { StudioSpriteSheetConfig } from "./studio-virtual-space-sprite-sheet";
import {
  SPRITE_LAB_DIRECTIONS,
  SPRITE_LAB_PLAYBACK_SPEEDS,
  SPRITE_LAB_PREVIEW_SIZE,
  spriteLabChipClass,
  type SpriteLabPlaybackSpeed,
  type SpriteLabTreadmillSurface,
} from "./studio-virtual-sprite-sheet-lab-canvas";
import { StudioSpriteSheetTreadmillControls } from "./StudioVirtualSpriteSheetLabSections";

export function StudioVirtualSpriteSheetPreviewCard({
  canvasRef,
  draft,
  activeCell,
  motionKind,
  direction,
  paused,
  lockedColumn,
  playbackSpeed,
  onionSkin,
  showPivotGuide,
  treadmillSurface,
  onPreviewPointerDown,
  onPreviewPointerMove,
  onPreviewPointerUp,
  onTransportKeyDown,
  onStepFrame,
  onTogglePlay,
  onToggleOnionSkin,
  onTogglePivotGuide,
  onScrubFrame,
  onSelectPlaybackSpeed,
  onSelectTreadmillSurface,
  onSelectDirection,
  onRequestMotion,
}: {
  readonly canvasRef: React.RefObject<HTMLCanvasElement | null>;
  readonly draft: StudioSpriteSheetConfig;
  readonly activeCell: { readonly row: number; readonly column: number };
  readonly motionKind: StudioMotionKind;
  readonly direction: StudioSpriteDirection;
  readonly paused: boolean;
  readonly lockedColumn: number | null;
  readonly playbackSpeed: SpriteLabPlaybackSpeed;
  readonly onionSkin: boolean;
  readonly showPivotGuide: boolean;
  readonly treadmillSurface: SpriteLabTreadmillSurface;
  readonly onPreviewPointerDown: (event: React.PointerEvent<HTMLCanvasElement>) => void;
  readonly onPreviewPointerMove: (event: React.PointerEvent<HTMLCanvasElement>) => void;
  readonly onPreviewPointerUp: (event: React.PointerEvent<HTMLCanvasElement>) => void;
  readonly onTransportKeyDown: (event: React.KeyboardEvent<HTMLDivElement>) => void;
  readonly onStepFrame: (delta: -1 | 1) => void;
  readonly onTogglePlay: () => void;
  readonly onToggleOnionSkin: () => void;
  readonly onTogglePivotGuide: () => void;
  readonly onScrubFrame: (frameIndex: number) => void;
  readonly onSelectPlaybackSpeed: (speed: SpriteLabPlaybackSpeed) => void;
  readonly onSelectTreadmillSurface: (surface: SpriteLabTreadmillSurface) => void;
  readonly onSelectDirection: (dir: StudioSpriteDirection) => void;
  readonly onRequestMotion: (kind: StudioMotionKind) => void;
}): React.ReactElement {
  const bt = useBilingual("StudioVirtualSpriteSheetCustomizer");

  return (
    <div className="space-y-2.5 rounded-xl bg-panel p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold text-fg">
          {bt("실시간 미리보기 · 프레임 검수", "Live preview · Frame inspector")}
        </span>
        <span className="font-mono text-xs text-accent tabular-nums" data-testid="sprite-lab-active-cell-readout">
          R{activeCell.row + 1} · F{activeCell.column + 1}/{draft.framesPerDirection}
        </span>
      </div>

      <div className="flex flex-wrap items-start gap-3">
        <div className="flex flex-col items-center gap-1.5">
          <canvas
            ref={canvasRef}
            width={SPRITE_LAB_PREVIEW_SIZE}
            height={SPRITE_LAB_PREVIEW_SIZE}
            role="img"
            aria-label={bt("스프라이트 애니메이션 미리보기", "Sprite animation preview")}
            data-treadmill-surface={treadmillSurface}
            onPointerDown={onPreviewPointerDown}
            onPointerMove={onPreviewPointerMove}
            onPointerUp={onPreviewPointerUp}
            onPointerCancel={onPreviewPointerUp}
            className={`rounded-xl border border-line bg-card ${showPivotGuide ? "cursor-move" : ""}`}
          />
          <p className="text-xs text-fg-2">
            {bt(STUDIO_MOTION_PROFILES[motionKind].labelKo, STUDIO_MOTION_PROFILES[motionKind].labelEn)}
            {" · "}
            {bt(
              SPRITE_LAB_DIRECTIONS.find((item) => item.key === direction)?.ko ?? "",
              SPRITE_LAB_DIRECTIONS.find((item) => item.key === direction)?.en ?? "",
            )}
            {showPivotGuide ? ` · ${bt("드래그로 발끝 피벗 미세 이동", "Drag to fine-tune pivot")}` : ""}
          </p>
        </div>

        <div className="min-w-0 flex-1 space-y-2.5">
          <div
            role="toolbar"
            aria-label={bt("프레임 재생 제어 (좌우 화살표로 프레임 이동)", "Frame playback transport")}
            onKeyDown={onTransportKeyDown}
            className="flex flex-wrap items-center gap-1.5"
          >
            <button
              type="button"
              data-testid="sprite-lab-step-prev-btn"
              aria-label={bt("이전 프레임", "Previous frame")}
              onClick={() => onStepFrame(-1)}
              className={spriteLabChipClass(false)}
            >
              <SkipBack size={14} aria-hidden />
            </button>
            <button
              type="button"
              data-testid="sprite-lab-play-toggle-btn"
              aria-pressed={paused}
              onClick={onTogglePlay}
              className={spriteLabChipClass(paused)}
            >
              {paused ? <Play size={14} aria-hidden /> : <Pause size={14} aria-hidden />}
              {paused ? bt("재생", "Play") : bt("일시정지", "Pause")}
            </button>
            <button
              type="button"
              data-testid="sprite-lab-step-next-btn"
              aria-label={bt("다음 프레임", "Next frame")}
              onClick={() => onStepFrame(1)}
              className={spriteLabChipClass(false)}
            >
              <SkipForward size={14} aria-hidden />
            </button>
            <button
              type="button"
              data-testid="sprite-lab-onion-skin-btn"
              aria-pressed={onionSkin}
              onClick={onToggleOnionSkin}
              className={spriteLabChipClass(onionSkin)}
            >
              <Layers size={14} aria-hidden />
              {bt("어니언 스킨", "Onion skin")}
            </button>
            <button
              type="button"
              data-testid="sprite-lab-pivot-guide-btn"
              aria-pressed={showPivotGuide}
              onClick={onTogglePivotGuide}
              className={spriteLabChipClass(showPivotGuide)}
            >
              <Crosshair size={14} aria-hidden />
              {bt("피벗 십자선", "Pivot guide")}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="flex min-w-36 flex-1 items-center gap-2 text-xs text-fg-2">
              <span className="shrink-0 font-medium">{bt("프레임", "Frame")}</span>
              <input
                type="range"
                min={0}
                max={Math.max(0, draft.framesPerDirection - 1)}
                step={1}
                value={lockedColumn ?? activeCell.column}
                aria-label={bt("프레임 스크러버", "Frame scrubber")}
                data-testid="sprite-lab-frame-scrubber"
                onChange={(event) => onScrubFrame(Number(event.target.value))}
                className="min-h-11 flex-1 accent-current"
              />
            </label>
            <div className="flex items-center gap-1" role="group" aria-label={bt("재생 배속", "Playback speed")}>
              {SPRITE_LAB_PLAYBACK_SPEEDS.map((spd) => (
                <button
                  key={spd}
                  type="button"
                  aria-pressed={playbackSpeed === spd}
                  onClick={() => onSelectPlaybackSpeed(spd)}
                  className={`min-h-11 rounded-xl border px-2.5 font-mono text-xs font-semibold tabular-nums transition-colors ${
                    playbackSpeed === spd
                      ? "border-accent bg-accent-soft text-accent"
                      : "border-line bg-card text-fg-2 hover:text-fg"
                  }`}
                >
                  {spd}×
                </button>
              ))}
            </div>
          </div>

          <StudioSpriteSheetTreadmillControls surface={treadmillSurface} onSelectSurface={onSelectTreadmillSurface} />

          <div>
            <span className="mb-1 block text-xs font-semibold text-fg">{bt("방향", "Direction")}</span>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label={bt("방향", "Direction")}>
              {SPRITE_LAB_DIRECTIONS.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  aria-pressed={direction === item.key}
                  onClick={() => onSelectDirection(item.key)}
                  className={spriteLabChipClass(direction === item.key)}
                >
                  {bt(item.ko, item.en)}
                </button>
              ))}
            </div>
          </div>

          <div>
            <span className="mb-1 block text-xs font-semibold text-fg">{bt("모션", "Motion")}</span>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label={bt("모션", "Motion")}>
              {STUDIO_MOTION_KINDS.map((kind) => (
                <button
                  key={kind}
                  type="button"
                  aria-pressed={motionKind === kind}
                  onClick={() => onRequestMotion(kind)}
                  className={spriteLabChipClass(motionKind === kind)}
                >
                  {bt(STUDIO_MOTION_PROFILES[kind].labelKo, STUDIO_MOTION_PROFILES[kind].labelEn)}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
