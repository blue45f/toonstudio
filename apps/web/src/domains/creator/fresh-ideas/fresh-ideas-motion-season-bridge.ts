/**
 * `@generate-fresh-ideas` Mode C 연재 아크(`SerializedArcBiblePack`, 3·4·5부작) ->
 * 모션 웹툰 다회차 시즌(`MotionEpisode[]` + `.json` 시즌 아카이브 + 세션 예약 이벤트) 폐루프 브리지.
 *
 * - 회차별 3/4컷 패킷에 1호흡 대사 압축 및 엔딩 클리프행어 샤프닝(`sharpenStoryboardPacingAndCliffhanger`)을 적용한다.
 * - 각 컷의 샷 코드(`ECU`·`CU`·`LOW`·`HIGH`·`OTS`·`MCU`·`WS`·`EWS`·`MS`)와 사선 분할 프리셋을
 *   시선 유도 카메라 포커스 궤적(`focusStart` → `focusEnd`) 및 이징 곡선으로 자동 안무한다.
 * - 시즌 전 회차에 걸쳐 동일 화자명(`nameKo`)의 캐릭터 ID와 보이스 프리셋을 단일 캐스트로 통합한다.
 */

import type { CutPanelSlantPresetId } from "../lettering/studio-cut-panel-slant-gutter-seed";
import type { MotionAspectRatioId } from "../motion-webtoon/motion-webtoon-aspect-safezone";
import type {
  MotionScrollRigId,
  MotionSyncPacingId,
} from "../motion-webtoon/motion-webtoon-cuesheet-csv";
import type { MotionEasingPresetId } from "../motion-webtoon/motion-webtoon-easing";
import {
  clampCutDuration,
  type CutCameraFocusPoint,
  type MotionCharacter,
  type MotionCut,
  type MotionEpisode,
} from "../motion-webtoon/motion-webtoon-model";
import { serializeMotionSeasonArchive } from "../motion-webtoon/motion-webtoon-series-manager";
import {
  sharpenStoryboardPacingAndCliffhanger,
  type SerializedArcBiblePack,
} from "./fresh-ideas-series-arc-and-sharpen";
import type { StoryboardCameraShotCode } from "./fresh-ideas-storyboard-seed-packet";
import { buildMotionEpisodeFromStoryboardPacket } from "./fresh-ideas-timeline-audio-bridge";

export const STUDIO_PENDING_MOTION_SEASON_ARC_SEED_KEY =
  "toonstudio:pending-motion-season-arc-seed";
export const STUDIO_PENDING_MOTION_SEASON_ARC_SEED_EVENT =
  "toonstudio:pending-motion-season-arc-seed-updated";

export interface ShotCameraChoreography {
  readonly focusStart: CutCameraFocusPoint;
  readonly focusEnd: CutCameraFocusPoint;
  readonly easing: MotionEasingPresetId;
}

export interface BuildMotionSeasonFromArcOptions {
  /** 전 회차에 1호흡 대사 압축·클리프행어 샤프닝 적용 여부 (기본 true). */
  readonly autoSharpenCliffhangers?: boolean;
  readonly aspectRatio?: MotionAspectRatioId;
  readonly scrollRig?: MotionScrollRigId;
  readonly syncPacing?: MotionSyncPacingId;
  readonly exportedAtIso?: string;
}

export interface BuiltMotionSeasonArcPack {
  readonly partCount: number;
  readonly totalCuts: number;
  readonly totalDurationSeconds: number;
  readonly averagePullScore: number;
  readonly sharpenedEpisodeCount: number;
  readonly unifiedCharacterCount: number;
  readonly aspectRatio: MotionAspectRatioId;
  readonly scrollRig: MotionScrollRigId;
  readonly syncPacing: MotionSyncPacingId;
  readonly activeEpisodeId: string;
  readonly episodes: readonly MotionEpisode[];
  readonly seasonArchiveJson: string;
}

export interface PendingMotionSeasonArcSeedPayload {
  readonly seedId: string;
  readonly partCount: number;
  readonly totalCuts: number;
  readonly totalDurationSeconds: number;
  readonly averagePullScore: number;
  readonly sharpenedEpisodeCount: number;
  readonly unifiedCharacterCount: number;
  readonly aspectRatio: MotionAspectRatioId;
  readonly scrollRig: MotionScrollRigId;
  readonly syncPacing: MotionSyncPacingId;
  readonly activeEpisodeId: string;
  readonly episodes: readonly MotionEpisode[];
  readonly stagedAtIso: string;
}

let memorySeasonArcSeedFallback: PendingMotionSeasonArcSeedPayload | null = null;

/**
 * 콘티 샷 코드(`ECU`~`EWS`)와 사선 프리셋을 비중앙 카메라 시선 궤적(`A→B`) 및 이징으로 변환한다.
 */
export function resolveShotCameraFocusAndEasing(
  shotCode: StoryboardCameraShotCode,
  slantPresetId?: CutPanelSlantPresetId,
): ShotCameraChoreography {
  if (slantPresetId === "action-slash") {
    return {
      focusStart: { x: 0.26, y: 0.68 },
      focusEnd: { x: 0.74, y: 0.32 },
      easing: "ease-out-back",
    };
  }
  if (slantPresetId === "dutch-right") {
    return {
      focusStart: { x: 0.3, y: 0.52 },
      focusEnd: { x: 0.72, y: 0.42 },
      easing: "ease-out-cubic",
    };
  }
  if (slantPresetId === "dutch-left") {
    return {
      focusStart: { x: 0.72, y: 0.52 },
      focusEnd: { x: 0.3, y: 0.42 },
      easing: "ease-out-cubic",
    };
  }

  switch (shotCode) {
    case "ECU":
      return {
        focusStart: { x: 0.5, y: 0.44 },
        focusEnd: { x: 0.5, y: 0.34 },
        easing: "ease-out-cubic",
      };
    case "CU":
      return {
        focusStart: { x: 0.48, y: 0.46 },
        focusEnd: { x: 0.52, y: 0.36 },
        easing: "ease-out-cubic",
      };
    case "LOW":
      return {
        focusStart: { x: 0.5, y: 0.76 },
        focusEnd: { x: 0.5, y: 0.28 },
        easing: "ease-out-cubic",
      };
    case "HIGH":
      return {
        focusStart: { x: 0.5, y: 0.24 },
        focusEnd: { x: 0.5, y: 0.72 },
        easing: "ease-in-out",
      };
    case "OTS":
      return {
        focusStart: { x: 0.32, y: 0.44 },
        focusEnd: { x: 0.68, y: 0.38 },
        easing: "ease-in-out",
      };
    case "MCU":
      return {
        focusStart: { x: 0.58, y: 0.42 },
        focusEnd: { x: 0.42, y: 0.38 },
        easing: "ease-in-out",
      };
    case "EWS":
    case "WS":
      return {
        focusStart: { x: 0.38, y: 0.54 },
        focusEnd: { x: 0.62, y: 0.46 },
        easing: "ease-in-out",
      };
    case "MS":
      return {
        focusStart: { x: 0.44, y: 0.48 },
        focusEnd: { x: 0.56, y: 0.44 },
        easing: "ease-in-out",
      };
  }
}

/**
 * 3·4·5부작 `SerializedArcBiblePack` 전체를 단일 캐스트·샷 포커스 안무·전환 브리지가 결합된
 * 다회차 `MotionEpisode[]` 및 시즌 `.json` 아카이브로 변환한다.
 */
export function buildMotionSeasonFromArcBiblePack(
  arcPack: SerializedArcBiblePack,
  options: BuildMotionSeasonFromArcOptions = {},
): BuiltMotionSeasonArcPack {
  const autoSharpen = options.autoSharpenCliffhangers !== false;
  const aspectRatio: MotionAspectRatioId = options.aspectRatio ?? "9:16";
  const scrollRig: MotionScrollRigId = options.scrollRig ?? "zdepth-5layer-parallax";
  const syncPacing: MotionSyncPacingId = options.syncPacing ?? "scroll-velocity-1to1";

  const canonicalCharByName = new Map<string, MotionCharacter>();
  const rawBuiltEpisodes: Array<{
    readonly partNumber: number;
    readonly episodeTitleKo: string;
    readonly lensIndexTag: string;
    readonly pullScore: number;
    readonly episode: MotionEpisode;
    readonly localCharNameById: ReadonlyMap<string, string>;
  }> = [];

  let sharpenedEpisodeCount = 0;

  for (const entry of arcPack.episodes) {
    const sharpenOutcome = autoSharpen
      ? sharpenStoryboardPacingAndCliffhanger(entry.packet)
      : null;
    if (sharpenOutcome && sharpenOutcome.changedCutNumbers.length > 0) {
      sharpenedEpisodeCount += 1;
    }
    const effectivePacket = sharpenOutcome ? sharpenOutcome.packet : entry.packet;
    const effectivePullScore = sharpenOutcome
      ? sharpenOutcome.afterCliffhanger.totalPullScore
      : entry.cliffhangerPullScore;

    const built = buildMotionEpisodeFromStoryboardPacket(effectivePacket, {
      autoPanelSlantGutter: true,
      autoGutterTransition: true,
    });

    const localCharNameById = new Map<string, string>();
    for (const ch of built.episode.characters) {
      const cleanName = ch.nameKo.trim() || "내레이션";
      localCharNameById.set(ch.id, cleanName);
      if (!canonicalCharByName.has(cleanName)) {
        const idx = canonicalCharByName.size + 1;
        canonicalCharByName.set(cleanName, {
          id: `season-char-${idx}`,
          nameKo: cleanName,
          nameEn: cleanName === "내레이션" ? "Narrator" : `Cast ${idx}`,
          presetId: ch.presetId,
        });
      }
    }

    const choreographedCuts: MotionCut[] = built.episode.cuts.map((cut, cutIdx) => {
      const meta = built.cutMetas[cutIdx];
      const choreo = resolveShotCameraFocusAndEasing(
        meta?.cameraShotCode ?? "MS",
        meta?.slantPresetId,
      );
      return {
        ...cut,
        direction: {
          ...cut.direction,
          easing: choreo.easing,
          focusStart: choreo.focusStart,
          focusEnd: choreo.focusEnd,
        },
      };
    });

    rawBuiltEpisodes.push({
      partNumber: entry.partNumber,
      episodeTitleKo: entry.episodeTitleKo,
      lensIndexTag: entry.lensIndexTag,
      pullScore: effectivePullScore,
      episode: {
        ...built.episode,
        id: `motion-arc-ep${entry.partNumber}-${effectivePacket.packetId}`,
        titleKo: entry.episodeTitleKo,
        titleEn: `Episode ${entry.partNumber} (${entry.lensIndexTag})`,
        cuts: choreographedCuts,
      },
      localCharNameById,
    });
  }

  const unifiedCharacters = Array.from(canonicalCharByName.values());
  const fallbackCharId = unifiedCharacters[0]?.id ?? "season-char-1";

  const episodes: MotionEpisode[] = rawBuiltEpisodes.map((item) => ({
    ...item.episode,
    characters: unifiedCharacters,
    cuts: item.episode.cuts.map((cut) => ({
      ...cut,
      dialogues: cut.dialogues.map((dlg) => {
        const speakerName = item.localCharNameById.get(dlg.characterId);
        const unified = speakerName ? canonicalCharByName.get(speakerName) : undefined;
        return {
          ...dlg,
          characterId: unified?.id ?? fallbackCharId,
        };
      }),
    })),
  }));

  const totalCuts = episodes.reduce((sum, ep) => sum + ep.cuts.length, 0);
  const totalDurationSeconds = episodes.reduce(
    (sum, ep) =>
      sum +
      ep.cuts.reduce((cSum, cut) => cSum + clampCutDuration(cut.direction.durationSeconds), 0),
    0,
  );
  const averagePullScore =
    rawBuiltEpisodes.length > 0
      ? Math.round(
          rawBuiltEpisodes.reduce((sum, item) => sum + item.pullScore, 0) /
            rawBuiltEpisodes.length,
        )
      : 0;
  const activeEpisodeId = episodes[0]?.id ?? "";

  const seasonArchiveJson = serializeMotionSeasonArchive({
    episodes,
    activeEpisodeId,
    aspectRatio,
    scrollRig,
    syncPacing,
    ...(options.exportedAtIso ? { exportedAt: options.exportedAtIso } : {}),
  });

  return {
    partCount: episodes.length,
    totalCuts,
    totalDurationSeconds,
    averagePullScore,
    sharpenedEpisodeCount,
    unifiedCharacterCount: unifiedCharacters.length,
    aspectRatio,
    scrollRig,
    syncPacing,
    activeEpisodeId,
    episodes,
    seasonArchiveJson,
  };
}

function isValidPendingSeasonArcSeed(
  value: unknown,
): value is PendingMotionSeasonArcSeedPayload {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const rec = value as Record<string, unknown>;
  return (
    typeof rec.seedId === "string" &&
    typeof rec.partCount === "number" &&
    typeof rec.totalCuts === "number" &&
    typeof rec.totalDurationSeconds === "number" &&
    typeof rec.averagePullScore === "number" &&
    typeof rec.activeEpisodeId === "string" &&
    Array.isArray(rec.episodes) &&
    rec.episodes.length > 0
  );
}

/** 연재 아크 전체 회차를 모션 웹툰 시즌 작업대 수신 대기열(`sessionStorage` + 이벤트)에 등록한다. */
export function stagePendingMotionSeasonArcSeed(
  arcPack: SerializedArcBiblePack,
  options: BuildMotionSeasonFromArcOptions = {},
): PendingMotionSeasonArcSeedPayload {
  const stagedAtIso = options.exportedAtIso ?? new Date().toISOString();
  const built = buildMotionSeasonFromArcBiblePack(arcPack, {
    ...options,
    exportedAtIso: stagedAtIso,
  });

  const payload: PendingMotionSeasonArcSeedPayload = {
    seedId: `motion-season-seed-${built.partCount}ep-${built.activeEpisodeId}`,
    partCount: built.partCount,
    totalCuts: built.totalCuts,
    totalDurationSeconds: built.totalDurationSeconds,
    averagePullScore: built.averagePullScore,
    sharpenedEpisodeCount: built.sharpenedEpisodeCount,
    unifiedCharacterCount: built.unifiedCharacterCount,
    aspectRatio: built.aspectRatio,
    scrollRig: built.scrollRig,
    syncPacing: built.syncPacing,
    activeEpisodeId: built.activeEpisodeId,
    episodes: built.episodes,
    stagedAtIso,
  };

  memorySeasonArcSeedFallback = payload;
  try {
    window.sessionStorage.setItem(
      STUDIO_PENDING_MOTION_SEASON_ARC_SEED_KEY,
      JSON.stringify(payload),
    );
  } catch {
    // 용량 제한 시 메모리 폴백 유지
  }

  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
    window.dispatchEvent(
      new CustomEvent(STUDIO_PENDING_MOTION_SEASON_ARC_SEED_EVENT, { detail: payload }),
    );
  }

  return payload;
}

export function peekPendingMotionSeasonArcSeed(): PendingMotionSeasonArcSeedPayload | null {
  try {
    const raw = window.sessionStorage.getItem(STUDIO_PENDING_MOTION_SEASON_ARC_SEED_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (isValidPendingSeasonArcSeed(parsed)) {
        return parsed;
      }
    }
  } catch {
    // 손상 항목 무시 후 메모리 폴백 반환
  }
  return memorySeasonArcSeedFallback;
}

export function clearPendingMotionSeasonArcSeed(): void {
  memorySeasonArcSeedFallback = null;
  try {
    window.sessionStorage.removeItem(STUDIO_PENDING_MOTION_SEASON_ARC_SEED_KEY);
  } catch {
    // 무시
  }
  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
    window.dispatchEvent(
      new CustomEvent(STUDIO_PENDING_MOTION_SEASON_ARC_SEED_EVENT, { detail: null }),
    );
  }
}

export function consumePendingMotionSeasonArcSeed(): PendingMotionSeasonArcSeedPayload | null {
  const current = peekPendingMotionSeasonArcSeed();
  if (current) {
    clearPendingMotionSeasonArcSeed();
  }
  return current;
}
