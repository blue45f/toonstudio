import { Box, ChevronLeft, ChevronRight, Maximize2, Plus } from "lucide-react";
import { useId } from "react";
import { createPortal } from "react-dom";

import { StudioStageIllustration } from "./StudioStageIllustration";
import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

export type StudioStagePreviewSurface = {
  readonly target: HTMLElement;
  readonly onClose: () => void;
  readonly compact?: { readonly sheet: "half" | "full"; readonly onExpand: () => void; readonly start?: HTMLElement | null } | null;
};

interface Props {
  readonly surface: StudioStagePreviewSurface;
  readonly title: string;
  readonly caption: string;
  readonly source: string;
  readonly fullSource?: string;
  readonly layers?: readonly string[];
  readonly index: number;
  readonly count: number;
  readonly showSetOnly: boolean;
  readonly busy?: boolean;
  readonly onPick: (index: number) => void;
  readonly onAdd: () => void;
}

/** 선택 전에 실제 장면의 정지 화면 한 장만 보여 준다. 모델 가져오기는 추가 명령에서 시작한다. */
export function StudioStageScenePreview({
  surface, title, caption, source, fullSource, layers, index, count, showSetOnly, busy = false, onPick, onAdd,
}: Props) {
  const bt = useBilingual("StudioStageScenePreview");
  const heading = useId();
  const fallback = bt("미리보기를 불러오지 못했어요.", "Preview unavailable.");
  const navigate = (offset: number) => onPick((index + count + offset) % count);
  const control = cn("grid size-11 shrink-0 place-items-center rounded-xl border border-line bg-card text-fg hover:bg-raised", STUDIO_FOCUS_RING);
  const step = (direction: -1 | 1) => count > 1 && (
    <button type="button" className={control}
      aria-label={direction === -1 ? bt("이전 장면 보기", "Previous scene") : bt("다음 장면 보기", "Next scene")}
      onClick={() => navigate(direction)}>
      {direction === -1 ? <ChevronLeft size={19} aria-hidden /> : <ChevronRight size={19} aria-hidden />}
    </button>
  );
  if (surface.compact) {
    const full = surface.compact.sheet === "full";
    return <>{createPortal(
      <div className={cn("absolute inset-x-0 top-0 z-40 flex min-h-11 items-center gap-1.5 bg-canvas px-2 py-2 text-fg",
        full ? "h-[72px]" : "bottom-0 items-end")}>
        {step(-1)}
        <button type="button" data-stage-compact-preview aria-label={bt("장면 크게 보기", "Enlarge scene")}
          aria-describedby={heading} onClick={surface.compact.onExpand}
          className={cn("flex min-h-11 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl text-left",
            full && "h-full", STUDIO_FOCUS_RING)}>
          <span className={cn("overflow-hidden rounded-lg", full ? "relative h-full max-w-[37%] shrink-0 aspect-[80/51]" : "absolute inset-2 -z-10")}>
            <StudioStageIllustration source={source} fullSource={fullSource} layers={layers} fallback={fallback} large />
          </span>
          <span className={cn("grid min-h-11 min-w-0 content-center gap-0.5 rounded-xl",
            !full && "bg-panel px-3 py-1 shadow-sm")}>
            <span id={heading} aria-live="polite" aria-atomic="true" className="block min-w-0">
              <strong className="block truncate text-sm font-semibold" title={title}>{title}</strong>
              <span className="flex items-center gap-1 text-xs font-medium tabular-nums text-fg-2">
                {count > 1 && <span>{index + 1} / {count}</span>}
                <Maximize2 size={13} className="ml-0.5 shrink-0" aria-hidden />
                <span>{bt("크게 보기", "Enlarge")}</span>
              </span>
            </span>
          </span>
        </button>
        {step(1)}
      </div>, surface.target,
    )}{surface.compact.start && createPortal(
      <button type="button" className="scene-assistant__primary" disabled={busy} onClick={onAdd}
        aria-label={bt(`이 장면으로 시작 · ${title}`, `Start with this scene · ${title}`)}>
        <Plus aria-hidden size={16} />{bt("이 장면으로 시작", "Start with this scene")}
      </button>, surface.compact.start,
    )}</>;
  }
  return createPortal(
    <section data-stage-scene-preview="true" aria-labelledby={heading}
      className="absolute inset-0 z-40 flex min-h-0 min-w-0 flex-col gap-2 overflow-y-auto bg-canvas p-3 [word-break:keep-all] lg:gap-3 lg:p-5">
      <header className="flex items-center gap-2">
        <h3 id={heading} className="mr-auto text-sm font-semibold text-fg">
          {showSetOnly ? bt("배경 미리보기", "Set preview") : bt("장면 미리보기", "Scene preview")}
        </h3>
        <span className="text-xs font-medium tabular-nums text-fg-2">{index + 1} / {count}</span>
        <button type="button" data-stage-preview-close className={control} aria-label={bt("빈 무대 보기", "Show the empty stage")}
          title={bt("빈 무대 보기", "Show the empty stage")} onClick={surface.onClose}>
          <Box aria-hidden size={18} />
        </button>
      </header>
      <div className="relative isolate flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-2xl border border-line bg-panel">
        <StudioStageIllustration source={source} fullSource={fullSource} title={title} layers={layers} fallback={fallback} large />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-auto min-w-0 flex-1 basis-36" aria-live="polite" aria-atomic="true">
          <strong className="block text-base font-semibold leading-snug text-fg lg:text-xl">{title}</strong>
          <span className="mt-1 block text-xs leading-relaxed text-fg-2 lg:text-sm">{caption}</span>
        </div>
        {count > 1 && <div className="flex gap-1.5">{step(-1)}{step(1)}</div>}
        <button type="button" disabled={busy} className={cn("flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-on-accent hover:bg-accent/90 disabled:opacity-50 lg:w-auto", STUDIO_FOCUS_RING)}
          onClick={onAdd}>
          <Plus aria-hidden size={16} />{bt("이 장면으로 시작", "Start with this scene")}
        </button>
      </div>
    </section>, surface.target,
  );
}

export function StudioStageEmptyPreview({ surface, busy, onReset }: {
  readonly surface: StudioStagePreviewSurface;
  readonly busy: boolean;
  readonly onReset: () => void;
}) {
  const bt = useBilingual("StudioStageScenePreview");
  return createPortal(
    <div className={cn("absolute inset-x-0 top-0 z-40 flex min-w-0 flex-wrap items-center justify-center gap-2 overflow-y-auto bg-canvas p-2 text-sm text-fg [word-break:keep-all]",
      surface.compact?.sheet === "full" ? "h-[72px]" : "bottom-0")}>
      <span>{bt("일치하는 장면이 없어요.", "No scenes found.")}</span>
      <button type="button" disabled={busy} onClick={surface.compact ? onReset : surface.onClose}
        className={cn("min-h-11 min-w-11 rounded-xl border border-line bg-card px-2 text-xs font-semibold hover:bg-raised", STUDIO_FOCUS_RING)}>
        {surface.compact ? bt("모두 보기", "Show all") : bt("빈 무대 보기", "Show the empty stage")}
      </button>
    </div>, surface.target,
  );
}
