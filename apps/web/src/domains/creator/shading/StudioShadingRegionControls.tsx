import { useEffect, useEffectEvent, useId, useRef, useState, type PointerEvent } from "react";

import {
  beginStudioLassoFillDrag, moveStudioLassoFillDrag,
  type StudioLassoFillDragGesture,
} from "../selection/lasso-fill-gesture";
import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import { studioShadingRegionCopy as copy } from "./studio-shading-region-copy";
import { finishStudioShadingRegionGesture } from "./studio-shading-region-gesture";
import { STUDIO_SHADING_REGION_MAX_POINTS, type StudioShadingRegionSettings } from "./studio-shading-region-mask";

import type { StudioImageDataLike } from "../filter/filters";
import type { ShadingAssistRefusalReason } from "../studio-shading-assist";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

interface Props {
  readonly sample: StudioImageDataLike | null;
  readonly value: StudioShadingRegionSettings;
  readonly disabled: boolean;
  readonly reason?: ShadingAssistRefusalReason | null;
  readonly onChange: (value: StudioShadingRegionSettings) => void;
  readonly onDrawingChange: (drawing: boolean) => void;
}
const BUTTON = cn("inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg disabled:opacity-50", STUDIO_FOCUS_RING);

export function StudioShadingRegionControls(props: Props) {
  const { sample, value, disabled, reason, onChange, onDrawingChange } = props;
  const translate = useBilingual("studio.shadingRegion");
  const text = (key: Parameters<typeof copy>[0]) => copy(key, translate);
  const id = useId();
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const gesture = useRef<StudioLassoFillDragGesture | null>(null);
  const [path, setPath] = useState<readonly { x: number; y: number }[]>([]);
  const [surfaceReady, setSurfaceReady] = useState(false);
  const [notice, setNotice] = useState<"cancelled" | "tooComplex" | null>(null);
  const paintSample = useEffectEvent((pixelsToDraw: StudioImageDataLike | null) => {
    const surface = canvas.current;
    setSurfaceReady(false);
    if (!surface || !pixelsToDraw) return;
    try {
      const context = surface.getContext("2d");
      if (!context) return;
      surface.width = pixelsToDraw.width; surface.height = pixelsToDraw.height;
      const pixels = context.createImageData(pixelsToDraw.width, pixelsToDraw.height);
      pixels.data.set(pixelsToDraw.data); context.putImageData(pixels, 0, 0);
      setSurfaceReady(true);
    } catch {
      setSurfaceReady(false);
    }
  });
  useEffect(() => paintSample(sample), [sample]);

  function point(event: PointerEvent<HTMLDivElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    if (!sample || bounds.width <= 0 || bounds.height <= 0) return null;
    return { x: Math.min(sample.width, Math.max(0, (event.clientX - bounds.left) * sample.width / bounds.width)),
      y: Math.min(sample.height, Math.max(0, (event.clientY - bounds.top) * sample.height / bounds.height)) };
  }
  function cancel(message: "cancelled" | "tooComplex" = "cancelled") {
    gesture.current = null; setPath([]); setNotice(message); onDrawingChange(false);
  }
  function start(event: PointerEvent<HTMLDivElement>) {
    if (disabled || !sample || !surfaceReady) return;
    const at = point(event); if (!at) return;
    event.preventDefault();
    const next = beginStudioLassoFillDrag(gesture.current, {
      pointerId: event.pointerId, point: at, button: event.button, isPrimary: event.isPrimary,
    });
    gesture.current = next; setPath(next.points); setNotice(null); onDrawingChange(true);
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }
  function move(event: PointerEvent<HTMLDivElement>) {
    const active = gesture.current;
    if (!active) return;
    const at = point(event); if (!at) return;
    event.preventDefault();
    if (active.points.length >= STUDIO_SHADING_REGION_MAX_POINTS) { cancel("tooComplex"); return; }
    const next = moveStudioLassoFillDrag(active, event.pointerId, at);
    gesture.current = next; setPath(next.points);
  }
  function finish(event: PointerEvent<HTMLDivElement>, cancelled: boolean) {
    const active = gesture.current;
    if (!active || !sample) return;
    event.preventDefault();
    const ended = finishStudioShadingRegionGesture({ gesture: active, pointerId: event.pointerId,
      point: point(event) ?? undefined, cancelled, width: sample.width, height: sample.height, selection: value.selection });
    gesture.current = ended.gesture;
    setPath(ended.gesture?.points ?? []);
    if (ended.status === "pending") return;
    onDrawingChange(false);
    if (ended.status === "cancelled") { setNotice("cancelled"); return; }
    setNotice(null);
    onChange({ ...value, selection: ended.selection });
  }
  const shown = path.length ? path : value.selection.kind === "lasso" && sample
    ? value.selection.points.map(at => ({ x: at.x * sample.width, y: at.y * sample.height })) : [];
  const color = "#" + value.background.color.map(channel => channel.toString(16).padStart(2, "0")).join("");
  return (
    <details className="min-w-0 rounded-xl border border-line bg-card/60 p-2" data-studio-shading-region="true">
      <summary className={cn("flex min-h-11 cursor-pointer items-center rounded-lg px-2 font-semibold text-fg", STUDIO_FOCUS_RING)}>{text("title")}</summary>
      <div className="space-y-3 pt-2">
        <p id={id + "-help"} className="text-xs leading-relaxed text-fg-2">{text("lasso")}</p>
        {sample ? <div className="max-h-80 overflow-auto rounded-lg border border-line">
          <div className="relative" role="application" aria-label={text("canvas")} aria-describedby={id + "-help"}
            aria-disabled={disabled || !surfaceReady} data-studio-shading-region-surface="true" style={{ touchAction: "none" }}
            onPointerDown={start} onPointerMove={move} onPointerUp={event => finish(event, false)}
            onPointerCancel={event => finish(event, true)}
            onLostPointerCapture={event => { if (gesture.current?.primaryPointerId === event.pointerId) cancel(); }}>
            <canvas ref={canvas} width={sample.width} height={sample.height} aria-hidden="true"
              data-studio-shading-region-canvas="true" className="pointer-events-none block h-auto w-full max-w-full" />
            <svg aria-hidden="true" viewBox={"0 0 " + sample.width + " " + sample.height} className="pointer-events-none absolute inset-0 h-full w-full">
              {shown.length > 1 ? <polyline points={shown.map(at => at.x + "," + at.y).join(" ")}
                fill="none" stroke="var(--color-accent)" strokeWidth="2" vectorEffect="non-scaling-stroke" /> : null}
            </svg>
          </div>
        </div> : <p className="text-xs text-fg-3">{text("unavailable")}</p>}
        <div className="flex flex-wrap gap-2">
          <button type="button" className={BUTTON} disabled={disabled} onClick={() => {
            gesture.current = null; setPath([]); setNotice(null); onDrawingChange(false);
            onChange({ ...value, selection: { kind: "all" } });
          }}>{text("all")}</button>
          <button type="button" className={BUTTON} disabled={disabled || path.length === 0} onClick={() => cancel()}>{text("cancel")}</button>
        </div>
        <label className="flex min-h-11 items-center gap-2 text-xs text-fg-2">
          <input type="checkbox" checked={value.background.enabled} disabled={disabled}
            onChange={event => onChange({ ...value, background: { ...value.background, enabled: event.target.checked } })} />
          <span>{text("background")}</span>
        </label>
        {value.background.enabled ? <div className="space-y-2">
          <label className="flex min-h-11 items-center justify-between gap-2 text-xs text-fg-2">
            <span>{text("color")}</span>
            <input type="color" aria-label={text("color")} value={color} disabled={disabled} className="h-11 w-14 rounded border border-line bg-card"
              onChange={event => {
                const hex = event.target.value;
                if (!/^#[0-9a-f]{6}$/iu.test(hex)) return;
                onChange({ ...value, background: { ...value.background,
                  color: [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)] } });
              }} />
          </label>
          <label className="block text-xs text-fg-2">
            <span>{text("tolerance")} · {value.background.tolerance}</span>
            <input type="range" min={0} max={64} step={1} aria-label={text("tolerance")} value={value.background.tolerance}
              disabled={disabled} className="min-h-11 w-full accent-accent"
              onChange={event => onChange({ ...value, background: { ...value.background, tolerance: Number(event.target.value) } })} />
          </label>
          <p className="text-xs leading-relaxed text-fg-3">{text("backgroundHelp")}</p>
        </div> : null}
        <p className="text-xs leading-relaxed text-fg-3">{text("previewHelp")}</p>
        <output aria-live="polite" data-studio-shading-region-status="true" className="block text-xs leading-relaxed text-fg-2">
          {sample && !surfaceReady ? text("surfaceUnavailable") : notice ? text(notice) : path.length ? text("drawing")
            : reason === "empty-region" ? text("empty") : reason === "invalid-region" ? text("invalid") : text(value.selection.kind === "lasso" ? "selected" : "all")}
        </output>
      </div>
    </details>
  );
}
