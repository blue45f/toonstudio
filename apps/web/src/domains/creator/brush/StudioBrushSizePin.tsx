import { Pin, PinOff } from "lucide-react";
import { useRef } from "react";

import { canPinBrushSize } from "./studio-pinned-brush-sizes";
import type { usePinnedBrushSizes } from "./use-pinned-brush-sizes";
import { triggerTactileTick } from "../studio-shell/studio-tactile-feedback";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

interface BrushSizePinProps {
  readonly strokeWidth: number;
  readonly pins: ReturnType<typeof usePinnedBrushSizes>;
}

export function StudioBrushSizePin({ strokeWidth, pins }: BrushSizePinProps) {
  const bt = useBilingual("studio.brushSizePin");
  const lastClickSize = useRef<number | null>(null);
  const pinned = pins.sizes.includes(strokeWidth);
  if (!canPinBrushSize(strokeWidth)) return null;
  const pinLabel = pinned
    ? bt(`브러시 크기 ${strokeWidth}px 고정 해제`, `Unpin brush size ${strokeWidth}px`)
    : bt(`브러시 크기 ${strokeWidth}px 고정`, `Pin brush size ${strokeWidth}px`);
  return <button type="button" aria-pressed={pinned} aria-label={pinLabel} data-studio-size-pin="true"
    className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-medium text-fg-2 hover:bg-raised aria-pressed:bg-accent-soft aria-pressed:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
    onKeyDown={(event) => {
      if (event.repeat && (event.key === "Enter" || event.key === " ")) event.preventDefault();
    }}
    onClick={(event) => {
      if (event.currentTarget.matches(":disabled")) return;
      // 같은 위치를 빠르게 눌러도 굵기가 바뀌었다면 새 고정 요청이다.
      if (event.detail > 1 && lastClickSize.current === strokeWidth) return;
      lastClickSize.current = strokeWidth;
      pins.toggle(strokeWidth);
      triggerTactileTick();
    }}>
    {pinned ? <PinOff size={16} aria-hidden="true" className="fill-warn text-fg" />
      : <Pin size={16} aria-hidden="true" className="fill-accent-soft text-cool" />}
    {pinned ? bt("고정 해제", "Unpin") : bt("고정", "Pin")}
  </button>;
}

export function StudioBrushSizePinNotice({ pins }: Pick<BrushSizePinProps, "pins">) {
  const bt = useBilingual("studio.brushSizePin");
  if (pins.status !== "session") return null;
  return <p role="status" className="text-xs text-fg-2">
    {bt("고정한 크기는 이 탭에서만 유지돼요.", "Pinned sizes are available in this tab only.")}
  </p>;
}

interface PinnedStripProps {
  readonly sizes: readonly number[];
  readonly strokeWidth: number;
  readonly onChoose: (size: number) => void;
}

export function StudioPinnedBrushSizeStrip({ sizes, strokeWidth, onChoose }: PinnedStripProps) {
  const bt = useBilingual("studio.brushSizePin");
  if (!sizes.length) return null;
  return <div role="group" aria-label={bt("고정한 굵기", "Pinned sizes")}
    className="flex min-w-0 max-w-full snap-x gap-1.5 overflow-x-auto overscroll-x-contain py-0.5">
    {sizes.map(size => (
      <button key={size} type="button" aria-pressed={strokeWidth === size}
        aria-label={bt(`고정한 브러시 크기 ${size}px`, `Pinned brush size ${size}px`)}
        onClick={event => {
          if (event.currentTarget.matches(":disabled") || (event.detail > 1 && strokeWidth === size)) return;
          onChoose(size);
          triggerTactileTick();
        }}
        className="inline-flex min-h-11 min-w-11 shrink-0 snap-start items-center justify-center gap-1 rounded-xl border border-line px-1.5 text-xs tabular-nums hover:bg-raised aria-pressed:border-accent aria-pressed:bg-accent-soft aria-pressed:text-fg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent">
        <span aria-hidden="true" className="grid size-4 place-items-center">
          <span className="rounded-full bg-current" style={{ width: Math.min(16, size), height: Math.min(16, size) }} />
        </span>
        {size}px
      </button>
    ))}
  </div>;
}
