import { parseStudioTeamCommentLiveEvent } from "../contracts/studio-team-comment-live-event";
import { frozenStatus6Text } from "../status-i18n/studio-runtime-ops-status-i18n";
import type { StudioCrdtSyncRequest, StudioCrdtSyncResponse, StudioCrdtUpdateAck, StudioCrdtUpdateRequest } from "./studio-crdt-protocol";
import { parseStudioLiveAcousticInvalidation, type StudioLiveAcousticCoreBinding } from "./studio-live-acoustic-control";
import {
  STUDIO_LIVE_LOCK_MAX_LEASE_MS, createStudioLiveEnvelope, parseStudioLiveEnvelope, studioLocalLiveChannelName,
  type StudioLiveCursorPayload, type StudioLiveEnvelope, type StudioLiveLockAcquireResult,
  type StudioLiveLockReleaseResult, type StudioLiveMessageKind, type StudioLiveParticipant,
  type StudioLivePayloadMap, type StudioLivePresencePayload, type StudioLiveScreenAccessPayload,
  type StudioLiveScreenAnnouncePayload, type StudioLiveScreenRequestPayload, type StudioLiveScreenStopPayload,
  type StudioLiveVoiceDescriptionPayload, type StudioLiveVoiceIcePayload, type StudioLiveVoiceJoinPayload,
  type StudioLiveVoiceLeavePayload, type StudioLiveVoiceStatePayload,
  type StudioLiveWebRtcDescriptionPayload, type StudioLiveWebRtcIcePayload,
} from "./studio-live-collaboration-protocol";
import {
  createStudioLocalLiveTransport, type StudioLiveCanvasLockPolicy, type StudioLiveTransport,
  type StudioLiveTransportControlEvent, type StudioLiveTransportMode,
} from "./studio-live-collaboration-transport";
import type { StudioLiveGesturePreviewPayload } from "./studio-live-gesture-preview";
import type { StudioLiveInkBegin, StudioLiveInkCancel, StudioLiveInkChunk, StudioLiveInkEnd, StudioLiveInkPrediction } from "./studio-live-ink-protocol";
import * as roomDefaults from "./studio-live-room-defaults";
import { boundedTiming, canEditStudioLiveGesturePreview, copyParticipant } from "./studio-live-room-values";
import { StudioLiveInkLane } from "./collaboration-room/ink-lane";
import { StudioLiveLockManager } from "./collaboration-room/lock-manager";
import { StudioLiveSessionLanes } from "./collaboration-room/presence-and-channels";
import {
  DEFAULT_CURSOR_INTERVAL_MS, DEFAULT_HEARTBEAT_MS, DEFAULT_LOCK_ACK_TIMEOUT_MS, DEFAULT_LOCK_LEASE_MS, DEFAULT_PRESENCE_TTL_MS,
  type StudioLiveAttentionRequest, type StudioLiveChatMessage, type StudioLiveCrdtRoomEvent, type StudioLiveCursorChatMessage,
  type StudioLiveInkBackpressure, type StudioLiveInkBackpressureLevel, type StudioLiveInkRoomEvent, type StudioLiveLock,
  type StudioLivePeer, type StudioLivePeerCursor, type StudioLiveRoomDependencies, type StudioLiveRoomEvent,
  type StudioLiveRoomOptions, type StudioLiveRoomScreenShare, type StudioLiveSignalEnvelope,
  type StudioLiveVoiceEvent, type StudioLiveVoiceMember,
} from "./collaboration-room/room-types";
import { StudioLiveVoiceLane } from "./collaboration-room/voice-lane";

export {
  STUDIO_LIVE_CHAT_HISTORY_LIMIT, STUDIO_LIVE_GESTURE_PREVIEW_INBOUND_MAX_BYTES,
  STUDIO_LIVE_GESTURE_PREVIEW_INBOUND_MAX_PACKETS, STUDIO_LIVE_GESTURE_PREVIEW_INBOUND_MAX_SENDERS,
  STUDIO_LIVE_GESTURE_PREVIEW_INBOUND_WINDOW_MS, STUDIO_LIVE_INK_BACKPRESSURE_HIGH_QUEUED_BYTES,
  STUDIO_LIVE_INK_BACKPRESSURE_HIGH_QUEUED_CHUNKS, STUDIO_LIVE_INK_BACKPRESSURE_MID_QUEUED_BYTES,
  STUDIO_LIVE_INK_BACKPRESSURE_MID_QUEUED_CHUNKS, STUDIO_LIVE_INK_CHUNK_CADENCE_HIGH_MS,
  STUDIO_LIVE_INK_CHUNK_CADENCE_LOW_FAST_MS, STUDIO_LIVE_INK_CHUNK_CADENCE_LOW_MS,
  STUDIO_LIVE_INK_CHUNK_CADENCE_MID_MS, STUDIO_LIVE_INK_MAX_QUEUED_MESSAGES, STUDIO_LIVE_VOICE_MAX_PARTICIPANTS,
} from "./collaboration-room/room-types";
export type {
  StudioLiveAttentionRequest, StudioLiveChatMessage, StudioLiveCrdtRoomEvent, StudioLiveCursorChatMessage,
  StudioLiveInkBackpressure, StudioLiveInkBackpressureLevel, StudioLiveInkRoomEvent, StudioLiveLock,
  StudioLivePeer, StudioLivePeerCursor, StudioLiveRoomDependencies, StudioLiveRoomEvent,
  StudioLiveRoomOptions, StudioLiveRoomScreenShare, StudioLiveSignalEnvelope, StudioLiveVoiceEvent, StudioLiveVoiceMember,
};

/**
 * Transport-neutral presence/cursor/lease-lock room. BroadcastChannel is the local default; a
 * Socket.IO transport can be injected only after its server join acknowledgement has passed ACL.
 */
export class StudioLiveRoom {
  readonly workId: string;
  readonly participant: StudioLiveParticipant;

  private readonly transportFactory;
  private readonly now: () => number;
  private readonly randomId: () => string;
  private readonly scheduleInterval: (handler: () => void, delay: number) => unknown;
  private readonly cancelInterval: (handle: unknown) => void;
  private readonly scheduleTimeout: (handler: () => void, delay: number) => unknown;
  private readonly cancelTimeout: (handle: unknown) => void;
  private readonly heartbeatMs: number;
  private readonly presenceTtlMs: number;
  private readonly lockLeaseMs: number;
  private readonly lockAckTimeoutMs: number;
  private readonly cursorIntervalMs: number;
  private readonly listeners = new Set<(event: StudioLiveRoomEvent) => void>();
  private readonly crdtListeners = new Set<(event: StudioLiveCrdtRoomEvent) => void>();
  private readonly sessionLanes: StudioLiveSessionLanes;
  private readonly lockManager: StudioLiveLockManager;
  private readonly voiceLane: StudioLiveVoiceLane;
  private readonly inkLane: StudioLiveInkLane;
  private transport: StudioLiveTransport | null = null;
  private unsubscribeTransport: (() => void) | null = null;
  private unsubscribeTransportControl: (() => void) | null = null;
  private unsubscribeTransportCrdt: (() => void) | null = null;
  private unsubscribeTransportInk: (() => void) | null = null;
  private heartbeatHandle: unknown = null;
  private phase: "idle" | "starting" | "ready" | "closed" = "idle";
  private startPromise: Promise<void> | null = null;
  private connectionGeneration = 0;
  private sequence = 0;

  constructor(options: StudioLiveRoomOptions) {
    this.workId = options.workId;
    this.participant = copyParticipant(options.participant);
    const deps = options.dependencies ?? {};
    this.transportFactory = deps.transportFactory ?? createStudioLocalLiveTransport;
    this.now = deps.now ?? Date.now;
    this.randomId = deps.randomId ?? roomDefaults.defaultRandomId;
    this.scheduleInterval = deps.setInterval ?? roomDefaults.defaultSetInterval;
    this.cancelInterval = deps.clearInterval ?? roomDefaults.defaultClearInterval;
    this.scheduleTimeout = deps.setTimeout ?? roomDefaults.defaultSetTimeout;
    this.cancelTimeout = deps.clearTimeout ?? roomDefaults.defaultClearTimeout;
    this.heartbeatMs = boundedTiming(deps.heartbeatMs, DEFAULT_HEARTBEAT_MS, 250, 30_000);
    this.presenceTtlMs = boundedTiming(deps.presenceTtlMs, DEFAULT_PRESENCE_TTL_MS, this.heartbeatMs * 2, 120_000);
    this.lockLeaseMs = boundedTiming(deps.lockLeaseMs, DEFAULT_LOCK_LEASE_MS, this.heartbeatMs + 250, STUDIO_LIVE_LOCK_MAX_LEASE_MS);
    this.lockAckTimeoutMs = boundedTiming(deps.lockAckTimeoutMs, DEFAULT_LOCK_ACK_TIMEOUT_MS, 100, 30_000);
    this.cursorIntervalMs = boundedTiming(deps.cursorIntervalMs, DEFAULT_CURSOR_INTERVAL_MS, 16, 1_000);

    const isReady = () => this.ready;
    const getTransport = () => this.transport;
    const pruneRoomExpired = (now: number) => this.pruneExpired(now);
    const buildEnvelope = <K extends StudioLiveMessageKind>(kind: K, payload: StudioLivePayloadMap[K], targetSessionId?: string | null, sentAt?: number) =>
      this.buildEnvelope(kind, payload, targetSessionId, sentAt);
    const post = <K extends StudioLiveMessageKind>(kind: K, payload: StudioLivePayloadMap[K], targetSessionId?: string | null, sentAt?: number) =>
      this.post(kind, payload, targetSessionId, sentAt);
    const shared = { workId: this.workId, participant: this.participant, now: this.now, isReady, getTransport, pruneRoomExpired };

    this.inkLane = new StudioLiveInkLane({
      ...shared, scheduleTimeout: this.scheduleTimeout, cancelTimeout: this.cancelTimeout,
      hasPeer: (id) => this.sessionLanes.hasPeer(id),
      getPreviewParticipant: (id) => this.sessionLanes.getPreviewParticipant(id),
      emitTransportError: (message) => this.emit({ type: "transport-error", message }),
    });
    this.voiceLane = new StudioLiveVoiceLane({ participant: this.participant, post });
    this.sessionLanes = new StudioLiveSessionLanes({
      ...shared, presenceTtlMs: this.presenceTtlMs, cursorIntervalMs: this.cursorIntervalMs,
      randomId: this.randomId, getNextSequence: () => this.sequence + 1, buildEnvelope, post,
      sendEnvelope: (envelope) => this.sendEnvelope(envelope), emit: (event) => this.emit(event),
      onForgetPeerInk: (id) => this.inkLane.forgetPeer(id),
      onExpiredPeerVoice: (id) => this.voiceLane.removeExpiredPeer(id),
    }, options.initialPageId);
    this.lockManager = new StudioLiveLockManager({
      ...shared, lockLeaseMs: this.lockLeaseMs, lockAckTimeoutMs: this.lockAckTimeoutMs,
      randomId: this.randomId, scheduleTimeout: this.scheduleTimeout, cancelTimeout: this.cancelTimeout,
      getCanvasLockPolicy: () => this.canvasLockPolicy, getPeerCount: () => this.sessionLanes.getPeerCount(),
      hasPeer: (id) => this.sessionLanes.hasPeer(id), buildEnvelope, post,
      sendEnvelope: (envelope) => this.sendEnvelope(envelope), emitLocks: () => this.emitLocks(),
    });

    // Validate work and participant synchronously before any transport is opened.
    createStudioLiveEnvelope({
      workId: this.workId, sender: this.participant, sentAt: this.now(), sequence: 1,
      kind: "presence:hello", payload: this.sessionLanes.getInitialPresence(),
    });
  }

  get ready(): boolean { return this.phase === "ready" && this.transport?.ready === true; }
  get mode(): StudioLiveTransportMode | null { return this.transport?.mode ?? null; }
  /** Support is independent of readiness; disconnection must never downgrade authority. */
  get serverLockSupported(): boolean { return typeof this.transport?.acquireLock === "function"; }
  get canvasLockPolicy(): StudioLiveCanvasLockPolicy { return this.transport?.canvasLockPolicy ?? "required"; }
  get authoritativeLockCapability(): "fenced-v2" | null { return this.lockManager.getAuthoritativeLockCapability(); }
  get acousticCoreBinding(): StudioLiveAcousticCoreBinding | null {
    return this.ready && this.transport?.mode === "server" ? this.transport.acousticCoreBinding ?? null : null;
  }
  /** Exposed only after existing work-room admission succeeds. */
  get direct(): import("./studio-live-direct-port").StudioLiveDirectPort | null { return this.ready ? this.transport?.direct ?? null : null; }
  /** Capability-scoped RTC feature lanes, exposed only after room admission. */
  get peerFabric(): import("./studio-peer-fabric").StudioPeerFabricPort | null { return this.ready ? this.transport?.peerFabric ?? null : null; }
  /** Shared RTC-only bulk exchange, exposed only after room admission. */
  get peerBulk(): import("./studio-peer-bulk-exchange").StudioPeerBulkExchangePort | null { return this.ready ? this.transport?.peerBulk ?? null : null; }
  get crdtFanout(): import("./studio-live-collaboration-transport").StudioLiveCrdtFanout | undefined { return this.transport?.crdtFanout; }

  subscribe(listener: (event: StudioLiveRoomEvent) => void): () => void { this.listeners.add(listener); return () => this.listeners.delete(listener); }
  subscribeCrdt(listener: (event: StudioLiveCrdtRoomEvent) => void): () => void { this.crdtListeners.add(listener); return () => this.crdtListeners.delete(listener); }
  subscribeVoice(listener: (event: StudioLiveVoiceEvent) => void): () => void { return this.voiceLane.subscribe(listener); }
  /** Validated remote ink stream. Deliberately separate from cursor and gesture-preview events. */
  subscribeInk(listener: (event: StudioLiveInkRoomEvent) => void): () => void { return this.inkLane.subscribe(listener); }

  async start(): Promise<void> {
    if (this.phase === "ready") return;
    if (this.phase === "closed") throw new Error("이미 닫힌 공동작업 세션이에요.");
    if (this.startPromise) return this.startPromise;

    const generation = ++this.connectionGeneration;
    this.phase = "starting";
    const run = async () => {
      const transport = this.transportFactory({
        workId: this.workId,
        roomName: studioLocalLiveChannelName(this.workId),
        participant: copyParticipant(this.participant),
      });
      this.transport = transport;
      this.unsubscribeTransport = transport.subscribe((value) => this.onTransportMessage(value));
      this.unsubscribeTransportControl = transport.subscribeControl?.((event) => this.onTransportControl(event)) ?? null;
      this.unsubscribeTransportCrdt = transport.subscribeCrdt?.((message) => this.emitCrdt(message)) ?? null;
      this.unsubscribeTransportInk = transport.subscribeInk?.((value) => this.inkLane.handleTransportInk(value)) ?? null;
      try {
        await transport.connect();
        if (this.phase === "closed" || generation !== this.connectionGeneration) {
          transport.close();
          return;
        }
        this.phase = "ready";
        this.sessionLanes.sendPresence("presence:hello");
        this.heartbeatHandle = this.scheduleInterval(() => this.onHeartbeat(), this.heartbeatMs);
      } catch (error) {
        if (generation === this.connectionGeneration && this.phase !== "closed") {
          this.phase = "idle";
          this.transport = null;
          this.clearTransportSubscriptions();
        }
        transport.close();
        throw error;
      } finally {
        this.startPromise = null;
      }
    };
    const runPromise = run();
    this.startPromise = runPromise;
    return runPromise;
  }

  getPeers(): StudioLivePeer[] { return this.sessionLanes.getPeers(); }
  getCursors(): StudioLivePeerCursor[] { return this.sessionLanes.getCursors(); }
  getLocks(): StudioLiveLock[] { return this.lockManager.getLocks(); }
  getChatMessages(): StudioLiveChatMessage[] { return this.sessionLanes.getChatMessages(); }
  getVoiceMembers(): StudioLiveVoiceMember[] { return this.voiceLane.getMembers(); }
  getScreenShares(): StudioLiveRoomScreenShare[] { return this.sessionLanes.getScreenShares(); }

  sendChatMessage(text: string): StudioLiveChatMessage | null { return this.sessionLanes.sendChatMessage(text); }
  sendCursorChat(text: string): boolean { return this.sessionLanes.sendCursorChat(text); }
  requestAttention(): boolean { return this.sessionLanes.requestAttention(); }
  updatePresence(patch: Partial<StudioLivePresencePayload>): void { this.sessionLanes.updatePresence(patch); }
  publishCursor(cursor: StudioLiveCursorPayload): boolean { return this.sessionLanes.publishCursor(cursor); }
  publishCursorWhenDue(createCursor: () => StudioLiveCursorPayload | null): boolean { return this.sessionLanes.publishCursorWhenDue(createCursor); }
  clearCursor(): boolean { return this.sessionLanes.clearCursor(); }
  publishGesturePreview(payload: StudioLiveGesturePreviewPayload): boolean { return this.sessionLanes.publishGesturePreview(payload); }

  publishInkBegin(message: Omit<StudioLiveInkBegin, "kind">): boolean { return this.inkLane.publish({ ...message, kind: "ink:begin" }); }
  publishInkChunk(message: Omit<StudioLiveInkChunk, "kind">): boolean { return this.inkLane.publish({ ...message, kind: "ink:chunk" }); }
  publishInkPrediction(message: Omit<StudioLiveInkPrediction, "kind">): boolean { return this.inkLane.publish({ ...message, kind: "ink:prediction" }); }
  publishInkEnd(message: Omit<StudioLiveInkEnd, "kind">): boolean { return this.inkLane.publish({ ...message, kind: "ink:end" }); }
  publishInkCancel(message: Omit<StudioLiveInkCancel, "kind">): boolean { return this.inkLane.publishCancel(message); }
  getInkBackpressure(): StudioLiveInkBackpressure { return this.inkLane.getBackpressure(); }
  getInkUnknownAuthorDropCount(): number { return this.inkLane.getUnknownAuthorDropCount(); }
  getActiveInkStrokeCount(): number { return this.inkLane.getActiveStrokeCount(); }

  /** 브라우저 백그라운드 탭 스로틀링 해제 직후 만료 피어·잠금·고아 잉크를 즉시 정리하고 잉크 큐를 펌핑한다. */
  reconcileAfterVisibilityResume(): void {
    if (!this.ready) return;
    this.pruneExpired(this.now());
    this.inkLane.pumpQueue();
  }

  claimAuthoritativeLockAsync(resource: string, renewLeaseId?: string): Promise<StudioLiveLockAcquireResult> { return this.lockManager.claimAuthoritativeLockAsync(resource, renewLeaseId); }
  claimLock(resource: string): boolean { return this.lockManager.claimLock(resource); }
  claimLockAsync(resource: string, managed?: { renewLeaseId?: string; leaseMs: number }): Promise<StudioLiveLockAcquireResult> { return this.lockManager.claimLockAsync(resource, managed); }
  releaseLock(resource: string): boolean { return this.lockManager.releaseLock(resource); }
  releaseLockAsync(resource: string): Promise<StudioLiveLockReleaseResult> { return this.lockManager.releaseLockAsync(resource); }

  announceScreen(payload: StudioLiveScreenAnnouncePayload): boolean { return this.post("screen:announce", payload); }
  requestScreen(targetSessionId: string, payload: StudioLiveScreenRequestPayload): boolean { return this.post("screen:request", payload, targetSessionId); }
  respondScreen(targetSessionId: string, payload: StudioLiveScreenAccessPayload): boolean { return this.post("screen:access", payload, targetSessionId); }
  sendWebRtcDescription(targetSessionId: string, payload: StudioLiveWebRtcDescriptionPayload): boolean { return this.post("webrtc:description", payload, targetSessionId); }
  sendWebRtcIce(targetSessionId: string, payload: StudioLiveWebRtcIcePayload): boolean { return this.post("webrtc:ice", payload, targetSessionId); }
  stopScreen(payload: StudioLiveScreenStopPayload): boolean { return this.post("screen:stop", payload); }

  joinVoice(payload: StudioLiveVoiceJoinPayload): boolean { return this.voiceLane.join(payload); }
  updateVoiceState(payload: StudioLiveVoiceStatePayload): boolean { return this.voiceLane.updateState(payload); }
  leaveVoice(payload: StudioLiveVoiceLeavePayload): boolean { return this.voiceLane.leave(payload); }
  sendVoiceDescription(targetSessionId: string, payload: StudioLiveVoiceDescriptionPayload): boolean { return this.voiceLane.sendDescription(targetSessionId, payload); }
  sendVoiceIce(targetSessionId: string, payload: StudioLiveVoiceIcePayload): boolean { return this.voiceLane.sendIce(targetSessionId, payload); }

  async requestCrdtSync(request: StudioCrdtSyncRequest): Promise<StudioCrdtSyncResponse | null> {
    if (!this.ready || !this.transport?.requestCrdtSync) throw new Error("CRDT 동기화 전송 계층이 준비되지 않았어요.");
    try {
      const response = await this.transport.requestCrdtSync(request);
      if (response) this.emitCrdt({ type: "sync-response", response, senderSessionId: null });
      return response;
    } catch (error) {
      const message = error instanceof Error ? error.message : frozenStatus6Text("studio.frozenStatus6.liveRoom.crdtSyncFailed", "CRDT 문서를 동기화하지 못했어요.");
      this.emitCrdt({ type: "error", operation: "sync", message });
      throw error;
    }
  }

  respondCrdtSync(response: StudioCrdtSyncResponse, targetSessionId: string): boolean {
    if (!this.ready || !this.transport?.respondCrdtSync) return false;
    return this.transport.respondCrdtSync(response, targetSessionId);
  }

  async publishCrdtUpdate(request: StudioCrdtUpdateRequest): Promise<StudioCrdtUpdateAck> {
    if (!this.ready || !this.transport?.publishCrdtUpdate) throw new Error("CRDT 업데이트 전송 계층이 준비되지 않았어요.");
    try {
      return await this.transport.publishCrdtUpdate(request);
    } catch (error) {
      const message = error instanceof Error ? error.message : frozenStatus6Text("studio.frozenStatus6.liveRoom.crdtPublishFailed", "CRDT 변경을 게시하지 못했어요.");
      this.emitCrdt({ type: "error", operation: "publish", message });
      throw error;
    }
  }

  close(): void {
    if (this.phase === "closed") return;
    ++this.connectionGeneration;
    if (this.ready) {
      this.voiceLane.leaveSelfOnClose();
      this.lockManager.releaseSelfLocksOnClose();
      this.inkLane.drainOnClose();
      this.post("presence:leave", {});
    }
    this.lockManager.revokePending("connection_closed", "공동작업 연결이 종료되어 편집 잠금 요청이 취소됐어요.");
    this.phase = "closed";
    if (this.heartbeatHandle !== null) this.cancelInterval(this.heartbeatHandle);
    this.heartbeatHandle = null;
    this.clearTransportSubscriptions();
    this.transport?.close();
    this.transport = null;
    this.voiceLane.closeTerminal();
    this.sessionLanes.clearAll();
    this.lockManager.clearAll();
    this.inkLane.clearAll();
    this.listeners.clear();
    this.crdtListeners.clear();
  }

  private clearTransportSubscriptions(): void {
    this.unsubscribeTransport?.(); this.unsubscribeTransport = null;
    this.unsubscribeTransportControl?.(); this.unsubscribeTransportControl = null;
    this.unsubscribeTransportCrdt?.(); this.unsubscribeTransportCrdt = null;
    this.unsubscribeTransportInk?.(); this.unsubscribeTransportInk = null;
  }

  private onHeartbeat(): void {
    if (!this.ready) return;
    const now = this.now();
    // BroadcastChannel has no authoritative disconnect signal, so local peers still need TTL heartbeats.
    if (this.transport?.mode === "local") this.sessionLanes.sendPresence("presence:heartbeat");
    this.lockManager.renewOnHeartbeat(now);
    this.pruneExpired(now);
  }

  private buildEnvelope<K extends StudioLiveMessageKind>(kind: K, payload: StudioLivePayloadMap[K], targetSessionId: string | null = null, sentAt = this.now()): StudioLiveEnvelope<K> {
    if (this.sequence >= Number.MAX_SAFE_INTEGER) throw new Error("공동작업 메시지 순번 한도에 도달했어요. 세션을 다시 열어 주세요.");
    return createStudioLiveEnvelope({ workId: this.workId, sender: this.participant, sentAt, sequence: ++this.sequence, kind, targetSessionId, payload });
  }

  private post<K extends StudioLiveMessageKind>(kind: K, payload: StudioLivePayloadMap[K], targetSessionId: string | null = null, sentAt = this.now()): boolean {
    return this.ready ? this.sendEnvelope(this.buildEnvelope(kind, payload, targetSessionId, sentAt)) : false;
  }

  private sendEnvelope(envelope: StudioLiveEnvelope): boolean {
    if (!this.transport?.send(envelope)) {
      this.emit({ type: "transport-error", message: frozenStatus6Text("studio.frozenStatus6.liveRoom.envelopeSendFailed", "공동작업 메시지를 보내지 못했어요.") });
      return false;
    }
    return true;
  }

  private onTransportMessage(value: unknown): void {
    if (!this.ready) return;
    const receivedAt = this.now();
    const envelope = parseStudioLiveEnvelope(value, { expectedWorkId: this.workId, selfSessionId: this.participant.sessionId, now: receivedAt });
    if (!envelope) return;

    // Preview packets traverse mesh and primary routes independently; deliver before sequence gate.
    if (envelope.kind === "preview:gesture") {
      this.sessionLanes.handleGesturePreview(envelope as StudioLiveEnvelope<"preview:gesture">, receivedAt);
      return;
    }
    if (!this.sessionLanes.acceptSequence(envelope.sender.sessionId, envelope.sequence)) return;

    if (envelope.kind === "presence:leave") {
      const presenceChanged = this.sessionLanes.removePeerOnLeave(envelope.sender.sessionId);
      this.voiceLane.handlePeerLeft(envelope.sender.sessionId);
      const locksChanged = this.lockManager.deletePeerLocks(envelope.sender.sessionId);
      if (presenceChanged) this.emitPresence();
      if (locksChanged) this.emitLocks();
      return;
    }

    const presenceChanged = this.sessionLanes.upsertPeer(envelope, receivedAt);
    if (presenceChanged) this.emitPresence();

    switch (envelope.kind) {
      case "presence:hello":
        this.sessionLanes.sendPresence("presence:heartbeat");
        if (this.transport?.mode === "local" || this.transport?.crdtFanout === "mesh") this.voiceLane.reannounceSelf();
        if (!presenceChanged) this.emitPresence();
        return;
      case "presence:heartbeat":
        if (!presenceChanged) this.emitPresence();
        return;
      case "cursor:update":
        this.sessionLanes.handleCursorUpdate(envelope as StudioLiveEnvelope<"cursor:update">, receivedAt);
        return;
      case "lock:claim":
        if (canEditStudioLiveGesturePreview(envelope.sender)) this.lockManager.applyLockClaim(envelope as StudioLiveEnvelope<"lock:claim">);
        return;
      case "lock:release":
        if (canEditStudioLiveGesturePreview(envelope.sender)) this.lockManager.applyLockRelease(envelope as StudioLiveEnvelope<"lock:release">);
        return;
      case "chat:message":
        this.sessionLanes.handleChatMessage(envelope as StudioLiveEnvelope<"chat:message">, receivedAt);
        return;
      case "screen:announce": case "screen:request": case "screen:access": case "webrtc:description": case "webrtc:ice": case "screen:stop":
        this.sessionLanes.handleScreenSignal(envelope);
        return;
      case "voice:join": case "voice:state": case "voice:leave": case "voice:description": case "voice:ice":
        this.voiceLane.handleMessage(envelope);
        return;
    }
  }

  private onTransportControl(event: StudioLiveTransportControlEvent): void {
    if (this.phase === "closed") return;
    if (event.type === "status") {
      if (event.status.state === "revoked") {
        this.lockManager.revokePending("access_revoked", event.status.message);
        const hadPeers = this.sessionLanes.resetOnRevoke();
        const hadLocks = this.lockManager.clearLocks();
        this.inkLane.resetOnRevoke();
        if (hadPeers) this.emitPresence();
        if (hadLocks) this.emitLocks();
        this.voiceLane.handleRevoked(event.status.message);
      } else if (event.status.state === "disconnected") {
        this.lockManager.revokePending("disconnected", event.status.message);
        const hadPeers = this.sessionLanes.resetOnDisconnect();
        this.inkLane.resetOnDisconnect();
        if (hadPeers) this.emitPresence();
        this.voiceLane.handleDisconnect();
      } else if (event.status.state === "ready" && this.phase === "ready" && this.transport?.ready) {
        this.sessionLanes.sendPresence("presence:heartbeat");
        this.voiceLane.reannounceSelf();
        this.inkLane.cancelOutboundAfterReconnect();
        this.inkLane.pumpQueue();
      }
      this.emit({ type: "transport-status", status: event.status });
      return;
    }
    if (event.type === "voice-removed") { this.voiceLane.handleRemoved(event.callId, event.reason, event.message); return; }
    if (event.type === "comment-changed") {
      if (!this.ready) return;
      const change = parseStudioTeamCommentLiveEvent(event.change, this.workId);
      if (change) this.emit({ type: "comment-changed", change });
      return;
    }
    if (event.type === "acoustic-invalidation") {
      if (!this.acousticCoreBinding) return;
      const invalidation = parseStudioLiveAcousticInvalidation(event.invalidation, this.workId);
      if (invalidation) this.emit({ type: "acoustic-invalidation", invalidation });
      return;
    }
    if (this.ready) this.lockManager.handleTransportLockEvent(event);
  }

  private pruneExpired(now: number): void {
    const presenceChanged = this.sessionLanes.pruneExpiredPeers(now);
    const locksChanged = this.lockManager.pruneExpired(now);
    this.inkLane.pruneExpired(now);
    this.sessionLanes.pruneExpiredPreviewWindows(now);
    if (presenceChanged) { this.emitPresence(); this.voiceLane.emitPresence(); }
    if (locksChanged) this.emitLocks();
  }

  private emitPresence(): void { this.emit({ type: "presence", peers: this.getPeers() }); }
  private emitLocks(): void { this.emit({ type: "locks", locks: this.getLocks() }); }
  private emit(event: StudioLiveRoomEvent): void {
    for (const listener of this.listeners) {
      try { listener(event); } catch { /* One UI subscriber must not break transport cleanup. */ }
    }
  }
  private emitCrdt(event: StudioLiveCrdtRoomEvent): void {
    for (const listener of this.crdtListeners) {
      try { listener(event); } catch { /* One CRDT binding cannot interrupt room cleanup. */ }
    }
  }
}
