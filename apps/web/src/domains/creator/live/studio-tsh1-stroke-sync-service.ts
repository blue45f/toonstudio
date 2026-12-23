/**
 * 실서비스 `StudioCuttoonEditor` 지연 스트로크 확정(`DrawEl[]`) <-> Rust Core API(`/api/studio/strokes/tsh1`)
 * 및 `toonstudio-rust-db` HLC WAL 간 `TSH1`/`TSHB` 무JSON 바이너리 동기화 서비스.
 *
 * - 재사용 가능한 `StudioSpscStylusRing` 및 고정 크기 `Float64Array` / `Uint8Array` 스크래치를 통해
 *   매 획 확정 시 힙 배열 재할당을 억제한다.
 * - V10 극한 프리셋(`findBrushStudioExtremeKm38PresetSpec`) 또는 `applyOneEuro: true` 지정 시
 *   WASM64 `filter1EuroCatmullRom`(`1-Euro + C2 원심 스플라인`) 정제를 거쳐 `TSH1` 2차 평면 `ZigZag-LEB128`로 인코딩한다.
 * - 다중 획 배치를 단일 `TSHB` 바이너리 프레임으로 묶어 1회 HTTP `POST`로 전송하며,
 *   네트워크 단절 시 상한(128개 배치) 오프라인 큐에 보존한 뒤 자동 재전송한다.
 */

import {
  compressBinaryPayloadIfSmaller,
  decompressBinaryPayloadBounded,
  type CompressedBinaryPayload,
} from "./studio-binary-payload-compression";
import { studioBinaryStrokeSyncEnabled } from "./studio-binary-stroke-sync-feature";
import {
  BRUSH_XYTP_STRIDE,
  createOneEuroCentripetalConfig,
  decodeHlcStrokeLeb128SoA,
  decodeTshbStrokeBatch,
  encodeHlcStrokeLeb128SoA,
  encodeTshbStrokeBatch,
  getStudioBrushWorkflowWasm64,
  HLC_STROKE_CRC_BYTES,
  HLC_STROKE_HEADER_BYTES,
  packHlc64,
  StudioSpscStylusRing,
  type TshbStrokeBatchItem,
} from "@toonstudio/studio-brush-platform";

import { findBrushStudioExtremeKm38PresetSpec } from "../brush/stroke-sandbox/brush-studio-recipe-catalog-extreme-km38";
import type { DrawEl } from "../studio-element-model";

export const STUDIO_STROKES_TSH1_ENDPOINT = "/api/studio/strokes/tsh1" as const;
const MAX_OFFLINE_QUEUED_BATCHES = 128;

export interface StudioStrokeSyncBatchInput {
  readonly roomId: string;
  readonly pageId: string;
  readonly actorKey: string;
  readonly strokes: readonly DrawEl[];
  readonly fencingEpoch?: number;
  readonly layerKind?: "storyboard" | "lineart" | "coloring" | "lettering" | "bg3d";
  readonly applyOneEuro?: boolean;
}

export interface StudioStrokeSyncServerReceipt {
  readonly roomId: string;
  readonly materialDomainId: string;
  readonly wireFormat: "tsh1" | "tshb";
  readonly ingestedCount: number;
  readonly totalSamples: number;
  readonly committedWalRecords: number;
  readonly orderedDomainCount: number;
  readonly stateVersion: number;
  readonly canonicalDigestHex: string;
  readonly durableFileBacked?: boolean;
}

export interface DecodedDomainStrokeReplay {
  readonly strokeId: string;
  readonly materialDomainId: string;
  readonly fencingEpoch: bigint;
  readonly actorId: number;
  readonly hlcPacked: bigint;
  readonly flags: number;
  readonly sampleCount: number;
  readonly points: number[];
  readonly pressures: number[];
}

export function deriveDeterministicActorIdU32(actorKey: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < actorKey.length; i += 1) {
    h = Math.imul(h ^ actorKey.charCodeAt(i), 0x01000193);
  }
  const u = h >>> 0;
  return u === 0 ? 1 : u;
}

function resolveMaterialDomainId(pageId: string, stroke: DrawEl): string {
  const safePage = pageId.replace(/[^A-Za-z0-9._:@/-]/gu, "_") || "page-0";
  const rawBrush =
    typeof (stroke as DrawEl & { brushStudioRecipeId?: unknown }).brushStudioRecipeId === "string"
      ? ((stroke as DrawEl & { brushStudioRecipeId?: string }).brushStudioRecipeId ?? stroke.brush)
      : stroke.brush;
  const spec = findBrushStudioExtremeKm38PresetSpec(rawBrush);
  const family = spec ? `km38-${spec.qualityGoal}` : "ink";
  return `${safePage}:${family}`.slice(0, 160);
}

class ZeroAllocStrokeCodecScratch {
  readonly spscRing = new StudioSpscStylusRing(4096);
  inXytp = new Float64Array(2048 * BRUSH_XYTP_STRIDE);
  filteredXytp = new Float64Array(4096 * BRUSH_XYTP_STRIDE);
  tsh1Out = new Uint8Array(65_536);
  private logicalCounter = 0;
  private lastWallMs = 0;

  nextHlc64(nowMs: number): bigint {
    const wall = Math.max(this.lastWallMs, Math.trunc(nowMs));
    if (wall === this.lastWallMs) {
      this.logicalCounter = (this.logicalCounter + 1) & 0xffff;
    } else {
      this.lastWallMs = wall;
      this.logicalCounter = 0;
    }
    return packHlc64(wall, this.logicalCounter);
  }

  ensureSampleCapacity(pointCount: number): void {
    const neededIn = pointCount * BRUSH_XYTP_STRIDE;
    if (this.inXytp.length < neededIn) {
      let cap = this.inXytp.length;
      while (cap < neededIn) cap *= 2;
      this.inXytp = new Float64Array(cap);
    }
    const neededFiltered = Math.max(1024, pointCount * 8) * BRUSH_XYTP_STRIDE;
    if (this.filteredXytp.length < neededFiltered) {
      let cap = this.filteredXytp.length;
      while (cap < neededFiltered) cap *= 2;
      this.filteredXytp = new Float64Array(cap);
    }
    const neededBytes = HLC_STROKE_HEADER_BYTES + HLC_STROKE_CRC_BYTES + pointCount * 64 + 1024;
    if (this.tsh1Out.byteLength < neededBytes) {
      let cap = this.tsh1Out.byteLength;
      while (cap < neededBytes) cap *= 2;
      this.tsh1Out = new Uint8Array(cap);
    }
  }
}

const SHARED_SCRATCH = new ZeroAllocStrokeCodecScratch();

/**
 * 확정된 `DrawEl[]` 자유곡선 획들을 SPSC 링 + (선택적 WASM64 `1-Euro C2 원심`) +
 * `TSH1` 2차 차분 `ZigZag-LEB128`로 인코딩한 뒤 단일 `TSHB` 멀티 스트로크 바이너리 배치로 패킹한다.
 */
export function encodeDrawElementsToTshbBatch(
  input: StudioStrokeSyncBatchInput,
  nowFn: () => number = Date.now,
): {
  readonly tshbBytes: Uint8Array;
  readonly primaryDomainId: string;
  readonly encodedStrokeCount: number;
  readonly totalSamples: number;
} | null {
  const actorId = deriveDeterministicActorIdU32(input.actorKey);
  const fencingEpoch = Math.max(0, Math.trunc(input.fencingEpoch ?? 0));
  const batchItems: TshbStrokeBatchItem[] = [];
  let primaryDomainId = `${input.pageId.replace(/[^A-Za-z0-9._:@/-]/gu, "_") || "page-0"}:ink`;
  let totalSamples = 0;

  for (let sIdx = 0; sIdx < input.strokes.length; sIdx += 1) {
    const stroke = input.strokes[sIdx]!;
    if (stroke.type !== "draw" || (stroke.kind ?? "freehand") !== "freehand") continue;
    const pts = stroke.points;
    const pointCount = Math.floor(pts.length / 2);
    if (pointCount <= 0) continue;

    SHARED_SCRATCH.ensureSampleCapacity(pointCount);
    const pressures = stroke.pressures;
    const baseWallMs = nowFn();

    // 4096 이하 샘플은 64B 캐시라인 분리형 SPSC 링을 경유하고, 초장거리 획은 선형 스크래치에 직접 적재
    let loadedCount = 0;
    if (pointCount <= SHARED_SCRATCH.spscRing.capacity) {
      SHARED_SCRATCH.spscRing.reset();
      for (let i = 0; i < pointCount; i += 1) {
        const px = pts[i * 2]!;
        const py = pts[i * 2 + 1]!;
        if (!Number.isFinite(px) || !Number.isFinite(py)) continue;
        const pr = pressures && i < pressures.length && Number.isFinite(pressures[i]!) ? pressures[i]! : 0.5;
        SHARED_SCRATCH.spscRing.pushSample(px, py, i * (1000 / 240), pr);
      }
      loadedCount = SHARED_SCRATCH.spscRing.drainToInterleavedXytp(SHARED_SCRATCH.inXytp, pointCount);
    } else {
      for (let i = 0; i < pointCount; i += 1) {
        const px = pts[i * 2]!;
        const py = pts[i * 2 + 1]!;
        if (!Number.isFinite(px) || !Number.isFinite(py)) continue;
        const pr = pressures && i < pressures.length && Number.isFinite(pressures[i]!) ? pressures[i]! : 0.5;
        const dst = loadedCount * BRUSH_XYTP_STRIDE;
        SHARED_SCRATCH.inXytp[dst] = px;
        SHARED_SCRATCH.inXytp[dst + 1] = py;
        SHARED_SCRATCH.inXytp[dst + 2] = i * (1000 / 240);
        SHARED_SCRATCH.inXytp[dst + 3] = Math.min(1, Math.max(0, pr));
        loadedCount += 1;
      }
    }
    if (loadedCount <= 0) continue;

    const recipeId =
      typeof (stroke as DrawEl & { brushStudioRecipeId?: unknown }).brushStudioRecipeId === "string"
        ? (stroke as DrawEl & { brushStudioRecipeId?: string }).brushStudioRecipeId
        : stroke.brush;
    const extremeSpec = findBrushStudioExtremeKm38PresetSpec(recipeId);
    const wasm64 = getStudioBrushWorkflowWasm64();

    let sourceBuf = SHARED_SCRATCH.inXytp;
    let finalSampleCount = loadedCount;
    let flags = stroke.mode === "eraser" ? 1 : 0;

    if ((input.applyOneEuro === true || extremeSpec !== null) && wasm64 && loadedCount >= 3) {
      const cfg = createOneEuroCentripetalConfig(
        extremeSpec?.extremeContract.stabilizerStrength01 ?? 0.64,
        { maxChordErrorPx: extremeSpec?.extremeContract.maxSplineChordErrorPx ?? 0.025 },
      );
      const written = wasm64.filter1EuroCatmullRom(
        SHARED_SCRATCH.inXytp,
        loadedCount,
        cfg,
        SHARED_SCRATCH.filteredXytp,
      );
      if (written > 0) {
        sourceBuf = SHARED_SCRATCH.filteredXytp;
        finalSampleCount = written;
        flags |= 2; // bit 1: WASM64 1-Euro C2 subdivided
      }
    }

    SHARED_SCRATCH.ensureSampleCapacity(finalSampleCount);
    const hlcPacked = SHARED_SCRATCH.nextHlc64(baseWallMs);
    const tsh1Len = encodeHlcStrokeLeb128SoA(
      hlcPacked,
      actorId,
      flags,
      sourceBuf,
      finalSampleCount,
      SHARED_SCRATCH.tsh1Out,
    );
    const domainId = resolveMaterialDomainId(input.pageId, stroke);
    if (batchItems.length === 0) primaryDomainId = domainId;
    const safeStrokeId = stroke.id.replace(/[^A-Za-z0-9._:@/-]/gu, "_").slice(0, 160);

    batchItems.push({
      materialDomainId: domainId,
      strokeId: safeStrokeId,
      fencingEpoch,
      tsh1Bytes: SHARED_SCRATCH.tsh1Out.slice(0, tsh1Len),
    });
    totalSamples += finalSampleCount;
  }

  if (batchItems.length === 0) return null;
  return {
    tshbBytes: encodeTshbStrokeBatch(batchItems, 0),
    primaryDomainId,
    encodedStrokeCount: batchItems.length,
    totalSamples,
  };
}

interface QueuedBinaryUpload {
  readonly url: string;
  payload: CompressedBinaryPayload;
  compactionAttempted: boolean;
}

export interface StudioOfflineQueueMemoryStats {
  readonly queuedBatches: number;
  readonly storedBytes: number;
  readonly originalBytes: number;
  readonly compressedCount: number;
}

export interface StudioTsh1StrokeSyncClientOptions {
  readonly baseUrl?: string;
  readonly fetchFn?: typeof fetch;
  readonly nowFn?: () => number;
  readonly authHeaderToken?: string;
}

export class StudioTsh1StrokeSyncClient {
  private readonly baseUrl: string;
  private readonly fetchFn: typeof fetch;
  private readonly nowFn: () => number;
  private readonly authHeaderToken: string | undefined;
  private readonly offlineQueue: QueuedBinaryUpload[] = [];
  private inflightFlush: Promise<StudioStrokeSyncServerReceipt | null> | null = null;

  constructor(options: StudioTsh1StrokeSyncClientOptions = {}) {
    this.baseUrl = (options.baseUrl ?? "").replace(/\/+$/u, "");
    this.fetchFn = options.fetchFn ?? ((...args) => globalThis.fetch(...args));
    this.nowFn = options.nowFn ?? Date.now;
    this.authHeaderToken = options.authHeaderToken;
  }

  get queuedBatchCount(): number {
    return this.offlineQueue.length;
  }

  getOfflineQueueMemoryStats(): StudioOfflineQueueMemoryStats {
    let storedBytes = 0;
    let originalBytes = 0;
    let compressedCount = 0;
    for (const entry of this.offlineQueue) {
      storedBytes += entry.payload.bytes.byteLength;
      originalBytes += entry.payload.originalBytes;
      if (entry.payload.encoding === "deflate-raw") {
        compressedCount += 1;
      }
    }
    return {
      queuedBatches: this.offlineQueue.length,
      storedBytes,
      originalBytes,
      compressedCount,
    };
  }

  private buildHeaders(contentType?: string): Record<string, string> {
    const headers: Record<string, string> = {
      "x-toonstudio-csrf": "1",
    };
    if (contentType) headers["content-type"] = contentType;
    if (this.authHeaderToken) headers["x-user-id"] = this.authHeaderToken;
    return headers;
  }

  async syncCommittedBatch(
    input: StudioStrokeSyncBatchInput,
  ): Promise<StudioStrokeSyncServerReceipt | null> {
    const encoded = encodeDrawElementsToTshbBatch(input, this.nowFn);
    if (!encoded) return null;

    return this.syncEncodedCommittedBatch(input, encoded);
  }

  async syncEncodedCommittedBatch(
    input: StudioStrokeSyncBatchInput,
    encoded: { readonly primaryDomainId: string; readonly tshbBytes: Uint8Array },
  ): Promise<StudioStrokeSyncServerReceipt | null> {
    const params = new URLSearchParams({
      roomId: input.roomId,
      materialDomainId: encoded.primaryDomainId,
      fencingEpoch: String(Math.max(0, Math.trunc(input.fencingEpoch ?? 0))),
      layerKind: input.layerKind ?? "coloring",
    });
    const url = `${this.baseUrl}${STUDIO_STROKES_TSH1_ENDPOINT}?${params.toString()}`;
    this.enqueueUpload({
      url,
      payload: {
        encoding: "raw",
        bytes: encoded.tshbBytes,
        originalBytes: encoded.tshbBytes.byteLength,
      },
      compactionAttempted: false,
    });
    return this.flushOfflineQueue();
  }

  private enqueueUpload(entry: QueuedBinaryUpload): void {
    if (this.offlineQueue.length >= MAX_OFFLINE_QUEUED_BATCHES) {
      this.offlineQueue.shift();
    }
    this.offlineQueue.push(entry);
  }

  private async compactOfflineQueueEntries(): Promise<void> {
    for (;;) {
      const pending = this.offlineQueue.find(
        (entry) => entry.payload.encoding === "raw" && !entry.compactionAttempted,
      );
      if (!pending) break;
      pending.compactionAttempted = true;
      const sourceBytes = pending.payload.bytes;
      const compacted = await compressBinaryPayloadIfSmaller(sourceBytes);
      if (pending.payload.bytes === sourceBytes) {
        pending.payload = compacted;
      }
    }
  }

  async flushOfflineQueue(): Promise<StudioStrokeSyncServerReceipt | null> {
    if (this.inflightFlush) return this.inflightFlush;
    const run = (async (): Promise<StudioStrokeSyncServerReceipt | null> => {
      let lastReceipt: StudioStrokeSyncServerReceipt | null = null;
      while (this.offlineQueue.length > 0) {
        const head = this.offlineQueue[0]!;
        let restoredBytes: Uint8Array;
        try {
          restoredBytes = await decompressBinaryPayloadBounded(head.payload);
        } catch {
          // 손상되거나 상한을 초과한 오프라인 항목은 큐 고착을 막기 위해 폐기
          if (this.offlineQueue[0] === head) this.offlineQueue.shift();
          continue;
        }
        try {
          const requestBytes = new Uint8Array(restoredBytes.byteLength);
          requestBytes.set(restoredBytes);
          const response = await this.fetchFn(head.url, {
            method: "POST",
            credentials: "include",
            headers: this.buildHeaders("application/octet-stream"),
            body: requestBytes.buffer,
          });
          if (!response.ok) {
            if (response.status >= 500 || response.status === 429) {
              await this.compactOfflineQueueEntries();
              break;
            }
            // 4xx 영구 거절 페이로드는 큐 고착을 막기 위해 폐기
            if (this.offlineQueue[0] === head) this.offlineQueue.shift();
            continue;
          }
          if (this.offlineQueue[0] === head) this.offlineQueue.shift();
          lastReceipt = (await response.json()) as StudioStrokeSyncServerReceipt;
        } catch {
          // 오프라인/네트워크 오류: 대기 중인 배치를 네이티브 deflate-raw로 압축해 메모리를 절감한 뒤 보존
          await this.compactOfflineQueueEntries();
          break;
        }
      }
      return lastReceipt;
    })().finally(() => {
      if (this.inflightFlush === run) this.inflightFlush = null;
    });
    this.inflightFlush = run;
    return run;
  }

  /**
   * 서버의 `toonstudio-rust-db` HLC WAL로부터 지정 `MaterialDomain`의 정본 직렬 순서 스트로크들을
   * 단일 `TSHB` 바이너리 스트림으로 내려받아 디코딩한다.
   */
  async fetchOrderedDomainStrokes(
    roomId: string,
    materialDomainId: string,
  ): Promise<readonly DecodedDomainStrokeReplay[]> {
    const params = new URLSearchParams({
      roomId,
      materialDomainId,
      format: "tshb",
    });
    const response = await this.fetchFn(
      `${this.baseUrl}${STUDIO_STROKES_TSH1_ENDPOINT}?${params.toString()}`,
      {
        method: "GET",
        credentials: "include",
        headers: this.buildHeaders(),
      },
    );
    if (!response.ok) {
      throw new Error(`TSHB 스트로크 리플레이 조회 실패 (${String(response.status)})`);
    }
    const raw = new Uint8Array(await response.arrayBuffer());
    const { items } = decodeTshbStrokeBatch(raw);
    const replays: DecodedDomainStrokeReplay[] = [];

    for (const item of items) {
      const dv = new DataView(
        item.tsh1Bytes.buffer,
        item.tsh1Bytes.byteOffset,
        item.tsh1Bytes.byteLength,
      );
      const sampleCount = dv.getUint32(20, true);
      const outXytp = new Float64Array(Math.max(1, sampleCount) * BRUSH_XYTP_STRIDE);
      const meta = decodeHlcStrokeLeb128SoA(item.tsh1Bytes, outXytp);
      const points = new Array<number>(meta.sampleCount * 2);
      const pressures = new Array<number>(meta.sampleCount);
      for (let i = 0; i < meta.sampleCount; i += 1) {
        points[i * 2] = outXytp[i * 4]!;
        points[i * 2 + 1] = outXytp[i * 4 + 1]!;
        pressures[i] = outXytp[i * 4 + 3]!;
      }
      replays.push({
        strokeId: item.strokeId,
        materialDomainId: item.materialDomainId,
        fencingEpoch: item.fencingEpoch,
        actorId: meta.actorId,
        hlcPacked: meta.hlcPacked,
        flags: meta.flags,
        sampleCount: meta.sampleCount,
        points,
        pressures,
      });
    }
    return replays;
  }

  /** 로컬 Undo 확정 시 서버 HLC WAL 및 CRDT 룸에 스트로크 Tombstone을 전파한다. */
  async sendUndoStrokeTombstone(input: {
    readonly roomId: string;
    readonly materialDomainId: string;
    readonly strokeId: string;
    readonly actorKey: string;
    readonly fencingEpoch?: number;
  }): Promise<boolean> {
    const actorId = deriveDeterministicActorIdU32(input.actorKey);
    const hlc = SHARED_SCRATCH.nextHlc64(this.nowFn());
    const params = new URLSearchParams({
      roomId: input.roomId,
      materialDomainId: input.materialDomainId,
      strokeId: input.strokeId,
      actorId: String(actorId),
      fencingEpoch: String(Math.max(0, Math.trunc(input.fencingEpoch ?? 0))),
      hlc: hlc.toString(),
    });
    try {
      const res = await this.fetchFn(
        `${this.baseUrl}${STUDIO_STROKES_TSH1_ENDPOINT}?${params.toString()}`,
        {
          method: "DELETE",
          credentials: "include",
          headers: this.buildHeaders(),
        },
      );
      return res.ok;
    } catch {
      return false;
    }
  }
}

let sharedLiveStrokeSyncClient: StudioTsh1StrokeSyncClient | null = null;

export function getSharedStudioTsh1StrokeSyncClient(): StudioTsh1StrokeSyncClient {
  sharedLiveStrokeSyncClient ??= new StudioTsh1StrokeSyncClient();
  return sharedLiveStrokeSyncClient;
}

export function enqueueStudioCommittedStrokesTsh1Sync(
  input: StudioStrokeSyncBatchInput,
): void {
  if (!studioBinaryStrokeSyncEnabled() || typeof fetch !== "function" || input.strokes.length === 0) return;
  void getSharedStudioTsh1StrokeSyncClient()
    .syncCommittedBatch(input)
    .catch(() => undefined);
}
