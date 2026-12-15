/**
 * 프로젝트 스토리 바이블 · 세계관 로어북 키워드 자동 문맥 감지 및
 * 무과금 14모드 AI 워크벤치 결과의 비파괴 1클릭 작품 반영·되돌리기(Undo) 브리지.
 */
import type {
  FreeAiZeroBillAssistResponse,
  FreeAiZeroBillModeId,
} from "@/shared/ai/free-ai-zero-bill-cascade";

import {
  upsertStoryCharacterProfile,
  type StudioStoryBibleNarrative,
  type StudioStoryCharacterProfile,
} from "../planning/studio-character-profile";
import type { EpisodePlanWithSynopsis } from "../planning/studio-episode-synopsis";
import {
  ensureStudioProjectPlanning,
  readStudioProjectPlanning,
  saveStudioEpisodePlan,
} from "../planning/studio-planning-store";
import { readStudioWorldLore } from "../planning/studio-world-lore-store";
import { updateStudioProjectStory } from "../project/project-feature-adapters";
import {
  updateStudioProjectFeatureSuite,
} from "../project/project-feature-suite-store";
import { ensureStudioProjectWorkspaceState } from "../project/project-workspace-store";
import type {
  StudioCharacterContinuityState,
  StudioContinuityTransition,
  StudioStoryBible,
  StudioStoryCharacter,
} from "../planning/story-bible";
import type { StudioStoryBeat, StudioStoryBeatKind } from "../planning/storyboard-planner";

import { updateStudioStoryPlan } from "./studio-story-plan-update";

export interface StoryBibleMatchedContextItem {
  readonly id: string;
  readonly kind: "character" | "location" | "lore" | "episode";
  readonly label: string;
  readonly summary: string;
  readonly matchedByKeyword: boolean;
}

export interface ProjectStoryBibleContextSnapshot {
  readonly availableCount: number;
  readonly matchedItems: readonly StoryBibleMatchedContextItem[];
}

export function resolveProjectStoryBibleContext(
  storage: Storage,
  projectId: string | undefined,
  inputText: string,
): ProjectStoryBibleContextSnapshot {
  if (!projectId) {
    return { availableCount: 0, matchedItems: [] };
  }
  const normalizedInput = inputText.toLowerCase();
  const items: StoryBibleMatchedContextItem[] = [];
  let availableCount = 0;

  try {
    const source = ensureStudioProjectWorkspaceState(storage, projectId);
    const { bible, narrative } = source.story;
    availableCount += bible.characters.length + bible.locations.length;

    for (const ch of bible.characters) {
      const profile = narrative.profiles.find((p) => p.characterId === ch.id);
      const keywords = [ch.name, ...ch.aliases].map((k) => k.trim()).filter(Boolean);
      const hit = keywords.some((kw) => kw.length >= 1 && normalizedInput.includes(kw.toLowerCase()));
      const summaryParts = [
        profile?.personality.trim(),
        profile?.speechStyle.trim() ? `말투: ${profile.speechStyle.trim()}` : "",
        profile?.motivation.trim() ? `목표: ${profile.motivation.trim()}` : "",
      ].filter(Boolean);

      if (hit || items.filter((i) => i.kind === "character").length < 2) {
        items.push({
          id: `ctx-char-${ch.id}`,
          kind: "character",
          label: ch.name,
          summary: summaryParts.join(" / ") || "등록 등장인물",
          matchedByKeyword: hit,
        });
      }
    }

    for (const loc of bible.locations) {
      const hit = loc.name.trim().length > 0 && normalizedInput.includes(loc.name.trim().toLowerCase());
      if (hit) {
        items.push({
          id: `ctx-loc-${loc.id}`,
          kind: "location",
          label: loc.name,
          summary: "주요 무대 공간",
          matchedByKeyword: true,
        });
      }
    }
  } catch {
    // 로컬 스토리지 접근 제한 시 안전 폴백
  }

  try {
    const lore = readStudioWorldLore(storage, projectId);
    if (lore) {
      availableCount += lore.entries.length;
      for (const entry of lore.entries) {
        if (entry.status === "deprecated" || entry.status === "quarantined") continue;
        const keywords = [entry.name, ...entry.aliases].map((k) => k.trim()).filter(Boolean);
        const hit = keywords.some((kw) => kw.length >= 2 && normalizedInput.includes(kw.toLowerCase()));
        if (hit) {
          items.push({
            id: `ctx-lore-${entry.id}`,
            kind: "lore",
            label: entry.name,
            summary: entry.summary.trim().slice(0, 100) || "세계관 설정",
            matchedByKeyword: true,
          });
        }
      }
    }
  } catch {
    // ignore
  }

  try {
    const planning = readStudioProjectPlanning(storage, projectId);
    const firstPlan = planning?.plans[0];
    if (firstPlan && (firstPlan.logline.trim() || firstPlan.coreConflict?.trim())) {
      availableCount += 1;
      items.push({
        id: `ctx-ep-${firstPlan.episodeId}`,
        kind: "episode",
        label: `${firstPlan.episodeNumber}화 기획`,
        summary: [firstPlan.logline.trim(), firstPlan.coreConflict?.trim()].filter(Boolean).join(" · ").slice(0, 110),
        matchedByKeyword: false,
      });
    }
  } catch {
    // ignore
  }

  const sorted = [...items].sort((a, b) => Number(b.matchedByKeyword) - Number(a.matchedByKeyword)).slice(0, 5);
  return { availableCount, matchedItems: sorted };
}

export function composePromptWithStoryBible(
  rawInput: string,
  contextItems: readonly StoryBibleMatchedContextItem[],
  maxLength = 6_000,
): string {
  if (contextItems.length === 0) return rawInput;
  const contextBlock = [
    "[작품 설정집 문맥]",
    ...contextItems.map((item) => `- ${item.label}: ${item.summary}`),
  ].join("\n");
  const combined = `${rawInput.trim()}\n\n${contextBlock}`;
  return combined.slice(0, maxLength);
}

export type WorkbenchProjectApplyUndoToken =
  | {
      readonly kind: "story-beats";
      readonly projectId: string;
      readonly addedBeatIds: readonly string[];
      readonly summaryKo: string;
    }
  | {
      readonly kind: "character-profile";
      readonly projectId: string;
      readonly previousBible: StudioStoryBible;
      readonly previousStates: readonly StudioCharacterContinuityState[];
      readonly previousTransitions: readonly StudioContinuityTransition[];
      readonly previousNarrative: StudioStoryBibleNarrative;
      readonly summaryKo: string;
    }
  | {
      readonly kind: "episode-memo";
      readonly projectId: string;
      readonly previousPlan: EpisodePlanWithSynopsis;
      readonly summaryKo: string;
    };

function inferBeatKindFromBullet(line: string, index: number): StudioStoryBeatKind {
  if (/오프닝|도입|전경|setup/iu.test(line)) return "setup";
  if (/반전|폭로|클리프행어|공개|reveal/iu.test(line)) return "reveal";
  if (/액션|돌진|충돌|추격|action/iu.test(line)) return "action";
  if (/리액션|표정|침묵|reaction/iu.test(line)) return "reaction";
  if (/전환|여백|다음|transition/iu.test(line)) return "transition";
  return index % 2 === 0 ? "setup" : "dialogue";
}

function buildBeatsFromFreeAiResult(result: FreeAiZeroBillAssistResponse): readonly StudioStoryBeat[] {
  const lines = result.bulletsKo.filter((line) => line.trim().length > 0).slice(0, 8);
  return lines.map((line, index) => {
    const dialogueMatch = /[“"]([^”"]+)[”"]/u.exec(line);
    return {
      id: `free-ai-beat-${index + 1}`,
      sceneId: `free-ai-scene-${Math.floor(index / 3) + 1}`,
      order: index,
      kind: inferBeatKindFromBullet(line, index),
      summary: line.slice(0, 220),
      dialogue: dialogueMatch?.[1]?.slice(0, 140) ?? "",
      characterIds: [],
      locationId: null,
    };
  });
}

export function canApplyFreeAiModeToProject(mode: FreeAiZeroBillModeId): boolean {
  return (
    mode === "script-to-cuts"
    || mode === "character-bible-forge"
    || mode === "idea-remix"
    || mode === "thumbnail-hook-optimizer"
    || mode === "scroll-pacing-auditor"
    || mode === "dialogue-polish"
    || mode === "continuity-plot-audit"
  );
}

export function applyWorkbenchResultToProject(options: {
  readonly storage: Storage;
  readonly projectId: string;
  readonly inputText: string;
  readonly result: FreeAiZeroBillAssistResponse;
  readonly eventTarget?: Window;
}): WorkbenchProjectApplyUndoToken | null {
  const { storage, projectId, inputText, result, eventTarget } = options;

  if (result.mode === "script-to-cuts") {
    const beats = buildBeatsFromFreeAiResult(result);
    if (beats.length === 0) return null;
    const stamp = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    let addedIds: string[] = [];
    updateStudioProjectFeatureSuite(
      storage,
      projectId,
      (current) => {
        const nextBeats = updateStudioStoryPlan(current.storyBeats, beats, "append", stamp);
        addedIds = nextBeats.slice(current.storyBeats.length).map((b) => b.id);
        return { ...current, storyBeats: nextBeats };
      },
      eventTarget,
    );
    if (addedIds.length === 0) return null;
    return {
      kind: "story-beats",
      projectId,
      addedBeatIds: addedIds,
      summaryKo: `기획 컷 비트 목록 뒤에 ${addedIds.length}컷을 사본으로 추가했어요.`,
    };
  }

  if (result.mode === "character-bible-forge") {
    const source = ensureStudioProjectWorkspaceState(storage, projectId);
    const previousBible = source.story.bible;
    const previousStates = source.story.states;
    const previousTransitions = source.story.transitions;
    const previousNarrative = source.story.narrative;

    const firstToken = inputText
      .trim()
      .split(/[,.\n·—:-]/u)[0]
      ?.trim()
      .slice(0, 24);
    const charName = firstToken && firstToken.length >= 2 ? firstToken : `신규 인물 ${previousBible.characters.length + 1}`;
    const charId = `char-ai-${Date.now().toString(36)}`;

    const newCharacter: StudioStoryCharacter = {
      id: charId,
      name: charName,
      aliases: [],
      defaultCostumeId: null,
      defaultAppearanceId: null,
    };
    const nextBible: StudioStoryBible = {
      ...previousBible,
      characters: [...previousBible.characters, newCharacter],
    };
    const nextProfile: StudioStoryCharacterProfile = {
      characterId: charId,
      personality: result.bulletsKo[0] ?? result.headlineKo,
      speechStyle: result.bulletsKo[1] ?? "",
      background: result.bulletsKo[2] ?? "",
      motivation: result.bulletsKo[3] ?? result.headlineKo,
      signatureLines: result.bulletsKo.slice(4, 6),
      appearanceNotes: "",
    };
    const nextNarrative = upsertStoryCharacterProfile(previousNarrative, nextProfile);
    updateStudioProjectStory(
      storage,
      projectId,
      {
        bible: nextBible,
        states: previousStates,
        transitions: previousTransitions,
        narrative: nextNarrative,
      },
      { target: eventTarget },
    );
    return {
      kind: "character-profile",
      projectId,
      previousBible,
      previousStates,
      previousTransitions,
      previousNarrative,
      summaryKo: `캐릭터 시트에 ‘${charName}’ 프로필 초안을 사본으로 추가했어요.`,
    };
  }

  const planning = ensureStudioProjectPlanning(storage, projectId);
  const targetPlan = planning.plans[0];
  if (!targetPlan) return null;
  const memoNote = `[${result.headlineKo}]\n${result.bulletsKo.slice(0, 4).map((b) => `• ${b}`).join("\n")}`;
  const mergedMemo = targetPlan.readerReactionMemo?.trim()
    ? `${targetPlan.readerReactionMemo.trim()}\n\n${memoNote}`.slice(0, 2_000)
    : memoNote.slice(0, 2_000);
  saveStudioEpisodePlan(
    storage,
    projectId,
    { ...targetPlan, readerReactionMemo: mergedMemo },
    eventTarget,
  );
  return {
    kind: "episode-memo",
    projectId,
    previousPlan: targetPlan,
    summaryKo: `${targetPlan.episodeNumber}화 기획 노트에 AI 제안 요약을 덧붙였어요.`,
  };
}

export function undoWorkbenchProjectApply(
  storage: Storage,
  token: WorkbenchProjectApplyUndoToken,
  eventTarget?: Window,
): string {
  if (token.kind === "story-beats") {
    const removeSet = new Set(token.addedBeatIds);
    const updated = updateStudioProjectFeatureSuite(
      storage,
      token.projectId,
      (current) => ({
        ...current,
        storyBeats: current.storyBeats
          .filter((beat) => !removeSet.has(beat.id))
          .map((beat, order) => ({ ...beat, order })),
      }),
      eventTarget,
    );
    return `방금 추가한 컷을 되돌렸어요 (현재 ${updated.storyBeats.length}컷 유지).`;
  }

  if (token.kind === "character-profile") {
    updateStudioProjectStory(
      storage,
      token.projectId,
      {
        bible: token.previousBible,
        states: token.previousStates,
        transitions: token.previousTransitions,
        narrative: token.previousNarrative,
      },
      { target: eventTarget },
    );
    return "방금 추가한 캐릭터 시트 초안을 원래 상태로 되돌렸어요.";
  }

  saveStudioEpisodePlan(storage, token.projectId, token.previousPlan, eventTarget);
  return `${token.previousPlan.episodeNumber}화 기획 노트를 반영 이전 상태로 되돌렸어요.`;
}
