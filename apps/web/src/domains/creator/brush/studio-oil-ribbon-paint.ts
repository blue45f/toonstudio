import { studioOilReadbackPlan, studioOilWetSettings } from "./studio-oil-readback-plan";

import {
  STUDIO_OIL_IMPASTO_RELIEF_HIGHLIGHT_COLOR,
  STUDIO_OIL_IMPASTO_RELIEF_SHADOW_COLOR,
} from "./studio-oil-ribbon-impasto-relief";
import { applyStudioOilWetIntoWetStroke } from "./studio-oil-wet-into-wet";

import type {
  StudioOilRibbonCarrierPlan,
  StudioOilRibbonNativeReadback,
  StudioOilRibbonNativeSurface,
  StudioOilRibbonPaintContext,
  StudioOilRibbonPaintInput,
  StudioOilRibbonPaintReceipt,
  StudioOilRibbonPath,
  StudioOilRibbonPathSink,
} from "./studio-oil-ribbon-carrier-types";

export type {
  StudioOilRibbonCarrierPlan,
  StudioOilRibbonNativeReadback,
  StudioOilRibbonNativeSurface,
  StudioOilRibbonPaintContext,
  StudioOilRibbonPaintInput,
  StudioOilRibbonPaintReceipt,
  StudioOilRibbonPath,
  StudioOilRibbonPathSink,
};

function clampUnit(value: number): number { return Math.min(1, Math.max(0, value)); }
const RUN_BOX = new WeakMap<StudioOilRibbonPath, readonly [number, number, number, number]>();
const POINTS_BOX = new WeakMap<readonly { readonly x: number; readonly y: number }[], readonly [number, number, number, number] | null>();
const BODY_PATHS = new WeakMap<StudioOilRibbonPath, Path2D>();
const LANE_PATHS = new WeakMap<StudioOilRibbonCarrierPlan, { readonly key: string; readonly map: Map<object, Path2D> }>();

function unwrapNative2dForPathCache(
  context: StudioOilRibbonPaintContext,
): CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null {
  if (typeof Path2D !== "function") return null;
  const candidate = (context as { _context?: unknown })._context ?? context;
  if (!candidate || typeof (candidate as CanvasRenderingContext2D).stroke !== "function") return null;
  const isCanvas2d =
    typeof CanvasRenderingContext2D === "function"
    && candidate instanceof CanvasRenderingContext2D;
  const isOffscreen2d =
    typeof OffscreenCanvasRenderingContext2D === "function"
    && candidate instanceof OffscreenCanvasRenderingContext2D;
  return isCanvas2d || isOffscreen2d ? candidate : null;
}

function runBox(run: StudioOilRibbonPath): readonly [number, number, number, number] {
  const c = RUN_BOX.get(run); if (c) return c;
  const p = run.points; let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i + 1 < p.length; i += 2) { const x = p[i]!, y = p[i + 1]!; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  const b: readonly [number, number, number, number] = [x0, y0, x1, y1]; RUN_BOX.set(run, b); return b;
}
function pointsBox(p: readonly { readonly x: number; readonly y: number }[]): readonly [number, number, number, number] | null {
  if (Object.isFrozen(p)) {
    const cached = POINTS_BOX.get(p);
    if (cached !== undefined) return cached;
  }
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let k = 0; k < p.length; k += 1) { const q = p[k]!; if (q.x < x0) x0 = q.x; if (q.x > x1) x1 = q.x; if (q.y < y0) y0 = q.y; if (q.y > y1) y1 = q.y; }
  const box: readonly [number, number, number, number] | null = Number.isFinite(x0) ? [x0, y0, x1, y1] : null;
  if (Object.isFrozen(p)) POINTS_BOX.set(p, box);
  return box;
}
function clipBox(i: { readonly points?: readonly { readonly x: number; readonly y: number }[]; readonly radiusPx?: number; readonly paddingRadiusPx?: number }): readonly [number, number, number, number] | null {
  const p = i.points; if (!p || p.length < 2) return null;
  const raw = pointsBox(p);
  if (!raw) return null;
  const pad = Math.max(i.paddingRadiusPx ?? 0, (i.radiusPx ?? 8) * 3.5, 32) + 12;
  return [raw[0] - pad, raw[1] - pad, raw[2] + pad, raw[3] + pad];
}

export function traceStudioOilRibbonPath(
  sink: { moveTo(x: number, y: number): void; lineTo(x: number, y: number): void; closePath?(): void },
  path: StudioOilRibbonPath,
  closed = false
): void {
  const points = path.points;
  if (points.length < 4) return;
  sink.moveTo(points[0]!, points[1]!);
  for (let index = 2; index < points.length; index += 2) {
    sink.lineTo(points[index]!, points[index + 1]!);
  }
  if (closed) sink.closePath?.();
}

/**
 * Konva `drawHit` reuses `sceneFunc` when `hitFunc` is missing. HitContext
 * still has `_context` (the hit canvas). Mixing RGB into that canvas punches
 * the color-key map — skip live readback and keep a path-only fill.
 */
export function studioOilRibbonPaintIsHitPass(
  context: StudioOilRibbonPaintContext,
  hitPass = false
): boolean {
  if (hitPass) return true;
  const contextName = context.constructor?.name;
  if (contextName === "HitContext") return true;
  const canvas = context.canvas;
  if (canvas?.hitCanvas === true) return true;
  if (canvas?.constructor?.name === "HitCanvas") return true;
  return false;
}

/**
 * Production oil paint: wet-into-wet mix on the destination, then the ribbon's
 * bristle / impasto overlay. StudioDrawNode and tests share this entry.
 */
export function paintStudioOilRibbonCarrier(
  context: StudioOilRibbonPaintContext,
  input: StudioOilRibbonPaintInput
): StudioOilRibbonPaintReceipt {
  const settings = studioOilWetSettings(input);
  const hitPass = studioOilRibbonPaintIsHitPass(context, input.hitPass === true);
  let usedLiveDestination = false;

  if (hitPass) {
    // Path-only: never read or write the hit canvas. Body fill below stamps
    // the ribbon silhouette so selection/hit tests keep a closed shape.
  } else if (input.skipDestinationReadback === true) {
    // Live/committed scene paints stay on the ribbon paths. Pixel wet-into-wet
    // is reserved for an explicit destination buffer.
  } else if (input.destination) {
    const originX = input.destination.originX ?? 0;
    const originY = input.destination.originY ?? 0;
    let strokePoints = input.points;
    if (originX !== 0 || originY !== 0) {
      const pointCount = input.points.length;
      const shifted = new Array<{ x: number; y: number }>(pointCount);
      for (let i = 0; i < pointCount; i += 1) {
        const point = input.points[i]!;
        shifted[i] = { x: point.x - originX, y: point.y - originY };
      }
      strokePoints = shifted;
    }
    applyStudioOilWetIntoWetStroke(
      input.destination.data,
      input.destination.width,
      input.destination.height,
      strokePoints,
      settings
    );
    usedLiveDestination = true;
  } else {
    const native = context._context;
    const canvas = native?.canvas;
    if (
      native &&
      canvas &&
      typeof native.getImageData === "function" &&
      typeof native.putImageData === "function" &&
      input.points.length > 0 &&
      canvas.width > 0 &&
      canvas.height > 0
    ) {
      try {
        const plan = studioOilReadbackPlan(native, input);
        if (plan) {
          const { transform, rect: { x: devMinX, y: devMinY, width, height } } = plan;
          const image = native.getImageData(devMinX, devMinY, width, height);
          const { a, b, c, d, e, f } = transform;
          const pointCount = input.points.length;
          const mappedPoints = new Array<{ x: number; y: number }>(pointCount);
          for (let i = 0; i < pointCount; i += 1) {
            const point = input.points[i]!;
            mappedPoints[i] = {
              x: (a * point.x + c * point.y + e) - devMinX,
              y: (b * point.x + d * point.y + f) - devMinY,
            };
          }
          applyStudioOilWetIntoWetStroke(image.data, width, height, mappedPoints, settings);
          native.putImageData(image, devMinX, devMinY);
          usedLiveDestination = true;
        }
      } catch {
        usedLiveDestination = false;
      }
    }
  }

  return paintStudioOilRibbonCarrierOverlay(
    context,
    input,
    usedLiveDestination,
    hitPass
  );
}

/**
 * Body fill + bristle/impasto overlay after wet-into-wet. Shared by the one-shot painter and the
 * live incremental suffix so both surfaces keep identical ridges.
 */
export function paintStudioOilRibbonCarrierOverlay(
  context: StudioOilRibbonPaintContext,
  input: Pick<StudioOilRibbonPaintInput, "carrier" | "stroke" | "opacity"> & {
    readonly includeBristleOverlay?: boolean;
    readonly points?: readonly { readonly x: number; readonly y: number }[];
    readonly radiusPx?: number;
    readonly paddingRadiusPx?: number;
  },
  usedLiveDestination: boolean,
  hitPass = false
): StudioOilRibbonPaintReceipt {
  if (!input.carrier.body) {
    return { wetIntoWetApplied: true, usedLiveDestination, hitPass };
  }

  const native2d = hitPass ? null : unwrapNative2dForPathCache(context);
  context.save();
  if (hitPass || !usedLiveDestination) {
    const bodyAlpha = clampUnit(input.carrier.bodyOpacity * input.opacity);
    context.globalCompositeOperation = "source-over";
    context.globalAlpha = bodyAlpha;
    context.fillStyle = input.stroke;
    if (native2d && Object.isFrozen(input.carrier.body.points)) {
      let bodyPath = BODY_PATHS.get(input.carrier.body);
      if (!bodyPath) {
        bodyPath = new Path2D();
        traceStudioOilRibbonPath(bodyPath, input.carrier.body, true);
        BODY_PATHS.set(input.carrier.body, bodyPath);
      }
      if (native2d !== context) {
        native2d.globalCompositeOperation = "source-over";
        native2d.globalAlpha = bodyAlpha;
        native2d.fillStyle = input.stroke;
      }
      native2d.fill(bodyPath);
    } else {
      context.beginPath();
      traceStudioOilRibbonPath(context, input.carrier.body, true);
      context.fill();
    }
  }

  if (hitPass) {
    context.restore();
    return { wetIntoWetApplied: true, usedLiveDestination: false, hitPass };
  }

  if (input.includeBristleOverlay === false) {
    context.restore();
    return { wetIntoWetApplied: true, usedLiveDestination, hitPass };
  }

  const clip = clipBox(input);
  let pMap: Map<object, Path2D> | null = null;
  if (native2d) {
    const key = clip ? `${Math.floor(clip[0])},${Math.floor(clip[1])},${Math.ceil(clip[2])},${Math.ceil(clip[3])}` : "all";
    let e = LANE_PATHS.get(input.carrier);
    if (!e || e.key !== key) { e = { key, map: new Map() }; LANE_PATHS.set(input.carrier, e); }
    pMap = e.map;
  }
  const strokeLane = (lane: object, runs: readonly StudioOilRibbonPath[], lw: number): void => {
    const pad = lw * 0.5 + 2;
    if (pMap && native2d) {
      let path = pMap.get(lane);
      if (!path) {
        path = new Path2D();
        for (const r of runs) {
          if (clip) { const b = runBox(r); if (b[2] + pad < clip[0] || b[0] - pad > clip[2] || b[3] + pad < clip[1] || b[1] - pad > clip[3]) continue; }
          traceStudioOilRibbonPath(path, r);
        }
        pMap.set(lane, path);
      }
      native2d.stroke(path);
      return;
    }
    context.beginPath();
    for (const r of runs) {
      if (clip) { const b = runBox(r); if (b[2] + pad < clip[0] || b[0] - pad > clip[2] || b[3] + pad < clip[1] || b[1] - pad > clip[3]) continue; }
      traceStudioOilRibbonPath(context, r);
    }
    context.stroke();
  };

  context.globalCompositeOperation = "multiply";
  context.strokeStyle = input.stroke;
  context.lineCap = "round";
  context.lineJoin = "round";
  if (native2d && native2d !== context) {
    native2d.globalCompositeOperation = "multiply";
    native2d.strokeStyle = input.stroke;
    native2d.lineCap = "round";
    native2d.lineJoin = "round";
  }
  for (const lane of input.carrier.bristleLanes) {
    const alpha = clampUnit(lane.opacity * input.opacity);
    const lw = Math.max(0.12, lane.lineWidth);
    context.globalAlpha = alpha;
    context.lineWidth = lw;
    if (native2d && native2d !== context) {
      native2d.globalAlpha = alpha;
      native2d.lineWidth = lw;
    }
    strokeLane(lane, lane.runs, lw);
  }
  if (input.carrier.impastoReliefLanes) {
    context.lineCap = "round";
    if (native2d && native2d !== context) native2d.lineCap = "round";
    for (const lane of input.carrier.impastoReliefLanes) {
      const highlight = lane.kind === "highlight";
      const comp = highlight ? "screen" : "multiply";
      const style = lane.color ?? (
        highlight
          ? STUDIO_OIL_IMPASTO_RELIEF_HIGHLIGHT_COLOR
          : STUDIO_OIL_IMPASTO_RELIEF_SHADOW_COLOR
      );
      const alpha = clampUnit(lane.opacity * input.opacity);
      const lw = Math.max(0.12, lane.lineWidth);
      context.globalCompositeOperation = comp;
      context.strokeStyle = style;
      context.globalAlpha = alpha;
      context.lineWidth = lw;
      if (native2d && native2d !== context) {
        native2d.globalCompositeOperation = comp;
        native2d.strokeStyle = style;
        native2d.globalAlpha = alpha;
        native2d.lineWidth = lw;
      }
      strokeLane(lane, lane.runs, lw);
    }
  }
  context.restore();
  return { wetIntoWetApplied: true, usedLiveDestination, hitPass };
}

/**
 * Path-only hit silhouette. Konva `fillStrokeShape` stamps the node's colorKey
 * so this must not mix RGB or multiply overlays onto the hit canvas.
 */
export function paintStudioOilRibbonHit<TShape = never>(
  context: {
    beginPath(): void;
    fillStrokeShape?(shape: TShape): void;
    fill?(): void;
    moveTo(x: number, y: number): void;
    lineTo(x: number, y: number): void;
    closePath?(): void;
  },
  carrier: StudioOilRibbonCarrierPlan,
  shape?: TShape
): void {
  if (!carrier.body) return;
  context.beginPath();
  traceStudioOilRibbonPath(context, carrier.body, true);
  if (typeof context.fillStrokeShape === "function") {
    context.fillStrokeShape(shape as TShape);
    return;
  }
  context.fill?.();
}
