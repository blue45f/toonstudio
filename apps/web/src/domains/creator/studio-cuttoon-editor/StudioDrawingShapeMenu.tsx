import { ChevronDown } from "lucide-react";
import { Suspense, useId, useRef, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { studioShapeKindLabel } from "../brush/studio-draw-hud";
import { StudioToolArtwork } from "../tool-artwork/StudioToolArtwork";

import type { StudioCuttoonEditorViewSession } from "./StudioCuttoonEditorViewSession";
import { StudioRowPopoverPortal } from "./StudioDrawingOptionsRowControls";
import { studioRowPopoverAnchor, useStudioRowPopoverDismiss, type StudioRowPopoverAnchor } from "./use-studio-row-popover";

const StudioShapeControls = lazyRetry(
  () => import("./StudioShapeControls").then(module => ({ default: module.StudioShapeControls })), "StudioShapeControls",
);

type Props = Pick<StudioCuttoonEditorViewSession,
  "activatePrimaryCanvasTool" | "drawShape" | "setDrawShape" | "shapeFill" | "setShapeFill" | "strokeWidth" | "brushOpacity" | "color"
> & {
  readonly disabled: boolean;
  readonly disabledReasonId?: string;
  readonly active: boolean;
  readonly viewScale: number;
};

/** 고르기 전에는 지금 쓰는 펜을 유지한다. 칸을 고르면 원고로 돌아가 바로 그릴 수 있다. */
export function StudioDrawingShapeMenu({ active, disabled, disabledReasonId, activatePrimaryCanvasTool, ...options }: Props) {
  const bt = useBilingual("studio.drawingClarity");
  const [anchor, setAnchor] = useState<StudioRowPopoverAnchor | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const id = useId();
  const open = anchor !== null && !disabled;
  const label = bt("도형 그리기", "Draw shapes");
  const kind = studioShapeKindLabel(options.drawShape);
  useStudioRowPopoverDismiss(open, () => setAnchor(null), [button, panel], () => button.current, { escapeWithinSurface: true });

  return (
    <>
      <button
        ref={button} type="button" className="studio-drawing-ergonomics-chip" data-studio-shape-trigger="true"
        aria-label={active ? `${label} · ${kind}` : label} aria-expanded={open} aria-pressed={active}
        aria-controls={open ? id : undefined} aria-haspopup="dialog" aria-describedby={disabledReasonId}
        data-tooltip={label} disabled={disabled}
        onClick={event => setAnchor(open ? null : studioRowPopoverAnchor(event.currentTarget))}
      >
        <StudioToolArtwork tool="shapes" />
        <span>{active ? kind : bt("도형", "Shapes")}</span>
        <ChevronDown size={14} aria-hidden />
      </button>
      {open && (
        <StudioRowPopoverPortal panelRef={panel}>
          <div id={id} role="dialog" aria-label={label} className="studio-drawing-row-popover studio-drawing-shape-menu"
            ref={panel} style={{ top: anchor.top, left: anchor.left }}>
            <Suspense fallback={<div className="h-28" role="status">{bt("도형을 여는 중", "Loading shapes")}</div>}>
              <StudioShapeControls {...options} focusSelection setDrawShape={shape => {
                activatePrimaryCanvasTool("draw", "shape");
                options.setDrawShape(shape);
                setAnchor(null);
                button.current?.focus({ preventScroll: true });
              }} />
            </Suspense>
          </div>
        </StudioRowPopoverPortal>
      )}
    </>
  );
}
