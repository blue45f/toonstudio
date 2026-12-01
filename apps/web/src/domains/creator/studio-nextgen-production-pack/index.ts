/**
 * ToonStudio 차세대 실전 제작 팩 (`studio-nextgen-production-pack`) 지연 로드 전용 공개 배럴.
 *
 * - `wal-timelapse-human-authorship-packager`: OPFS WAL(Wave 158) 타임랩스 + C2PA 호환 로컬 창작 증명
 * - `cross-episode-continuity-guardian-bridge`: 다회차 캐릭터 앵커·연표·색온도 교차 감사(Wave 123/139/102)
 * - `print-goods-cmyk-600dpi-bundler`: 단행본·굿즈 통합 인쇄 프리플라이트(Wave 85/127/162)
 * - `p2p-self-healing-merkle-repair`: 오프라인 P2P 자가 치유 머클 트리 + XOR 패리티 + 피어 복구 스케줄러
 *
 * 주의: 초기 Studio 번들을 오염시키지 않도록 반드시 사용자 의도 시점의 동적 `import()`로만 로드한다.
 */

import {
  canonicalJsonStringify,
  computeSha256Utf8Hex,
} from "../wasm64-wave158-opfs-wal-crash-recovery-and-quota-compactor";
import {
  createSampleHairlineInkScenario,
} from "../wasm64-wave162-600dpi-monochrome-ink-hairline-preservation-kernel";
import {
  createSampleAuthorshipWalScenario,
  packageWalTimelapseHumanAuthorship,
  verifyAuthorshipHashChain,
} from "./wal-timelapse-human-authorship-packager";
import {
  auditCrossEpisodeContinuity,
} from "./cross-episode-continuity-guardian-bridge";
import {
  bundlePrintGoodsWithPreflight,
} from "./print-goods-cmyk-600dpi-bundler";
import {
  createSelfHealingAssetPackage,
  encodeChunkBitmap,
  runSelfHealingMerkleRepair,
} from "./p2p-self-healing-merkle-repair";

export {
  buildWalTimelapseTimeline,
  computeDeterministic64Hex,
  computeManifestSealPayloadSha256Hex,
  computePortableDigestAsync,
  computePortableDigestSync,
  createSampleAuthorshipTelemetry,
  createSampleAuthorshipWalScenario,
  packageWalTimelapseHumanAuthorship,
  packageWalTimelapseHumanAuthorshipAsync,
  serializeAuthorshipChainLinkPreimage,
  verifyAuthorshipHashChain,
  type AuthorshipChainOpKind,
  type AuthorshipHashChainLink,
  type BrushStrokePointSample,
  type BrushStrokeTelemetryEvent,
  type C2paCompatibleLocalManifest,
  type HashChainVerificationResult,
  type HumanAuthorshipMetrics,
  type HumanAuthorshipTier,
  type IdleGapCompressionSpan,
  type ManifestSealInputs,
  type PortableDigestResult,
  type PortableHashEngine,
  type StrokeOriginKind,
  type TimelapseKeyframe,
  type TimelapseOpKind,
  type TimelapseSamplingMode,
  type TimelapseTargetDurationSec,
  type TimelapseTimelineOptions,
  type WalTimelapseAuthorshipInput,
  type WalTimelapseAuthorshipPackage,
  type WalTimelapseTimeline,
} from "./wal-timelapse-human-authorship-packager";

export {
  auditCrossEpisodeContinuity,
  kelvinToApproximateSrgb,
  type CharacterContinuityAnchor,
  type CharacterFacialMarkAnchor,
  type CharacterPropAnchor,
  type ContinuityGuardianSeverity,
  type ContinuityGuardianVerdict,
  type ContinuityIssueSourceEngine,
  type ContinuityQuickFixPatch,
  type CrossEpisodeColorTemperatureCheck,
  type CrossEpisodeContinuityInput,
  type CrossEpisodeContinuityIssue,
  type CrossEpisodeContinuityReport,
  type EpisodeContinuitySnapshot,
  type EpisodeCutContinuityInput,
} from "./cross-episode-continuity-guardian-bridge";

export {
  bundlePrintGoodsWithPreflight,
  type CmykTacLimitPercent,
  type PrintGoodsBookOptions,
  type PrintGoodsBundleInput,
  type PrintGoodsBundleResult,
  type PrintGoodsNamingSpec,
  type PrintGoodsSpecificationManifest,
  type PrintGoodsTargetKind,
  type PrintPreflightCheckItem,
  type PrintPreflightVerdict,
} from "./print-goods-cmyk-600dpi-bundler";

export {
  MAX_SELF_HEALING_CHUNK_COUNT,
  SHA256_HEX_PATTERN,
  buildChunkMerkleTree,
  buildMerkleLevelsFromLeafHashes,
  computeMerkleInternalHashHex,
  computeMerkleLeafHashHex,
  createSelfHealingAssetPackage,
  detectCorruptedChunks,
  encodeChunkBitmap,
  generateMerkleProof,
  hasChunkInBitmap,
  hexToBytes,
  isValidSha256Hex,
  joinChunksToBytes,
  reconstructCorruptedChunk,
  runSelfHealingMerkleRepair,
  schedulePeerChunkRepairs,
  splitBytesIntoChunks,
  validateSelfHealingManifest,
  verifyMerkleProof,
  type ChunkCorruptionDetection,
  type ChunkMerkleTree,
  type LocalXorReconstructionResult,
  type MerkleInclusionProof,
  type MerkleProofSibling,
  type P2pRepairPeerCandidate,
  type PeerRepairPlanEntry,
  type PeerRepairTransferRecord,
  type RankedPeerCandidate,
  type RejectedPeerChunkAttempt,
  type SelfHealingAssetManifest,
  type SelfHealingRepairInput,
  type SelfHealingRepairReport,
  type SelfHealingRepairStatus,
  type XorParityStripe,
} from "./p2p-self-healing-merkle-repair";

export interface NextgenPackSubsystemCheck {
  readonly subsystemId:
    | "wal-timelapse-authorship"
    | "cross-episode-continuity"
    | "print-goods-preflight"
    | "p2p-merkle-self-healing";
  readonly labelKo: string;
  readonly passed: boolean;
  readonly detailKo: string;
}

export interface NextgenProductionPackSelfCheckResult {
  readonly healthy: boolean;
  readonly passedCount: number;
  readonly totalCount: number;
  readonly checks: readonly NextgenPackSubsystemCheck[];
  readonly selfCheckSha256Hex: string;
  readonly summaryKo: string;
}

function buildCompactPrintSafeRgba(width: number, height: number): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    const p = i * 4;
    rgba[p] = 212;
    rgba[p + 1] = 196;
    rgba[p + 2] = 182;
    rgba[p + 3] = 255;
  }
  return rgba;
}

/**
 * 차세대 제작 팩 4대 서브시스템의 통합 자가 점검을 결정적으로 실행한다.
 * (지연 로드 호출 전용 — 초기 앱 진입 그래프에는 포함하지 않는다.)
 */
export function runNextgenProductionPackSelfCheck(): NextgenProductionPackSelfCheckResult {
  // 1) WAL 타임랩스 & 인간 창작 증명 점검 (WAL 커밋 스트로크와 1:1 정합 텔레메트리 사용)
  const walScenario = createSampleAuthorshipWalScenario();
  const authorshipPkg = packageWalTimelapseHumanAuthorship({
    walStream: walScenario.walStream,
    workTitleKo: "자가점검 42화 원고",
    creatorHandle: "self-check-artist",
    strokeTelemetry: walScenario.telemetry,
    timelineOptions: { targetDurationSec: 30, samplingMode: "density-weighted" },
  });
  const chainCheck = verifyAuthorshipHashChain(authorshipPkg.manifest);
  const walPassed =
    chainCheck.valid &&
    authorshipPkg.manifest.externalCaSigned === false &&
    authorshipPkg.timeline.keyframes.length >= 2 &&
    authorshipPkg.timeline.compressedIdleMs > 0 &&
    authorshipPkg.metrics.pressureEntropyBits > 1;

  // 2) 다회차 연속성 가디언 브리지 점검
  const continuityReport = auditCrossEpisodeContinuity({
    seriesId: "self-check-series",
    seriesTitleKo: "자가점검 연재작",
    characters: [
      {
        characterId: "seo-jin",
        nameKo: "서진",
        birthYear: 2002,
        birthMonth: 3,
        birthDay: 15,
        initialLocationId: "seoul-rooftop",
        wardrobePresets: [
          {
            characterId: "seo-jin",
            characterNameKo: "서진",
            outfitId: "trench",
            outfitLabelKo: "네이비 트렌치",
            slots: [
              {
                slotId: "coat",
                category: "outerwear",
                labelKo: "트렌치코트",
                required: true,
                canonicalSrgb: [40, 52, 76],
                maxAllowedOklabDeltaE: 0.08,
                importance: "signature",
              },
            ],
          },
        ],
        facialMarks: [
          {
            markId: "cheek-scar",
            labelKo: "오른쪽 뺨 흉터",
            kind: "scar",
            side: "right",
            permanent: true,
          },
        ],
      },
    ],
    episodes: [
      {
        episodeNumber: 1,
        episodeId: "EP-01",
        titleKo: "1화 도입",
        worldDateIso: "2026-04-10",
        locationId: "seoul-rooftop",
        depictedSeason: "spring",
        sceneColorTemperatureKelvin: 5400,
        depictedAges: { "seo-jin": 24 },
        cuts: [
          {
            cutId: "c1",
            cutIndex: 1,
            characterId: "seo-jin",
            slots: [
              { slotId: "coat", present: true, observedSrgb: [42, 54, 78] },
              { slotId: "cheek-scar", present: true, observedHandedness: "right" },
            ],
          },
        ],
      },
      {
        episodeNumber: 2,
        episodeId: "EP-02",
        titleKo: "2화 전개",
        worldDateIso: "2026-04-10",
        locationId: "seoul-rooftop",
        depictedSeason: "spring",
        sceneColorTemperatureKelvin: 5600,
        continuesPreviousEpisodeScene: true,
        depictedAges: { "seo-jin": 24 },
        cuts: [
          {
            cutId: "c1",
            cutIndex: 1,
            characterId: "seo-jin",
            slots: [
              { slotId: "coat", present: true, observedSrgb: [41, 53, 77] },
              { slotId: "cheek-scar", present: true, observedHandedness: "right" },
            ],
          },
        ],
      },
    ],
  });
  const continuityPassed =
    continuityReport.verdict === "pass" &&
    continuityReport.criticalCount === 0 &&
    continuityReport.auditedEpisodeNumbers.length === 2;

  // 3) 단행본·굿즈 통합 CMYK + 600DPI 프리플라이트 점검
  const inkSample = createSampleHairlineInkScenario({ dpi: 600 });
  const printResult = bundlePrintGoodsWithPreflight({
    workSlug: "self-check-vol1",
    workTitleKo: "자가점검 단행본 1권",
    targetKind: "tankobon-book",
    bleedMm: 3,
    artworkDpi: 300,
    maxTotalInkLimitPercent: 300,
    colorArtworkRgba: buildCompactPrintSafeRgba(16, 16),
    monochromeInkPlate: inkSample.grayscale,
    bookOptions: { rawPageCount: 128, bindingMethod: "perfect-bound-pur" },
    rightsBomAssets: [
      {
        assetId: "art-01",
        assetName: "표지 원화",
        assetKind: "character-art",
        licenseStatus: "verified-commercial",
        licenseHolder: "작가 본인",
        commercialMerchAllowed: true,
      },
    ],
  });
  const printPassed =
    printResult.releaseApproved &&
    printResult.specification.estimatedSpineWidthMm !== null &&
    printResult.specification.estimatedSpineWidthMm > 0 &&
    printResult.monochromeInkOutput !== null;

  // 4) P2P 자가 치유 머클 복구(로컬 XOR 단일 복구) 점검
  const samplePayload = new Uint8Array(256);
  for (let i = 0; i < samplePayload.length; i += 1) {
    samplePayload[i] = (i * 37 + 11) & 0xff;
  }
  const pkg = createSelfHealingAssetPackage({
    assetId: "self-check-asset",
    data: samplePayload,
    chunkSizeBytes: 32,
    stripeDataChunks: 4,
  });
  const damagedChunks = pkg.chunks.map((c) => c.slice());
  const targetChunk = damagedChunks[2];
  if (targetChunk !== undefined) {
    targetChunk[0] = (targetChunk[0] ?? 0) ^ 0xff;
  }
  const repairReport = runSelfHealingMerkleRepair({
    manifest: pkg.manifest,
    localChunks: damagedChunks,
    peers: [
      {
        peerId: "peer-backup",
        reputationScore: 0.95,
        latencyMs: 25,
        availableChunkBitmap: encodeChunkBitmap(pkg.manifest.chunkCount, [0, 1, 2, 3, 4, 5, 6, 7]),
      },
    ],
  });
  const merklePassed =
    repairReport.status === "repaired-locally" &&
    repairReport.merkleRootVerified &&
    repairReport.repairedLocallyIndices.length === 1;

  const checks: NextgenPackSubsystemCheck[] = [
    {
      subsystemId: "wal-timelapse-authorship",
      labelKo: "OPFS WAL 타임랩스 · 인간 창작 증명",
      passed: walPassed,
      detailKo: authorshipPkg.summaryKo,
    },
    {
      subsystemId: "cross-episode-continuity",
      labelKo: "다회차 연속성 가디언 브리지",
      passed: continuityPassed,
      detailKo: continuityReport.summaryKo,
    },
    {
      subsystemId: "print-goods-preflight",
      labelKo: "단행본·굿즈 CMYK/600DPI 번들러",
      passed: printPassed,
      detailKo: printResult.summaryKo,
    },
    {
      subsystemId: "p2p-merkle-self-healing",
      labelKo: "P2P 자가 치유 머클 복구 프로토콜",
      passed: merklePassed,
      detailKo: repairReport.summaryKo,
    },
  ];

  const passedCount = checks.filter((c) => c.passed).length;
  const healthy = passedCount === checks.length;
  const selfCheckSha256Hex = computeSha256Utf8Hex(
    canonicalJsonStringify({
      healthy,
      walHead: authorshipPkg.manifest.hashChainHeadHex,
      continuitySha: continuityReport.reportSha256Hex,
      printSha: printResult.specification.manifestSha256Hex,
      merkleRoot: repairReport.reverifiedMerkleRootHex,
    }),
  );

  return {
    healthy,
    passedCount,
    totalCount: checks.length,
    checks,
    selfCheckSha256Hex,
    summaryKo: `차세대 제작 팩 자가 점검 ${healthy ? "전체 통과" : "일부 실패"} (${String(passedCount)}/${String(checks.length)}).`,
  };
}
