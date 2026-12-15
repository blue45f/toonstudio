/**
 * Remotion(`4.0.545`) 호환 웹툰 모션툰·타임랩스·ToonMesh P2P 분산 렌더 샤딩 컴파일러.
 *
 * 1) 9:16 세로 쇼츠/릴스 PV 컴포지션(`1080×1920`, `30/60fps`, 스프링 키프레임·2.5D 패럴랙스·SFX 비트 싱크)
 * 2) OPFS WAL 스트로크 기록 기반 가변 배속 메이킹 필름(러프 고속 압축 → 눈/디테일 하이라이트 2× 슬로우 + 필기감 ASMR 트랙)
 * 3) ToonMesh P2P 분산 렌더 팜용 120프레임 샤딩 매니페스트(결정론적 체크섬·무결성 검증·로컬 GPU 비용 ₩0)
 */

import type { StudioWritingSubstrateId } from "../audio/foley-friction-profiles/studio-live-friction-voice";
import type { ArrangedWebtoonSfxTimeline } from "./paseo-acoustic-and-sfx-director";

export const REMOTION_TARGET_VERSION = "4.0.545" as const;
export const SHORTS_PV_WIDTH_PX = 1080 as const;
export const SHORTS_PV_HEIGHT_PX = 1920 as const;
export const TOONMESH_DEFAULT_SHARD_FRAMES = 120 as const;

export type RemotionSupportedFps = 30 | 60;
export type WebtoonCameraMotionPreset = "zoom-in" | "pan-up" | "pan-right" | "dolly-climax" | "hold";
export type TimelapseDrawingStage = "rough" | "lineart" | "detail-eye" | "shading" | "fx";

export interface RemotionSpringConfig {
  readonly damping: number;
  readonly stiffness: number;
  readonly mass: number;
}

export interface RemotionCompositionDescriptor {
  readonly id: string;
  readonly remotionVersion: typeof REMOTION_TARGET_VERSION;
  readonly width: number;
  readonly height: number;
  readonly fps: RemotionSupportedFps;
  readonly durationInFrames: number;
  readonly aspectRatio: "9:16" | "16:9";
  readonly contentDigest: string;
}

export interface WebtoonPvDepthLayerSpec {
  readonly layerId: string;
  readonly depthZ: number;
  readonly assetRef: string;
}

export interface WebtoonPvPanelInput {
  readonly panelId: string;
  readonly durationSec: number;
  readonly cameraMotion?: WebtoonCameraMotionPreset;
  readonly depthLayers?: readonly WebtoonPvDepthLayerSpec[];
  readonly dialogueKo?: string;
  readonly accentOklch?: string;
}

export interface CompileVerticalShortsPvInput {
  readonly episodeId: string;
  readonly titleKo: string;
  readonly fps?: RemotionSupportedFps;
  readonly panels: readonly WebtoonPvPanelInput[];
  readonly sfxTimeline?: ArrangedWebtoonSfxTimeline;
  readonly prefersReducedMotion?: boolean;
}

export interface RemotionCameraKeyframe {
  readonly frame: number;
  readonly scale: number;
  readonly translateXpx: number;
  readonly translateYpx: number;
  readonly springProgress01: number;
  readonly shakePx: number;
}

export interface RemotionPvSceneSequence {
  readonly sequenceIndex: number;
  readonly panelId: string;
  readonly fromFrame: number;
  readonly durationInFrames: number;
  readonly beatSynced: boolean;
  readonly beatSyncOffsetFrames: number;
  readonly cameraMotion: WebtoonCameraMotionPreset;
  readonly springConfig: RemotionSpringConfig;
  readonly cameraKeyframes: readonly RemotionCameraKeyframe[];
  readonly parallaxTracks: readonly {
    readonly layerId: string;
    readonly depthZ: number;
    readonly startOffsetPx: number;
    readonly endOffsetPx: number;
  }[];
  readonly accentOklch: string;
}

export interface RemotionAudioTrackCue {
  readonly cueId: string;
  readonly kind: "sfx" | "bgm-ducking";
  readonly fromFrame: number;
  readonly durationInFrames: number;
  readonly gain01: number;
  readonly stereoPanNorm: number;
  readonly labelKo: string;
}

export interface RemotionSubtitleCue {
  readonly id: string;
  readonly fromFrame: number;
  readonly endFrame: number;
  readonly textKo: string;
}

export interface VerticalShortsPvManifest {
  readonly composition: RemotionCompositionDescriptor;
  readonly episodeId: string;
  readonly titleKo: string;
  readonly reducedMotionApplied: boolean;
  readonly sequences: readonly RemotionPvSceneSequence[];
  readonly audioTracks: readonly RemotionAudioTrackCue[];
  readonly subtitles: readonly RemotionSubtitleCue[];
  readonly beatMarkerFrames: readonly number[];
}

export interface OpfsWalStrokeRecord {
  readonly strokeId: string;
  readonly startedAtMs: number;
  readonly endedAtMs: number;
  readonly pointCount: number;
  readonly stage: TimelapseDrawingStage;
  readonly brushId: string;
  readonly avgPressure01: number;
  readonly substrateId?: StudioWritingSubstrateId;
}

export interface CompileTimelapseInput {
  readonly episodeId: string;
  readonly titleKo: string;
  readonly fps?: RemotionSupportedFps;
  readonly targetDurationSec?: number;
  readonly strokes: readonly OpfsWalStrokeRecord[];
  readonly prefersReducedMotion?: boolean;
}

export interface TimelapseTimelineSegment {
  readonly segmentIndex: number;
  readonly stage: TimelapseDrawingStage;
  readonly stageLabelKo: string;
  readonly strokeIds: readonly string[];
  readonly sourceDurationMs: number;
  readonly fromFrame: number;
  readonly durationInFrames: number;
  /** 출력 배속(`> 1`: 고속 압축, `0.5`: 2× 슬로우모션). */
  readonly playbackRate: number;
  readonly isHighlightSlowMo: boolean;
}

export interface TimelapseAsmrAudioSegment {
  readonly segmentIndex: number;
  readonly fromFrame: number;
  readonly durationInFrames: number;
  readonly brushId: string;
  readonly substrateId: StudioWritingSubstrateId;
  readonly playbackRate: number;
  readonly asmrGain01: number;
  readonly emphasisMode: "compressed-whisper" | "balanced-sketch" | "vivid-slowmo-asmr";
}

export interface VariableSpeedTimelapseManifest {
  readonly composition: RemotionCompositionDescriptor;
  readonly episodeId: string;
  readonly titleKo: string;
  readonly totalSourceDurationMs: number;
  readonly totalOutputDurationSec: number;
  readonly overallCompressionRatio: number;
  readonly highlightSlowMoFrames: number;
  readonly segments: readonly TimelapseTimelineSegment[];
  readonly asmrFoleyTrack: readonly TimelapseAsmrAudioSegment[];
}

export interface ToonMeshRenderPeerNode {
  readonly peerId: string;
  readonly webGpuTier: "high" | "medium" | "low";
}

export interface BuildToonMeshShardManifestInput {
  readonly composition: RemotionCompositionDescriptor;
  readonly shardSizeFrames?: number;
  readonly peers?: readonly ToonMeshRenderPeerNode[];
  readonly cloudGpuCostPerSecondKrw?: number;
}

export interface ToonMeshRenderShard {
  readonly shardIndex: number;
  readonly startFrame: number;
  readonly endFrame: number;
  readonly frameCount: number;
  readonly assignedPeerId: string;
  readonly deterministicChecksum: string;
  readonly estimatedLocalGpuCostKrw: 0;
}

export interface ToonMeshShardRenderManifest {
  readonly compositionId: string;
  readonly remotionVersion: typeof REMOTION_TARGET_VERSION;
  readonly shardSizeFrames: number;
  readonly totalFrames: number;
  readonly shardCount: number;
  readonly shards: readonly ToonMeshRenderShard[];
  readonly coverage: {
    readonly totalFramesCovered: number;
    readonly gapFrames: number;
    readonly overlapFrames: number;
    readonly verified: boolean;
  };
  readonly costSummary: {
    readonly estimatedLocalGpuCostKrw: 0;
    readonly cloudBenchmarkCostKrw: number;
    readonly estimatedSavingsKrw: number;
    readonly billingNoteKo: string;
  };
}

const clamp = (v: number, min: number, max: number): number =>
  Number.isFinite(v) ? (v < min ? min : v > max ? max : v) : min;

/** 64비트 결정론적 FNV-1a 16진 다이제스트를 생성한다. */
export function computeDeterministicManifestDigest(payload: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b1;
  for (let i = 0; i < payload.length; i += 1) {
    const ch = payload.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (ch + i), 0x27d4eb2d) >>> 0;
  }
  return `${h1.toString(16).padStart(8, "0")}${h2.toString(16).padStart(8, "0")}`;
}

/** Remotion 호환 결정론적 감쇠 스프링 진행도(0..1)를 계산한다. */
export function evaluateRemotionSpring(
  frame: number,
  fps: RemotionSupportedFps,
  config: RemotionSpringConfig = { damping: 14, stiffness: 120, mass: 1 },
  reducedMotion = false,
): number {
  if (frame <= 0) return 0;
  if (reducedMotion) return clamp(frame / Math.max(1, Math.round(fps * 0.25)), 0, 1);
  const t = frame / fps;
  const mass = Math.max(0.1, config.mass);
  const k = Math.max(1, config.stiffness);
  const c = Math.max(0.5, config.damping);
  const omega0 = Math.sqrt(k / mass);
  const zeta = c / (2 * Math.sqrt(k * mass));

  let value: number;
  if (zeta < 1) {
    const omegaD = omega0 * Math.sqrt(1 - zeta * zeta);
    const decay = Math.exp(-zeta * omega0 * t);
    value = 1 - decay * (Math.cos(omegaD * t) + (zeta * omega0 / omegaD) * Math.sin(omegaD * t));
  } else {
    const decay = Math.exp(-omega0 * t);
    value = 1 - decay * (1 + omega0 * t);
  }
  return Number(clamp(value, 0, 1.12).toFixed(4));
}

function buildCameraKeyframes(
  motion: WebtoonCameraMotionPreset,
  durationInFrames: number,
  fps: RemotionSupportedFps,
  springConfig: RemotionSpringConfig,
  reducedMotion: boolean,
): readonly RemotionCameraKeyframe[] {
  const sampleCount = 5;
  const keyframes: RemotionCameraKeyframe[] = [];
  for (let i = 0; i < sampleCount; i += 1) {
    const ratio = sampleCount > 1 ? i / (sampleCount - 1) : 1;
    const frame = Math.round(ratio * Math.max(1, durationInFrames - 1));
    const progress = evaluateRemotionSpring(frame, fps, springConfig, reducedMotion);
    if (reducedMotion || motion === "hold") {
      keyframes.push(Object.freeze({ frame, scale: 1, translateXpx: 0, translateYpx: 0, springProgress01: Number(clamp(progress, 0, 1).toFixed(4)), shakePx: 0 }));
      continue;
    }
    let scale = 1;
    let tx = 0;
    let ty = 0;
    let shake = 0;
    if (motion === "zoom-in") scale = 1 + progress * 0.14;
    else if (motion === "pan-up") { scale = 1.08; ty = 90 - progress * 180; }
    else if (motion === "pan-right") { scale = 1.08; tx = -72 + progress * 144; }
    else if (motion === "dolly-climax") { scale = 1.02 + progress * 0.22; ty = 32 - progress * 64; shake = i === 1 ? 6 : 0; }
    keyframes.push(Object.freeze({
      frame,
      scale: Number(scale.toFixed(4)),
      translateXpx: Number(tx.toFixed(1)),
      translateYpx: Number(ty.toFixed(1)),
      springProgress01: Number(clamp(progress, 0, 1).toFixed(4)),
      shakePx: shake,
    }));
  }
  return Object.freeze(keyframes);
}

/** 9:16 세로 쇼츠/릴스 PV Remotion(`4.0.545`) 결정론적 컴포지션 매니페스트를 컴파일한다. */
export function compileVerticalShortsPvComposition(input: CompileVerticalShortsPvInput): VerticalShortsPvManifest {
  const fps: RemotionSupportedFps = input.fps === 30 ? 30 : 60;
  const reducedMotion = input.prefersReducedMotion ?? false;
  const beatMarkerFrames = Object.freeze(
    (input.sfxTimeline?.beatMarkersMs ?? []).map((ms) => Math.max(0, Math.round((ms / 1000) * fps))),
  );
  const maxSnapFrames = Math.round(fps * 0.12);

  const sequences: RemotionPvSceneSequence[] = [];
  const subtitles: RemotionSubtitleCue[] = [];
  let cursorFrame = 0;

  for (let i = 0; i < input.panels.length; i += 1) {
    const panel = input.panels[i];
    if (!panel) continue;
    const rawDurationFrames = Math.max(Math.round(fps * 0.4), Math.round(clamp(panel.durationSec, 0.4, 20) * fps));
    let fromFrame = cursorFrame;
    let beatSynced = false;
    let beatSyncOffsetFrames = 0;

    if (i > 0 && beatMarkerFrames.length > 0) {
      let bestBeat: number | null = null;
      let bestDist = maxSnapFrames + 1;
      for (const beat of beatMarkerFrames) {
        const dist = Math.abs(beat - cursorFrame);
        if (dist <= maxSnapFrames && dist < bestDist && beat > (sequences[i - 1]?.fromFrame ?? 0) + Math.round(fps * 0.25)) {
          bestDist = dist;
          bestBeat = beat;
        }
      }
      if (bestBeat !== null) {
        beatSyncOffsetFrames = bestBeat - cursorFrame;
        fromFrame = bestBeat;
        beatSynced = true;
      }
    }

    const motion = panel.cameraMotion ?? (i === input.panels.length - 1 ? "dolly-climax" : "zoom-in");
    const springConfig: RemotionSpringConfig = motion === "dolly-climax"
      ? Object.freeze({ damping: 11, stiffness: 165, mass: 0.9 })
      : Object.freeze({ damping: 16, stiffness: 110, mass: 1.0 });
    const cameraKeyframes = buildCameraKeyframes(motion, rawDurationFrames, fps, springConfig, reducedMotion);
    const parallaxTracks = Object.freeze(
      (panel.depthLayers ?? []).map((layer) => {
        const z = clamp(layer.depthZ, -1, 1);
        const span = reducedMotion ? 0 : Number((z * 48).toFixed(1));
        return Object.freeze({ layerId: layer.layerId, depthZ: z, startOffsetPx: -span, endOffsetPx: span });
      }),
    );

    sequences.push(Object.freeze({
      sequenceIndex: i,
      panelId: panel.panelId,
      fromFrame,
      durationInFrames: rawDurationFrames,
      beatSynced,
      beatSyncOffsetFrames,
      cameraMotion: motion,
      springConfig,
      cameraKeyframes,
      parallaxTracks,
      accentOklch: panel.accentOklch ?? "oklch(0.62 0.14 250)",
    }));

    if (panel.dialogueKo && panel.dialogueKo.trim().length > 0) {
      subtitles.push(Object.freeze({
        id: `${panel.panelId}:sub`,
        fromFrame,
        endFrame: fromFrame + rawDurationFrames,
        textKo: panel.dialogueKo.trim(),
      }));
    }
    cursorFrame = fromFrame + rawDurationFrames;
  }

  const audioTracks: RemotionAudioTrackCue[] = [];
  for (const cue of input.sfxTimeline?.cues ?? []) {
    const fromFrame = Math.max(0, Math.round((cue.startTimeMs / 1000) * fps));
    const durationInFrames = Math.max(4, Math.round((cue.durationMs / 1000) * fps));
    audioTracks.push(Object.freeze({
      cueId: cue.cueId,
      kind: "sfx",
      fromFrame,
      durationInFrames,
      gain01: cue.parsed.intensity01,
      stereoPanNorm: cue.stereoPanNorm,
      labelKo: `${cue.parsed.rawText} (${cue.parsed.labelKo})`,
    }));
    if (cue.parsed.intensity01 >= 0.72) {
      audioTracks.push(Object.freeze({
        cueId: `${cue.cueId}:duck`,
        kind: "bgm-ducking",
        fromFrame,
        durationInFrames,
        gain01: 0.35,
        stereoPanNorm: 0,
        labelKo: "효과음 강조 구간 배경음 덕킹",
      }));
    }
  }

  const maxAudioEndFrame = audioTracks.reduce((acc, a) => Math.max(acc, a.fromFrame + a.durationInFrames), 0);
  const totalDurationInFrames = Math.max(fps, cursorFrame, maxAudioEndFrame);
  const compositionId = `shorts-pv-${input.episodeId.replace(/[^a-zA-Z0-9_-]/gu, "-")}`;
  const contentDigest = computeDeterministicManifestDigest(
    `${REMOTION_TARGET_VERSION}:${compositionId}:${fps}:${totalDurationInFrames}:${sequences.map((s) => `${s.panelId}@${s.fromFrame}+${s.durationInFrames}`).join(",")}`,
  );

  return Object.freeze({
    composition: Object.freeze({
      id: compositionId,
      remotionVersion: REMOTION_TARGET_VERSION,
      width: SHORTS_PV_WIDTH_PX,
      height: SHORTS_PV_HEIGHT_PX,
      fps,
      durationInFrames: totalDurationInFrames,
      aspectRatio: "9:16",
      contentDigest,
    }),
    episodeId: input.episodeId,
    titleKo: input.titleKo,
    reducedMotionApplied: reducedMotion,
    sequences: Object.freeze(sequences),
    audioTracks: Object.freeze(audioTracks),
    subtitles: Object.freeze(subtitles),
    beatMarkerFrames,
  });
}

const STAGE_LABEL_KO: Readonly<Record<TimelapseDrawingStage, string>> = Object.freeze({
  rough: "러프 스케치 고속 압축",
  lineart: "펜선 선화 정밀 드로잉",
  "detail-eye": "눈·표정 하이라이트 2× 슬로우",
  shading: "명암·채색 레이어링",
  fx: "마무리 하이라이트 2× 슬로우",
});

const STAGE_BASE_SPEED: Readonly<Record<TimelapseDrawingStage, number>> = Object.freeze({
  rough: 12,
  lineart: 5,
  "detail-eye": 0.5, // 2× 슬로우모션!
  shading: 6,
  fx: 0.5, // 2× 슬로우모션!
});

/** OPFS WAL 스트로크 기록을 가변 배속 메이킹 필름 + 필기감 ASMR 오디오 트랙으로 컴파일한다. */
export function compileVariableSpeedTimelapseComposition(input: CompileTimelapseInput): VariableSpeedTimelapseManifest {
  const fps: RemotionSupportedFps = input.fps === 30 ? 30 : 60;
  const sorted = [...input.strokes].sort((a, b) => a.startedAtMs - b.startedAtMs);

  // 인접한 동일 단계 스트로크를 하나의 구간으로 묶는다.
  interface RawGroup {
    stage: TimelapseDrawingStage;
    strokes: OpfsWalStrokeRecord[];
    sourceDurationMs: number;
  }
  const groups: RawGroup[] = [];
  for (const stroke of sorted) {
    const durMs = Math.max(40, Math.round(stroke.endedAtMs - stroke.startedAtMs));
    const prev = groups[groups.length - 1];
    if (prev && prev.stage === stroke.stage) {
      prev.strokes.push(stroke);
      prev.sourceDurationMs += durMs;
    } else {
      groups.push({ stage: stroke.stage, strokes: [stroke], sourceDurationMs: durMs });
    }
  }

  // 비-슬로우 구간만 목표 길이에 맞춰 보정하고, detail-eye/fx 하이라이트는 2× 슬로우(0.5x)를 보존한다.
  let rawSlowSec = 0;
  let rawFastSec = 0;
  for (const g of groups) {
    const baseSpeed = STAGE_BASE_SPEED[g.stage];
    const outSec = (g.sourceDurationMs / 1000) / baseSpeed;
    if (baseSpeed < 1) rawSlowSec += outSec;
    else rawFastSec += outSec;
  }
  const fastScale = input.targetDurationSec && rawFastSec > 0
    ? clamp(rawFastSec / Math.max(2, input.targetDurationSec - rawSlowSec), 0.5, 4)
    : 1;

  const segments: TimelapseTimelineSegment[] = [];
  const asmrFoleyTrack: TimelapseAsmrAudioSegment[] = [];
  let cursorFrame = 0;
  let totalSourceDurationMs = 0;
  let highlightSlowMoFrames = 0;

  for (let i = 0; i < groups.length; i += 1) {
    const g = groups[i];
    if (!g) continue;
    totalSourceDurationMs += g.sourceDurationMs;
    const isHighlightSlowMo = g.stage === "detail-eye" || g.stage === "fx";
    const playbackRate = isHighlightSlowMo
      ? 0.5
      : Number(clamp(STAGE_BASE_SPEED[g.stage] * fastScale, 2, 24).toFixed(2));
    const outDurationSec = Math.max(0.25, (g.sourceDurationMs / 1000) / playbackRate);
    const durationInFrames = Math.max(Math.round(fps * 0.25), Math.round(outDurationSec * fps));
    if (isHighlightSlowMo) highlightSlowMoFrames += durationInFrames;

    segments.push(Object.freeze({
      segmentIndex: i,
      stage: g.stage,
      stageLabelKo: STAGE_LABEL_KO[g.stage],
      strokeIds: Object.freeze(g.strokes.map((s) => s.strokeId)),
      sourceDurationMs: g.sourceDurationMs,
      fromFrame: cursorFrame,
      durationInFrames,
      playbackRate,
      isHighlightSlowMo,
    }));

    const leadStroke = g.strokes[0];
    asmrFoleyTrack.push(Object.freeze({
      segmentIndex: i,
      fromFrame: cursorFrame,
      durationInFrames,
      brushId: leadStroke?.brushId ?? "gpen",
      substrateId: leadStroke?.substrateId ?? "manga-kent",
      playbackRate,
      asmrGain01: isHighlightSlowMo ? 0.86 : g.stage === "rough" ? 0.18 : 0.48,
      emphasisMode: isHighlightSlowMo ? "vivid-slowmo-asmr" : g.stage === "rough" ? "compressed-whisper" : "balanced-sketch",
    }));

    cursorFrame += durationInFrames;
  }

  const totalFrames = Math.max(fps, cursorFrame);
  const totalOutputDurationSec = Number((totalFrames / fps).toFixed(2));
  const overallCompressionRatio = totalOutputDurationSec > 0
    ? Number(((totalSourceDurationMs / 1000) / totalOutputDurationSec).toFixed(2))
    : 1;
  const compositionId = `timelapse-making-${input.episodeId.replace(/[^a-zA-Z0-9_-]/gu, "-")}`;
  const contentDigest = computeDeterministicManifestDigest(
    `${REMOTION_TARGET_VERSION}:${compositionId}:${fps}:${totalFrames}:${segments.map((s) => `${s.stage}@${s.playbackRate}`).join(",")}`,
  );

  return Object.freeze({
    composition: Object.freeze({
      id: compositionId,
      remotionVersion: REMOTION_TARGET_VERSION,
      width: SHORTS_PV_WIDTH_PX,
      height: SHORTS_PV_HEIGHT_PX,
      fps,
      durationInFrames: totalFrames,
      aspectRatio: "9:16",
      contentDigest,
    }),
    episodeId: input.episodeId,
    titleKo: input.titleKo,
    totalSourceDurationMs,
    totalOutputDurationSec,
    overallCompressionRatio,
    highlightSlowMoFrames,
    segments: Object.freeze(segments),
    asmrFoleyTrack: Object.freeze(asmrFoleyTrack),
  });
}

/** Remotion 컴포지션을 ToonMesh P2P 분산 렌더 팜용 120프레임 결정론적 샤드로 분할한다(로컬 GPU 비용 ₩0). */
export function buildToonMeshRenderShardManifest(input: BuildToonMeshShardManifestInput): ToonMeshShardRenderManifest {
  const { composition } = input;
  const shardSizeFrames = Math.max(16, Math.round(input.shardSizeFrames ?? TOONMESH_DEFAULT_SHARD_FRAMES));
  const totalFrames = Math.max(1, Math.round(composition.durationInFrames));
  const peers: readonly ToonMeshRenderPeerNode[] = (input.peers && input.peers.length > 0)
    ? input.peers
    : [{ peerId: "local-webgpu-peer-0", webGpuTier: "high" }];

  // GPU 티어 가중치 슬롯(high=3, medium=2, low=1)으로 고성능 피어에 더 많은 샤드를 결정론적으로 배분한다.
  const weightedRing: string[] = [];
  for (const peer of peers) {
    const slots = peer.webGpuTier === "high" ? 3 : peer.webGpuTier === "medium" ? 2 : 1;
    for (let s = 0; s < slots; s += 1) weightedRing.push(peer.peerId);
  }

  const shards: ToonMeshRenderShard[] = [];
  for (let startFrame = 0, idx = 0; startFrame < totalFrames; startFrame += shardSizeFrames, idx += 1) {
    const endFrame = Math.min(totalFrames - 1, startFrame + shardSizeFrames - 1);
    const frameCount = endFrame - startFrame + 1;
    const assignedPeerId = weightedRing[idx % weightedRing.length] ?? "local-webgpu-peer-0";
    const deterministicChecksum = computeDeterministicManifestDigest(
      `${composition.contentDigest}:${composition.width}x${composition.height}@${composition.fps}:${idx}:${startFrame}-${endFrame}`,
    );
    shards.push(Object.freeze({
      shardIndex: idx,
      startFrame,
      endFrame,
      frameCount,
      assignedPeerId,
      deterministicChecksum,
      estimatedLocalGpuCostKrw: 0,
    }));
  }

  // 샤드 무결성(누락 0프레임·중복 0프레임) 전수 검증
  let gapFrames = 0;
  let overlapFrames = 0;
  let expectedNext = 0;
  let totalFramesCovered = 0;
  for (const shard of shards) {
    if (shard.startFrame > expectedNext) gapFrames += shard.startFrame - expectedNext;
    if (shard.startFrame < expectedNext) overlapFrames += expectedNext - shard.startFrame;
    totalFramesCovered += shard.frameCount;
    expectedNext = shard.endFrame + 1;
  }
  if (expectedNext < totalFrames) gapFrames += totalFrames - expectedNext;

  const durationSec = totalFrames / composition.fps;
  const cloudRatePerSecKrw = clamp(input.cloudGpuCostPerSecondKrw ?? 42, 0, 5000);
  const cloudBenchmarkCostKrw = Math.round(durationSec * cloudRatePerSecKrw);

  return Object.freeze({
    compositionId: composition.id,
    remotionVersion: REMOTION_TARGET_VERSION,
    shardSizeFrames,
    totalFrames,
    shardCount: shards.length,
    shards: Object.freeze(shards),
    coverage: Object.freeze({
      totalFramesCovered,
      gapFrames,
      overlapFrames,
      verified: gapFrames === 0 && overlapFrames === 0 && totalFramesCovered === totalFrames,
    }),
    costSummary: Object.freeze({
      estimatedLocalGpuCostKrw: 0,
      cloudBenchmarkCostKrw,
      estimatedSavingsKrw: cloudBenchmarkCostKrw,
      billingNoteKo: `ToonMesh 로컬 WebGPU P2P 샤딩 렌더(₩0) 기준, 외부 클라우드 렌더 대비 약 ₩${cloudBenchmarkCostKrw.toLocaleString("ko-KR")} 절감(추정치)`,
    }),
  });
}
