import {
  STUDIO_LIVE_GESTURE_PREVIEW_MAX_SAMPLES_PER_GESTURE,
  STUDIO_LIVE_GESTURE_PREVIEW_MAX_SAMPLES_PER_MESSAGE,
  STUDIO_LIVE_GESTURE_PREVIEW_VERSION,
  type StudioLiveGesturePreviewOperation,
  type StudioLiveGesturePreviewPayload,
  type StudioLiveGesturePreviewSampleChannelKey,
  type StudioLiveGesturePreviewSamples,
} from "./studio-live-gesture-preview";
import {
  appendSentSamples,
  beginPayload,
  finite,
  parsedPayload,
  payloadFingerprint,
  planStudioLiveGesturePreviewBegin,
  previewOperationOf,
  samplesOf,
  sentPrefixMatchesElement,
  shapeOf,
  studioLiveGesturePreviewRendererOf,
  type StudioLiveGesturePreviewBeginInput,
} from "./studio-live-gesture-preview-payload";

import type { DrawEl } from "../studio-element-model";

export {
  planStudioLiveGesturePreviewBegin,
  studioLiveGesturePreviewRendererOf,
  type StudioLiveGesturePreviewBeginInput,
};

export const STUDIO_LIVE_GESTURE_PREVIEW_PUBLISH_INTERVAL_MS = 40;
export const STUDIO_LIVE_GESTURE_PREVIEW_BYTE_REFILL_PER_SECOND = 512 * 1_024;
export const STUDIO_LIVE_GESTURE_PREVIEW_BYTE_BURST = 128 * 1_024;
export const STUDIO_LIVE_GESTURE_PREVIEW_CONTROL_BYTE_REFILL_PER_SECOND = 8 * 1_024;
export const STUDIO_LIVE_GESTURE_PREVIEW_CONTROL_BYTE_BURST = 8 * 1_024;
export const STUDIO_LIVE_GESTURE_PREVIEW_END_DRAIN_DEADLINE_MS = 2_000;

const UTF8_ENCODER = new TextEncoder();

export interface StudioLiveGesturePreviewPublisherScheduler {
  now(): number;
  setTimeout(callback: () => void, delayMs: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface StudioLiveGesturePreviewPublisherByteBudgetOptions {
  /** Test/deployment override; production values are capped at the room-safe default. */
  readonly refillBytesPerSecond?: number;
  readonly burstBytes?: number;
  /** A small reserve that only begin/end/cancel may borrow when the main bucket is empty. */
  readonly controlRefillBytesPerSecond?: number;
  readonly controlBurstBytes?: number;
  readonly endDrainDeadlineMs?: number;
}

export interface StudioLiveGesturePreviewPublisherOptions {
  /** Returns false when the collaboration room cannot accept the packet. */
  readonly publish: (payload: StudioLiveGesturePreviewPayload) => boolean;
  readonly scheduler?: StudioLiveGesturePreviewPublisherScheduler;
  readonly intervalMs?: number;
  readonly byteBudget?: StudioLiveGesturePreviewPublisherByteBudgetOptions;
  readonly onError?: (cause: unknown) => void;
}

interface ActiveGesture {
  readonly gestureId: string;
  readonly pageId: string;
  readonly operation: StudioLiveGesturePreviewOperation;
  readonly rendererFingerprint: string;
  readonly sampleChannelKeys: readonly StudioLiveGesturePreviewSampleChannelKey[];
  sentSamples: StudioLiveGesturePreviewSamples | null;
  nextSeq: number;
  nextSampleIndex: number;
  lastSentAt: number;
  pendingElement: DrawEl | null;
  endRequested: boolean;
  endDeadlineAt: number | null;
  retryNotBefore: number;
  lastShapeFingerprint: string | null;
}

type PreviewSendOutcome = "sent" | "budget" | "transport";
type PreviewFlushOutcome = "sent" | "noop" | "budget" | "failed";

const DEFAULT_SCHEDULER: StudioLiveGesturePreviewPublisherScheduler = {
  now: () => Date.now(),
  setTimeout: (callback, delayMs) => globalThis.setTimeout(callback, delayMs),
  clearTimeout: (handle) => {
    globalThis.clearTimeout(handle as ReturnType<typeof globalThis.setTimeout>);
  },
};

/**
 * Bounded, gesture-local publisher. Cursor presence remains a separate channel; this class owns
 * its own 25 Hz coalescing clock and never emits overlapping sample tails.
 */
export class StudioLiveGesturePreviewPublisher {
  readonly #publish: (payload: StudioLiveGesturePreviewPayload) => boolean;
  readonly #scheduler: StudioLiveGesturePreviewPublisherScheduler;
  readonly #intervalMs: number;
  readonly #refillBytesPerSecond: number;
  readonly #burstBytes: number;
  readonly #controlRefillBytesPerSecond: number;
  readonly #controlBurstBytes: number;
  readonly #endDrainDeadlineMs: number;
  readonly #onError: (cause: unknown) => void;
  #availableBytes: number;
  #availableControlBytes: number;
  #budgetUpdatedAt: number;
  #active: ActiveGesture | null = null;
  #timer: unknown = null;
  #disposed = false;

  constructor(options: StudioLiveGesturePreviewPublisherOptions) {
    this.#publish = options.publish;
    this.#scheduler = options.scheduler ?? DEFAULT_SCHEDULER;
    this.#intervalMs = finite(options.intervalMs)
      ? Math.max(
          STUDIO_LIVE_GESTURE_PREVIEW_PUBLISH_INTERVAL_MS,
          Math.trunc(options.intervalMs!),
        )
      : STUDIO_LIVE_GESTURE_PREVIEW_PUBLISH_INTERVAL_MS;
    const budget = options.byteBudget;
    this.#refillBytesPerSecond = this.#boundedBudgetOption(
      budget?.refillBytesPerSecond,
      STUDIO_LIVE_GESTURE_PREVIEW_BYTE_REFILL_PER_SECOND,
    );
    this.#burstBytes = this.#boundedBudgetOption(
      budget?.burstBytes,
      STUDIO_LIVE_GESTURE_PREVIEW_BYTE_BURST,
    );
    this.#controlRefillBytesPerSecond = this.#boundedBudgetOption(
      budget?.controlRefillBytesPerSecond,
      STUDIO_LIVE_GESTURE_PREVIEW_CONTROL_BYTE_REFILL_PER_SECOND,
    );
    this.#controlBurstBytes = this.#boundedBudgetOption(
      budget?.controlBurstBytes,
      STUDIO_LIVE_GESTURE_PREVIEW_CONTROL_BYTE_BURST,
    );
    this.#endDrainDeadlineMs = finite(budget?.endDrainDeadlineMs)
      ? Math.max(
          this.#intervalMs,
          Math.min(
            STUDIO_LIVE_GESTURE_PREVIEW_END_DRAIN_DEADLINE_MS,
            Math.trunc(budget.endDrainDeadlineMs),
          ),
        )
      : STUDIO_LIVE_GESTURE_PREVIEW_END_DRAIN_DEADLINE_MS;
    this.#onError = options.onError ?? (() => undefined);
    this.#availableBytes = this.#burstBytes;
    this.#availableControlBytes = this.#controlBurstBytes;
    this.#budgetUpdatedAt = this.#scheduler.now();
  }

  get activeGestureId(): string | null {
    return this.#active?.gestureId ?? null;
  }

  begin(input: StudioLiveGesturePreviewBeginInput): boolean {
    if (this.#disposed) return false;
    if (this.#active) this.cancel();
    const plan = beginPayload(input);
    if (!plan || this.#send(plan.payload, true) !== "sent") return false;
    const now = this.#scheduler.now();
    this.#active = {
      gestureId: input.element.id,
      pageId: input.pageId,
      operation: plan.payload.operation,
      rendererFingerprint: plan.rendererFingerprint,
      sampleChannelKeys: plan.sampleChannelKeys,
      sentSamples: plan.payload.samples ?? null,
      nextSeq: 2,
      nextSampleIndex: plan.sampleCount,
      lastSentAt: now,
      pendingElement: plan.sampleCount < Math.floor(input.element.points.length / 2)
        ? input.element
        : null,
      endRequested: false,
      endDeadlineAt: null,
      retryNotBefore: now,
      lastShapeFingerprint: plan.shapeFingerprint,
    };
    if (this.#active.pendingElement) this.#schedule();
    return true;
  }

  append(element: DrawEl, _startSample = 0): boolean {
    const active = this.#active;
    if (
      this.#disposed
      || !active
      || active.gestureId !== element.id
      || active.operation === "shape"
      || active.endRequested
      || previewOperationOf(element) !== active.operation
    ) return false;
    if (!this.#rendererStillMatches(element, active)) return this.#abortMalformed();
    const sampleCount = Math.floor(element.points.length / 2);
    if (
      sampleCount < active.nextSampleIndex
      || sampleCount > STUDIO_LIVE_GESTURE_PREVIEW_MAX_SAMPLES_PER_GESTURE
      || !this.#channelsRemainAligned(element, active.sampleChannelKeys, sampleCount)
    ) return this.#abortMalformed();
    if (sampleCount === active.nextSampleIndex) return true;
    active.pendingElement = element;
    this.#schedule();
    return true;
  }

  replaceShape(element: DrawEl): boolean {
    const active = this.#active;
    if (
      this.#disposed
      || !active
      || active.gestureId !== element.id
      || active.operation !== "shape"
      || active.endRequested
      || previewOperationOf(element) !== "shape"
    ) return false;
    if (!this.#rendererStillMatches(element, active) || !shapeOf(element)) {
      return this.#abortMalformed();
    }
    active.pendingElement = element;
    this.#schedule();
    return true;
  }

  /** Flushes the final authoritative suffix/shape before sending the bodyless end packet. */
  end(element?: DrawEl): boolean {
    const active = this.#active;
    if (
      !active
      || active.endRequested
      || this.#disposed
      || (element && element.id !== active.gestureId)
    ) return false;
    if (element) {
      if (
        active.operation !== "shape"
        && !sentPrefixMatchesElement(element, active.sentSamples)
      ) return this.#abortMalformed();
      const accepted = active.operation === "shape"
        ? this.replaceShape(element)
        : this.append(element, active.nextSampleIndex);
      if (!accepted) return false;
    }
    active.endRequested = true;
    active.endDeadlineAt = this.#scheduler.now() + this.#endDrainDeadlineMs;
    if (active.pendingElement) {
      this.#schedule();
      return true;
    }
    return this.#finishEnd(active);
  }

  #finishEnd(active: ActiveGesture): boolean {
    const payload = parsedPayload({
      version: STUDIO_LIVE_GESTURE_PREVIEW_VERSION,
      gestureId: active.gestureId,
      pageId: active.pageId,
      seq: active.nextSeq,
      phase: "end",
      operation: active.operation,
    });
    if (!payload) {
      this.#clearActive();
      return false;
    }
    const outcome = this.#send(payload, true);
    if (outcome === "sent") {
      this.#clearActive();
      return true;
    }
    if (outcome === "transport") {
      this.#clearActive();
      return false;
    }
    if (this.#drainDeadlineReached(active)) return this.#failClosedDrain(active);
    active.retryNotBefore = this.#scheduler.now() + this.#intervalMs;
    this.#schedule();
    return true;
  }

  cancel(gestureId?: string): boolean {
    const active = this.#active;
    if (!active || (gestureId && gestureId !== active.gestureId)) return false;
    this.#cancelTimer();
    const payload = parsedPayload({
      version: STUDIO_LIVE_GESTURE_PREVIEW_VERSION,
      gestureId: active.gestureId,
      pageId: active.pageId,
      seq: active.nextSeq,
      phase: "cancel",
      operation: active.operation,
    });
    const sent = payload ? this.#send(payload, true) === "sent" : false;
    this.#active = null;
    return sent;
  }

  flush(): boolean {
    this.#cancelTimer();
    const active = this.#active;
    if (!active) return false;
    const now = this.#scheduler.now();
    if (!active.pendingElement) {
      return active.endRequested ? this.#finishEnd(active) : true;
    }
    if (
      now < active.retryNotBefore
      || now - active.lastSentAt < this.#intervalMs
    ) {
      if (this.#drainDeadlineReached(active)) return this.#failClosedDrain(active);
      this.#schedule();
      return true;
    }
    const element = active.pendingElement;
    const outcome = active.operation === "shape"
      ? this.#flushShape(active, element)
      : this.#flushSamples(active, element);
    if (outcome === "failed" || this.#active !== active) return false;
    if (outcome === "budget") {
      if (this.#drainDeadlineReached(active)) return this.#failClosedDrain(active);
      active.retryNotBefore = now + this.#intervalMs;
      this.#schedule();
      return true;
    }
    active.retryNotBefore = now;
    if (active.pendingElement) {
      if (this.#drainDeadlineReached(active)) return this.#failClosedDrain(active);
      this.#schedule();
      return true;
    }
    return active.endRequested ? this.#finishEnd(active) : true;
  }

  dispose(): void {
    if (this.#disposed) return;
    if (this.#active) this.cancel();
    this.#disposed = true;
    this.#cancelTimer();
  }

  #flushShape(active: ActiveGesture, element: DrawEl): PreviewFlushOutcome {
    const shape = shapeOf(element);
    if (!shape || !this.#rendererStillMatches(element, active)) {
      this.#abortMalformed();
      return "failed";
    }
    const fingerprint = payloadFingerprint(shape);
    if (fingerprint === active.lastShapeFingerprint) {
      if (active.pendingElement === element) active.pendingElement = null;
      return "noop";
    }
    const payload = parsedPayload({
      version: STUDIO_LIVE_GESTURE_PREVIEW_VERSION,
      gestureId: active.gestureId,
      pageId: active.pageId,
      seq: active.nextSeq,
      phase: "replace",
      operation: "shape",
      shape,
    });
    if (!payload) {
      this.#abortMalformed();
      return "failed";
    }
    const outcome = this.#send(payload, false);
    if (outcome === "budget") return "budget";
    if (outcome === "transport") {
      this.#dropAfterTransportFailure();
      return "failed";
    }
    active.nextSeq += 1;
    active.lastSentAt = this.#scheduler.now();
    active.lastShapeFingerprint = fingerprint;
    if (active.pendingElement === element) active.pendingElement = null;
    return "sent";
  }

  #flushSamples(active: ActiveGesture, element: DrawEl): PreviewFlushOutcome {
    if (!this.#rendererStillMatches(element, active)) {
      this.#abortMalformed();
      return "failed";
    }
    const totalSamples = Math.floor(element.points.length / 2);
    if (
      totalSamples < active.nextSampleIndex
      || totalSamples > STUDIO_LIVE_GESTURE_PREVIEW_MAX_SAMPLES_PER_GESTURE
      || !this.#channelsRemainAligned(element, active.sampleChannelKeys, totalSamples)
    ) {
      this.#abortMalformed();
      return "failed";
    }

    if (active.nextSampleIndex >= totalSamples) {
      if (active.pendingElement === element) active.pendingElement = null;
      return "noop";
    }
    const startIndex = active.nextSampleIndex;
    let chunkSize = Math.min(
      STUDIO_LIVE_GESTURE_PREVIEW_MAX_SAMPLES_PER_MESSAGE,
      totalSamples - startIndex,
    );
    let payload: StudioLiveGesturePreviewPayload | null = null;
    while (chunkSize >= 1) {
      const samples = samplesOf(
        element,
        startIndex,
        startIndex + chunkSize,
        active.sampleChannelKeys,
      );
      payload = samples
        ? parsedPayload({
            version: STUDIO_LIVE_GESTURE_PREVIEW_VERSION,
            gestureId: active.gestureId,
            pageId: active.pageId,
            seq: active.nextSeq,
            phase: "append",
            operation: active.operation,
            samples,
          })
        : null;
      if (payload || chunkSize === 1) break;
      chunkSize = Math.max(1, Math.floor(chunkSize / 2));
    }
    if (!payload) {
      this.#abortMalformed();
      return "failed";
    }
    const outcome = this.#send(payload, false);
    if (outcome === "budget") return "budget";
    if (outcome === "transport") {
      this.#dropAfterTransportFailure();
      return "failed";
    }
    active.nextSeq += 1;
    active.nextSampleIndex += chunkSize;
    active.sentSamples = appendSentSamples(active.sentSamples, payload.samples!);
    active.lastSentAt = this.#scheduler.now();
    if (active.nextSampleIndex < totalSamples) {
      active.pendingElement = element;
    } else if (active.pendingElement === element) {
      active.pendingElement = null;
    }
    return "sent";
  }

  #rendererStillMatches(element: DrawEl, active: ActiveGesture): boolean {
    return payloadFingerprint(studioLiveGesturePreviewRendererOf(element))
      === active.rendererFingerprint;
  }

  #channelsRemainAligned(
    element: DrawEl,
    channelKeys: readonly StudioLiveGesturePreviewSampleChannelKey[],
    sampleCount: number,
  ): boolean {
    return channelKeys.every((key) => {
      const channel = element[key];
      return Array.isArray(channel) && channel.length >= sampleCount;
    });
  }

  #abortMalformed(): false {
    this.cancel();
    return false;
  }

  #dropAfterTransportFailure(): false {
    this.#clearActive();
    return false;
  }

  #send(
    payload: StudioLiveGesturePreviewPayload,
    mayUseControlCredit: boolean,
  ): PreviewSendOutcome {
    const byteLength = this.#payloadByteLength(payload);
    if (byteLength === null) return "transport";
    const now = this.#scheduler.now();
    this.#refillBudget(now);
    const mainSpend = Math.min(this.#availableBytes, byteLength);
    const controlSpend = byteLength - mainSpend;
    if (
      controlSpend > 0
      && (!mayUseControlCredit || controlSpend > this.#availableControlBytes)
    ) return "budget";
    try {
      if (!this.#publish(payload)) return "transport";
    } catch (cause) {
      this.#onError(cause);
      return "transport";
    }
    this.#availableBytes -= mainSpend;
    this.#availableControlBytes -= controlSpend;
    return "sent";
  }

  #schedule(): void {
    if (this.#timer !== null || !this.#active) return;
    const now = this.#scheduler.now();
    const active = this.#active;
    let dueAt = Math.max(now, active.retryNotBefore);
    if (active.pendingElement) dueAt = Math.max(dueAt, active.lastSentAt + this.#intervalMs);
    if (active.endDeadlineAt !== null) dueAt = Math.min(dueAt, active.endDeadlineAt);
    const delay = Math.max(0, dueAt - now);
    this.#timer = this.#scheduler.setTimeout(() => {
      this.#timer = null;
      this.flush();
    }, delay);
  }

  #cancelTimer(): void {
    if (this.#timer === null) return;
    this.#scheduler.clearTimeout(this.#timer);
    this.#timer = null;
  }

  #clearActive(): void {
    this.#cancelTimer();
    this.#active = null;
  }

  #boundedBudgetOption(value: number | undefined, maximum: number): number {
    if (!finite(value)) return maximum;
    return Math.max(0, Math.min(maximum, Math.trunc(value)));
  }

  #payloadByteLength(payload: StudioLiveGesturePreviewPayload): number | null {
    try {
      return UTF8_ENCODER.encode(JSON.stringify(payload)).byteLength;
    } catch (cause) {
      this.#onError(cause);
      return null;
    }
  }

  #refillBudget(now: number): void {
    const elapsedMs = Math.max(0, now - this.#budgetUpdatedAt);
    if (elapsedMs <= 0) return;
    this.#availableBytes = Math.min(
      this.#burstBytes,
      this.#availableBytes + (elapsedMs * this.#refillBytesPerSecond) / 1_000,
    );
    this.#availableControlBytes = Math.min(
      this.#controlBurstBytes,
      this.#availableControlBytes
        + (elapsedMs * this.#controlRefillBytesPerSecond) / 1_000,
    );
    this.#budgetUpdatedAt = now;
  }

  #drainDeadlineReached(active: ActiveGesture): boolean {
    return active.endDeadlineAt !== null && this.#scheduler.now() >= active.endDeadlineAt;
  }

  #failClosedDrain(active: ActiveGesture): false {
    const payload = parsedPayload({
      version: STUDIO_LIVE_GESTURE_PREVIEW_VERSION,
      gestureId: active.gestureId,
      pageId: active.pageId,
      seq: active.nextSeq,
      phase: "cancel",
      operation: active.operation,
    });
    if (payload) this.#send(payload, true);
    this.#clearActive();
    return false;
  }
}
