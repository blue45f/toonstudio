import { parseStudioProceduralSvgRenderUri, parseStudioProceduralSvgSource } from "@toonstudio/contracts/studio-procedural-svg";
import type { El } from "../studio-element-model";
import {
  hasActiveImageFilters,
  type ImageFilterFields,
} from "./studio-konva-filter-fields";

export const STUDIO_SKIA_SPECIALIST_RASTER_ANIMATION_INTERVAL_MS = 80;

export type StudioSkiaSpecialistRasterElement =
  Extract<El, { type: "image" }> & ImageFilterFields;

// Mirrors the authoritative filter-mask surface ID contract without importing its Zod/schema graph
// into the Studio entry. Invalid external IDs remain outside retained-renderer admission.
const STUDIO_FILTER_MASK_SURFACE_ID_PATTERN =
  /^filter-mask:v1:[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

function hasEnabledFilterMask(element: StudioSkiaSpecialistRasterElement): boolean {
  const hasSource = Boolean(element.filterMaskSrc)
    || (
      typeof element.filterMaskSurfaceId === "string"
      && STUDIO_FILTER_MASK_SURFACE_ID_PATTERN.test(element.filterMaskSurfaceId)
    );
  return hasSource && element.filterMaskEnabled !== false;
}

function hasEnabledLayerMask(element: StudioSkiaSpecialistRasterElement): boolean {
  return Boolean(element.maskSrc) && element.maskEnabled !== false;
}

/** 정본 URI와 임대가 만든 SVG 투영 모두 브라우저에서 PNG로 준비한다. */
export function isStudioSkiaProceduralSvgImage(element: El): boolean {
  return element.type === "image" && (
    parseStudioProceduralSvgRenderUri(element.src) !== null
    || (/^data:image\/svg\+xml[;,]/iu.test(element.src)
      && parseStudioProceduralSvgSource(element.proceduralSvg) !== null)
  );
}

/** Lightweight admission predicate. Pixel/filter preparation remains behind a dynamic boundary. */
export function requiresStudioSkiaSpecialistRaster(
  element: El,
): element is StudioSkiaSpecialistRasterElement {
  if (element.type !== "image") return false;
  return isStudioSkiaProceduralSvgImage(element)
    || hasActiveImageFilters(element)
    || hasEnabledFilterMask(element)
    || hasEnabledLayerMask(element)
    || element.isAnimatedGif === true
    || (element.frames?.length ?? 0) > 1;
}

/** 지금 보이는 그림 가운데 따로 준비해야 하는 것. 큰 그림은 준비하는 데 화면이 멈추므로, 숨긴 그림은 보일 때 준비한다. */
export function isShownStudioSkiaSpecialistRaster(element: El): element is StudioSkiaSpecialistRasterElement {
  return !element.hidden && (element.opacity ?? 1) > 0 && requiresStudioSkiaSpecialistRaster(element);
}
