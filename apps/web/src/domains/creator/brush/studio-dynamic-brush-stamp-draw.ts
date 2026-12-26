/**
 * Direct-transform Canvas2D stamp & fallback ellipse helpers for dynamic brush coverage marks.
 * Uses `setTransform` directly when `getTransform` is available (zero per-dab save/restore),
 * while falling back to save/translate/rotate/restore on minimal test mocks without `getTransform`.
 */

const TAU = Math.PI * 2;

export interface DirectTransformContextLike {
  imageSmoothingEnabled?: boolean;
  imageSmoothingQuality?: ImageSmoothingQuality;
  save(): void;
  restore(): void;
  translate(x: number, y: number): void;
  rotate(angle: number): void;
  scale(x: number, y: number): void;
  beginPath(): void;
  arc(x: number, y: number, radius: number, startAngle: number, endAngle: number): void;
  fill(): void;
  drawImage(
    image: CanvasImageSource,
    sx: number,
    sy: number,
    sw: number,
    sh: number,
    dx: number,
    dy: number,
    dw: number,
    dh: number,
  ): void;
  getTransform?: () => { a: number; b: number; c: number; d: number; e: number; f: number };
  setTransform?: (a: number, b: number, c: number, d: number, e: number, f: number) => void;
}

export function drawOrientedStampSurface(
  context: DirectTransformContextLike,
  surface: CanvasImageSource,
  srcWidth: number,
  srcHeight: number,
  x: number,
  y: number,
  dstRadiusX: number,
  dstRadiusY: number,
  angleRadians: number,
  baseTransform: Float64Array | null,
): boolean {
  if (
    typeof context.setTransform === "function"
    && (baseTransform !== null || typeof context.getTransform === "function")
  ) {
    const base = baseTransform ?? context.getTransform!();
    const ba = baseTransform ? baseTransform[0]! : (base as DOMMatrix).a;
    const bb = baseTransform ? baseTransform[1]! : (base as DOMMatrix).b;
    const bc = baseTransform ? baseTransform[2]! : (base as DOMMatrix).c;
    const bd = baseTransform ? baseTransform[3]! : (base as DOMMatrix).d;
    const be = baseTransform ? baseTransform[4]! : (base as DOMMatrix).e;
    const bf = baseTransform ? baseTransform[5]! : (base as DOMMatrix).f;
    const cos = Math.cos(angleRadians);
    const sin = Math.sin(angleRadians);
    let prevSmooth: boolean | undefined;
    let prevQuality: ImageSmoothingQuality | undefined;
    let transformApplied = false;
    try {
      if (!baseTransform) {
        if ("imageSmoothingEnabled" in context && context.imageSmoothingEnabled !== true) {
          prevSmooth = context.imageSmoothingEnabled;
          context.imageSmoothingEnabled = true;
        }
        if ("imageSmoothingQuality" in context && context.imageSmoothingQuality !== "high") {
          prevQuality = context.imageSmoothingQuality;
          context.imageSmoothingQuality = "high";
        }
      }
      context.setTransform(
        ba * cos + bc * sin,
        bb * cos + bd * sin,
        bc * cos - ba * sin,
        bd * cos - bb * sin,
        ba * x + bc * y + be,
        bb * x + bd * y + bf,
      );
      transformApplied = true;
      context.drawImage(surface, 0, 0, srcWidth, srcHeight, -dstRadiusX, -dstRadiusY, dstRadiusX * 2, dstRadiusY * 2);
    } finally {
      if (!baseTransform) {
        if (transformApplied) context.setTransform(ba, bb, bc, bd, be, bf);
        if (prevSmooth !== undefined) context.imageSmoothingEnabled = prevSmooth;
        if (prevQuality !== undefined) context.imageSmoothingQuality = prevQuality;
      }
    }
    return true;
  }
  context.save();
  try {
    context.translate(x, y);
    context.rotate(angleRadians);
    if ("imageSmoothingEnabled" in context) context.imageSmoothingEnabled = true;
    if ("imageSmoothingQuality" in context) context.imageSmoothingQuality = "high";
    context.drawImage(surface, 0, 0, srcWidth, srcHeight, -dstRadiusX, -dstRadiusY, dstRadiusX * 2, dstRadiusY * 2);
  } finally {
    context.restore();
  }
  return false;
}

export function drawTransformedArcEllipseFallback(
  context: DirectTransformContextLike,
  x: number,
  y: number,
  radiusX: number,
  radiusY: number,
  angleRadians: number,
  baseTransform: Float64Array | null,
): boolean {
  if (
    typeof context.setTransform === "function"
    && (baseTransform !== null || typeof context.getTransform === "function")
  ) {
    const base = baseTransform ?? context.getTransform!();
    const ba = baseTransform ? baseTransform[0]! : (base as DOMMatrix).a;
    const bb = baseTransform ? baseTransform[1]! : (base as DOMMatrix).b;
    const bc = baseTransform ? baseTransform[2]! : (base as DOMMatrix).c;
    const bd = baseTransform ? baseTransform[3]! : (base as DOMMatrix).d;
    const be = baseTransform ? baseTransform[4]! : (base as DOMMatrix).e;
    const bf = baseTransform ? baseTransform[5]! : (base as DOMMatrix).f;
    const cos = Math.cos(angleRadians);
    const sin = Math.sin(angleRadians);
    const sy = radiusY / radiusX;
    let transformApplied = false;
    try {
      context.setTransform(
        ba * cos + bc * sin,
        bb * cos + bd * sin,
        (bc * cos - ba * sin) * sy,
        (bd * cos - bb * sin) * sy,
        ba * x + bc * y + be,
        bb * x + bd * y + bf,
      );
      transformApplied = true;
      context.beginPath();
      context.arc(0, 0, radiusX, 0, TAU);
      context.fill();
    } finally {
      if (!baseTransform && transformApplied) context.setTransform(ba, bb, bc, bd, be, bf);
    }
    return true;
  }
  context.save();
  try {
    context.translate(x, y);
    context.rotate(angleRadians);
    context.scale(1, radiusY / radiusX);
    context.beginPath();
    context.arc(0, 0, radiusX, 0, TAU);
    context.fill();
  } finally {
    context.restore();
  }
  return false;
}
