import { frozenStatus6Text } from "../../status-i18n/studio-runtime-ops-status-i18n";
import type { StudioLiveParticipant } from "../studio-live-collaboration-protocol";
import type { StudioLiveTransport } from "../studio-live-collaboration-transport";
import {
  STUDIO_LIVE_INK_CAPABILITY,
  StudioLiveInkStrokeTracker,
  createStudioLiveInkWireMessage,
  parseStudioLiveInkWireMessage,
  type StudioLiveInkCancel,
  type StudioLiveInkMessage,
  type StudioLiveInkPrediction,
} from "../studio-live-ink-protocol";
import { canEditStudioLiveGesturePreview, copyParticipant } from "../studio-live-room-values";
import {
  STUDIO_LIVE_INK_BACKPRESSURE_HIGH_QUEUED_BYTES,
  STUDIO_LIVE_INK_BACKPRESSURE_HIGH_QUEUED_CHUNKS,
  STUDIO_LIVE_INK_BACKPRESSURE_MID_QUEUED_BYTES,
  STUDIO_LIVE_INK_BACKPRESSURE_MID_QUEUED_CHUNKS,
  STUDIO_LIVE_INK_CHUNK_CADENCE_HIGH_MS,
  STUDIO_LIVE_INK_CHUNK_CADENCE_LOW_FAST_MS,
  STUDIO_LIVE_INK_CHUNK_CADENCE_LOW_MS,
  STUDIO_LIVE_INK_CHUNK_CADENCE_MID_MS,
  STUDIO_LIVE_INK_MAX_QUEUED_MESSAGES,
  type OutboundStudioLiveInkEntry,
  type StudioLiveInkBackpressure,
  type StudioLiveInkBackpressureLevel,
  type StudioLiveInkRoomEvent,
} from "./room-types";

/** V18 ink shares the gesture-preview authoring gate: only edit-capable roles may stream. */
const canPublishStudioLiveInk = canEditStudioLiveGesturePreview;

export interface StudioLiveInkLaneHost {
  workId: string;
  participant: StudioLiveParticipant;
  now: () => number;
  scheduleTimeout: (handler: () => void, delay: number) => unknown;
  cancelTimeout: (handle: unknown) => void;
  isReady: () => boolean;
  getTransport: () => StudioLiveTransport | null;
  hasPeer: (sessionId: string) => boolean;
  getPreviewParticipant: (sessionId: string) => StudioLiveParticipant | undefined;
  pruneRoomExpired: (now: number) => void;
  emitTransportError: (message: string) => void;
}

export class StudioLiveInkLane {
  private readonly inkListeners = new Set<(event: StudioLiveInkRoomEvent) => void>();
  private readonly outboundInkTracker = new StudioLiveInkStrokeTracker();
  /**
   * Inbound stroke gates keyed by the frame's author identity (the canonical client-instance
   * session id every ink wire frame stamps), never by transport connection identity. A raw
   * socket transport keys presence by per-connection ids, so one author reconnecting across
   * connections must still land on one tracker — see resolveAuthorParticipant.
   */
  private readonly inboundInkTrackerByAuthor = new Map<string, StudioLiveInkStrokeTracker>();
  /** Author-side ids of strokes begun but not yet ended/cancelled; drives reconnect cancels. */
  private readonly outboundActiveInkStrokeIds = new Set<string>();
  private readonly outboundInkQueue: OutboundStudioLiveInkEntry[] = [];
  private outboundInkFlushHandle: unknown = null;
  private lastInkPayloadSentAt = Number.NEGATIVE_INFINITY;
  private droppedInkPredictions = 0;
  private droppedUnknownInkAuthorFrames = 0;
  /** Set on a recoverable disconnect with live outbound strokes; consumed once on reconnect. */
  private inkReconnectRecoveryPending = false;

  constructor(private readonly host: StudioLiveInkLaneHost) {}

  /** Validated remote ink stream. Deliberately separate from cursor and gesture-preview events. */
  subscribe(listener: (event: StudioLiveInkRoomEvent) => void): () => void {
    this.inkListeners.add(listener);
    return () => this.inkListeners.delete(listener);
  }

  publish(message: StudioLiveInkMessage): boolean {
    if (!this.host.isReady() || !canPublishStudioLiveInk(this.host.participant)) return false;
    if (!this.transportSupportsInk()) return false;
    const now = this.host.now();
    // Structural validation runs before any stroke state mutates; authoring bugs throw loud.
    const wire = createStudioLiveInkWireMessage({
      workId: this.host.workId,
      senderSessionId: this.host.participant.sessionId,
      sentAt: now,
      message,
    });
    const prediction = message.kind === "ink:prediction";
    if (prediction && this.computeBackpressure().level === "high") {
      // Backpressure sheds speculative packets first; actual samples are never dropped.
      this.droppedInkPredictions += 1;
      return false;
    }
    if (!prediction && this.outboundInkQueue.length >= STUDIO_LIVE_INK_MAX_QUEUED_MESSAGES) {
      return false;
    }
    for (const expiredStrokeId of this.outboundInkTracker.pruneExpired(now)) {
      this.outboundActiveInkStrokeIds.delete(expiredStrokeId);
    }
    if (!this.outboundInkTracker.accept(message, now)) return false;
    if (message.kind === "ink:begin") {
      this.outboundActiveInkStrokeIds.add(message.strokeId);
    } else if (message.kind === "ink:end" || message.kind === "ink:cancel") {
      this.outboundActiveInkStrokeIds.delete(message.strokeId);
    }
    this.outboundInkQueue.push({
      wire,
      payloadBytes:
        message.kind === "ink:chunk" || message.kind === "ink:prediction"
          ? message.payload.byteLength
          : 0,
      droppablePrediction: prediction,
      expiresAt: prediction ? (message as StudioLiveInkPrediction).expiresAt : null,
    });
    if (this.computeBackpressure().level === "high") this.dropQueuedPredictions();
    this.pumpQueue();
    return true;
  }

  publishCancel(message: Omit<StudioLiveInkCancel, "kind">): boolean {
    return this.publish({ ...message, kind: "ink:cancel" });
  }

  getBackpressure(): StudioLiveInkBackpressure {
    return this.computeBackpressure();
  }

  /**
   * Structurally valid inbound ink frames dropped because the presence roster could not vouch
   * for the claimed author identity (unknown author, ambiguous connection mapping, or a claim
   * that names a roster key belonging to a different canonical identity). Fail-closed telemetry.
   */
  getUnknownAuthorDropCount(): number {
    return this.droppedUnknownInkAuthorFrames;
  }

  /** 현재 발신·수신 추적 중인 활성 잉크 스트로크 총합(장시간 진단 HUD용). */
  getActiveStrokeCount(): number {
    let total = this.outboundInkTracker.activeStrokeCount;
    for (const tracker of this.inboundInkTrackerByAuthor.values()) {
      total += tracker.activeStrokeCount;
    }
    return total;
  }

  forgetPeer(sessionId: string): void {
    // A departed author's ink lifecycle gate dies with its presence; a rejoin starts clean.
    // The tracker is keyed by canonical author identity, so map the roster key through the
    // transport bridge. While the same identity still holds another live connection
    // (connection replacement), the bridge returns the transport key unchanged and the
    // author's gate deliberately survives the older connection's leave.
    this.inboundInkTrackerByAuthor.delete(
      this.host.getTransport()?.canonicalSessionId?.(sessionId) ?? sessionId,
    );
  }

  pumpQueue(): void {
    if (this.outboundInkFlushHandle !== null || this.outboundInkQueue.length === 0) return;
    if (!this.host.isReady() || !this.transportSupportsInk()) return;
    const now = this.host.now();
    const cadence = this.computeBackpressure().chunkCadenceMs;
    const dueIn = this.lastInkPayloadSentAt + cadence - now;
    if (dueIn > 0) {
      this.scheduleFlush(dueIn);
      return;
    }
    if (!this.flushQueueOnce(now)) {
      // The transport refused the head frame; retry one cadence later instead of spinning.
      this.scheduleFlush(cadence);
      return;
    }
    if (this.outboundInkQueue.length > 0) {
      this.scheduleFlush(this.computeBackpressure().chunkCadenceMs);
    }
  }

  /** Best-effort ordered drain of buffered actual packets before the room says goodbye. */
  drainOnClose(): void {
    if (this.transportSupportsInk()) {
      const transport = this.host.getTransport();
      for (const entry of this.outboundInkQueue) {
        if (entry.droppablePrediction) continue;
        if (transport?.sendInk?.(entry.wire) !== true) break;
      }
    }
    this.outboundInkQueue.length = 0;
  }

  /**
   * V18 reconnect semantics: a recoverable disconnect cancels every open outbound stroke
   * instead of resuming it. Replaying the buffered tail cannot be made safe — a receiver
   * whose presence dropped lost its lifecycle gate (our mid-stroke chunks are noise), while a
   * receiver that kept presence still holds the gate, so re-sending `ink:begin` under the same
   * strokeId trips its active/settled reuse ban and permanently kills the stroke there. Wet
   * ink is an ephemeral preview (the durable stroke rides the CRDT lane), so the always-correct
   * move is: drop the buffered frames, publish `ink:cancel` — "transport-error" is the closest
   * reason the protocol's cancel union offers for a connection loss — and let the author's next
   * stroke begin under a fresh id. The pending flag survives an ink-less rejoin so a later
   * ink-capable reconnect still settles the strokes exactly once.
   */
  cancelOutboundAfterReconnect(): void {
    if (!this.inkReconnectRecoveryPending) return;
    if (!this.transportSupportsInk()) return;
    this.inkReconnectRecoveryPending = false;
    for (const entry of this.outboundInkQueue) {
      if (entry.droppablePrediction) this.droppedInkPredictions += 1;
    }
    this.outboundInkQueue.length = 0;
    for (const strokeId of Array.from(this.outboundActiveInkStrokeIds)) {
      this.publishCancel({ strokeId, reason: "transport-error" });
    }
  }

  handleTransportInk(value: unknown): void {
    if (!this.host.isReady() || !this.transportSupportsInk()) return;
    const receivedAt = this.host.now();
    const wire = parseStudioLiveInkWireMessage(value, {
      expectedWorkId: this.host.workId,
      selfSessionId: this.host.participant.sessionId,
      now: receivedAt,
    });
    if (!wire) return;
    this.host.pruneRoomExpired(receivedAt);
    // The wire contract stamps the author's canonical client-instance session id, while a raw
    // socket transport keys presence by per-connection ids. Resolve the claim through the
    // roster (and the transport identity bridge, when one exists) so the same author over two
    // connections stays one ink sender — and so per-sender stroke budgets follow the author.
    const authorId = wire.senderSessionId;
    const participant = this.resolveAuthorParticipant(authorId);
    if (!participant) {
      // Fail closed: an author the presence roster cannot vouch for never reaches a tracker.
      this.droppedUnknownInkAuthorFrames += 1;
      return;
    }
    // Only presence-verified, edit-capable peers may stream ink into this room.
    if (!canPublishStudioLiveInk(participant)) return;
    let tracker = this.inboundInkTrackerByAuthor.get(authorId);
    if (!tracker) {
      tracker = new StudioLiveInkStrokeTracker();
      this.inboundInkTrackerByAuthor.set(authorId, tracker);
    }
    if (!tracker.accept(wire.message, receivedAt)) return;
    this.emit({
      type: "ink",
      // Attribute by the canonical author identity so presence-to-ink attribution cannot
      // split one author into per-connection senders on raw socket transports.
      participant: { ...copyParticipant(participant), sessionId: authorId },
      message: wire.message,
    });
  }

  resetOnRevoke(): void {
    this.inboundInkTrackerByAuthor.clear();
    // Access revocation is terminal for the lane: buffered ink must never reach the room again.
    this.outboundInkQueue.length = 0;
    this.outboundInkTracker.clear();
    this.outboundActiveInkStrokeIds.clear();
    this.inkReconnectRecoveryPending = false;
    if (this.outboundInkFlushHandle !== null) this.host.cancelTimeout(this.outboundInkFlushHandle);
    this.outboundInkFlushHandle = null;
  }

  resetOnDisconnect(): void {
    // Remote lifecycle gates reset with presence. Outbound strokes cannot safely resume
    // either: a peer that dropped our presence lost its per-stroke gate (buffered
    // mid-stroke chunks become noise), while a peer that kept it still holds the old gate,
    // so replaying `ink:begin` for the same strokeId would trip its active/settled reuse
    // ban and permanently kill the stroke there. Mark the gap; the reconnect handler
    // cancels every open stroke and restarts cleanly under fresh ids.
    if (this.outboundActiveInkStrokeIds.size > 0 || this.outboundInkQueue.length > 0) {
      this.inkReconnectRecoveryPending = true;
    }
    this.inboundInkTrackerByAuthor.clear();
  }

  pruneExpired(now: number): void {
    // Reap stale ink strokes so multi-hour sessions never accumulate orphaned per-stroke gates
    // or departed author trackers.
    for (const expiredStrokeId of this.outboundInkTracker.pruneExpired(now)) {
      this.outboundActiveInkStrokeIds.delete(expiredStrokeId);
    }
    for (const [authorId, tracker] of this.inboundInkTrackerByAuthor) {
      tracker.pruneExpired(now);
      if (tracker.activeStrokeCount === 0 && !this.resolveAuthorParticipant(authorId)) {
        this.inboundInkTrackerByAuthor.delete(authorId);
      }
    }
  }

  clearAll(): void {
    if (this.outboundInkFlushHandle !== null) this.host.cancelTimeout(this.outboundInkFlushHandle);
    this.outboundInkFlushHandle = null;
    this.outboundInkQueue.length = 0;
    this.outboundInkTracker.clear();
    this.outboundActiveInkStrokeIds.clear();
    this.inkReconnectRecoveryPending = false;
    this.inboundInkTrackerByAuthor.clear();
    this.inkListeners.clear();
  }

  /** True only when the transport negotiated the ink-v2 binary lane. Fail closed otherwise. */
  private transportSupportsInk(): boolean {
    const transport = this.host.getTransport();
    return (
      transport !== null &&
      typeof transport.sendInk === "function" &&
      (transport.binaryLaneCapabilities?.includes(STUDIO_LIVE_INK_CAPABILITY) ?? false)
    );
  }

  private computeBackpressure(): StudioLiveInkBackpressure {
    let queuedChunks = 0;
    let queuedBytes = 0;
    for (const entry of this.outboundInkQueue) {
      if (entry.payloadBytes > 0) queuedChunks += 1;
      queuedBytes += entry.payloadBytes;
    }
    const level: StudioLiveInkBackpressureLevel =
      queuedChunks >= STUDIO_LIVE_INK_BACKPRESSURE_HIGH_QUEUED_CHUNKS ||
      queuedBytes >= STUDIO_LIVE_INK_BACKPRESSURE_HIGH_QUEUED_BYTES
        ? "high"
        : queuedChunks >= STUDIO_LIVE_INK_BACKPRESSURE_MID_QUEUED_CHUNKS ||
            queuedBytes >= STUDIO_LIVE_INK_BACKPRESSURE_MID_QUEUED_BYTES
          ? "mid"
          : "low";
    const chunkCadenceMs =
      level === "high"
        ? STUDIO_LIVE_INK_CHUNK_CADENCE_HIGH_MS
        : level === "mid"
          ? STUDIO_LIVE_INK_CHUNK_CADENCE_MID_MS
          : queuedChunks <= 1
            ? STUDIO_LIVE_INK_CHUNK_CADENCE_LOW_FAST_MS
            : STUDIO_LIVE_INK_CHUNK_CADENCE_LOW_MS;
    return {
      level,
      queuedMessages: this.outboundInkQueue.length,
      queuedChunks,
      queuedBytes,
      chunkCadenceMs,
      droppedPredictions: this.droppedInkPredictions,
    };
  }

  private dropQueuedPredictions(): void {
    let index = this.outboundInkQueue.length;
    while (index > 0) {
      index -= 1;
      if (!this.outboundInkQueue[index]!.droppablePrediction) continue;
      this.outboundInkQueue.splice(index, 1);
      this.droppedInkPredictions += 1;
    }
  }

  private scheduleFlush(delayMs: number): void {
    if (this.outboundInkFlushHandle !== null) return;
    this.outboundInkFlushHandle = this.host.scheduleTimeout(() => {
      this.outboundInkFlushHandle = null;
      this.pumpQueue();
    }, delayMs);
  }

  /** Sends queued control frames plus at most one payload packet, honoring the chunk cadence. */
  private flushQueueOnce(now: number): boolean {
    let index = this.outboundInkQueue.length;
    while (index > 0) {
      index -= 1;
      const entry = this.outboundInkQueue[index]!;
      if (!entry.droppablePrediction || entry.expiresAt === null || entry.expiresAt > now) continue;
      this.outboundInkQueue.splice(index, 1);
      this.droppedInkPredictions += 1;
    }
    const transport = this.host.getTransport();
    let sentAny = false;
    while (this.outboundInkQueue.length > 0) {
      const entry = this.outboundInkQueue[0]!;
      if (transport?.sendInk?.(entry.wire) !== true) {
        if (!sentAny) {
          this.host.emitTransportError(
            frozenStatus6Text(
              "studio.frozenStatus6.liveRoom.inkSendFailed",
              "실시간 잉크 메시지를 보내지 못했어요.",
            ),
          );
        }
        return sentAny;
      }
      this.outboundInkQueue.shift();
      sentAny = true;
      if (entry.payloadBytes > 0) {
        this.lastInkPayloadSentAt = now;
        break;
      }
    }
    return sentAny;
  }

  /**
   * Maps one ink frame's claimed author identity onto the presence roster. Transports without
   * an identity bridge (local BroadcastChannel) key presence by the same canonical session id
   * the wire carries, so a direct roster hit is required. A raw socket transport keys presence
   * by per-connection ids and exposes the bridge instead: the claim resolves only while it maps
   * to a live roster connection whose canonical identity is the claim itself. A frame stamping
   * some peer's connection id instead of its author identity, or an identity that several live
   * connections currently share, fails closed here.
   */
  private resolveAuthorParticipant(authorId: string): StudioLiveParticipant | null {
    const transport = this.host.getTransport();
    const bridge = transport?.transportSessionId;
    if (!bridge) {
      if (!this.host.hasPeer(authorId)) return null;
      return this.host.getPreviewParticipant(authorId) ?? null;
    }
    const rosterSessionId = bridge.call(transport, authorId);
    if (!rosterSessionId || !this.host.hasPeer(rosterSessionId)) return null;
    const canonical = transport?.canonicalSessionId?.(rosterSessionId) ?? rosterSessionId;
    if (canonical !== authorId) return null;
    return this.host.getPreviewParticipant(rosterSessionId) ?? null;
  }

  private emit(event: StudioLiveInkRoomEvent): void {
    for (const listener of this.inkListeners) {
      try {
        listener(event);
      } catch {
        // One ink renderer cannot interrupt room cleanup or other subscribers.
      }
    }
  }
}
