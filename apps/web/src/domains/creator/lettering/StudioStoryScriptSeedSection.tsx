/**
 * 스토리 에디터 접이식 `[컷 N]` 대본 시드 · 양방향 역동기화 · 기획 리빙 스펙 Diff 연동 섹션.
 */
import { ArrowLeftRight, Compass, FileText, Layers } from "lucide-react";
import type { ReactElement } from "react";

import { cn } from "@/shared/lib/utils";

const INTERACTIVE_TRANSITION =
  "transition-[background-color,border-color,color,transform] duration-150 motion-reduce:transition-none motion-reduce:transform-none";

const FOCUS_RING =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

export interface StudioStoryScriptSeedSectionProps {
  readonly open: boolean;
  readonly onToggleOpen: (open: boolean) => void;
  readonly scriptDraft: string;
  readonly onChangeScriptDraft: (next: string) => void;
  readonly disabled: boolean;
  readonly hasSeedResult: boolean;
  readonly syncToPlanningSpec: boolean;
  readonly onToggleSyncToPlanningSpec: (checked: boolean) => void;
  readonly onSeedScript: () => void;
  readonly onSyncCanvasBackToScript: () => void;
  readonly onReconcileSeedWithCanvasEdits: () => void;
}

export function StudioStoryScriptSeedSection({
  open,
  onToggleOpen,
  scriptDraft,
  onChangeScriptDraft,
  disabled,
  hasSeedResult,
  syncToPlanningSpec,
  onToggleSyncToPlanningSpec,
  onSeedScript,
  onSyncCanvasBackToScript,
  onReconcileSeedWithCanvasEdits,
}: StudioStoryScriptSeedSectionProps): ReactElement {
  return (
    <details
      open={open || undefined}
      onToggle={(event) => onToggleOpen(event.currentTarget.open)}
      className="rounded-xl border border-line bg-card px-3 py-2"
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 text-xs font-bold text-fg-2">
        <FileText size={14} aria-hidden className="text-accent" />
        <span>대본([컷 N])에서 컷·말풍선 자동 시드 및 양방향 동기화</span>
      </summary>
      <div className="mt-2 flex flex-col gap-2 pb-1">
        <label className="sr-only" htmlFor="story-script-seed-textarea">
          대본 입력
        </label>
        <textarea
          id="story-script-seed-textarea"
          data-testid="story-script-seed-textarea"
          rows={4}
          value={scriptDraft}
          disabled={disabled}
          onChange={(event) => onChangeScriptDraft(event.target.value)}
          placeholder={"[컷 1 - 로우 앵글]\n민수·서연: 같이 가자!\n나레이션: 비가 쏟아지기 시작했다."}
          className={cn(
            "w-full rounded-lg border border-line bg-panel p-2.5 text-xs leading-relaxed text-fg placeholder:text-fg-3",
            FOCUS_RING,
          )}
        />
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={disabled || scriptDraft.trim().length === 0}
            onClick={onSeedScript}
            className={cn(
              "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg bg-accent px-3.5 text-xs font-bold text-on-accent disabled:opacity-40",
              INTERACTIVE_TRANSITION,
              FOCUS_RING,
            )}
          >
            <Compass size={14} aria-hidden />
            <span>대본으로 컷·말풍선 시드</span>
          </button>
          {hasSeedResult ? (
            <>
              <label className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-panel px-2.5 text-xs font-medium text-fg-2">
                <input
                  type="checkbox"
                  data-testid="story-editor-reverse-sync-spec-toggle"
                  checked={syncToPlanningSpec}
                  disabled={disabled}
                  onChange={(event) => onToggleSyncToPlanningSpec(event.target.checked)}
                  className="size-4 accent-accent"
                />
                <span>기획·리빙 스펙 Diff 함께 연동</span>
              </label>
              <button
                type="button"
                disabled={disabled}
                data-testid="story-editor-sync-canvas-to-script-btn"
                onClick={onSyncCanvasBackToScript}
                className={cn(
                  "inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-panel px-3 text-xs font-semibold text-fg-2 hover:bg-raised hover:text-fg",
                  INTERACTIVE_TRANSITION,
                  FOCUS_RING,
                )}
              >
                <ArrowLeftRight size={13} aria-hidden />
                <span>캔버스 수정 대사를 대본으로 역동기화</span>
              </button>
              <button
                type="button"
                disabled={disabled || scriptDraft.trim().length === 0}
                data-testid="story-editor-reconcile-seed-btn"
                onClick={onReconcileSeedWithCanvasEdits}
                className={cn(
                  "inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-accent bg-panel px-3 text-xs font-semibold text-fg hover:bg-raised",
                  INTERACTIVE_TRANSITION,
                  FOCUS_RING,
                )}
              >
                <Layers size={13} aria-hidden className="text-accent" />
                <span>수동 수정 보존하며 대본 재시드</span>
              </button>
            </>
          ) : null}
        </div>
      </div>
    </details>
  );
}
