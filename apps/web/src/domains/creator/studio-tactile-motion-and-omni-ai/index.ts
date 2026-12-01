/**
 * Track-7 지연 로드 전용 통합 진입점 (`studio-tactile-motion-and-omni-ai`).
 *
 * - Studio 초기 진입(eager) 그래프에는 절대 정적 import하지 않는다.
 * - Paseo 음향 위원회·한국어 의성어 SFX 디렉터, 자이로·회전 어댑티브 캔버스(16B 공간 광원 코덱),
 *   Remotion 4.0.545 모션툰/타임랩스/ToonMesh 120프레임 샤딩 컴파일러, 옴니-LLM 하이브리드 라우터를 제공한다.
 */

import {
  SPATIAL_LIGHT_PACKET_BYTES,
  computeGyroDepthParallaxLayers,
  computeVirtualLightDirection,
  createOrientationAdaptiveCanvasState,
  decodeSpatialLightPacket16B,
  encodeSpatialLightPacket16B,
  eulerDegToUnitQuaternion,
  stepOrientationAdaptiveCanvas,
} from "./gyro-orientation-adaptive-canvas";
import { createOmniLlmStudioOrchestrator } from "./omni-llm-studio-orchestrator";
import {
  arrangeKoreanWebtoonSfxTimeline,
  listPaseoStandardSubstratePresets,
  parsePaseoAcousticProfileJson,
  serializePaseoAcousticProfileJson,
} from "./paseo-acoustic-and-sfx-director";
import {
  TOONMESH_DEFAULT_SHARD_FRAMES,
  buildToonMeshRenderShardManifest,
  compileVariableSpeedTimelapseComposition,
  compileVerticalShortsPvComposition,
} from "./remotion-webtoon-motion-compiler";

export {
  PASEO_ACOUSTIC_SCHEMA_VERSION,
  PASEO_DESK_MATERIALS,
  arrangeKoreanWebtoonSfxTimeline,
  compilePaseoAcousticProfile,
  listPaseoStandardSubstratePresets,
  parseKoreanOnomatopoeiaToken,
  parsePaseoAcousticProfileJson,
  serializePaseoAcousticProfileJson,
  validatePaseoAcousticProfile,
  type ArrangeKoreanSfxTimelineInput,
  type ArrangedSfxCue,
  type ArrangedWebtoonSfxTimeline,
  type KoreanOnomatopoeiaCanonicalId,
  type ParsedKoreanOnomatopoeia,
  type PaseoAcousticCommitteeRole,
  type PaseoAcousticCompileInput,
  type PaseoAcousticDspParams,
  type PaseoAcousticHapticParams,
  type PaseoAcousticProfile,
  type PaseoAcousticValidationResult,
  type PaseoCommitteeReviewNote,
  type PaseoDeskMaterialId,
  type PaseoDeskMaterialSpec,
  type SfxWebAudioLayerSpec,
  type WebtoonSceneMoodId,
  type WebtoonSfxPanelCueInput,
} from "./paseo-acoustic-and-sfx-director";

export {
  DEFAULT_ORIENTATION_HYSTERESIS_DEG,
  ORIENTATION_BOUNDARY_DEG,
  SPATIAL_LIGHT_PACKET_BYTES,
  computeGravityPigmentFlow,
  computeGyroDepthParallaxLayers,
  computeVirtualLightDirection,
  createOrientationAdaptiveCanvasState,
  decodeSpatialLightPacket16B,
  encodeSpatialLightPacket16B,
  eulerDegToUnitQuaternion,
  foldOrientationAngleToQuarterTurn,
  normalizeQuaternion,
  normalizeVec3,
  resolveEffectiveReducedMotion,
  rotateVec3ByQuaternion,
  stepOrientationAdaptiveCanvas,
  type AdaptiveCanvasLayoutMode,
  type AdaptiveCanvasOrientation,
  type AdaptiveCanvasOverrideMode,
  type DecodeSpatialLightPacketOptions,
  type DepthParallaxLayerInput,
  type DepthParallaxLayerOffset,
  type GravityPigmentFlowInput,
  type GravityPigmentFlowVector,
  type GyroDepthParallaxFrame,
  type GyroEulerDeg,
  type OrientationAdaptiveCanvasState,
  type OrientationSensorSample,
  type SpatialLightPacketDecodeResult,
  type SpatialLightPacketPayload,
  type UnitQuaternion,
  type Vec3,
  type VirtualLightSolution,
} from "./gyro-orientation-adaptive-canvas";

export {
  REMOTION_TARGET_VERSION,
  SHORTS_PV_HEIGHT_PX,
  SHORTS_PV_WIDTH_PX,
  TOONMESH_DEFAULT_SHARD_FRAMES,
  buildToonMeshRenderShardManifest,
  compileVariableSpeedTimelapseComposition,
  compileVerticalShortsPvComposition,
  computeDeterministicManifestDigest,
  evaluateRemotionSpring,
  type BuildToonMeshShardManifestInput,
  type CompileTimelapseInput,
  type CompileVerticalShortsPvInput,
  type OpfsWalStrokeRecord,
  type RemotionAudioTrackCue,
  type RemotionCameraKeyframe,
  type RemotionCompositionDescriptor,
  type RemotionPvSceneSequence,
  type RemotionSpringConfig,
  type RemotionSubtitleCue,
  type RemotionSupportedFps,
  type TimelapseAsmrAudioSegment,
  type TimelapseDrawingStage,
  type TimelapseTimelineSegment,
  type ToonMeshRenderPeerNode,
  type ToonMeshRenderShard,
  type ToonMeshShardRenderManifest,
  type VariableSpeedTimelapseManifest,
  type VerticalShortsPvManifest,
  type WebtoonCameraMotionPreset,
  type WebtoonPvDepthLayerSpec,
  type WebtoonPvPanelInput,
} from "./remotion-webtoon-motion-compiler";

export {
  OMNI_LLM_PROVIDER_CATALOG,
  OmniLlmStudioOrchestrator,
  createOmniLlmStudioOrchestrator,
  selectOmniLlmRoute,
  type ExternalOmniLlmProviderId,
  type OmniLlmBillingMode,
  type OmniLlmBudgetConfig,
  type OmniLlmBudgetLedgerSnapshot,
  type OmniLlmCacheHitKind,
  type OmniLlmConsensusVerdict,
  type OmniLlmExecutionMode,
  type OmniLlmLiveAdapter,
  type OmniLlmLiveAdapterRequest,
  type OmniLlmLiveAdapterResponse,
  type OmniLlmOrchestratorOptions,
  type OmniLlmProviderCatalogEntry,
  type OmniLlmProviderId,
  type OmniLlmRouteDecision,
  type OmniLlmRoutingTier,
  type OmniLlmTaskKind,
  type OmniLlmTaskRequest,
  type OmniLlmTaskResult,
  type TriModelConsensusRequest,
  type TriModelConsensusResult,
  type TriModelSpecialistVote,
} from "./omni-llm-studio-orchestrator";

export interface TactileMotionOmniAiSelfCheckItem {
  readonly id: string;
  readonly labelKo: string;
  readonly passed: boolean;
  readonly detailKo: string;
}

export interface TactileMotionOmniAiSelfCheckReport {
  readonly ok: boolean;
  readonly externalApiInvoked: false;
  readonly elapsedMs: number;
  readonly checks: readonly TactileMotionOmniAiSelfCheckItem[];
}

/** 4대 서브시스템(Paseo 음향·자이로 16B 코덱·Remotion 샤딩·옴니-LLM 예산 방어)을 오프라인 결정론적으로 통합 점검한다. */
export async function runTactileMotionAndOmniAiSelfCheck(): Promise<TactileMotionOmniAiSelfCheckReport> {
  const started = globalThis.performance?.now?.() ?? Date.now();
  const checks: TactileMotionOmniAiSelfCheckItem[] = [];

  // 1. Paseo 5종 필기 기판 + 한국어 의성어 Wave 114 타임라인 점검
  const presets = listPaseoStandardSubstratePresets("gpen-ink", "quiet-atelier");
  const roundTrip = presets[0] ? parsePaseoAcousticProfileJson(serializePaseoAcousticProfileJson(presets[0])) : { ok: false as const, errors: ["없음"] };
  const sfxTimeline = arrangeKoreanWebtoonSfxTimeline({
    episodeId: "self-check-ep01",
    mood: "action",
    sampleRateHz: 16000,
    panels: [
      { panelId: "p1", startTimeMs: 0, sfxTextsKo: ["철컥", "휘익"], panelXNorm: 0.25 },
      { panelId: "p2", startTimeMs: 900, sfxTextsKo: ["콰앙", "번쩍"], panelXNorm: 0.78 },
    ],
  });
  checks.push(Object.freeze({
    id: "paseo-acoustic-sfx",
    labelKo: "Paseo 5종 기판 음향 및 한국어 의성어 Wave 114 타임라인",
    passed: presets.length === 5 && presets.every((p) => p.validation.valid) && roundTrip.ok && sfxTimeline.wave114Metrics.withinBroadcastCeiling && sfxTimeline.cues.length === 4,
    detailKo: `기판 ${presets.length}종 유효 · SFX ${sfxTimeline.cues.length}큐 · 피크 ${sfxTimeline.wave114Metrics.masterPeakDbfs}dBFS`,
  }));

  // 2. 자이로 히스테리시스 + 모션 감소 게이트 + 16바이트 광원 패킷 왕복 점검
  const portrait = createOrientationAdaptiveCanvasState({ viewportWidthPx: 390, viewportHeightPx: 844, tiltAngleDeg: 8 });
  const deadband = stepOrientationAdaptiveCanvas(portrait, { viewportWidthPx: 390, viewportHeightPx: 844, tiltAngleDeg: 52 });
  const landscape = stepOrientationAdaptiveCanvas(deadband, { viewportWidthPx: 844, viewportHeightPx: 390, tiltAngleDeg: 64 });
  const q = eulerDegToUnitQuaternion({ pitchDeg: 18, rollDeg: -22, yawDeg: 12 });
  const light = computeVirtualLightDirection(q);
  const reduced = computeGyroDepthParallaxLayers({ pitchDeg: 25, rollDeg: 25, yawDeg: 0 }, [{ layerId: "fg", depthZ: 0.8 }], { prefersReducedMotion: true });
  const packet = encodeSpatialLightPacket16B({ quaternion: q, lightDirection: light.direction, lightIntensity01: 0.85, reducedMotion: false, wideSpreadActive: true });
  const decoded = decodeSpatialLightPacket16B(packet);
  checks.push(Object.freeze({
    id: "gyro-adaptive-16b",
    labelKo: "자이로 ±12° 히스테리시스 · 모션 감소 0 감쇠 · 16B 광원 코덱",
    passed: deadband.layoutMode === "vertical-scroll" && landscape.layoutMode === "wide-climax-spread"
      && reduced.layers[0]?.offsetXpx === 0 && packet.byteLength === SPATIAL_LIGHT_PACKET_BYTES && decoded.ok,
    detailKo: `전환 ${landscape.transitionCount}회 · 패킷 ${packet.byteLength}B · CRC 통과=${String(decoded.ok)}`,
  }));

  // 3. Remotion 9:16 PV + 가변 배속 타임랩스 + ToonMesh 120프레임 샤딩 점검
  const pv = compileVerticalShortsPvComposition({
    episodeId: "self-check-ep01",
    titleKo: "자체 점검 쇼츠 PV",
    fps: 60,
    sfxTimeline,
    panels: [
      { panelId: "p1", durationSec: 1.5, cameraMotion: "zoom-in", depthLayers: [{ layerId: "bg", depthZ: -0.6, assetRef: "bg.webp" }] },
      { panelId: "p2", durationSec: 2.2, cameraMotion: "dolly-climax", dialogueKo: "지금이다!" },
    ],
  });
  const timelapse = compileVariableSpeedTimelapseComposition({
    episodeId: "self-check-ep01",
    titleKo: "자체 점검 메이킹 필름",
    fps: 30,
    strokes: [
      { strokeId: "s1", startedAtMs: 0, endedAtMs: 6000, pointCount: 120, stage: "rough", brushId: "pencil", avgPressure01: 0.4 },
      { strokeId: "s2", startedAtMs: 6200, endedAtMs: 9200, pointCount: 95, stage: "detail-eye", brushId: "gpen", avgPressure01: 0.72 },
    ],
  });
  const shardManifest = buildToonMeshRenderShardManifest({ composition: pv.composition });
  checks.push(Object.freeze({
    id: "remotion-timelapse-sharding",
    labelKo: "Remotion 9:16 PV · 2× 슬로우 타임랩스 · 120프레임 P2P 샤딩",
    passed: pv.composition.width === 1080 && pv.composition.height === 1920
      && timelapse.highlightSlowMoFrames > 0
      && shardManifest.shardSizeFrames === TOONMESH_DEFAULT_SHARD_FRAMES
      && shardManifest.coverage.verified && shardManifest.costSummary.estimatedLocalGpuCostKrw === 0,
    detailKo: `PV ${pv.composition.durationInFrames}f · 샤드 ${shardManifest.shardCount}개 · 로컬 GPU ₩0`,
  }));

  // 4. 옴니-LLM Tier 0 무료 라우팅 + 3사 합의 + 월 예산 상한 차단 점검
  const orchestrator = createOmniLlmStudioOrchestrator({ budget: { monthlyBudgetCapKrw: 100, hardCapEnabled: true } });
  const localRes = await orchestrator.executeTask({ taskKind: "sfx-onomatopoeia-parse", prompt: "콰앙!" });
  const consensusRes = await orchestrator.runTriModelConsensusReview({
    episodeId: "self-check-ep01",
    episodeTitleKo: "시즌 피날레 점검",
    milestoneKind: "season-finale",
    scriptSummaryKo: "주인공이 마지막 결전을 앞두고 동료를 구하며 진실을 마주하는 핵심 회차 대사",
    continuityDigest: "ep01-ep12-ok",
    rightsBomVerified: true,
  });
  const capped = createOmniLlmStudioOrchestrator({ budget: { monthlyBudgetCapKrw: 1, hardCapEnabled: true } });
  const blockedRes = await capped.executeTask({ taskKind: "dialogue-adaptation", prompt: "긴 대사 각색 요청", estimatedInputTokens: 2000, estimatedOutputTokens: 800 });
  checks.push(Object.freeze({
    id: "omni-llm-router-consensus",
    labelKo: "옴니-LLM Tier 0(₩0) · 3사 교차 합의 · 예산 상한 차단",
    passed: localRes.estimatedCostKrw === 0 && !localRes.externalApiInvoked
      && consensusRes.panelVotes.length === 3 && consensusRes.finalVerdict === "approve"
      && blockedRes.blockedByBudgetCap && !blockedRes.externalApiInvoked,
    detailKo: `Tier0 ₩0 · 3사 합의=${consensusRes.finalVerdict} · 예산 차단=${String(blockedRes.blockedByBudgetCap)}`,
  }));

  const ended = globalThis.performance?.now?.() ?? Date.now();
  return Object.freeze({
    ok: checks.every((c) => c.passed),
    externalApiInvoked: false,
    elapsedMs: Number(Math.max(0, ended - started).toFixed(2)),
    checks: Object.freeze(checks),
  });
}
