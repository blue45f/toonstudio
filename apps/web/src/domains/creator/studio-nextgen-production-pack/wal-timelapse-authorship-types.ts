/**
 * WAL 타임랩스 · 인간 창작 증명 매니페스트 타입 계약,
 * 포터블 SHA-256 / 64비트 결정적 폴백 다이제스트, 봉인 링크 포함 해시 체인 검증기.
 */

import {
  canonicalJsonStringify,
  computeSha256Hex,
  computeSha256Utf8Hex,
  type WalReplayResult,
} from "../wasm64-wave158-opfs-wal-crash-recovery-and-quota-compactor";

export type TimelapseTargetDurationSec = 15 | 30 | 60;
export type TimelapseSamplingMode = "uniform" | "density-weighted";
export type StrokeOriginKind = "human-stylus" | "human-mouse" | "ai-assist" | "vector-template";
export type HumanAuthorshipTier =
  | "human-primary"
  | "hybrid-assisted"
  | "ai-heavy"
  | "insufficient-telemetry";
export type PortableHashEngine = "webcrypto-sha256" | "pure-ts-fips180-4";
export type TimelapseOpKind =
  | "STROKE_APPEND"
  | "LAYER_PATCH"
  | "PANEL_UPDATE"
  | "CHECKPOINT"
  | "TELEMETRY_STROKE";
export type AuthorshipChainOpKind = TimelapseOpKind | "MANIFEST_SEAL";

export interface BrushStrokePointSample {
  readonly x: number;
  readonly y: number;
  readonly pressure: number;
  readonly timestampMs: number;
  readonly tiltDeg?: number;
}

export interface BrushStrokeTelemetryEvent {
  readonly strokeId: string;
  readonly layerId: string;
  readonly timestampMs: number;
  readonly durationMs: number;
  readonly source: StrokeOriginKind;
  readonly samples: readonly BrushStrokePointSample[];
  readonly isUndoOrErase?: boolean;
}

export interface TimelapseTimelineOptions {
  readonly targetDurationSec?: TimelapseTargetDurationSec;
  readonly fps?: number;
  readonly samplingMode?: TimelapseSamplingMode;
  readonly idleGapThresholdMs?: number;
  readonly compressedIdleHoldMs?: number;
  readonly targetKeyframeCount?: number;
}

export interface IdleGapCompressionSpan {
  readonly afterEventIndex: number;
  readonly startTimestampMs: number;
  readonly endTimestampMs: number;
  readonly rawGapMs: number;
  readonly compressedGapMs: number;
  readonly savedMs: number;
}

export interface TimelapseKeyframe {
  readonly keyframeIndex: number;
  readonly playbackTimeSec: number;
  readonly playbackFrameIndex: number;
  readonly sourceEventId: string;
  readonly sourceLsn: number | null;
  readonly sourceTimestampMs: number;
  readonly activeWorkOffsetMs: number;
  readonly opKind: TimelapseOpKind;
  readonly layerId: string | null;
  readonly cumulativeCommittedOps: number;
  readonly cumulativeStrokeCount: number;
  readonly localDensityScore: number;
  readonly eventDigestHex: string;
}

export interface WalTimelapseTimeline {
  readonly episodeId: string;
  readonly targetDurationSec: TimelapseTargetDurationSec;
  readonly fps: number;
  readonly totalPlaybackFrames: number;
  readonly samplingMode: TimelapseSamplingMode;
  readonly rawEventCount: number;
  readonly rawElapsedMs: number;
  readonly activeWorkMs: number;
  readonly compressedIdleMs: number;
  readonly compressionRatio: number;
  readonly idleGapsCompressed: readonly IdleGapCompressionSpan[];
  readonly keyframes: readonly TimelapseKeyframe[];
  readonly timelineSha256Hex: string;
}

export interface HumanAuthorshipMetrics {
  readonly pressureEntropyBits: number;
  readonly velocityEntropyBits: number;
  readonly totalStrokeSamples: number;
  readonly revisionAndUndoRatio: number;
  readonly revisionEventCount: number;
  readonly totalActionAttempts: number;
  readonly aiAssistedLayerRatio: number;
  readonly aiAssistedStrokeRatio: number;
  readonly humanStrokeCount: number;
  readonly aiStrokeCount: number;
  readonly verifiedTelemetryStrokeCount: number;
  readonly ignoredUnverifiedTelemetryCount: number;
  readonly humanAuthorshipScore: number;
  readonly classification: HumanAuthorshipTier;
}

export interface AuthorshipHashChainLink {
  readonly sequence: number;
  readonly sourceLsn: number | null;
  readonly sourceEventId: string;
  readonly timestampMs: number;
  readonly opKind: AuthorshipChainOpKind;
  readonly isAiOrigin: boolean;
  readonly layerId: string | null;
  readonly strokeId: string | null;
  readonly prevHashHex: string;
  readonly payloadHashHex: string;
  readonly linkHashHex: string;
  readonly fallback64Hex: string;
}

export interface ManifestSealInputs {
  readonly metrics: HumanAuthorshipMetrics;
  readonly sortedAiLayerIds: readonly string[];
  readonly extraUndoCount: number;
  readonly creatorHandle: string;
  readonly timelineSha256Hex: string;
}

export interface C2paCompatibleLocalManifest {
  readonly schema: "toonstudio.c2pa-compatible-local-manifest.v1";
  readonly c2paVersionHint: "2.1-local-unsigned";
  readonly externalCaSigned: false;
  readonly trustDisclaimerKo: string;
  readonly claimGenerator: string;
  readonly instanceId: string;
  readonly episodeId: string;
  readonly workTitleKo: string;
  readonly creatorHandle: string;
  readonly hashEngine: PortableHashEngine;
  readonly walStreamSha256Hex: string;
  readonly walStreamFallback64Hex: string;
  readonly recoveredStateSha256Hex: string;
  readonly timelapseTimelineSha256Hex: string;
  readonly sealedMetrics: HumanAuthorshipMetrics;
  readonly sealedAiLayerIds: readonly string[];
  readonly sealedExtraUndoCount: number;
  readonly sealPayloadSha256Hex: string;
  readonly hashChainGenesisHex: string;
  readonly hashChainHeadHex: string;
  readonly hashChainLength: number;
  readonly assertions: readonly {
    readonly label: string;
    readonly data: Readonly<Record<string, unknown>>;
  }[];
  readonly chainLinks: readonly AuthorshipHashChainLink[];
}

export interface WalTimelapseAuthorshipInput {
  readonly walStream: Uint8Array;
  readonly episodeId?: string;
  readonly workTitleKo?: string;
  readonly creatorHandle?: string;
  readonly strokeTelemetry?: readonly BrushStrokeTelemetryEvent[];
  readonly aiLayerIds?: readonly string[];
  readonly extraUndoCount?: number;
  readonly timelineOptions?: TimelapseTimelineOptions;
  readonly forceFallbackHash?: boolean;
}

export interface WalTimelapseAuthorshipPackage {
  readonly walReplay: WalReplayResult;
  readonly timeline: WalTimelapseTimeline;
  readonly metrics: HumanAuthorshipMetrics;
  readonly manifest: C2paCompatibleLocalManifest;
  readonly summaryKo: string;
}

export interface PortableDigestResult {
  readonly sha256Hex: string;
  readonly fallback64Hex: string;
  readonly engine: PortableHashEngine;
}

export interface HashChainVerificationResult {
  readonly valid: boolean;
  readonly checkedLinks: number;
  readonly failureReasonKo: string | null;
}

const TEXT_ENCODER = new TextEncoder();

function uint32Hex(value: number): string {
  return (value >>> 0).toString(16).padStart(8, "0");
}

/** WebCrypto 미지원 환경에서도 동작하는 ES2017 결정적 64비트 이중 FNV/Murmur 해시(16자리 hex). */
export function computeDeterministic64Hex(bytes: Uint8Array): string {
  let h1 = 0x811c9dc5;
  let h2 = 0xcbf29ce4;
  for (let i = 0; i < bytes.length; i += 1) {
    const b = bytes[i] ?? 0;
    h1 ^= b;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= (b + ((i * 31) & 0xff)) & 0xff;
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
    h2 = ((h2 << 13) | (h2 >>> 19)) >>> 0;
  }
  h1 ^= bytes.length >>> 0;
  h1 = Math.imul(h1 ^ (h1 >>> 16), 0x85ebca6b) >>> 0;
  h2 ^= (bytes.length * 0x9e3779b1) >>> 0;
  h2 = Math.imul(h2 ^ (h2 >>> 13), 0xc2b2ae35) >>> 0;
  return uint32Hex(h1) + uint32Hex(h2);
}

/** 동기 SHA-256(Wave 158 FIPS 180-4) + 64비트 결정적 폴백 지문을 함께 계산한다. */
export function computePortableDigestSync(input: Uint8Array | string): PortableDigestResult {
  const bytes = typeof input === "string" ? TEXT_ENCODER.encode(input) : input;
  return {
    sha256Hex: computeSha256Hex(bytes),
    fallback64Hex: computeDeterministic64Hex(bytes),
    engine: "pure-ts-fips180-4",
  };
}

/**
 * WebCrypto `crypto.subtle.digest("SHA-256")`가 있으면 우선 사용하고,
 * 미지원 환경(또는 `forceFallback: true`)에서는 Wave 158 순수 TS FIPS 180-4 SHA-256으로 폴백한다.
 */
export async function computePortableDigestAsync(
  input: Uint8Array | string,
  options: { readonly forceFallback?: boolean } = {},
): Promise<PortableDigestResult> {
  const bytes = typeof input === "string" ? TEXT_ENCODER.encode(input) : input;
  const fallback64Hex = computeDeterministic64Hex(bytes);
  const subtle = options.forceFallback === true ? undefined : globalThis.crypto?.subtle;

  if (subtle !== undefined && typeof subtle.digest === "function") {
    try {
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const digestBuf = await subtle.digest("SHA-256", copy.buffer);
      const digestView = new Uint8Array(digestBuf);
      let hex = "";
      for (let i = 0; i < digestView.length; i += 1) {
        hex += (digestView[i] ?? 0).toString(16).padStart(2, "0");
      }
      if (hex.length === 64) {
        return { sha256Hex: hex, fallback64Hex, engine: "webcrypto-sha256" };
      }
    } catch {
      // 비보안 컨텍스트 등 WebCrypto 제한 환경에서는 순수 TS FIPS 180-4 구현으로 안전 폴백
    }
  }

  return {
    sha256Hex: computeSha256Hex(bytes),
    fallback64Hex,
    engine: "pure-ts-fips180-4",
  };
}

/** 매니페스트 최종 봉인(seal) 링크의 정규 SHA-256 페이로드 다이제스트를 계산한다. */
export function computeManifestSealPayloadSha256Hex(seal: ManifestSealInputs): string {
  const normalizedAiLayerIds = Array.from(new Set(seal.sortedAiLayerIds)).sort();
  return computeSha256Utf8Hex(
    canonicalJsonStringify({
      metrics: seal.metrics,
      sortedAiLayerIds: normalizedAiLayerIds,
      extraUndoCount: seal.extraUndoCount,
      creatorHandle: seal.creatorHandle,
      timelineSha256Hex: seal.timelineSha256Hex,
    }),
  );
}

/** 해시 체인 단일 링크의 정규 프리이미지 문자열을 생성한다. */
export function serializeAuthorshipChainLinkPreimage(link: {
  readonly sequence: number;
  readonly sourceLsn: number | null;
  readonly sourceEventId: string;
  readonly timestampMs: number;
  readonly opKind: AuthorshipChainOpKind;
  readonly isAiOrigin: boolean;
  readonly layerId: string | null;
  readonly strokeId: string | null;
  readonly prevHashHex: string;
  readonly payloadHashHex: string;
}): string {
  return canonicalJsonStringify({
    sequence: link.sequence,
    sourceLsn: link.sourceLsn,
    sourceEventId: link.sourceEventId,
    timestampMs: link.timestampMs,
    opKind: link.opKind,
    isAiOrigin: link.isAiOrigin,
    layerId: link.layerId,
    strokeId: link.strokeId,
    prevHashHex: link.prevHashHex,
    payloadHashHex: link.payloadHashHex,
  });
}

/** 로컬 C2PA 호환 매니페스트의 SHA-256 해시 체인·봉인 링크·비-CA 명시 규칙을 검증한다. */
export function verifyAuthorshipHashChain(
  manifest: C2paCompatibleLocalManifest,
): HashChainVerificationResult {
  if (manifest.externalCaSigned !== false) {
    return {
      valid: false,
      checkedLinks: 0,
      failureReasonKo: "로컬 자체 봉인 매니페스트는 externalCaSigned=false 여야 해요.",
    };
  }
  const expectedGenesis = computeSha256Utf8Hex(
    canonicalJsonStringify({
      domain: "toonstudio.authorship-chain.v1",
      episodeId: manifest.episodeId,
      walStreamSha256Hex: manifest.walStreamSha256Hex,
    }),
  );
  if (manifest.hashChainGenesisHex !== expectedGenesis) {
    return {
      valid: false,
      checkedLinks: 0,
      failureReasonKo: "제네시스 해시가 WAL 스트림 원본 해시와 일치하지 않아요.",
    };
  }
  if (manifest.chainLinks.length === 0) {
    return {
      valid: false,
      checkedLinks: 0,
      failureReasonKo: "해시 체인에 최종 봉인(MANIFEST_SEAL) 링크가 없어요.",
    };
  }

  let expectedPrev = expectedGenesis;
  for (let i = 0; i < manifest.chainLinks.length; i += 1) {
    const link = manifest.chainLinks[i];
    if (link === undefined) continue;
    if (link.sequence !== i || link.prevHashHex !== expectedPrev) {
      return {
        valid: false,
        checkedLinks: i,
        failureReasonKo: `${String(i)}번 링크의 이전 해시 연결이 끊겼어요.`,
      };
    }
    const recomputed = computePortableDigestSync(serializeAuthorshipChainLinkPreimage(link));
    if (recomputed.sha256Hex !== link.linkHashHex || recomputed.fallback64Hex !== link.fallback64Hex) {
      return {
        valid: false,
        checkedLinks: i,
        failureReasonKo: `${String(i)}번 링크(${link.sourceEventId})의 해시가 변조됐어요.`,
      };
    }
    expectedPrev = link.linkHashHex;
  }

  const lastLink = manifest.chainLinks[manifest.chainLinks.length - 1];
  const expectedSealPayload = computeManifestSealPayloadSha256Hex({
    metrics: manifest.sealedMetrics,
    sortedAiLayerIds: manifest.sealedAiLayerIds,
    extraUndoCount: manifest.sealedExtraUndoCount,
    creatorHandle: manifest.creatorHandle,
    timelineSha256Hex: manifest.timelapseTimelineSha256Hex,
  });

  if (
    lastLink === undefined ||
    lastLink.opKind !== "MANIFEST_SEAL" ||
    manifest.sealPayloadSha256Hex !== expectedSealPayload ||
    lastLink.payloadHashHex !== expectedSealPayload
  ) {
    return {
      valid: false,
      checkedLinks: manifest.chainLinks.length,
      failureReasonKo: "최종 봉인 링크의 지표·AI 레이어·작성자·타임라인 해시가 변조됐어요.",
    };
  }

  // assertion 사본에 담긴 지표도 봉인 지표와 일치하는지 교차 확인
  const metricsAssertion = manifest.assertions.find(
    (item) => item.label === "toonstudio.human-authorship-metrics.v1",
  );
  if (metricsAssertion !== undefined) {
    const data = metricsAssertion.data;
    if (
      data.classification !== manifest.sealedMetrics.classification ||
      data.humanAuthorshipScore !== manifest.sealedMetrics.humanAuthorshipScore ||
      data.pressureEntropyBits !== manifest.sealedMetrics.pressureEntropyBits ||
      data.velocityEntropyBits !== manifest.sealedMetrics.velocityEntropyBits ||
      data.aiAssistedLayerRatio !== manifest.sealedMetrics.aiAssistedLayerRatio ||
      data.aiAssistedStrokeRatio !== manifest.sealedMetrics.aiAssistedStrokeRatio
    ) {
      return {
        valid: false,
        checkedLinks: manifest.chainLinks.length,
        failureReasonKo: "매니페스트 어서션의 창작 지표가 봉인된 해시 지표와 불일치해요.",
      };
    }
  }

  if (expectedPrev !== manifest.hashChainHeadHex || manifest.chainLinks.length !== manifest.hashChainLength) {
    return {
      valid: false,
      checkedLinks: manifest.chainLinks.length,
      failureReasonKo: "최종 해시 체인 헤드 또는 링크 개수가 일치하지 않아요.",
    };
  }

  return { valid: true, checkedLinks: manifest.chainLinks.length, failureReasonKo: null };
}
