/**
 * Internal Canvas 2D dab drawing helpers for `studio-brush-stamp-engine`.
 * Extracted purely to keep the stamp engine readable and below the source-size ratchet.
 */

import {
  applyMypaintSoftGradientStops,
  applyWatercolorFallbackGradientStops,
  getCachedDabTipEntry,
} from "./studio-brush-dry-tooth-cache";

import type { StudioStampBrushStyle } from "./studio-brush-stamp-engine";

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function blitTipCanvas(
  context: CanvasRenderingContext2D,
  canvas: HTMLCanvasElement,
  x: number,
  y: number,
  width: number,
  height: number,
  tipRotationRadians?: number,
): void {
  if (
    tipRotationRadians
    && typeof context.translate === "function"
    && typeof context.save === "function"
    && typeof context.restore === "function"
  ) {
    context.save();
    try {
      context.translate(x, y);
      context.rotate(tipRotationRadians);
      context.drawImage(canvas, -width / 2, -height / 2, width, height);
    } finally {
      context.restore();
    }
    return;
  }
  context.drawImage(canvas, x - width / 2, y - height / 2, width, height);
}

function drawRoundDab(
  context: CanvasRenderingContext2D,
  style: StudioStampBrushStyle,
  x: number,
  y: number,
  radius: number,
  alpha: number,
  index: number,
  jitter: (seed: number, salt: number) => number,
  tipRotationRadians?: number,
): void {
  const kind = style.kind;
  const hardness = clamp01(style.hardness);
  const isRealCanvas = typeof window !== "undefined"
    && typeof (context.canvas as unknown) === "object"
    && context.canvas !== null
    && typeof context.drawImage === "function";

  if (kind === "pencil") {
    const jx = (jitter(index, 11) - 0.5) * radius * 0.5;
    const jy = (jitter(index, 23) - 0.5) * radius * 0.5;
    const dabRadius = radius * (0.82 + 0.18 * jitter(index, 41));
    if (isRealCanvas) {
      const cached = getCachedDabTipEntry("pencil", style.color, dabRadius, hardness, index);
      if (cached) {
        context.globalAlpha = alpha * (0.76 + 0.24 * jitter(index, 37));
        const tipScale = Number.isFinite(dabRadius) && dabRadius > 0
          ? dabRadius / cached.bakedRadius
          : 1;
        blitTipCanvas(
          context,
          cached.canvas,
          x + jx,
          y + jy,
          cached.canvas.width * tipScale,
          cached.canvas.height * tipScale,
          tipRotationRadians,
        );
        return;
      }
    }
    let fillStyle: string | CanvasGradient = style.color;
    if (typeof context.createRadialGradient === "function") {
      const gradient = context.createRadialGradient(
        x + jx,
        y + jy,
        dabRadius * 0.25,
        x + jx,
        y + jy,
        dabRadius,
      );
      if (gradient && typeof gradient.addColorStop === "function") {
        gradient.addColorStop(0, style.color);
        gradient.addColorStop(0.72, style.color);
        gradient.addColorStop(1, "transparent");
        fillStyle = gradient;
      }
    }
    context.globalAlpha = alpha * (0.7 + 0.3 * jitter(index, 37));
    context.fillStyle = fillStyle;
    context.beginPath();
    context.arc(x + jx, y + jy, dabRadius, 0, Math.PI * 2);
    context.fill();
    context.globalAlpha = alpha * 0.45;
    for (let grain = 0; grain < 2; grain += 1) {
      const gx = x + (jitter(index, 53 + grain) - 0.5) * radius * 2.4;
      const gy = y + (jitter(index, 67 + grain) - 0.5) * radius * 2.4;
      context.beginPath();
      context.arc(gx, gy, radius * 0.2, 0, Math.PI * 2);
      context.fill();
    }
    return;
  }

  if (isRealCanvas) {
    const cached = getCachedDabTipEntry(kind, style.color, radius, hardness, index);
    if (cached) {
      const dabAlpha = kind === "mypaint" || kind === "charcoal" || kind === "pastel"
        ? alpha * 0.9
        : kind === "krita-auto"
          ? alpha * 0.95
          : kind === "crayon"
            ? alpha * 0.92
            : kind === "chalk"
              ? alpha * 0.88
              : alpha;
      context.globalAlpha = dabAlpha;
      const tipScale = Number.isFinite(radius) && radius > 0 ? radius / cached.bakedRadius : 1;
      blitTipCanvas(
        context,
        cached.canvas,
        x,
        y,
        cached.canvas.width * tipScale,
        cached.canvas.height * tipScale,
        tipRotationRadians,
      );
      return;
    }
  }

  if (kind === "airbrush" || kind === "watercolor") {
    let fillStyle: string | CanvasGradient = style.color;
    if (typeof context.createRadialGradient === "function") {
      const gradient = context.createRadialGradient(x, y, radius * hardness * 0.85, x, y, radius);
      if (gradient && typeof gradient.addColorStop === "function") {
        if (kind === "watercolor") {
          applyWatercolorFallbackGradientStops(gradient, style.color);
        } else {
          gradient.addColorStop(0, style.color);
          gradient.addColorStop(1, "transparent");
        }
        fillStyle = gradient;
      }
    }
    context.fillStyle = fillStyle;
    context.globalAlpha = alpha;
    context.beginPath();
    context.arc(x, y, radius, 0, Math.PI * 2);
    context.fill();
    if (kind === "watercolor") {
      context.globalAlpha = alpha * 0.08;
      context.strokeStyle = style.color;
      context.lineWidth = Math.max(0.5, radius * 0.18);
      context.beginPath();
      context.arc(x, y, radius * 0.88, 0, Math.PI * 2);
      context.stroke();
    }
    return;
  }

  if (kind === "mypaint" || kind === "krita-auto") {
    let fillStyle: string | CanvasGradient = style.color;
    if (typeof context.createRadialGradient === "function") {
      const gradient = context.createRadialGradient(
        x,
        y,
        radius * hardness * (kind === "mypaint" ? 0.5 : 0.7),
        x,
        y,
        radius,
      );
      if (gradient && typeof gradient.addColorStop === "function") {
        if (kind === "mypaint") {
          applyMypaintSoftGradientStops(gradient, style.color, hardness);
        } else {
          gradient.addColorStop(0, style.color);
          gradient.addColorStop(1, style.color);
          gradient.addColorStop(1, "transparent");
        }
        fillStyle = gradient;
      }
    }
    context.fillStyle = fillStyle;
    context.globalAlpha = alpha * (kind === "mypaint" ? 0.9 : 0.95);
    context.beginPath();
    context.arc(x, y, radius, 0, Math.PI * 2);
    context.fill();
    return;
  }

  context.globalAlpha = alpha;
  context.fillStyle = style.color;
  context.beginPath();
  context.arc(x, y, radius, 0, Math.PI * 2);
  context.fill();
}

export function drawStampDabDirect(
  context: CanvasRenderingContext2D,
  style: StudioStampBrushStyle,
  x: number,
  y: number,
  radius: number,
  alpha: number,
  index: number,
  jitter: (seed: number, salt: number) => number,
  tipRotationRadians?: number,
): void {
  const chiselRatio = style.mypaintCc0Dynamics?.ellipticalRatio ?? 0;
  if (chiselRatio > 1 && typeof context.translate === "function") {
    const angle = ((style.mypaintCc0Dynamics?.ellipticalAngleDegrees ?? 0) * Math.PI) / 180;
    context.save();
    try {
      context.translate(x, y);
      context.rotate(angle);
      context.scale(1, 1 / chiselRatio);
      drawRoundDab(context, style, 0, 0, radius, alpha, index, jitter, tipRotationRadians);
    } finally {
      context.restore();
    }
    return;
  }
  drawRoundDab(context, style, x, y, radius, alpha, index, jitter, tipRotationRadians);
}

export function drawStampDab(
  context: CanvasRenderingContext2D,
  style: StudioStampBrushStyle,
  x: number,
  y: number,
  radius: number,
  alpha: number,
  index: number,
  jitter: (seed: number, salt: number) => number,
  tipRotationRadians?: number,
): void {
  const chiselRatio = style.mypaintCc0Dynamics?.ellipticalRatio ?? 0;
  if (chiselRatio > 1 && typeof context.translate === "function") {
    drawStampDabDirect(context, style, x, y, radius, alpha, index, jitter, tipRotationRadians);
    return;
  }
  const prevAlpha = context.globalAlpha;
  const prevFill = context.fillStyle;
  const isWatercolor = style.kind === "watercolor";
  const prevStroke = isWatercolor ? context.strokeStyle : "";
  const prevLineWidth = isWatercolor ? context.lineWidth : 0;
  try {
    drawRoundDab(context, style, x, y, radius, alpha, index, jitter, tipRotationRadians);
  } finally {
    context.globalAlpha = prevAlpha;
    context.fillStyle = prevFill;
    if (isWatercolor) {
      context.strokeStyle = prevStroke;
      context.lineWidth = prevLineWidth;
    }
  }
}
