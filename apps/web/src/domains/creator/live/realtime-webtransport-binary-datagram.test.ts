import { afterEach, describe, expect, it, vi } from "vitest";

import {
  REALTIME_TICKET_PROTOCOL_PREFIX,
  REALTIME_WEBSOCKET_PROTOCOL,
} from "../../../../../../deploy/cloudflare-realtime/src/protocol";
import {
  createStudioRealtimeAdapterFactories,
  createStudioWebTransportRealtimeAdapterFactory,
} from "./realtime-webtransport-adapter";
import {
  StudioWebTransportSocket,
  type StudioWebTransportCloseInfoLike,
  type StudioWebTransportLike,
} from "./realtime-webtransport-socket";
import {
  hasActiveStudioSpatialPoseTransport,
  publishLocalStudioSpatialPose,
  resetStudioSpatialPoseBridgeForTests,
  subscribeRemoteStudioSpatialPose,
} from "./studio-live-spatial-pose-bridge";
import {
  decodeStudioSpatialPoseDatagram,
  encodeStudioSpatialPoseDatagram,
  STUDIO_SPATIAL_POSE_DATAGRAM_BYTES,
  type StudioSpatialPoseDatagram,
} from "./studio-live-spatial-pose-datagram";

const TICKET = "opaque-ticket-123456789012345678901234567890";
const ROOM_URL = "https://realtime.example.com/v1/rooms/work-1/room-spatial";
const PROTOCOLS = [
  REALTIME_WEBSOCKET_PROTOCOL,
  `${REALTIME_TICKET_PROTOCOL_PREFIX}${TICKET}`,
] as const;

class FakeWebTransport implements StudioWebTransportLike {
  protocol = "";
  readonly streamSent: Uint8Array[] = [];
  readonly datagramSent: Uint8Array[] = [];
  readonly closeCalls: StudioWebTransportCloseInfoLike[] = [];
  readonly ready: Promise<void>;
  readonly closed: Promise<StudioWebTransportCloseInfoLike | undefined>;
  private resolveReady!: () => void;
  private resolveClosed!: (info: StudioWebTransportCloseInfoLike | undefined) => void;
  private streamController!: ReadableStreamDefaultController<Uint8Array>;
  private datagramController!: ReadableStreamDefaultController<Uint8Array>;
  private datagramGate: Promise<void> | null = null;
  private releaseDatagramGate: (() => void) | null = null;
  readonly datagrams: StudioWebTransportLike["datagrams"];

  constructor() {
    this.ready = new Promise<void>((resolve) => { this.resolveReady = resolve; });
    this.closed = new Promise((resolve) => { this.resolveClosed = resolve; });
    this.datagrams = {
      readable: new ReadableStream<Uint8Array>({
        start: (controller) => { this.datagramController = controller; },
      }),
      writable: new WritableStream<Uint8Array>({
        write: async (chunk) => {
          if (this.datagramGate) await this.datagramGate;
          this.datagramSent.push(chunk);
        },
      }),
    };
  }

  blockDatagrams(): void {
    this.datagramGate = new Promise<void>((resolve) => { this.releaseDatagramGate = resolve; });
  }
  releaseDatagrams(): void {
    this.releaseDatagramGate?.();
    this.datagramGate = null;
    this.releaseDatagramGate = null;
  }
  setMaxDatagramSize(bytes: number): void {
    (this.datagrams as { maxDatagramSize?: number }).maxDatagramSize = bytes;
  }
  createBidirectionalStream() {
    return Promise.resolve({
      readable: new ReadableStream<Uint8Array>({
        start: (controller) => { this.streamController = controller; },
      }),
      writable: new WritableStream<Uint8Array>({
        write: (chunk) => { this.streamSent.push(chunk); },
      }),
    });
  }
  open(): void { this.resolveReady(); }
  close(info?: StudioWebTransportCloseInfoLike): void {
    this.closeCalls.push(info ?? {});
    this.resolveClosed(info);
  }
  serverClose(info: StudioWebTransportCloseInfoLike): void { this.resolveClosed(info); }
  pushStream(bytes: Uint8Array): void { this.streamController.enqueue(bytes); }
  pushDatagram(bytes: Uint8Array): void { this.datagramController.enqueue(bytes); }
}

function frameStreamText(text: string): Uint8Array {
  const payload = new TextEncoder().encode(text);
  const framed = new Uint8Array(4 + payload.byteLength);
  new DataView(framed.buffer).setUint32(0, payload.byteLength, false);
  framed.set(payload, 4);
  return framed;
}

async function flush(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setTimeout(resolve, 0));
}

function makePoseBytes(
  actorId: number,
  sequence: number,
  position = { x: 2, y: 3, z: -4 },
): Uint8Array {
  return encodeStudioSpatialPoseDatagram({
    kind: "camera-orbit",
    actorId,
    sequence,
    position,
    quaternion: { x: 0, y: 0.70710678, z: 0, w: 0.70710678 },
    scalarParam: 5_000,
  });
}

afterEach(() => {
  resetStudioSpatialPoseBridgeForTests();
  vi.restoreAllMocks();
});

describe("WebTransport 바이너리 TSSP 공간 포즈 데이터그램 경로", () => {
  it("sendBinaryDatagram은 열린 datagramCursorLane과 상한 이내에서만 전송하고 절대 JSON 스트림으로 우회하지 않는다", async () => {
    const disabledTransport = new FakeWebTransport();
    const disabledSocket = new StudioWebTransportSocket(ROOM_URL, PROTOCOLS, {
      createTransport: () => disabledTransport,
      datagramCursorLane: false,
    });
    const poseBytes = makePoseBytes(101, 1);

    expect(disabledSocket.sendBinaryDatagram(poseBytes)).toBe(false);
    disabledTransport.open();
    await flush();
    expect(hasActiveStudioSpatialPoseTransport()).toBe(false);
    expect(disabledSocket.sendBinaryDatagram(poseBytes)).toBe(false);
    expect(disabledTransport.streamSent).toHaveLength(0);
    expect(disabledTransport.datagramSent).toHaveLength(0);
    disabledSocket.close();

    const activeTransport = new FakeWebTransport();
    const socket = new StudioWebTransportSocket(ROOM_URL, PROTOCOLS, {
      createTransport: () => activeTransport,
      datagramCursorLane: true,
      spatialPoseActorId: 777,
    });
    activeTransport.open();
    await flush();
    expect(socket.spatialPoseActorId).toBe(777);
    expect(hasActiveStudioSpatialPoseTransport()).toBe(true);

    // 재사용 스크래치 버퍼를 즉시 덮어써도 전송된 바이트가 손상되지 않는다
    const scratch = new Uint8Array(STUDIO_SPATIAL_POSE_DATAGRAM_BYTES);
    encodeStudioSpatialPoseDatagram({
      kind: "camera-orbit", actorId: 777, sequence: 1,
      position: { x: 1, y: 2, z: 3 }, quaternion: { x: 0, y: 0, z: 0, w: 1 }, scalarParam: 4_500,
    }, scratch);
    activeTransport.blockDatagrams();
    expect(socket.sendBinaryDatagram(scratch)).toBe(true);
    encodeStudioSpatialPoseDatagram({
      kind: "gizmo-transform", actorId: 777, sequence: 2,
      position: { x: 9, y: 8, z: 7 }, quaternion: { x: 0, y: 0, z: 0, w: 1 }, scalarParam: 2_000,
    }, scratch);
    expect(socket.sendBinaryDatagram(scratch)).toBe(true);
    activeTransport.releaseDatagrams();
    await flush();

    expect(activeTransport.datagramSent).toHaveLength(2);
    expect(decodeStudioSpatialPoseDatagram(activeTransport.datagramSent[0]!)?.sequence).toBe(1);
    expect(decodeStudioSpatialPoseDatagram(activeTransport.datagramSent[1]!)?.sequence).toBe(2);
    expect(socket.getSpatialPoseDatagramTelemetry()).toEqual({
      sentBinarySpatialPoseDatagrams: 2,
      receivedSpatialPoseDatagrams: 0,
      droppedSpatialPoseDatagrams: 0,
    });
    expect(socket.getDatagramTelemetry()).toEqual({
      sentDatagrams: 2,
      coalescedDrops: 0,
      oversizeStreamFallbacks: 0,
    });

    activeTransport.setMaxDatagramSize(32);
    expect(socket.sendBinaryDatagram(poseBytes)).toBe(false);
    expect(socket.sendBinaryDatagram(new Uint8Array(0))).toBe(false);
    expect(activeTransport.streamSent).toHaveLength(0);

    socket.close();
    expect(hasActiveStudioSpatialPoseTransport()).toBe(false);
    expect(socket.sendBinaryDatagram(poseBytes)).toBe(false);
  });

  it("pumpDatagrams는 TextDecoder 전에 TSSP를 O(1) 분기해 JSON message를 오염시키지 않고 손상·역순·자기 에코를 드롭한다", async () => {
    const transport = new FakeWebTransport();
    const textMessages: string[] = [];
    const callbackPoses: StudioSpatialPoseDatagram[] = [];
    const bridgePoses: StudioSpatialPoseDatagram[] = [];
    const unsubscribe = subscribeRemoteStudioSpatialPose((pose) => { bridgePoses.push(pose); });

    const decodeSpy = vi.spyOn(TextDecoder.prototype, "decode");
    const socket = new StudioWebTransportSocket(ROOM_URL, PROTOCOLS, {
      createTransport: () => transport,
      datagramCursorLane: true,
      spatialPoseActorId: 500,
      onSpatialPoseDatagram: (pose) => {
        callbackPoses.push(pose);
        if (pose.sequence === 2) throw new Error("callback failure must be isolated");
      },
    });
    socket.addEventListener("message", (event) => {
      textMessages.push(String((event as MessageEvent).data));
    });

    transport.open();
    await flush();

    transport.pushDatagram(makePoseBytes(900, 1, { x: 1, y: 2, z: 3 }));
    transport.pushDatagram(makePoseBytes(900, 2, { x: 4, y: 5, z: 6 }));
    transport.pushDatagram(makePoseBytes(900, 1)); // stale
    transport.pushDatagram(makePoseBytes(900, 2)); // duplicate
    transport.pushDatagram(makePoseBytes(500, 1)); // self-echo
    const corrupted = makePoseBytes(900, 9);
    corrupted[35] ^= 0xff;
    transport.pushDatagram(corrupted);
    await flush();

    expect(decodeSpy).not.toHaveBeenCalled();
    expect(textMessages).toHaveLength(0);
    expect(callbackPoses.map((pose) => pose.sequence)).toEqual([1, 2]);
    expect(bridgePoses.map((pose) => pose.sequence)).toEqual([1, 2]);
    expect(socket.getSpatialPoseDatagramTelemetry()).toEqual({
      sentBinarySpatialPoseDatagrams: 0,
      receivedSpatialPoseDatagrams: 2,
      droppedSpatialPoseDatagrams: 4,
    });

    transport.pushDatagram(new TextEncoder().encode('{"type":"event","via":"datagram"}'));
    await flush();
    expect(decodeSpy).toHaveBeenCalledTimes(1);
    expect(textMessages).toEqual(['{"type":"event","via":"datagram"}']);

    unsubscribe();
    socket.close();
  });

  it("열린 WebTransport 소켓은 브리지 싱크를 자동 등록해 URL 해시 기반 비영 actorId로 송신하고 서버 종료 시 해제한다", async () => {
    const transportA = new FakeWebTransport();
    const socketA = new StudioWebTransportSocket(ROOM_URL, PROTOCOLS, {
      createTransport: () => transportA,
      datagramCursorLane: true,
    });
    const transportB = new FakeWebTransport();
    const socketB = new StudioWebTransportSocket(ROOM_URL, PROTOCOLS, {
      createTransport: () => transportB,
      datagramCursorLane: true,
    });
    expect(socketA.spatialPoseActorId).toBeGreaterThan(0);
    expect(socketA.spatialPoseActorId).toBe(socketB.spatialPoseActorId);

    transportA.open();
    await flush();
    expect(hasActiveStudioSpatialPoseTransport()).toBe(true);
    expect(
      publishLocalStudioSpatialPose({
        kind: "camera-orbit",
        position: { x: 10, y: 4, z: -6 },
        quaternion: { x: 0, y: 0, z: 0, w: 1 },
        scalarParam: 5_400,
      }, 100),
    ).toBe(true);
    await flush();

    expect(transportA.datagramSent).toHaveLength(1);
    expect(decodeStudioSpatialPoseDatagram(transportA.datagramSent[0]!)).toMatchObject({
      kind: "camera-orbit",
      actorId: socketA.spatialPoseActorId,
      sequence: 1,
      scalarParam: 5_400,
    });

    transportA.serverClose({ closeCode: 1001, reason: "server-restart" });
    await flush();
    expect(hasActiveStudioSpatialPoseTransport()).toBe(false);
    socketB.close();
  });

  it("어댑터 팩토리 옵션이 spatialPoseActorId와 onSpatialPoseDatagram을 WebTransport 소켓에 전달한다", async () => {
    const seenPoses: StudioSpatialPoseDatagram[] = [];
    const transport = new FakeWebTransport();
    const shared = {
      providerId: "cloudflare-realtime",
      realtimeOrigin: "https://realtime.example.com",
      webTransportEndpoint: "https://wt.example.com",
      datagramCursorLane: true,
      clientSupported: () => true,
      createTransport: () => transport,
      spatialPoseActorId: 4_242,
      onSpatialPoseDatagram: (pose: StudioSpatialPoseDatagram) => seenPoses.push(pose),
    } as const;
    expect(createStudioRealtimeAdapterFactories(shared)).toHaveLength(1);
    const adapter = await createStudioWebTransportRealtimeAdapterFactory(shared).create();
    const abort = new AbortController();
    const pending = adapter.connect(
      {
        version: 1,
        clientInstanceId: "00000000-0000-4000-8000-000000000001",
        sessionId: "00000000-0000-4000-8000-000000000001",
        scope: { workId: "work-1", roomId: "room-spatial" },
        requiredWorkloads: ["presence"],
        requiredCapabilities: ["presence.snapshot-v1"],
        resume: [],
      },
      TICKET,
      { onEvent: vi.fn(), onDisconnect: vi.fn() },
      abort.signal,
    );
    transport.open();
    await flush();
    transport.pushDatagram(makePoseBytes(9_999, 1));
    await flush();
    expect(seenPoses).toHaveLength(1);
    expect(seenPoses[0]?.actorId).toBe(9_999);
    abort.abort();
    await expect(pending).rejects.toBeDefined();
    await adapter.close();
  });

  it("close() 이후 해결되는 후행 데이터그램·스트림 프레임은 드롭하며 리스너 호출이나 spatialPoseWindow 재오염을 막는다", async () => {
    const transport = new FakeWebTransport();
    const textMessages: string[] = [];
    const callbackPoses: StudioSpatialPoseDatagram[] = [];
    const bridgePoses: StudioSpatialPoseDatagram[] = [];
    const unsubscribe = subscribeRemoteStudioSpatialPose((pose) => {
      bridgePoses.push(pose);
    });

    const socket = new StudioWebTransportSocket(ROOM_URL, PROTOCOLS, {
      createTransport: () => transport,
      datagramCursorLane: true,
      spatialPoseActorId: 500,
      onSpatialPoseDatagram: (pose) => {
        callbackPoses.push(pose);
      },
    });
    socket.addEventListener("message", (event) => {
      textMessages.push(String((event as MessageEvent).data));
    });

    transport.open();
    await flush();

    // 열려 있는 동안 정상 수신으로 spatialPoseWindow에 1건 기록됨을 확인
    transport.pushDatagram(makePoseBytes(901, 1));
    await flush();
    expect(callbackPoses).toHaveLength(1);
    expect(bridgePoses).toHaveLength(1);

    const internal = socket as unknown as {
      readonly spatialPoseWindow: { readonly size: number };
      handleInboundSpatialPoseDatagram(bytes: Uint8Array): void;
    };
    expect(internal.spatialPoseWindow.size).toBe(1);

    // close() 직후(READY_STATE_CLOSING) 대기 중이던 reader.read()가 후행 TSSP·텍스트·스트림 프레임으로 해결되는 경합
    socket.close(1000, "room-closed");
    expect(internal.spatialPoseWindow.size).toBe(0);
    transport.pushDatagram(makePoseBytes(902, 2));
    transport.pushDatagram(new TextEncoder().encode('{"type":"trailing-datagram"}'));
    transport.pushStream(frameStreamText('{"type":"trailing-stream"}'));
    await flush();

    // READY_STATE_CLOSED 이후 추가 후행 프레임 및 직접 호출도 동일하게 차단된다
    transport.pushDatagram(makePoseBytes(903, 3));
    transport.pushStream(frameStreamText('{"type":"trailing-stream-2"}'));
    internal.handleInboundSpatialPoseDatagram(makePoseBytes(904, 4));
    await flush();

    expect(callbackPoses).toHaveLength(1);
    expect(bridgePoses).toHaveLength(1);
    expect(textMessages).toHaveLength(0);
    expect(internal.spatialPoseWindow.size).toBe(0);
    expect(socket.getSpatialPoseDatagramTelemetry()).toEqual({
      sentBinarySpatialPoseDatagrams: 0,
      receivedSpatialPoseDatagrams: 1,
      droppedSpatialPoseDatagrams: 0,
    });

    unsubscribe();
  });
});
