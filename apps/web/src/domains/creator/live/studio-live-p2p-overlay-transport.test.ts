import { describe, expect, it, vi } from "vitest";

import { STUDIO_CRDT_PROTOCOL_VERSION } from "./studio-crdt-protocol";
import {
  STUDIO_LIVE_GESTURE_PREVIEW_ENVELOPE_MAX_BYTES,
  createStudioLiveEnvelope,
  studioLiveEnvelopeByteLength,
  type StudioLiveEnvelope,
  type StudioLiveMessageKind,
  type StudioLiveParticipant,
  type StudioLivePayloadMap,
} from "./studio-live-collaboration-protocol";
import {
  encodeStudioLiveInkSamples,
  hashStudioLiveInkPayloads,
} from "./studio-live-ink-codec";
import {
  createStudioLiveInkWireMessage,
  STUDIO_LIVE_INK_CAPABILITY,
  STUDIO_LIVE_INK_PROTOCOL_VERSION,
  STUDIO_LIVE_INK_SAMPLE_SCHEMA,
  type StudioLiveInkWireMessage,
} from "./studio-live-ink-protocol";
import {
  applyStudioLiveP2pOverlay,
  isStudioLiveP2pEphemeralKind,
  isStudioLiveP2pMeshShareId,
  STUDIO_LIVE_P2P_CHANNEL_LABEL,
  STUDIO_LIVE_P2P_INK_INBOUND_MAX_PACKETS,
  STUDIO_LIVE_P2P_MAX_PEERS,
  STUDIO_LIVE_P2P_MESH_SHARE_ID,
  STUDIO_LIVE_P2P_PREVIEW_MAX_BUFFERED_BYTES,
  STUDIO_LIVE_SERVER_FANOUT_MAX_PEERS,
  type StudioLiveP2pRtcDataChannel,
  type StudioLiveP2pRtcPeerConnection,
} from "./studio-live-p2p-overlay-transport";
import { createStudioLiveSignalingServerTransportFactory } from "./studio-live-signaling-server-transport";

import type {
  StudioCrdtSyncRequest,
  StudioCrdtSyncResponse,
  StudioCrdtTransportMessage,
  StudioCrdtUpdateAck,
  StudioCrdtUpdateRequest,
} from "./studio-crdt-protocol";
import type {
  StudioLiveTransport,
  StudioLiveTransportContext,
  StudioLiveTransportControlEvent,
} from "./studio-live-collaboration-transport";
import type { StudioLiveGesturePreviewPayload } from "./studio-live-gesture-preview";

const NOW = Date.parse("2026-08-15T04:00:00.000Z");

const LOCAL: StudioLiveParticipant = {
  sessionId: "00000000-0000-4000-8000-000000000001",
  displayName: "작가",
  role: "owner",
};
const REMOTE: StudioLiveParticipant = {
  sessionId: "00000000-0000-4000-8000-000000000002",
  displayName: "어시스턴트",
  role: "editor",
};
const THIRD: StudioLiveParticipant = {
  sessionId: "00000000-0000-4000-8000-000000000003",
  displayName: "채색 보조",
  role: "editor",
};

function contextFor(participant: StudioLiveParticipant): StudioLiveTransportContext {
  return {
    workId: "work-p2p",
    roomName: "room-p2p",
    participant,
  };
}

function gesturePreview(gestureId = "gesture-p2p-1"): StudioLiveGesturePreviewPayload {
  return {
    version: 1,
    gestureId,
    pageId: "page-1",
    seq: 1,
    phase: "begin",
    operation: "erase",
    base: { documentGeneration: 1 },
    renderer: {
      kind: "freehand",
      mode: "eraser",
      stroke: "#000000",
      strokeWidth: 12,
    },
    samples: { startIndex: 0, points: [10, 20] },
  };
}

function envelope<K extends StudioLiveMessageKind>(input: {
  sender: StudioLiveParticipant;
  kind: K;
  payload: StudioLivePayloadMap[K];
  sequence?: number;
  targetSessionId?: string | null;
}): StudioLiveEnvelope<K> {
  return createStudioLiveEnvelope({
    workId: "work-p2p",
    sender: input.sender,
    sentAt: NOW,
    sequence: input.sequence ?? 1,
    kind: input.kind,
    targetSessionId: input.targetSessionId ?? null,
    payload: input.payload,
  });
}

async function flush(): Promise<void> {
  for (let index = 0; index < 8; index += 1) {
    await Promise.resolve();
  }
}

class MemoryDataChannel implements StudioLiveP2pRtcDataChannel {
  readonly label: string;
  readyState = "connecting";
  bufferedAmount = 0;
  binaryType?: string;
  peer: MemoryDataChannel | null = null;
  onopen: ((event: Event) => void) | null = null;
  onclose: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent<unknown>) => void) | null = null;

  constructor(
    label: string,
    private readonly beforeSend: () => void,
  ) {
    this.label = label;
  }

  send(data: string | ArrayBuffer): void {
    if (this.readyState !== "open" || this.peer?.readyState !== "open") {
      throw new Error("data channel is not open");
    }
    this.beforeSend();
    const delivered = data instanceof ArrayBuffer ? data.slice(0) : data;
    this.peer.onmessage?.({ data: delivered } as MessageEvent<unknown>);
  }

  close(): void {
    if (this.readyState === "closed") return;
    this.readyState = "closed";
    this.onclose?.(new Event("close"));
    const peer = this.peer;
    this.peer = null;
    peer?.close();
  }

  markOpen(): void {
    if (this.readyState === "open") return;
    this.readyState = "open";
    this.onopen?.(new Event("open"));
  }
}

class MemoryPeerConnection implements StudioLiveP2pRtcPeerConnection {
  connectionState = "new";
  readonly sctp = { maxMessageSize: 0 };
  onicecandidate: StudioLiveP2pRtcPeerConnection["onicecandidate"] = null;
  ondatachannel: StudioLiveP2pRtcPeerConnection["ondatachannel"] = null;
  onconnectionstatechange: (() => void) | null = null;
  localDescription: RTCSessionDescriptionInit | null = null;
  remoteDescription: RTCSessionDescriptionInit | null = null;
  localChannel: MemoryDataChannel | null = null;
  readonly id: string;

  constructor(
    private readonly hub: MemoryRtcHub,
    id: string,
  ) {
    this.id = id;
  }

  createDataChannel(label: string): StudioLiveP2pRtcDataChannel {
    const channel = this.hub.createChannel(label);
    this.localChannel = channel;
    return channel;
  }

  async createOffer(): Promise<RTCSessionDescriptionInit> {
    return { type: "offer", sdp: `offer-${this.id}` };
  }

  async createAnswer(): Promise<RTCSessionDescriptionInit> {
    return { type: "answer", sdp: `answer-${this.id}` };
  }

  async setLocalDescription(description: RTCSessionDescriptionInit): Promise<void> {
    this.localDescription = description;
    this.hub.linkIfReady(this);
    this.onicecandidate?.({
      candidate: {
        candidate: `host-${this.id}`,
        sdpMid: "0",
        sdpMLineIndex: 0,
        usernameFragment: null,
      },
    });
  }

  async setRemoteDescription(description: RTCSessionDescriptionInit): Promise<void> {
    this.remoteDescription = description;
    this.hub.linkIfReady(this);
  }

  async addIceCandidate(_candidate: RTCIceCandidateInit): Promise<void> {
    return;
  }

  close(): void {
    this.connectionState = "closed";
    this.localChannel?.close();
    this.onconnectionstatechange?.();
  }
}

class MemoryRtcHub {
  private nextId = 1;
  private readonly connections = new Set<MemoryPeerConnection>();
  private readonly channels = new Set<MemoryDataChannel>();
  private sendsBeforeFailure: number | null = null;
  private simulatedSendFailure = false;

  get didSimulateSendFailure(): boolean {
    return this.simulatedSendFailure;
  }

  createChannel(label: string): MemoryDataChannel {
    const channel = new MemoryDataChannel(label, () => this.beforeDataChannelSend());
    this.channels.add(channel);
    return channel;
  }

  setReliable(): void {
    for (const channel of this.channels) Object.assign(channel, { ordered: true, maxRetransmits: null, maxPacketLifeTime: null });
  }

  setBufferedAmount(value: number): void {
    for (const channel of this.channels) channel.bufferedAmount = value;
  }

  setMaxMessageSize(value: number): void {
    for (const connection of this.connections) connection.sctp.maxMessageSize = value;
  }

  failOnNthSend(sendNumber: number): void {
    this.sendsBeforeFailure = sendNumber;
  }

  private beforeDataChannelSend(): void {
    if (this.sendsBeforeFailure === null) return;
    this.sendsBeforeFailure -= 1;
    if (this.sendsBeforeFailure > 0) return;
    this.sendsBeforeFailure = null;
    this.simulatedSendFailure = true;
    throw new Error("simulated data-channel send failure");
  }

  create(): StudioLiveP2pRtcPeerConnection {
    const connection = new MemoryPeerConnection(this, String(this.nextId++));
    this.connections.add(connection);
    return connection;
  }

  linkIfReady(connection: MemoryPeerConnection): void {
    if (!connection.localDescription || !connection.remoteDescription) return;
    for (const other of this.connections) {
      if (other === connection) continue;
      if (!other.localDescription || !other.remoteDescription) continue;
      if (
        other.localDescription.sdp !== connection.remoteDescription.sdp ||
        other.remoteDescription.sdp !== connection.localDescription.sdp
      ) {
        continue;
      }
      this.openPair(connection, other);
      return;
    }
  }

  private openPair(left: MemoryPeerConnection, right: MemoryPeerConnection): void {
    const offered = left.localChannel ?? right.localChannel;
    if (!offered) return;
    const answerer = this.createChannel(STUDIO_LIVE_P2P_CHANNEL_LABEL);
    offered.peer = answerer;
    answerer.peer = offered;
    const answerConnection = left.localChannel ? right : left;
    answerConnection.ondatachannel?.({ channel: answerer });
    offered.markOpen();
    answerer.markOpen();
    left.connectionState = "connected";
    right.connectionState = "connected";
  }
}

class SignalingBus {
  readonly primaries = new Map<string, FakePrimaryTransport>();

  create(
    participant: StudioLiveParticipant,
    crdtFanout: "authoritative" | "mesh" = "authoritative",
  ): FakePrimaryTransport {
    const primary = new FakePrimaryTransport(this, participant.sessionId, crdtFanout);
    this.primaries.set(participant.sessionId, primary);
    return primary;
  }

  deliver(fromSessionId: string, envelope: StudioLiveEnvelope): void {
    if (envelope.targetSessionId) {
      this.primaries.get(envelope.targetSessionId)?.emit(envelope);
      return;
    }
    for (const [sessionId, primary] of this.primaries) {
      if (sessionId === fromSessionId) continue;
      primary.emit(envelope);
    }
  }

  deliverInk(fromSessionId: string, wire: StudioLiveInkWireMessage): void {
    for (const [sessionId, primary] of this.primaries) {
      if (sessionId === fromSessionId) continue;
      primary.emitInk(wire);
    }
  }
}

class FakePrimaryTransport implements StudioLiveTransport {
  authoritativeLockCapability: "fenced-v2" | null = null;
  acousticCoreBinding: StudioLiveTransport["acousticCoreBinding"] = null;
  readonly mode = "server" as const;
  canvasLockPolicy: StudioLiveTransport["canvasLockPolicy"] = "required";
  readonly sent: StudioLiveEnvelope[] = [];
  readonly sentInk: StudioLiveInkWireMessage[] = [];
  binaryLaneCapabilities: readonly string[] = [STUDIO_LIVE_INK_CAPABILITY];
  readonly acquireLock = vi.fn(async () => ({
    status: "timeout" as const,
    resource: "page:1",
    requestId: "request-1",
    message: "test",
  }));
  readonly publishCrdtUpdate = vi.fn(
    async (request: StudioCrdtUpdateRequest): Promise<StudioCrdtUpdateAck> => ({
      protocolVersion: request.protocolVersion,
      workId: request.workId,
      updateId: request.updateId,
      duplicate: false,
      serverSequence: "1",
      serverStateVector: null,
    }),
  );
  readonly requestCrdtSync = vi.fn(
    async (_request: StudioCrdtSyncRequest): Promise<StudioCrdtSyncResponse | null> => null,
  );
  private readonly listeners = new Set<(value: unknown) => void>();
  private readonly controlListeners = new Set<
    (event: StudioLiveTransportControlEvent) => void
  >();
  private readonly crdtListeners = new Set<(message: StudioCrdtTransportMessage) => void>();
  private readonly inkListeners = new Set<(value: unknown) => void>();
  ready = false;
  closed = false;

  constructor(
    private readonly bus: SignalingBus,
    readonly sessionId: string,
    readonly crdtFanout: "authoritative" | "mesh",
  ) {}

  async connect(): Promise<void> {
    this.ready = true;
  }

  send(envelope: StudioLiveEnvelope): boolean {
    if (!this.ready || this.closed) return false;
    this.sent.push(envelope);
    this.bus.deliver(this.sessionId, envelope);
    return true;
  }

  sendInk(message: StudioLiveInkWireMessage): boolean {
    if (!this.ready || this.closed) return false;
    this.sentInk.push(message);
    this.bus.deliverInk(this.sessionId, message);
    return true;
  }

  subscribeInk(listener: (value: unknown) => void): () => void {
    this.inkListeners.add(listener);
    return () => this.inkListeners.delete(listener);
  }

  emit(value: unknown): void {
    for (const listener of this.listeners) listener(value);
  }

  emitInk(value: unknown): void {
    for (const listener of this.inkListeners) listener(value);
  }

  subscribe(listener: (value: unknown) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  subscribeControl(listener: (event: StudioLiveTransportControlEvent) => void): () => void {
    this.controlListeners.add(listener);
    return () => this.controlListeners.delete(listener);
  }

  subscribeCrdt(listener: (message: StudioCrdtTransportMessage) => void): () => void {
    this.crdtListeners.add(listener);
    return () => this.crdtListeners.delete(listener);
  }

  close(): void {
    this.closed = true;
    this.ready = false;
    this.listeners.clear();
  }
}

async function connectedMesh(options: {
  localBinaryLanes?: readonly string[];
  remoteBinaryLanes?: readonly string[];
  cooperativeLocks?: boolean;
  crdtFanout?: "authoritative" | "mesh";
} = {}): Promise<{
  hub: MemoryRtcHub;
  localPrimary: FakePrimaryTransport;
  remotePrimary: FakePrimaryTransport;
  local: StudioLiveTransport;
  remote: StudioLiveTransport;
  receivedRemote: StudioLiveEnvelope[];
}> {
  const hub = new MemoryRtcHub();
  const bus = new SignalingBus();
  const localPrimary = bus.create(LOCAL, options.crdtFanout);
  const remotePrimary = bus.create(REMOTE, options.crdtFanout);
  if (options.cooperativeLocks) {
    localPrimary.canvasLockPolicy = "cooperative";
    remotePrimary.canvasLockPolicy = "cooperative";
  }
  if (options.localBinaryLanes) localPrimary.binaryLaneCapabilities = options.localBinaryLanes;
  if (options.remoteBinaryLanes) remotePrimary.binaryLaneCapabilities = options.remoteBinaryLanes;
  const local = applyStudioLiveP2pOverlay(() => localPrimary, {
    createPeerConnection: () => hub.create(),
    now: () => NOW,
  })(contextFor(LOCAL));
  const remote = applyStudioLiveP2pOverlay(() => remotePrimary, {
    createPeerConnection: () => hub.create(),
    now: () => NOW,
  })(contextFor(REMOTE));
  const receivedRemote: StudioLiveEnvelope[] = [];
  remote.subscribe((value) => receivedRemote.push(value as StudioLiveEnvelope));
  await local.connect();
  await remote.connect();
  localPrimary.emit(
    envelope({
      sender: REMOTE,
      kind: "presence:heartbeat",
      payload: { visibility: "active", pageId: "page-1", tool: "pen" },
    }),
  );
  await flush();
  remotePrimary.emit(
    envelope({
      sender: LOCAL,
      kind: "presence:heartbeat",
      payload: { visibility: "active", pageId: "page-1", tool: "pen" },
      sequence: 2,
    }),
  );
  await flush();
  return { hub, localPrimary, remotePrimary, local, remote, receivedRemote };
}

async function connectedThreePeerMesh(): Promise<{
  hub: MemoryRtcHub;
  localPrimary: FakePrimaryTransport;
  local: StudioLiveTransport;
  receivedRemote: StudioLiveEnvelope[];
  receivedThird: StudioLiveEnvelope[];
}> {
  const hub = new MemoryRtcHub();
  const bus = new SignalingBus();
  const localPrimary = bus.create(LOCAL);
  const remotePrimary = bus.create(REMOTE);
  const thirdPrimary = bus.create(THIRD);
  const wrap = (primary: FakePrimaryTransport, participant: StudioLiveParticipant) =>
    applyStudioLiveP2pOverlay(() => primary, {
      createPeerConnection: () => hub.create(),
      now: () => NOW,
    })(contextFor(participant));
  const local = wrap(localPrimary, LOCAL);
  const remote = wrap(remotePrimary, REMOTE);
  const third = wrap(thirdPrimary, THIRD);
  const receivedRemote: StudioLiveEnvelope[] = [];
  const receivedThird: StudioLiveEnvelope[] = [];
  remote.subscribe((value) => receivedRemote.push(value as StudioLiveEnvelope));
  third.subscribe((value) => receivedThird.push(value as StudioLiveEnvelope));
  await local.connect();
  await remote.connect();
  await third.connect();

  const presence = (
    sender: StudioLiveParticipant,
    sequence: number,
  ) => envelope({
    sender,
    kind: "presence:heartbeat",
    payload: { visibility: "active", pageId: "page-1", tool: "pen" },
    sequence,
  });
  localPrimary.emit(presence(REMOTE, 1));
  localPrimary.emit(presence(THIRD, 1));
  remotePrimary.emit(presence(LOCAL, 2));
  remotePrimary.emit(presence(THIRD, 2));
  thirdPrimary.emit(presence(LOCAL, 3));
  thirdPrimary.emit(presence(REMOTE, 3));
  await flush();
  await flush();
  return { hub, localPrimary, local, receivedRemote, receivedThird };
}

describe("Studio live P2P overlay", () => {
  it("동일 참가자라도 재접속 주소·작품·퇴장 상태에 따라 이전 연결의 제안을 재사용하지 않는다", async () => {
    vi.useFakeTimers({ now: NOW });
    const bus = new SignalingBus(), hub = new MemoryRtcHub();
    let address = "00000000-0000-4000-8000-000000000000";
    const primary = Object.assign(bus.create(LOCAL), { transportSessionId: () => address });
    const local = applyStudioLiveP2pOverlay(() => primary, { createPeerConnection: () => hub.create(), now: Date.now })(contextFor(LOCAL));
    const hello = envelope({ sender: REMOTE, kind: "presence:heartbeat", payload: { visibility: "active", pageId: "p", tool: "pen" } });
    const offers = () => primary.sent.filter(message => message.kind === "webrtc:description");
    try {
      await local.connect();
      primary.emit({ ...hello, workId: "another-work" });
      await flush();
      expect(offers()).toHaveLength(0);
      primary.emit(hello);
      await flush();
      expect(offers()).toHaveLength(1);
      address = LOCAL.sessionId;
      await vi.advanceTimersByTimeAsync(4000);
      expect(offers()).toHaveLength(1);
      primary.emit(hello);
      await flush();
      expect(offers()).toHaveLength(2);
      expect(offers()[0]!.payload).not.toEqual(offers()[1]!.payload);
      primary.emit(envelope({ sender: REMOTE, kind: "presence:leave", payload: {}, sequence: 3 }));
      await vi.advanceTimersByTimeAsync(60000);
      expect(offers()).toHaveLength(2);
    } finally {
      local.close();
      vi.useRealTimers();
    }
  });

  it("never derives lock authority from a connected peer mesh", async () => {
    const { local, remote, localPrimary } = await connectedMesh();
    expect(local.authoritativeLockCapability).toBeNull();
    expect(local.acousticCoreBinding).toBeNull();
    localPrimary.acousticCoreBinding = { connectionId: "core-socket", clientInstanceId: LOCAL.sessionId };
    expect(local.acousticCoreBinding).toEqual(localPrimary.acousticCoreBinding);
    localPrimary.authoritativeLockCapability = "fenced-v2";
    expect(local.authoritativeLockCapability).toBe("fenced-v2");
    localPrimary.ready = false;
    expect(local.acousticCoreBinding).toBeNull();
    expect(local.authoritativeLockCapability).toBeNull();
    localPrimary.ready = true; localPrimary.authoritativeLockCapability = null;
    expect(local.authoritativeLockCapability).toBeNull();
    local.close(); remote.close();
    expect(local.acousticCoreBinding).toBeNull();
  });

  it("leaves local BroadcastChannel transports unwrapped", () => {
    const localTransport: StudioLiveTransport = {
      mode: "local",
      ready: true,
      connect: () => Promise.resolve(),
      send: () => false,
      subscribe: () => () => undefined,
      close: () => undefined,
    };
    const transport = applyStudioLiveP2pOverlay(() => localTransport)(contextFor(LOCAL));
    expect(transport).toBe(localTransport);
  });

  it("does not wrap a server transport when WebRTC is unavailable", () => {
    const primary: StudioLiveTransport = {
      mode: "server",
      ready: true,
      connect: () => Promise.resolve(),
      send: () => false,
      subscribe: () => () => undefined,
      close: () => undefined,
    };
    const transport = applyStudioLiveP2pOverlay(() => primary)(contextFor(LOCAL));
    expect(transport).toBe(primary);
  });

  it("classifies only ephemeral collaboration traffic as P2P-eligible", () => {
    expect(isStudioLiveP2pEphemeralKind("cursor:update")).toBe(true);
    expect(isStudioLiveP2pEphemeralKind("presence:heartbeat")).toBe(true);
    expect(isStudioLiveP2pEphemeralKind("chat:message")).toBe(true);
    expect(isStudioLiveP2pEphemeralKind("preview:gesture")).toBe(true);
    expect(isStudioLiveP2pEphemeralKind("presence:hello")).toBe(false);
    expect(isStudioLiveP2pEphemeralKind("lock:claim")).toBe(false);
    expect(isStudioLiveP2pMeshShareId(STUDIO_LIVE_P2P_MESH_SHARE_ID)).toBe(true);
    expect(isStudioLiveP2pMeshShareId("share-1")).toBe(false);
  });

  it("routes cooperative lock claims over the mesh without inventing server authority", async () => {
    const { localPrimary, local, remote, receivedRemote } = await connectedMesh({
      cooperativeLocks: true,
    });
    const claim = envelope({
      sender: LOCAL,
      kind: "lock:claim",
      payload: {
        resource: "element:page-1:existing",
        claimId: "cooperative-claim-1",
        leaseUntil: NOW + 15_000,
      },
      sequence: 42,
    });
    const release = envelope({
      sender: LOCAL,
      kind: "lock:release",
      payload: {
        resource: "element:page-1:existing",
        claimId: "cooperative-claim-1",
      },
      sequence: 43,
    });

    expect(local.canvasLockPolicy).toBe("cooperative");
    expect(local.authoritativeLockCapability).toBeNull();
    expect(local.send(claim)).toBe(true);
    expect(local.send(release)).toBe(true);
    expect(localPrimary.sent.some((item) => item.kind === "lock:claim")).toBe(false);
    expect(localPrimary.sent.some((item) => item.kind === "lock:release")).toBe(false);
    expect(receivedRemote).toContainEqual(claim);
    expect(receivedRemote).toContainEqual(release);
    local.close();
    remote.close();
  });

  it("delivers saved-work chat with authenticated socket and distinct open mesh identities", async () => {
    const localAddress = { ...LOCAL, sessionId: "socket-alpha" };
    const remoteAddress = { ...REMOTE, sessionId: "socket-zeta" };
    const exposedSessions = new Map([[localAddress.sessionId, LOCAL.sessionId], [remoteAddress.sessionId, REMOTE.sessionId]]);
    // Socket.IO exposes connection IDs on received participants and rewrites a relay's target
    // to the receiving tab's client-instance ID. DataChannel payloads are not rewritten.
    class SocketAddressBus extends SignalingBus {
      override deliver(fromSessionId: string, message: StudioLiveEnvelope): void {
        const sender = { ...message.sender, sessionId: fromSessionId };
        if (message.targetSessionId) {
          const targetSessionId = exposedSessions.get(message.targetSessionId);
          if (targetSessionId) this.primaries.get(message.targetSessionId)?.emit({ ...message, targetSessionId, sender });
          return;
        }
        for (const [sessionId, primary] of this.primaries) {
          if (sessionId !== fromSessionId) primary.emit({ ...message, sender });
        }
      }
    }
    const bus = new SocketAddressBus();
    const localPrimary = Object.assign(bus.create(localAddress), {
      transportSessionId: (sessionId: string) => sessionId === LOCAL.sessionId ? localAddress.sessionId : sessionId,
    });
    const remotePrimary = Object.assign(bus.create(remoteAddress), {
      transportSessionId: (sessionId: string) => sessionId === REMOTE.sessionId ? remoteAddress.sessionId : sessionId,
    });
    const rtc = new MemoryRtcHub();
    const local = applyStudioLiveP2pOverlay(() => localPrimary, { createPeerConnection: () => rtc.create(), now: () => NOW })(contextFor(LOCAL));
    const remote = applyStudioLiveP2pOverlay(() => remotePrimary, { createPeerConnection: () => rtc.create(), now: () => NOW })(contextFor(REMOTE));
    const received: StudioLiveEnvelope[] = [];
    remote.subscribe((message) => received.push(message as StudioLiveEnvelope));
    try {
      await local.connect();
      await remote.connect();
      const presence = { visibility: "active", pageId: "page-1", tool: "pen" } as const;
      localPrimary.emit(envelope({ sender: remoteAddress, kind: "presence:heartbeat", payload: presence }));
      remotePrimary.emit(envelope({ sender: localAddress, kind: "presence:heartbeat", payload: presence }));
      await flush();
      rtc.setReliable();
      expect(local.direct?.getPeers()).toEqual([remoteAddress]);
      expect(remote.direct?.getPeers()).toEqual([localAddress]);

      const chat = envelope({ sender: LOCAL, kind: "chat:message", payload: { messageId: "team-chat-regression", text: "팀 채팅" }, sequence: 2 });
      expect(local.send(chat)).toBe(true);
      await flush();
      expect(received.filter((message) => message.kind === "chat:message")).toEqual([
        { ...chat, sender: localAddress },
      ]);
      expect(localPrimary.sent).toContainEqual(chat);
    } finally {
      local.close();
      remote.close();
    }
  });

  it("keeps mesh-only jam chat on its working peer link", async () => {
    const { hub, localPrimary, local, remote, receivedRemote } = await connectedMesh({ crdtFanout: "mesh" });
    try {
      hub.setReliable();
      expect(local.direct?.getPeers()).toEqual([REMOTE]);
      const chat = envelope({ sender: LOCAL, kind: "chat:message", payload: { messageId: "jam-chat", text: "잼 채팅" }, sequence: 2 });
      expect(local.send(chat)).toBe(true);
      expect(receivedRemote).toContainEqual(chat);
      expect(localPrimary.sent).not.toContainEqual(chat);
    } finally {
      local.close();
      remote.close();
    }
  });

  it("moves cursors and gesture previews onto the data channel", async () => {
    const { localPrimary, local, receivedRemote } = await connectedMesh();
    const cursor = envelope({
      sender: LOCAL,
      kind: "cursor:update",
      payload: { x: 0.2, y: 0.8, pageId: "page-1", tool: "g-pen" },
      sequence: 40,
    });

    expect(local.send(cursor)).toBe(true);
    const preview = envelope({
      sender: LOCAL,
      kind: "preview:gesture",
      payload: gesturePreview(),
      sequence: 41,
    });
    expect(local.send(preview)).toBe(true);
    expect(localPrimary.sent.some((item) => item.kind === "cursor:update")).toBe(false);
    expect(localPrimary.sent.some((item) => item.kind === "preview:gesture")).toBe(false);
    expect(localPrimary.sent.some((item) => item.kind === "webrtc:description")).toBe(true);
    expect(
      receivedRemote.some(
        (item) => item.kind === "cursor:update" && item.payload && "x" in item.payload,
      ),
    ).toBe(true);
    expect(
      receivedRemote.some(
        (item) => item.kind === "preview:gesture"
          && "gestureId" in item.payload
          && item.payload.gestureId === "gesture-p2p-1",
      ),
    ).toBe(true);
    expect(
      receivedRemote.some(
        (item) =>
          item.kind === "webrtc:description" &&
          isStudioLiveP2pMeshShareId(
            (item.payload as { shareId?: string }).shareId ?? "",
          ),
      ),
    ).toBe(false);
  });

  it("uses the signaling participant instead of spoofable data-channel profile fields", async () => {
    const { local, remote } = await connectedMesh();
    const receivedLocal: StudioLiveEnvelope[] = [];
    local.subscribe((value) => receivedLocal.push(value as StudioLiveEnvelope));
    const spoofed = envelope({
      sender: { ...REMOTE, displayName: "위조된 소유자", role: "owner" },
      kind: "preview:gesture",
      payload: gesturePreview("gesture-canonical-sender"),
      sequence: 41,
    });

    expect(remote.send(spoofed)).toBe(true);
    expect(receivedLocal.at(-1)).toEqual({
      ...spoofed,
      sender: REMOTE,
    });
  });

  it("preflights preview byte, buffer, and SCTP limits before mesh fanout", async () => {
    const { hub, localPrimary, local, receivedRemote } = await connectedMesh();
    const atBoundary = envelope({
      sender: LOCAL,
      kind: "preview:gesture",
      payload: gesturePreview("gesture-boundary"),
      sequence: 41,
    });
    const boundaryBytes = studioLiveEnvelopeByteLength(atBoundary)!;
    hub.setMaxMessageSize(boundaryBytes);
    hub.setBufferedAmount(STUDIO_LIVE_P2P_PREVIEW_MAX_BUFFERED_BYTES - boundaryBytes);

    expect(local.send(atBoundary)).toBe(true);
    expect(localPrimary.sent).not.toContainEqual(atBoundary);

    const overSctp = envelope({
      sender: LOCAL,
      kind: "preview:gesture",
      payload: gesturePreview("gesture-over-sctp"),
      sequence: 42,
    });
    hub.setBufferedAmount(0);
    hub.setMaxMessageSize(studioLiveEnvelopeByteLength(overSctp)! - 1);
    expect(local.send(overSctp)).toBe(true);
    expect(localPrimary.sent).toContainEqual(overSctp);

    const unlimitedSctp = envelope({
      sender: LOCAL,
      kind: "preview:gesture",
      payload: gesturePreview("gesture-unlimited-sctp"),
      sequence: 43,
    });
    hub.setMaxMessageSize(Number.POSITIVE_INFINITY);
    expect(local.send(unlimitedSctp)).toBe(true);
    expect(localPrimary.sent).not.toContainEqual(unlimitedSctp);

    const overBuffer = envelope({
      sender: LOCAL,
      kind: "preview:gesture",
      payload: gesturePreview("gesture-over-buffer"),
      sequence: 44,
    });
    const overBufferBytes = studioLiveEnvelopeByteLength(overBuffer)!;
    hub.setMaxMessageSize(0);
    hub.setBufferedAmount(
      STUDIO_LIVE_P2P_PREVIEW_MAX_BUFFERED_BYTES - overBufferBytes + 1,
    );
    expect(local.send(overBuffer)).toBe(true);
    expect(localPrimary.sent).toContainEqual(overBuffer);
    expect(
      receivedRemote.filter((item) => item.kind === "preview:gesture"),
    ).toEqual(expect.arrayContaining([atBoundary, overSctp, unlimitedSctp, overBuffer]));
  });

  it("rejects a preview above the protocol envelope cap without attempting primary", async () => {
    const { localPrimary, local } = await connectedMesh();
    const valid = envelope({
      sender: LOCAL,
      kind: "preview:gesture",
      payload: gesturePreview("gesture-invalid-oversize"),
      sequence: 45,
    });
    const oversized = {
      ...valid,
      payload: {
        ...valid.payload,
        extension: "x".repeat(STUDIO_LIVE_GESTURE_PREVIEW_ENVELOPE_MAX_BYTES),
      },
    } as unknown as StudioLiveEnvelope;
    expect(studioLiveEnvelopeByteLength(oversized)).toBeGreaterThan(
      STUDIO_LIVE_GESTURE_PREVIEW_ENVELOPE_MAX_BYTES,
    );
    const primarySendCount = localPrimary.sent.length;

    expect(local.send(oversized)).toBe(false);
    expect(localPrimary.sent).toHaveLength(primarySendCount);
  });

  it("falls back to the server while the mesh is incomplete", async () => {
    const bus = new SignalingBus();
    const primary = bus.create(LOCAL);
    const transport = applyStudioLiveP2pOverlay(() => primary, {
      createPeerConnection: () => {
        throw new Error("rtc disabled");
      },
      now: () => NOW,
    })(contextFor(LOCAL));
    await transport.connect();
    primary.emit(
      envelope({
        sender: REMOTE,
        kind: "presence:heartbeat",
        payload: { visibility: "active", pageId: null, tool: null },
      }),
    );
    const cursor = envelope({
      sender: LOCAL,
      kind: "cursor:update",
      payload: { x: 0.1, y: 0.2, pageId: null, tool: null },
      sequence: 3,
    });
    expect(transport.send(cursor)).toBe(true);
    expect(primary.sent).toContainEqual(cursor);
    const preview = envelope({
      sender: LOCAL,
      kind: "preview:gesture",
      payload: gesturePreview(),
      sequence: 4,
    });
    expect(transport.send(preview)).toBe(true);
    expect(primary.sent).toContainEqual(preview);
  });

  it("fails closed when an incomplete mesh has no authoritative preview primary", async () => {
    const bus = new SignalingBus();
    const primary = bus.create(LOCAL, "mesh");
    const transport = applyStudioLiveP2pOverlay(() => primary, {
      createPeerConnection: () => {
        throw new Error("rtc disabled");
      },
      now: () => NOW,
    })(contextFor(LOCAL));
    await transport.connect();
    primary.emit(envelope({
      sender: REMOTE,
      kind: "presence:heartbeat",
      payload: { visibility: "active", pageId: "page-1", tool: "pen" },
    }));
    const preview = envelope({
      sender: LOCAL,
      kind: "preview:gesture",
      payload: gesturePreview("gesture-no-primary"),
      sequence: 4,
    });

    expect(transport.send(preview)).toBe(false);
    expect(primary.sent).not.toContainEqual(preview);
  });

  it("uses only primary when one observed peer is missing from an otherwise open mesh", async () => {
    const { localPrimary, local, receivedRemote } = await connectedMesh();
    localPrimary.emit(envelope({
      sender: THIRD,
      kind: "presence:heartbeat",
      payload: { visibility: "active", pageId: "page-1", tool: "pen" },
      sequence: 3,
    }));
    await flush();
    const preview = envelope({
      sender: LOCAL,
      kind: "preview:gesture",
      payload: gesturePreview(),
      sequence: 42,
    });

    expect(local.send(preview)).toBe(true);
    expect(localPrimary.sent).toContainEqual(preview);
    expect(
      receivedRemote.filter((item) => item.kind === "preview:gesture"),
    ).toEqual([preview]);
  });

  it("falls back authoritatively when a channel closes after multi-peer preflight", async () => {
    const {
      hub,
      localPrimary,
      local,
      receivedRemote,
      receivedThird,
    } = await connectedThreePeerMesh();
    hub.failOnNthSend(2);
    const preview = envelope({
      sender: LOCAL,
      kind: "preview:gesture",
      payload: gesturePreview("gesture-send-race"),
      sequence: 46,
    });

    expect(local.send(preview)).toBe(true);
    expect(hub.didSimulateSendFailure).toBe(true);
    expect(localPrimary.sent).toContainEqual(preview);
    expect(receivedRemote.some((item) => item.kind === "preview:gesture")).toBe(true);
    expect(receivedThird.some((item) => item.kind === "preview:gesture")).toBe(true);
  });

  it("carries jam CRDT updates on the mesh when the primary has no Socket.IO authority", async () => {
    const hub = new MemoryRtcHub();
    const bus = new SignalingBus();
    const stripCrdt = (primary: FakePrimaryTransport): StudioLiveTransport => ({
      mode: primary.mode,
      crdtFanout: "none",
      get ready() {
        return primary.ready;
      },
      connect: () => primary.connect(),
      send: (envelope) => primary.send(envelope),
      subscribe: (listener) => primary.subscribe(listener),
      subscribeControl: (listener) => primary.subscribeControl(listener),
      close: () => primary.close(),
    });
    const localPrimary = bus.create(LOCAL);
    const remotePrimary = bus.create(REMOTE);
    const local = applyStudioLiveP2pOverlay(() => stripCrdt(localPrimary), {
      createPeerConnection: () => hub.create(),
      now: () => NOW,
    })(contextFor(LOCAL));
    const remote = applyStudioLiveP2pOverlay(() => stripCrdt(remotePrimary), {
      createPeerConnection: () => hub.create(),
      now: () => NOW,
    })(contextFor(REMOTE));
    const received: StudioCrdtTransportMessage[] = [];
    remote.subscribeCrdt?.((message) => received.push(message));
    await local.connect();
    await remote.connect();
    localPrimary.emit(
      envelope({
        sender: REMOTE,
        kind: "presence:heartbeat",
        payload: { visibility: "active", pageId: "page-1", tool: "pen" },
      }),
    );
    remotePrimary.emit(
      envelope({
        sender: LOCAL,
        kind: "presence:heartbeat",
        payload: { visibility: "active", pageId: "page-1", tool: "pen" },
        sequence: 2,
      }),
    );
    await flush();
    const ack = await local.publishCrdtUpdate?.({
      protocolVersion: STUDIO_CRDT_PROTOCOL_VERSION,
      workId: "work-p2p",
      updateId: "00000000-0000-4000-8000-000000000042",
      clientSequence: 1,
      update: "AAAA",
    });
    expect(ack?.duplicate).toBe(false);
    expect(localPrimary.publishCrdtUpdate).not.toHaveBeenCalled();
    expect(received.some((message) =>
      message.type === "update" && message.update.updateId === "00000000-0000-4000-8000-000000000042"
    )).toBe(true);
  });

  it("keeps lock claims on the server and still publishes CRDT on the primary when the mesh is up", async () => {
    const { localPrimary, local } = await connectedMesh();
    await local.acquireLock?.({
      resource: "page:1",
      requestId: "00000000-0000-4000-8000-000000000031",
      leaseMs: 1_000,
    });
    await local.publishCrdtUpdate?.({
      protocolVersion: STUDIO_CRDT_PROTOCOL_VERSION,
      workId: "work-p2p",
      updateId: "00000000-0000-4000-8000-000000000032",
      clientSequence: 1,
      update: "AAAA",
    });
    expect(localPrimary.acquireLock).toHaveBeenCalledOnce();
    expect(localPrimary.publishCrdtUpdate).toHaveBeenCalledOnce();
  });

  it("keeps same-origin jam CRDT on BroadcastChannel even after a P2P channel opens", async () => {
    const workId = `work-p2p-bc-${crypto.randomUUID()}`;
    const factory = applyStudioLiveP2pOverlay(
      createStudioLiveSignalingServerTransportFactory,
      {
        createPeerConnection: () => {
          throw new Error("rtc unused");
        },
        now: () => NOW,
      },
    );
    const local = factory({ workId, roomName: workId, participant: LOCAL });
    const remote = factory({ workId, roomName: workId, participant: REMOTE });
    const received: string[] = [];
    remote.subscribeCrdt?.((message) => {
      if (message.type === "update") received.push(message.update.updateId);
    });
    await local.connect();
    await remote.connect();
    const updateId = "00000000-0000-4000-8000-000000000036";
    await local.publishCrdtUpdate?.({
      protocolVersion: STUDIO_CRDT_PROTOCOL_VERSION,
      workId,
      updateId,
      clientSequence: 1,
      update: "AAAA",
    });
    await vi.waitFor(() => expect(received).toContain(updateId));
    local.close();
    remote.close();
  });

  it("still delivers same-origin CRDT on BroadcastChannel after the mesh claims an open channel", async () => {
    const workId = `work-p2p-bc-open-${crypto.randomUUID()}`;
    const hub = new MemoryRtcHub();
    const factory = applyStudioLiveP2pOverlay(
      createStudioLiveSignalingServerTransportFactory,
      {
        createPeerConnection: () => hub.create(),
        now: () => NOW,
      },
    );
    const context = (participant: StudioLiveParticipant): StudioLiveTransportContext => ({
      workId,
      roomName: workId,
      participant,
    });
    const local = factory(context(LOCAL));
    const remote = factory(context(REMOTE));
    const received: string[] = [];
    remote.subscribeCrdt?.((message) => {
      if (message.type === "update") received.push(message.update.updateId);
    });
    await local.connect();
    await remote.connect();
    local.send(envelope({
      sender: LOCAL,
      kind: "presence:heartbeat",
      payload: { visibility: "active", pageId: "page-1", tool: "pen" },
    }));
    remote.send(envelope({
      sender: REMOTE,
      kind: "presence:heartbeat",
      payload: { visibility: "active", pageId: "page-1", tool: "pen" },
      sequence: 2,
    }));
    await flush();
    const updateId = "00000000-0000-4000-8000-000000000037";
    await local.publishCrdtUpdate?.({
      protocolVersion: STUDIO_CRDT_PROTOCOL_VERSION,
      workId,
      updateId,
      clientSequence: 1,
      update: "AAAA",
    });
    await vi.waitFor(() => expect(received).toContain(updateId));
    local.close();
    remote.close();
  });

  it("falls back to the server CRDT host when no peer data channel is open", async () => {
    const bus = new SignalingBus();
    const hub = new MemoryRtcHub();
    const primary = bus.create(LOCAL);
    const transport = applyStudioLiveP2pOverlay(() => primary, {
      createPeerConnection: () => hub.create(),
      now: () => NOW,
    })(contextFor(LOCAL));
    await transport.connect();
    await transport.publishCrdtUpdate?.({
      protocolVersion: STUDIO_CRDT_PROTOCOL_VERSION,
      workId: "work-p2p",
      updateId: "00000000-0000-4000-8000-000000000034",
      clientSequence: 1,
      update: "AAAA",
    });
    expect(primary.publishCrdtUpdate).toHaveBeenCalledOnce();
  });

  it("still uses the server for lock claims after the mesh is up", async () => {
    const { localPrimary, local } = await connectedMesh();
    const claim = envelope({
      sender: LOCAL,
      kind: "lock:claim",
      payload: {
        resource: "page:1",
        claimId: "claim-1",
        leaseUntil: NOW + 10_000,
      },
      sequence: 90,
    });
    expect(local.send(claim)).toBe(true);
    expect(localPrimary.sent.some((item) => item.kind === "lock:claim")).toBe(true);
  });
});

function inkPayload(count: number, base = 0): ArrayBuffer {
  return encodeStudioLiveInkSamples(
    Array.from({ length: count }, (_, index) => ({
      x: base + index,
      y: base + index * 2,
      pressure: 0.5,
    })),
  );
}

function inkBeginWire(
  sender: StudioLiveParticipant,
  strokeId = "stroke-1",
): StudioLiveInkWireMessage {
  return createStudioLiveInkWireMessage({
    workId: "work-p2p",
    senderSessionId: sender.sessionId,
    sentAt: NOW,
    message: {
      kind: "ink:begin",
      protocolVersion: STUDIO_LIVE_INK_PROTOCOL_VERSION,
      strokeId,
      pageId: "page-1",
      layerId: "layer-1",
      coordinateSpaceId: "space-1",
      coordinateSpaceRevision: 0,
      provider: {
        providerId: "vello-hybrid",
        providerVersion: "1.4.0",
        buildHash: "9f2c11ab",
      },
      brushPresetId: "brush-gpen",
      brushContractHash: "c0ffee42",
      seed: 7,
      mode: "pen",
      blendMode: "normal",
      color: "#112233",
      width: 8,
      opacity: 1,
      sampleSchema: STUDIO_LIVE_INK_SAMPLE_SCHEMA,
      startedAt: NOW,
    },
  });
}

function inkChunkWire(
  sender: StudioLiveParticipant,
  strokeId: string,
  chunkSequence: number,
  firstSampleIndex: number,
  sampleCount = 2,
): StudioLiveInkWireMessage {
  return createStudioLiveInkWireMessage({
    workId: "work-p2p",
    senderSessionId: sender.sessionId,
    sentAt: NOW,
    message: {
      kind: "ink:chunk",
      strokeId,
      chunkSequence,
      firstSampleIndex,
      sampleCount,
      payload: inkPayload(sampleCount, firstSampleIndex),
    },
  });
}

function inkPredictionWire(
  sender: StudioLiveParticipant,
  strokeId: string,
  predictionSequence: number,
): StudioLiveInkWireMessage {
  return createStudioLiveInkWireMessage({
    workId: "work-p2p",
    senderSessionId: sender.sessionId,
    sentAt: NOW,
    message: {
      kind: "ink:prediction",
      strokeId,
      predictionSequence,
      replacesFromSampleIndex: 0,
      expiresAt: NOW + 500,
      sampleCount: 2,
      payload: inkPayload(2),
    },
  });
}

function inkEndWire(
  sender: StudioLiveParticipant,
  strokeId: string,
  lastChunkSequence: number,
  totalActualSamples: number,
): StudioLiveInkWireMessage {
  return createStudioLiveInkWireMessage({
    workId: "work-p2p",
    senderSessionId: sender.sessionId,
    sentAt: NOW,
    message: {
      kind: "ink:end",
      strokeId,
      lastChunkSequence,
      totalActualSamples,
      sampleHash: hashStudioLiveInkPayloads([inkPayload(totalActualSamples)]),
      crdtStrokeId: `crdt-${strokeId}`,
    },
  });
}

function collectInk(transport: StudioLiveTransport): unknown[] {
  const received: unknown[] = [];
  transport.subscribeInk?.((value) => received.push(value));
  return received;
}

function inkKind(value: unknown): unknown {
  return ((value as { message?: { kind?: unknown } }).message ?? {}).kind;
}

describe("Studio live P2P overlay binary ink lane (V18)", () => {
  it("advertises exactly the primary's negotiated lanes and fails closed without them", async () => {
    const { localPrimary, local } = await connectedMesh();
    expect(local.binaryLaneCapabilities).toContain(STUDIO_LIVE_INK_CAPABILITY);

    localPrimary.binaryLaneCapabilities = [];
    expect(local.binaryLaneCapabilities).toEqual([]);
    expect(local.sendInk?.(inkChunkWire(LOCAL, "stroke-closed", 1, 0))).toBe(false);
    expect(localPrimary.sentInk).toEqual([]);
  });

  it("keeps every actual frame on the reliable primary lane even with an open mesh", async () => {
    const { localPrimary, local, remote } = await connectedMesh();
    const receivedInk = collectInk(remote);
    const begin = inkBeginWire(LOCAL);
    const chunk = inkChunkWire(LOCAL, "stroke-1", 1, 0);
    const end = inkEndWire(LOCAL, "stroke-1", 1, 2);

    expect(local.sendInk?.(begin)).toBe(true);
    expect(local.sendInk?.(chunk)).toBe(true);
    expect(local.sendInk?.(end)).toBe(true);

    // The reliable authority path carried all three actual frames…
    expect(localPrimary.sentInk).toEqual([begin, chunk, end]);
    // …and the remote saw each exactly once (no lossy mesh duplication of actuals).
    expect(receivedInk).toEqual([begin, chunk, end]);
  });

  it("hops droppable predictions over the mesh to peers that announced ink-v2", async () => {
    const { localPrimary, local, remote } = await connectedMesh();
    const receivedInk = collectInk(remote);
    const begin = inkBeginWire(LOCAL);
    const prediction = inkPredictionWire(LOCAL, "stroke-1", 1);

    expect(local.sendInk?.(begin)).toBe(true);
    expect(local.sendInk?.(prediction)).toBe(true);

    // The prediction never touched the primary relay.
    expect(localPrimary.sentInk.map((wire) => wire.message.kind)).toEqual(["ink:begin"]);
    expect(receivedInk.map(inkKind)).toEqual(["ink:begin", "ink:prediction"]);
    const meshPrediction = receivedInk[1] as {
      senderSessionId: string;
      message: { payload: ArrayBuffer };
    };
    expect(meshPrediction.senderSessionId).toBe(LOCAL.sessionId);
    // The binary sample block round-trips byte-exact through the {header JSON, payload} frame.
    expect([...new Uint8Array(meshPrediction.message.payload)]).toEqual([
      ...new Uint8Array((prediction.message as { payload: ArrayBuffer }).payload),
    ]);
  });

  it("falls back predictions to the reliable lane when a peer never announced ink-v2", async () => {
    const { localPrimary, local } = await connectedMesh({ remoteBinaryLanes: [] });
    const begin = inkBeginWire(LOCAL);
    const prediction = inkPredictionWire(LOCAL, "stroke-1", 1);

    expect(local.sendInk?.(begin)).toBe(true);
    expect(local.sendInk?.(prediction)).toBe(true);
    expect(localPrimary.sentInk.map((wire) => wire.message.kind)).toEqual([
      "ink:begin",
      "ink:prediction",
    ]);
  });

  it("drops mesh frames that spoof another session's identity", async () => {
    const { local, remote, remotePrimary } = await connectedMesh();
    const receivedInk = collectInk(local);
    const spoofed = inkPredictionWire(THIRD, "stroke-spoof", 1);

    // The frame rides the mesh (remote knows local's lanes), so the per-link identity gate runs.
    expect(remote.sendInk?.(spoofed)).toBe(true);
    expect(remotePrimary.sentInk).toEqual([]);
    expect(receivedInk).toEqual([]);
  });

  it("enforces the per-peer inbound packet budget on the mesh lane", async () => {
    const { local, remote } = await connectedMesh();
    const receivedInk = collectInk(local);

    for (
      let sequence = 1;
      sequence <= STUDIO_LIVE_P2P_INK_INBOUND_MAX_PACKETS + 20;
      sequence += 1
    ) {
      expect(remote.sendInk?.(inkPredictionWire(REMOTE, "stroke-budget", sequence))).toBe(true);
    }
    expect(receivedInk).toHaveLength(STUDIO_LIVE_P2P_INK_INBOUND_MAX_PACKETS);
  });
});

describe("strict direct huddle lane", () => {
  it("binds sender identity and never emits message bodies to the primary", async () => {
    const { hub, local, remote, localPrimary } = await connectedMesh(); hub.setReliable();
    const received = vi.fn(); remote.direct!.subscribe(received);
    const before = localPrimary.sent.length;
    expect(local.direct!.getPeers()).toEqual([REMOTE]);
    expect(local.direct!.send(REMOTE.sessionId, "private P2P message")).toBe(true);
    expect(received).toHaveBeenCalledWith(LOCAL, "private P2P message");
    expect(localPrimary.sent).toHaveLength(before);
    local.close(); remote.close();
  });
  it("fails closed on backpressure and on a data channel send exception", async () => {
    const { hub, local, remote, localPrimary } = await connectedMesh(); hub.setReliable();
    const before = localPrimary.sent.length;
    hub.setBufferedAmount(256 * 1024);
    expect(local.direct!.send(REMOTE.sessionId, "never relay")).toBe(false);
    hub.setBufferedAmount(0); hub.failOnNthSend(1);
    expect(local.direct!.send(REMOTE.sessionId, "never relay either")).toBe(false);
    expect(localPrimary.sent).toHaveLength(before);
    local.close(); remote.close();
  });
  it("requires a reliable admitted channel and stops when admission disconnects", async () => {
    const { hub, local, remote, localPrimary } = await connectedMesh();
    expect(local.direct!.getPeers()).toEqual([]);
    expect(local.direct!.send(REMOTE.sessionId, "unreliable")).toBe(false);
    hub.setReliable(); expect(local.direct!.getPeers()).toHaveLength(1);
    localPrimary.ready = false;
    expect(local.direct!.getPeers()).toEqual([]);
    expect(local.direct!.send(REMOTE.sessionId, "disconnected")).toBe(false);
    local.close(); remote.close();
  });
  it("removes downgraded viewers and unknown recipients from direct delivery", async () => {
    const { hub, local, remote, localPrimary } = await connectedMesh(); hub.setReliable();
    expect(local.direct!.send("unknown", "private")).toBe(false);
    localPrimary.emit(envelope({ sender: { ...REMOTE, role: "viewer" }, kind: "presence:heartbeat",
      payload: { visibility: "active", pageId: "page-1" }, sequence: 99 }));
    expect(local.direct!.getPeers()).toEqual([]);
    expect(local.direct!.send(REMOTE.sessionId, "denied")).toBe(false);
    local.close(); remote.close();
  });
});

describe("direct lane socket relay fallback (STUN-only ICE)", () => {
  async function unlinkedPair(): Promise<{
    localPrimary: FakePrimaryTransport;
    remotePrimary: FakePrimaryTransport;
    local: StudioLiveTransport;
    remote: StudioLiveTransport;
    localConnections: MemoryPeerConnection[];
    remoteConnections: MemoryPeerConnection[];
    receivedRemote: StudioLiveEnvelope[];
  }> {
    const bus = new SignalingBus();
    const localPrimary = bus.create(LOCAL);
    const remotePrimary = bus.create(REMOTE);
    // Separate hubs per side: descriptions are exchanged over the bus but the
    // channels can never link, which is exactly the STUN-only failure shape.
    const localHub = new MemoryRtcHub();
    const remoteHub = new MemoryRtcHub();
    const localConnections: MemoryPeerConnection[] = [];
    const remoteConnections: MemoryPeerConnection[] = [];
    const local = applyStudioLiveP2pOverlay(() => localPrimary, {
      createPeerConnection: () => {
        const connection = localHub.create() as MemoryPeerConnection;
        localConnections.push(connection);
        return connection;
      },
      now: () => NOW,
    })(contextFor(LOCAL));
    const remote = applyStudioLiveP2pOverlay(() => remotePrimary, {
      createPeerConnection: () => {
        const connection = remoteHub.create() as MemoryPeerConnection;
        remoteConnections.push(connection);
        return connection;
      },
      now: () => NOW,
    })(contextFor(REMOTE));
    const receivedRemote: StudioLiveEnvelope[] = [];
    remote.subscribe((value) => receivedRemote.push(value as StudioLiveEnvelope));
    await local.connect();
    await remote.connect();
    localPrimary.emit(
      envelope({
        sender: REMOTE,
        kind: "presence:heartbeat",
        payload: { visibility: "active", pageId: "page-1", tool: "pen" },
      }),
    );
    await flush();
    remotePrimary.emit(
      envelope({
        sender: LOCAL,
        kind: "presence:heartbeat",
        payload: { visibility: "active", pageId: "page-1", tool: "pen" },
        sequence: 2,
      }),
    );
    await flush();
    return {
      localPrimary,
      remotePrimary,
      local,
      remote,
      localConnections,
      remoteConnections,
      receivedRemote,
    };
  }

  function failConnection(connection: MemoryPeerConnection): void {
    connection.connectionState = "failed";
    connection.onconnectionstatechange?.();
  }

  it("stays closed before ICE failure, then relays direct packets over the primary", async () => {
    const {
      localPrimary,
      local,
      remote,
      localConnections,
      remoteConnections,
      receivedRemote,
    } = await unlinkedPair();

    // The mesh never linked and has not failed yet: the lane is fail-closed.
    expect(localConnections).toHaveLength(1);
    expect(remoteConnections).toHaveLength(1);
    expect(local.direct!.getPeers()).toEqual([]);
    expect(local.direct!.send(REMOTE.sessionId, "too-early")).toBe(false);

    failConnection(localConnections[0]!);
    failConnection(remoteConnections[0]!);

    // Both sides now list each other through the relay lane.
    expect(local.direct!.getPeers()).toEqual([REMOTE]);
    expect(remote.direct!.getPeers()).toEqual([LOCAL]);

    const receivedByRemote = vi.fn();
    remote.direct!.subscribe(receivedByRemote);
    expect(local.direct!.send(REMOTE.sessionId, "space-state-1")).toBe(true);
    expect(receivedByRemote).toHaveBeenCalledWith(LOCAL, "space-state-1");

    // The packet crossed as a targeted direct:relay envelope on the primary,
    // and the room layer never saw it as a collaboration message.
    const relayEnvelopes = localPrimary.sent.filter(
      (value) => value.kind === "direct:relay",
    );
    expect(relayEnvelopes).toHaveLength(1);
    expect(relayEnvelopes[0]!.targetSessionId).toBe(REMOTE.sessionId);
    expect(receivedRemote.some((value) => value.kind === "direct:relay")).toBe(false);

    // The return direction works the same way.
    const receivedByLocal = vi.fn();
    local.direct!.subscribe(receivedByLocal);
    expect(remote.direct!.send(LOCAL.sessionId, "space-state-2")).toBe(true);
    expect(receivedByLocal).toHaveBeenCalledWith(REMOTE, "space-state-2");

    // A leave ends the relay eligibility as well.
    localPrimary.emit(
      envelope({
        sender: REMOTE,
        kind: "presence:leave",
        payload: {},
        sequence: 99,
      }),
    );
    expect(local.direct!.getPeers()).toEqual([]);
    expect(local.direct!.send(REMOTE.sessionId, "after-leave")).toBe(false);
    local.close();
    remote.close();
  });

  it("relays even when a peer connection cannot be created at all", async () => {
    const bus = new SignalingBus();
    const localPrimary = bus.create(LOCAL);
    const remotePrimary = bus.create(REMOTE);
    const remoteHub = new MemoryRtcHub();
    const remoteConnections: MemoryPeerConnection[] = [];
    const local = applyStudioLiveP2pOverlay(() => localPrimary, {
      createPeerConnection: () => {
        throw new Error("RTC unavailable");
      },
      now: () => NOW,
    })(contextFor(LOCAL));
    const remote = applyStudioLiveP2pOverlay(() => remotePrimary, {
      createPeerConnection: () => {
        const connection = remoteHub.create() as MemoryPeerConnection;
        remoteConnections.push(connection);
        return connection;
      },
      now: () => NOW,
    })(contextFor(REMOTE));
    await local.connect();
    await remote.connect();
    localPrimary.emit(
      envelope({
        sender: REMOTE,
        kind: "presence:heartbeat",
        payload: { visibility: "active", pageId: "page-1", tool: "pen" },
      }),
    );
    remotePrimary.emit(
      envelope({
        sender: LOCAL,
        kind: "presence:heartbeat",
        payload: { visibility: "active", pageId: "page-1", tool: "pen" },
        sequence: 2,
      }),
    );
    await flush();

    expect(local.direct!.getPeers()).toEqual([REMOTE]);
    const receivedByRemote = vi.fn();
    remote.direct!.subscribe(receivedByRemote);
    expect(local.direct!.send(REMOTE.sessionId, "no-rtc-packet")).toBe(true);
    expect(receivedByRemote).toHaveBeenCalledWith(LOCAL, "no-rtc-packet");

    // The remote side only joins the relay once its own mesh attempt fails.
    expect(remoteConnections).toHaveLength(1);
    failConnection(remoteConnections[0]!);
    expect(remote.direct!.getPeers()).toEqual([LOCAL]);
    local.close();
    remote.close();
  });

  it("never relays to a viewer peer even after ICE failure", async () => {
    const { localPrimary, local, remote, localConnections } = await unlinkedPair();
    failConnection(localConnections[0]!);
    localPrimary.emit(
      envelope({
        sender: { ...REMOTE, role: "viewer" },
        kind: "presence:heartbeat",
        payload: { visibility: "active", pageId: "page-1" },
        sequence: 42,
      }),
    );
    expect(local.direct!.getPeers()).toEqual([]);
    expect(local.direct!.send(REMOTE.sessionId, "denied")).toBe(false);
    local.close();
    remote.close();
  });

  it("escalates peers 9..50 to server-relay fanout instead of dropping them when P2P mesh slots fill", async () => {
    expect(STUDIO_LIVE_P2P_MAX_PEERS).toBe(8);
    expect(STUDIO_LIVE_SERVER_FANOUT_MAX_PEERS).toBe(50);
    const bus = new SignalingBus();
    const localPrimary = bus.create(LOCAL);
    const hub = new MemoryRtcHub();
    const local = applyStudioLiveP2pOverlay(() => localPrimary, {
      createPeerConnection: () => hub.create() as MemoryPeerConnection,
      now: () => NOW,
    })(contextFor(LOCAL));
    await local.connect();

    const meshPeers = Array.from({ length: STUDIO_LIVE_P2P_MAX_PEERS }, (_, index) => ({
      sessionId: `00000000-0000-4000-8000-00000000010${index}`,
      displayName: `아티스트${index + 1}`,
      role: "editor" as const,
    }));
    const ninth: StudioLiveParticipant = {
      sessionId: "00000000-0000-4000-8000-000000000201",
      displayName: "확장 아티스트9",
      role: "editor",
    };
    const ninthPrimary = bus.create(ninth);
    const ninthTransport = applyStudioLiveP2pOverlay(() => ninthPrimary, {
      createPeerConnection: () => {
        throw new Error("Server fanout fallback");
      },
      now: () => NOW,
    })(contextFor(ninth));
    await ninthTransport.connect();

    for (let i = 0; i < meshPeers.length; i += 1) {
      localPrimary.emit(
        envelope({
          sender: meshPeers[i]!,
          kind: "presence:heartbeat",
          payload: { visibility: "active", pageId: "page-1", tool: "pen" },
          sequence: i + 10,
        }),
      );
    }
    localPrimary.emit(
      envelope({
        sender: ninth,
        kind: "presence:heartbeat",
        payload: { visibility: "active", pageId: "page-1", tool: "pen" },
        sequence: 99,
      }),
    );
    ninthPrimary.emit(
      envelope({
        sender: LOCAL,
        kind: "presence:heartbeat",
        payload: { visibility: "active", pageId: "page-1", tool: "pen" },
        sequence: 100,
      }),
    );
    await flush();

    const receivedByNinth = vi.fn();
    ninthTransport.direct!.subscribe(receivedByNinth);
    expect(local.direct!.getPeers().some((peer) => peer.sessionId === ninth.sessionId)).toBe(true);
    expect(local.direct!.send(ninth.sessionId, "fanout-overflow-packet")).toBe(true);
    expect(receivedByNinth).toHaveBeenCalledWith(LOCAL, "fanout-overflow-packet");
    local.close();
    ninthTransport.close();
  });
});
