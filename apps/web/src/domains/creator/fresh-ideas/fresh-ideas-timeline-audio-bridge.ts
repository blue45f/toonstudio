/**
 * 5-Lens 콘티 패킷 -> 셀 애니메이션 사운드트랙 박자 플랜 & 모션 웹툰 타임라인 브리지.
 *
 * 순수 도메인 변환 + `sessionStorage` 메모리 폴백 핸드오프:
 * 1) `buildCelFrameSoundtrackBeatPlan`: 3/4컷 콘티 리듬과 체류 시간을 첨부 사운드트랙 길이(`ms`)에
 *    정렬해 셀 프레임별 권장 홀드 시간(`ms`)과 컷 전환 박자 마커를 산출한다.
 * 2) `buildMotionEpisodeFromStoryboardPacket`: 3/4컷 콘티 패킷을 바로 재생 가능한
 *    `MotionEpisode`(카메라 무브·BGM 무드·대사·체류 초·SRT 자막)로 변환한다.
 * 3) `stagePendingMotionTimelineSeed` / `peekPendingMotionTimelineSeed` /
 *    `consumePendingMotionTimelineSeed`: 콘티 작업대에서 모션 웹툰·셀 사운드트랙으로
 *    1클릭 전달하는 세션 브리지.
 */

import {
  analyzeDialogueEmotion,
  emotionToSceneMood,
  emotionToVoicePreset,
} from "../motion-webtoon/motion-webtoon-ai-director";
import { buildCaptionTrack, serializeCaptionsSrt } from "../motion-webtoon/motion-webtoon-captions";
import {
  clampCutDuration,
  type CameraMove,
  type CutTransition,
  type MotionCharacter,
  type MotionCut,
  type MotionEpisode,
  type MotionSceneMood,
} from "../motion-webtoon/motion-webtoon-model";
import { sampleCutImageUri } from "../motion-webtoon/motion-webtoon-sample-art";
import type {
  FreshIdeasThreeCutStoryboardPacket,
  StoryboardCameraShotCode,
  StoryboardCutCountOption,
} from "./fresh-ideas-storyboard-seed-packet";
import { evaluateStoryboardScrollPreflight } from "./fresh-ideas-storyboard-scroll-preflight";

export const STUDIO_PENDING_MOTION_TIMELINE_SEED_KEY = "toonstudio:pending-motion-timeline-seed";
export const STUDIO_PENDING_MOTION_TIMELINE_SEED_EVENT =
  "toonstudio:pending-motion-timeline-seed-updated";

export interface CelFrameBeatMarker {
  readonly cutNumber: number;
  readonly beatRoleKo: string;
  readonly cameraShotCode: StoryboardCameraShotCode;
  readonly frameIndex: number;
  readonly atMs: number;
  readonly holdMs: number;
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
  readonly summaryKo: string;
}

export interface MotionSeedCutMeta {
  readonly cutNumber: number;
  readonly beatRoleKo: string;
  readonly cameraShotCode: StoryboardCameraShotCode;
  readonly dwellSeconds: number;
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
  readonly cutMetas: readonly MotionSeedCutMeta[];
  readonly stagedAtIso: string;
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

function shotRhythmWeight(shotCode: StoryboardCameraShotCode, isFinalCut: boolean): number {
  let weight = 1;
  if (shotCode === "ECU" || shotCode === "CU") weight *= 1.18;
  else if (shotCode === "WS" || shotCode === "EWS" || shotCode === "HIGH") weight *= 0.94;
  if (isFinalCut) weight *= 1.15;
  return weight;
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
  const safeFrameCount = Math.max(1, Math.floor(Number.isFinite(params.frameCount) ? params.frameCount : 1));
  const fallbackTotalMs = Math.max(
    400,
    Math.round(params.cutMetas.reduce((sum, item) => sum + Math.max(1, item.dwellSeconds), 0) * 1000),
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
    return baseDwell * shotRhythmWeight(cut.cameraShotCode, index === safeCuts.length - 1);
  });
  const totalCutWeight = cutWeights.reduce((sum, w) => sum + w, 0) || 1;

  // 각 셀 프레임을 대응 콘티 컷의 리듬 가중치로 배정해 총합이 정확히 safeDurationMs와 일치하도록 분배
  const frameWeights = Array.from({ length: safeFrameCount }, (_, frameIdx) => {
    const cutIdx = Math.min(
      safeCuts.length - 1,
      Math.floor((frameIdx * safeCuts.length) / safeFrameCount),
    );
    return cutWeights[cutIdx] ?? 1;
  });
  const totalFrameWeight = frameWeights.reduce((sum, w) => sum + w, 0) || 1;
  const minFloorMs = safeDurationMs >= safeFrameCount * 40 ? 40 : Math.max(16, Math.floor(safeDurationMs / safeFrameCount));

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
      }),
    );
    cursorMs += holdMs;
  }

  const averageHoldMs = Math.round(
    durations.reduce((sum, ms) => sum + ms, 0) / Math.max(1, durations.length),
  );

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
    summaryKo: `${params.lensIndexTag} ${safeCuts.length}컷 리듬 · ${safeFrameCount}셀 (평균 ${averageHoldMs}ms)`,
  });
}

/**
 * 3/4컷 콘티 패킷과 첨부 사운드트랙 길이(`ms`)를 기준으로 셀 애니메이션 프레임별 권장 홀드 시간(`ms`)과
 * 컷 전환 박자 마커를 계산한다.
 */
export function buildCelFrameSoundtrackBeatPlan(
  packet: FreshIdeasThreeCutStoryboardPacket,
  soundtrackDurationMs: number,
  frameCount: number,
): CelFrameSoundtrackBeatPlan {
  const preflight = evaluateStoryboardScrollPreflight(packet);
  const cutMetas: MotionSeedCutMeta[] = packet.cuts.map((cut, idx) => ({
    cutNumber: cut.cutNumber,
    beatRoleKo: cut.beatRoleKo,
    cameraShotCode: cut.cameraShotCode,
    dwellSeconds: preflight.items[idx]?.dwellSeconds ?? 3,
  }));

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
 * 3/4컷 콘티 패킷을 바로 재생·편집할 수 있는 `MotionEpisode`와 한국어 SRT 자막으로 변환한다.
 */
export function buildMotionEpisodeFromStoryboardPacket(
  packet: FreshIdeasThreeCutStoryboardPacket,
): {
  readonly episode: MotionEpisode;
  readonly srtCaptionsKo: string;
  readonly totalDurationSeconds: number;
  readonly cutMetas: readonly MotionSeedCutMeta[];
} {
  const preflight = evaluateStoryboardScrollPreflight(packet);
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

  const cutMetas: MotionSeedCutMeta[] = [];
  const cuts: MotionCut[] = packet.cuts.map((cut, index) => {
    const preflightItem = preflight.items[index];
    const dwellSeconds = preflightItem?.dwellSeconds ?? 3.5;
    const durationSeconds = clampCutDuration(Math.round(dwellSeconds));
    const camera = mapShotCodeToCameraMove(cut.cameraShotCode);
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

    cutMetas.push(
      Object.freeze({
        cutNumber: cut.cutNumber,
        beatRoleKo: cut.beatRoleKo,
        cameraShotCode: cut.cameraShotCode,
        dwellSeconds,
      }),
    );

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
      transitionIn: mapShotCodeToTransition(cut.cameraShotCode, index),
      bgm: Object.freeze({
        sceneMood,
        crossfadeSeconds: 2,
      }),
      dialogues: Object.freeze(dialogues),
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
    cutMetas: Object.freeze(cutMetas),
  });
}

function getSafeSessionStorage(explicit?: Storage | null): Storage | null {
  if (explicit !== undefined) return explicit;
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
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

export function stagePendingMotionTimelineSeed(
  packet: FreshIdeasThreeCutStoryboardPacket,
  storage?: Storage | null,
  stagedAtIso = new Date().toISOString(),
): PendingMotionTimelineSeedPayload {
  const built = buildMotionEpisodeFromStoryboardPacket(packet);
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
    cutMetas: built.cutMetas,
    stagedAtIso,
  });

  memoryMotionSeedFallback = payload;
  const targetStorage = getSafeSessionStorage(storage);
  try {
    targetStorage?.setItem(STUDIO_PENDING_MOTION_TIMELINE_SEED_KEY, JSON.stringify(payload));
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

export function peekPendingMotionTimelineSeed(
  storage?: Storage | null,
): PendingMotionTimelineSeedPayload | null {
  const targetStorage = getSafeSessionStorage(storage);
  try {
    const raw = targetStorage?.getItem(STUDIO_PENDING_MOTION_TIMELINE_SEED_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (isValidMotionTimelineSeed(parsed)) {
        return parsed;
      }
    }
  } catch {
    // 손상된 세션 항목은 무시하고 메모리 폴백 확인
  }
  return memoryMotionSeedFallback;
}

export function clearPendingMotionTimelineSeed(storage?: Storage | null): void {
  memoryMotionSeedFallback = null;
  const targetStorage = getSafeSessionStorage(storage);
  try {
    targetStorage?.removeItem(STUDIO_PENDING_MOTION_TIMELINE_SEED_KEY);
  } catch {
    // 무시
  }
  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
    window.dispatchEvent(
      new CustomEvent(STUDIO_PENDING_MOTION_TIMELINE_SEED_EVENT, { detail: null }),
    );
  }
}

export function consumePendingMotionTimelineSeed(
  storage?: Storage | null,
): PendingMotionTimelineSeedPayload | null {
  const current = peekPendingMotionTimelineSeed(storage);
  if (current) {
    clearPendingMotionTimelineSeed(storage);
  }
  return current;
}
