/** 획 하나를 변형하는 동안 따로 띄우는 레이어. 끌어 옮길 때의 레이어는 `single-object-drag-layer.ts`가 맡는다. */

import type { StudioContainerLike, StudioSceneLayerLike, StudioSceneNodeLike, StudioSceneTransformerLike } from "../canvas/studio-stage-handle-types";
import {
  type LiftedNodeRecord,
  nodeCompositeIsLayerSensitive,
  performStudioSingleObjectLayerLift,
  studioLiftHomeParent,
  type StudioSingleObjectDragLayerSession,
  studioSingleObjectRecoveryConflicts,
} from "./single-object-drag-layer";

/** Explicit promise that a visible main-Layer sibling paints no pixels during a transform. */
export const STUDIO_LIVE_TRANSFORM_Z_ORDER_EXEMPT_ATTR =
  "studioLiveTransformZOrderExempt";

/**
 * Layer-sensitive composite anywhere in `node`'s subtree, itself included.
 *
 * The ancestor walk above answers the drag lift's question ("does anything between the dragged
 * node and the Layer blend against the backdrop?"), and that sufficed there because draw elements
 * were excluded outright. A stroke's own paint nodes live BELOW its wrapper — StudioDrawNode
 * hangs `globalCompositeOperation` on the shapes it emits (highlighter/wash multiply passes among
 * them) — so the transform lift, whose whole subject is a stroke, has to look down instead.
 */
function subtreeCompositeIsLayerSensitive(node: StudioSceneNodeLike): boolean {
  if (nodeCompositeIsLayerSensitive(node)) return true;
  const children = (node as StudioContainerLike).getChildren?.();
  if (!children) return false;
  for (const child of children) {
    if (subtreeCompositeIsLayerSensitive(child)) return true;
  }
  return false;
}

/**
 * Does anything painted ABOVE `node` in its Layer depend on `node` staying below it?
 *
 * The drag Layer is drawn after the whole document Layer, so a lifted node paints above every
 * later sibling for the gesture's duration. For an opaque overlap that is the usual "manipulated
 * object rides on top" convention, but a later `destination-out` eraser stroke — a first-class
 * element in this editor — stops erasing the lifted stroke entirely: the erased pixels reappear
 * for the whole gesture and vanish again at commit. Refuse the lift there rather than previewing
 * artwork the commit will not produce.
 */
function laterSiblingDependsOnStackingBelow(node: StudioSceneNodeLike): boolean {
  const parent = node.getParent();
  if (!parent) return false;
  const index = node.zIndex();
  return parent
    .getChildren()
    .some((sibling) => sibling.zIndex() > index && subtreeCompositeIsLayerSensitive(sibling));
}

/**
 * A visible Konva Container does not necessarily paint. Selection overlays deliberately keep an
 * outer Group mounted while their indicator child is parked, and treating that empty shell as
 * artwork makes every otherwise-safe exact lift fail closed. Recurse to leaf nodes so the z-order
 * gate continues to reject real paint while admitting empty/fully-hidden UI containers.
 */
function subtreeHasVisiblePaint(node: StudioSceneNodeLike): boolean {
  try {
    // Siblings share the same ancestor visibility/opacity. Inspect local authored state so the
    // reserved document shadow's authority opacity cannot make real Vello-painted siblings look
    // empty to the z-order gate.
    if (!node.visible() || node.opacity() <= 0) return false;
    // A cached container can replay pixels even when its current children are hidden or empty.
    if (node.isCached()) return true;
    const children = (node as StudioContainerLike).getChildren?.();
    if (children) return children.some((child) => subtreeHasVisiblePaint(child));
    return true;
  } catch {
    // Unreadable paint state is not positive evidence that moving above it preserves composition.
    return true;
  }
}

/**
 * An exact transform draft is expected to match the committed document, including occlusion.
 * Because the isolated drag Layer paints after the document Layer, lifting below any ordinary
 * visible authored sibling would put the draft above that sibling for the gesture and drop it
 * back below on commit. Gesture chrome is explicitly exempt because it is lifted alongside the
 * wrapper; other selection indicators have already been parked before this preflight.
 */
function laterVisiblePaintingSibling(
  node: StudioSceneNodeLike,
  exempt: ReadonlySet<StudioSceneNodeLike>,
): boolean {
  const parent = node.getParent();
  if (!parent) return false;
  const index = node.zIndex();
  return parent.getChildren().some((sibling) => {
    if (sibling.zIndex() <= index || exempt.has(sibling)) return false;
    try {
      if (sibling.getAttr(STUDIO_LIVE_TRANSFORM_Z_ORDER_EXEMPT_ATTR) === true) {
        return false;
      }
      return subtreeHasVisiblePaint(sibling);
    } catch {
      // A node whose paint state cannot be read is not evidence that reordering it is safe.
      return true;
    }
  });
}

/**
 * Can this whole set of wrappers be drafted together on the isolated Layer without lying about
 * stacking?
 *
 * A multi-selection draft hides every selected wrapper at once and repaints the transformed copies
 * in the draft root, which the isolated Layer draws AFTER the entire document Layer. So the
 * selection as a whole moves to the top for the duration of the gesture. That is invisible only
 * when nothing else was painting above it -- otherwise a stroke that sits under an image would
 * jump in front of it while the handles move and drop back behind at release, and a later
 * `destination-out` eraser would stop erasing the selection entirely.
 *
 * Checking the LOWEST member is sufficient and necessary: every later painting sibling is above the
 * lowest, and members of the selection are exempt because they are all lifted together and keep
 * their relative order inside the draft root. Split parents mean the members interleave with
 * content this check cannot see, so that fails closed too.
 *
 * Same evidence standard as the single-object lift, one level up; the single lift's own
 * `laterVisiblePaintingSibling` is what this delegates to.
 */
export function studioLiveTransformGroupStackingIsolatable(
  wrappers: readonly StudioSceneNodeLike[],
): boolean {
  if (wrappers.length === 0) return false;
  const selection = new Set(wrappers);
  if (selection.size !== wrappers.length) return false;
  try {
    const parent = wrappers[0]!.getParent();
    if (!parent) return false;
    let lowest = wrappers[0]!;
    for (const wrapper of wrappers) {
      if (wrapper.getParent() !== parent) return false;
      if (wrapper.zIndex() < lowest.zIndex()) lowest = wrapper;
    }
    return !laterVisiblePaintingSibling(lowest, selection);
  } catch {
    // Unreadable scene state is not positive evidence that the reorder preserves composition.
    return false;
  }
}

export interface BeginStudioSingleDrawTransformLayerOptions {
  readonly elementId: string;
  /** The stroke's draggable wrapper — the node the live transform preview projects onto. */
  readonly wrapper: StudioSceneNodeLike;
  /** The invisible gesture Rect the group-resize Transformer manipulates. */
  readonly proxy: StudioSceneNodeLike;
  readonly transformer: StudioSceneTransformerLike;
  readonly dragLayer: StudioSceneLayerLike | null;
}

export interface BeginStudioSingleDrawTransformSourceLayerOptions {
  readonly elementId: string;
  /** Authoritative stroke wrapper. It remains in the document Layer until this claim succeeds. */
  readonly wrapper: StudioSceneNodeLike;
  /** Already-isolated Transformer, refreshed when source ownership crosses Layer boundaries. */
  readonly transformer: StudioSceneTransformerLike;
  readonly dragLayer: StudioSceneLayerLike | null;
}

/**
 * Isolate only the resize proxy and Transformer at gesture begin.
 *
 * Admission depends on the first real target frame, so moving the authored wrapper here is too
 * early: an over-budget/rejected gesture would make every handle repaint rasterize that source in
 * the chrome Layer. This claim deliberately leaves the wrapper in its document Layer. A later
 * admitted frame can add a separate source claim with
 * `beginStudioSingleDrawTransformSourceLayer`; both claims use the same phase-aware restore path.
 */
export function beginStudioSingleDrawTransformChromeLayer(
  options: BeginStudioSingleDrawTransformLayerOptions,
): StudioSingleObjectDragLayerSession | null {
  const { elementId, wrapper, proxy, transformer, dragLayer } = options;
  const mainLayer = wrapper.getLayer();
  if (
    !mainLayer
    || !dragLayer
    || mainLayer === dragLayer
    || mainLayer.getStage() === null
    || mainLayer.getStage() !== dragLayer.getStage()
    || wrapper.getAttr("studioElementId") !== elementId
    || proxy.getParent() !== mainLayer
    || transformer.getParent() !== mainLayer
    || studioSingleObjectRecoveryConflicts({
      elementId,
      dragLayer,
      nodes: [wrapper, proxy, transformer],
    })
  ) {
    return null;
  }

  const roots: StudioSceneNodeLike[] = [proxy, transformer];
  const lifted: LiftedNodeRecord[] = roots.map((node) => ({
    node,
    parent: mainLayer,
    zIndex: node.zIndex(),
    phase: "complete",
    restoreAbsolutePosition: null,
    moveReachedHome: false,
  }));
  return performStudioSingleObjectLayerLift({
    elementId,
    mainLayer,
    dragLayer,
    target: wrapper,
    transformer,
    lifted,
    presentationMode: "synchronous-authority",
    restored: false,
  });
}

/**
 * Claim the authoritative stroke for an already-admitted frame.
 *
 * This is intentionally independent from the chrome claim. A rejected frame never calls it, and
 * an admitted-to-rejected transition restores only this session while the handles remain isolated.
 * Composition and z-order gates are evaluated at the actual authority transition, after gesture
 * chrome has left the document Layer, so only authored paint can refuse the source lift.
 */
export function beginStudioSingleDrawTransformSourceLayer(
  options: BeginStudioSingleDrawTransformSourceLayerOptions,
): StudioSingleObjectDragLayerSession | null {
  const { elementId, wrapper, transformer, dragLayer } = options;
  const mainLayer = wrapper.getLayer();
  const wrapperHomeParent = mainLayer
    ? studioLiftHomeParent(wrapper, mainLayer)
    : null;
  if (
    !mainLayer
    || !dragLayer
    || mainLayer === dragLayer
    || mainLayer.getStage() === null
    || mainLayer.getStage() !== dragLayer.getStage()
    || wrapper.getAttr("studioElementId") !== elementId
    || !wrapperHomeParent
    || wrapper.isCached()
    || subtreeCompositeIsLayerSensitive(wrapper)
    || laterSiblingDependsOnStackingBelow(wrapper)
    || laterVisiblePaintingSibling(wrapper, new Set())
    || transformer.getLayer() !== dragLayer
    || studioSingleObjectRecoveryConflicts({
      elementId,
      dragLayer,
      nodes: [wrapper, transformer],
    })
  ) {
    return null;
  }

  const lifted: LiftedNodeRecord[] = [{
    node: wrapper,
    parent: wrapperHomeParent,
    zIndex: wrapper.zIndex(),
    phase: "complete",
    restoreAbsolutePosition: null,
    moveReachedHome: false,
  }];
  return performStudioSingleObjectLayerLift({
    elementId,
    mainLayer,
    dragLayer,
    target: wrapper,
    transformer,
    lifted,
    presentationMode: "synchronous-authority",
    restored: false,
  });
}

/**
 * Lift a single draw stroke plus its transform gesture chrome for a scale/rotate gesture.
 *
 * The drag lift above deliberately excludes draw elements because their selection chrome mirrors
 * live in the document Layer — chrome writes would re-invalidate the big Layer every frame and
 * void the lift. A transform gesture is different: the live preview parks that chrome and gates
 * its mirrors (`STUDIO_LIVE_TRANSFORM_PREVIEW_ACTIVE_ATTR`), so for the gesture's duration the
 * only per-frame invalidations are the stroke, the proxy and the Transformer — exactly the nodes
 * moved here. On a stroke-heavy page this turns "repaint the whole document per anchor frame"
 * (measured ~80-157ms per drawScene) into repainting one stroke plus handles.
 *
 * Same fail-closed exclusions as the drag lift: a clipped wrapper (neither a direct Layer child
 * nor a direct child of the reserved document-shadow owner), a cached root, or a layer-sensitive
 * composite refuses the lift and the transform stays release-only. Composite is checked over the
 * whole SUBTREE, not just the wrapper: the
 * eraser's destination-out rides the wrapper, but a highlighter's multiply passes are emitted by
 * StudioDrawNode as descendant shapes, and lifting those onto an empty Layer would blend them
 * against transparency instead of the artwork — a visible appearance change for the gesture.
 */
export function beginStudioSingleDrawTransformLayer(
  options: BeginStudioSingleDrawTransformLayerOptions,
): StudioSingleObjectDragLayerSession | null {
  const { elementId, wrapper, proxy, transformer, dragLayer } = options;
  const mainLayer = wrapper.getLayer();
  const wrapperHomeParent = mainLayer
    ? studioLiftHomeParent(wrapper, mainLayer)
    : null;
  if (
    !mainLayer
    || !dragLayer
    || mainLayer === dragLayer
    || mainLayer.getStage() === null
    || mainLayer.getStage() !== dragLayer.getStage()
    || wrapper.getAttr("studioElementId") !== elementId
    || !wrapperHomeParent
    || wrapper.isCached()
    || subtreeCompositeIsLayerSensitive(wrapper)
    || laterSiblingDependsOnStackingBelow(wrapper)
    || laterVisiblePaintingSibling(wrapper, new Set([proxy, transformer]))
    || proxy.getLayer() !== mainLayer
    || transformer.getLayer() !== mainLayer
    || studioSingleObjectRecoveryConflicts({
      elementId,
      dragLayer,
      nodes: [wrapper, proxy, transformer],
    })
  ) {
    return null;
  }

  const roots: StudioSceneNodeLike[] = [wrapper, proxy, transformer];
  const lifted: LiftedNodeRecord[] = roots.map((node) => ({
    node,
    parent: node === wrapper ? wrapperHomeParent : mainLayer,
    zIndex: node.zIndex(),
    phase: "complete",
    restoreAbsolutePosition: null,
    moveReachedHome: false,
  }));
  return performStudioSingleObjectLayerLift({
    elementId,
    mainLayer,
    dragLayer,
    target: wrapper,
    transformer,
    lifted,
    presentationMode: "deferred-batch",
    restored: false,
  });
}
