/**
 * fresh-ideas-planning-apply-bridge.ts
 *
 * 프로젝트 스토리 기획실(`StudioProjectStoryPlanning.tsx`)에서 Fresh Ideas v3.5의
 * 스토리 컷 시드(`FreshIdeasStorySeedPayload`) 및 3컷 스토리보드 패킷(`FreshIdeasThreeCutStoryboardPacket`)을
 * 원본 손실 없이 회차 기획(EpisodePlanWithSynopsis), 컷 비트(storyBeats),
 * 스토리 리빙 스펙 AI 제안 Diff 게이트(enqueuePendingAiProposal), 코믹 에디터 핸드오프로 연결하고
 * 1클릭 되돌리기(Undo)를 보장하는 브리지.
 */

import {
  createStudioAiProjectHandoff,
  writeStudioAiProjectHandoff,
} from "../ai/studio-ai-project-handoff";
import type { EpisodeTelemetrySourceInput } from "../fresh-ideas/fresh-ideas-episode-telemetry-adapter";
import type { FreshIdeasStorySeedPayload } from "../fresh-ideas/fresh-ideas-story-seed-bridge";
import type { FreshIdeasThreeCutStoryboardPacket } from "../fresh-ideas/fresh-ideas-storyboard-seed-packet";
import { updateStudioProjectFeatureSuite } from "../studio-project-feature-suite-store";
import type { StudioStoryBeat, StudioStoryBeatKind } from "../studio-storyboard-planner";
import { updateStudioStoryPlan } from "../studio-shell/studio-story-plan-update";

import type { EpisodePlanWithSynopsis } from "./studio-episode-synopsis";
import {
  readStudioProjectPlanning,
  saveStudioEpisodePlan,
  type StudioProjectPlanningState,
} from "./studio-planning-store";
import { enqueuePendingAiProposal } from "./studio-story-living-spec-store";
import type { PersistedStoryLivingSpecRecord } from "./StudioStoryLivingSpecWorkbench";

const LIVING_SPEC_UPDATED_EVENT = "toonstudio:story-living-spec-updated";

function storyLivingSpecStorageKey(projectId: string): string {
  return `toonstudio:story-living-spec:v1:${encodeURIComponent(projectId.trim())}`;
}

export interface FreshIdeasPlanningUndoToken {
  readonly projectId: string;
  readonly previousPlan: EpisodePlanWithSynopsis | null;
  readonly addedBeatIds: readonly string[];
  readonly livingSpecKey: string;
  readonly previousLivingSpecRaw: string | null;
  readonly summaryKo: string;
}

export function buildPlanningEpisodeTelemetrySource(
  activePlan: EpisodePlanWithSynopsis | undefined,
  fallbackTitleKo: string,
): EpisodeTelemetrySourceInput {
  if (!activePlan) {
    return { episodeTitleKo: fallbackTitleKo, pages: [] };
  }
  const title = `${activePlan.episodeNumber}화 · ${activePlan.title.trim() || "회차 기획"}`;
  if (activePlan.turningPoints.length === 0 && !activePlan.synopsis?.trim()) {
    return {
      episodeTitleKo: title,
      episodeNumber: activePlan.episodeNumber,
      pages: [],
    };
  }
  const points =
    activePlan.turningPoints.length > 0
      ? activePlan.turningPoints
      : [activePlan.synopsis?.trim() || activePlan.logline.trim()].filter(Boolean);
  return {
    episodeTitleKo: title,
    episodeNumber: activePlan.episodeNumber,
    cuts: points.map((point, idx) => ({
      id: `plan-cut-${activePlan.episodeNumber}-${idx + 1}`,
      dialogueTexts: point.trim() ? [point.trim()] : [],
      hasBg3d: idx === 0,
      isSilentAction: point.trim().length === 0,
    })),
  };
}

function mapBeatKind(labelKo: string, index: number): StudioStoryBeatKind {
  if (/도입|오프닝|설정/u.test(labelKo)) return "setup";
  if (/반전|결론|결단|훅|예고/u.test(labelKo)) return "reveal";
  if (/실행|액션/u.test(labelKo)) return "action";
  if (/감정|마찰|공감/u.test(labelKo)) return "reaction";
  return index === 0 ? "setup" : "dialogue";
}

function enqueueLivingSpecProposalIfPresent(
  storage: Storage,
  projectId: string,
  payload: FreshIdeasStorySeedPayload,
  eventTarget?: Window,
): { readonly key: string; readonly previousRaw: string | null; readonly enqueued: boolean } {
  const key = storyLivingSpecStorageKey(projectId);
  const previousRaw = storage.getItem(key);
  if (!previousRaw) {
    return { key, previousRaw: null, enqueued: false };
  }
  try {
    const parsed = JSON.parse(previousRaw) as Partial<PersistedStoryLivingSpecRecord> | null;
    if (!parsed?.state || parsed.projectId !== projectId) {
      return { key, previousRaw, enqueued: false };
    }
    const now = new Date().toISOString();
    const nextState = enqueuePendingAiProposal(parsed.state, {
      ...payload.livingSpecSeed.proposalInput,
      createdAt: now,
    });
    const nextRecord: PersistedStoryLivingSpecRecord = {
      schemaVersion: 1,
      projectId,
      state: nextState,
      cutApprovals: parsed.cutApprovals ?? {},
      updatedAt: now,
    };
    storage.setItem(key, JSON.stringify(nextRecord));
    eventTarget?.dispatchEvent(new CustomEvent(LIVING_SPEC_UPDATED_EVENT, { detail: nextRecord }));
    return { key, previousRaw, enqueued: true };
  } catch {
    return { key, previousRaw, enqueued: false };
  }
}

export function applyFreshIdeasSeedToProjectPlanning(options: {
  readonly storage: Storage;
  readonly projectId: string;
  readonly episodeId?: string;
  readonly payload: FreshIdeasStorySeedPayload;
  readonly eventTarget?: Window;
}): {
  readonly nextPlanning: StudioProjectPlanningState | null;
  readonly undoToken: FreshIdeasPlanningUndoToken;
} {
  const { storage, projectId, episodeId, payload, eventTarget } = options;
  const currentPlanning = readStudioProjectPlanning(storage, projectId);
  const targetPlan =
    currentPlanning?.plans.find((p) => p.episodeId === episodeId) ??
    currentPlanning?.plans[0] ??
    null;

  let nextPlanning: StudioProjectPlanningState | null = currentPlanning;
  if (targetPlan) {
    const patch = payload.livingSpecSeed.episodePlanPatch;
    const mergedTurningPoints = Array.from(
      new Set([...targetPlan.turningPoints, ...patch.turningPoints]),
    ).slice(0, 12);
    const updatedPlan: EpisodePlanWithSynopsis = {
      ...targetPlan,
      goal: targetPlan.goal?.trim()
        ? `${targetPlan.goal.trim()} / [리믹스 시드] ${patch.goal}`.slice(0, 500)
        : patch.goal,
      coreConflict: targetPlan.coreConflict?.trim()
        ? `${targetPlan.coreConflict.trim()} / ${patch.coreConflict}`.slice(0, 500)
        : patch.coreConflict,
      logline: targetPlan.logline.trim() || patch.logline,
      turningPoints: mergedTurningPoints,
    };
    nextPlanning = saveStudioEpisodePlan(storage, projectId, updatedPlan, eventTarget);
  }

  const beatsToAppend: readonly StudioStoryBeat[] = payload.cutSeed.cuts.map((cut, idx) => ({
    id: `fi-seed-${idx + 1}`,
    sceneId: `scene:fi-${payload.lensId}`,
    order: idx,
    kind: mapBeatKind(cut.beatLabelKo, idx),
    summary: `[${cut.beatLabelKo} · ${cut.directionNoteKo}] ${cut.actionLineKo}`,
    dialogue: cut.dialogueLineKo,
    characterIds: [],
    locationId: null,
  }));

  let addedBeatIds: string[] = [];
  const stamp = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  updateStudioProjectFeatureSuite(
    storage,
    projectId,
    (current) => {
      const nextBeats = updateStudioStoryPlan(current.storyBeats, beatsToAppend, "append", stamp);
      addedBeatIds = nextBeats.slice(current.storyBeats.length).map((b) => b.id);
      return { ...current, storyBeats: nextBeats };
    },
    eventTarget,
  );

  const livingSpecResult = enqueueLivingSpecProposalIfPresent(
    storage,
    projectId,
    payload,
    eventTarget,
  );

  return {
    nextPlanning,
    undoToken: {
      projectId,
      previousPlan: targetPlan,
      addedBeatIds,
      livingSpecKey: livingSpecResult.key,
      previousLivingSpecRaw: livingSpecResult.previousRaw,
      summaryKo: `회차 기획 보강 및 기획 컷 목록에 ${addedBeatIds.length}컷을 사본으로 반영했어요${livingSpecResult.enqueued ? " (리빙 스펙 제안 큐 등록 완료)" : ""}.`,
    },
  };
}

export function applyThreeCutPacketToProjectBeats(options: {
  readonly storage: Storage;
  readonly projectId: string;
  readonly packet: FreshIdeasThreeCutStoryboardPacket;
  readonly eventTarget?: Window;
}): FreshIdeasPlanningUndoToken {
  const { storage, projectId, packet, eventTarget } = options;
  const beatsToAppend: readonly StudioStoryBeat[] = packet.cuts.map((cut, idx) => ({
    id: `fi-sb3-${cut.cutNumber}`,
    sceneId: `scene:${packet.packetId}`,
    order: idx,
    kind: mapBeatKind(cut.beatRoleKo, idx),
    summary: `[${cut.cameraShotCode}] ${cut.compositionKo} · 조명: ${cut.lightingHintKo}`,
    dialogue: cut.dialogueDraftKo,
    characterIds: [],
    locationId: null,
  }));

  let addedBeatIds: string[] = [];
  const stamp = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  updateStudioProjectFeatureSuite(
    storage,
    projectId,
    (current) => {
      const nextBeats = updateStudioStoryPlan(current.storyBeats, beatsToAppend, "append", stamp);
      addedBeatIds = nextBeats.slice(current.storyBeats.length).map((b) => b.id);
      return { ...current, storyBeats: nextBeats };
    },
    eventTarget,
  );

  return {
    projectId,
    previousPlan: null,
    addedBeatIds,
    livingSpecKey: storyLivingSpecStorageKey(projectId),
    previousLivingSpecRaw: null,
    summaryKo: `${packet.cuts.length}컷 콘티 초안 패킷(${packet.lensIndexTag} · ${packet.v3LensAngleKo})을 기획 컷 목록에 사본으로 추가했어요.`,
  };
}

export function undoFreshIdeasPlanningApply(
  storage: Storage,
  token: FreshIdeasPlanningUndoToken,
  eventTarget?: Window,
): StudioProjectPlanningState | null {
  let nextPlanning = readStudioProjectPlanning(storage, token.projectId);
  if (token.previousPlan) {
    nextPlanning = saveStudioEpisodePlan(storage, token.projectId, token.previousPlan, eventTarget);
  }
  if (token.addedBeatIds.length > 0) {
    const removeSet = new Set(token.addedBeatIds);
    updateStudioProjectFeatureSuite(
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
  }
  if (token.previousLivingSpecRaw !== null) {
    storage.setItem(token.livingSpecKey, token.previousLivingSpecRaw);
  }
  return nextPlanning;
}

export function freshIdeasEditorHandoffHref(projectId: string): string {
  return `/studio/work/${encodeURIComponent(projectId)}/comic`;
}

export function handoffFreshIdeasScriptToEditor(
  sessionStorage: Storage,
  projectId: string,
  scriptText: string,
): string {
  const handoff = createStudioAiProjectHandoff({
    projectId,
    tool: "composition",
    prompt: scriptText.slice(0, 6_000),
    source: "story",
  });
  writeStudioAiProjectHandoff(sessionStorage, handoff);
  return freshIdeasEditorHandoffHref(projectId);
}
