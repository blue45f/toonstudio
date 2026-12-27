import type {
  StudioStageViewportClipBox,
  StudioStageViewportClipViewport,
} from "../canvas/studio-stage-viewport-clip";

/** View-only quarter-turn rotation. Positive angles follow Konva's clockwise screen rotation. */
export type StudioViewRotation = 0 | 90 | 180 | 270;

export interface StudioViewShortcutEvent {
  code?: string;
  key?: string;
  keyCode?: number;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  repeat?: boolean;
  isComposing?: boolean;
}

export type StudioViewShortcut =
  | "zoom-in"
  | "zoom-out"
  | "fit-width"
  | "actual-pixels"
  | "fullscreen"
  | "toggle-grayscale"
  | "save-view"
  | "restore-view"
  | "toggle-perspective-guide";

export interface StudioViewSnapshot {
  pageId: string;
  scale: number;
  zoom: number;
  /** Document-local coordinate under the center of the viewport. */
  centerX: number;
  /** Document-local coordinate under the center of the viewport. */
  centerY: number;
  canvasFlipH: boolean;
  canvasRotation: StudioViewRotation;
}

export interface CaptureStudioViewInput {
  pageId: string;
  scale: number;
  zoom: number;
  scrollLeft: number;
  scrollTop: number;
  viewportWidth: number;
  viewportHeight: number;
  canvasWidth: number;
  canvasHeight: number;
  canvasFlipH: boolean;
  /** Optional until StudioPage wires its view state; omitted input preserves the legacy 0-degree view. */
  canvasRotation?: number;
}

export interface RestoreStudioViewInput {
  snapshot: StudioViewSnapshot;
  pageId: string;
  viewportWidth: number;
  viewportHeight: number;
  canvasWidth: number;
  canvasHeight: number;
}

export interface StudioViewRestorePlan {
  scale: number;
  zoom: number;
  scrollLeft: number;
  scrollTop: number;
  canvasFlipH: boolean;
  canvasRotation: StudioViewRotation;
}

export interface StudioViewStageLayoutInput {
  /** Unscaled document dimensions. */
  documentWidth: number;
  documentHeight: number;
  /** Effective display scale (`fit scale * user zoom`). */
  scale: number;
  canvasFlipH: boolean;
  canvasRotation?: number;
}

export interface StudioCanvasStageLayoutInput extends StudioViewStageLayoutInput {
  /**
   * Lay the Stage out as the document itself rather than as the artist's screen.
   *
   * Set while saving, exporting or capturing a timelapse frame. Every view-only decision has to be
   * off in that mode, because those paths read Stage pixels as the document: a quarter turn or a
   * horizontal flip would be baked into the output, and any Stage box smaller than
   * `document × scale` would silently crop it.
   */
  captureDocumentView: boolean;
  /**
   * Live scroll viewport of the canvas host, when the adaptive viewport clip is armed.
   *
   * Only the editor canvas passes this. `captureDocumentView` discards it unconditionally, which
   * is what keeps every export, save, thumbnail and timelapse path on the full-document Stage
   * without each of them having to know the clip exists.
   */
  viewportClip?: StudioStageViewportClipViewport | null;
}

/** Stage layout for the editor canvas, including the on-screen document box it was clipped from. */
export interface StudioCanvasStageLayout extends StudioViewStageLayout {
  /**
   * The unclipped Stage box — the document's full on-screen footprint.
   *
   * The zoom host keeps this box even when the Stage does not: the scroll extent, drop coordinates,
   * the zoom anchor and every overlay positioned in document CSS space are measured against it.
   */
  readonly hostWidth: number;
  readonly hostHeight: number;
  /** Non-null when `width`/`height` describe a viewport window rather than the whole document. */
  readonly clip: StudioStageViewportClipBox | null;
}

/** Props needed to lay a transformed document out inside an axis-aligned Konva Stage. */
export interface StudioViewStageLayout {
  width: number;
  height: number;
  x: number;
  y: number;
  rotation: StudioViewRotation;
  scaleX: number;
  scaleY: number;
}

export interface StudioViewTransformInput {
  documentWidth: number;
  documentHeight: number;
  canvasFlipH: boolean;
  canvasRotation?: number;
}

export interface StudioViewPoint {
  x: number;
  y: number;
}

export interface StudioViewRect extends StudioViewPoint {
  width: number;
  height: number;
}

export interface StudioViewProjectedPoint extends StudioViewPoint {
  /** Unscaled width/height of the axis-aligned visual stage. */
  viewWidth: number;
  viewHeight: number;
}

export interface StudioViewScrollPlan {
  scrollLeft: number;
  scrollTop: number;
}

export interface StudioViewRotationTransitionInput extends StudioViewTransformInput {
  nextCanvasRotation: number;
  scale: number;
  scrollLeft: number;
  scrollTop: number;
  viewportWidth: number;
  viewportHeight: number;
}

export interface StudioViewRotationTransitionPlan extends StudioViewScrollPlan {
  canvasRotation: StudioViewRotation;
  documentPoint: StudioViewPoint;
}

export interface StudioViewClientRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface StudioVisibleDocumentPlacement {
  /** Center of the document area that is genuinely visible inside the scroll viewport. */
  center: StudioViewPoint;
  /** Axis-aligned visible bounds in document coordinates. */
  bounds: StudioViewRect;
}

export interface StudioViewZoomGestureAnchor {
  /** Client-space point used for the final scroll anchor. */
  clientX: number;
  clientY: number;
  /** Host-local transform-origin point. */
  originX: number;
  originY: number;
}

export interface StudioViewZoomGestureFrameInput {
  baseZoom: number;
  targetZoom: number;
  originX: number;
  originY: number;
  originClientX: number;
  originClientY: number;
  clientX: number;
  clientY: number;
  baseLeft: number;
  baseTop: number;
  baseWidth: number;
  baseHeight: number;
  wrapLeft: number;
  wrapTop: number;
  viewportWidth: number;
  viewportHeight: number;
}

export interface StudioViewZoomGestureFrame {
  scale: number;
  translateX: number;
  translateY: number;
  targetScrollLeft: number;
  targetScrollTop: number;
}
