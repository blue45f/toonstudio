/**
 * StudioStoryEditorBalloonActionBar.tsx
 *
 * 스토리 에디터 상단 말풍선 기하·시선·효과음·집중선/스피드선·조명 분위기·사선 프레임·전환 브리지·다국어 액션 바.
 */
import {
  ArrowDownUp,
  Crosshair,
  Eye,
  GitMerge,
  Globe2,
  Scan,
  Sparkles,
  SplitSquareVertical,
  SunMoon,
  Volume2,
} from "lucide-react";
import type { ReactElement } from "react";

import {
  BUBBLE_REFLOW_LOCALES,
  LOCALE_TYPOGRAPHY_PROFILES,
  type BubbleReflowLocale,
} from "./multilingual-bubble-reflow-solver";
import type { DialogueReplaceScope } from "./studio-dialogue-batch";

import { cn } from "@/shared/lib/utils";

const INTERACTIVE_TRANSITION =
  "transition-[background-color,border-color,color,transform] duration-150 motion-reduce:transition-none motion-reduce:transform-none";

const FOCUS_RING =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

export interface StudioStoryEditorBalloonActionBarProps {
  readonly scope: DialogueReplaceScope;
  readonly disabled?: boolean;
  readonly onChangeScope: (next: DialogueReplaceScope) => void;
  readonly onAutoSnapTails: () => void;
  readonly onMergeDoubleLobe: () => void;
  readonly onSplitDoubleLobe: () => void;
  readonly onStaggerEyeFlow: () => void;
  readonly onAutoStyleSfx: () => void;
  readonly onAutoStyleKineticLines: () => void;
  readonly onAutoStyleLighting: () => void;
  readonly onAutoStyleSlantGutter: () => void;
  readonly onAutoStyleGutterTransitions: () => void;
  readonly onLocaleReflowSnap: (locale: BubbleReflowLocale) => void;
}

export function StudioStoryEditorBalloonActionBar({
  scope,
  disabled = false,
  onChangeScope,
  onAutoSnapTails,
  onMergeDoubleLobe,
  onSplitDoubleLobe,
  onStaggerEyeFlow,
  onAutoStyleSfx,
  onAutoStyleKineticLines,
  onAutoStyleLighting,
  onAutoStyleSlantGutter,
  onAutoStyleGutterTransitions,
  onLocaleReflowSnap,
}: StudioStoryEditorBalloonActionBarProps): ReactElement {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={disabled}
            data-testid="story-editor-autosnap-tails-btn"
            onClick={onAutoSnapTails}
            className={cn(
              "inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-accent/60 bg-card px-3 text-xs font-semibold text-fg hover:bg-raised",
              INTERACTIVE_TRANSITION,
              FOCUS_RING,
            )}
          >
            <Crosshair size={14} aria-hidden className="text-accent" />
            <span>말풍선 꼬리 화자 자동 스냅</span>
          </button>

          <button
            type="button"
            disabled={disabled}
            data-testid="story-editor-merge-double-lobe-btn"
            onClick={onMergeDoubleLobe}
            className={cn(
              "inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg hover:bg-raised",
              INTERACTIVE_TRANSITION,
              FOCUS_RING,
            )}
          >
            <GitMerge size={14} aria-hidden className="text-accent" />
            <span>연속 대사 이중말풍선 병합</span>
          </button>

          <button
            type="button"
            disabled={disabled}
            data-testid="story-editor-split-double-lobe-btn"
            onClick={onSplitDoubleLobe}
            className={cn(
              "inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg-2 hover:bg-raised hover:text-fg",
              INTERACTIVE_TRANSITION,
              FOCUS_RING,
            )}
          >
            <SplitSquareVertical size={14} aria-hidden className="text-accent" />
            <span>이중말풍선 분할</span>
          </button>

          <button
            type="button"
            disabled={disabled}
            data-testid="story-editor-stagger-eyeflow-btn"
            onClick={onStaggerEyeFlow}
            className={cn(
              "inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg-2 hover:bg-raised hover:text-fg",
              INTERACTIVE_TRANSITION,
              FOCUS_RING,
            )}
          >
            <Eye size={14} aria-hidden className="text-accent" />
            <span>S-커브 시선 스태거</span>
          </button>

          <button
            type="button"
            disabled={disabled}
            data-testid="story-editor-autostyle-sfx-btn"
            onClick={onAutoStyleSfx}
            className={cn(
              "inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg-2 hover:bg-raised hover:text-fg",
              INTERACTIVE_TRANSITION,
              FOCUS_RING,
            )}
          >
            <Volume2 size={14} aria-hidden className="text-accent" />
            <span>곡선 효과음 연출·추천 추가</span>
          </button>

          <button
            type="button"
            disabled={disabled}
            data-testid="story-editor-autostyle-kinetic-btn"
            onClick={onAutoStyleKineticLines}
            className={cn(
              "inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg-2 hover:bg-raised hover:text-fg",
              INTERACTIVE_TRANSITION,
              FOCUS_RING,
            )}
          >
            <Sparkles size={14} aria-hidden className="text-accent" />
            <span>집중선·스피드선 자동 연출</span>
          </button>

          <button
            type="button"
            disabled={disabled}
            data-testid="story-editor-autostyle-lighting-btn"
            onClick={onAutoStyleLighting}
            className={cn(
              "inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg-2 hover:bg-raised hover:text-fg",
              INTERACTIVE_TRANSITION,
              FOCUS_RING,
            )}
          >
            <SunMoon size={14} aria-hidden className="text-accent" />
            <span>조명 분위기·명도비 자동 연출</span>
          </button>

          <button
            type="button"
            disabled={disabled}
            data-testid="story-editor-autostyle-slant-btn"
            onClick={onAutoStyleSlantGutter}
            className={cn(
              "inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg-2 hover:bg-raised hover:text-fg",
              INTERACTIVE_TRANSITION,
              FOCUS_RING,
            )}
          >
            <Scan size={14} aria-hidden className="text-accent" />
            <span>사선 컷·여백 리듬 자동 연출</span>
          </button>

          <button
            type="button"
            disabled={disabled}
            data-testid="story-editor-autostyle-transition-btn"
            onClick={onAutoStyleGutterTransitions}
            className={cn(
              "inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg-2 hover:bg-raised hover:text-fg",
              INTERACTIVE_TRANSITION,
              FOCUS_RING,
            )}
          >
            <ArrowDownUp size={14} aria-hidden className="text-accent" />
            <span>컷 간 전환 브리지 자동 연출</span>
          </button>
        </div>

        <div role="group" aria-label="검색 범위" className="inline-flex gap-1">
          <button
            type="button"
            aria-pressed={scope === "all"}
            disabled={disabled}
            onClick={() => onChangeScope("all")}
            className={cn(
              "min-h-11 rounded-lg border px-3 text-xs font-semibold",
              INTERACTIVE_TRANSITION,
              FOCUS_RING,
              scope === "all"
                ? "border-accent bg-accent text-on-accent"
                : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
            )}
          >
            전체 페이지
          </button>
          <button
            type="button"
            aria-pressed={scope === "current"}
            disabled={disabled}
            onClick={() => onChangeScope("current")}
            className={cn(
              "min-h-11 rounded-lg border px-3 text-xs font-semibold",
              INTERACTIVE_TRANSITION,
              FOCUS_RING,
              scope === "current"
                ? "border-accent bg-accent text-on-accent"
                : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
            )}
          >
            현재 페이지
          </button>
        </div>
      </div>

      <div
        role="group"
        aria-label="다국어 리플로우 및 꼬리 일괄 재스냅"
        className="flex flex-wrap items-center gap-1.5 rounded-xl border border-line bg-card px-2.5 py-1.5"
      >
        <span className="inline-flex items-center gap-1 pr-1 text-xs font-semibold text-fg-2">
          <Globe2 size={13} aria-hidden className="text-accent" />
          다국어 박스·꼬리 재스냅:
        </span>
        {BUBBLE_REFLOW_LOCALES.map((loc) => (
          <button
            key={loc}
            type="button"
            disabled={disabled}
            data-testid={`story-editor-reflow-snap-${loc}`}
            onClick={() => onLocaleReflowSnap(loc)}
            className={cn(
              "inline-flex min-h-11 items-center rounded-lg border border-line bg-panel px-2.5 text-xs font-semibold text-fg-2 hover:bg-raised hover:text-fg",
              INTERACTIVE_TRANSITION,
              FOCUS_RING,
            )}
          >
            {LOCALE_TYPOGRAPHY_PROFILES[loc].labelKo}
            {loc === "ja" ? "(세로)" : ""}
          </button>
        ))}
      </div>
    </div>
  );
}
