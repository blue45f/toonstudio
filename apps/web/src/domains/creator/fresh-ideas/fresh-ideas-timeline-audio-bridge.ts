/**
 * 5-Lens 콘티 패킷 + 사선 폴리곤·여백 리듬·전환 브리지 ->
 * 셀 애니메이션 사운드트랙 박자 플랜 & 모션 웹툰 타임라인(카메라·트랜지션·BGM 덕킹·SFX·SRT) 브리지.
 */

import {
  getGutterTransitionLabelKo,
  isValidGutterTransitionPresetId,
  recommendCutGutterTransition,
  type CutGutterTransitionPresetId,
} from "../lettering/studio-cut-gutter-transition-seed";
import {
  isValidSlantPresetId,
  recommendCutPanelSlantAndGutter,
  type CutPanelSlantPresetId,
} from "../lettering/studio-cut-panel-slant-gutter-seed";
import {
  analyzeDialogueEmotion,
  emotionToSceneMood,
  emotionToVoicePreset,
} from "../motion-webtoon/motion-webtoon-ai-director";
import { buildCaptionTrack, serializeCaptionsSrt } from "../motion-webtoon/motion-webtoon-captions";
import type { MotionAspectRatioId } from "../motion-webtoon/motion-webtoon-aspect-safezone";
import {
  clampCutDuration,
  type CameraMove,
  type CutTransition,
  type MotionCharacter,
  type MotionCut,
  type MotionEpisode,
  type MotionSceneMood,
  type MotionSfxCue,
} from "../motion-webtoon/motion-webtoon-model";
import { sampleCutImageUri } from "../motion-webtoon/motion-webtoon-sample-art";
import {
  buildCutSfxCues,
  type StudioMotionSfxKind,
} from "../motion-webtoon/motion-webtoon-sfx-auto";
import type { TargetChannelId } from "./fresh-ideas-contracts";
import type {
  FreshIdeasThreeCutStoryboardPacket,
  StoryboardCameraShotCode,
  StoryboardCutCountOption,
} from "./fresh-ideas-storyboard-seed-packet";
import { evaluateStoryboardScrollPreflight } from "./fresh-ideas-storyboard-scroll-preflight";

export const STUDIO_PENDING_MOTION_TIMELINE_SEED_KEY = "toonstudio:pending-motion-timeline-seed";
export const STUDIO_PENDING_MOTION_TIMELINE_SEED_EVENT =
  "toonstudio:pending-motion-timeline-seed-updated";

export interface MotionTimelineVisualBridgeOptions {
  readonly slantPresetByCut?: Readonly<Record<number, CutPanelSlantPresetId>>;
  readonly autoPanelSlantGutter?: boolean;
  readonly gutterTransitionByCut?: Readonly<Record<number, CutGutterTransitionPresetId>>;
  readonly autoGutterTransition?: boolean;
}

export interface CelFrameBeatMarker {
  readonly cutNumber: number;
  readonly beatRoleKo: string;
  readonly cameraShotCode: StoryboardCameraShotCode;
  readonly frameIndex: number;
  readonly atMs: number;
  readonly holdMs: number;
  readonly gutterAfterPx?: number;
  readonly gutterTransitionPresetId?: CutGutterTransitionPresetId;
  readonly bgmDuckingDb?: number;
  readonly sfxKind?: StudioMotionSfxKind;
}

export interface CelFrameSoundtrackBeatPlan {
  readonly packetId: string;
  readonly sourceTitleKo: string;
  readonly lensIndexTag: string;
  readonly lensAngleKo: string;
  readonly soundtrackDurationMs: number;
  readonly frameCount: number;
  readonly recommendedFrameDurationsMs: readonly number[];
  readonly beatMarkers: readonly CelFrameBeatMarker[];
  readonly averageHoldMs: number;
  readonly transitionCueSummaryKo?: string;
  readonly summaryKo: string;
}

export interface MotionSeedCutMeta {
  readonly cutNumber: number;
  readonly beatRoleKo: string;
  readonly cameraShotCode: StoryboardCameraShotCode;
  readonly dwellSeconds: number;
  readonly slantPresetId?: CutPanelSlantPresetId;
  readonly gutterAfterPx?: number;
  readonly gutterTransitionPresetId?: CutGutterTransitionPresetId;
  readonly bgmDuckingDb?: number;
  readonly sfxKind?: StudioMotionSfxKind;
}

export interface PendingMotionTimelineSeedPayload {
  readonly seedId: string;
  readonly packetId: string;
  readonly sourceTitleKo: string;
  readonly lensIndexTag: string;
  readonly lensAngleKo: string;
  readonly cutCountOption: StoryboardCutCountOption;
  readonly episode: MotionEpisode;
  readonly srtCaptionsKo: string;
  readonly totalDurationSeconds: number;
  readonly transitionBridgeCount: number;
  readonly sfxCueCount: number;
  readonly cutMetas: readonly MotionSeedCutMeta[];
  readonly stagedAtIso: string;
  readonly recommendedAspectRatio?: MotionAspectRatioId;
  readonly sourceChannelId?: TargetChannelId;
  readonly sourceChannelLabelKo?: string;
}

let memoryMotionSeedFallback: PendingMotionTimelineSeedPayload | null = null;

function mapShotCodeToCameraMove(shotCode: StoryboardCameraShotCode): {
  readonly move: CameraMove;
  readonly intensity: number;
} {
  switch (shotCode) {
    case "ECU":
      return { move: "zoom-in", intensity: 0.72 };
    case "CU":
      return { move: "zoom-in", intensity: 0.58 };
    case "EWS":
      return { move: "zoom-out", intensity: 0.45 };
    case "WS":
      return { move: "zoom-out", intensity: 0.42 };
    case "LOW":
      return { move: "pan-up", intensity: 0.64 };
    case "HIGH":
      return { move: "pan-down", intensity: 0.5 };
    case "OTS":
      return { move: "pan-right", intensity: 0.54 };
    case "MCU":
      return { move: "pan-left", intensity: 0.48 };
    case "MS":
      return { move: "pan-right", intensity: 0.46 };
  }
}

function mapSlantOrShotToCameraMove(
  slantPresetId: CutPanelSlantPresetId | undefined,
  shotCode: StoryboardCameraShotCode,
): { readonly move: CameraMove; readonly intensity: number } {
  if (!slantPresetId || slantPresetId === "rect") {
    return mapShotCodeToCameraMove(shotCode);
  }
  switch (slantPresetId) {
    case "action-slash":
      return { move: "shake", intensity: 0.78 };
    case "dutch-right":
      return { move: "pan-right", intensity: 0.66 };
    case "dutch-left":
      return { move: "pan-left", intensity: 0.66 };
    case "taper-up":
      return { move: "pan-up", intensity: 0.68 };
    case "taper-down":
      return { move: "pan-down", intensity: 0.58 };
  }
}

interface TransitionAudioVisualSpec {
  readonly transitionIn: CutTransition;
  readonly crossfadeSeconds: number;
  readonly bgmDuckingDb: number;
  readonly sfxKind: StudioMotionSfxKind;
}

function mapGutterBridgeToAudioVisualSpec(
  presetId: CutGutterTransitionPresetId,
): TransitionAudioVisualSpec | null {
  switch (presetId) {
    case "none":
      return null;
    case "fade-black":
      return {
        transitionIn: "fade",
        crossfadeSeconds: 2.8,
        bgmDuckingDb: -9,
        sfxKind: "dark",
      };
    case "flash-white":
      return {
        transitionIn: "flash",
        crossfadeSeconds: 0.6,
        bgmDuckingDb: -3,
        sfxKind: "impact",
      };
    case "flashback-mist":
      return {
        transitionIn: "blur",
        crossfadeSeconds: 2.4,
        bgmDuckingDb: -6,
        sfxKind: "soft",
      };
    case "time-dusk":
      return {
        transitionIn: "wipe-right",
        crossfadeSeconds: 2.2,
        bgmDuckingDb: -5,
        sfxKind: "bright",
      };
    case "crimson-tension":
      return {
        transitionIn: "flash",
        crossfadeSeconds: 1.0,
        bgmDuckingDb: -4,
        sfxKind: "heartbeat",
      };
  }
}

function mapShotCodeToTransition(
  shotCode: StoryboardCameraShotCode,
  cutIndex: number,
): CutTransition {
  if (cutIndex === 0) return "fade";
  if (shotCode === "ECU" || shotCode === "LOW") return "flash";
  if (shotCode === "OTS" || shotCode === "HIGH") return "wipe-left";
  return "cut";
}

function fallbackMoodForLensId(lensId: string): MotionSceneMood {
  if (lensId === "contrarian-take") return "tension";
  if (lensId === "personal-story-hook") return "romance";
  if (lensId === "data-evidence-angle" || lensId === "what-they-missed") return "mystery";
  if (lensId === "practical-playbook") return "battle";
  return "tension";
}

function gutterRhythmMultiplier(gutterAfterPx: number | undefined): number {
  if (typeof gutterAfterPx !== "number" || !Number.isFinite(gutterAfterPx)) return 1;
  if (gutterAfterPx <= 175) return 0.82;
  if (gutterAfterPx >= 285) return 1.28;
  return 1;
}

function shotRhythmWeight(
  shotCode: StoryboardCameraShotCode,
  isFinalCut: boolean,
  gutterAfterPx?: number,
): number {
  let weight = gutterRhythmMultiplier(gutterAfterPx);
  if (shotCode === "ECU" || shotCode === "CU") weight *= 1.18;
  else if (shotCode === "WS" || shotCode === "EWS" || shotCode === "HIGH") weight *= 0.94;
  if (isFinalCut) weight *= 1.15;
  return weight;
}

function resolveCutBridgeMetaList(
  packet: FreshIdeasThreeCutStoryboardPacket,
  options: MotionTimelineVisualBridgeOptions = {},
): MotionSeedCutMeta[] {
  const preflight = evaluateStoryboardScrollPreflight(packet);
  const hasSlantOpts =
    options.autoPanelSlantGutter === true ||
    Boolean(options.slantPresetByCut && Object.keys(options.slantPresetByCut).length > 0);
  const hasTransitionOpts =
    options.autoGutterTransition === true ||
    Boolean(options.gutterTransitionByCut && Object.keys(options.gutterTransitionByCut).length > 0);

  return packet.cuts.map((cut, idx) => {
    const baseDwell = preflight.items[idx]?.dwellSeconds ?? 3.5;
    const nextCut = packet.cuts[idx + 1];

    let slantPresetId: CutPanelSlantPresetId | undefined;
    let gutterAfterPx: number | undefined;
    if (hasSlantOpts) {
      const slantRec = recommendCutPanelSlantAndGutter({
        cutNumber: cut.cutNumber,
        totalCuts: packet.cuts.length,
        cameraShotCode: cut.cameraShotCode,
        compositionKo: cut.compositionKo,
        beatRoleKo: cut.beatRoleKo,
        dialogueText: cut.dialogueDraftKo,
      });
      const explicitSlant = options.slantPresetByCut?.[cut.cutNumber];
      slantPresetId =
        explicitSlant && isValidSlantPresetId(explicitSlant)
          ? explicitSlant
          : options.autoPanelSlantGutter
            ? slantRec.presetId
            : "rect";
      gutterAfterPx = options.autoPanelSlantGutter ? slantRec.gutterAfterPx : 220;
    }

    let gutterTransitionPresetId: CutGutterTransitionPresetId | undefined;
    let bgmDuckingDb: number | undefined;
    let sfxKind: StudioMotionSfxKind | undefined;
    if (hasTransitionOpts) {
      const transRec = recommendCutGutterTransition({
        cutNumber: cut.cutNumber,
        totalCuts: packet.cuts.length,
        beatRoleKo: cut.beatRoleKo,
        lightingHintKo: cut.lightingHintKo,
        directionNote: cut.compositionKo,
        dialogueText: cut.dialogueDraftKo,
        nextDirectionNote: nextCut?.compositionKo,
      });
      const explicitTrans = options.gutterTransitionByCut?.[cut.cutNumber];
      gutterTransitionPresetId =
        explicitTrans && isValidGutterTransitionPresetId(explicitTrans)
          ? explicitTrans
          : options.autoGutterTransition
            ? transRec.presetId
            : "none";
      const spec = mapGutterBridgeToAudioVisualSpec(gutterTransitionPresetId);
      if (spec) {
        bgmDuckingDb = spec.bgmDuckingDb;
        sfxKind = spec.sfxKind;
      }
    }

    const calibratedDwell =
      gutterAfterPx !== undefined
        ? Math.max(2, Math.round(baseDwell * gutterRhythmMultiplier(gutterAfterPx) * 10) / 10)
        : baseDwell;

    return Object.freeze({
      cutNumber: cut.cutNumber,
      beatRoleKo: cut.beatRoleKo,
      cameraShotCode: cut.cameraShotCode,
      dwellSeconds: calibratedDwell,
      ...(slantPresetId ? { slantPresetId } : {}),
      ...(gutterAfterPx !== undefined ? { gutterAfterPx } : {}),
      ...(gutterTransitionPresetId ? { gutterTransitionPresetId } : {}),
      ...(bgmDuckingDb !== undefined ? { bgmDuckingDb } : {}),
      ...(sfxKind ? { sfxKind } : {}),
    });
  });
}

function buildTransitionCueSummary(markers: readonly CelFrameBeatMarker[]): string | undefined {
  const parts = markers
    .filter((m) => m.gutterTransitionPresetId && m.gutterTransitionPresetId !== "none")
    .map((m) => {
      const label = getGutterTransitionLabelKo(m.gutterTransitionPresetId);
      const duck = m.bgmDuckingDb !== undefined ? `${m.bgmDuckingDb}dB` : "";
      const sfx = m.sfxKind ? `·${m.sfxKind}` : "";
      return `컷${m.cutNumber} ${label}${duck ? `(${duck}${sfx})` : ""}`;
    });
  return parts.length > 0 ? parts.join(" · ") : undefined;
}

function distributeBeatPlanCore(params: {
  readonly packetId: string;
  readonly sourceTitleKo: string;
  readonly lensIndexTag: string;
  readonly lensAngleKo: string;
  readonly cutMetas: readonly MotionSeedCutMeta[];
  readonly soundtrackDurationMs: number;
  readonly frameCount: number;
}): CelFrameSoundtrackBeatPlan {
  const safeFrameCount = Math.max(
    1,
    Math.floor(Number.isFinite(params.frameCount) ? params.frameCount : 1),
  );
  const fallbackTotalMs = Math.max(
    400,
    Math.round(
      params.cutMetas.reduce((sum, item) => sum + Math.max(1, item.dwellSeconds), 0) * 1000,
    ),
  );
  const safeDurationMs =
    Number.isFinite(params.soundtrackDurationMs) && params.soundtrackDurationMs >= 16
      ? Math.round(params.soundtrackDurationMs)
      : fallbackTotalMs;

  const safeCuts: readonly MotionSeedCutMeta[] =
    params.cutMetas.length > 0
      ? params.cutMetas
      : [{ cutNumber: 1, beatRoleKo: "오프닝", cameraShotCode: "WS", dwellSeconds: 3 }];

  const cutWeights = safeCuts.map((cut, index) => {
    const baseDwell = Math.max(1, Number.isFinite(cut.dwellSeconds) ? cut.dwellSeconds : 3);
    return (
      baseDwell *
      shotRhythmWeight(cut.cameraShotCode, index === safeCuts.length - 1, cut.gutterAfterPx)
    );
  });
  const totalCutWeight = cutWeights.reduce((sum, w) => sum + w, 0) || 1;

  const frameWeights = Array.from({ length: safeFrameCount }, (_, frameIdx) => {
    const cutIdx = Math.min(
      safeCuts.length - 1,
      Math.floor((frameIdx * safeCuts.length) / safeFrameCount),
    );
    return cutWeights[cutIdx] ?? 1;
  });
  const totalFrameWeight = frameWeights.reduce((sum, w) => sum + w, 0) || 1;
  const minFloorMs =
    safeDurationMs >= safeFrameCount * 40
      ? 40
      : Math.max(16, Math.floor(safeDurationMs / safeFrameCount));

  const durations = frameWeights.map((w) =>
    Math.max(minFloorMs, Math.round((safeDurationMs * w) / totalFrameWeight)),
  );
  const diffMs = safeDurationMs - durations.reduce((sum, ms) => sum + ms, 0);
  if (durations.length > 0 && diffMs !== 0) {
    const lastIdx = durations.length - 1;
    durations[lastIdx] = Math.max(minFloorMs, durations[lastIdx]! + diffMs);
  }

  const beatMarkers: CelFrameBeatMarker[] = [];
  let cursorMs = 0;
  for (let cutIdx = 0; cutIdx < safeCuts.length; cutIdx += 1) {
    const cut = safeCuts[cutIdx]!;
    const frameIndex = Math.min(
      safeFrameCount - 1,
      Math.floor((cutIdx * safeFrameCount) / safeCuts.length),
    );
    const holdMs =
      cutIdx === safeCuts.length - 1
        ? Math.max(minFloorMs, safeDurationMs - cursorMs)
        : Math.max(minFloorMs, Math.round((safeDurationMs * cutWeights[cutIdx]!) / totalCutWeight));
    beatMarkers.push(
      Object.freeze({
        cutNumber: cut.cutNumber,
        beatRoleKo: cut.beatRoleKo,
        cameraShotCode: cut.cameraShotCode,
        frameIndex,
        atMs: Math.min(safeDurationMs, cursorMs),
        holdMs,
        ...(cut.gutterAfterPx !== undefined ? { gutterAfterPx: cut.gutterAfterPx } : {}),
        ...(cut.gutterTransitionPresetId
          ? { gutterTransitionPresetId: cut.gutterTransitionPresetId }
          : {}),
        ...(cut.bgmDuckingDb !== undefined ? { bgmDuckingDb: cut.bgmDuckingDb } : {}),
        ...(cut.sfxKind ? { sfxKind: cut.sfxKind } : {}),
      }),
    );
    cursorMs += holdMs;
  }

  const averageHoldMs = Math.round(
    durations.reduce((sum, ms) => sum + ms, 0) / Math.max(1, durations.length),
  );
  const transitionCueSummaryKo = buildTransitionCueSummary(beatMarkers);

  return Object.freeze({
    packetId: params.packetId,
    sourceTitleKo: params.sourceTitleKo,
    lensIndexTag: params.lensIndexTag,
    lensAngleKo: params.lensAngleKo,
    soundtrackDurationMs: safeDurationMs,
    frameCount: safeFrameCount,
    recommendedFrameDurationsMs: Object.freeze(durations),
    beatMarkers: Object.freeze(beatMarkers),
    averageHoldMs,
    ...(transitionCueSummaryKo ? { transitionCueSummaryKo } : {}),
    summaryKo: `${params.lensIndexTag} ${safeCuts.length}컷 리듬 · ${safeFrameCount}셀 (평균 ${averageHoldMs}ms)`,
  });
}

/**
 * 3/4컷 콘티 패킷과 첨부 사운드트랙 길이(`ms`)를 기준으로 셀 애니메이션 프레임별 권장 홀드 시간(`ms`)과
 * 전환 브리지·덕킹 박자 마커를 계산한다.
 */
export function buildCelFrameSoundtrackBeatPlan(
  packet: FreshIdeasThreeCutStoryboardPacket,
  soundtrackDurationMs: number,
  frameCount: number,
  options: MotionTimelineVisualBridgeOptions = {},
): CelFrameSoundtrackBeatPlan {
  const cutMetas = resolveCutBridgeMetaList(packet, options);
  return distributeBeatPlanCore({
    packetId: packet.packetId,
    sourceTitleKo: packet.sourceTitleKo,
    lensIndexTag: packet.lensIndexTag,
    lensAngleKo: packet.v3LensAngleKo,
    cutMetas,
    soundtrackDurationMs,
    frameCount,
  });
}

/**
 * 세션에 예약된 모션 타임라인 시드에서 셀 애니메이션 사운드트랙 박자 플랜을 계산한다.
 */
export function buildCelFrameBeatPlanFromMotionSeed(
  seed: PendingMotionTimelineSeedPayload,
  soundtrackDurationMs: number,
  frameCount: number,
): CelFrameSoundtrackBeatPlan {
  return distributeBeatPlanCore({
    packetId: seed.packetId,
    sourceTitleKo: seed.sourceTitleKo,
    lensIndexTag: seed.lensIndexTag,
    lensAngleKo: seed.lensAngleKo,
    cutMetas: seed.cutMetas,
    soundtrackDurationMs,
    frameCount,
  });
}

/**
 * 3/4컷 콘티 패킷(+ 사선 프레임·여백 리듬·전환 브리지 설정)을 바로 재생·편집할 수 있는
 * `MotionEpisode`와 동기화된 한국어 SRT 자막으로 변환한다.
 */
export function buildMotionEpisodeFromStoryboardPacket(
  packet: FreshIdeasThreeCutStoryboardPacket,
  options: MotionTimelineVisualBridgeOptions = {},
): {
  readonly episode: MotionEpisode;
  readonly srtCaptionsKo: string;
  readonly totalDurationSeconds: number;
  readonly transitionBridgeCount: number;
  readonly sfxCueCount: number;
  readonly cutMetas: readonly MotionSeedCutMeta[];
} {
  const cutMetas = resolveCutBridgeMetaList(packet, options);
  const characterByName = new Map<string, MotionCharacter>();

  const ensureCharacter = (speakerKo: string | null, dialogueText: string): MotionCharacter => {
    const resolvedName = speakerKo?.trim() || "내레이션";
    const existing = characterByName.get(resolvedName);
    if (existing) return existing;
    const detectedEmotion = analyzeDialogueEmotion(dialogueText);
    const created: MotionCharacter = Object.freeze({
      id: `char-${packet.packetId}-${characterByName.size + 1}`,
      nameKo: resolvedName,
      nameEn: resolvedName === "내레이션" ? "Narrator" : `Speaker ${characterByName.size + 1}`,
      presetId: resolvedName === "내레이션" ? "narrator" : emotionToVoicePreset(detectedEmotion),
    });
    characterByName.set(resolvedName, created);
    return created;
  };

  let transitionBridgeCount = 0;
  let sfxCueCount = 0;

  const cuts: MotionCut[] = packet.cuts.map((cut, index) => {
    const meta = cutMetas[index]!;
    const prevMeta = index > 0 ? cutMetas[index - 1] : undefined;
    const incomingBridgeSpec = prevMeta?.gutterTransitionPresetId
      ? mapGutterBridgeToAudioVisualSpec(prevMeta.gutterTransitionPresetId)
      : null;
    const ownBridgeSpec = meta.gutterTransitionPresetId
      ? mapGutterBridgeToAudioVisualSpec(meta.gutterTransitionPresetId)
      : null;

    if (ownBridgeSpec) {
      transitionBridgeCount += 1;
    }

    const durationSeconds = clampCutDuration(Math.round(meta.dwellSeconds));
    const camera = mapSlantOrShotToCameraMove(meta.slantPresetId, cut.cameraShotCode);
    const detectedEmotion = analyzeDialogueEmotion(cut.dialogueDraftKo);
    const rawMood = emotionToSceneMood(detectedEmotion);
    const sceneMood: MotionSceneMood =
      rawMood === "daily" ? fallbackMoodForLensId(packet.lensId) : rawMood;
    const trimmedDialogue = cut.dialogueDraftKo.trim();
    const dialogues = trimmedDialogue
      ? [
          Object.freeze({
            id: `dlg-${packet.packetId}-${cut.cutNumber}`,
            text: trimmedDialogue,
            characterId: ensureCharacter(cut.speakerKo, trimmedDialogue).id,
            startOffsetSeconds: 0.5,
          }),
        ]
      : [];

    const transitionIn: CutTransition = incomingBridgeSpec
      ? incomingBridgeSpec.transitionIn
      : mapShotCodeToTransition(cut.cameraShotCode, index);

    const crossfadeSeconds = incomingBridgeSpec ? incomingBridgeSpec.crossfadeSeconds : 2;
    const duckingDb =
      incomingBridgeSpec?.bgmDuckingDb ??
      (index === packet.cuts.length - 1 ? ownBridgeSpec?.bgmDuckingDb : undefined) ??
      (dialogues.length > 0 && meta.gutterAfterPx !== undefined ? -3 : undefined);

    const autoDialogueCues = buildCutSfxCues({
      dialogues: trimmedDialogue ? [trimmedDialogue] : [],
      moodHint: `${cut.beatRoleKo} ${cut.lightingHintKo}`,
    });
    const combinedSfx: MotionSfxCue[] = [...autoDialogueCues];
    if (incomingBridgeSpec && !combinedSfx.some((c) => c.kind === incomingBridgeSpec.sfxKind && c.atSeconds === 0)) {
      combinedSfx.unshift({ kind: incomingBridgeSpec.sfxKind, atSeconds: 0 });
    }
    if (index === packet.cuts.length - 1 && ownBridgeSpec) {
      const tailAt = Math.round(Math.max(0.4, durationSeconds - 0.8) * 10) / 10;
      combinedSfx.push({ kind: ownBridgeSpec.sfxKind, atSeconds: tailAt });
    }
    sfxCueCount += combinedSfx.length;

    return Object.freeze({
      id: `cut-${packet.packetId}-${cut.cutNumber}`,
      imageUrl: sampleCutImageUri(index),
      altKo: `컷 ${cut.cutNumber} · ${cut.beatRoleKo} (${cut.cameraShotCode})`,
      altEn: `Cut ${cut.cutNumber} (${cut.cameraShotCode})`,
      direction: Object.freeze({
        cameraMove: camera.move,
        durationSeconds,
        intensity: camera.intensity,
        easing: "ease-in-out" as const,
      }),
      transitionIn,
      bgm: Object.freeze({
        sceneMood,
        crossfadeSeconds,
        ...(duckingDb !== undefined ? { duckingDb } : {}),
      }),
      dialogues: Object.freeze(dialogues),
      ...(combinedSfx.length > 0 ? { sfxCues: Object.freeze(combinedSfx) } : {}),
    });
  });

  if (characterByName.size === 0) {
    ensureCharacter(null, "");
  }

  const episode: MotionEpisode = Object.freeze({
    id: `motion-${packet.packetId}`,
    titleKo: `${packet.sourceTitleKo} (${packet.lensIndexTag} · ${packet.v3LensAngleKo})`,
    titleEn: `${packet.sourceTitleKo} (${packet.lensIndexTag})`,
    characters: Object.freeze(Array.from(characterByName.values())),
    cuts: Object.freeze(cuts),
  });

  const captionTrack = buildCaptionTrack(episode);
  const srtCaptionsKo = serializeCaptionsSrt(captionTrack, "ko");
  const totalDurationSeconds = cuts.reduce(
    (sum, cut) => sum + clampCutDuration(cut.direction.durationSeconds),
    0,
  );

  return Object.freeze({
    episode,
    srtCaptionsKo,
    totalDurationSeconds,
    transitionBridgeCount,
    sfxCueCount,
    cutMetas: Object.freeze(cutMetas),
  });
}

function isValidMotionTimelineSeed(value: unknown): value is PendingMotionTimelineSeedPayload {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const rec = value as Record<string, unknown>;
  const episode = rec.episode as Record<string, unknown> | undefined;
  return (
    typeof rec.seedId === "string" &&
    typeof rec.packetId === "string" &&
    typeof rec.sourceTitleKo === "string" &&
    typeof rec.lensIndexTag === "string" &&
    typeof rec.lensAngleKo === "string" &&
    (rec.cutCountOption === 3 || rec.cutCountOption === 4) &&
    typeof rec.srtCaptionsKo === "string" &&
    typeof rec.totalDurationSeconds === "number" &&
    Array.isArray(rec.cutMetas) &&
    typeof rec.stagedAtIso === "string" &&
    Boolean(episode) &&
    typeof episode?.id === "string" &&
    Array.isArray(episode?.cuts) &&
    episode.cuts.length > 0 &&
    Array.isArray(episode?.characters)
  );
}

export function writePendingMotionTimelineSeed(
  payload: PendingMotionTimelineSeedPayload,
): PendingMotionTimelineSeedPayload {
  memoryMotionSeedFallback = payload;
  try {
    window.sessionStorage.setItem(STUDIO_PENDING_MOTION_TIMELINE_SEED_KEY, JSON.stringify(payload));
  } catch {
    // 저장 용량 제한 시 메모리 폴백 유지
  }

  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
    window.dispatchEvent(
      new CustomEvent(STUDIO_PENDING_MOTION_TIMELINE_SEED_EVENT, { detail: payload }),
    );
  }

  return payload;
}

export function stagePendingMotionTimelineSeed(
  packet: FreshIdeasThreeCutStoryboardPacket,
  stagedAtIso = new Date().toISOString(),
  options: MotionTimelineVisualBridgeOptions = {},
): PendingMotionTimelineSeedPayload {
  const built = buildMotionEpisodeFromStoryboardPacket(packet, options);
  const payload: PendingMotionTimelineSeedPayload = Object.freeze({
    seedId: `motion-seed-${packet.packetId}`,
    packetId: packet.packetId,
    sourceTitleKo: packet.sourceTitleKo,
    lensIndexTag: packet.lensIndexTag,
    lensAngleKo: packet.v3LensAngleKo,
    cutCountOption: packet.cutCountOption,
    episode: built.episode,
    srtCaptionsKo: built.srtCaptionsKo,
    totalDurationSeconds: built.totalDurationSeconds,
    transitionBridgeCount: built.transitionBridgeCount,
    sfxCueCount: built.sfxCueCount,
    cutMetas: built.cutMetas,
    stagedAtIso,
  });

  return writePendingMotionTimelineSeed(payload);
}

export function peekPendingMotionTimelineSeed(): PendingMotionTimelineSeedPayload | null {
  try {
    const raw = window.sessionStorage.getItem(STUDIO_PENDING_MOTION_TIMELINE_SEED_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (isValidMotionTimelineSeed(parsed)) {
        const rec = parsed as Partial<PendingMotionTimelineSeedPayload>;
        return {
          ...parsed,
          transitionBridgeCount:
            typeof rec.transitionBridgeCount === "number" ? rec.transitionBridgeCount : 0,
          sfxCueCount: typeof rec.sfxCueCount === "number" ? rec.sfxCueCount : 0,
        };
      }
    }
  } catch {
    // 손상된 세션 항목은 무시하고 메모리 폴백 확인
  }
  return memoryMotionSeedFallback;
}

export function clearPendingMotionTimelineSeed(): void {
  memoryMotionSeedFallback = null;
  try {
    window.sessionStorage.removeItem(STUDIO_PENDING_MOTION_TIMELINE_SEED_KEY);
  } catch {
    // 무시
  }
  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
    window.dispatchEvent(
      new CustomEvent(STUDIO_PENDING_MOTION_TIMELINE_SEED_EVENT, { detail: null }),
    );
  }
}

export function consumePendingMotionTimelineSeed(): PendingMotionTimelineSeedPayload | null {
  const current = peekPendingMotionTimelineSeed();
  if (current) {
    clearPendingMotionTimelineSeed();
  }
  return current;
}
