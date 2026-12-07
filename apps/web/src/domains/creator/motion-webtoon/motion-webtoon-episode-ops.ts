/**
 * 모션 웹툰 단일 회차 전체 컷 시퀀싱(순서 변경·복제), 일괄 연출 프리셋, 출고 프리플라이트 QA 및 1클릭 자동 보정 엔진.
 */

import { stripEmotionMarkup } from "@/shared/voice/voice-emotion-markup";

import { clampDuckingDb } from "./motion-webtoon-ducking-envelope";
import {
  clampCutDuration,
  createMotionId,
  type CutDirection,
  type DialogueLine,
  type MotionCharacter,
  type MotionCut,
  type MotionEpisode,
} from "./motion-webtoon-model";
import { buildCutSfxCues } from "./motion-webtoon-sfx-auto";

export type EpisodeBatchPresetId =
  | "shorts-snappy"
  | "cinematic-webtoon"
  | "action-climax";

export type ShortFormBudgetStatus =
  | "empty"
  | "all-platforms-ok"
  | "shorts-over-60s"
  | "longform-over-90s";

export type PreflightIssueKind =
  | "out_of_window_dialogue"
  | "unducked_dialogue_cut"
  | "orphan_character"
  | "blank_dialogue"
  | "missing_cut_image";

export interface EpisodeCutWindowSegment {
  readonly cutId: string;
  readonly cutIndex: number;
  readonly startSeconds: number;
  readonly endSeconds: number;
  readonly durationSeconds: number;
  readonly widthPercent: number;
  readonly dialogueCount: number;
  readonly sfxCount: number;
  readonly duckingDb: number;
}

export interface PreflightQaIssue {
  readonly kind: PreflightIssueKind;
  readonly cutIndex: number;
  readonly cutId: string;
  readonly autoFixable: boolean;
  readonly messageKo: string;
  readonly messageEn: string;
}

export interface EpisodePreflightReport {
  readonly totalDurationSeconds: number;
  readonly budgetStatus: ShortFormBudgetStatus;
  readonly segments: readonly EpisodeCutWindowSegment[];
  readonly issues: readonly PreflightQaIssue[];
  readonly autoFixableCount: number;
  readonly readinessScore: number;
}

function roundMillis(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/** 회차 내 특정 컷을 위(`-1`) 또는 아래(`+1`)로 한 칸 이동한다. */
export function moveEpisodeCut(
  episode: MotionEpisode,
  cutId: string,
  delta: -1 | 1,
): MotionEpisode {
  const fromIdx = episode.cuts.findIndex((c) => c.id === cutId);
  if (fromIdx < 0) return episode;
  const toIdx = fromIdx + delta;
  if (toIdx < 0 || toIdx >= episode.cuts.length) return episode;

  const nextCuts = [...episode.cuts];
  const [moved] = nextCuts.splice(fromIdx, 1);
  if (!moved) return episode;
  nextCuts.splice(toIdx, 0, moved);
  return {
    ...episode,
    cuts: nextCuts,
  };
}

/** 선택한 컷을 깊은 복제(새 컷 ID 및 새 대사 ID 발급)하여 바로 다음 순서에 삽입한다. */
export function duplicateEpisodeCut(
  episode: MotionEpisode,
  cutId: string,
  createId: (prefix: string) => string = (prefix) => createMotionId(prefix),
): { readonly episode: MotionEpisode; readonly duplicatedCutId: string | null } {
  const sourceIdx = episode.cuts.findIndex((c) => c.id === cutId);
  if (sourceIdx < 0) {
    return { episode, duplicatedCutId: null };
  }

  const source = episode.cuts[sourceIdx]!;
  const duplicatedCutId = createId("cut");
  const clonedDirection: CutDirection = {
    ...source.direction,
    ...(source.direction.focusStart
      ? { focusStart: { ...source.direction.focusStart } }
      : {}),
    ...(source.direction.focusEnd
      ? { focusEnd: { ...source.direction.focusEnd } }
      : {}),
  };

  const clonedCut: MotionCut = {
    ...source,
    id: duplicatedCutId,
    altKo: source.altKo ? `${source.altKo} (복제)` : `컷 ${sourceIdx + 2} (복제)`,
    altEn: source.altEn ? `${source.altEn} (Copy)` : `Cut ${sourceIdx + 2} (Copy)`,
    direction: clonedDirection,
    bgm: { ...source.bgm },
    dialogues: source.dialogues.map((d) => ({
      ...d,
      id: createId("dlg"),
    })),
    ...(source.sfxCues
      ? { sfxCues: source.sfxCues.map((s) => ({ ...s })) }
      : {}),
  };

  const nextCuts = [...episode.cuts];
  nextCuts.splice(sourceIdx + 1, 0, clonedCut);

  return {
    episode: {
      ...episode,
      cuts: nextCuts,
    },
    duplicatedCutId,
  };
}

/** 회차 전체 컷에 숏폼·시네마틱·액션 일괄 페이싱 프리셋을 적용한다. */
export function applyEpisodeBatchPreset(
  episode: MotionEpisode,
  presetId: EpisodeBatchPresetId,
): MotionEpisode {
  if (episode.cuts.length === 0) return episode;

  const nextCuts = episode.cuts.map((cut, index): MotionCut => {
    const hasSpokenDialogue = cut.dialogues.some(
      (d) => stripEmotionMarkup(d.text).trim().length > 0,
    );
    const currentDuck = clampDuckingDb(cut.bgm.duckingDb);

    if (presetId === "shorts-snappy") {
      const targetDuration = 3.5;
      const clampedDialogues = cut.dialogues.map((d) => ({
        ...d,
        startOffsetSeconds: Math.min(
          Math.max(0, d.startOffsetSeconds),
          targetDuration - 0.4,
        ),
      }));
      return {
        ...cut,
        direction: {
          ...cut.direction,
          durationSeconds: clampCutDuration(targetDuration),
          easing: "ease-out-cubic",
        },
        bgm: {
          ...cut.bgm,
          ...(hasSpokenDialogue && currentDuck === 0
            ? { duckingDb: -6 }
            : currentDuck < 0
              ? { duckingDb: currentDuck }
              : {}),
        },
        dialogues: clampedDialogues,
      };
    }

    if (presetId === "cinematic-webtoon") {
      const targetDuration = 6;
      return {
        ...cut,
        direction: {
          ...cut.direction,
          durationSeconds: clampCutDuration(targetDuration),
          easing: "ease-in-out",
        },
        transitionIn: index > 0 && cut.transitionIn === "cut" ? "fade" : cut.transitionIn,
        bgm: {
          ...cut.bgm,
          crossfadeSeconds: Math.max(2, cut.bgm.crossfadeSeconds),
          ...(hasSpokenDialogue && currentDuck === 0
            ? { duckingDb: -6 }
            : currentDuck < 0
              ? { duckingDb: currentDuck }
              : {}),
        },
      };
    }

    // action-climax
    const targetDuration = 4;
    const clampedDialogues = cut.dialogues.map((d) => ({
      ...d,
      startOffsetSeconds: Math.min(
        Math.max(0, d.startOffsetSeconds),
        targetDuration - 0.4,
      ),
    }));
    const autoCues = buildCutSfxCues({
      dialogues: cut.dialogues.map((d) => d.text),
      moodHint: cut.bgm.sceneMood,
    });
    const nextSfx =
      cut.sfxCues && cut.sfxCues.length > 0
        ? cut.sfxCues
        : autoCues.length > 0
          ? autoCues
          : [{ kind: "impact", atSeconds: 0.06 }];

    return {
      ...cut,
      direction: {
        ...cut.direction,
        durationSeconds: clampCutDuration(targetDuration),
        intensity: Math.max(0.75, cut.direction.intensity),
        easing: "ease-out-back",
      },
      transitionIn: index > 0 && cut.transitionIn === "cut" ? "flash" : cut.transitionIn,
      bgm: {
        ...cut.bgm,
        duckingDb: currentDuck < -9 ? currentDuck : -9,
      },
      dialogues: clampedDialogues,
      sfxCues: nextSfx,
    };
  });

  return {
    ...episode,
    cuts: nextCuts,
  };
}

/** 현재 선택된 컷의 이징·전환·BGM 덕킹 감쇠 설정을 회차 전체 컷에 일괄 동기화한다. */
export function syncSelectedCutStyleAcrossEpisode(
  episode: MotionEpisode,
  sourceCutId: string,
): MotionEpisode {
  const source = episode.cuts.find((c) => c.id === sourceCutId);
  if (!source || episode.cuts.length <= 1) return episode;

  const sourceDuck = clampDuckingDb(source.bgm.duckingDb);
  const sourceEasing = source.direction.easing;

  return {
    ...episode,
    cuts: episode.cuts.map((cut) => {
      if (cut.id === source.id) return cut;
      const { easing: _oldEasing, ...restDir } = cut.direction;
      const { duckingDb: _oldDuck, ...restBgm } = cut.bgm;
      return {
        ...cut,
        direction: {
          ...restDir,
          ...(sourceEasing ? { easing: sourceEasing } : {}),
        },
        transitionIn: source.transitionIn,
        bgm: {
          ...restBgm,
          ...(sourceDuck < 0 ? { duckingDb: sourceDuck } : {}),
        },
      };
    }),
  };
}

/** 회차 전체의 마스터 타임라인 구간·플랫폼 길이 예산·출고 프리플라이트 QA 리포트를 계산한다. */
export function auditEpisodePreflightQa(
  episode: MotionEpisode,
): EpisodePreflightReport {
  if (episode.cuts.length === 0) {
    return {
      totalDurationSeconds: 0,
      budgetStatus: "empty",
      segments: [],
      issues: [],
      autoFixableCount: 0,
      readinessScore: 100,
    };
  }

  const characterIds = new Set(episode.characters.map((c) => c.id));
  const rawSegments: Array<{
    cut: MotionCut;
    cutIndex: number;
    startSeconds: number;
    endSeconds: number;
    durationSeconds: number;
  }> = [];
  let cursor = 0;

  episode.cuts.forEach((cut, cutIndex) => {
    const durationSeconds = clampCutDuration(cut.direction.durationSeconds);
    rawSegments.push({
      cut,
      cutIndex,
      startSeconds: roundMillis(cursor),
      endSeconds: roundMillis(cursor + durationSeconds),
      durationSeconds,
    });
    cursor += durationSeconds;
  });

  const totalDurationSeconds = roundMillis(cursor);
  const segments: EpisodeCutWindowSegment[] = rawSegments.map((seg) => ({
    cutId: seg.cut.id,
    cutIndex: seg.cutIndex,
    startSeconds: seg.startSeconds,
    endSeconds: seg.endSeconds,
    durationSeconds: seg.durationSeconds,
    widthPercent:
      totalDurationSeconds > 0
        ? Math.round((seg.durationSeconds / totalDurationSeconds) * 10000) / 100
        : 0,
    dialogueCount: seg.cut.dialogues.length,
    sfxCount: seg.cut.sfxCues?.length ?? 0,
    duckingDb: clampDuckingDb(seg.cut.bgm.duckingDb),
  }));

  const issues: PreflightQaIssue[] = [];
  rawSegments.forEach(({ cut, cutIndex, durationSeconds }) => {
    if (!cut.imageUrl.trim()) {
      issues.push({
        kind: "missing_cut_image",
        cutIndex,
        cutId: cut.id,
        autoFixable: false,
        messageKo: `컷 ${cutIndex + 1}의 이미지 주소가 비어 있어요.`,
        messageEn: `Cut ${cutIndex + 1} is missing an image URL.`,
      });
    }

    const nonBlankDialogues = cut.dialogues.filter(
      (d) => stripEmotionMarkup(d.text).trim().length > 0,
    );
    if (nonBlankDialogues.length < cut.dialogues.length) {
      issues.push({
        kind: "blank_dialogue",
        cutIndex,
        cutId: cut.id,
        autoFixable: true,
        messageKo: `컷 ${cutIndex + 1}에 비어 있는 대사 줄이 있어요.`,
        messageEn: `Cut ${cutIndex + 1} has an empty dialogue line.`,
      });
    }

    const hasOutOfWindow = nonBlankDialogues.some(
      (d) => Math.max(0, d.startOffsetSeconds) >= durationSeconds,
    );
    if (hasOutOfWindow) {
      issues.push({
        kind: "out_of_window_dialogue",
        cutIndex,
        cutId: cut.id,
        autoFixable: true,
        messageKo: `컷 ${cutIndex + 1}에 컷 길이(${durationSeconds}초)를 벗어나 자막에서 누락되는 대사가 있어요.`,
        messageEn: `Cut ${cutIndex + 1} has dialogue starting at or after cut duration (${durationSeconds}s).`,
      });
    }

    if (nonBlankDialogues.length > 0 && clampDuckingDb(cut.bgm.duckingDb) === 0) {
      issues.push({
        kind: "unducked_dialogue_cut",
        cutIndex,
        cutId: cut.id,
        autoFixable: true,
        messageKo: `컷 ${cutIndex + 1}에 대사가 있지만 BGM 덕킹이 0dB라 음성이 묻힐 수 있어요.`,
        messageEn: `Cut ${cutIndex + 1} has dialogue with 0dB BGM ducking.`,
      });
    }

    if (cut.dialogues.some((d) => !characterIds.has(d.characterId))) {
      issues.push({
        kind: "orphan_character",
        cutIndex,
        cutId: cut.id,
        autoFixable: true,
        messageKo: `컷 ${cutIndex + 1}에 미등록 화자 ID를 참조하는 대사가 있어요.`,
        messageEn: `Cut ${cutIndex + 1} references an unregistered speaker character.`,
      });
    }
  });

  const budgetStatus: ShortFormBudgetStatus =
    totalDurationSeconds <= 60
      ? "all-platforms-ok"
      : totalDurationSeconds <= 90
        ? "shorts-over-60s"
        : "longform-over-90s";

  const autoFixableCount = issues.filter((i) => i.autoFixable).length;
  const penalty = issues.reduce(
    (sum, issue) => sum + (issue.kind === "missing_cut_image" ? 20 : 10),
    0,
  );
  const readinessScore = Math.max(0, 100 - penalty);

  return {
    totalDurationSeconds,
    budgetStatus,
    segments,
    issues,
    autoFixableCount,
    readinessScore,
  };
}

/** 자동 보정 가능한 프리플라이트 이슈(범위 밖 대사 오프셋·미덕킹 대사 컷·빈 대사·미등록 화자)를 일괄 보정한다. */
export function autoFixEpisodePreflightQa(
  episode: MotionEpisode,
  createId: (prefix: string) => string = (prefix) => createMotionId(prefix),
): { readonly episode: MotionEpisode; readonly fixedCount: number } {
  if (episode.cuts.length === 0) {
    return { episode, fixedCount: 0 };
  }

  let fixedCount = 0;
  const nextCharacters: MotionCharacter[] = [...episode.characters];
  const characterIds = new Set(nextCharacters.map((c) => c.id));

  const ensureFallbackCharacterId = (): string => {
    if (nextCharacters.length > 0) return nextCharacters[0]!.id;
    const narrator: MotionCharacter = {
      id: createId("char"),
      nameKo: "내레이터",
      nameEn: "Narrator",
      presetId: "narrator",
    };
    nextCharacters.push(narrator);
    characterIds.add(narrator.id);
    return narrator.id;
  };

  const nextCuts: MotionCut[] = episode.cuts.map((cut) => {
    const duration = clampCutDuration(cut.direction.durationSeconds);
    let cutChanged = false;

    const keptDialogues: DialogueLine[] = [];
    for (const d of cut.dialogues) {
      if (stripEmotionMarkup(d.text).trim().length === 0) {
        fixedCount += 1;
        cutChanged = true;
        continue;
      }

      let nextCharId = d.characterId;
      if (!characterIds.has(nextCharId)) {
        nextCharId = ensureFallbackCharacterId();
        fixedCount += 1;
        cutChanged = true;
      }

      let nextOffset = Math.max(0, d.startOffsetSeconds);
      if (nextOffset >= duration) {
        nextOffset = Math.max(0, roundMillis(duration - 0.5));
        fixedCount += 1;
        cutChanged = true;
      }

      keptDialogues.push(
        nextCharId !== d.characterId || nextOffset !== d.startOffsetSeconds
          ? { ...d, characterId: nextCharId, startOffsetSeconds: nextOffset }
          : d,
      );
    }

    let nextBgm = cut.bgm;
    if (keptDialogues.length > 0 && clampDuckingDb(cut.bgm.duckingDb) === 0) {
      nextBgm = { ...cut.bgm, duckingDb: -6 };
      fixedCount += 1;
      cutChanged = true;
    }

    if (!cutChanged) return cut;
    return {
      ...cut,
      bgm: nextBgm,
      dialogues: keptDialogues,
    };
  });

  if (fixedCount === 0) {
    return { episode, fixedCount: 0 };
  }

  return {
    episode: {
      ...episode,
      characters: nextCharacters,
      cuts: nextCuts,
    },
    fixedCount,
  };
}
