import {
  claimStudioStrokeMoveTransport,
  isStudioStrokePointerEvent,
  isStudioTopLevelWindowBlur,
  resolveStudioPointerCaptureLoss,
  shouldCommitStudioStrokeOnPointerCancel,
  shouldEndStudioStrokeForReleasedContact,
  shouldPreserveStudioStrokeOnTransportAbort,
  tryCaptureStudioStrokePointer,
  tryReleaseStudioStrokePointer,
  type StudioPointerCaptureTarget,
  type StudioStrokePointerSession,
} from "../canvas/studio-pointer-input";

export interface StudioDrawingPointerEventTarget {
  addEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | AddEventListenerOptions
  ): void;
  removeEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | EventListenerOptions
  ): void;
}

export interface StudioDrawingPointerVisibilityTarget extends StudioDrawingPointerEventTarget {
  readonly visibilityState: DocumentVisibilityState;
}

export interface StudioDrawingPointerCaptureTarget extends StudioPointerCaptureTarget {
  addEventListener?: StudioDrawingPointerEventTarget["addEventListener"];
  removeEventListener?: StudioDrawingPointerEventTarget["removeEventListener"];
}

export interface StudioDrawingPointerLayerLike {
  /** Optional capability: renderer-neutral layers need not expose hit-canvas toggles. */
  listening?: { (): boolean; (value: boolean): unknown };
  getHitCanvas?: () => { readonly width: number; readonly height: number } | null | undefined;
  batchDraw?: () => unknown;
}

export interface StudioDrawingPointerStageLike {
  readonly content?: StudioDrawingPointerCaptureTarget | null;
  getLayers?: () => readonly StudioDrawingPointerLayerLike[];
}

/** 활성 획 동안 Konva 레이어 hit-testing(getImageData 1x1)을 중단하고 해제 시 원상 복구한다. */
function suspendStageLayerHitTesting(
  stage: StudioDrawingPointerStageLike | null | undefined,
): () => void {
  const previous: Array<{ readonly layer: StudioDrawingPointerLayerLike; readonly listening: boolean }> = [];
  let restored = false;
  const restore = (): void => {
    if (restored) return;
    restored = true;
    for (let i = previous.length - 1; i >= 0; i -= 1) {
      const entry = previous[i]!;
      try {
        entry.layer.listening?.(entry.listening);
        const hitCanvas = entry.layer.getHitCanvas?.();
        if (hitCanvas && (hitCanvas.width === 0 || hitCanvas.height === 0)) {
          entry.layer.batchDraw?.();
        }
      } catch {
        // 언마운트된 레이어는 나머지 레이어 복원을 막지 않는다.
      }
    }
  };
  try {
    if (typeof stage?.getLayers !== "function") return () => undefined;
    const layers = stage.getLayers();
    for (let i = 0; i < layers.length; i += 1) {
      const layer = layers[i];
      if (!layer || typeof layer.listening !== "function") continue;
      const wasListening = layer.listening();
      if (wasListening) {
        previous.push({ layer, listening: true });
        layer.listening(false);
      }
    }
  } catch {
    restore();
    return () => undefined;
  }
  return restore;
}

export type StudioDrawingPointerFinishReason =
  | "pointerup"
  | "pointercancel-prefix"
  | "released-contact"
  | "transport-abort"
  | "lost-capture"
  | "stale-takeover";

export interface StudioDrawingPointerFinishRequest {
  readonly cancelled: boolean;
  readonly consumeReleaseSample: boolean;
  readonly reason: StudioDrawingPointerFinishReason;
}

export interface StudioDrawingPointerTransportPorts {
  readonly getLastAuthoritativePointer: () => PointerEvent | null;
  readonly onAuthoritativeMove: (pointerEvent: PointerEvent) => void;
  /**
   * Preview-only low-latency signal. Pen attaches by default; touch/mouse opt in via
   * `enableHighFreqPointerRawUpdate`. It must never mutate durable stroke geometry.
   */
  readonly onRawPreviewMove: (pointerEvent: PointerEvent) => void;
  readonly onDiscard: () => void;
  readonly onFinish: (
    pointerEvent: PointerEvent,
    request: StudioDrawingPointerFinishRequest
  ) => void;
}

export interface StudioDrawingPointerTransportEnvironment {
  readonly documentTarget?: StudioDrawingPointerVisibilityTarget | null;
  readonly windowTarget?: StudioDrawingPointerEventTarget | null;
  /**
   * Opt-in `pointerrawupdate` preview listener for active `touch` and `mouse` contacts.
   * Defaults to `false` so pen-only high-frequency capture stays the default contract and
   * touch/mouse avoid unnecessary main-thread traffic unless explicitly enabled.
   */
  readonly enableHighFreqPointerRawUpdate?: boolean;
}

export interface StartStudioDrawingPointerTransportInput {
  readonly pointerEvent: PointerEvent;
  readonly session: StudioStrokePointerSession;
  readonly stage: StudioDrawingPointerStageLike | null | undefined;
}

export interface StartStudioDrawingPointerTransportResult {
  readonly captured: boolean;
  readonly started: boolean;
}

export interface StudioDrawingPointerTransportDiagnostics {
  readonly authoritativeMoveDeliveries: number;
  readonly rawPreviewDeliveries: number;
  readonly finishRequests: number;
  readonly discardRequests: number;
  /** Native move/end deliveries suppressed after this session had already claimed its terminal path. */
  readonly deliveriesAfterTerminalClaim: number;
}

interface MutableStudioDrawingPointerTransportDiagnostics {
  authoritativeMoveDeliveries: number;
  rawPreviewDeliveries: number;
  finishRequests: number;
  discardRequests: number;
  deliveriesAfterTerminalClaim: number;
}

function emptyTransportDiagnostics(): MutableStudioDrawingPointerTransportDiagnostics {
  return {
    authoritativeMoveDeliveries: 0,
    rawPreviewDeliveries: 0,
    finishRequests: 0,
    discardRequests: 0,
    deliveriesAfterTerminalClaim: 0,
  };
}

const EMPTY_PORTS: StudioDrawingPointerTransportPorts = {
  getLastAuthoritativePointer: () => null,
  onAuthoritativeMove: () => undefined,
  onRawPreviewMove: () => undefined,
  onDiscard: () => undefined,
  onFinish: () => undefined,
};

/** A session with no end signal and no samples past this quiet window is treated as dead. */
const STALE_STROKE_TAKEOVER_MS = 2000;

function isExactSessionRawPointerEvent(
  session: StudioStrokePointerSession,
  event: PointerEvent
): boolean {
  return isStudioStrokePointerEvent(session, event)
    && event.pointerType === session.pointerType;
}

function shouldAttachRawPreviewListener(
  pointerType: StudioStrokePointerSession["pointerType"],
  enableHighFreqPointerRawUpdate: boolean
): boolean {
  if (pointerType === "pen") return true;
  if (!enableHighFreqPointerRawUpdate) return false;
  return pointerType === "touch" || pointerType === "mouse";
}

function hasPointerCaptureSetter(value: unknown): value is StudioDrawingPointerCaptureTarget {
  if (!value || (typeof value !== "object" && typeof value !== "function")) return false;
  try {
    return typeof (value as StudioDrawingPointerCaptureTarget).setPointerCapture === "function";
  } catch {
    return false;
  }
}

function defaultWindowTarget(): StudioDrawingPointerEventTarget | null {
  const candidate = globalThis as Partial<StudioDrawingPointerEventTarget>;
  return typeof candidate.addEventListener === "function"
    && typeof candidate.removeEventListener === "function"
    ? candidate as StudioDrawingPointerEventTarget
    : null;
}

function defaultDocumentTarget(): StudioDrawingPointerVisibilityTarget | null {
  const candidate = globalThis.document as Partial<StudioDrawingPointerVisibilityTarget> | undefined;
  return candidate
    && typeof candidate.addEventListener === "function"
    && typeof candidate.removeEventListener === "function"
    && typeof candidate.visibilityState === "string"
    ? candidate as StudioDrawingPointerVisibilityTarget
    : null;
}

/**
 * Konva must retain its own event surface as the capture owner. Capturing an outer container would
 * retarget the rest of the gesture away from Stage; the native event target is only a fallback.
 */
export function resolveStudioDrawingPointerCaptureTarget(
  stage: StudioDrawingPointerStageLike | null | undefined,
  pointerEvent: PointerEvent
): StudioDrawingPointerCaptureTarget | null {
  try {
    if (hasPointerCaptureSetter(stage?.content)) return stage.content ?? null;
  } catch {
    // A detached/custom Stage can expose a throwing content accessor. Fall through to the event.
  }
  try {
    return hasPointerCaptureSetter(pointerEvent.target) ? pointerEvent.target : null;
  } catch {
    return null;
  }
}

/**
 * Owns the browser transport for exactly one drawing pointer. Domain mutation stays behind the
 * callback ports so this module remains React-, Konva-, CRDT-, and document-model-free.
 */
export class StudioDrawingPointerTransportController {
  private captureTarget: StudioDrawingPointerCaptureTarget | null = null;
  private diagnostics = emptyTransportDiagnostics();
  private terminalClaimed = false;
  private readonly handledNativeEndEvents = new WeakSet<PointerEvent>();
  private ports: StudioDrawingPointerTransportPorts = EMPTY_PORTS;
  private safetyCleanup: (() => void) | null = null;
  private session: StudioStrokePointerSession | null = null;

  constructor(
    private readonly environment: StudioDrawingPointerTransportEnvironment = {}
  ) {}

  updatePorts(ports: StudioDrawingPointerTransportPorts): void {
    this.ports = ports;
  }

  getSession(): StudioStrokePointerSession | null {
    return this.session;
  }

  getCaptureTarget(): StudioDrawingPointerCaptureTarget | null {
    return this.captureTarget;
  }

  getDiagnostics(): StudioDrawingPointerTransportDiagnostics {
    return { ...this.diagnostics };
  }

  owns(pointerEvent: PointerEvent): boolean {
    return isStudioStrokePointerEvent(this.session, pointerEvent);
  }

  replaceSession(session: StudioStrokePointerSession): boolean {
    if (!this.session || session.pointerId !== this.session.pointerId) return false;
    this.session = session;
    return true;
  }

  consumeHandledNativeEnd(pointerEvent: PointerEvent): boolean {
    return this.handledNativeEndEvents.delete(pointerEvent);
  }

  start(input: StartStudioDrawingPointerTransportInput): StartStudioDrawingPointerTransportResult {
    if (this.session && !this.takeoverStaleSession(input)) {
      return { captured: false, started: false };
    }
    if (!isStudioStrokePointerEvent(input.session, input.pointerEvent)) {
      return { captured: false, started: false };
    }

    const captureTarget = resolveStudioDrawingPointerCaptureTarget(
      input.stage,
      input.pointerEvent
    );
    this.diagnostics = emptyTransportDiagnostics();
    this.terminalClaimed = false;
    this.session = input.session;
    this.captureTarget = captureTarget;
    const captured = tryCaptureStudioStrokePointer(captureTarget, input.session.pointerId);
    let restoreHitTesting: (() => void) | null = null;
    try {
      restoreHitTesting = suspendStageLayerHitTesting(input.stage);
      const listenerCleanup = this.installSafetyListeners(input.session, captureTarget);
      this.safetyCleanup = () => {
        restoreHitTesting?.();
        restoreHitTesting = null;
        listenerCleanup();
      };
      return { captured, started: true };
    } catch {
      restoreHitTesting?.();
      // No partially armed session may survive an unusual host/WebView listener failure.
      this.release();
      return { captured: false, started: false };
    }
  }

  release(): void {
    const session = this.session;
    const captureTarget = this.captureTarget;
    const safetyCleanup = this.safetyCleanup;
    // Clear ownership before DOM teardown. releasePointerCapture can synchronously dispatch a loss
    // event in some hosts; that event must observe an already-closed session.
    this.session = null;
    this.captureTarget = null;
    this.safetyCleanup = null;
    this.terminalClaimed = false;
    safetyCleanup?.();
    if (session) tryReleaseStudioStrokePointer(captureTarget, session.pointerId);
  }

  /** StrictMode-safe lifecycle cleanup; the stable controller can be armed again after replay. */
  dispose(): void {
    this.release();
  }

  private noteDeliveryAfterTerminalClaim(): void {
    this.diagnostics.deliveriesAfterTerminalClaim += 1;
  }

  private takeoverStaleSession(input: StartStudioDrawingPointerTransportInput): boolean {
    const stale = this.session;
    if (!stale) return true;
    if (this.terminalClaimed) return false;
    const lastPointer = this.ports.getLastAuthoritativePointer();
    if (!lastPointer || !isStudioStrokePointerEvent(stale, lastPointer)) return false;
    const elapsed = input.pointerEvent.timeStamp - stale.lastAuthoritativeSample.timeStamp;
    if (!Number.isFinite(elapsed) || elapsed <= STALE_STROKE_TAKEOVER_MS) return false;
    this.requestFinish(lastPointer, {
      cancelled: false,
      consumeReleaseSample: false,
      reason: "stale-takeover",
    });
    const safetyCleanup = this.safetyCleanup;
    const captureTarget = this.captureTarget;
    this.session = null;
    this.captureTarget = null;
    this.safetyCleanup = null;
    this.terminalClaimed = false;
    safetyCleanup?.();
    tryReleaseStudioStrokePointer(captureTarget, stale.pointerId);
    return true;
  }

  private requestFinish(
    pointerEvent: PointerEvent,
    request: StudioDrawingPointerFinishRequest
  ): boolean {
    if (this.terminalClaimed) {
      this.noteDeliveryAfterTerminalClaim();
      return false;
    }
    this.terminalClaimed = true;
    this.diagnostics.finishRequests += 1;
    try {
      this.ports.onFinish(pointerEvent, request);
    } catch (cause) {
      // A throwing consumer must not leave a captured pointer and high-rate listeners armed.
      this.release();
      throw cause;
    }
    return true;
  }

  private requestDiscard(): boolean {
    if (this.terminalClaimed) {
      this.noteDeliveryAfterTerminalClaim();
      return false;
    }
    this.terminalClaimed = true;
    this.diagnostics.discardRequests += 1;
    try {
      this.ports.onDiscard();
    } catch (cause) {
      this.release();
      throw cause;
    }
    return true;
  }

  private installSafetyListeners(
    startedSession: StudioStrokePointerSession,
    captureTarget: StudioDrawingPointerCaptureTarget | null
  ): () => void {
    const pointerId = startedSession.pointerId;
    const windowTarget = Object.hasOwn(this.environment, "windowTarget")
      ? this.environment.windowTarget ?? null
      : defaultWindowTarget();
    const documentTarget = Object.hasOwn(this.environment, "documentTarget")
      ? this.environment.documentTarget ?? null
      : defaultDocumentTarget();
    const removers: Array<() => void> = [];
    const add = (
      target: StudioDrawingPointerEventTarget,
      type: string,
      listener: EventListener,
      options?: boolean | AddEventListenerOptions
    ) => {
      target.addEventListener(type, listener, options);
      removers.push(() => {
        try {
          target.removeEventListener(type, listener, options);
        } catch {
          // Detached WebView targets can throw during teardown; the remaining listeners still clear.
        }
      });
    };

    const onGlobalMove: EventListener = (event) => {
      const pointerEvent = event as PointerEvent;
      const session = this.session;
      if (!session || session.pointerId !== pointerId) return;
      if (this.terminalClaimed) {
        this.noteDeliveryAfterTerminalClaim();
        return;
      }
      if (shouldEndStudioStrokeForReleasedContact(session, pointerEvent)) {
        this.requestFinish(pointerEvent, {
          cancelled: false,
          consumeReleaseSample: false,
          reason: "released-contact",
        });
        return;
      }
      const claim = claimStudioStrokeMoveTransport(session, pointerEvent, "pointermove");
      this.session = claim.session;
      if (claim.accepted) {
        this.diagnostics.authoritativeMoveDeliveries += 1;
        this.ports.onAuthoritativeMove(pointerEvent);
      }
    };
    const onGlobalRawPreviewMove: EventListener = (event) => {
      const pointerEvent = event as PointerEvent;
      const session = this.session;
      if (!session || session.pointerId !== pointerId) return;
      if (this.terminalClaimed) {
        this.noteDeliveryAfterTerminalClaim();
        return;
      }
      if (!isExactSessionRawPointerEvent(session, pointerEvent)) return;
      const claim = claimStudioStrokeMoveTransport(session, pointerEvent, "pointerrawupdate");
      this.session = claim.session;
      // Pointer Events guarantees rawupdate before its corresponding processed move. Keep this
      // channel visual-only: the later pointermove/coalesced batch remains the sole ink authority.
      this.diagnostics.rawPreviewDeliveries += 1;
      this.ports.onRawPreviewMove(pointerEvent);
    };
    const onGlobalEnd: EventListener = (event) => {
      const pointerEvent = event as PointerEvent;
      if (!Number.isFinite(pointerEvent.pointerId) || pointerEvent.pointerId !== pointerId) return;
      const session = this.session;
      if (!session || session.pointerId !== pointerId) return;
      this.handledNativeEndEvents.add(pointerEvent);
      if (event.type === "pointercancel") {
        if (shouldCommitStudioStrokeOnPointerCancel(session, pointerEvent)) {
          this.requestFinish(pointerEvent, {
            cancelled: true,
            consumeReleaseSample: false,
            reason: "pointercancel-prefix",
          });
        } else {
          this.requestDiscard();
        }
        return;
      }
      this.requestFinish(pointerEvent, {
        cancelled: false,
        consumeReleaseSample: true,
        reason: "pointerup",
      });
    };
    const onGlobalAbort: EventListener = (event) => {
      const session = this.session;
      if (!session || session.pointerId !== pointerId) return;
      if (event.type === "blur" && !isStudioTopLevelWindowBlur(event.target, windowTarget)) return;
      const lastPointerSample = this.ports.getLastAuthoritativePointer();
      if (
        shouldPreserveStudioStrokeOnTransportAbort(session)
        && lastPointerSample
        && isStudioStrokePointerEvent(session, lastPointerSample)
      ) {
        this.requestFinish(lastPointerSample, {
          cancelled: true,
          consumeReleaseSample: false,
          reason: "transport-abort",
        });
        return;
      }
      this.requestDiscard();
    };
    const onVisibilityChange: EventListener = (event) => {
      if (documentTarget?.visibilityState !== "visible") onGlobalAbort(event);
    };
    const onLostPointerCapture: EventListener = (event) => {
      const pointerEvent = event as PointerEvent;
      const outcome = resolveStudioPointerCaptureLoss(this.session, pointerEvent);
      if (outcome === "foreign") return;
      // The registered remover retains the old target; release no longer tries to free capture that
      // the browser has already reported lost.
      this.captureTarget = null;
      if (outcome === "finish") {
        this.requestFinish(pointerEvent, {
          cancelled: false,
          consumeReleaseSample: false,
          reason: "lost-capture",
        });
      }
    };

    try {
      if (windowTarget) {
        // Capture phase makes processed pointermove/coalesced samples authoritative before Konva.
        add(windowTarget, "pointermove", onGlobalMove, true);
        // The high-rate listener exists only for the active contact and is removed on release.
        // Pen stays enabled by default; touch/mouse opt in via enableHighFreqPointerRawUpdate so
        // default sessions avoid extra main-thread traffic while preserving the preview-only path.
        if (
          shouldAttachRawPreviewListener(
            startedSession.pointerType,
            this.environment.enableHighFreqPointerRawUpdate === true
          )
        ) {
          add(windowTarget, "pointerrawupdate", onGlobalRawPreviewMove, true);
        }
        add(windowTarget, "pointerup", onGlobalEnd, true);
        add(windowTarget, "pointercancel", onGlobalEnd, true);
        add(windowTarget, "blur", onGlobalAbort);
        add(windowTarget, "pagehide", onGlobalAbort, true);
      }
      if (documentTarget) {
        add(documentTarget, "visibilitychange", onVisibilityChange, true);
      }
      if (
        captureTarget
        && typeof captureTarget.addEventListener === "function"
        && typeof captureTarget.removeEventListener === "function"
      ) {
        add(captureTarget as StudioDrawingPointerEventTarget, "lostpointercapture", onLostPointerCapture, true);
      }
    } catch (cause) {
      for (const remove of removers.toReversed()) remove();
      throw cause;
    }

    return () => {
      for (const remove of removers.toReversed()) remove();
    };
  }
}

export function createStudioDrawingPointerTransportController(
  environment: StudioDrawingPointerTransportEnvironment = {}
): StudioDrawingPointerTransportController {
  return new StudioDrawingPointerTransportController(environment);
}

export type StudioDrawingPointerTransport = StudioDrawingPointerTransportController;

export function requireStudioDrawingPointerTransport(ref: {
  current: StudioDrawingPointerTransport | null;
}): StudioDrawingPointerTransport {
  const transport = ref.current;
  if (transport === null) {
    throw new Error("Studio drawing pointer transport is not initialized");
  }
  return transport;
}
