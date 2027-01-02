import {
  STUDIO_LIVE_ATTENTION_FALLBACK_TEXT,
  STUDIO_LIVE_ATTENTION_VISIBLE_MS,
  STUDIO_LIVE_CURSOR_CHAT_MAX_LENGTH,
  createStudioLiveAttentionMessageId,
  createStudioLiveCursorChatMessageId,
  isStudioLiveChatControlMessageId,
  parseStudioLiveChatControl,
} from "../studio-live-chat-control";
import {
  assertStudioLiveCursorPayload,
  createStudioLiveEnvelope,
  isStudioLiveCursorCleared,
  studioLiveEnvelopeByteLength,
  type StudioLiveChatMessagePayload,
  type StudioLiveCursorPayload,
  type StudioLiveEnvelope,
  type StudioLiveMessageKind,
  type StudioLiveParticipant,
  type StudioLivePayloadMap,
  type StudioLivePresencePayload,
  type StudioLiveScreenAnnouncePayload,
  type StudioLiveScreenStopPayload,
  type StudioLiveWebRtcDescriptionPayload,
  type StudioLiveWebRtcIcePayload,
} from "../studio-live-collaboration-protocol";
import type { StudioLiveTransport } from "../studio-live-collaboration-transport";
import {
  copyStudioLiveGesturePreviewPayload,
  type StudioLiveGesturePreviewPayload,
} from "../studio-live-gesture-preview";
import { isStudioLiveP2pMeshShareId } from "../studio-live-p2p-overlay-transport";
import {
  canEditStudioLiveGesturePreview,
  copyCursor,
  copyParticipant,
  studioLiveViewportsEqual,
  type StudioLiveGesturePreviewInboundWindow,
} from "../studio-live-room-values";
import {
  STUDIO_LIVE_CHAT_HISTORY_LIMIT,
  STUDIO_LIVE_GESTURE_PREVIEW_INBOUND_MAX_BYTES,
  STUDIO_LIVE_GESTURE_PREVIEW_INBOUND_MAX_PACKETS,
  STUDIO_LIVE_GESTURE_PREVIEW_INBOUND_MAX_SENDERS,
  STUDIO_LIVE_GESTURE_PREVIEW_INBOUND_WINDOW_MS,
  type StudioLiveChatMessage,
  type StudioLivePeer,
  type StudioLivePeerCursor,
  type StudioLiveRoomEvent,
  type StudioLiveRoomScreenShare,
  type StudioLiveSignalEnvelope,
} from "./room-types";

export interface StudioLiveSessionLanesHost {
  workId: string;
  participant: StudioLiveParticipant;
  presenceTtlMs: number;
  cursorIntervalMs: number;
  now: () => number;
  randomId: () => string;
  isReady: () => boolean;
  getTransport: () => StudioLiveTransport | null;
  getNextSequence: () => number;
  buildEnvelope: <K extends StudioLiveMessageKind>(
    kind: K,
    payload: StudioLivePayloadMap[K],
    targetSessionId?: string | null,
    sentAt?: number,
  ) => StudioLiveEnvelope<K>;
  post: <K extends StudioLiveMessageKind>(
    kind: K,
    payload: StudioLivePayloadMap[K],
    targetSessionId?: string | null,
    sentAt?: number,
  ) => boolean;
  sendEnvelope: (envelope: StudioLiveEnvelope) => boolean;
  emit: (event: StudioLiveRoomEvent) => void;
  pruneRoomExpired: (now: number) => void;
  onForgetPeerInk: (sessionId: string) => void;
  onExpiredPeerVoice: (sessionId: string) => void;
}

export class StudioLiveSessionLanes {
  private readonly peers = new Map<string, StudioLivePeer>();
  private readonly cursors = new Map<string, StudioLivePeerCursor>();
  private readonly screenShares = new Map<string, StudioLiveRoomScreenShare>();
  private readonly chatMessages: StudioLiveChatMessage[] = [];
  private readonly lastSequenceBySession = new Map<string, number>();
  private readonly previewParticipantBySession = new Map<string, StudioLiveParticipant>();
  private readonly previewInboundWindowBySession = new Map<
    string,
    StudioLiveGesturePreviewInboundWindow
  >();
  private lastCursorSentAt = Number.NEGATIVE_INFINITY;
  private presence: StudioLivePresencePayload;

  constructor(
    private readonly host: StudioLiveSessionLanesHost,
    initialPageId?: string | null,
  ) {
    this.presence = {
      visibility: "active",
      pageId: initialPageId ?? null,
    };
  }

  getInitialPresence(): StudioLivePresencePayload {
    return this.presence;
  }

  hasPeer(sessionId: string): boolean {
    return this.peers.has(sessionId);
  }

  getPeerCount(): number {
    return this.peers.size;
  }

  getPreviewParticipant(sessionId: string): StudioLiveParticipant | undefined {
    return this.previewParticipantBySession.get(sessionId);
  }

  getPeers(): StudioLivePeer[] {
    return Array.from(this.peers.values(), (peer) => ({ ...peer })).sort(
      (a, b) =>
        a.displayName.localeCompare(b.displayName, "ko-KR") ||
        a.sessionId.localeCompare(b.sessionId),
    );
  }

  getCursors(): StudioLivePeerCursor[] {
    return Array.from(this.cursors.values(), (entry) => ({
      participant: copyParticipant(entry.participant),
      cursor: copyCursor(entry.cursor),
      updatedAt: entry.updatedAt,
    })).sort(
      (left, right) =>
        left.participant.displayName.localeCompare(right.participant.displayName, "ko-KR") ||
        left.participant.sessionId.localeCompare(right.participant.sessionId),
    );
  }

  getChatMessages(): StudioLiveChatMessage[] {
    return this.chatMessages.map((message) => ({
      ...message,
      participant: copyParticipant(message.participant),
    }));
  }

  getScreenShares(): StudioLiveRoomScreenShare[] {
    return Array.from(this.screenShares.values(), (share) => ({
      ...share,
      host: copyParticipant(share.host),
    })).sort(
      (left, right) =>
        left.host.displayName.localeCompare(right.host.displayName, "ko-KR") ||
        left.host.sessionId.localeCompare(right.host.sessionId) ||
        left.shareId.localeCompare(right.shareId),
    );
  }

  sendPresence(kind: "presence:hello" | "presence:heartbeat"): void {
    const payload: StudioLivePresencePayload =
      this.host.getTransport()?.mode === "server"
        ? this.presence
        : {
            visibility: this.presence.visibility,
            pageId: this.presence.pageId,
            ...(this.presence.viewport ? { viewport: this.presence.viewport } : {}),
          };
    this.host.post(kind, payload);
  }

  updatePresence(patch: Partial<StudioLivePresencePayload>): void {
    const tool = patch.tool === undefined ? this.presence.tool : patch.tool;
    const viewport = patch.viewport === undefined ? this.presence.viewport : patch.viewport;
    const next: StudioLivePresencePayload = {
      visibility: patch.visibility ?? this.presence.visibility,
      pageId: patch.pageId === undefined ? this.presence.pageId : patch.pageId,
      ...(tool === undefined ? {} : { tool }),
      ...(viewport === undefined ? {} : { viewport }),
    };
    if (
      next.visibility === this.presence.visibility &&
      next.pageId === this.presence.pageId &&
      next.tool === this.presence.tool &&
      studioLiveViewportsEqual(next.viewport, this.presence.viewport)
    ) {
      return;
    }
    // Envelope creation is also the runtime validator for UI-derived page ids.
    createStudioLiveEnvelope({
      workId: this.host.workId,
      sender: this.host.participant,
      sentAt: this.host.now(),
      sequence: Math.max(1, this.host.getNextSequence()),
      kind: "presence:heartbeat",
      payload: next,
    });
    this.presence = next;
    if (this.host.isReady()) this.sendPresence("presence:heartbeat");
  }

  publishCursor(cursor: StudioLiveCursorPayload): boolean {
    if (!this.host.isReady()) return false;
    const now = this.host.now();
    assertStudioLiveCursorPayload(cursor);
    if (now - this.lastCursorSentAt < this.host.cursorIntervalMs) return false;
    const sent = this.host.post("cursor:update", cursor, null, now);
    if (sent) this.lastCursorSentAt = now;
    return sent;
  }

  /**
   * Builds a high-frequency cursor payload only when the room can actually send it.
   *
   * Drawing callers otherwise pay for Stage coordinate lookup and a copied stroke-tail array on
   * every 120–240 Hz pointer delivery even though the wire contract intentionally publishes at
   * most once per cursor interval. Keep `publishCursor` eager so its validation semantics remain
   * unchanged; this opt-in path is for latency-sensitive producers that can safely return no
   * payload when their transient Stage state is unavailable.
   */
  publishCursorWhenDue(createCursor: () => StudioLiveCursorPayload | null): boolean {
    if (!this.host.isReady()) return false;
    const now = this.host.now();
    if (now - this.lastCursorSentAt < this.host.cursorIntervalMs) return false;
    const cursor = createCursor();
    if (!cursor) return false;
    assertStudioLiveCursorPayload(cursor);
    const sent = this.host.post("cursor:update", cursor, null, now);
    if (sent) this.lastCursorSentAt = now;
    return sent;
  }

  /** Clears a remote pointer immediately; leave/page/visibility boundaries must not wait for TTL. */
  clearCursor(): boolean {
    if (!this.host.isReady()) return false;
    return this.host.post("cursor:update", { x: 0, y: 0, pageId: null, tool: null });
  }

  /** Publishes one disposable gesture packet without sharing cursor throttling or presence TTL. */
  publishGesturePreview(payload: StudioLiveGesturePreviewPayload): boolean {
    if (!this.host.isReady() || !canEditStudioLiveGesturePreview(this.host.participant)) return false;
    return this.host.post("preview:gesture", payload);
  }

  /**
   * Sends one ephemeral chat line and echoes it locally. Neither BroadcastChannel nor the server
   * room broadcast loops a message back to its sender, so the local echo is the sender's record.
   */
  sendChatMessage(text: string): StudioLiveChatMessage | null {
    if (!this.host.isReady()) return null;
    const trimmed = text.trim();
    if (!trimmed) return null;
    const now = this.host.now();
    const payload: StudioLiveChatMessagePayload = {
      messageId: this.host.randomId(),
      text: trimmed,
    };
    // Envelope creation also runs the protocol validator (length/control-character contract).
    const envelope = this.host.buildEnvelope("chat:message", payload, null, now);
    if (!this.host.sendEnvelope(envelope)) return null;
    const message: StudioLiveChatMessage = {
      id: payload.messageId,
      participant: copyParticipant(this.host.participant),
      text: trimmed,
      sentAt: now,
      self: true,
    };
    this.appendChatMessage(message);
    this.host.emit({
      type: "chat",
      message: { ...message, participant: copyParticipant(message.participant) },
    });
    return { ...message, participant: copyParticipant(message.participant) };
  }

  /** Sends a five-second cursor-anchored note without adding it to session chat history. */
  sendCursorChat(text: string): boolean {
    if (!this.host.isReady() || this.host.participant.role === "viewer") return false;
    const trimmed = text.trim();
    if (!trimmed || trimmed.length > STUDIO_LIVE_CURSOR_CHAT_MAX_LENGTH) return false;
    try {
      return this.host.post("chat:message", {
        messageId: createStudioLiveCursorChatMessageId(this.host.randomId()),
        text: trimmed,
      });
    } catch {
      return false;
    }
  }

  /** Broadcasts a short-lived invitation to follow this editor's current page. */
  requestAttention(): boolean {
    if (
      !this.host.isReady() ||
      !canEditStudioLiveGesturePreview(this.host.participant) ||
      !this.presence.pageId
    ) {
      return false;
    }
    const now = this.host.now();
    try {
      // Ordered transports deliver this presence refresh first, so the accept action can navigate
      // immediately. If it arrives later, the existing follow effect moves on the next heartbeat.
      this.sendPresence("presence:heartbeat");
      return this.host.post(
        "chat:message",
        {
          messageId: createStudioLiveAttentionMessageId(
            this.host.randomId(),
            now + STUDIO_LIVE_ATTENTION_VISIBLE_MS,
          ),
          text: STUDIO_LIVE_ATTENTION_FALLBACK_TEXT,
        },
        null,
        now,
      );
    } catch {
      return false;
    }
  }

  handleGesturePreview(envelope: StudioLiveEnvelope<"preview:gesture">, receivedAt: number): void {
    this.host.pruneRoomExpired(receivedAt);
    const sessionId = envelope.sender.sessionId;
    const peer = this.peers.get(sessionId);
    const canonicalParticipant = this.previewParticipantBySession.get(sessionId);
    if (
      !peer ||
      !canonicalParticipant ||
      !canEditStudioLiveGesturePreview(canonicalParticipant) ||
      !this.acceptGesturePreviewInbound(envelope, receivedAt)
    ) {
      return;
    }
    this.host.emit({
      type: "gesture-preview",
      participant: {
        sessionId: canonicalParticipant.sessionId,
        displayName: canonicalParticipant.displayName,
        role: canonicalParticipant.role,
      },
      payload: copyStudioLiveGesturePreviewPayload(
        envelope.payload as StudioLiveGesturePreviewPayload,
      ),
    });
  }

  acceptSequence(sessionId: string, sequence: number): boolean {
    const previousSequence = this.lastSequenceBySession.get(sessionId) ?? 0;
    if (sequence <= previousSequence) return false;
    this.lastSequenceBySession.set(sessionId, sequence);
    return true;
  }

  removePeerOnLeave(sessionId: string): boolean {
    const presenceChanged = this.peers.delete(sessionId);
    this.forgetGesturePreviewPeer(sessionId);
    this.cursors.delete(sessionId);
    this.screenShares.delete(sessionId);
    this.lastSequenceBySession.delete(sessionId);
    return presenceChanged;
  }

  upsertPeer(envelope: StudioLiveEnvelope, receivedAt: number): boolean {
    const previous = this.peers.get(envelope.sender.sessionId);
    const presencePayload =
      envelope.kind === "presence:hello" || envelope.kind === "presence:heartbeat"
        ? (envelope.payload as StudioLivePresencePayload)
        : null;
    const viewport = presencePayload?.viewport ?? previous?.viewport;
    const next: StudioLivePeer = {
      ...copyParticipant(envelope.sender),
      visibility: presencePayload?.visibility ?? previous?.visibility ?? "active",
      pageId: presencePayload?.pageId ?? previous?.pageId ?? null,
      ...(viewport ? { viewport: { ...viewport } } : {}),
      lastSeenAt: receivedAt,
    };
    this.peers.set(next.sessionId, next);
    if (envelope.kind === "presence:hello" || envelope.kind === "presence:heartbeat") {
      this.previewParticipantBySession.set(
        envelope.sender.sessionId,
        copyParticipant(envelope.sender),
      );
    }
    return (
      !previous ||
      previous.displayName !== next.displayName ||
      previous.role !== next.role ||
      previous.visibility !== next.visibility ||
      previous.pageId !== next.pageId ||
      !studioLiveViewportsEqual(previous.viewport, next.viewport)
    );
  }

  handleCursorUpdate(envelope: StudioLiveEnvelope<"cursor:update">, receivedAt: number): void {
    const cursor = envelope.payload as StudioLiveCursorPayload;
    if (isStudioLiveCursorCleared(cursor)) {
      this.cursors.delete(envelope.sender.sessionId);
    } else {
      this.cursors.set(envelope.sender.sessionId, {
        participant: copyParticipant(envelope.sender),
        cursor: copyCursor(cursor),
        updatedAt: receivedAt,
      });
    }
    this.host.emit({
      type: "cursor",
      participant: copyParticipant(envelope.sender),
      cursor: copyCursor(cursor),
    });
  }

  handleChatMessage(envelope: StudioLiveEnvelope<"chat:message">, receivedAt: number): void {
    const payload = envelope.payload as StudioLiveChatMessagePayload;
    const control = parseStudioLiveChatControl({
      messageId: payload.messageId,
      text: payload.text,
      receivedAt,
    });
    if (control?.kind === "cursor-chat") {
      if (envelope.sender.role === "viewer") return;
      this.host.emit({
        type: "cursor-chat",
        message: {
          id: payload.messageId,
          participant: copyParticipant(envelope.sender),
          text: control.text,
          sentAt: envelope.sentAt,
          expiresAt: control.expiresAt,
        },
      });
      return;
    }
    if (control?.kind === "attention") {
      if (!canEditStudioLiveGesturePreview(envelope.sender)) return;
      this.host.emit({
        type: "attention",
        request: {
          requestId: control.requestId,
          participant: copyParticipant(envelope.sender),
          pageId: this.peers.get(envelope.sender.sessionId)?.pageId ?? null,
          sentAt: envelope.sentAt,
          expiresAt: control.expiresAt,
        },
      });
      return;
    }
    // A malformed reserved id is never downgraded into a visible chat line.
    if (isStudioLiveChatControlMessageId(payload.messageId)) return;
    const message: StudioLiveChatMessage = {
      id: payload.messageId,
      participant: copyParticipant(envelope.sender),
      text: payload.text,
      sentAt: envelope.sentAt,
      self: false,
    };
    this.appendChatMessage(message);
    this.host.emit({
      type: "chat",
      message: { ...message, participant: copyParticipant(message.participant) },
    });
  }

  handleScreenSignal(envelope: StudioLiveEnvelope): void {
    if (envelope.kind === "screen:announce") {
      const payload = envelope.payload as StudioLiveScreenAnnouncePayload;
      this.screenShares.set(envelope.sender.sessionId, {
        host: copyParticipant(envelope.sender),
        shareId: payload.shareId,
        label: payload.label,
      });
      this.host.emit({ type: "signal", envelope: envelope as StudioLiveSignalEnvelope });
      return;
    }
    if (envelope.kind === "screen:stop") {
      const payload = envelope.payload as StudioLiveScreenStopPayload;
      const current = this.screenShares.get(envelope.sender.sessionId);
      if (current?.shareId === payload.shareId) {
        this.screenShares.delete(envelope.sender.sessionId);
      }
      this.host.emit({ type: "signal", envelope: envelope as StudioLiveSignalEnvelope });
      return;
    }
    if (
      (envelope.kind === "webrtc:description" || envelope.kind === "webrtc:ice") &&
      isStudioLiveP2pMeshShareId(
        (envelope.payload as StudioLiveWebRtcDescriptionPayload | StudioLiveWebRtcIcePayload)
          .shareId,
      )
    ) {
      return;
    }
    this.host.emit({ type: "signal", envelope: envelope as StudioLiveSignalEnvelope });
  }

  pruneExpiredPeers(now: number): boolean {
    let presenceChanged = false;
    // The server is authoritative for socket presence and can keep an idle participant alive
    // indefinitely. Only local BroadcastChannel peers need client-side silence expiry.
    if (this.host.getTransport()?.mode !== "server") {
      for (const [sessionId, peer] of this.peers) {
        if (now - peer.lastSeenAt <= this.host.presenceTtlMs) continue;
        this.peers.delete(sessionId);
        this.cursors.delete(sessionId);
        this.screenShares.delete(sessionId);
        this.lastSequenceBySession.delete(sessionId);
        this.forgetGesturePreviewPeer(sessionId);
        this.host.onExpiredPeerVoice(sessionId);
        presenceChanged = true;
      }
    }
    return presenceChanged;
  }

  pruneExpiredPreviewWindows(now: number): void {
    for (const [sessionId, window] of this.previewInboundWindowBySession) {
      if (now - window.startedAt >= STUDIO_LIVE_GESTURE_PREVIEW_INBOUND_WINDOW_MS) {
        this.previewInboundWindowBySession.delete(sessionId);
      }
    }
  }

  resetOnRevoke(): boolean {
    const hadPeers = this.peers.size > 0;
    this.peers.clear();
    this.cursors.clear();
    this.screenShares.clear();
    this.chatMessages.length = 0;
    this.lastSequenceBySession.clear();
    this.previewParticipantBySession.clear();
    this.previewInboundWindowBySession.clear();
    return hadPeers;
  }

  resetOnDisconnect(): boolean {
    const hadPeers = this.peers.size > 0;
    this.peers.clear();
    this.cursors.clear();
    this.screenShares.clear();
    this.lastSequenceBySession.clear();
    this.previewParticipantBySession.clear();
    this.previewInboundWindowBySession.clear();
    return hadPeers;
  }

  clearAll(): void {
    this.peers.clear();
    this.cursors.clear();
    this.screenShares.clear();
    this.chatMessages.length = 0;
    this.lastSequenceBySession.clear();
    this.previewParticipantBySession.clear();
    this.previewInboundWindowBySession.clear();
  }

  private appendChatMessage(message: StudioLiveChatMessage): void {
    this.chatMessages.push(message);
    if (this.chatMessages.length > STUDIO_LIVE_CHAT_HISTORY_LIMIT) {
      this.chatMessages.splice(0, this.chatMessages.length - STUDIO_LIVE_CHAT_HISTORY_LIMIT);
    }
  }

  private acceptGesturePreviewInbound(
    envelope: StudioLiveEnvelope<"preview:gesture">,
    receivedAt: number,
  ): boolean {
    const byteLength = studioLiveEnvelopeByteLength(envelope);
    if (byteLength === null || byteLength > STUDIO_LIVE_GESTURE_PREVIEW_INBOUND_MAX_BYTES) {
      return false;
    }
    const sessionId = envelope.sender.sessionId;
    const current = this.previewInboundWindowBySession.get(sessionId);
    if (
      !current ||
      receivedAt < current.startedAt ||
      receivedAt - current.startedAt >= STUDIO_LIVE_GESTURE_PREVIEW_INBOUND_WINDOW_MS
    ) {
      if (
        !current &&
        this.previewInboundWindowBySession.size >= STUDIO_LIVE_GESTURE_PREVIEW_INBOUND_MAX_SENDERS
      ) {
        for (const [candidateSessionId, candidate] of this.previewInboundWindowBySession) {
          if (receivedAt - candidate.startedAt < STUDIO_LIVE_GESTURE_PREVIEW_INBOUND_WINDOW_MS) {
            continue;
          }
          this.previewInboundWindowBySession.delete(candidateSessionId);
        }
        if (
          this.previewInboundWindowBySession.size >= STUDIO_LIVE_GESTURE_PREVIEW_INBOUND_MAX_SENDERS
        ) {
          return false;
        }
      }
      this.previewInboundWindowBySession.set(sessionId, {
        startedAt: receivedAt,
        packetCount: 1,
        byteCount: byteLength,
      });
      return true;
    }
    if (
      current.packetCount >= STUDIO_LIVE_GESTURE_PREVIEW_INBOUND_MAX_PACKETS ||
      current.byteCount + byteLength > STUDIO_LIVE_GESTURE_PREVIEW_INBOUND_MAX_BYTES
    ) {
      return false;
    }
    this.previewInboundWindowBySession.set(sessionId, {
      startedAt: current.startedAt,
      packetCount: current.packetCount + 1,
      byteCount: current.byteCount + byteLength,
    });
    return true;
  }

  private forgetGesturePreviewPeer(sessionId: string): void {
    this.previewParticipantBySession.delete(sessionId);
    this.previewInboundWindowBySession.delete(sessionId);
    this.host.onForgetPeerInk(sessionId);
  }
}
