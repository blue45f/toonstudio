import { useId, useRef } from "react";
import { createPortal } from "react-dom";

import { STUDIO_Z_CLASS } from "../../workspace/z-index";
import { useStudioModalSheet } from "../../workspace/useStudioModalSheet";
import { freeImageDataTermsSuffix } from "../studio-ai-status-i18n";
import { useStudioAiDrawingText } from "./studio-ai-drawing-layer-i18n";
import { STUDIO_AI_LINEART_STYLES, STUDIO_AI_SHADOW_DIRECTIONS, type StudioAiDrawingLayerMode } from "./studio-ai-drawing-layer-types";
import { useStudioAiDrawingLayer, type StudioAiDrawingLayerModel } from "./useStudioAiDrawingLayer";

const BUTTON = "min-h-11 min-w-11 rounded-lg border border-line bg-card px-3 py-2 text-sm font-semibold text-fg [word-break:keep-all] hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50";
const NOTE = "text-xs leading-relaxed text-fg-2 [word-break:keep-all]";

export function StudioAiDrawingLayerDialog({ model, initialMode, onClose }: {
  readonly model: StudioAiDrawingLayerModel;
  readonly initialMode: StudioAiDrawingLayerMode;
  readonly onClose: () => void;
}) {
  const copy = useStudioAiDrawingText();
  const titleId = useId();
  const directionId = useId();
  const rootRef = useRef<HTMLElement>(document.body);
  const dialogRef = useRef<HTMLElement>(null);
  const edit = useStudioAiDrawingLayer(model, initialMode);
  useStudioModalSheet({ activeKey: titleId, dialogRef, rootRef, onDismiss: onClose });
  const busy = edit.preparing || edit.running;
  const directionCopy = { "top-left": "topLeft", "top-right": "topRight", left: "left", right: "right" } as const;
  return createPortal(
    <div className={"fixed inset-0 flex items-center justify-center bg-scrim/55 p-3 " + STUDIO_Z_CLASS.modal}>
      <section ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}
        data-studio-shortcut-boundary="true" data-studio-ai-drawing-layer="true"
        className="flex max-h-[92dvh] w-full max-w-xl flex-col rounded-2xl border border-line bg-panel text-fg [word-break:keep-all]">
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-line px-4 py-3">
          <h2 id={titleId} className="min-w-0 text-base font-bold">{copy("title")}</h2>
          <button type="button" className={BUTTON} onClick={onClose}>{copy("close")}</button>
        </header>
        <div className="min-h-0 space-y-3 overflow-y-auto overscroll-contain p-4">
          <div role="group" aria-label={copy("mode")} className="flex flex-wrap gap-2">
            {(["lineart", "shadow"] as const).map((mode) => (
              <button key={mode} type="button" className={BUTTON} aria-pressed={edit.mode === mode}
                disabled={busy} onClick={() => edit.setMode(mode)}>{copy(mode)}</button>
            ))}
          </div>
          <p className={NOTE}>{copy(edit.mode === "lineart" ? edit.lineartStyle === "preserve" ? "lineartPreserveHint" : "lineartHint" : "shadowHint")}</p>
          {edit.mode === "lineart" && <fieldset disabled={busy} className="space-y-2 rounded-xl border border-line p-2.5">
            <legend className="px-1 text-xs font-semibold">{copy("lineartStyle")}</legend>
            <div className="grid grid-cols-2 gap-2">
              {STUDIO_AI_LINEART_STYLES.map((style) => <label key={style} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-line px-2.5 py-2 text-sm text-fg [word-break:keep-all]">
                <input type="radio" name={`${titleId}-lineart-style`} value={style} checked={edit.lineartStyle === style} onChange={() => edit.setLineartStyle(style)} className="size-4 shrink-0 accent-accent" />
                <span>{copy(style === "basic" ? "lineartBasic" : "lineartPreserve")}</span>
              </label>)}
            </div>
          </fieldset>}
          <fieldset disabled={busy} className="space-y-2 rounded-xl border border-line p-2.5">
            <legend className="px-1 text-xs font-semibold">{copy("scope")}</legend>
            <div className="flex flex-wrap gap-3">
              {(["selected", "visible"] as const).map((scope) => (
                <label key={scope} className="flex min-h-11 items-center gap-2 text-sm">
                  <input type="radio" name={titleId + "-scope"} value={scope} checked={edit.scope === scope}
                    disabled={scope === "selected" && model.selected?.type !== "image"}
                    onChange={() => edit.setScope(scope)} className="size-4 accent-accent" />
                  {copy(scope)}
                </label>
              ))}
            </div>
            <p className={NOTE}>{copy(edit.scope === "selected" ? "selectedHint" : "scopeHint")}</p>
          </fieldset>
          {edit.mode === "shadow" ? (
            <div className="space-y-1">
              <label htmlFor={directionId} className="text-xs font-semibold">{copy("direction")}</label>
              <select id={directionId} value={edit.direction} disabled={busy || Boolean(edit.result)}
                onChange={(event) => {
                  const direction = STUDIO_AI_SHADOW_DIRECTIONS.find((value) => value === event.target.value);
                  if (direction) edit.setDirection(direction);
                }}
                className="min-h-11 w-full rounded-lg border border-line bg-card px-3 text-sm text-fg">
                {STUDIO_AI_SHADOW_DIRECTIONS.map((value) => <option key={value} value={value}>{copy(directionCopy[value])}</option>)}
              </select>
            </div>
          ) : null}
          {edit.source ? (
            <figure className="m-0 space-y-1">
              <figcaption className={NOTE}>{copy("source")}</figcaption>
              <img src={edit.source.capture.dataUrl} alt={copy("source")} data-testid="drawing-ai-source"
                className="mx-auto max-h-48 max-w-full rounded-lg border border-line bg-white object-contain" />
            </figure>
          ) : null}
          {edit.preparing ? <p role="status" className={NOTE}>{copy("preparing")}</p> : null}
          {edit.notice ? <p role={("key" in edit.notice && ["applied", "cancelled"].includes(edit.notice.key)) ? "status" : "alert"} className={NOTE}>
            {"key" in edit.notice ? copy(edit.notice.key) : edit.notice.message}
          </p> : null}
          {edit.lock ? <p role="status" className={NOTE}>{copy(edit.lock)}</p> : null}
          {!edit.result ? (
            <div className="space-y-2 rounded-xl border border-line bg-card/50 p-2.5">
              <p className={NOTE}>{copy("transfer")}{freeImageDataTermsSuffix(edit.status)}</p>
              <label className="flex min-h-11 items-start gap-2 text-xs leading-relaxed">
                <input type="checkbox" checked={edit.rights} disabled={busy} onChange={(event) => edit.setRights(event.target.checked)}
                  className="mt-1 size-4 shrink-0 accent-accent" />
                <span>{copy("rights")}</span>
              </label>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={BUTTON} disabled={busy} onClick={edit.prepare}>{copy("regenerate")}</button>
                <button type="button" className={BUTTON + " border-accent bg-accent text-on-accent"}
                  data-testid="drawing-ai-generate" disabled={busy || !edit.source || !edit.rights || edit.lock !== null}
                  onClick={() => void edit.generate()}>{copy("generate")}</button>
              </div>
            </div>
          ) : null}
          {edit.running ? <p role="status" aria-live="polite" className={NOTE}>{copy("rendering")}</p> : null}
          {busy ? <button type="button" className={BUTTON} onClick={edit.cancel}>{copy("cancel")}</button> : null}
          {edit.result ? (
            <div className="space-y-2 rounded-xl border border-line p-2.5">
              <p role="status" className={NOTE}>{copy("ready")}</p>
              <img src={edit.result.src} alt={copy("preview")} data-testid="drawing-ai-preview"
                className="mx-auto max-h-64 max-w-full rounded-lg border border-line bg-white object-contain" />
              <div className="flex flex-wrap gap-2">
                <button type="button" className={BUTTON} disabled={busy || edit.applyBlocked}
                  onClick={edit.apply}>{copy("apply")}</button>
                <button type="button" className={BUTTON} disabled={busy} onClick={edit.discard}>{copy("discard")}</button>
              </div>
            </div>
          ) : null}
          <p className={NOTE}>{copy("preserve")}</p>
          <p className={NOTE}>{copy("quality")}</p>
        </div>
      </section>
    </div>, document.body,
  );
}
