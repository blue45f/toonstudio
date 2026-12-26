import type Konva from "konva";

export interface KonvaStagePointerLookupLike {
  _getPointerById?(pointerId: number): { x: number; y: number } | undefined;
  setPointersPositions?(evt: unknown): void;
}

export interface KonvaTransformerAnchorEventLike {
  readonly pointerId?: number;
  readonly evt?: {
    readonly pointerId?: number;
    readonly touches?: ReadonlyArray<unknown>;
    readonly changedTouches?: ReadonlyArray<{ readonly identifier?: number }>;
  };
  readonly target?: {
    getStage?(): KonvaStagePointerLookupLike | null | undefined;
  };
}

export interface KonvaTransformerGuardTargetLike {
  getStage?(): KonvaStagePointerLookupLike | null | undefined;
  _handleMouseDown?(event: KonvaTransformerAnchorEventLike): void;
}

const KONVA_DEFAULT_MOUSE_POINTER_ID = 999;
const guardedTransformers = new WeakSet<object>();

function resolveAnchorPointerId(event: KonvaTransformerAnchorEventLike | undefined): number | null {
  if (typeof event?.pointerId === "number") return event.pointerId;
  const evt = event?.evt;
  if (!evt) return KONVA_DEFAULT_MOUSE_POINTER_ID;
  if (evt.touches) {
    const touchId = evt.changedTouches?.[0]?.identifier;
    return typeof touchId === "number" ? touchId : null;
  }
  if (typeof evt.pointerId === "number") return evt.pointerId;
  return KONVA_DEFAULT_MOUSE_POINTER_ID;
}

/**
 * Guards Konva 10.14.0's `Transformer._handleMouseDown` against Mobile Safari / multi-touch
 * anchor clicks where `stage._getPointerById(pointerId)` is missing (upstream PR #2109),
 * preventing a thrown TypeError from wedging `_transforming = true` and leaking window listeners.
 */
export function installKonvaTransformerPointerGuard(
  transformer: Konva.Transformer | KonvaTransformerGuardTargetLike | null | undefined,
): void {
  if (!transformer || typeof transformer !== "object") return;
  const target = transformer as KonvaTransformerGuardTargetLike;
  if (guardedTransformers.has(target) || typeof target._handleMouseDown !== "function") return;
  const originalHandleMouseDown = target._handleMouseDown;
  target._handleMouseDown = function guardedHandleMouseDown(
    this: KonvaTransformerGuardTargetLike,
    event: KonvaTransformerAnchorEventLike,
  ): void {
    const stage = event?.target?.getStage?.() ?? this.getStage?.();
    if (!stage) return;
    if (typeof stage._getPointerById === "function") {
      const pointerId = resolveAnchorPointerId(event);
      if (pointerId === null) return;
      let pointer = stage._getPointerById(pointerId);
      if (!pointer && event?.evt && typeof stage.setPointersPositions === "function") {
        stage.setPointersPositions(event.evt);
        pointer = stage._getPointerById(pointerId);
      }
      if (!pointer) return;
    }
    originalHandleMouseDown.call(this, event);
  };
  guardedTransformers.add(target);
}
