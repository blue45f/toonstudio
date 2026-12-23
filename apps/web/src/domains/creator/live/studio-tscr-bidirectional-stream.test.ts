// @vitest-environment jsdom
/// <reference types="node" />

import { readFileSync } from "node:fs";
import path from "node:path";

import {
  encodeHlcStrokeLeb128SoA,
  encodeTscrStrokeEnvelope,
  encodeTshbStrokeBatch,
  packHlc64,
} from "@toonstudio/studio-brush-platform";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  packWebGpuTileKey,
  StudioWebGpuRemoteTscrTileMerger,
} from "../render/studio-webgpu-remote-tscr-tile-merger";
import type { DrawEl } from "../studio-element-model";
import {
  attachStudioBrushWorkflowWasm64FromBytes,
  resetStudioBrushWorkflowWasm64BootForTests,
} from "../wasm64/runtime-bridge/studio-wasm64-brush-workflow-boot";
import type { StudioWebGpuCanvasHandle } from "../workspace/StudioWebGpuCanvas";
import type { StudioLiveSocketLike } from "./studio-live-socket-connection-factory";
import {
  type BinaryWebSocketLike,
  closeSharedStudioTscrBidirectionalStream,
  ensureStudioLiveTscrBidirectionalStream,
  publishOrEnqueueStudioStrokesTscr,
  STUDIO_STROKES_TSCR_SIO_EVENT,
  type DeferredRemoteSceneMutation,
  StudioTscrBidirectionalStream,
} from "./studio-tscr-bidirectional-stream";

import {
  hasActiveStudioSpatialPoseTransport,
  publishLocalStudioSpatialPose,
  resetStudioSpatialPoseBridgeForTests,
  subscribeRemoteStudioSpatialPose,
} from "./studio-live-spatial-pose-bridge";
import {
  encodeStudioSpatialPoseDatagram,
  isStudioSpatialPoseDatagram,
  STUDIO_SPATIAL_POSE_DATAGRAM_BYTES,
  type StudioSpatialPoseDatagram,
} from "./studio-live-spatial-pose-datagram";
import { enqueueStudioCommittedStrokesTsh1Sync, StudioTsh1StrokeSyncClient } from "./studio-tsh1-stroke-sync-service";

const MEM64_WORKFLOW_PATH = path.join(
  path.resolve(process.cwd()),
  "apps/web/public/wasm/studio-wasm64-workflow-kernels-memory64.wasm",
);

class InMemoryBinaryWsBus {
  private readonly peers = new Set<MockBinaryWebSocket>();

  connectPeer(): MockBinaryWebSocket {
    const sock = new MockBinaryWebSocket(this);
    this.peers.add(sock);
    sock.openNow();
    return sock;
  }

  broadcastExcept(sender: MockBinaryWebSocket, data: ArrayBuffer | Uint8Array): void {
    const copy = data instanceof Uint8Array ? data.slice() : new Uint8Array(data).slice();
    for (const peer of this.peers) {
      if (peer === sender || peer.readyState !== 1) continue;
      peer.onmessage?.({ data: copy.buffer });
    }
  }

  remove(sock: MockBinaryWebSocket): void {
    this.peers.delete(sock);
  }
}

class MockBinaryWebSocket implements BinaryWebSocketLike {
  binaryType = "arraybuffer";
  readyState = 0;
  acknowledgeWrites = true;
  onopen: ((ev: unknown) => void) | null = null;
  onmessage: ((ev: { readonly data: unknown }) => void) | null = null;
  onclose: ((ev: unknown) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  private readonly bus: InMemoryBinaryWsBus;

  constructor(bus: InMemoryBinaryWsBus) {
    this.bus = bus;
  }

  openNow(): void {
    this.readyState = 1;
    this.onopen?.({});
  }

  send(data: ArrayBuffer | Uint8Array): void {
    if (this.readyState !== 1) throw new Error("socket closed");
    const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
    if (isStudioSpatialPoseDatagram(bytes)) {
      this.bus.broadcastExcept(this, bytes);
      return;
    }
    if (this.acknowledgeWrites) {
      this.bus.broadcastExcept(this, data);
      this.onmessage?.({ data: "tscr:stored" });
    }
  }

  close(): void {
    this.readyState = 3;
    this.bus.remove(this);
    this.onclose?.({});
  }
}

function makeDrawEl(
  id: string,
  recipeId: string,
  startX: number,
  startY: number,
  count: number,
): DrawEl & { brushStudioRecipeId?: string } {
  const points: number[] = [];
  const pressures: number[] = [];
  for (let i = 0; i < count; i += 1) {
    points.push(startX + i * 4, startY + Math.sin(i * 0.3) * 6);
    pressures.push(0.6);
  }
  return {
    id,
    type: "draw",
    kind: "freehand",
    mode: "pen",
    brush: "gpen",
    brushStudioRecipeId: recipeId,
    color: "#0284c7",
    size: 16,
    opacity: 0.9,
    points,
    pressures,
  } as unknown as DrawEl & { brushStudioRecipeId?: string };
}

function makeRawTsh1Frame(
  hlcPacked: bigint,
  actorId: number,
  cx: number,
  cy: number,
): Uint8Array {
  const xytp = new Float64Array([
    cx, cy, 0, 0.7,
    cx + 10, cy + 6, 4, 0.8,
    cx + 20, cy + 10, 8, 0.75,
  ]);
  const out = new Uint8Array(512);
  const len = encodeHlcStrokeLeb128SoA(hlcPacked, actorId, 0, xytp, 3, out);
  return out.slice(0, len);
}

afterEach(() => {
  closeSharedStudioTscrBidirectionalStream();
  resetStudioSpatialPoseBridgeForTests();
  resetStudioBrushWorkflowWasm64BootForTests();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("실시간 양방향 TSCR 바이너리 WebSocket 스트림 & 로컬 WebGPU·64KB CoW 증분 타일 캐시 합류기", () => {
  it("레거시 환경에서는 실시간 소켓이나 획 업로드를 시작하지 않는다", () => {
    vi.stubEnv("VITE_STUDIO_TSH1_STROKE_SYNC_ENABLED", "");
    const fetchFn = vi.fn();
    vi.stubGlobal("fetch", fetchFn);
    const bus = new InMemoryBinaryWsBus();
    const connect = vi.fn(() => bus.connectPeer());
    const editor = { roomId: "work-legacy", actorKey: "artist", activePageId: "cut" };
    expect(ensureStudioLiveTscrBidirectionalStream({ ...editor, createWebSocket: connect })).toBeNull();
    const batch = { ...editor, pageId: "cut", strokes: [makeDrawEl("st-legacy", "gpen", 30, 40, 12)] };
    publishOrEnqueueStudioStrokesTscr(batch);
    enqueueStudioCommittedStrokesTsh1Sync(batch);
    expect(connect).not.toHaveBeenCalled();
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("명시적으로 활성화한 Rust 경로에서 편집기의 공유 소켓을 연다", () => {
    vi.stubEnv("VITE_STUDIO_TSH1_STROKE_SYNC_ENABLED", "true");
    const bus = new InMemoryBinaryWsBus();
    const connect = vi.fn(() => bus.connectPeer());
    const stream = ensureStudioLiveTscrBidirectionalStream({
      roomId: "work-rust", actorKey: "artist", activePageId: "cut",
      wsBaseUrl: "https://toonstudio.test", createWebSocket: connect,
    });
    expect(connect).toHaveBeenCalledOnce();
    expect(stream?.isWebSocketOpen).toBe(true);
  });

  it("작가 A의 확정 획과 Undo Tombstone을 TSCR 바이너리로 중계해 작가 B의 WebGPU·CoW 타일 캐시에 증분 반영하고 로컬 펜 다운 중에는 문서 커밋을 보류한다", async () => {
    const mem64Bytes = new Uint8Array(readFileSync(MEM64_WORKFLOW_PATH));
    await attachStudioBrushWorkflowWasm64FromBytes(mem64Bytes);

    const bus = new InMemoryBinaryWsBus();
    let artistBPenDown = false;
    const syncedGpuCounts: number[] = [];
    const sceneMutationsB: DeferredRemoteSceneMutation[] = [];

    const mockWebGpuHandleB = {
      isBackendAvailable: () => true,
      syncPinnedStrokes: vi.fn((strokes: readonly unknown[]) => {
        syncedGpuCounts.push(strokes.length);
        return { status: "accepted" as const, requestId: "frame:remote" };
      }),
    } as unknown as StudioWebGpuCanvasHandle;

    const artistSocket = bus.connectPeer();
    const streamA = new StudioTscrBidirectionalStream({
      roomId: "work-realtime-777",
      actorKey: "artist-alpha",
      activePageId: "cut-01",
      wsBaseUrl: "https://toonstudio.local",
      createWebSocket: () => artistSocket,
      nowFn: () => 1_770_000_001_000,
    });
    const streamB = new StudioTscrBidirectionalStream({
      roomId: "work-realtime-777",
      actorKey: "artist-beta",
      activePageId: "cut-01",
      wsBaseUrl: "https://toonstudio.local",
      createWebSocket: () => bus.connectPeer(),
      isLocalPenDown: () => artistBPenDown,
      getWebGpuCanvasHandle: () => mockWebGpuHandleB,
      onRemoteSceneMutation: (m) => sceneMutationsB.push(m),
      nowFn: () => 1_770_000_001_050,
    });

    streamA.connect();
    streamB.connect();
    artistSocket.onmessage?.({ data: "tscr:receipts-v1" });
    expect(streamA.isWebSocketOpen).toBe(true);
    expect(streamB.isWebSocketOpen).toBe(true);

    // 1) 작가 B 유휴 상태에서 작가 A가 획 확정 -> 즉시 incremental-append로 WebGPU 피드 및 CoW 타일 합류
    const stroke1 = makeDrawEl("st-collab-1", "v6:v10-extreme-watercolor-clean-wash", 40, 50, 12);
    const mode1 = await streamA.publishCommittedBatch({
      roomId: "work-realtime-777",
      pageId: "cut-01",
      actorKey: "artist-alpha",
      strokes: [stroke1],
      fencingEpoch: 1,
    });
    expect(mode1).toBe("ws-tscr");
    expect(streamB.getStats().remoteStrokesMerged).toBe(1);
    expect(streamB.getStats().allocatedCowTiles).toBeGreaterThanOrEqual(1);
    expect(syncedGpuCounts).toEqual([1]);
    expect(sceneMutationsB).toHaveLength(1);
    expect(sceneMutationsB[0]!.addedDrawElements[0]!.id).toBe("st-collab-1");

    // 2) 작가 B가 240Hz 필기 중(penDown = true)일 때 작가 A의 두 번째 획 도착 -> CoW 타일만 갱신하고 React 씬 반영은 보류
    artistBPenDown = true;
    const stroke2 = makeDrawEl("st-collab-2", "v6:v10-extreme-razor-gpen-ink", 320, 340, 10);
    await streamA.publishCommittedBatch({
      roomId: "work-realtime-777",
      pageId: "cut-01",
      actorKey: "artist-alpha",
      strokes: [stroke2],
      fencingEpoch: 1,
    });
    expect(streamB.getStats().remoteStrokesMerged).toBe(2);
    expect(streamB.getStats().pendingDeferredSceneCount).toBe(1);
    // 펜 다운 중에는 추가 WebGPU sync나 React 씬 콜백이 발생하지 않음
    expect(syncedGpuCounts).toEqual([1]);
    expect(sceneMutationsB).toHaveLength(1);

    // 작가 B가 펜을 떼는 순간 보류된 원격 획이 한 번에 플러시됨
    artistBPenDown = false;
    const flushed = streamB.flushDeferredPenUpPatches();
    expect(flushed?.addedDrawElements.map((e) => e.id)).toEqual(["st-collab-2"]);
    expect(streamB.getStats().pendingDeferredSceneCount).toBe(0);

    // 3) 작가 A가 첫 번째 획을 Undo -> 무JSON TSCR[TSHT] 바이너리 Tombstone이 중계되어 해당 타일만 재합성되고 활성 획이 1개로 수렴
    const tombMode = await streamA.publishUndoTombstone({
      materialDomainId: "cut-01:km38-material",
      strokeId: "st-collab-1",
      fencingEpoch: 1,
    });
    expect(tombMode).toBe("ws-tscr");
    expect(streamB.getStats().tombstonesApplied).toBe(1);
    expect(streamB.getStats().activeRemoteStrokeCount).toBe(1);
    expect(syncedGpuCounts).toEqual([1, 1]);

    streamA.close();
    streamB.close();
  });

  it("retries a buffered, unconfirmed stroke over HTTP when the socket closes", async () => {
    const bus = new InMemoryBinaryWsBus();
    const socket = bus.connectPeer();
    socket.acknowledgeWrites = false;
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ ingestedCount: 1 }), { status: 200 }),
    );
    const stream = new StudioTscrBidirectionalStream({
      roomId: "work-realtime-777",
      actorKey: "artist-alpha",
      activePageId: "cut-01",
      wsBaseUrl: "https://toonstudio.local",
      createWebSocket: () => socket,
      httpFallbackClient: new StudioTsh1StrokeSyncClient({ fetchFn }),
    });
    stream.connect();
    socket.onmessage?.({ data: "tscr:receipts-v1" });
    const write = stream.publishCommittedBatch({
      roomId: "work-realtime-777",
      pageId: "cut-01",
      actorKey: "artist-alpha",
      strokes: [makeDrawEl("st-unconfirmed", "v6:v10-extreme-razor-gpen-ink", 40, 50, 12)],
    });
    expect(fetchFn).not.toHaveBeenCalled();
    socket.close();
    await expect(write).resolves.toBe("http-tshb");
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(fetchFn).toHaveBeenCalledWith(expect.stringContaining("/api/studio/strokes/tsh1"), expect.objectContaining({ method: "POST" }));
    stream.close();
  });

  it("자기 에코와 중복 패킷을 O(1)로 차단하고 역순 HLC 도착 시 겹치지 않는 타일은 변조하지 않은 채 교차 더티 타일만 국소 재합성한다", () => {
    const merger = new StudioWebGpuRemoteTscrTileMerger({
      localActorId: 101,
      defaultPageId: "cut-02",
      totalCanvasTiles: 64,
    });

    // 자기 자신이 보낸 에코 패킷(actorId = 101)은 즉시 무시
    const selfFrame = encodeTscrStrokeEnvelope(
      encodeTshbStrokeBatch([
        {
          materialDomainId: "cut-02:km38-material",
          strokeId: "st-self",
          fencingEpoch: 1,
          tsh1Bytes: makeRawTsh1Frame(packHlc64(5_000, 1), 101, 40, 40),
        },
      ]),
    );
    expect(merger.ingestTscrBinaryFrame(selfFrame).replayMode).toBe("noop");
    expect(merger.getTelemetry().selfEchoesSkipped).toBe(1);

    // 타일 (2, 2) (좌표 ~600, 600)에 독립된 원격 획 먼저 기록
    const farTileKey = packWebGpuTileKey(2, 2);
    const farStrokeTscr = encodeTscrStrokeEnvelope(
      encodeTshbStrokeBatch([
        {
          materialDomainId: "cut-02:km38-material",
          strokeId: "st-far-tile",
          fencingEpoch: 1,
          tsh1Bytes: makeRawTsh1Frame(packHlc64(5_100, 1), 202, 600, 600),
        },
      ]),
    );
    const pFar = merger.ingestTscrBinaryFrame(farStrokeTscr);
    expect(pFar.replayMode).toBe("incremental-append");
    const farTileRefBefore = merger.tileArena.getCanonicalTilePage(farTileKey);
    expect(farTileRefBefore).toBeDefined();

    // 타일 (0, 0) (좌표 ~60, 60)에 늦은 시각(HLC 6000) 획이 먼저 도착한 뒤, 이른 시각(HLC 5500) 획이 역순 도착
    const lateTscr = encodeTscrStrokeEnvelope(
      encodeTshbStrokeBatch([
        {
          materialDomainId: "cut-02:km38-material",
          strokeId: "st-near-late",
          fencingEpoch: 2,
          tsh1Bytes: makeRawTsh1Frame(packHlc64(6_000, 1), 202, 60, 60),
        },
      ]),
    );
    expect(merger.ingestTscrBinaryFrame(lateTscr).replayMode).toBe("incremental-append");

    // 동일 패킷 중복 수신 시 noop
    expect(merger.ingestTscrBinaryFrame(lateTscr).replayMode).toBe("noop");
    expect(merger.getTelemetry().duplicatesSkipped).toBe(1);

    const earlyOutOfOrderTscr = encodeTscrStrokeEnvelope(
      encodeTshbStrokeBatch([
        {
          materialDomainId: "cut-02:km38-material",
          strokeId: "st-near-early",
          fencingEpoch: 1,
          tsh1Bytes: makeRawTsh1Frame(packHlc64(5_500, 1), 303, 64, 64),
        },
      ]),
    );
    const pReplay = merger.ingestTscrBinaryFrame(earlyOutOfOrderTscr);
    expect(pReplay.replayMode).toBe("scoped-tile-replay");
    expect(merger.getTelemetry().scopedTileReplays).toBe(1);

    // 핵심 검증: 멀리 떨어진 비교차 타일 (2, 2)의 64KB CoW 페이지 객체 참조는 재합성 없이 100% 동일 포인터로 보존됨!
    const farTileRefAfter = merger.tileArena.getCanonicalTilePage(farTileKey);
    expect(farTileRefAfter).toBe(farTileRefBefore);

    // 정순(early -> late) 수신 피어와 64-bit FNV-1a 타일 아레나 정본 다이제스트가 100% 일치하는지 검증
    const peerInOrder = new StudioWebGpuRemoteTscrTileMerger({
      localActorId: 101,
      defaultPageId: "cut-02",
      totalCanvasTiles: 64,
    });
    peerInOrder.ingestTscrBinaryFrame(farStrokeTscr);
    peerInOrder.ingestTscrBinaryFrame(earlyOutOfOrderTscr);
    const pInOrderFinal = peerInOrder.ingestTscrBinaryFrame(lateTscr);
    expect(pReplay.canonicalTileDigestHex).toBe(pInOrderFinal.canonicalTileDigestHex);
  });

  it("TSSP 36바이트 공간 포즈 데이터그램을 동일 바이너리 소켓으로 다중화하고 TSCR 획 텔레메트리를 오염시키지 않는다", async () => {
    const bus = new InMemoryBinaryWsBus();
    const fetchFn = vi.fn<typeof fetch>();
    const receivedPosesB: StudioSpatialPoseDatagram[] = [];

    const socketA = bus.connectPeer();
    const socketB = bus.connectPeer();
    const streamA = new StudioTscrBidirectionalStream({
      roomId: "work-spatial-mux",
      actorKey: "artist-alpha",
      activePageId: "cut-01",
      wsBaseUrl: "https://toonstudio.local",
      createWebSocket: () => socketA,
      httpFallbackClient: new StudioTsh1StrokeSyncClient({ fetchFn }),
    });
    const streamB = new StudioTscrBidirectionalStream({
      roomId: "work-spatial-mux",
      actorKey: "artist-beta",
      activePageId: "cut-01",
      wsBaseUrl: "https://toonstudio.local",
      createWebSocket: () => socketB,
      onRemoteSpatialPose: (pose) => receivedPosesB.push(pose),
    });

    // 소켓 연결 전에는 false 반환, HTTP 폴백 호출 0건
    expect(streamA.publishSpatialPoseDatagram({
      kind: "camera-orbit", position: { x: 1, y: 2, z: 3 }, quaternion: { x: 0, y: 0, z: 0, w: 1 }, scalarParam: 4_500,
    })).toBe(false);
    expect(fetchFn).not.toHaveBeenCalled();

    streamA.connect();
    streamB.connect();

    // tssp:v1 협상 전에는 열린 소켓이어도 TSSP 프레임을 전송하지 않는다
    const sendSpyA = vi.spyOn(socketA, "send");
    const orbitPose = {
      kind: "camera-orbit" as const, position: { x: 2.5, y: 1.25, z: -4.0 },
      quaternion: { x: 0, y: 0.70710678, z: 0, w: 0.70710678 }, scalarParam: 5_200,
    };
    expect(streamA.publishSpatialPoseDatagram(orbitPose)).toBe(false);
    expect(sendSpyA).not.toHaveBeenCalled();
    expect(receivedPosesB).toHaveLength(0);
    sendSpyA.mockRestore();

    socketA.onmessage?.({ data: "tssp:v1" });

    // 1) 정상 송수신 및 시퀀스 단조 증가
    expect(streamA.publishSpatialPoseDatagram(orbitPose)).toBe(true);
    expect(streamA.publishSpatialPoseDatagram({
      kind: "gizmo-transform", position: { x: 5.0, y: 0.5, z: 1.0 }, quaternion: { x: 0, y: 0, z: 0, w: 1 }, scalarParam: 1_000,
    })).toBe(true);
    expect(receivedPosesB).toHaveLength(2);
    expect(receivedPosesB.map((p) => p.sequence)).toEqual([1, 2]);
    expect(receivedPosesB[0]!.actorId).toBe(streamA.localActorId);
    expect(receivedPosesB[0]!.kind).toBe("camera-orbit");
    expect(receivedPosesB[1]!.kind).toBe("gizmo-transform");

    // 2) 역순·중복·CRC 손상 TSSP 패킷과 자기 에코는 조용히 폐기한다
    const stalePose = encodeStudioSpatialPoseDatagram({
      kind: "camera-orbit", actorId: streamA.localActorId, sequence: 1,
      position: { x: 9, y: 9, z: 9 }, quaternion: { x: 0, y: 0, z: 0, w: 1 }, scalarParam: 4_500,
    });
    expect(stalePose.byteLength).toBe(STUDIO_SPATIAL_POSE_DATAGRAM_BYTES);
    socketB.onmessage?.({ data: stalePose.buffer });

    const corruptedPose = encodeStudioSpatialPoseDatagram({
      kind: "light-rig", actorId: streamA.localActorId, sequence: 99,
      position: { x: 0, y: 4, z: 0 }, quaternion: { x: 0, y: 0, z: 0, w: 1 }, scalarParam: 8_000,
    });
    corruptedPose[35] ^= 0xff;
    socketB.onmessage?.({ data: corruptedPose.buffer });

    const selfEchoPose = encodeStudioSpatialPoseDatagram({
      kind: "camera-orbit", actorId: streamB.localActorId, sequence: 1,
      position: { x: 0, y: 0, z: 0 }, quaternion: { x: 0, y: 0, z: 0, w: 1 }, scalarParam: 4_500,
    });
    socketB.onmessage?.({ data: selfEchoPose.buffer });
    expect(receivedPosesB).toHaveLength(2);

    // 3) TSCR 획 텔레메트리가 전혀 오염되지 않았는지 확인
    expect(streamA.getStats().wsSentFrames).toBe(0);
    expect(streamB.getStats().remoteStrokesMerged).toBe(0);
    expect(streamB.getStats().duplicatesSkipped).toBe(0);
    expect(streamB.getStats().selfEchoesSkipped).toBe(0);

    // 4) 리스너가 없는 스트림에서도 TSSP 수신 시 예외 없이 안전하게 무시된다
    const silentStream = new StudioTscrBidirectionalStream({
      roomId: "work-spatial-mux", actorKey: "artist-gamma", activePageId: "cut-01",
      wsBaseUrl: "https://toonstudio.local", createWebSocket: () => bus.connectPeer(),
    });
    silentStream.connect();
    expect(streamA.publishSpatialPoseDatagram({
      kind: "light-rig", position: { x: 0, y: 3, z: 0 }, quaternion: { x: 0, y: 0, z: 0, w: 1 }, scalarParam: 4_096,
    })).toBe(true);
    expect(silentStream.getStats().remoteStrokesMerged).toBe(0);

    streamA.close();
    streamB.close();
    silentStream.close();
  });

  it("tssp:v1 협상 전에는 TSSP 송신을 차단하고, 협상 후에는 동시 TSCR 영수증 FIFO와 탈동기 없이 공존한다", async () => {
    const bus = new InMemoryBinaryWsBus();
    const sentFrames: Uint8Array[] = [];
    const socket = bus.connectPeer();
    socket.acknowledgeWrites = false;
    const originalSend = socket.send.bind(socket);
    socket.send = (data) => {
      const bytes = data instanceof Uint8Array ? data.slice() : new Uint8Array(data).slice();
      sentFrames.push(bytes);
      originalSend(data);
    };

    const receivedPosesB: StudioSpatialPoseDatagram[] = [];
    const socketB = bus.connectPeer();
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ ingestedCount: 1 }), { status: 200 }),
    );
    const stream = new StudioTscrBidirectionalStream({
      roomId: "work-spatial-fifo",
      actorKey: "artist-alpha",
      activePageId: "cut-01",
      wsBaseUrl: "https://toonstudio.local",
      createWebSocket: () => socket,
      httpFallbackClient: new StudioTsh1StrokeSyncClient({ fetchFn }),
      nowFn: () => 1_770_000_002_000,
    });
    const streamB = new StudioTscrBidirectionalStream({
      roomId: "work-spatial-fifo",
      actorKey: "artist-beta",
      activePageId: "cut-01",
      wsBaseUrl: "https://toonstudio.local",
      createWebSocket: () => socketB,
      onRemoteSpatialPose: (pose) => receivedPosesB.push(pose),
    });

    stream.connect();
    streamB.connect();
    socket.onmessage?.({ data: "tscr:receipts-v1" });

    // 1) tssp:v1 수신 전: TSSP 호출이 false를 반환하고 WS 프레임을 0건 보내며 pendingWrites에 영향을 주지 않는다
    const write0 = stream.publishCommittedBatch({
      roomId: "work-spatial-fifo",
      pageId: "cut-01",
      actorKey: "artist-alpha",
      strokes: [makeDrawEl("st-fifo-0", "v6:v10-extreme-razor-gpen-ink", 10, 20, 8)],
      fencingEpoch: 1,
    });
    expect(sentFrames).toHaveLength(1);
    expect(
      stream.publishSpatialPoseDatagram({
        kind: "camera-orbit",
        position: { x: 1, y: 2, z: 3 },
        quaternion: { x: 0, y: 0, z: 0, w: 1 },
        scalarParam: 4_500,
      }),
    ).toBe(false);
    expect(sentFrames).toHaveLength(1);
    expect(receivedPosesB).toHaveLength(0);
    socket.onmessage?.({ data: "tscr:stored" });
    await expect(write0).resolves.toBe("ws-tscr");

    // 2) tssp:v1 수신 후: 동시 진행 중인 TSCR 배치 2건 사이에 TSSP 36바이트 프레임을 끼워 보내도
    //    tscr:stored / tscr:retry 영수증이 정확한 FIFO 순서로 매칭된다
    socket.onmessage?.({ data: "tssp:v1" });
    const write1 = stream.publishCommittedBatch({
      roomId: "work-spatial-fifo",
      pageId: "cut-01",
      actorKey: "artist-alpha",
      strokes: [makeDrawEl("st-fifo-1", "v6:v10-extreme-razor-gpen-ink", 40, 50, 8)],
      fencingEpoch: 1,
    });
    expect(
      stream.publishSpatialPoseDatagram({
        kind: "gizmo-transform",
        position: { x: 3, y: 4, z: 5 },
        quaternion: { x: 0, y: 0, z: 0, w: 1 },
        scalarParam: 1_200,
      }),
    ).toBe(true);
    const write2 = stream.publishCommittedBatch({
      roomId: "work-spatial-fifo",
      pageId: "cut-01",
      actorKey: "artist-alpha",
      strokes: [makeDrawEl("st-fifo-2", "v6:v10-extreme-razor-gpen-ink", 80, 90, 8)],
      fencingEpoch: 1,
    });

    expect(sentFrames).toHaveLength(4);
    expect(sentFrames[2]!.byteLength).toBe(STUDIO_SPATIAL_POSE_DATAGRAM_BYTES);
    expect(isStudioSpatialPoseDatagram(sentFrames[2]!)).toBe(true);
    expect(receivedPosesB).toHaveLength(1);

    socket.onmessage?.({ data: "tscr:stored" });
    socket.onmessage?.({ data: "tscr:retry" });
    await expect(write1).resolves.toBe("ws-tscr");
    await expect(write2).resolves.toBe("http-tshb");
    expect(fetchFn).toHaveBeenCalledTimes(1);

    // 3) 소켓이 닫히면 spatialPoseCapableSocket 능력도 초기화된다
    socket.close();
    expect(
      stream.publishSpatialPoseDatagram({
        kind: "camera-orbit",
        position: { x: 0, y: 0, z: 0 },
        quaternion: { x: 0, y: 0, z: 0, w: 1 },
        scalarParam: 4_500,
      }),
    ).toBe(false);

    stream.close();
    streamB.close();
  });

  it("공유 TSCR 스트림은 공간 포즈 브리지에 자동 등록·해제되며 수신 TSSP를 콜백과 브리지 양쪽으로 전달한다", () => {
    vi.stubEnv("VITE_STUDIO_TSH1_STROKE_SYNC_ENABLED", "true");
    const bus = new InMemoryBinaryWsBus();
    const sharedSocket = bus.connectPeer();
    const peerSocket = bus.connectPeer();
    const directReceived: StudioSpatialPoseDatagram[] = [];
    const bridgeReceived: StudioSpatialPoseDatagram[] = [];
    const peerReceived: StudioSpatialPoseDatagram[] = [];
    const unsubscribeBridge = subscribeRemoteStudioSpatialPose((pose) => {
      bridgeReceived.push(pose);
    });

    const peerStream = new StudioTscrBidirectionalStream({
      roomId: "work-shared-bridge",
      actorKey: "artist-peer",
      activePageId: "cut-01",
      wsBaseUrl: "https://toonstudio.local",
      createWebSocket: () => peerSocket,
      onRemoteSpatialPose: (pose) => peerReceived.push(pose),
    });
    peerStream.connect();
    peerSocket.onmessage?.({ data: "tssp:v1" });

    expect(hasActiveStudioSpatialPoseTransport()).toBe(false);
    const sharedStream = ensureStudioLiveTscrBidirectionalStream({
      roomId: "work-shared-bridge",
      actorKey: "artist-local",
      activePageId: "cut-01",
      wsBaseUrl: "https://toonstudio.local",
      createWebSocket: () => sharedSocket,
      onRemoteSpatialPose: (pose) => directReceived.push(pose),
    });
    expect(sharedStream).not.toBeNull();
    expect(hasActiveStudioSpatialPoseTransport()).toBe(true);

    // tssp:v1 협상 전에는 브리지 송신이 false를 반환해 미협상 송신을 차단한다
    const samplePose = { kind: "camera-orbit" as const, position: { x: 2, y: 4, z: 6 }, quaternion: { x: 0, y: 0, z: 0, w: 1 }, scalarParam: 4_800 };
    expect(publishLocalStudioSpatialPose(samplePose, 10)).toBe(false);
    expect(peerReceived).toHaveLength(0);

    // tssp:v1 협상 후에는 브리지를 통해 공유 TSCR 소켓으로 36바이트 TSSP가 송신된다
    sharedSocket.onmessage?.({ data: "tssp:v1" });
    expect(publishLocalStudioSpatialPose(samplePose, 50)).toBe(true);
    expect(peerReceived).toHaveLength(1);
    expect(peerReceived[0]?.actorId).toBe(sharedStream!.localActorId);

    // 원격 동료가 송신한 TSSP는 onRemoteSpatialPose와 브리지 구독자 양쪽에 전달된다
    expect(peerStream.publishSpatialPoseDatagram({
      kind: "camera-orbit", position: { x: -3, y: 1.5, z: 8 },
      quaternion: { x: 0, y: 0.70710678, z: 0, w: 0.70710678 }, scalarParam: 5_500,
    })).toBe(true);
    expect(directReceived).toHaveLength(1);
    expect(bridgeReceived).toHaveLength(1);
    expect(bridgeReceived[0]?.actorId).toBe(peerStream.localActorId);

    // 손상·자기 에코 프레임은 양쪽 모두에 전달되지 않는다
    const selfEcho = encodeStudioSpatialPoseDatagram({
      kind: "camera-orbit", actorId: sharedStream!.localActorId, sequence: 99,
      position: { x: 0, y: 0, z: 0 }, quaternion: { x: 0, y: 0, z: 0, w: 1 }, scalarParam: 4_800,
    });
    sharedSocket.onmessage?.({ data: selfEcho.buffer });
    expect(directReceived).toHaveLength(1);
    expect(bridgeReceived).toHaveLength(1);

    // 공유 스트림을 닫으면 브리지 퍼블리셔 등록이 즉시 해제된다
    closeSharedStudioTscrBidirectionalStream("work-shared-bridge");
    expect(hasActiveStudioSpatialPoseTransport()).toBe(false);

    unsubscribeBridge();
    peerStream.close();
  });

  it("close() 이후 후행 TSSP 프레임은 리스너를 호출하거나 spatialPoseWindow를 재오염시키지 않는다", () => {
    const bus = new InMemoryBinaryWsBus();
    const socket = bus.connectPeer();
    const sioHandlers = new Map<string, Set<(...args: unknown[]) => void>>();
    const liveSocket: StudioLiveSocketLike = {
      connected: true, auth: {},
      connect() { return this; }, disconnect() { return this; }, emit() { return this; },
      on(event, listener) {
        let set = sioHandlers.get(event);
        if (!set) { set = new Set(); sioHandlers.set(event, set); }
        set.add(listener);
        return this;
      },
      off(event, listener) { sioHandlers.get(event)?.delete(listener); return this; },
    };
    const directPoses: StudioSpatialPoseDatagram[] = [];
    const bridgePoses: StudioSpatialPoseDatagram[] = [];
    const unsubscribe = subscribeRemoteStudioSpatialPose((pose) => bridgePoses.push(pose));
    const stream = new StudioTscrBidirectionalStream({
      roomId: "work-closed-tssp", actorKey: "artist-local", activePageId: "cut-01",
      wsBaseUrl: "https://toonstudio.local", createWebSocket: () => socket,
      liveSocket, onRemoteSpatialPose: (pose) => directPoses.push(pose),
    });
    stream.connect();
    stream.attachSharedSpatialPoseBridge();
    const retainedSioHandlers = [...(sioHandlers.get(STUDIO_STROKES_TSCR_SIO_EVENT) ?? [])];
    const retainedOnMessage = socket.onmessage;

    const liveFrame = encodeStudioSpatialPoseDatagram({
      kind: "camera-orbit", actorId: 9_100, sequence: 1,
      position: { x: 1, y: 2, z: 3 }, quaternion: { x: 0, y: 0, z: 0, w: 1 }, scalarParam: 5_000,
    });
    socket.onmessage?.({ data: liveFrame.buffer });
    expect(directPoses).toHaveLength(1);
    expect(bridgePoses).toHaveLength(1);
    const internal = stream as unknown as {
      readonly spatialPoseWindow: { readonly size: number };
      tryHandleInboundSpatialPose(bytes: Uint8Array): boolean;
    };
    expect(internal.spatialPoseWindow.size).toBe(1);

    stream.close();
    expect(internal.spatialPoseWindow.size).toBe(0);

    const trailingFrame = encodeStudioSpatialPoseDatagram({
      kind: "camera-orbit", actorId: 9_101, sequence: 2,
      position: { x: 4, y: 5, z: 6 }, quaternion: { x: 0, y: 0, z: 0, w: 1 }, scalarParam: 5_200,
    });
    expect(internal.tryHandleInboundSpatialPose(trailingFrame)).toBe(false);
    expect(stream.ingestInboundTscrBytes(trailingFrame)).toBeNull();
    for (const handler of retainedSioHandlers) handler(trailingFrame);
    retainedOnMessage?.({ data: trailingFrame.buffer });

    expect(directPoses).toHaveLength(1);
    expect(bridgePoses).toHaveLength(1);
    expect(internal.spatialPoseWindow.size).toBe(0);
    unsubscribe();
  });
});
