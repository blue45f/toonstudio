/**
 * Shared mark compositor for live, bounded committed, and direct legacy coverage paths.
 */

import {
  prepareStudioBrushSoftFalloffTintedStampSurface,
  STUDIO_BRUSH_SOFT_FALLOFF_STAMP_GUTTER_PIXELS,
  STUDIO_BRUSH_SOFT_FALLOFF_STAMP_RESOLUTION,
} from "../studio-brush-soft-falloff-stamp";
import {
  acquireStudioBrushTextureStampSurface,
  type StudioBrushTextureStampSurfaceFactory,
} from "../studio-brush-textured-stamp";
import {
  drawOrientedStampSurface,
  drawTransformedArcEllipseFallback,
  type DirectTransformContextLike,
} from "../studio-dynamic-brush-stamp-draw";
import {
  COVERAGE_TAU,
  clampAlpha,
  defaultSurfaceFactory,
  type StudioDynamicBrushCoverageMark,
  type StudioDynamicBrushLegacyDestinationContext,
} from "./contracts";

/** Path2D memo for frozen carrier ribbons, keyed by ribbon identity (see the paint path below). */
const RIBBON_PATH_CACHE = new WeakMap<object, Path2D>();

/**
 * Shared mark compositor for live, bounded committed and direct legacy paths. Keeping procedural
 * falloff here prevents pointer-up/replay from changing the airbrush footprint.
 */
export function renderStudioDynamicBrushCoverageMark(
  context: StudioDynamicBrushLegacyDestinationContext,
  mark: StudioDynamicBrushCoverageMark,
  alphaMultiplier = 1,
  textureSurfaceFactory: StudioBrushTextureStampSurfaceFactory =
    defaultSurfaceFactory,
  tileBaseTransform: Float64Array | null = null,
): boolean {
  context.globalAlpha = clampAlpha(mark.alpha * alphaMultiplier);
  if (mark.ribbon) {
    if (
      mark.ribbon.kind === "competitor-specialty-ribbon-polygon"
      && mark.ribbon.contourStyles
    ) {
      let contourIndex = 0;
      while (contourIndex < mark.ribbon.polygons.length) {
        const style = mark.ribbon.contourStyles[contourIndex]!;
        context.globalAlpha = clampAlpha(
          mark.alpha * alphaMultiplier * style.alphaMultiplier,
        );
        if (context.fillStyle !== style.color) context.fillStyle = style.color;
        context.beginPath();
        do {
          const points = mark.ribbon.polygons[contourIndex]!;
          const len = points.length;
          if (len >= 2) {
            const firstX = points[0];
            const firstY = points[1];
            if (firstX !== undefined && firstY !== undefined) {
              context.moveTo(firstX, firstY);
              for (let index = 2; index < len; index += 2) {
                const x = points[index];
                const y = points[index + 1];
                if (x === undefined || y === undefined) break;
                context.lineTo(x, y);
              }
              context.closePath();
            }
          }
          contourIndex += 1;
        } while (
          contourIndex < mark.ribbon.polygons.length
          && mark.ribbon.contourStyles[contourIndex]?.role === style.role
          && mark.ribbon.contourStyles[contourIndex]?.color === style.color
          && mark.ribbon.contourStyles[contourIndex]?.alphaMultiplier
            === style.alphaMultiplier
        );
        if (contourIndex > 0) {
          // Same-winding subpaths are one non-zero union. Applying alpha once to the complete
          // semantic layer prevents a cusp or self-crossing from becoming darker than a straight
          // segment while keeping body/highlight/shadow as separate physical paint layers.
          context.fill();
        }
      }
      return false;
    }
    if (context.fillStyle !== mark.color) context.fillStyle = mark.color;
    if (typeof Path2D !== "undefined") {
      let path = RIBBON_PATH_CACHE.get(mark.ribbon);
      if (!path) {
        path = new Path2D();
        const polygons = mark.ribbon.polygons;
        for (let pIndex = 0; pIndex < polygons.length; pIndex += 1) {
          const points = polygons[pIndex]!;
          const len = points.length;
          if (len < 2) continue;
          path.moveTo(points[0]!, points[1]!);
          for (let index = 2; index < len; index += 2) {
            path.lineTo(points[index]!, points[index + 1]!);
          }
          path.closePath();
        }
        RIBBON_PATH_CACHE.set(mark.ribbon, path);
      }
      try {
        context.fill(path);
        return false;
      } catch {
        // Fallback for mock contexts that do not accept Path2D in fill()
      }
    }
    context.beginPath();
    const polygons = mark.ribbon.polygons;
    for (let pIndex = 0; pIndex < polygons.length; pIndex += 1) {
      const points = polygons[pIndex]!;
      const len = points.length;
      if (len < 2) continue;
      context.moveTo(points[0]!, points[1]!);
      for (let index = 2; index < len; index += 2) {
        context.lineTo(points[index]!, points[index + 1]!);
      }
      context.closePath();
    }
    context.fill();
    return false;
  }
  if (mark.texture) {
    const alphaMap = mark.texture.alphaMap;
    const surface = acquireStudioBrushTextureStampSurface(alphaMap, mark.color, textureSurfaceFactory);
    if (!surface) throw new Error("studio-brush-texture-stamp-unavailable");
    return drawOrientedStampSurface(context as DirectTransformContextLike, surface, alphaMap.size, alphaMap.size, mark.x, mark.y, mark.radiusX, mark.radiusY, mark.angleRadians, tileBaseTransform);
  }
  if (!mark.falloff) {
    if (context.fillStyle !== mark.color) context.fillStyle = mark.color;
    if (typeof context.ellipse === "function") {
      context.beginPath();
      context.ellipse(mark.x, mark.y, mark.radiusX, mark.radiusY, mark.angleRadians, 0, COVERAGE_TAU);
      context.fill();
      return false;
    }
    if (mark.angleRadians === 0 && mark.radiusX === mark.radiusY) {
      context.beginPath();
      context.arc(mark.x, mark.y, mark.radiusX, 0, COVERAGE_TAU);
      context.fill();
      return false;
    }
    return drawTransformedArcEllipseFallback(context as DirectTransformContextLike, mark.x, mark.y, mark.radiusX, mark.radiusY, mark.angleRadians, tileBaseTransform);
  }

  const surface = prepareStudioBrushSoftFalloffTintedStampSurface(
    mark.falloff.exponent, mark.color, textureSurfaceFactory, STUDIO_BRUSH_SOFT_FALLOFF_STAMP_RESOLUTION, mark.falloff.tone,
  );
  if (!surface) throw new Error("studio-brush-soft-falloff-stamp-unavailable");
  const overscan = (STUDIO_BRUSH_SOFT_FALLOFF_STAMP_RESOLUTION + STUDIO_BRUSH_SOFT_FALLOFF_STAMP_GUTTER_PIXELS * 2) / STUDIO_BRUSH_SOFT_FALLOFF_STAMP_RESOLUTION;
  return drawOrientedStampSurface(context as DirectTransformContextLike, surface, surface.width, surface.height, mark.x, mark.y, mark.radiusX * overscan, mark.radiusY * overscan, mark.angleRadians, tileBaseTransform);
}

/** Frozen direct compositor used only when an omitted/legacy paint model selects it up front. */
export function renderStudioDynamicBrushLegacyMarks(
  context: StudioDynamicBrushLegacyDestinationContext,
  marks: readonly StudioDynamicBrushCoverageMark[],
  opacity: number,
  textureSurfaceFactory: StudioBrushTextureStampSurfaceFactory = defaultSurfaceFactory,
): void {
  context.save();
  const inheritedAlpha = clampAlpha(context.globalAlpha), strokeOpacity = clampAlpha(opacity);
  for (const mark of marks) {
    if (mark.alpha <= 0) continue;
    renderStudioDynamicBrushCoverageMark(context, mark, inheritedAlpha * strokeOpacity, textureSurfaceFactory);
  }
  context.restore();
}
