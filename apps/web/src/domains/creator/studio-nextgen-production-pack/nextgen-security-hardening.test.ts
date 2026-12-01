import { describe, expect, it } from "vitest";
import {
  encodeJsonPayload,
  encodeWalStream,
  replayWalStream,
  type WalFrameInput,
} from "../wasm64-wave158-opfs-wal-crash-recovery-and-quota-compactor";
import {
  buildWalTimelapseTimeline,
  createSampleAuthorshipWalScenario,
  createSelfHealingAssetPackage,
  encodeChunkBitmap,
  hexToBytes,
  joinChunksToBytes,
  packageWalTimelapseHumanAuthorship,
  runSelfHealingMerkleRepair,
  schedulePeerChunkRepairs,
  validateSelfHealingManifest,
  verifyAuthorshipHashChain,
  type BrushStrokeTelemetryEvent,
  type P2pRepairPeerCandidate,
  type SelfHealingAssetManifest,
} from "./index";

function createDeterministicBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  for (let i = 0; i < length; i += 1) {
    bytes[i] = ((i * 59 + 23) ^ (i >> 1)) & 0xff;
  }
  return bytes;
}

function buildCommittedAiOnlyWal(): { readonly walStream: Uint8Array; readonly baseTs: number } {
  const baseTs = 1764305000000;
  const episodeId = "ep-ai-audit";
  const frames: WalFrameInput[] = [
    { lsn: 1, txId: 1, opType: "TX_BEGIN", timestampMs: baseTs, payload: encodeJsonPayload({ episodeId }) },
    {
      lsn: 2,
      txId: 1,
      opType: "LAYER_PATCH",
      timestampMs: baseTs + 10,
      payload: encodeJsonPayload({ layerId: "layer-ai", name: "AI 생성 레이어", opacity: 1, visible: true, blendMode: "normal", zIndex: 1 }),
    },
    {
      lsn: 3,
      txId: 1,
      opType: "STROKE_APPEND",
      timestampMs: baseTs + 20,
      payload: encodeJsonPayload({ strokeId: "ai-stroke-1", layerId: "layer-ai", pointCount: 4, colorToken: "oklch(0.3 0.05 240)", widthPx: 3 }),
    },
    {
      lsn: 4,
      txId: 1,
      opType: "STROKE_APPEND",
      timestampMs: baseTs + 30,
      payload: encodeJsonPayload({ strokeId: "ai-stroke-2", layerId: "layer-ai", pointCount: 4, colorToken: "oklch(0.3 0.05 240)", widthPx: 3 }),
    },
    { lsn: 5, txId: 1, opType: "TX_COMMIT", timestampMs: baseTs + 40, payload: encodeJsonPayload({ episodeId }) },
  ];
  return { walStream: encodeWalStream(frames), baseTs };
}

describe("Track-6 보안 감사 보강 회귀 테스트 (P1 3건 + P2 3건)", () => {
  it("[P1-1] AI 판정·레이어/스트로크 ID·샘플 내용·creatorHandle·봉인 지표를 해시 체인에 암호학적으로 결속한다", () => {
    const scenario = createSampleAuthorshipWalScenario();
    const pkg = packageWalTimelapseHumanAuthorship({
      walStream: scenario.walStream,
      creatorHandle: "verified-author",
      strokeTelemetry: scenario.telemetry,
      extraUndoCount: 2,
    });

    expect(verifyAuthorshipHashChain(pkg.manifest).valid).toBe(true);
    const lastLink = pkg.manifest.chainLinks[pkg.manifest.chainLinks.length - 1];
    expect(lastLink?.opKind).toBe("MANIFEST_SEAL");

    // 1) 링크의 isAiOrigin / layerId / strokeId 중 하나라도 위조하면 즉시 실패
    const strokeLinkIdx = pkg.manifest.chainLinks.findIndex((l) => l.opKind === "STROKE_APPEND");
    expect(strokeLinkIdx).toBeGreaterThanOrEqual(0);
    const forgedIsAi = {
      ...pkg.manifest,
      chainLinks: pkg.manifest.chainLinks.map((l, idx) =>
        idx === strokeLinkIdx ? { ...l, isAiOrigin: !l.isAiOrigin } : l,
      ),
    };
    expect(verifyAuthorshipHashChain(forgedIsAi).valid).toBe(false);

    const forgedLayerId = {
      ...pkg.manifest,
      chainLinks: pkg.manifest.chainLinks.map((l, idx) =>
        idx === strokeLinkIdx ? { ...l, layerId: "layer-spoofed" } : l,
      ),
    };
    expect(verifyAuthorshipHashChain(forgedLayerId).valid).toBe(false);

    const forgedStrokeId = {
      ...pkg.manifest,
      chainLinks: pkg.manifest.chainLinks.map((l, idx) =>
        idx === strokeLinkIdx ? { ...l, strokeId: "stroke-spoofed" } : l,
      ),
    };
    expect(verifyAuthorshipHashChain(forgedStrokeId).valid).toBe(false);

    // 2) creatorHandle / sealedMetrics / sealedAiLayerIds / sealedExtraUndoCount / timelineSha256Hex 변조 차단
    expect(verifyAuthorshipHashChain({ ...pkg.manifest, creatorHandle: "impostor" }).valid).toBe(false);
    expect(
      verifyAuthorshipHashChain({
        ...pkg.manifest,
        sealedMetrics: { ...pkg.manifest.sealedMetrics, humanAuthorshipScore: 100, aiAssistedStrokeRatio: 0 },
      }).valid,
    ).toBe(false);
    expect(verifyAuthorshipHashChain({ ...pkg.manifest, sealedAiLayerIds: ["layer-ink"] }).valid).toBe(false);
    expect(verifyAuthorshipHashChain({ ...pkg.manifest, sealedExtraUndoCount: 99 }).valid).toBe(false);
    expect(verifyAuthorshipHashChain({ ...pkg.manifest, timelapseTimelineSha256Hex: "a".repeat(64) }).valid).toBe(false);

    // 3) 샘플 내용 1개 또는 isUndoOrErase 변경 시 해시 체인 헤드가 반드시 변경됨
    const mutatedTelemetry: BrushStrokeTelemetryEvent[] = scenario.telemetry.map((item, idx) =>
      idx === 0
        ? {
            ...item,
            isUndoOrErase: !item.isUndoOrErase,
            samples: item.samples.map((s, si) => (si === 0 ? { ...s, pressure: 0.91 } : s)),
          }
        : item,
    );
    const pkgMutated = packageWalTimelapseHumanAuthorship({
      walStream: scenario.walStream,
      creatorHandle: "verified-author",
      strokeTelemetry: mutatedTelemetry,
      extraUndoCount: 2,
    });
    expect(pkgMutated.manifest.hashChainHeadHex).not.toBe(pkg.manifest.hashChainHeadHex);
  });

  it("[P1-2] WAL에 없는 유령 스트로크·레이어·중복 텔레메트리로 AI 비율 분모를 희석할 수 없다", () => {
    const { walStream, baseTs } = buildCommittedAiOnlyWal();

    // 공격자가 유령 인간 스트로크 30개 + 가짜 레이어 10개 + 실제 strokeId 중복/레이어 불일치 주입
    const spoofedTelemetry: BrushStrokeTelemetryEvent[] = [
      // 레이어가 불일치하는 위조 텔레메트리(무시되어야 함)
      {
        strokeId: "ai-stroke-1",
        layerId: "layer-fake-human",
        timestampMs: baseTs + 20,
        durationMs: 120,
        source: "human-stylus",
        samples: [
          { x: 0, y: 0, pressure: 0.2, timestampMs: baseTs + 20 },
          { x: 30, y: 15, pressure: 0.85, timestampMs: baseTs + 60 },
        ],
      },
      // 정상 일치 AI 스트로크
      {
        strokeId: "ai-stroke-1",
        layerId: "layer-ai",
        timestampMs: baseTs + 20,
        durationMs: 40,
        source: "ai-assist",
        samples: [{ x: 0, y: 0, pressure: 0.5, timestampMs: baseTs + 20 }],
      },
      // 동일 strokeId 중복 주입으로 인간 스트로크 덮어쓰기 시도(무시되어야 함)
      {
        strokeId: "ai-stroke-1",
        layerId: "layer-ai",
        timestampMs: baseTs + 20,
        durationMs: 100,
        source: "human-stylus",
        samples: [
          { x: 0, y: 0, pressure: 0.1, timestampMs: baseTs + 20 },
          { x: 50, y: 20, pressure: 0.9, timestampMs: baseTs + 80 },
        ],
      },
    ];

    for (let i = 0; i < 30; i += 1) {
      spoofedTelemetry.push({
        strokeId: `ghost-human-${String(i)}`,
        layerId: `ghost-layer-${String(i % 10)}`,
        timestampMs: baseTs + 100 + i * 50,
        durationMs: 150,
        source: "human-stylus",
        samples: [
          { x: i * 10, y: 0, pressure: 0.15 + (i % 7) * 0.1, timestampMs: baseTs + 100 + i * 50 },
          { x: i * 10 + 25, y: 12, pressure: 0.85 - (i % 5) * 0.1, timestampMs: baseTs + 140 + i * 50 },
        ],
      });
    }

    const pkg = packageWalTimelapseHumanAuthorship({
      walStream,
      aiLayerIds: ["layer-ai"],
      strokeTelemetry: spoofedTelemetry,
    });

    // 분모는 오직 커밋된 WAL(ai-stroke-1, ai-stroke-2, layer-ai)만 인정
    expect(pkg.metrics.aiStrokeCount).toBe(2);
    expect(pkg.metrics.humanStrokeCount).toBe(0);
    expect(pkg.metrics.aiAssistedStrokeRatio).toBe(1);
    expect(pkg.metrics.aiAssistedLayerRatio).toBe(1);
    expect(pkg.metrics.classification).toBe("ai-heavy");
    expect(pkg.metrics.pressureEntropyBits).toBe(0);
    expect(pkg.metrics.verifiedTelemetryStrokeCount).toBe(1);
    expect(pkg.metrics.ignoredUnverifiedTelemetryCount).toBe(32);
  });

  it("[P1-3] 비잔틴·예외 피어를 즉시 격리하고 후속 청크 재조회를 차단하며 NaN 평판 임계값을 방어한다", () => {
    const original = createDeterministicBytes(256);
    const pkg = createSelfHealingAssetPackage({
      assetId: "ep-byzantine-ban",
      data: original,
      chunkSizeBytes: 32,
      stripeDataChunks: 4,
    });

    // 스트라이프 0에서 3개(0, 1, 2) 손상 -> 최소 2개(0, 1)를 피어로 받아야 함 (+ 스트라이프 1의 5번은 로컬 XOR 복구)
    const localChunks: (Uint8Array | null)[] = pkg.chunks.map((c) => c.slice());
    localChunks[0] = null;
    localChunks[1] = null;
    localChunks[2] = null;
    localChunks[5] = null;

    const allBitmap = encodeChunkBitmap(pkg.manifest.chunkCount, [0, 1, 2, 3, 4, 5, 6, 7]);
    const peers: P2pRepairPeerCandidate[] = [
      { peerId: "peer-throwing", reputationScore: 0.99, latencyMs: 5, availableChunkBitmap: allBitmap },
      { peerId: "peer-byzantine", reputationScore: 0.97, latencyMs: 8, availableChunkBitmap: allBitmap },
      { peerId: "peer-nan-rep", reputationScore: Number.NaN, latencyMs: 1, availableChunkBitmap: allBitmap },
      { peerId: "peer-low-rep", reputationScore: 0.05, latencyMs: 2, availableChunkBitmap: allBitmap },
      { peerId: "peer-honest", reputationScore: 0.88, latencyMs: 20, availableChunkBitmap: allBitmap },
    ];

    // minPeerReputation: NaN 전달 시에도 기본값(0.2)으로 방어되어 peer-low-rep 및 peer-nan-rep가 차단됨
    const planWithNan = schedulePeerChunkRepairs([0, 1], 4, peers, Number.NaN);
    expect(planWithNan[0]?.rankedPeers.some((p) => p.peerId === "peer-nan-rep")).toBe(false);
    expect(planWithNan[0]?.rankedPeers.some((p) => p.peerId === "peer-low-rep")).toBe(false);

    const fetchCounts = new Map<string, number>();
    const report = runSelfHealingMerkleRepair({
      manifest: pkg.manifest,
      localChunks,
      peers,
      minPeerReputation: Number.NaN,
      fetchChunkFromPeer: (peerId, chunkIndex) => {
        fetchCounts.set(peerId, (fetchCounts.get(peerId) ?? 0) + 1);
        if (peerId === "peer-throwing") {
          throw new Error("피어 소켓 강제 종료");
        }
        if (peerId === "peer-byzantine") {
          const poisoned = pkg.chunks[chunkIndex].slice();
          poisoned[0] ^= 0xff;
          return poisoned;
        }
        return pkg.chunks[chunkIndex];
      },
    });

    // throwing·byzantine 피어 모두 0번 청크에서 1회 실패 직후 즉시 격리되어 1번 청크에서 재호출되지 않아야 함
    expect(fetchCounts.get("peer-throwing")).toBe(1);
    expect(fetchCounts.get("peer-byzantine")).toBe(1);
    expect(fetchCounts.get("peer-nan-rep")).toBeUndefined();
    expect(fetchCounts.get("peer-low-rep")).toBeUndefined();
    expect(report.bannedPeerIds).toEqual(["peer-byzantine", "peer-throwing"]);
    expect(report.status).toBe("repaired-with-peers");
    expect(report.merkleRootVerified).toBe(true);
    expect(report.repairedLocallyIndices).toContain(5);
    expect(report.repairedLocallyIndices).toContain(2); // 0, 1 피어 복구 후 2번은 연쇄 XOR 로컬 복구
    expect(joinChunksToBytes(report.healedChunks.filter((c): c is Uint8Array => c !== null))).toEqual(original);
  });

  it("[P2-4] 비-hex/홀수 hexToBytes 거부 및 비정상 머클 매니페스트를 크래시 없이 unrecoverable로 차단한다", () => {
    expect(() => hexToBytes("")).toThrow(RangeError);
    expect(() => hexToBytes("abc")).toThrow(RangeError);
    expect(() => hexToBytes("zzzz")).toThrow(RangeError);
    expect(Array.from(hexToBytes("0a1f"))).toEqual([0x0a, 0x1f]);

    const pkg = createSelfHealingAssetPackage({
      assetId: "ep-manifest-guard",
      data: createDeterministicBytes(128),
      chunkSizeBytes: 32,
      stripeDataChunks: 4,
    });

    const malformedCases: SelfHealingAssetManifest[] = [
      { ...pkg.manifest, chunkCount: 0 },
      { ...pkg.manifest, chunkCount: 100_000 },
      { ...pkg.manifest, merkleRootHex: "not-a-valid-hex" },
      { ...pkg.manifest, leafHashes: ["g".repeat(64), ...pkg.manifest.leafHashes.slice(1)] },
      { ...pkg.manifest, stripeDataChunks: 1 },
      {
        ...pkg.manifest,
        parityStripes: [{ ...pkg.manifest.parityStripes[0], stripeBlockByteLength: 64 }], // > chunkSizeBytes & != parityBytes.length
      },
      { ...pkg.manifest, merkleRootHex: "0".repeat(64) }, // 리프 재계산 루트 불일치
    ];

    for (const badManifest of malformedCases) {
      expect(validateSelfHealingManifest(badManifest).valid).toBe(false);
      const report = runSelfHealingMerkleRepair({
        manifest: badManifest,
        localChunks: pkg.chunks,
      });
      expect(report.status).toBe("unrecoverable");
      expect(report.merkleRootVerified).toBe(false);
      expect(report.manifestValidationErrorKo).not.toBeNull();
    }
  });

  it("[P2-5] 스트라이프 2청크 손상 시 피어가 1개만 복구해 주면 나머지 1개를 로컬 XOR 패리티로 연쇄 완복구한다", () => {
    const original = createDeterministicBytes(128);
    const pkg = createSelfHealingAssetPackage({
      assetId: "ep-xor-cascade",
      data: original,
      chunkSizeBytes: 32,
      stripeDataChunks: 4,
    });

    // 스트라이프 0의 0번·1번 두 청크가 모두 손실되었지만, 피어는 0번 청크만 보유(1번은 어느 피어에도 없음!)
    const localChunks: (Uint8Array | null)[] = pkg.chunks.map((c) => c.slice());
    localChunks[0] = null;
    localChunks[1] = null;

    const peerOnlyHasChunk0: P2pRepairPeerCandidate = {
      peerId: "peer-only-0",
      reputationScore: 0.9,
      latencyMs: 15,
      availableChunkBitmap: encodeChunkBitmap(pkg.manifest.chunkCount, [0]),
    };

    const report = runSelfHealingMerkleRepair({
      manifest: pkg.manifest,
      localChunks,
      peers: [peerOnlyHasChunk0],
      fetchChunkFromPeer: (_peerId, idx) => (idx === 0 ? pkg.chunks[0] : null),
    });

    expect(report.status).toBe("repaired-with-peers");
    expect(report.repairedFromPeers.map((r) => r.chunkIndex)).toEqual([0]);
    expect(report.repairedLocallyIndices).toEqual([1]);
    expect(report.unresolvedChunkIndices).toEqual([]);
    expect(report.merkleRootVerified).toBe(true);
    expect(joinChunksToBytes(report.healedChunks.filter((c): c is Uint8Array => c !== null))).toEqual(original);
  });

  it("[P2-6] 타임라인 수치 옵션에 NaN·Infinity 또는 과대 compressedIdleHoldMs가 들어와도 안전하게 방어한다", () => {
    const scenario = createSampleAuthorshipWalScenario();
    const replay = replayWalStream(scenario.walStream);

    const timeline = buildWalTimelapseTimeline(
      scenario.walStream,
      replay,
      scenario.telemetry,
      [],
      {
        fps: Number.NaN,
        idleGapThresholdMs: 5_000,
        compressedIdleHoldMs: 500_000, // threshold보다 큰 값 -> 5_000으로 클램프되어야 함
        targetKeyframeCount: Number.POSITIVE_INFINITY,
      },
    );

    expect(Number.isFinite(timeline.fps)).toBe(true);
    expect(timeline.fps).toBe(24);
    expect(timeline.compressedIdleMs).toBeGreaterThanOrEqual(0);
    expect(timeline.activeWorkMs).toBeLessThanOrEqual(timeline.rawElapsedMs);
    expect(timeline.compressionRatio).toBeGreaterThanOrEqual(0);
    expect(timeline.compressionRatio).toBeLessThanOrEqual(1);
    for (const span of timeline.idleGapsCompressed) {
      expect(span.compressedGapMs).toBeLessThanOrEqual(5_000);
      expect(span.savedMs).toBeGreaterThanOrEqual(0);
    }
    for (const kf of timeline.keyframes) {
      expect(Number.isFinite(kf.playbackTimeSec)).toBe(true);
      expect(Number.isFinite(kf.playbackFrameIndex)).toBe(true);
    }
  });
});
