/**
 * Konva binding for the live transform preview — the only renderer-aware piece.
 *
 * Applies the engine-agnostic attrs from `studio-live-transform-preview.ts` onto the stroke's
 * draggable wrapper node imperatively: zero React commits per pointer frame, the same hot-path
 * discipline the drag mirrors in `studio-selection-chrome-mirror.ts` follow. A future non-Konva
 * scene backend replaces this file and keeps the math module untouched.
 */
import { STUDIO_LIVE_TRANSFORM_PREVIEW_NEUTRAL_ATTRS } from "./studio-live-transform-preview";

import type { StudioLiveTransformPreviewNodeAttrs } from "./studio-live-transform-preview";
import type { StudioNodeLike, StudioStageLike } from "./canvas/studio-stage-handle-types";

export function applyStudioLiveTransformPreviewNodeAttrs(
  node: StudioNodeLike,
  attrs: StudioLiveTransformPreviewNodeAttrs
): void {
  node.position({ x: attrs.x, y: attrs.y });
  node.rotation(attrs.rotationDeg);
  node.scale({ x: attrs.scaleX, y: attrs.scaleY });
  node.offset({ x: attrs.offsetX, y: attrs.offsetY });
}

export function resetStudioLiveTransformPreviewNodeAttrs(node: StudioNodeLike): void {
  applyStudioLiveTransformPreviewNodeAttrs(
    node,
    STUDIO_LIVE_TRANSFORM_PREVIEW_NEUTRAL_ATTRS
  );
}

/**
 * Does this element also exist as a second copy somewhere in the scene that the preview cannot move?
 *
 * `clipBelow` renders the stroke twice: the visible node, and a copy inside a `ClipMaskGroup`
 * acting as the upper element's mask. The preview drives the visible node only, so the mask copy
 * would keep the old geometry — the clipped artwork above would not follow the ink, then snap to a
 * different result at commit once both copies re-render from the new points. The honest answer is
 * to skip the preview and let this gesture commit at release.
 */
export function studioLiveTransformPreviewHasUnmovedDuplicate(
  stage: StudioStageLike,
  elementId: string,
  previewNode: StudioNodeLike
): boolean {
  return stage
    .find((node: StudioNodeLike) => node.getAttr("studioElementId") === elementId)
    .some((node) => node !== previewNode && !studioLiveTransformPreviewEligible(node));
}

/**
 * Attr set on a wrapper whose subtree cannot show an affine preview. Marked at render time and read here.
 *
 * - Symmetry (document layer): copies are generated about world axes and the model stores no axis
 *   angle, so the preview's `A ∘ S` and the commit's `S ∘ A` diverge whenever the two do not commute.
 * - `ClipMaskGroup`: the mask copy inside does not follow the visible node.
 */
export const STUDIO_LIVE_TRANSFORM_PREVIEW_BLOCKED_ATTR =
  "studioLiveTransformPreviewBlocked";

/**
 * A preview target under a cached ancestor (`BlendIsolationGroup` flattens its subtree to a bitmap)
 * must also fall back to commit-at-release: mutating attrs below a cache never repaints, so the
 * gesture would look dead while actually rearming a stale raster.
 */
export function studioLiveTransformPreviewEligible(node: StudioNodeLike): boolean {
  let current: StudioNodeLike | null = node;
  while (current) {
    if (current.isCached()) return false;
    if (current.getAttr(STUDIO_LIVE_TRANSFORM_PREVIEW_BLOCKED_ATTR) === true) return false;
    current = current.getParent();
  }
  return true;
}
