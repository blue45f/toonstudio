/**
 * 단일 호흡(`<= 4.5초`) 대사 구간 오디오 명료도 감사 및 자동 보정 엔진.
 *
 * - 오프라인 MP4/WebM/WAV 바운스(`synthesizeMotionEpisodeAudio`) 시 대사가 있는 컷의
 *   BGM 덕킹이 얕거나(`> -6dB`), 효과음(`sfxCues`) 타격 시점이 대사 시작점과 `0.35초` 이내로 겹쳐
 *   성우 더빙과 번인 자막 호흡이 배경음·효과음에 묻히는 청각 사각지대를 탐지한다.
 * - `autoFixEpisodeDialogueAudioClarity`: 대사 컷 BGM 덕킹을 `-10dB`로 확보(더 깊은 감쇠는 보존)하고,
 *   충돌 효과음을 대사 `0.4초` 선행 리드인 또는 단일 호흡 발화 종료 직후로 결정론적 스태거링한다.
 */

import { stripEmotionMarkup } from "@/shared/voice/voice-emotion-markup";

import { clampDuckingDb } from "./motion-webtoon-ducking-envelope";
import {
  clampCutDuration,
  type MotionCut,
  type MotionEpisode,
  type MotionSfxCue,
} from "./motion-webtoon-model";
import { estimateSingleBreathSpeechSeconds } from "./scenario-node-to-motion-bridge";

export const RECOMMENDED_DIALOGUE_DUCKING_DB = -10;
export const MIN_ACCEPTABLE_DIALOGUE_DUCKING_DB = -6;
export const SFX_DIALOGUE_ONSET_GUARD_SECONDS = 0.35;

export type DialogueAudioClarityIssueCode =
  | "weak-dialogue-ducking"
  | "sfx-dialogue-onset-collision";

export interface DialogueAudioClarityIssue {
  readonly code: DialogueAudioClarityIssueCode;
  readonly cutIndex: number;
  readonly cutId: string;
  readonly titleKo: string;
  readonly titleEn: string;
  readonly detailKo: string;
  readonly detailEn: string;
}

export interface EpisodeDialogueAudioClarityReport {
  readonly spokenCutCount: number;
  readonly weakDuckingCutIndices: readonly number[];
  readonly sfxCollisionCutIndices: readonly number[];
  readonly clarityScore: number;
  readonly readyForAudioBounce: boolean;
  readonly issues: readonly DialogueAudioClarityIssue[];
}

interface SpokenDialogueWindow {
  readonly startSeconds: number;
  readonly endSeconds: number;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function extractSpokenWindows(cut: MotionCut): readonly SpokenDialogueWindow[] {
  const duration = clampCutDuration(cut.direction.durationSeconds);
  const windows: SpokenDialogueWindow[] = [];
  for (const dlg of cut.dialogues) {
    const clean = stripEmotionMarkup(dlg.text).trim();
    if (!clean) continue;
    const start = Math.max(0, Math.min(duration - 0.2, dlg.startOffsetSeconds));
    const speechSec = estimateSingleBreathSpeechSeconds(clean);
    const end = Math.min(duration, round2(start + speechSec));
    windows.push({ startSeconds: round2(start), endSeconds: end });
  }
  return windows.sort((a, b) => a.startSeconds - b.startSeconds);
}

function hasOnsetCollision(
  sfxAtSeconds: number,
  windows: readonly SpokenDialogueWindow[],
): SpokenDialogueWindow | null {
  for (const win of windows) {
    if (
      Math.abs(sfxAtSeconds - win.startSeconds) <
      SFX_DIALOGUE_ONSET_GUARD_SECONDS
    ) {
      return win;
    }
  }
  return null;
}

/** 회차 전체 대사 컷의 BGM 덕킹 깊이 및 효과음 시작점 중첩 여부를 감사한다. */
export function auditEpisodeDialogueAudioClarity(
  episode: MotionEpisode,
): EpisodeDialogueAudioClarityReport {
  let spokenCutCount = 0;
  const weakDuckingCutIndices: number[] = [];
  const sfxCollisionCutIndices: number[] = [];
  const issues: DialogueAudioClarityIssue[] = [];

  episode.cuts.forEach((cut, cutIndex) => {
    const windows = extractSpokenWindows(cut);
    if (windows.length === 0) return;
    spokenCutCount += 1;

    const currentDuck = clampDuckingDb(cut.bgm.duckingDb);
    if (currentDuck > MIN_ACCEPTABLE_DIALOGUE_DUCKING_DB) {
      weakDuckingCutIndices.push(cutIndex);
      issues.push({
        code: "weak-dialogue-ducking",
        cutIndex,
        cutId: cut.id,
        titleKo: `컷 ${cutIndex + 1} 대사 구간 BGM 덕킹 미흡 (${currentDuck}dB)`,
        titleEn: `Cut ${cutIndex + 1} shallow BGM ducking (${currentDuck}dB)`,
        detailKo: `단일 호흡 대사가 배경음에 묻히지 않도록 최소 ${MIN_ACCEPTABLE_DIALOGUE_DUCKING_DB}dB 이하(권장 ${RECOMMENDED_DIALOGUE_DUCKING_DB}dB) 감쇠가 필요해요.`,
        detailEn: `Attenuate BGM to at most ${MIN_ACCEPTABLE_DIALOGUE_DUCKING_DB}dB (recommended ${RECOMMENDED_DIALOGUE_DUCKING_DB}dB) so dialogue stays clear.`,
      });
    }

    const collidingSfx = (cut.sfxCues ?? []).filter(
      (cue) => hasOnsetCollision(cue.atSeconds, windows) !== null,
    );
    if (collidingSfx.length > 0) {
      sfxCollisionCutIndices.push(cutIndex);
      const sfxSummary = collidingSfx
        .map((s) => `${s.kind}@${s.atSeconds.toFixed(2)}s`)
        .join(", ");
      issues.push({
        code: "sfx-dialogue-onset-collision",
        cutIndex,
        cutId: cut.id,
        titleKo: `컷 ${cutIndex + 1} 대사 시작점 효과음 중첩 (${collidingSfx.length}개)`,
        titleEn: `Cut ${cutIndex + 1} SFX overlaps dialogue onset (${collidingSfx.length})`,
        detailKo: `효과음(${sfxSummary})이 대사 첫 음절 0.35초 이내와 겹쳐 발화 명료도를 떨어뜨려요.`,
        detailEn: `SFX (${sfxSummary}) triggers within 0.35s of dialogue start and masks speech clarity.`,
      });
    }
  });

  const penalty =
    weakDuckingCutIndices.length * 12 + sfxCollisionCutIndices.length * 14;

  return {
    spokenCutCount,
    weakDuckingCutIndices,
    sfxCollisionCutIndices,
    clarityScore: Math.max(35, 100 - penalty),
    readyForAudioBounce: issues.length === 0,
    issues,
  };
}

function staggerCollidingSfxCue(
  cue: MotionSfxCue,
  windows: readonly SpokenDialogueWindow[],
  cutDuration: number,
): { readonly cue: MotionSfxCue; readonly changed: boolean } {
  const hit = hasOnsetCollision(cue.atSeconds, windows);
  if (!hit) return { cue, changed: false };

  // 대사 시작 전 0.45초 이상 여유가 있으면 0.4초 선행 리드인으로 배치
  if (hit.startSeconds >= 0.45) {
    const leadAt = round2(Math.max(0.04, hit.startSeconds - 0.4));
    if (hasOnsetCollision(leadAt, windows) === null) {
      return { cue: { ...cue, atSeconds: leadAt }, changed: true };
    }
  }

  // 여유가 없으면 해당 호흡 발화 종료 직후(+0.12초) 또는 컷 말미 안전 시점으로 이동
  const postAt = round2(
    Math.min(Math.max(0.05, cutDuration - 0.12), hit.endSeconds + 0.12),
  );
  if (Math.abs(postAt - cue.atSeconds) >= 0.05) {
    return { cue: { ...cue, atSeconds: postAt }, changed: true };
  }

  const fallbackAt = round2(Math.max(0.04, cutDuration - 0.18));
  return {
    cue: { ...cue, atSeconds: fallbackAt },
    changed: Math.abs(fallbackAt - cue.atSeconds) >= 0.01,
  };
}

/** 대사 컷 BGM 자동 덕킹(`-10dB`) 및 충돌 효과음 스태거링을 비파괴 일괄 적용한다. */
export function autoFixEpisodeDialogueAudioClarity(
  episode: MotionEpisode,
): {
  readonly episode: MotionEpisode;
  readonly fixedCutCount: number;
  readonly duckedCutCount: number;
  readonly staggeredSfxCount: number;
} {
  let fixedCutCount = 0;
  let duckedCutCount = 0;
  let staggeredSfxCount = 0;

  const nextCuts: MotionCut[] = episode.cuts.map((cut) => {
    const windows = extractSpokenWindows(cut);
    if (windows.length === 0) return cut;

    const duration = clampCutDuration(cut.direction.durationSeconds);
    const currentDuck = clampDuckingDb(cut.bgm.duckingDb);
    let cutChanged = false;
    let nextBgm = cut.bgm;

    if (currentDuck > MIN_ACCEPTABLE_DIALOGUE_DUCKING_DB) {
      nextBgm = { ...cut.bgm, duckingDb: RECOMMENDED_DIALOGUE_DUCKING_DB };
      duckedCutCount += 1;
      cutChanged = true;
    }

    let nextSfxCues = cut.sfxCues;
    if (cut.sfxCues && cut.sfxCues.length > 0) {
      let sfxChangedInCut = false;
      const updated = cut.sfxCues.map((cue) => {
        const res = staggerCollidingSfxCue(cue, windows, duration);
        if (res.changed) {
          staggeredSfxCount += 1;
          sfxChangedInCut = true;
        }
        return res.cue;
      });
      if (sfxChangedInCut) {
        nextSfxCues = updated;
        cutChanged = true;
      }
    }

    if (!cutChanged) return cut;
    fixedCutCount += 1;
    return {
      ...cut,
      bgm: nextBgm,
      ...(nextSfxCues ? { sfxCues: nextSfxCues } : {}),
    };
  });

  if (fixedCutCount === 0) {
    return {
      episode,
      fixedCutCount: 0,
      duckedCutCount: 0,
      staggeredSfxCount: 0,
    };
  }

  return {
    episode: {
      ...episode,
      cuts: nextCuts,
    },
    fixedCutCount,
    duckedCutCount,
    staggeredSfxCount,
  };
}
