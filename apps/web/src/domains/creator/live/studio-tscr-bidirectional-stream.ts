/**
 * 실시간 다중 참여자 양방향 `TSCR`(`TSHB` · `TSH1` · `TSHT`) 바이너리 스트림 송수신기.
 *
 * - 송신(Outbound): 로컬에서 확정된 `DrawEl[]` 배치 또는 Undo Tombstone을 24바이트 `TSCR` 봉투로 포장해
 *   열려 있는 순수 바이너리 WebSocket(`/api/studio/strokes/ws`, `binaryType = "arraybuffer"`)으로 즉시 전송하고,
 *   소켓 연결 전·오프라인 구간에는 `StudioTsh1StrokeSyncClient` HTTP WAL 큐(`/api/studio/strokes/tsh1`)로 무손실 폴백한다.
 * - 수신(Inbound): 원격 동료가 칠한 확정 획 `TSCR` 바이너리 브로드캐스트를 즉시 디코딩해
 *   `StudioWebGpuRemoteTscrTileMerger`(`64KB` CoW 타일 캐시 + WebGPU 증분 피드)에 합류시킨다.
 * - 펜 다운 보호: 로컬 작가가 `240Hz` 필기 중(`isLocalPenDown() === true`)일 때는 타일 캐시만 백그라운드 갱신하고,
 *   React 문서 상태 반영 콜백은 펜을 떼는 순간(`flushDeferredPenUpPatches`) 일괄 실행해 프레임 드롭을 원천 차단한다.
 */

import {
  encodeTscrStrokeEnvelope,
  encodeTshtStrokeTombstone,
  packHlc64,
} from "@toonstudio/studio-brush-platform";

import {
  StudioWebGpuRemoteTscrTileMerger,
  type RemoteTscrTileMergePatch,
  type RemoteTscrTileMergerTelemetry,
} from "../render/studio-webgpu-remote-tscr-tile-merger";
import type { DrawEl } from "../studio-element-model";
import type { StudioWebGpuCanvasHandle } from "../workspace/StudioWebGpuCanvas";
import type { StudioLiveSocketLike } from "./studio-live-socket-connection-factory";
import {
  deriveDeterministicActorIdU32,
  encodeDrawElementsToTshbBatch,
  getSharedStudioTsh1StrokeSyncClient,
  StudioTsh1StrokeSyncClient,
  type StudioStrokeSyncBatchInput,
} from "./studio-tsh1-stroke-sync-service";

export const STUDIO_STROKES_TSCR_WS_PATH = "/api/studio/strokes/ws" as const;
export const STUDIO_STROKES_TSCR_SIO_EVENT = "studio:strokes:tscr" as const;

export interface BinaryWebSocketLike {
  binaryType: string;
  readonly readyState: number;
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { readonly data: unknown }) => void) | null;
  onclose: ((ev: unknown) => void) | null;
  onerror: ((ev: unknown) => void) | null;
  send(data: ArrayBuffer | Uint8Array): void;
  close(code?: number, reason?: string): void;
}

export interface DeferredRemoteSceneMutation {
  readonly addedDrawElements: readonly DrawEl[];
  readonly removedStrokeIds: readonly string[];
}

export interface StudioTscrBidirectionalStreamOptions {
  readonly roomId: string;
  readonly actorKey: string;
  readonly activePageId: string;
  readonly wsBaseUrl?: string;
  readonly createWebSocket?: (url: string) => BinaryWebSocketLike;
  readonly liveSocket?: StudioLiveSocketLike | null;
  readonly httpFallbackClient?: StudioTsh1StrokeSyncClient;
  readonly isLocalPenDown?: () => boolean;
  readonly getWebGpuCanvasHandle?: () => StudioWebGpuCanvasHandle | null;
  readonly onRemoteSceneMutation?: (mutation: DeferredRemoteSceneMutation) => void;
  readonly onTilePatchMerged?: (patch: RemoteTscrTileMergePatch) => void;
  readonly nowFn?: () => number;
  readonly totalCanvasTiles?: number;
}

function resolveDefaultWsUrl(roomId: string, actorU32: number, explicitBase?: string): string | null {
  const params = new URLSearchParams({
    roomId,
    actorId: String(actorU32),
    stream: "tscr",
  });
  if (explicitBase) {
    const clean = explicitBase.replace(/\/+$/u, "");
    const wsOrigin = clean.replace(/^http:/iu, "ws:").replace(/^https:/iu, "wss:");
    return `${wsOrigin}${STUDIO_STROKES_TSCR_WS_PATH}?${params.toString()}`;
  }
  if (typeof location !== "undefined" && (location.protocol === "http:" || location.protocol === "https:")) {
    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    return `${proto}//${location.host}${STUDIO_STROKES_TSCR_WS_PATH}?${params.toString()}`;
  }
  return null;
}

function extractBinaryBytesFromEvent(value: unknown): Uint8Array | null {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value) && value.buffer instanceof ArrayBuffer) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  }
  if (value && typeof value === "object") {
    const rec = value as Record<string, unknown>;
    for (const key of ["data", "binary", "envelope", "update"]) {
      const inner = rec[key];
      if (inner !== undefined && inner !== value) {
        const extracted = extractBinaryBytesFromEvent(inner);
        if (extracted) return extracted;
      }
    }
  }
  return null;
}

export class StudioTscrBidirectionalStream {
  readonly roomId: string;
  readonly actorKey: string;
  readonly localActorId: number;
  readonly tileMerger: StudioWebGpuRemoteTscrTileMerger;

  private activePageId: string;
  private readonly wsUrl: string | null;
  private readonly createWebSocket: ((url: string) => BinaryWebSocketLike) | null;
  private liveSocket: StudioLiveSocketLike | null;
  private readonly httpClient: StudioTsh1StrokeSyncClient;
  private isLocalPenDownFn: () => boolean;
  private getWebGpuCanvasHandleFn: () => StudioWebGpuCanvasHandle | null;
  private onRemoteSceneMutationFn: ((mutation: DeferredRemoteSceneMutation) => void) | undefined;
  private onTilePatchMergedFn: ((patch: RemoteTscrTileMergePatch) => void) | undefined;
  private readonly nowFn: () => number;

  private ws: BinaryWebSocketLike | null = null;
  private closed = false;
  private wsSentFrames = 0;
  private httpFallbackBatches = 0;
  private tombstoneLogicalCounter = 0;
  private readonly deferredAdded: DrawEl[] = [];
  private readonly deferredRemoved = new Set<string>();

  private readonly boundOnSioTscr = (payload: unknown): void => {
    const bytes = extractBinaryBytesFromEvent(payload);
    if (bytes) this.ingestInboundTscrBytes(bytes);
  };

  constructor(options: StudioTscrBidirectionalStreamOptions) {
    this.roomId = options.roomId;
    this.actorKey = options.actorKey;
    this.localActorId = deriveDeterministicActorIdU32(options.actorKey);
    this.activePageId = options.activePageId;
    this.nowFn = options.nowFn ?? Date.now;
    this.httpClient = options.httpFallbackClient ?? getSharedStudioTsh1StrokeSyncClient();
    this.isLocalPenDownFn = options.isLocalPenDown ?? (() => false);
    this.getWebGpuCanvasHandleFn = options.getWebGpuCanvasHandle ?? (() => null);
    this.onRemoteSceneMutationFn = options.onRemoteSceneMutation;
    this.onTilePatchMergedFn = options.onTilePatchMerged;
    this.liveSocket = options.liveSocket ?? null;

    this.tileMerger = new StudioWebGpuRemoteTscrTileMerger({
      localActorId: this.localActorId,
      defaultPageId: options.activePageId,
      totalCanvasTiles: options.totalCanvasTiles ?? 256,
    });

    this.wsUrl = resolveDefaultWsUrl(this.roomId, this.localActorId, options.wsBaseUrl);
    this.createWebSocket =
      options.createWebSocket ??
      (typeof WebSocket === "function"
        ? (url: string) => new WebSocket(url) as unknown as BinaryWebSocketLike
        : null);
  }

  connect(): void {
    if (this.closed) return;
    if (this.liveSocket) {
      this.liveSocket.off(STUDIO_STROKES_TSCR_SIO_EVENT, this.boundOnSioTscr);
      this.liveSocket.on(STUDIO_STROKES_TSCR_SIO_EVENT, this.boundOnSioTscr);
    }
    if (!this.ws && this.wsUrl && this.createWebSocket) {
      try {
        const socket = this.createWebSocket(this.wsUrl);
        socket.binaryType = "arraybuffer";
        socket.onmessage = (ev) => {
          const bytes = extractBinaryBytesFromEvent(ev.data);
          if (bytes) this.ingestInboundTscrBytes(bytes);
        };
        socket.onclose = () => {
          if (this.ws === socket) this.ws = null;
        };
        socket.onerror = () => {
          // 오류 시 HTTP `/api/studio/strokes/tsh1` WAL 큐 경로가 자동으로 폴백을 담당한다.
        };
        this.ws = socket;
      } catch {
        this.ws = null;
      }
    }
  }

  updateEditorBindings(bindings: {
    readonly activePageId: string;
    readonly liveSocket?: StudioLiveSocketLike | null;
    readonly isLocalPenDown?: () => boolean;
    readonly getWebGpuCanvasHandle?: () => StudioWebGpuCanvasHandle | null;
    readonly onRemoteSceneMutation?: (mutation: DeferredRemoteSceneMutation) => void;
  }): void {
    this.activePageId = bindings.activePageId;
    this.tileMerger.setLocalContext(this.localActorId, bindings.activePageId);
    if (bindings.isLocalPenDown) this.isLocalPenDownFn = bindings.isLocalPenDown;
    if (bindings.getWebGpuCanvasHandle) this.getWebGpuCanvasHandleFn = bindings.getWebGpuCanvasHandle;
    if (bindings.onRemoteSceneMutation) this.onRemoteSceneMutationFn = bindings.onRemoteSceneMutation;
    if (bindings.liveSocket !== undefined && bindings.liveSocket !== this.liveSocket) {
      this.liveSocket?.off(STUDIO_STROKES_TSCR_SIO_EVENT, this.boundOnSioTscr);
      this.liveSocket = bindings.liveSocket;
      if (!this.closed && this.liveSocket) {
        this.liveSocket.on(STUDIO_STROKES_TSCR_SIO_EVENT, this.boundOnSioTscr);
      }
    }
  }

  get isWebSocketOpen(): boolean {
    return this.ws !== null && this.ws.readyState === 1;
  }

  getStats(): RemoteTscrTileMergerTelemetry & {
    readonly wsSentFrames: number;
    readonly httpFallbackBatches: number;
    readonly pendingDeferredSceneCount: number;
  } {
    return {
      ...this.tileMerger.getTelemetry(),
      wsSentFrames: this.wsSentFrames,
      httpFallbackBatches: this.httpFallbackBatches,
      pendingDeferredSceneCount: this.deferredAdded.length + this.deferredRemoved.size,
    };
  }

  /**
   * 확정된 로컬 `DrawEl[]` 스트로크 배치를 `TSCR[TSHB]` 바이너리 프레임으로 즉시 송신한다.
   * WebSocket이 열려 있으면 무헤더 바이너리 프레임으로 직송하고, 닫혀 있으면 HTTP WAL 큐로 폴백한다.
   */
  async publishCommittedBatch(input: StudioStrokeSyncBatchInput): Promise<"ws-tscr" | "http-tshb" | "empty"> {
    const encoded = encodeDrawElementsToTshbBatch(input, this.nowFn);
    if (!encoded) return "empty";

    const tscrFrame = encodeTscrStrokeEnvelope(encoded.tshbBytes);
    if (this.isWebSocketOpen && this.ws) {
      try {
        this.ws.send(tscrFrame);
        this.wsSentFrames += 1;
        return "ws-tscr";
      } catch {
        // 전송 실패 시 즉시 아래 HTTP WAL 오프라인 복구 경로로 폴백
      }
    }

    if (this.liveSocket && this.liveSocket.connected) {
      try {
        const copy = new Uint8Array(tscrFrame.byteLength);
        copy.set(tscrFrame);
        this.liveSocket.emit(STUDIO_STROKES_TSCR_SIO_EVENT, {
          workId: input.roomId,
          data: copy.buffer,
        });
      } catch {
        // Socket.IO 보조 릴레이 실패는 무시하고 HTTP 정본 커밋을 수행
      }
    }

    this.httpFallbackBatches += 1;
    await this.httpClient.syncCommittedBatch(input);
    return "http-tshb";
  }

  /**
   * 로컬 Undo 확정 시 `TSCR[TSHT]` 무JSON 바이너리 Tombstone을 즉시 브로드캐스트한다.
   */
  async publishUndoTombstone(input: {
    readonly materialDomainId: string;
    readonly strokeId: string;
    readonly fencingEpoch?: number;
  }): Promise<"ws-tscr" | "http-delete"> {
    this.tombstoneLogicalCounter = (this.tombstoneLogicalCounter + 1) & 0xffff;
    const hlcPacked = packHlc64(this.nowFn(), this.tombstoneLogicalCounter);
    const tsht = encodeTshtStrokeTombstone({
      fencingEpoch: input.fencingEpoch ?? 0,
      hlcPacked,
      actorId: this.localActorId,
      materialDomainId: input.materialDomainId,
      strokeId: input.strokeId,
    });
    const tscrFrame = encodeTscrStrokeEnvelope(tsht);

    if (this.isWebSocketOpen && this.ws) {
      try {
        this.ws.send(tscrFrame);
        this.wsSentFrames += 1;
        return "ws-tscr";
      } catch {
        // 폴백 진행
      }
    }

    await this.httpClient.sendUndoStrokeTombstone({
      roomId: this.roomId,
      materialDomainId: input.materialDomainId,
      strokeId: input.strokeId,
      actorKey: this.actorKey,
      fencingEpoch: input.fencingEpoch,
    });
    return "http-delete";
  }

  /**
   * 원격 동료의 `TSCR` 바이너리 프레임을 즉시 로컬 `64KB` CoW/WebGPU 타일 캐시에 반영한다.
   */
  ingestInboundTscrBytes(rawSource: ArrayBuffer | Uint8Array): RemoteTscrTileMergePatch | null {
    if (this.closed) return null;
    try {
      const patch = this.tileMerger.ingestTscrBinaryFrame(rawSource);
      if (patch.replayMode === "noop") return patch;

      const penDown = this.isLocalPenDownFn();
      this.tileMerger.syncToWebGpuCanvasIfIdle(this.getWebGpuCanvasHandleFn(), penDown, patch);
      this.onTilePatchMergedFn?.(patch);

      if (patch.addedDrawElements.length > 0 || patch.removedStrokeIds.length > 0) {
        if (penDown) {
          for (const el of patch.addedDrawElements) this.deferredAdded.push(el);
          for (const id of patch.removedStrokeIds) this.deferredRemoved.add(id);
        } else {
          this.onRemoteSceneMutationFn?.({
            addedDrawElements: patch.addedDrawElements,
            removedStrokeIds: patch.removedStrokeIds,
          });
        }
      }
      return patch;
    } catch {
      // 손상된 외부 바이너리 프레임은 Fail-Closed로 즉시 폐기해 렌더러 상태를 보호한다.
      return null;
    }
  }

  /** 로컬 펜 리프트 직후 호출되어 필기 도중 보류됐던 원격 확정 획·Tombstone을 한 번에 문서로 합류시킨다. */
  flushDeferredPenUpPatches(): DeferredRemoteSceneMutation | null {
    if (this.deferredAdded.length === 0 && this.deferredRemoved.size === 0) {
      return null;
    }
    const removedSet = new Set(this.deferredRemoved);
    const added = this.deferredAdded.filter((el) => !removedSet.has(el.id));
    const removed = [...removedSet];
    this.deferredAdded.length = 0;
    this.deferredRemoved.clear();

    const mutation: DeferredRemoteSceneMutation = {
      addedDrawElements: added,
      removedStrokeIds: removed,
    };
    this.onRemoteSceneMutationFn?.(mutation);
    return mutation;
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.liveSocket?.off(STUDIO_STROKES_TSCR_SIO_EVENT, this.boundOnSioTscr);
    if (this.ws) {
      const s = this.ws;
      this.ws = null;
      s.onopen = null;
      s.onmessage = null;
      s.onclose = null;
      s.onerror = null;
      try {
        s.close(1000, "room-closed");
      } catch {
        // ignore close race
      }
    }
    this.deferredAdded.length = 0;
    this.deferredRemoved.clear();
  }
}

let activeSharedStream: StudioTscrBidirectionalStream | null = null;

export function ensureStudioLiveTscrBidirectionalStream(
  options: StudioTscrBidirectionalStreamOptions,
): StudioTscrBidirectionalStream {
  if (
    activeSharedStream &&
    (activeSharedStream.roomId !== options.roomId ||
      activeSharedStream.actorKey !== options.actorKey)
  ) {
    activeSharedStream.close();
    activeSharedStream = null;
  }
  if (!activeSharedStream) {
    activeSharedStream = new StudioTscrBidirectionalStream(options);
    activeSharedStream.connect();
  } else {
    activeSharedStream.updateEditorBindings({
      activePageId: options.activePageId,
      liveSocket: options.liveSocket,
      isLocalPenDown: options.isLocalPenDown,
      getWebGpuCanvasHandle: options.getWebGpuCanvasHandle,
      onRemoteSceneMutation: options.onRemoteSceneMutation,
    });
  }
  return activeSharedStream;
}

export function closeSharedStudioTscrBidirectionalStream(expectedRoomId?: string): void {
  if (!activeSharedStream) return;
  if (expectedRoomId && activeSharedStream.roomId !== expectedRoomId) return;
  activeSharedStream.close();
  activeSharedStream = null;
}

export function publishOrEnqueueStudioStrokesTscr(input: StudioStrokeSyncBatchInput): void {
  if (input.strokes.length === 0) return;
  if (
    activeSharedStream &&
    activeSharedStream.roomId === input.roomId &&
    activeSharedStream.actorKey === input.actorKey
  ) {
    activeSharedStream.flushDeferredPenUpPatches();
    void activeSharedStream.publishCommittedBatch(input).catch(() => undefined);
    return;
  }
  if (typeof fetch === "function") {
    void getSharedStudioTsh1StrokeSyncClient()
      .syncCommittedBatch(input)
      .catch(() => undefined);
  }
}
