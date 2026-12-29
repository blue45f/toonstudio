/**
 * 오프스크린 WebGPU 캔버스 워커 <-> 메인 스레드 호스트 브리지 공유 RPC 계약,
 * 스트로크 단위 DOMRect 캐시 기반 무할당(0 B/event, 0 리플로/move) 240Hz 포인터 코얼레싱 샘플러 풀,
 * OPFS 슬랩 익스텐트 로더.
 */

import { COW_PAGE_SIZE_BYTES } from "./studio-cow-tile-snapshot-store";
import type { StudioPlanarZigZagStrokeCodec } from "./studio-hlc-planar-stroke-codec";
import type { BrowserOffscreenBackendDiagnostics } from "./studio-browser-webgpu-offscreen-backend";
import type {
  OffscreenRenderTelemetrySnapshot, RenderViewportRectPx, TargetRefreshHz,
} from "./studio-offscreen-wgsl-cow-render-loop";
import type {
  NativeCanvasPointerEventLike, NativePointerSampleLike,
} from "./studio-sab-spsc-pointer-ring";
import type { OpfsSyncExtentLike } from "./studio-sqlite-opfs-cow-checkpointer";
import type {
  RemoteWireStrokeMergeOutcome, WorkerOrchestratorStats,
} from "./studio-spsc-worker-input-orchestrator";

export interface ExtremeOffscreenHostBridgeOptions {
  readonly canvas: HTMLCanvasElement;
  readonly hudElement?: HTMLElement | null;
  readonly manuscriptId?: string;
  readonly tabId?: string;
  readonly canvasWidthPx?: number;
  readonly canvasHeightPx?: number;
  readonly initialViewport?: RenderViewportRectPx;
  readonly targetHz?: TargetRefreshHz;
  readonly initialRgba?: number;
}

export interface ExtremeBridgeReadySummary {
  readonly gpu: BrowserOffscreenBackendDiagnostics;
  readonly opfsBackendKind: "opfs-sync-access" | "memory-extent";
  readonly sharedZeroCopy: boolean;
  readonly rehydratedBootGeneration?: number;
}

export interface ExtremeWorkerInitCommand {
  readonly type: "init";
  readonly requestId: number;
  readonly canvas: OffscreenCanvas | null;
  readonly sharedPresentBuffer?: SharedArrayBuffer | null;
  readonly surfaceWidthPx: number;
  readonly surfaceHeightPx: number;
  readonly ringBuffer: SharedArrayBuffer | ArrayBuffer;
  readonly sharedZeroCopy: boolean;
  readonly manuscriptId: string;
  readonly tabId: string;
  readonly canvasWidthPx: number;
  readonly canvasHeightPx: number;
  readonly viewport: RenderViewportRectPx;
  readonly targetHz: TargetRefreshHz;
}

export type ExtremeWorkerCommand =
  | ExtremeWorkerInitCommand
  | { readonly type: "set-tool"; readonly brushId: number; readonly layerSlot: number; readonly rgba: number }
  | { readonly type: "fallback-pointer"; readonly phase: "down" | "move" | "up" | "cancel"; readonly sample: NativePointerSampleLike }
  | { readonly type: "set-viewport"; readonly requestId: number; readonly viewport: RenderViewportRectPx }
  | { readonly type: "set-refresh-hz"; readonly requestId: number; readonly targetHz: TargetRefreshHz }
  | { readonly type: "query-diagnostics"; readonly requestId: number; readonly sampleX?: number; readonly sampleY?: number }
  | { readonly type: "simulate-device-loss"; readonly requestId: number; readonly sampleX?: number; readonly sampleY?: number }
  | { readonly type: "clear-canvas"; readonly requestId: number }
  | { readonly type: "undo"; readonly requestId: number }
  | { readonly type: "redo"; readonly requestId: number }
  | { readonly type: "replay-remote-stroke"; readonly requestId: number; readonly wire: Uint8Array }
  | { readonly type: "simulate-peer-stroke"; readonly requestId: number; readonly rgba?: number; readonly y?: number }
  | { readonly type: "dispose"; readonly requestId: number };

export interface ExtremePeerStrokeDrillResult extends RemoteWireStrokeMergeOutcome {
  readonly wireBytes: number;
}

export interface ExtremeWorkerDiagnosticsPayload {
  readonly sharedZeroCopy: boolean;
  readonly opfsBackendKind: "opfs-sync-access" | "memory-extent";
  readonly rehydratedBootGeneration: number;
  readonly gpu: BrowserOffscreenBackendDiagnostics;
  readonly atlasCrc32: number | null;
  readonly gpuSamplePixel: readonly [number, number, number, number];
  readonly orchestrator: WorkerOrchestratorStats;
  readonly renderLoop: OffscreenRenderTelemetrySnapshot;
  readonly lastWireStrokeBytes: number;
  readonly activeGpuResourceCount: number;
  readonly destroyedGpuResourceCount: number;
  readonly zeroCowSlabLeakVerified: boolean;
}

export interface ExtremeDeviceLossDrillResult {
  readonly preLossAtlasCrc32: number | null;
  readonly postRecoveryAtlasCrc32: number | null;
  readonly crcParityMatched: boolean | null;
  readonly rehydratedTiles: number;
  readonly recoveryFrames: number;
  readonly postRecoverySamplePixel: readonly [number, number, number, number];
  readonly gpu: BrowserOffscreenBackendDiagnostics;
  readonly zeroCowSlabLeakVerified: boolean;
}

interface MutablePointerSample {
  offsetX: number; offsetY: number; pressure: number;
  tiltX: number; tiltY: number; twist: number; timeStamp: number; pointerId: number;
}

const COALESCED_POOL_CAP = 64;
const PREDICTED_POOL_CAP = 16;

function createEmptyMutableSample(): MutablePointerSample {
  return { offsetX: 0, offsetY: 0, pressure: 0.5, tiltX: 0, tiltY: 0, twist: 0, timeStamp: 0, pointerId: 0 };
}

function writeRelativeSampleInto(
  ev: PointerEvent, rectLeft: number, rectTop: number, scaleX: number, scaleY: number,
  surfaceW: number, surfaceH: number, vpX: number, vpY: number, out: MutablePointerSample,
): MutablePointerSample {
  const lx = Math.max(0, Math.min(surfaceW - 1, (ev.clientX - rectLeft) * scaleX));
  const ly = Math.max(0, Math.min(surfaceH - 1, (ev.clientY - rectTop) * scaleY));
  const rawP = Number.isFinite(ev.pressure) && ev.pressure > 0
    ? ev.pressure
    : (ev.pointerType === "mouse" || ev.pointerType === "touch" ? 0.65 : 0.5);
  out.offsetX = vpX + lx;
  out.offsetY = vpY + ly;
  out.pressure = rawP < 0.05 ? 0.05 : rawP > 1 ? 1 : rawP;
  out.tiltX = Number.isFinite(ev.tiltX) ? ev.tiltX : 0;
  out.tiltY = Number.isFinite(ev.tiltY) ? ev.tiltY : 0;
  out.twist = Number.isFinite(ev.twist) ? ev.twist : 0;
  out.timeStamp = Number.isFinite(ev.timeStamp) ? ev.timeStamp : performance.now();
  out.pointerId = ev.pointerId;
  return out;
}

/** pointerdown 시점 DOMRect 지오메트리를 캐싱해 240Hz pointermove 중 동기 레이아웃 판독을 0회로 제거한다. */
export class ZeroAllocCanvasPointerCoalescer {
  private readonly singleScratch = createEmptyMutableSample();
  private readonly moveBaseScratch = createEmptyMutableSample();
  private readonly coalescedPool: MutablePointerSample[] = Array.from({ length: COALESCED_POOL_CAP }, createEmptyMutableSample);
  private readonly predictedPool: MutablePointerSample[] = Array.from({ length: PREDICTED_POOL_CAP }, createEmptyMutableSample);
  private readonly coalescedSlice: MutablePointerSample[] = [];
  private readonly predictedSlice: MutablePointerSample[] = [];
  public readonly moveEventView: NativeCanvasPointerEventLike;

  private cachedCanvas: HTMLCanvasElement | null = null;
  private cachedCw = 0;
  private cachedCh = 0;
  private rectLeft = 0;
  private rectTop = 0;
  private scaleX = 1;
  private scaleY = 1;
  private layoutValid = false;

  public constructor() {
    this.moveEventView = Object.assign(this.moveBaseScratch, {
      getCoalescedEvents: () => this.coalescedSlice,
      getPredictedEvents: () => this.predictedSlice,
    });
  }

  public invalidateLayout(): void {
    this.layoutValid = false;
  }

  private refreshLayout(canvas: HTMLCanvasElement): void {
    const rect = canvas.getBoundingClientRect();
    const cw = Math.max(1, canvas.width), ch = Math.max(1, canvas.height);
    this.cachedCanvas = canvas;
    this.cachedCw = cw;
    this.cachedCh = ch;
    this.rectLeft = rect.left;
    this.rectTop = rect.top;
    this.scaleX = rect.width > 0 ? cw / rect.width : 1;
    this.scaleY = rect.height > 0 ? ch / rect.height : 1;
    this.layoutValid = true;
  }

  private ensureLayout(canvas: HTMLCanvasElement): void {
    if (!this.layoutValid || this.cachedCanvas !== canvas || canvas.width !== this.cachedCw || canvas.height !== this.cachedCh) {
      this.refreshLayout(canvas);
    }
  }

  public sampleSingle(ev: PointerEvent, canvas: HTMLCanvasElement, vpX: number, vpY: number): NativePointerSampleLike {
    this.ensureLayout(canvas);
    return writeRelativeSampleInto(
      ev, this.rectLeft, this.rectTop, this.scaleX, this.scaleY,
      this.cachedCw, this.cachedCh, vpX, vpY, this.singleScratch,
    );
  }

  public sampleCoalescedMove(ev: PointerEvent, canvas: HTMLCanvasElement, vpX: number, vpY: number): NativeCanvasPointerEventLike {
    this.ensureLayout(canvas);
    const left = this.rectLeft, top = this.rectTop, sx = this.scaleX, sy = this.scaleY, cw = this.cachedCw, ch = this.cachedCh;
    const base = writeRelativeSampleInto(ev, left, top, sx, sy, cw, ch, vpX, vpY, this.moveBaseScratch);
    const cRaw = typeof ev.getCoalescedEvents === "function" ? ev.getCoalescedEvents() : null;
    if (cRaw && cRaw.length > 0) {
      const cLen = Math.min(cRaw.length, COALESCED_POOL_CAP);
      this.coalescedSlice.length = cLen;
      for (let i = 0; i < cLen; i += 1) {
        this.coalescedSlice[i] = writeRelativeSampleInto(cRaw[i]!, left, top, sx, sy, cw, ch, vpX, vpY, this.coalescedPool[i]!);
      }
    } else {
      this.coalescedSlice.length = 1;
      this.coalescedSlice[0] = base;
    }
    const pRaw = typeof ev.getPredictedEvents === "function" ? ev.getPredictedEvents() : null;
    const pLen = pRaw ? Math.min(pRaw.length, PREDICTED_POOL_CAP) : 0;
    this.predictedSlice.length = pLen;
    for (let j = 0; j < pLen; j += 1) {
      this.predictedSlice[j] = writeRelativeSampleInto(pRaw![j]!, left, top, sx, sy, cw, ch, vpX, vpY, this.predictedPool[j]!);
    }
    return this.moveEventView;
  }
}

interface SyncAccessHandleLike {
  write(buf: Uint8Array, options?: { at?: number }): number;
  read(buf: Uint8Array, options?: { at?: number }): number;
  flush(): void;
  getSize(): number;
  close(): void;
}

export async function openOpfsOrMemoryExtent(manuscriptId: string): Promise<{
  extent: OpfsSyncExtentLike;
  kind: "opfs-sync-access" | "memory-extent";
  close(): void;
}> {
  try {
    const storage = globalThis.navigator?.storage as (StorageManager & { getDirectory?: () => Promise<FileSystemDirectoryHandle> }) | undefined;
    if (typeof storage?.getDirectory === "function") {
      const root = await storage.getDirectory();
      const dir = await root.getDirectoryHandle("toonstudio-cow-slabs", { create: true });
      const safeName = manuscriptId.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 48) || "default";
      const file = await dir.getFileHandle(`${safeName}.slab`, { create: true });
      const createSync = (file as FileSystemFileHandle & { createSyncAccessHandle?: () => Promise<SyncAccessHandleLike> }).createSyncAccessHandle;
      if (typeof createSync === "function") {
        const handle = await createSync.call(file);
        return {
          kind: "opfs-sync-access",
          extent: {
            writeAtOffset: (off, src) => handle.write(src, { at: off }),
            readAtOffset: (off, dst) => handle.read(dst, { at: off }),
            flush: () => handle.flush(),
            getSizeBytes: () => handle.getSize(),
          },
          close: () => { try { handle.close(); } catch { /* ignore */ } },
        };
      }
    }
  } catch { /* fall back to deterministic in-worker memory extent */ }

  const mem = new Uint8Array(64 * COW_PAGE_SIZE_BYTES);
  return {
    kind: "memory-extent",
    extent: {
      writeAtOffset(off, src) {
        if (off + src.byteLength <= mem.byteLength) mem.set(src, off);
        return src.byteLength;
      },
      readAtOffset(off, dst) {
        if (off + dst.byteLength <= mem.byteLength) dst.set(mem.subarray(off, off + dst.byteLength));
        return dst.byteLength;
      },
      flush() {},
      getSizeBytes: () => mem.byteLength,
    },
    close() {},
  };
}

export function encodeSyntheticPeerWire(
  codec: StudioPlanarZigZagStrokeCodec, rgba: number, yPx: number, seq: number,
): Uint8Array {
  const n = 24;
  const x = new Float64Array(n), y = new Float64Array(n), pressure = new Float64Array(n);
  const tiltX = new Float64Array(n), tiltY = new Float64Array(n), dtMs = new Float64Array(n);
  for (let i = 0; i < n; i += 1) {
    x[i] = 52 + (72 * i) / (n - 1);
    y[i] = yPx;
    pressure[i] = 0.84;
    tiltX[i] = 14;
    tiltY[i] = -6;
    dtMs[i] = i === 0 ? 0 : 4.167;
  }
  return codec.encodeStroke({
    strokeId: `peer-busan-${seq}`, layerId: "lyr-0", brushId: 1, rgba,
    hlc: { wallMs: Date.now() + 5, logical: seq, nodeId: "peer-busan-02" },
    points: { count: n, x, y, pressure, tiltX, tiltY, dtMs },
  });
}
