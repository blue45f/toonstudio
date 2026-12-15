import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { STUDIO_Z_CLASS } from "../workspace/z-index";
import { useStudioModalSheet } from "../workspace/useStudioModalSheet";
import { normalizeHexColor } from "../color/color-utils";
import type { StudioCleanPenImageCopy } from "./studio-clean-pen-image-copy";
import type { StudioCleanPenImageEditState } from "./studio-clean-pen-image-session";
import type { StudioCleanPenImageStroke } from "./studio-clean-pen-image-strokes";
import { StudioCleanPenImageSurface } from "./StudioCleanPenImageSurface";

interface Props {
  readonly state: StudioCleanPenImageEditState;
  readonly copy: StudioCleanPenImageCopy;
  readonly onClose: () => void;
  readonly onStroke: (stroke: StudioCleanPenImageStroke) => void;
  readonly onUndoStroke: () => void;
  readonly onReset: () => void;
  readonly onRetry: () => void;
  readonly onApply: (reviewedPreview: string | null) => boolean;
}

export function StudioCleanPenImageDialog(props: Props) {
  const { state, copy } = props;
  const titleId = useId(); const hintId = useId();
  const rootRef = useRef<HTMLElement>(document.body);
  const dialogRef = useRef<HTMLElement>(null);
  const [penWidth, setPenWidth] = useState(3);
  const [eraseWidth, setEraseWidth] = useState(14);
  const [color, setColor] = useState("#222222");
  const [reviewedPreview, setReviewedPreview] = useState<string | null>(null);
  const [displayFailed, setDisplayFailed] = useState(false);
  useEffect(() => { setDisplayFailed(false); }, [state.preview]);
  useStudioModalSheet({ activeKey: titleId, dialogRef, rootRef, onDismiss: props.onClose });
  const busy = state.phase === "preparing" || state.phase === "rendering";
  const validWidths = Number.isFinite(penWidth) && Number.isFinite(eraseWidth)
    && penWidth >= 1 && eraseWidth > penWidth && eraseWidth <= 512;
  const isReady = state.phase === "ready" && Boolean(state.preview) && reviewedPreview === state.preview;
  const canApply = isReady && state.strokes.length > 0 && validWidths && Boolean(normalizeHexColor(color));
  const status = state.issue ? copy[state.issue] : displayFailed ? copy.displayFailed : state.phase === "preparing" ? copy.preparing
    : state.phase === "rendering" ? copy.rendering : state.strokes.length ? copy.previewReady : copy.ready;
  const button = buttonClass({ variant: "quiet", size: "md", className: "min-h-11" });

  return createPortal(
    <div className={`fixed inset-0 flex items-center justify-center bg-scrim/55 p-3 ${STUDIO_Z_CLASS.modal}`}>
      <section ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}
        data-studio-shortcut-boundary="true" data-studio-clean-pen-dialog="true"
        className="max-h-[92dvh] w-full max-w-3xl space-y-3 overflow-y-auto rounded-2xl border border-line bg-panel p-4 text-fg [word-break:keep-all]"
        onKeyDownCapture={event => {
          if ((event.ctrlKey || event.metaKey) && (event.key.toLowerCase() === "z" || event.key.toLowerCase() === "y")) {
            event.preventDefault(); event.stopPropagation();
            if (!event.shiftKey && event.key.toLowerCase() === "z" && !busy) props.onUndoStroke();
          }
        }}>
        <div className="flex items-center justify-between gap-3">
          <h2 id={titleId} className="text-base font-semibold">{copy.title}</h2>
          <button type="button" className={button} onClick={props.onClose}>{copy.cancel}</button>
        </div>
        <p id={hintId} className="text-sm text-fg-2">{copy.hint}</p>
        {state.source && state.preview ? (
          <StudioCleanPenImageSurface src={state.preview} width={state.source.width} height={state.source.height}
            label={copy.surface} hintId={hintId} disabled={!isReady || !validWidths || !normalizeHexColor(color)}
            penWidth={penWidth} eraseWidth={eraseWidth} color={color}
            onStroke={props.onStroke} onLoaded={src => { setReviewedPreview(src); setDisplayFailed(src === null); }} />
        ) : null}
        {state.source ? <p className="text-xs text-fg-2">{copy.nativeSize}: {state.source.width} × {state.source.height}</p> : null}
        <fieldset disabled={busy || state.phase === "stale"} className="grid min-w-0 grid-cols-2 gap-3 sm:grid-cols-3">
          <label className="flex min-w-0 flex-col gap-1 text-sm">
            <span>{copy.penWidth}</span>
            <input type="number" min={1} max={511} step={1} value={Number.isFinite(penWidth) ? penWidth : ""}
              className="min-h-11 w-full min-w-0 rounded-lg border border-line bg-panel px-2"
              onChange={event => setPenWidth(event.currentTarget.valueAsNumber)} />
          </label>
          <label className="flex min-w-0 flex-col gap-1 text-sm">
            <span>{copy.eraseWidth}</span>
            <input type="number" min={2} max={512} step={1} value={Number.isFinite(eraseWidth) ? eraseWidth : ""}
              className="min-h-11 w-full min-w-0 rounded-lg border border-line bg-panel px-2"
              onChange={event => setEraseWidth(event.currentTarget.valueAsNumber)} />
          </label>
          <label className="flex min-w-0 flex-col gap-1 text-sm">
            <span>{copy.color}</span>
            <input type="color" value={color} className="min-h-11 w-full rounded-lg border border-line"
              onChange={event => setColor(event.currentTarget.value)} />
          </label>
        </fieldset>
        {!validWidths ? <p role="alert" className="text-sm text-bad">{copy.invalidWidth}</p> : null}
        <output aria-live="polite" aria-busy={busy} data-studio-clean-pen-phase={state.phase}
          data-studio-clean-pen-strokes={state.strokes.length}
          className={`block text-sm ${state.issue || displayFailed ? "text-bad" : "text-fg-2"}`}>{status}</output>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={button} disabled={busy || state.phase === "stale" || !state.strokes.length}
            onClick={props.onUndoStroke}>{copy.undoStroke}</button>
          <button type="button" className={button} disabled={busy || state.phase === "stale" || !state.source}
            onClick={props.onReset}>{copy.reset}</button>
          {state.phase === "error" ? <button type="button" className={button} onClick={props.onRetry}>{copy.retry}</button> : null}
          <button type="button" className={button} disabled={!canApply}
            onClick={() => props.onApply(reviewedPreview)}>{copy.apply}</button>
        </div>
        <p className="text-xs text-fg-2">{copy.preserve}</p>
      </section>
    </div>, document.body,
  );
}
