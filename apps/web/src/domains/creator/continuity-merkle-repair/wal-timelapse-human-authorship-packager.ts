/**
 * OPFS 바이너리 WAL(Wave 158) + 검증된 브러시 스트로크 텔레메트리 기반
 * 결정적 타임랩스 타임라인 빌더 및 인간 창작 증명(Human-Authorship Proof) 로컬 패키저.
 *
 * - Wave 158 `scanWalStream` / `replayWalStream` / `computeSha256Hex`를 직접 연동한다.
 * - 스트로크·레이어 집계 분모는 오직 커밋된 `replay.recoveredState`만 신뢰하며,
 *   외부 텔레메트리는 커밋 WAL의 `(strokeId, layerId)`가 일치하는 경우에만 중복 제거 후 반영한다.
 * - 각 해시 체인 링크는 `isAiOrigin`/`layerId`/`strokeId`와 전체 샘플 SHA-256을 결속하고,
 *   최종 `MANIFEST_SEAL` 링크로 지표·AI 레이어·작성자·타임라인 해시를 체인 헤드에 봉인한다.
 * - C2PA 호환 로컬 매니페스트는 `externalCaSigned: false`로 명시한다.
 */

import {
  canonicalJsonStringify,
  computeSha256Hex,
  computeSha256Utf8Hex,
  decodeJsonPayload,
  replayWalStream,
  scanWalStream,
  type MaterializedStroke,
  type WalFrameRecord,
  type WalReplayResult,
} from "../wasm64/opfs-wal-crash-recovery-quota-compactor";
import {
  computeManifestSealPayloadSha256Hex,
  computePortableDigestAsync,
  computePortableDigestSync,
  serializeAuthorshipChainLinkPreimage,
  type AuthorshipHashChainLink,
  type BrushStrokeTelemetryEvent,
  type C2paCompatibleLocalManifest,
  type HumanAuthorshipMetrics,
  type HumanAuthorshipTier,
  type IdleGapCompressionSpan,
  type PortableDigestResult,
  type TimelapseKeyframe,
  type TimelapseOpKind,
  type TimelapseSamplingMode,
  type TimelapseTargetDurationSec,
  type TimelapseTimelineOptions,
  type WalTimelapseAuthorshipInput,
  type WalTimelapseAuthorshipPackage,
  type WalTimelapseTimeline,
} from "./wal-timelapse-authorship-types";

export {
  computeDeterministic64Hex, computeManifestSealPayloadSha256Hex, computePortableDigestAsync,
  computePortableDigestSync, serializeAuthorshipChainLinkPreimage, verifyAuthorshipHashChain,
} from "./wal-timelapse-authorship-types";
export type {
  AuthorshipChainOpKind, AuthorshipHashChainLink, BrushStrokePointSample, BrushStrokeTelemetryEvent,
  C2paCompatibleLocalManifest, HashChainVerificationResult, HumanAuthorshipMetrics, HumanAuthorshipTier,
  IdleGapCompressionSpan, ManifestSealInputs, PortableDigestResult, PortableHashEngine, StrokeOriginKind,
  TimelapseKeyframe, TimelapseOpKind, TimelapseSamplingMode, TimelapseTargetDurationSec,
  TimelapseTimelineOptions, WalTimelapseAuthorshipInput, WalTimelapseAuthorshipPackage, WalTimelapseTimeline,
} from "./wal-timelapse-authorship-types";
export {
  createSampleAuthorshipTelemetry,
  createSampleAuthorshipWalScenario,
} from "./wal-timelapse-authorship-samples";

interface NormalizedWorkEvent {
  readonly eventId: string;
  readonly sourceLsn: number | null;
  readonly timestampMs: number;
  readonly opKind: TimelapseOpKind;
  readonly layerId: string | null;
  readonly strokeId: string | null;
  readonly isStroke: boolean;
  readonly isAiOrigin: boolean;
  readonly payloadDigestHex: string;
}

interface VerifiedTelemetryIndex {
  readonly byStrokeId: ReadonlyMap<string, BrushStrokeTelemetryEvent>;
  readonly ignoredCount: number;
}

const DEFAULT_FPS = 24;
const DEFAULT_IDLE_THRESHOLD_MS = 45_000;
const DEFAULT_IDLE_HOLD_MS = 1_200;
const ENTROPY_BIN_COUNT = 16;

function round4(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const rounded = Math.round(value * 10_000) / 10_000;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

function finiteOrDefault(value: number | undefined, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function safeDecodeWalPayload(record: WalFrameRecord): Record<string, unknown> {
  if (record.payload.length === 0) return {};
  try {
    const decoded: unknown = decodeJsonPayload(record.payload);
    if (decoded !== null && typeof decoded === "object" && !Array.isArray(decoded)) {
      return decoded as Record<string, unknown>;
    }
    return {};
  } catch {
    return {};
  }
}

/**
 * 커밋된 `replay.recoveredState.strokes`와 `(strokeId, layerId)`가 정확히 일치하는
 * 텔레메트리만 중복 제거해 채택하고, WAL에 없는 유령 스트로크·중복 항목은 차단한다.
 */
function buildVerifiedTelemetryIndex(
  replay: WalReplayResult,
  telemetry: readonly BrushStrokeTelemetryEvent[],
): VerifiedTelemetryIndex {
  const committedByStrokeId = new Map<string, MaterializedStroke>();
  for (const stroke of replay.recoveredState.strokes) {
    committedByStrokeId.set(stroke.strokeId, stroke);
  }

  const byStrokeId = new Map<string, BrushStrokeTelemetryEvent>();
  let ignoredCount = 0;

  for (const item of telemetry) {
    const committed = committedByStrokeId.get(item.strokeId);
    if (committed === undefined || committed.layerId !== item.layerId || byStrokeId.has(item.strokeId)) {
      ignoredCount += 1;
      continue;
    }
    byStrokeId.set(item.strokeId, item);
  }

  return { byStrokeId, ignoredCount };
}

/** 단일 검증 텔레메트리 스트로크의 전체 샘플 정규 SHA-256과 `isUndoOrErase`를 결속한 다이제스트를 계산한다. */
function computeTelemetryPayloadDigestHex(item: BrushStrokeTelemetryEvent): string {
  const samplesSha256Hex = computeSha256Utf8Hex(canonicalJsonStringify(item.samples));
  return computeSha256Utf8Hex(
    canonicalJsonStringify({
      strokeId: item.strokeId,
      layerId: item.layerId,
      timestampMs: item.timestampMs,
      durationMs: item.durationMs,
      source: item.source,
      isUndoOrErase: item.isUndoOrErase === true,
      sampleCount: item.samples.length,
      samplesSha256Hex,
    }),
  );
}

function extractCommittedWorkEvents(
  walStream: Uint8Array,
  replay: WalReplayResult,
  verifiedTelemetry: ReadonlyMap<string, BrushStrokeTelemetryEvent>,
  aiLayerSet: ReadonlySet<string>,
): readonly NormalizedWorkEvent[] {
  const scan = scanWalStream(walStream);
  const committedTxIds = new Set<number>();
  for (const tx of replay.transactions) {
    if (tx.status === "committed") committedTxIds.add(tx.txId);
  }

  const events: NormalizedWorkEvent[] = [];

  for (const rec of scan.records) {
    if (rec.opType === "TX_BEGIN" || rec.opType === "TX_COMMIT" || rec.opType === "TX_ABORT") continue;
    if (rec.opType !== "CHECKPOINT" && !committedTxIds.has(rec.txId)) continue;

    const payloadObj = safeDecodeWalPayload(rec);
    const layerId = typeof payloadObj.layerId === "string" ? payloadObj.layerId : null;
    const strokeId = typeof payloadObj.strokeId === "string" ? payloadObj.strokeId : null;
    const matched = strokeId !== null ? verifiedTelemetry.get(strokeId) : undefined;
    const walPayloadSha256Hex = computeSha256Hex(rec.payload);
    const payloadDigestHex =
      matched !== undefined
        ? computeSha256Utf8Hex(
            canonicalJsonStringify({
              walPayloadSha256Hex,
              telemetryDigestHex: computeTelemetryPayloadDigestHex(matched),
            }),
          )
        : walPayloadSha256Hex;

    events.push({
      eventId: `wal-lsn-${String(rec.lsn)}`,
      sourceLsn: rec.lsn,
      timestampMs: rec.timestampMs,
      opKind: rec.opType,
      layerId,
      strokeId,
      isStroke: rec.opType === "STROKE_APPEND",
      isAiOrigin: (layerId !== null && aiLayerSet.has(layerId)) || matched?.source === "ai-assist",
      payloadDigestHex,
    });
  }

  events.sort((a, b) => {
    if (a.timestampMs !== b.timestampMs) return a.timestampMs - b.timestampMs;
    const lsnA = a.sourceLsn ?? Number.MAX_SAFE_INTEGER;
    const lsnB = b.sourceLsn ?? Number.MAX_SAFE_INTEGER;
    if (lsnA !== lsnB) return lsnA - lsnB;
    return a.eventId < b.eventId ? -1 : a.eventId > b.eventId ? 1 : 0;
  });

  return events;
}

function defaultKeyframeCountForDuration(targetDurationSec: TimelapseTargetDurationSec): number {
  if (targetDurationSec === 15) return 30;
  if (targetDurationSec === 60) return 120;
  return 60;
}

function pickDeterministicSampleIndices(
  offsetsMs: readonly number[],
  localDensities: readonly number[],
  desiredCount: number,
  samplingMode: TimelapseSamplingMode,
): readonly number[] {
  const n = offsetsMs.length;
  if (n === 0) return [];
  if (n <= desiredCount) return Array.from({ length: n }, (_, i) => i);

  const targetCount = Math.max(2, desiredCount);
  const cumulativeWeights = new Float64Array(n);
  for (let i = 1; i < n; i += 1) {
    const dt = Math.max(1, (offsetsMs[i] ?? 0) - (offsetsMs[i - 1] ?? 0));
    const stepWeight =
      samplingMode === "uniform" ? dt : Math.sqrt(dt) * (1 + (localDensities[i] ?? 0) * 1.5);
    cumulativeWeights[i] = (cumulativeWeights[i - 1] ?? 0) + stepWeight;
  }

  const totalWeight = cumulativeWeights[n - 1] ?? 1;
  const chosen = new Set<number>([0, n - 1]);
  for (let slot = 1; slot < targetCount - 1; slot += 1) {
    const targetW = (totalWeight * slot) / (targetCount - 1);
    let bestIdx = 1;
    let bestDiff = Number.POSITIVE_INFINITY;
    for (let i = 1; i < n - 1; i += 1) {
      const diff = Math.abs((cumulativeWeights[i] ?? 0) - targetW);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestIdx = i;
      }
    }
    chosen.add(bestIdx);
  }
  for (let i = 1; i < n - 1 && chosen.size < targetCount; i += 1) {
    if (!chosen.has(i)) chosen.add(i);
  }
  return Array.from(chosen).sort((a, b) => a - b);
}

/**
 * OPFS WAL 커밋 스트림과 검증된 브러시 이벤트로부터 휴지 구간이 압축된
 * 결정적 타임랩스 키프레임 타임라인(15초/30초/60초)을 생성한다.
 */
export function buildWalTimelapseTimeline(
  walStream: Uint8Array,
  replay: WalReplayResult,
  strokeTelemetry: readonly BrushStrokeTelemetryEvent[] = [],
  aiLayerIds: readonly string[] = [],
  options: TimelapseTimelineOptions = {},
): WalTimelapseTimeline {
  const targetDurationSec: TimelapseTargetDurationSec =
    options.targetDurationSec === 15 || options.targetDurationSec === 30 || options.targetDurationSec === 60
      ? options.targetDurationSec
      : 30;
  const fps = Math.max(12, Math.min(60, Math.round(finiteOrDefault(options.fps, DEFAULT_FPS))));
  const samplingMode: TimelapseSamplingMode = options.samplingMode === "uniform" ? "uniform" : "density-weighted";
  const idleGapThresholdMs = Math.max(
    1_000,
    Math.round(finiteOrDefault(options.idleGapThresholdMs, DEFAULT_IDLE_THRESHOLD_MS)),
  );
  // compressedIdleHoldMs가 idleGapThresholdMs를 넘으면 음수 압축량·activeWorkMs > rawElapsedMs가 되므로 상한 고정
  const compressedIdleHoldMs = Math.min(
    idleGapThresholdMs,
    Math.max(100, Math.round(finiteOrDefault(options.compressedIdleHoldMs, DEFAULT_IDLE_HOLD_MS))),
  );
  const desiredKeyframes = Math.max(
    2,
    Math.round(finiteOrDefault(options.targetKeyframeCount, defaultKeyframeCountForDuration(targetDurationSec))),
  );

  const verifiedTelemetry = buildVerifiedTelemetryIndex(replay, strokeTelemetry);
  const events = extractCommittedWorkEvents(
    walStream,
    replay,
    verifiedTelemetry.byStrokeId,
    new Set<string>(aiLayerIds),
  );

  const offsetsMs: number[] = [];
  const idleGapsCompressed: IdleGapCompressionSpan[] = [];
  let compressedIdleMs = 0;

  for (let i = 0; i < events.length; i += 1) {
    const curr = events[i];
    if (curr === undefined) continue;
    if (i === 0) {
      offsetsMs.push(0);
      continue;
    }
    const prev = events[i - 1];
    const rawGap = Math.max(0, curr.timestampMs - (prev?.timestampMs ?? curr.timestampMs));
    if (rawGap > idleGapThresholdMs) {
      const savedMs = rawGap - compressedIdleHoldMs;
      compressedIdleMs += savedMs;
      idleGapsCompressed.push({
        afterEventIndex: i - 1,
        startTimestampMs: prev?.timestampMs ?? curr.timestampMs,
        endTimestampMs: curr.timestampMs,
        rawGapMs: rawGap,
        compressedGapMs: compressedIdleHoldMs,
        savedMs,
      });
      offsetsMs.push((offsetsMs[i - 1] ?? 0) + compressedIdleHoldMs);
    } else {
      offsetsMs.push((offsetsMs[i - 1] ?? 0) + rawGap);
    }
  }

  const localDensities = events.map((_, i) => {
    const center = offsetsMs[i] ?? 0;
    let neighbors = 0;
    for (let j = 0; j < events.length; j += 1) {
      if (Math.abs((offsetsMs[j] ?? 0) - center) <= 5_000) neighbors += 1;
    }
    return round4(neighbors / Math.max(1, events.length));
  });

  const cumulativeStrokes: number[] = [];
  let runningStrokes = 0;
  for (const ev of events) {
    if (ev.isStroke) runningStrokes += 1;
    cumulativeStrokes.push(runningStrokes);
  }

  const sampledIndices = pickDeterministicSampleIndices(offsetsMs, localDensities, desiredKeyframes, samplingMode);
  const totalPlaybackFrames = targetDurationSec * fps;
  const activeWorkMs = offsetsMs.length > 0 ? (offsetsMs[offsetsMs.length - 1] ?? 0) : 0;
  const rawElapsedMs =
    events.length >= 2
      ? Math.max(0, (events[events.length - 1]?.timestampMs ?? 0) - (events[0]?.timestampMs ?? 0))
      : 0;

  const keyframes: TimelapseKeyframe[] = sampledIndices.map((eventIdx, kfIdx) => {
    const ev = events[eventIdx];
    const progress =
      sampledIndices.length <= 1
        ? 0
        : activeWorkMs > 0 && samplingMode === "uniform"
          ? clamp((offsetsMs[eventIdx] ?? 0) / activeWorkMs, 0, 1)
          : kfIdx / (sampledIndices.length - 1);
    const playbackTimeSec = round4(progress * targetDurationSec);
    return {
      keyframeIndex: kfIdx,
      playbackTimeSec,
      playbackFrameIndex: Math.min(totalPlaybackFrames, Math.round(playbackTimeSec * fps)),
      sourceEventId: ev?.eventId ?? "unknown",
      sourceLsn: ev?.sourceLsn ?? null,
      sourceTimestampMs: ev?.timestampMs ?? 0,
      activeWorkOffsetMs: offsetsMs[eventIdx] ?? 0,
      opKind: ev?.opKind ?? "CHECKPOINT",
      layerId: ev?.layerId ?? null,
      cumulativeCommittedOps: eventIdx + 1,
      cumulativeStrokeCount: cumulativeStrokes[eventIdx] ?? 0,
      localDensityScore: localDensities[eventIdx] ?? 0,
      eventDigestHex: ev?.payloadDigestHex ?? "",
    };
  });

  const timelineSha256Hex = computeSha256Utf8Hex(
    canonicalJsonStringify({
      episodeId: replay.episodeId,
      targetDurationSec,
      fps,
      samplingMode,
      rawElapsedMs,
      activeWorkMs,
      compressedIdleMs,
      keyframes: keyframes.map((kf) => ({
        idx: kf.keyframeIndex,
        t: kf.playbackTimeSec,
        ev: kf.sourceEventId,
        digest: kf.eventDigestHex,
      })),
    }),
  );

  return {
    episodeId: replay.episodeId,
    targetDurationSec,
    fps,
    totalPlaybackFrames,
    samplingMode,
    rawEventCount: events.length,
    rawElapsedMs,
    activeWorkMs,
    compressedIdleMs,
    compressionRatio: rawElapsedMs > 0 ? round4(clamp(compressedIdleMs / rawElapsedMs, 0, 1)) : 0,
    idleGapsCompressed,
    keyframes,
    timelineSha256Hex,
  };
}

function computeShannonEntropyBits(values: readonly number[], minVal: number, maxVal: number): number {
  if (values.length < 2 || maxVal <= minVal) return 0;
  const bins = new Int32Array(ENTROPY_BIN_COUNT);
  const span = maxVal - minVal;
  for (const val of values) {
    const binIdx = Math.floor(clamp((val - minVal) / span, 0, 0.999999) * ENTROPY_BIN_COUNT);
    bins[binIdx] = (bins[binIdx] ?? 0) + 1;
  }
  let entropy = 0;
  for (let b = 0; b < ENTROPY_BIN_COUNT; b += 1) {
    const count = bins[b] ?? 0;
    if (count > 0) {
      const p = count / values.length;
      entropy -= p * Math.log2(p);
    }
  }
  return round4(entropy);
}

/**
 * 커밋된 `replay.recoveredState`만을 분모 기준으로 삼아 필압·속도·수정·AI 비율을 계산한다.
 * WAL에 없는 외부 유령 스트로크·레이어는 분모를 희석하지 못하도록 전면 배제한다.
 */
function computeAuthorshipMetrics(
  replay: WalReplayResult,
  verifiedIndex: VerifiedTelemetryIndex,
  aiLayerSet: ReadonlySet<string>,
  safeExtraUndoCount: number,
): HumanAuthorshipMetrics {
  const pressures: number[] = [];
  const logVelocities: number[] = [];
  let telemetryUndoCount = 0;
  let humanStrokeCount = 0;
  let aiStrokeCount = 0;

  const committedLayerIds = new Set<string>();
  const aiObservedLayers = new Set<string>();

  for (const layer of replay.recoveredState.layers) {
    committedLayerIds.add(layer.layerId);
    if (aiLayerSet.has(layer.layerId)) aiObservedLayers.add(layer.layerId);
  }

  for (const stroke of replay.recoveredState.strokes) {
    committedLayerIds.add(stroke.layerId);
    const matched = verifiedIndex.byStrokeId.get(stroke.strokeId);
    const isAi = aiLayerSet.has(stroke.layerId) || matched?.source === "ai-assist";
    if (isAi) {
      aiObservedLayers.add(stroke.layerId);
      aiStrokeCount += 1;
    } else {
      humanStrokeCount += 1;
    }

    if (matched !== undefined) {
      if (matched.isUndoOrErase === true) telemetryUndoCount += 1;
      for (let j = 0; j < matched.samples.length; j += 1) {
        const pt = matched.samples[j];
        if (pt === undefined) continue;
        if (Number.isFinite(pt.pressure)) pressures.push(clamp(pt.pressure, 0, 1));
        const prev = j > 0 ? matched.samples[j - 1] : undefined;
        if (
          prev !== undefined &&
          Number.isFinite(pt.x) &&
          Number.isFinite(pt.y) &&
          Number.isFinite(prev.x) &&
          Number.isFinite(prev.y) &&
          Number.isFinite(pt.timestampMs) &&
          Number.isFinite(prev.timestampMs)
        ) {
          logVelocities.push(
            Math.log1p(Math.hypot(pt.x - prev.x, pt.y - prev.y) / Math.max(1, pt.timestampMs - prev.timestampMs)),
          );
        }
      }
    }
  }

  const pressureEntropyBits = computeShannonEntropyBits(pressures, 0, 1);
  const velocityEntropyBits = computeShannonEntropyBits(logVelocities, 0, 3.5);
  const revisionEventCount = replay.abortedTxCount + telemetryUndoCount + safeExtraUndoCount;
  const totalStrokes = humanStrokeCount + aiStrokeCount;
  const totalActionAttempts = Math.max(1, replay.committedOpCount + revisionEventCount);
  const revisionAndUndoRatio = round4(clamp(revisionEventCount / totalActionAttempts, 0, 1));
  const aiAssistedLayerRatio =
    committedLayerIds.size > 0 ? round4(aiObservedLayers.size / committedLayerIds.size) : 0;
  const aiAssistedStrokeRatio = totalStrokes > 0 ? round4(aiStrokeCount / totalStrokes) : 0;

  let classification: HumanAuthorshipTier = "insufficient-telemetry";
  let score = 0;
  if (totalStrokes > 0) {
    const entropyFactor = clamp((pressureEntropyBits + velocityEntropyBits) / 5.5, 0, 1);
    const revisionHumanFactor = clamp(revisionAndUndoRatio / 0.12, 0, 1);
    const humanRatioFactor = 1 - clamp(aiAssistedStrokeRatio * 0.7 + aiAssistedLayerRatio * 0.3, 0, 1);
    score = Math.round(clamp(humanRatioFactor * 60 + entropyFactor * 30 + revisionHumanFactor * 10, 0, 100));
    if (aiAssistedStrokeRatio >= 0.6 || aiAssistedLayerRatio >= 0.6) classification = "ai-heavy";
    else if (aiAssistedStrokeRatio >= 0.15 || aiAssistedLayerRatio >= 0.25) classification = "hybrid-assisted";
    else classification = "human-primary";
  }

  return {
    pressureEntropyBits,
    velocityEntropyBits,
    totalStrokeSamples: pressures.length,
    revisionAndUndoRatio,
    revisionEventCount,
    totalActionAttempts,
    aiAssistedLayerRatio,
    aiAssistedStrokeRatio,
    humanStrokeCount,
    aiStrokeCount,
    verifiedTelemetryStrokeCount: verifiedIndex.byStrokeId.size,
    ignoredUnverifiedTelemetryCount: verifiedIndex.ignoredCount,
    humanAuthorshipScore: score,
    classification,
  };
}

function buildAuthorshipHashChain(
  episodeId: string,
  walStreamSha256Hex: string,
  events: readonly NormalizedWorkEvent[],
  sealPayloadSha256Hex: string,
  sealTimestampMs: number,
): { readonly genesisHex: string; readonly headHex: string; readonly links: readonly AuthorshipHashChainLink[] } {
  const genesisHex = computeSha256Utf8Hex(
    canonicalJsonStringify({ domain: "toonstudio.authorship-chain.v1", episodeId, walStreamSha256Hex }),
  );
  let prevHashHex = genesisHex;
  const links: AuthorshipHashChainLink[] = [];

  for (let i = 0; i < events.length; i += 1) {
    const ev = events[i];
    if (ev === undefined) continue;
    const base = {
      sequence: i,
      sourceLsn: ev.sourceLsn,
      sourceEventId: ev.eventId,
      timestampMs: ev.timestampMs,
      opKind: ev.opKind,
      isAiOrigin: ev.isAiOrigin,
      layerId: ev.layerId,
      strokeId: ev.strokeId,
      prevHashHex,
      payloadHashHex: ev.payloadDigestHex,
    };
    const digest = computePortableDigestSync(serializeAuthorshipChainLinkPreimage(base));
    links.push({ ...base, linkHashHex: digest.sha256Hex, fallback64Hex: digest.fallback64Hex });
    prevHashHex = digest.sha256Hex;
  }

  // 마지막 봉인(seal) 링크로 metrics · sortedAiLayerIds · extraUndoCount · creatorHandle · timelineSha256Hex 결속
  const sealBase = {
    sequence: links.length,
    sourceLsn: null,
    sourceEventId: "manifest-seal",
    timestampMs: sealTimestampMs,
    opKind: "MANIFEST_SEAL" as const,
    isAiOrigin: false,
    layerId: null,
    strokeId: null,
    prevHashHex,
    payloadHashHex: sealPayloadSha256Hex,
  };
  const sealDigest = computePortableDigestSync(serializeAuthorshipChainLinkPreimage(sealBase));
  links.push({ ...sealBase, linkHashHex: sealDigest.sha256Hex, fallback64Hex: sealDigest.fallback64Hex });
  prevHashHex = sealDigest.sha256Hex;

  return { genesisHex, headHex: prevHashHex, links };
}

function assembleAuthorshipPackage(
  input: WalTimelapseAuthorshipInput,
  walDigest: PortableDigestResult,
): WalTimelapseAuthorshipPackage {
  const walReplay = replayWalStream(input.walStream, { defaultEpisodeId: input.episodeId });
  const sortedAiLayerIds = Array.from(new Set(input.aiLayerIds ?? [])).sort();
  const aiLayerSet = new Set<string>(sortedAiLayerIds);
  const telemetry = input.strokeTelemetry ?? [];
  const safeExtraUndoCount = Math.max(0, Math.round(finiteOrDefault(input.extraUndoCount, 0)));

  const verifiedIndex = buildVerifiedTelemetryIndex(walReplay, telemetry);
  const timeline = buildWalTimelapseTimeline(input.walStream, walReplay, telemetry, sortedAiLayerIds, input.timelineOptions);
  const metrics = computeAuthorshipMetrics(walReplay, verifiedIndex, aiLayerSet, safeExtraUndoCount);
  const events = extractCommittedWorkEvents(input.walStream, walReplay, verifiedIndex.byStrokeId, aiLayerSet);

  const workTitleKo = input.workTitleKo ?? `${walReplay.episodeId} 연재 원고`;
  const creatorHandle = input.creatorHandle ?? "local-creator";
  const sealPayloadSha256Hex = computeManifestSealPayloadSha256Hex({
    metrics,
    sortedAiLayerIds,
    extraUndoCount: safeExtraUndoCount,
    creatorHandle,
    timelineSha256Hex: timeline.timelineSha256Hex,
  });
  const sealTimestampMs = events.length > 0 ? (events[events.length - 1]?.timestampMs ?? 0) : 0;
  const chain = buildAuthorshipHashChain(
    walReplay.episodeId,
    walDigest.sha256Hex,
    events,
    sealPayloadSha256Hex,
    sealTimestampMs,
  );

  const manifest: C2paCompatibleLocalManifest = {
    schema: "toonstudio.c2pa-compatible-local-manifest.v1",
    c2paVersionHint: "2.1-local-unsigned",
    externalCaSigned: false,
    trustDisclaimerKo:
      "이 매니페스트는 로컬 OPFS WAL과 검증된 브러시 입력 이력을 SHA-256 해시 체인으로 봉인한 자체 검증 기록이며, 외부 인증기관(CA) 또는 타임스탬프 기관(TSA)의 공증 서명이 포함되지 않았습니다.",
    claimGenerator: "ToonStudio Next-Gen Production Pack (Wave 158 WAL Bridge)",
    instanceId: `urn:toonstudio:local-proof:${walReplay.episodeId}:${chain.headHex.slice(0, 16)}`,
    episodeId: walReplay.episodeId,
    workTitleKo,
    creatorHandle,
    hashEngine: walDigest.engine,
    walStreamSha256Hex: walDigest.sha256Hex,
    walStreamFallback64Hex: walDigest.fallback64Hex,
    recoveredStateSha256Hex: walReplay.stateSha256Hex,
    timelapseTimelineSha256Hex: timeline.timelineSha256Hex,
    sealedMetrics: metrics,
    sealedAiLayerIds: sortedAiLayerIds,
    sealedExtraUndoCount: safeExtraUndoCount,
    sealPayloadSha256Hex,
    hashChainGenesisHex: chain.genesisHex,
    hashChainHeadHex: chain.headHex,
    hashChainLength: chain.links.length,
    assertions: [
      {
        label: "c2pa.actions",
        data: {
          actions: [
            {
              action: "c2pa.created",
              digitalSourceType:
                metrics.classification === "ai-heavy" ? "compositeWithTrainedAlgorithmicMedia" : "digitalArt",
            },
          ],
          committedWalOps: walReplay.committedOpCount,
          abortedWalTxCount: walReplay.abortedTxCount,
        },
      },
      {
        label: "toonstudio.human-authorship-metrics.v1",
        data: {
          classification: metrics.classification,
          humanAuthorshipScore: metrics.humanAuthorshipScore,
          pressureEntropyBits: metrics.pressureEntropyBits,
          velocityEntropyBits: metrics.velocityEntropyBits,
          revisionAndUndoRatio: metrics.revisionAndUndoRatio,
          aiAssistedLayerRatio: metrics.aiAssistedLayerRatio,
          aiAssistedStrokeRatio: metrics.aiAssistedStrokeRatio,
          verifiedTelemetryStrokeCount: metrics.verifiedTelemetryStrokeCount,
          ignoredUnverifiedTelemetryCount: metrics.ignoredUnverifiedTelemetryCount,
        },
      },
      {
        label: "toonstudio.wal-recovery-audit.v1",
        data: {
          walHealthStatus: walReplay.healthStatus,
          validFrameCount: walReplay.validFrameCount,
          tornWriteTruncated: walReplay.tornWriteTruncated,
          recoveredStateSha256Hex: walReplay.stateSha256Hex,
        },
      },
    ],
    chainLinks: chain.links,
  };

  const summaryKo =
    `[${workTitleKo}] 타임랩스 ${String(timeline.targetDurationSec)}초(${String(timeline.keyframes.length)}키프레임, ` +
    `휴지 ${String(Math.round(timeline.compressedIdleMs / 1000))}초 압축) · ` +
    `필압 엔트로피 ${String(metrics.pressureEntropyBits)}bit · AI 보조 레이어 ${String(Math.round(metrics.aiAssistedLayerRatio * 100))}% · ` +
    `로컬 해시 체인 ${String(manifest.hashChainLength)}링크 봉인 완료(외부 CA 미서명).`;

  return { walReplay, timeline, metrics, manifest, summaryKo };
}

/** 동기 방식의 WAL 타임랩스 + 인간 창작 증명 매니페스트 패키징. */
export function packageWalTimelapseHumanAuthorship(
  input: WalTimelapseAuthorshipInput,
): WalTimelapseAuthorshipPackage {
  return assembleAuthorshipPackage(input, computePortableDigestSync(input.walStream));
}

/** WebCrypto `subtle.digest` 우선 + 순수 TS FIPS 180-4 자동 폴백 비동기 패키징. */
export async function packageWalTimelapseHumanAuthorshipAsync(
  input: WalTimelapseAuthorshipInput,
): Promise<WalTimelapseAuthorshipPackage> {
  const walDigest = await computePortableDigestAsync(input.walStream, {
    forceFallback: input.forceFallbackHash,
  });
  return assembleAuthorshipPackage(input, walDigest);
}
