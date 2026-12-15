/**
 * 5-Lens 콘티 패킷 + 사선 폴리곤·여백 리듬·전환 브리지 ->
 * 셀 애니메이션 사운드트랙 박자 플랜 & 모션 웹툰 타임라인(카메라·트랜지션·BGM 덕킹·SFX·SRT) 브리지.
 */

import type { CutPanelSlantPresetId } from "../../lettering/studio-cut-panel-slant-gutter-seed";
import {
  analyzeDialogueEmotion,
  emotionToSceneMood,
  emotionToVoicePreset,
} from "../../motion-webtoon/motion-webtoon-ai-director";
import { buildCaptionTrack, serializeCaptionsSrt } from "../../motion-webtoon/motion-webtoon-captions";
import {
  clampCutDuration,
  type CameraMove,
  type CutTransition,
  type MotionCharacter,
  type MotionCut,
  type MotionEpisode,
  type MotionSceneMood,
  type MotionSfxCue,
} from "../../motion-webtoon/motion-webtoon-model";
import { sampleCutImageUri } from "../../motion-webtoon/motion-webtoon-sample-art";
import { buildCutSfxCues } from "../../motion-webtoon/motion-webtoon-sfx-auto";
import {
  buildCelFrameBeatPlanFromMotionSeed,
  buildCelFrameSoundtrackBeatPlan,
  clearPendingMotionTimelineSeed,
  consumePendingMotionTimelineSeed,
  mapGutterBridgeToAudioVisualSpec,
  peekPendingMotionTimelineSeed,
  resolveCutBridgeMetaList,
  STUDIO_PENDING_MOTION_TIMELINE_SEED_EVENT,
  STUDIO_PENDING_MOTION_TIMELINE_SEED_KEY,
  writePendingMotionTimelineSeed,
  type CelFrameBeatMarker,
  type CelFrameSoundtrackBeatPlan,
  type MotionSeedCutMeta,
  type MotionTimelineVisualBridgeOptions,
  type PendingMotionTimelineSeedPayload,
} from "./cel-soundtrack-beats";
import type {
  FreshIdeasThreeCutStoryboardPacket,
  StoryboardCameraShotCode,
} from "./cut-seed-packet";

export {
  buildCelFrameBeatPlanFromMotionSeed,
  buildCelFrameSoundtrackBeatPlan,
  clearPendingMotionTimelineSeed,
  consumePendingMotionTimelineSeed,
  peekPendingMotionTimelineSeed,
  STUDIO_PENDING_MOTION_TIMELINE_SEED_EVENT,
  STUDIO_PENDING_MOTION_TIMELINE_SEED_KEY,
  writePendingMotionTimelineSeed,
  type CelFrameBeatMarker,
  type CelFrameSoundtrackBeatPlan,
  type MotionSeedCutMeta,
  type MotionTimelineVisualBridgeOptions,
  type PendingMotionTimelineSeedPayload,
};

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
