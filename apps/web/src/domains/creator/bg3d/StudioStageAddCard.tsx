import { Plus, Replace } from "lucide-react";
import type { ReactElement } from "react";

import { StudioStageIllustration } from "./StudioStageIllustration";
import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

interface Props {
  readonly replaceTarget?: string;
  readonly testId: string;
  readonly label: string;
  readonly caption: string;
  readonly thumbnail?: string | ReactElement;
  readonly layers?: readonly string[];
  readonly compact?: boolean;
  readonly horizontal?: boolean;
  readonly compactLabel?: string;
  readonly disabled: boolean;
  readonly onAdd: () => void;
  readonly onPreview?: () => void;
  readonly previewing?: boolean;
}

/** 미리보기를 불러오지 못해도 이름과 추가 동작은 남긴다. */
export function StudioStageAddCard({ testId, label, caption, thumbnail, layers, compact, horizontal, compactLabel, disabled, onAdd, replaceTarget, onPreview, previewing }: Props) {
  const bt = useBilingual("StudioStageAddCard");
  return (
    <button type="button" disabled={disabled} data-testid={testId}
      onFocus={onPreview} onPointerEnter={event => { if (event.pointerType === "mouse") onPreview?.(); }}
      data-stage-previewing={previewing || undefined}
      aria-label={replaceTarget
        ? bt(`${replaceTarget} 교체 · ${label} · ${caption}`, `Replace ${replaceTarget} with ${label} · ${caption}`)
        : bt(`${label} 추가 · ${caption}`, `Add ${label} · ${caption}`)}
      className={cn(
        "group relative flex min-h-11 overflow-hidden rounded-xl border border-line bg-card text-left",
        compact ? "min-w-11 touch-manipulation flex-col items-center gap-1 p-1 text-center"
          : horizontal ? "min-w-0 items-center" : "min-w-0 flex-col",
        previewing && "ring-2 ring-inset ring-accent",
        "transition-colors hover:border-accent hover:bg-accent-soft/30 focus-visible:border-accent disabled:opacity-50",
        "[overflow-wrap:anywhere] [word-break:keep-all]", STUDIO_FOCUS_RING,
      )}
      onClick={onAdd}>
      {thumbnail && (typeof thumbnail !== "string" ? thumbnail : horizontal
        ? <span className="w-[36%] max-w-40 shrink-0"><StudioStageIllustration source={thumbnail} layers={layers} /></span>
        : <StudioStageIllustration source={thumbnail} layers={layers} compact={compact} />)}
      <span className={cn("flex min-w-0 flex-1 items-center justify-between gap-1", compact ? "min-w-0 items-start justify-center" : "w-full px-2.5 py-2")}>
        <span className="grid min-w-0 gap-0.5">
          <strong className={cn("font-semibold text-fg", compact ? "text-xs" : "text-sm leading-snug")}>
            {compactLabel && compactLabel !== label ? <>
              <span className="@[330px]:hidden">{compactLabel}</span>
              <span className="hidden @[330px]:inline">{label}</span>
            </> : label}
          </strong>
          <span className={compact ? "sr-only" : "text-xs leading-normal text-fg-2"}>{caption}</span>
        </span>
        {!compact && <span className="shrink-0 rounded-full bg-accent-soft p-1 text-accent group-hover:bg-accent group-hover:text-on-accent">
          {replaceTarget ? <Replace size={14} aria-hidden /> : <Plus size={14} aria-hidden />}
        </span>}
      </span>
    </button>
  );
}
