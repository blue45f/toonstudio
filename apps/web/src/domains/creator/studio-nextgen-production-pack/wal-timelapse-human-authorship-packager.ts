/**
 * OPFS 바이너리 WAL(Wave 158) + 브러시 스트로크 텔레메트리 기반
 * 결정적 타임랩스 타임라인 빌더 및 인간 창작 증명(Human-Authorship Proof) 로컬 패키저.
 *
 * - Wave 158 `scanWalStream` / `replayWalStream` / `computeSha256Hex`를 직접 연동한다.
 * - 커밋 완료된 WAL 프레임만 타임라인과 해시 체인에 포함하고, 중단/미커밋 트랜잭션은
 *   수정·되돌리기 비율 산출 지표에만 반영한다.
 * - C2PA 호환 로컬 매니페스트는 `externalCaSigned: false`로 명시한다.
 */

import {
  canonicalJsonStringify,
  computeSha256Hex,
  computeSha256Utf8Hex,
  decodeJsonPayload,
  replayWalStream,
  scanWalStream,
  type WalFrameRecord,
  type WalReplayResult,
} from "../wasm64-wave158-opfs-wal-crash-recovery-and-quota-compactor";
import {
  computePortableDigestAsync,
  computePortableDigestSync,
  type AuthorshipHashChainLink,
  type BrushStrokePointSample,
  type BrushStrokeTelemetryEvent,
  type C2paCompatibleLocalManifest,
  type HumanAuthorshipMetrics,
  type HumanAuthorshipTier,
  type IdleGapCompressionSpan,
  type PortableDigestResult,
  type TimelapseKeyframe,
  type TimelapseSamplingMode,
  type TimelapseTargetDurationSec,
  type TimelapseTimelineOptions,
  type WalTimelapseAuthorshipInput,
  type WalTimelapseAuthorshipPackage,
  type WalTimelapseTimeline,
} from "./wal-timelapse-authorship-types";

export * from "./wal-timelapse-authorship-types";

interface NormalizedWorkEvent {
  readonly eventId: string;
  readonly sourceLsn: number | null;
  readonly timestampMs: number;
  readonly opKind: TimelapseKeyframe["opKind"];
  readonly layerId: string | null;
  readonly strokeId: string | null;
  readonly isStroke: boolean;
  readonly isAiOrigin: boolean;
  readonly payloadDigestHex: string;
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

function extractCommittedWorkEvents(
  walStream: Uint8Array,
  replay: WalReplayResult,
  telemetry: readonly BrushStrokeTelemetryEvent[],
  aiLayerSet: ReadonlySet<string>,
): readonly NormalizedWorkEvent[] {
  const scan = scanWalStream(walStream);
  const committedTxIds = new Set<number>();
  for (let i = 0; i < replay.transactions.length; i += 1) {
    const tx = replay.transactions[i];
    if (tx !== undefined && tx.status === "committed") committedTxIds.add(tx.txId);
  }

  const telemetryByStrokeId = new Map<string, BrushStrokeTelemetryEvent>();
  for (let i = 0; i < telemetry.length; i += 1) {
    const item = telemetry[i];
    if (item !== undefined) telemetryByStrokeId.set(item.strokeId, item);
  }

  const events: NormalizedWorkEvent[] = [];
  const seenStrokeIds = new Set<string>();

  for (let i = 0; i < scan.records.length; i += 1) {
    const rec = scan.records[i];
    if (rec === undefined) continue;
    if (rec.opType === "TX_BEGIN" || rec.opType === "TX_COMMIT" || rec.opType === "TX_ABORT") continue;
    if (rec.opType !== "CHECKPOINT" && !committedTxIds.has(rec.txId)) continue;

    const payloadObj = safeDecodeWalPayload(rec);
    const layerId = typeof payloadObj.layerId === "string" ? payloadObj.layerId : null;
    const strokeId = typeof payloadObj.strokeId === "string" ? payloadObj.strokeId : null;
    if (strokeId !== null) seenStrokeIds.add(strokeId);

    const matched = strokeId !== null ? telemetryByStrokeId.get(strokeId) : undefined;
    events.push({
      eventId: `wal-lsn-${String(rec.lsn)}`,
      sourceLsn: rec.lsn,
      timestampMs: rec.timestampMs,
      opKind: rec.opType,
      layerId,
      strokeId,
      isStroke: rec.opType === "STROKE_APPEND",
      isAiOrigin: (layerId !== null && aiLayerSet.has(layerId)) || matched?.source === "ai-assist",
      payloadDigestHex: computeSha256Hex(rec.payload),
    });
  }

  for (let i = 0; i < telemetry.length; i += 1) {
    const item = telemetry[i];
    if (item === undefined || item.isUndoOrErase === true || seenStrokeIds.has(item.strokeId)) continue;
    events.push({
      eventId: `stroke-${item.strokeId}`,
      sourceLsn: null,
      timestampMs: item.timestampMs,
      opKind: "TELEMETRY_STROKE",
      layerId: item.layerId,
      strokeId: item.strokeId,
      isStroke: true,
      isAiOrigin: item.source === "ai-assist" || aiLayerSet.has(item.layerId),
      payloadDigestHex: computeSha256Utf8Hex(
        canonicalJsonStringify({
          strokeId: item.strokeId,
          layerId: item.layerId,
          timestampMs: item.timestampMs,
          durationMs: item.durationMs,
          source: item.source,
          sampleCount: item.samples.length,
        }),
      ),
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
 * OPFS WAL 커밋 스트림과 브러시 이벤트로부터 휴지 구간이 압축된
 * 결정적 타임랩스 키프레임 타임라인(15초/30초/60초)을 생성한다.
 */
export function buildWalTimelapseTimeline(
  walStream: Uint8Array,
  replay: WalReplayResult,
  strokeTelemetry: readonly BrushStrokeTelemetryEvent[] = [],
  aiLayerIds: readonly string[] = [],
  options: TimelapseTimelineOptions = {},
): WalTimelapseTimeline {
  const targetDurationSec: TimelapseTargetDurationSec = options.targetDurationSec ?? 30;
  const fps = Math.max(12, Math.min(60, Math.round(options.fps ?? DEFAULT_FPS)));
  const samplingMode: TimelapseSamplingMode = options.samplingMode ?? "density-weighted";
  const idleGapThresholdMs = Math.max(1_000, Math.round(options.idleGapThresholdMs ?? DEFAULT_IDLE_THRESHOLD_MS));
  const compressedIdleHoldMs = Math.max(100, Math.round(options.compressedIdleHoldMs ?? DEFAULT_IDLE_HOLD_MS));
  const desiredKeyframes = Math.max(
    2,
    Math.round(options.targetKeyframeCount ?? defaultKeyframeCountForDuration(targetDurationSec)),
  );

  const events = extractCommittedWorkEvents(walStream, replay, strokeTelemetry, new Set<string>(aiLayerIds));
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
  for (let i = 0; i < events.length; i += 1) {
    if (events[i]?.isStroke === true) runningStrokes += 1;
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
    compressionRatio: rawElapsedMs > 0 ? round4(compressedIdleMs / rawElapsedMs) : 0,
    idleGapsCompressed,
    keyframes,
    timelineSha256Hex,
  };
}

function computeShannonEntropyBits(values: readonly number[], minVal: number, maxVal: number): number {
  if (values.length < 2 || maxVal <= minVal) return 0;
  const bins = new Int32Array(ENTROPY_BIN_COUNT);
  const span = maxVal - minVal;
  for (let i = 0; i < values.length; i += 1) {
    const binIdx = Math.floor(clamp(((values[i] ?? minVal) - minVal) / span, 0, 0.999999) * ENTROPY_BIN_COUNT);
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

function computeAuthorshipMetrics(
  replay: WalReplayResult,
  telemetry: readonly BrushStrokeTelemetryEvent[],
  aiLayerSet: ReadonlySet<string>,
  extraUndoCount: number,
): HumanAuthorshipMetrics {
  const pressures: number[] = [];
  const logVelocities: number[] = [];
  let telemetryUndoCount = 0;
  let humanStrokeCount = 0;
  let aiStrokeCount = 0;
  const allLayerIds = new Set<string>();
  const aiObservedLayers = new Set<string>();

  for (const layer of replay.recoveredState.layers) {
    allLayerIds.add(layer.layerId);
    if (aiLayerSet.has(layer.layerId)) aiObservedLayers.add(layer.layerId);
  }

  const telemetryStrokeIds = new Set<string>();
  for (const stroke of telemetry) {
    telemetryStrokeIds.add(stroke.strokeId);
    allLayerIds.add(stroke.layerId);
    const isAi = stroke.source === "ai-assist" || aiLayerSet.has(stroke.layerId);
    if (isAi) aiObservedLayers.add(stroke.layerId);
    if (stroke.isUndoOrErase === true) telemetryUndoCount += 1;
    else if (isAi) aiStrokeCount += 1;
    else humanStrokeCount += 1;

    for (let j = 0; j < stroke.samples.length; j += 1) {
      const pt = stroke.samples[j];
      if (pt === undefined) continue;
      pressures.push(clamp(pt.pressure, 0, 1));
      const prev = j > 0 ? stroke.samples[j - 1] : undefined;
      if (prev !== undefined) {
        logVelocities.push(Math.log1p(Math.hypot(pt.x - prev.x, pt.y - prev.y) / Math.max(1, pt.timestampMs - prev.timestampMs)));
      }
    }
  }

  for (const stroke of replay.recoveredState.strokes) {
    if (telemetryStrokeIds.has(stroke.strokeId)) continue;
    allLayerIds.add(stroke.layerId);
    if (aiLayerSet.has(stroke.layerId)) {
      aiObservedLayers.add(stroke.layerId);
      aiStrokeCount += 1;
    } else {
      humanStrokeCount += 1;
    }
  }

  const pressureEntropyBits = computeShannonEntropyBits(pressures, 0, 1);
  const velocityEntropyBits = computeShannonEntropyBits(logVelocities, 0, 3.5);
  const revisionEventCount = replay.abortedTxCount + telemetryUndoCount + Math.max(0, Math.round(extraUndoCount));
  const totalStrokes = humanStrokeCount + aiStrokeCount;
  const totalActionAttempts = Math.max(1, replay.committedOpCount + totalStrokes + revisionEventCount);
  const revisionAndUndoRatio = round4(clamp(revisionEventCount / totalActionAttempts, 0, 1));
  const aiAssistedLayerRatio = allLayerIds.size > 0 ? round4(aiObservedLayers.size / allLayerIds.size) : 0;
  const aiAssistedStrokeRatio = totalStrokes > 0 ? round4(aiStrokeCount / totalStrokes) : 0;

  let classification: HumanAuthorshipTier = "insufficient-telemetry";
  let score = 0;
  if (totalStrokes > 0 || pressures.length > 0) {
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
    humanAuthorshipScore: score,
    classification,
  };
}

function buildAuthorshipHashChain(
  episodeId: string,
  walStreamSha256Hex: string,
  events: readonly NormalizedWorkEvent[],
): { readonly genesisHex: string; readonly headHex: string; readonly links: readonly AuthorshipHashChainLink[] } {
  const genesisHex = computeSha256Utf8Hex(
    canonicalJsonStringify({ domain: "toonstudio.authorship-chain.v1", episodeId, walStreamSha256Hex }),
  );
  let prevHashHex = genesisHex;
  const links: AuthorshipHashChainLink[] = [];

  for (let i = 0; i < events.length; i += 1) {
    const ev = events[i];
    if (ev === undefined) continue;
    const digest = computePortableDigestSync(
      canonicalJsonStringify({
        sequence: i,
        sourceLsn: ev.sourceLsn,
        sourceEventId: ev.eventId,
        timestampMs: ev.timestampMs,
        opKind: ev.opKind,
        prevHashHex,
        payloadHashHex: ev.payloadDigestHex,
      }),
    );
    links.push({
      sequence: i,
      sourceLsn: ev.sourceLsn,
      sourceEventId: ev.eventId,
      timestampMs: ev.timestampMs,
      opKind: ev.opKind,
      prevHashHex,
      payloadHashHex: ev.payloadDigestHex,
      linkHashHex: digest.sha256Hex,
      fallback64Hex: digest.fallback64Hex,
    });
    prevHashHex = digest.sha256Hex;
  }

  return { genesisHex, headHex: prevHashHex, links };
}

function assembleAuthorshipPackage(
  input: WalTimelapseAuthorshipInput,
  walDigest: PortableDigestResult,
): WalTimelapseAuthorshipPackage {
  const walReplay = replayWalStream(input.walStream, { defaultEpisodeId: input.episodeId });
  const aiLayerIds = input.aiLayerIds ?? [];
  const aiLayerSet = new Set<string>(aiLayerIds);
  const telemetry = input.strokeTelemetry ?? [];

  const timeline = buildWalTimelapseTimeline(input.walStream, walReplay, telemetry, aiLayerIds, input.timelineOptions);
  const metrics = computeAuthorshipMetrics(walReplay, telemetry, aiLayerSet, input.extraUndoCount ?? 0);
  const events = extractCommittedWorkEvents(input.walStream, walReplay, telemetry, aiLayerSet);
  const chain = buildAuthorshipHashChain(walReplay.episodeId, walDigest.sha256Hex, events);
  const workTitleKo = input.workTitleKo ?? `${walReplay.episodeId} 연재 원고`;
  const creatorHandle = input.creatorHandle ?? "local-creator";

  const manifest: C2paCompatibleLocalManifest = {
    schema: "toonstudio.c2pa-compatible-local-manifest.v1",
    c2paVersionHint: "2.1-local-unsigned",
    externalCaSigned: false,
    trustDisclaimerKo:
      "이 매니페스트는 로컬 OPFS WAL과 브러시 입력 이력을 SHA-256 해시 체인으로 봉인한 자체 검증 기록이며, 외부 인증기관(CA) 또는 타임스탬프 기관(TSA)의 공증 서명이 포함되지 않았습니다.",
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
                metrics.classification === "ai-heavy"
                  ? "compositeWithTrainedAlgorithmicMedia"
                  : "digitalArt",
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

/** 자가 점검 및 테스트용 결정적 인간 필압·속도 텔레메트리 픽스처를 생성한다. */
export function createSampleAuthorshipTelemetry(
  baseTimestampMs = 1764300000000,
): readonly BrushStrokeTelemetryEvent[] {
  const events: BrushStrokeTelemetryEvent[] = [];
  for (let s = 0; s < 8; s += 1) {
    const startMs = baseTimestampMs + 400 + s * 650 + (s >= 4 ? 120_000 : 0);
    const samples: BrushStrokePointSample[] = [];
    for (let p = 0; p < 10; p += 1) {
      const t = p / 9;
      const pressure = round4(0.18 + 0.72 * Math.sin(t * Math.PI) * (0.82 + ((s + p) % 3) * 0.08));
      samples.push({
        x: round4(120 + s * 35 + p * (8 + (p % 4) * 3.5)),
        y: round4(200 + Math.sin((s + p) * 0.65) * 42 + p * 6),
        pressure: clamp(pressure, 0.05, 0.99),
        timestampMs: startMs + p * (14 + (p % 3) * 7),
        tiltDeg: 18 + ((s * 5 + p * 3) % 24),
      });
    }
    events.push({
      strokeId: s === 0 ? "stroke-001" : `stroke-tele-${String(s + 1).padStart(3, "0")}`,
      layerId: "layer-ink",
      timestampMs: startMs,
      durationMs: 240,
      source: "human-stylus",
      samples,
      isUndoOrErase: s === 6,
    });
  }
  return events;
}
