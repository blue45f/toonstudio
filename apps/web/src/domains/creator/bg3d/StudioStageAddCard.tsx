import { Plus, Replace } from "lucide-react";

import { StudioStageIllustration } from "./StudioStageIllustration";
import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

interface Props {
  readonly replaceTarget?: string;
  readonly testId: string;
  readonly label: string;
  readonly caption: string;
  readonly thumbnail?: string;
  readonly layers?: readonly string[];
  readonly disabled: boolean;
  readonly onAdd: () => void;
  readonly onPreview?: () => void;
  readonly previewing?: boolean;
}

/** 미리보기를 불러오지 못해도 이름과 추가 동작은 남긴다. */
export function StudioStageAddCard({ testId, label, caption, thumbnail, layers, disabled, onAdd, replaceTarget, onPreview, previewing }: Props) {
  const bt = useBilingual("StudioStageAddCard");
  return (
    <button type="button" disabled={disabled} data-testid={testId}
      onFocus={onPreview} onPointerEnter={event => { if (event.pointerType === "mouse") onPreview?.(); }}
      data-stage-previewing={previewing || undefined}
      aria-label={replaceTarget
        ? bt(`${replaceTarget} 교체 · ${label} · ${caption}`, `Replace ${replaceTarget} with ${label} · ${caption}`)
        : bt(`${label} 추가 · ${caption}`, `Add ${label} · ${caption}`)}
      className={cn(
        "group relative flex min-h-11 min-w-0 flex-col overflow-hidden rounded-xl border border-line bg-card text-left",
        previewing && "ring-2 ring-inset ring-accent",
        "transition-colors hover:border-accent hover:bg-accent-soft/30 focus-visible:border-accent disabled:opacity-50",
        "[overflow-wrap:anywhere] [word-break:keep-all]", STUDIO_FOCUS_RING,
      )}
      onClick={onAdd}>
      {thumbnail && <StudioStageIllustration source={thumbnail} layers={layers} />}
      <span className="flex w-full flex-1 items-center justify-between gap-1 px-2.5 py-2">
        <span className="grid min-w-0 gap-0.5">
          <strong className="text-sm font-semibold leading-snug text-fg">{label}</strong>
          <span className="text-xs leading-normal text-fg-2">{caption}</span>
        </span>
        <span className="shrink-0 rounded-full bg-accent-soft p-1 text-accent group-hover:bg-accent group-hover:text-on-accent">
          {replaceTarget ? <Replace size={14} aria-hidden /> : <Plus size={14} aria-hidden />}
        </span>
      </span>
    </button>
  );
}
