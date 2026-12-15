export interface StudioTransformBox {
  x: number;
  y: number;
  width: number;
  height: number;
  rotation?: number;
}

/** Figma/PowerPoint-style precision rotation: hold Shift to quantize every 15 degrees. */
export const STUDIO_TRANSFORM_ROTATION_STEP_DEG = 15;
export const STUDIO_TRANSFORM_ROTATION_SNAPS = Array.from(
  { length: 360 / STUDIO_TRANSFORM_ROTATION_STEP_DEG },
  (_, index) => index * STUDIO_TRANSFORM_ROTATION_STEP_DEG,
);
/** The nearest 15-degree stop is at most 7.5 degrees away, so Shift always produces a stop. */
export const STUDIO_TRANSFORM_ROTATION_SNAP_TOLERANCE_DEG =
  STUDIO_TRANSFORM_ROTATION_STEP_DEG / 2;

/** Geometry may become tiny; only the on-screen controls keep a large hit target. */
export const STUDIO_TRANSFORM_MIN_VISUAL_GEOMETRY_PX = 1;

export function studioTransformMinimumDocumentSize(effectiveScale: number): number {
  const scale = Number.isFinite(effectiveScale) && effectiveScale > 0 ? effectiveScale : 1;
  return STUDIO_TRANSFORM_MIN_VISUAL_GEOMETRY_PX / scale;
}

function finiteBox(box: StudioTransformBox): boolean {
  return Number.isFinite(box.x)
    && Number.isFinite(box.y)
    && Number.isFinite(box.width)
    && Number.isFinite(box.height);
}

/**
 * Stops at the minimum size on the pointer's path instead of returning the previous box.
 * Returning `oldBox` makes the handle jump and feel sticky near the limit; interpolation keeps the
 * opposite edge/centre trajectory continuous for corner, side and Alt/Option-centred scaling.
 */
export function constrainStudioTransformBox<T extends StudioTransformBox>(
  oldBox: T,
  newBox: T,
  minimumSize: number,
): T {
  if (!finiteBox(newBox)) return oldBox;
  const minimum = Number.isFinite(minimumSize) && minimumSize > 0 ? minimumSize : 0;
  if (minimum === 0) return newBox;

  let progress = 1;
  for (const dimension of ["width", "height"] as const) {
    const oldSize = oldBox[dimension];
    const nextSize = newBox[dimension];
    if (nextSize >= minimum) continue;
    // Documents created before this rule may already be sub-pixel. Let them grow naturally, while
    // refusing only further shrinkage, so selecting an old tiny object never strands its handles.
    if (oldSize < minimum && nextSize >= oldSize) continue;
    const delta = nextSize - oldSize;
    if (!Number.isFinite(delta) || delta === 0) {
      progress = 0;
      continue;
    }
    const boundaryProgress = (minimum - oldSize) / delta;
    progress = Math.min(progress, Math.max(0, Math.min(1, boundaryProgress)));
  }

  if (progress >= 1) return newBox;
  const interpolate = (from: number, to: number) => from + (to - from) * progress;
  return {
    ...newBox,
    x: interpolate(oldBox.x, newBox.x),
    y: interpolate(oldBox.y, newBox.y),
    width: interpolate(oldBox.width, newBox.width),
    height: interpolate(oldBox.height, newBox.height),
  };
}

export interface StudioResizeSnapReferenceBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

function nearestSnapTarget(candidate: number, stops: readonly number[], threshold: number): number | null {
  let bestTarget: number | null = null;
  let bestDist = threshold + 1e-6;
  for (const stop of stops) {
    const dist = Math.abs(stop - candidate);
    if (dist <= bestDist) {
      bestDist = dist;
      bestTarget = stop;
    }
  }
  return bestTarget;
}

/**
 * Snaps actively resized edges (left/right/top/bottom) against sibling objects before enforcing
 * minimum transform bounds. Skips snapping when box is rotated so oblique handles never drift.
 */
export function snapResizeTransformBox<T extends StudioTransformBox>(
  oldBox: T,
  newBox: T,
  referenceBoxes: readonly StudioResizeSnapReferenceBox[],
  options: {
    readonly minimumSize: number;
    readonly snapThreshold?: number;
    readonly preserveAspectRatio?: boolean;
  },
): T {
  const constrained = constrainStudioTransformBox(oldBox, newBox, options.minimumSize);
  if (
    referenceBoxes.length === 0
    || Math.abs(oldBox.rotation ?? 0) > 1e-3
    || Math.abs(constrained.rotation ?? 0) > 1e-3
  ) {
    return constrained;
  }
  const threshold = options.snapThreshold ?? 6;
  if (!(threshold > 0)) return constrained;

  const movedLeft = Math.abs(constrained.x - oldBox.x) > 1e-3;
  const oldRight = oldBox.x + oldBox.width;
  const newRight = constrained.x + constrained.width;
  const movedRight = Math.abs(newRight - oldRight) > 1e-3;
  const movedTop = Math.abs(constrained.y - oldBox.y) > 1e-3;
  const oldBottom = oldBox.y + oldBox.height;
  const newBottom = constrained.y + constrained.height;
  const movedBottom = Math.abs(newBottom - oldBottom) > 1e-3;

  const xStops: number[] = [];
  const yStops: number[] = [];
  for (const ref of referenceBoxes) {
    if (!Number.isFinite(ref.x) || !Number.isFinite(ref.y) || !(ref.width > 0) || !(ref.height > 0)) continue;
    xStops.push(ref.x, ref.x + ref.width * 0.5, ref.x + ref.width);
    yStops.push(ref.y, ref.y + ref.height * 0.5, ref.y + ref.height);
  }
  if (xStops.length === 0) return constrained;

  let nextX = constrained.x;
  let nextW = constrained.width;
  let nextY = constrained.y;
  let nextH = constrained.height;
  let snappedX = false;
  let snappedY = false;

  if (movedLeft && !movedRight) {
    const snapL = nearestSnapTarget(constrained.x, xStops, threshold);
    if (snapL !== null && oldRight - snapL >= options.minimumSize) {
      nextX = snapL;
      nextW = oldRight - snapL;
      snappedX = true;
    }
  } else if (movedRight && !movedLeft) {
    const snapR = nearestSnapTarget(newRight, xStops, threshold);
    if (snapR !== null && snapR - constrained.x >= options.minimumSize) {
      nextW = snapR - constrained.x;
      snappedX = true;
    }
  }

  if (movedTop && !movedBottom) {
    const snapT = nearestSnapTarget(constrained.y, yStops, threshold);
    if (snapT !== null && oldBottom - snapT >= options.minimumSize) {
      nextY = snapT;
      nextH = oldBottom - snapT;
      snappedY = true;
    }
  } else if (movedBottom && !movedTop) {
    const snapB = nearestSnapTarget(newBottom, yStops, threshold);
    if (snapB !== null && snapB - constrained.y >= options.minimumSize) {
      nextH = snapB - constrained.y;
      snappedY = true;
    }
  }

  if (options.preserveAspectRatio && constrained.width > 0 && constrained.height > 0) {
    const ratio = constrained.width / constrained.height;
    if (snappedX && !snappedY) {
      nextH = Math.max(options.minimumSize, nextW / ratio);
      if (movedTop && !movedBottom) nextY = oldBottom - nextH;
    } else if (snappedY && !snappedX) {
      nextW = Math.max(options.minimumSize, nextH * ratio);
      if (movedLeft && !movedRight) nextX = oldRight - nextW;
    }
  }

  return constrainStudioTransformBox(oldBox, {
    ...constrained,
    x: nextX,
    y: nextY,
    width: nextW,
    height: nextH,
  }, options.minimumSize);
}
