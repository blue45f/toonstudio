import type { StudioContainerLike, StudioSceneLayerLike, StudioSceneNodeLike, StudioSceneTransformerLike } from "../canvas/studio-stage-handle-types";

/** Stable, hit-testable owner for Konva's authored shadow while FrameGraph paints document pixels. */
export const STUDIO_KONVA_DOCUMENT_SHADOW_NAME =
  "studio-konva-document-shadow";

type LiftedNodeRestorePhase =
  | "complete"
  | "owned-in-drag-layer"
  | "moved-home-position-pending"
  | "position-restored-z-pending"
  | "externally-reparented";

export interface LiftedNodeRecord {
  readonly node: StudioSceneNodeLike;
  readonly parent: StudioContainerLike;
  readonly zIndex: number;
  phase: LiftedNodeRestorePhase;
  restoreAbsolutePosition: { x: number; y: number } | null;
  /** True only when this session observed moveTo reach the captured parent. */
  moveReachedHome: boolean;
}

export interface StudioSingleObjectDragLayerSession {
  readonly elementId: string;
  readonly mainLayer: StudioSceneLayerLike;
  readonly dragLayer: StudioSceneLayerLike;
  readonly target: StudioSceneNodeLike;
  readonly transformer: StudioSceneTransformerLike | null;
  readonly lifted: readonly LiftedNodeRecord[];
  /** Whether canvas authority receipts are deferred or must complete inside this transition. */
  readonly presentationMode: "deferred-batch" | "synchronous-authority";
  restored: boolean;
}

interface StudioSingleObjectDragLayerRestoreResult {
  readonly attempted: boolean;
  /** Ownership/geometry writes that still need another phase-aware retry. */
  readonly structuralErrors: readonly unknown[];
  /** Nodes are home, but Transformer/canvas pixels did not acknowledge the restored scene. */
  readonly presentationErrors: readonly unknown[];
  readonly errors: readonly unknown[];
}

const STUDIO_SINGLE_OBJECT_RECOVERY_INITIAL_DELAY_MS = 16;
const STUDIO_SINGLE_OBJECT_RECOVERY_MAX_DELAY_MS = 1_000;
const pendingStudioSingleObjectRecoveries = new Set<StudioSingleObjectDragLayerSession>();
let studioSingleObjectRecoveryTimer: ReturnType<typeof setTimeout> | null = null;
let studioSingleObjectRecoveryDelayMs = STUDIO_SINGLE_OBJECT_RECOVERY_INITIAL_DELAY_MS;

interface StudioSingleObjectRecoveryConflictInput {
  readonly elementId: string | null;
  readonly dragLayer: StudioSceneLayerLike | null;
  readonly nodes: readonly (StudioSceneNodeLike | null | undefined)[];
}

export function studioSingleObjectRecoveryConflicts(
  input: StudioSingleObjectRecoveryConflictInput,
): boolean {
  const nodes = new Set(input.nodes.filter((node): node is StudioSceneNodeLike => node != null));
  for (const session of pendingStudioSingleObjectRecoveries) {
    if (input.elementId && session.elementId === input.elementId) return true;
    // The transform/drag Layer and Transformer are shared across selections. A different element
    // still cannot claim them while an older setup rollback owns unfinished records there.
    if (input.dragLayer && session.dragLayer === input.dragLayer) return true;
    if (
      nodes.has(session.target)
      || (session.transformer !== null && nodes.has(session.transformer))
      || session.lifted.some((record) => nodes.has(record.node))
    ) {
      return true;
    }
  }
  return false;
}

/** O(number of exceptional recovery leases), normally O(0), for transform-start exclusion. */
export function studioSingleObjectDragLayerRecoveryPendingForElement(
  elementId: string,
): boolean {
  return studioSingleObjectRecoveryConflicts({ elementId, dragLayer: null, nodes: [] });
}

/**
 * Restore every still-owned record independently.
 *
 * `restored` is set up front as a re-entrancy seal, but is reopened after a partial failure so a
 * later owner cleanup can retry only the records still left in the drag Layer. Nodes already
 * restored (or claimed by React/another owner) are skipped on that retry.
 */
function restoreStudioSingleObjectDragLayerInternal(
  session: StudioSingleObjectDragLayerSession | null,
): StudioSingleObjectDragLayerRestoreResult {
  if (!session || session.restored) {
    return {
      attempted: false,
      structuralErrors: [],
      presentationErrors: [],
      errors: [],
    };
  }
  session.restored = true;
  const structuralErrors: unknown[] = [];
  const presentationErrors: unknown[] = [];
  const records = [...session.lifted].sort((left, right) => left.zIndex - right.zIndex);

  for (const record of records) {
    if (record.phase === "complete" || record.phase === "externally-reparented") continue;
    try {
      if (record.phase === "owned-in-drag-layer") {
        const currentParent = record.node.getParent();
        if (currentParent !== session.dragLayer) {
          // `moveTo(home)` may mutate and then throw. A captured absolute position proves this was
          // our partial restore and lets the next call resume; otherwise React/another owner moved
          // the node and this session must not reclaim it.
          if (currentParent === record.parent && record.moveReachedHome) {
            record.phase = "moved-home-position-pending";
          } else {
            record.phase = "externally-reparented";
            continue;
          }
        } else {
          if (record.restoreAbsolutePosition === null) {
            record.restoreAbsolutePosition = record.node.getAbsolutePosition();
          }
          try {
            record.node.moveTo(record.parent);
          } catch (error) {
            if (record.node.getParent() === record.parent) {
              record.moveReachedHome = true;
              record.phase = "moved-home-position-pending";
            }
            throw error;
          }
          record.moveReachedHome = true;
          record.phase = "moved-home-position-pending";
        }
      }

      if (record.phase === "moved-home-position-pending") {
        if (record.node.getParent() !== record.parent) {
          record.phase = "externally-reparented";
          continue;
        }
        const absolutePosition = record.restoreAbsolutePosition;
        if (absolutePosition === null) {
          throw new Error("Missing absolute position for a partially restored Studio Layer node");
        }
        record.node.absolutePosition(absolutePosition);
        record.phase = "position-restored-z-pending";
      }

      if (record.phase !== "position-restored-z-pending") continue;
      const lastIndex = Math.max(0, record.parent.getChildren().length - 1);
      record.node.zIndex(Math.min(record.zIndex, lastIndex));
      record.phase = "complete";
    } catch (error) {
      structuralErrors.push(error);
    }
  }
  try {
    session.transformer?.forceUpdate();
  } catch (error) {
    presentationErrors.push(error);
  }
  try {
    if (session.presentationMode === "synchronous-authority") {
      session.mainLayer.drawScene();
    } else {
      session.mainLayer.batchDraw();
    }
  } catch (error) {
    presentationErrors.push(error);
  }
  try {
    if (session.presentationMode === "synchronous-authority") {
      session.dragLayer.drawScene();
    } else {
      session.dragLayer.batchDraw();
    }
  } catch (error) {
    presentationErrors.push(error);
  }
  const errors = [...structuralErrors, ...presentationErrors];
  if (errors.length > 0) session.restored = false;
  return {
    attempted: true,
    structuralErrors,
    presentationErrors,
    errors,
  };
}

/**
 * A scene host may apply a move/position/z write and then throw. Resume the recorded phase inside
 * this call so neither setup rollback nor pointer-up can lose the only reference to lifted nodes.
 */
function restoreStudioSingleObjectDragLayerWithRetries(
  session: StudioSingleObjectDragLayerSession | null,
): StudioSingleObjectDragLayerRestoreResult {
  let attempted = false;
  let latest: StudioSingleObjectDragLayerRestoreResult = {
    attempted: false,
    structuralErrors: [],
    presentationErrors: [],
    errors: [],
  };
  for (let attempt = 0; attempt < 3; attempt += 1) {
    latest = restoreStudioSingleObjectDragLayerInternal(session);
    attempted ||= latest.attempted;
    if (latest.errors.length === 0) return { ...latest, attempted };
  }
  return { ...latest, attempted };
}

function requestStudioSingleObjectRecoveryPass(): void {
  if (studioSingleObjectRecoveryTimer !== null || pendingStudioSingleObjectRecoveries.size === 0) {
    return;
  }
  try {
    studioSingleObjectRecoveryTimer = globalThis.setTimeout(() => {
      studioSingleObjectRecoveryTimer = null;
      for (const session of [...pendingStudioSingleObjectRecoveries]) {
        const result = restoreStudioSingleObjectDragLayerWithRetries(session);
        if (result.errors.length === 0) pendingStudioSingleObjectRecoveries.delete(session);
      }
      if (pendingStudioSingleObjectRecoveries.size === 0) {
        studioSingleObjectRecoveryDelayMs = STUDIO_SINGLE_OBJECT_RECOVERY_INITIAL_DELAY_MS;
        return;
      }
      studioSingleObjectRecoveryDelayMs = Math.min(
        STUDIO_SINGLE_OBJECT_RECOVERY_MAX_DELAY_MS,
        studioSingleObjectRecoveryDelayMs * 2,
      );
      requestStudioSingleObjectRecoveryPass();
    }, studioSingleObjectRecoveryDelayMs);
    (studioSingleObjectRecoveryTimer as unknown as { unref?: () => void }).unref?.();
  } catch {
    // The Set itself is the ownership lease. A later lift/restore call requests another pass even
    // if this host timer was temporarily unavailable; no lifted session reference is discarded.
    studioSingleObjectRecoveryTimer = null;
  }
}

/**
 * Transfer an incomplete structural/presentation cleanup to the Layer host.
 *
 * This is intentionally exported for renderer adapters: their own lifecycle retries authority
 * transfer, while this registry independently guarantees that a still-lifted node is never left
 * without an owner merely because the originating pointer session has resolved or setup threw.
 */
export function retainStudioSingleObjectDragLayerRecovery(
  session: StudioSingleObjectDragLayerSession | null,
): void {
  if (!session || session.restored) return;
  pendingStudioSingleObjectRecoveries.add(session);
  requestStudioSingleObjectRecoveryPass();
}

function releaseStudioSingleObjectDragLayerRecovery(
  session: StudioSingleObjectDragLayerSession | null,
): void {
  if (session) pendingStudioSingleObjectRecoveries.delete(session);
  if (pendingStudioSingleObjectRecoveries.size > 0) return;
  if (studioSingleObjectRecoveryTimer !== null) {
    globalThis.clearTimeout(studioSingleObjectRecoveryTimer);
    studioSingleObjectRecoveryTimer = null;
  }
  studioSingleObjectRecoveryDelayMs = STUDIO_SINGLE_OBJECT_RECOVERY_INITIAL_DELAY_MS;
}

/** Move a captured ownership set transactionally, rolling every still-owned record back on error. */
export function performStudioSingleObjectLayerLift(
  session: StudioSingleObjectDragLayerSession,
): StudioSingleObjectDragLayerSession {
  try {
    for (const record of session.lifted) {
      // Mark ownership before moveTo so a host implementation that mutates and then throws is
      // still included in rollback. A non-mutating failure is harmless: restore sees it already
      // home with no captured position and classifies it as externally reparented.
      record.phase = "owned-in-drag-layer";
      record.node.moveTo(session.dragLayer);
    }
    session.transformer?.forceUpdate();
    if (session.presentationMode === "synchronous-authority") {
      // This lift can run inside the preview rAF. Synchronously clear the departed canvas and
      // acknowledge the new canvas before returning; a queued batch would leave both authorities
      // visible in the browser's imminent paint. Any failure enters the same phase-aware rollback.
      session.mainLayer.drawScene();
      session.dragLayer.drawScene();
    } else {
      session.mainLayer.batchDraw();
      session.dragLayer.batchDraw();
    }
    return session;
  } catch (error) {
    // Setup has not returned a session to its caller yet, so rollback must own the same bounded,
    // phase-aware retry contract as public cleanup. In particular, a final moveTo that mutates and
    // throws must not strand wrapper/proxy/Transformer in the gesture Layer.
    const rollback = restoreStudioSingleObjectDragLayerWithRetries(session);
    if (rollback.errors.length > 0) {
      // `begin` cannot return this session to its caller, so the Layer module must retain the only
      // recovery lease before propagating the setup failure.
      retainStudioSingleObjectDragLayerRecovery(session);
      throw new AggregateError(
        [error, ...rollback.errors],
        "Studio Layer lift failed and rollback was incomplete",
        { cause: error },
      );
    }
    throw error;
  }
}

export interface BeginStudioSingleObjectDragLayerOptions {
  readonly target: StudioSceneNodeLike;
  readonly selectedElementId: string | null;
  readonly selectionSize: number;
  readonly mainLayer: StudioSceneLayerLike | null;
  readonly dragLayer: StudioSceneLayerLike | null;
  readonly transformer?: StudioSceneTransformerLike | null;
  readonly selectedIsDraw: boolean;
  readonly hasMaskOrClip: boolean;
  /** destination-out, clip-below and authored blend modes need the document layer as a backdrop. */
  readonly layerSensitiveComposite?: boolean;
}

export function studioLiftHomeParent(
  node: StudioSceneNodeLike,
  layer: StudioSceneLayerLike,
): StudioContainerLike | null {
  const parent = node.getParent();
  if (parent === layer) return layer;
  if (
    parent?.getParent() === layer
    && parent.getClassName() === "Group"
    && parent.name() === STUDIO_KONVA_DOCUMENT_SHADOW_NAME
  ) {
    return parent;
  }
  return null;
}

export function nodeCompositeIsLayerSensitive(node: StudioSceneNodeLike): boolean {
  const operation = node.getAttr("globalCompositeOperation");
  return (
    typeof operation === "string"
    && operation.length > 0
    && operation !== "source-over"
  );
}

function authoredCompositeOperationIsLayerSensitive(
  target: StudioSceneNodeLike,
  root: StudioSceneNodeLike,
): boolean {
  let current: StudioSceneNodeLike | null = target;
  while (current) {
    if (nodeCompositeIsLayerSensitive(current)) return true;
    if (current === root) break;
    current = current.getParent();
  }
  return false;
}

/**
 * Lift one already-selected draggable object into a small, otherwise-empty Layer.
 *
 * Konva redraws the whole owning Layer whenever a draggable node changes position. The Studio
 * document Layer can contain hundreds of pressure strokes, cached masks and images, so one pointer
 * frame can otherwise repaint the entire page. The lift keeps the React-owned scene graph intact
 * logically, but gives Konva a tiny raster invalidation surface for the duration of the gesture.
 *
 * Deliberate exclusions:
 * - multi/group selections (their peers and atomic preview still live in the document Layer),
 * - Transformer anchors (the target is not an authored element node),
 * - draw elements (their point-backed wrapper and selection chrome have a separate live contract),
 * - clipped/cached/masked or non-source-over roots (a separate canvas cannot reproduce backdrop
 *   blending or a parent clip exactly).
 */
export function beginStudioSingleObjectDragLayer(
  options: BeginStudioSingleObjectDragLayerOptions,
): StudioSingleObjectDragLayerSession | null {
  const {
    target,
    selectedElementId,
    selectionSize,
    mainLayer,
    dragLayer,
    transformer = null,
    selectedIsDraw,
    hasMaskOrClip,
    layerSensitiveComposite = false,
  } = options;

  if (
    !selectedElementId
    || selectionSize !== 1
    || !mainLayer
    || !dragLayer
    || mainLayer === dragLayer
    || mainLayer.getStage() === null
    || mainLayer.getStage() !== dragLayer.getStage()
    || target.getLayer() !== mainLayer
    || target.getAttr("studioElementId") !== selectedElementId
    || target.draggable() !== true
    || selectedIsDraw
    || hasMaskOrClip
    || layerSensitiveComposite
    || studioSingleObjectRecoveryConflicts({
      elementId: selectedElementId,
      dragLayer,
      nodes: [target, transformer],
    })
  ) {
    return null;
  }

  const targetHomeParent = studioLiftHomeParent(target, mainLayer);
  const movingRoot = target;
  if (
    !targetHomeParent
    || movingRoot.isCached()
    || authoredCompositeOperationIsLayerSensitive(target, movingRoot)
  ) {
    return null;
  }

  const roots: StudioSceneNodeLike[] = [movingRoot];
  let liftedTransformer: StudioSceneTransformerLike | null = null;
  if (
    transformer
    && transformer.getLayer() === mainLayer
    && transformer.nodes().includes(target)
  ) {
    roots.push(transformer);
    liftedTransformer = transformer;
  }

  // Capture every index before moving the first node; removals compact the remaining indices.
  const lifted: LiftedNodeRecord[] = roots.map((node) => ({
    node,
    parent: node === movingRoot ? targetHomeParent : mainLayer,
    zIndex: node.zIndex(),
    phase: "complete",
    restoreAbsolutePosition: null,
    moveReachedHome: false,
  }));
  // One full document repaint removes the lifted object. Subsequent pointer frames invalidate only
  // dragLayer; its sibling Layer shares the Stage transform, so local and absolute geometry agree.
  return performStudioSingleObjectLayerLift({
    elementId: selectedElementId,
    mainLayer,
    dragLayer,
    target,
    transformer: liftedTransformer,
    lifted,
    presentationMode: "deferred-batch",
    restored: false,
  });
}

/** Restore the imperative lift without changing the object's live drag position or transform. */
export function restoreStudioSingleObjectDragLayer(
  session: StudioSingleObjectDragLayerSession | null,
): boolean {
  // Persistent host failure still returns false and leaves the session retryable/fail-closed.
  const result = restoreStudioSingleObjectDragLayerWithRetries(session);
  if (result.errors.length > 0) retainStudioSingleObjectDragLayerRecovery(session);
  else releaseStudioSingleObjectDragLayerRecovery(session);
  return result.errors.length === 0 && result.attempted;
}
