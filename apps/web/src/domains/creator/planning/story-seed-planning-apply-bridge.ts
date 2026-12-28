/**
 * story-seed-planning-apply-bridge.ts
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
import type { EpisodeTelemetrySourceInput } from "../editorial-remix/pacing/episode-cut-telemetry";
import type { SerializedArcBiblePack } from "../editorial-remix/pacing/season-arc-bible";
import type { FreshIdeasStorySeedPayload } from "../editorial-remix/storyboard/story-seed-bridge";
import type { FreshIdeasThreeCutStoryboardPacket } from "../editorial-remix/storyboard/cut-seed-packet";
import { buildStoryPlanningEpisodeTelemetrySource } from "../editorial-remix/pacing/host-episode-telemetry";
import { stagePendingStudioScriptSeed } from "../lettering/studio-pending-script-seed";
import { parseWebtoonScript } from "../lettering/studio-script-to-panels-seed";
import { updateStudioProjectFeatureSuite } from "../project/project-feature-suite-store";
import type { StudioStoryBeat, StudioStoryBeatKind } from "./storyboard-planner";
import { updateStudioStoryPlan } from "../studio-shell/studio-story-plan-update";

import type { EpisodePlanWithSynopsis } from "./studio-episode-synopsis";
import {
  ensureStudioProjectPlanning,
  readStudioProjectPlanning,
  saveStudioEpisodePlan,
  writeStudioProjectPlanning,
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
  readonly appliedPlan?: EpisodePlanWithSynopsis;
  readonly arcChanges?: {
    readonly plans: readonly {
      readonly before: EpisodePlanWithSynopsis | null;
      readonly after: EpisodePlanWithSynopsis;
    }[];
    readonly seasonBefore: StudioProjectPlanningState["season"];
    readonly seasonAfter: StudioProjectPlanningState["season"];
  };
  readonly addedBeatIds: readonly string[];
  readonly livingSpecKey: string;
  readonly previousLivingSpecRaw: string | null;
  readonly summaryKo: string;
}

export function buildPlanningEpisodeTelemetrySource(
  activePlan: EpisodePlanWithSynopsis | undefined,
  fallbackTitleKo: string,
  worldLoreCount = 0,
): EpisodeTelemetrySourceInput {
  return (
    buildStoryPlanningEpisodeTelemetrySource({
      plan: activePlan,
      worldLoreCount,
    }) ?? { episodeTitleKo: fallbackTitleKo, pages: [] }
  );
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
    nextPlanning = saveStudioEpisodePlan(storage, projectId, updatedPlan, eventTarget, currentPlanning ?? undefined);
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
      appliedPlan: nextPlanning?.plans.find(plan => plan.episodeId === targetPlan?.episodeId),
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
  readonly episodeId?: string;
  readonly packet: FreshIdeasThreeCutStoryboardPacket;
  readonly eventTarget?: Window;
}): FreshIdeasPlanningUndoToken {
  const { storage, projectId, episodeId, packet, eventTarget } = options;
  const currentPlanning = readStudioProjectPlanning(storage, projectId);
  const targetPlan =
    currentPlanning?.plans.find((plan) => plan.episodeId === episodeId) ??
    currentPlanning?.plans[0] ??
    null;

  let nextPlanning = currentPlanning;
  const previousPlan: EpisodePlanWithSynopsis | null = targetPlan
    ? { ...targetPlan, turningPoints: [...targetPlan.turningPoints] }
    : null;

  if (targetPlan) {
    const cutTurningPoints = packet.cuts.map(
      (cut) => `${cut.cutNumber}컷(${cut.cameraShotCode}·${cut.beatRoleKo}): ${cut.dialogueDraftKo}`,
    );
    const nextSynopsis = targetPlan.synopsis?.trim()
      ? `${targetPlan.synopsis.trim()}\n\n${packet.scriptText}`
      : packet.scriptText;
    nextPlanning = saveStudioEpisodePlan(
      storage,
      projectId,
      {
        ...targetPlan,
        turningPoints: [...targetPlan.turningPoints, ...cutTurningPoints].slice(0, 8),
        synopsis: nextSynopsis,
      },
      eventTarget,
      currentPlanning ?? undefined,
    );
  }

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
    previousPlan,
    appliedPlan: nextPlanning?.plans.find(plan => plan.episodeId === targetPlan?.episodeId),
    addedBeatIds,
    livingSpecKey: storyLivingSpecStorageKey(projectId),
    previousLivingSpecRaw: null,
    summaryKo: `${packet.cuts.length}컷 콘티 초안 패킷(${packet.lensIndexTag} · ${packet.v3LensAngleKo})을 회차 전환점·시놉시스·기획 컷 목록에 사본으로 추가했어요.`,
  };
}

export function applySerializedArcBibleToProjectPlanning(options: {
  readonly storage: Storage;
  readonly projectId: string;
  readonly arcPack: SerializedArcBiblePack;
  readonly eventTarget?: Window;
}): {
  readonly nextPlanning: StudioProjectPlanningState;
  readonly undoToken: FreshIdeasPlanningUndoToken;
} {
  const { storage, projectId, arcPack, eventTarget } = options;
  const currentPlanning = ensureStudioProjectPlanning(storage, projectId);
  const now = new Date().toISOString();
  const mutablePlans: EpisodePlanWithSynopsis[] = [...currentPlanning.plans];
  const addedEpisodeIds: string[] = [];
  const planChanges: NonNullable<FreshIdeasPlanningUndoToken["arcChanges"]>["plans"][number][] = [];
  const isProtected = (plan: EpisodePlanWithSynopsis) =>
    plan.status === "approved" || plan.status === "locked";

  arcPack.episodes.forEach((ep, epIdx) => {
    const firstCutDialogue = ep.packet.cuts[0]?.dialogueDraftKo ?? "";
    const finalCutDialogue = ep.packet.cuts[ep.packet.cuts.length - 1]?.dialogueDraftKo ?? "";
    const nextOpeningDialogue = arcPack.episodes[epIdx + 1]?.packet.cuts[0]?.dialogueDraftKo ?? "";
    const cutTurningPoints = ep.packet.cuts.map(
      (cut) => `${cut.cutNumber}컷(${cut.cameraShotCode}·${cut.beatRoleKo}): ${cut.dialogueDraftKo}`,
    );

    const editableIdx = mutablePlans.findIndex(
      (plan) => plan.episodeNumber === ep.partNumber && !isProtected(plan),
    );
    const existing = editableIdx >= 0
      ? mutablePlans[editableIdx]
      : mutablePlans.find((plan) => plan.episodeNumber === ep.partNumber);
    if (existing) {
      const defaultTitle = `${ep.partNumber}화`;
      const fork = editableIdx < 0;
      let revision = existing.revision + 1;
      let episodeId = existing.episodeId;
      if (fork) {
        episodeId = `${existing.episodeId}:arc-draft-${revision}`;
        while (mutablePlans.some((plan) => plan.episodeId === episodeId)) {
          revision += 1;
          episodeId = `${existing.episodeId}:arc-draft-${revision}`;
        }
      }
      const updated: EpisodePlanWithSynopsis = {
        ...existing,
        ...(fork
          ? { id: `${episodeId}:plan`, episodeId, status: "draft", approvedByAssignmentIds: [],
              narrativeRevisionRef: null, createdAt: now }
          : {}),
        revision,
        title:
          existing.title.trim() && existing.title.trim() !== defaultTitle
            ? existing.title
            : ep.episodeTitleKo,
        logline: existing.logline.trim() || ep.packet.v3LensAngleKo,
        goal: existing.goal?.trim()
          ? `${existing.goal.trim()} / [연재 아크] ${ep.episodeTitleKo}`.slice(0, 500)
          : `[${ep.lensIndexTag} · ${ep.lensLabelKo}] ${ep.episodeTitleKo}`,
        openingHook: existing.openingHook.trim() || firstCutDialogue,
        coreConflict: existing.coreConflict.trim()
          ? `${existing.coreConflict.trim()} / ${ep.continuityBridgeKo}`.slice(0, 500)
          : ep.continuityBridgeKo,
        turningPoints: Array.from(new Set([...existing.turningPoints, ...cutTurningPoints])).slice(0, 12),
        cliffhanger: existing.cliffhanger.trim() || finalCutDialogue,
        hookDesign: existing.hookDesign?.lastSceneQuestion.trim()
          ? existing.hookDesign
          : { lastSceneQuestion: finalCutDialogue, nextOpening: nextOpeningDialogue },
        synopsis: existing.synopsis?.trim()
          ? `${existing.synopsis.trim()}\n\n${ep.packet.scriptText}`
          : ep.packet.scriptText,
        targetCutCount: Math.max(existing.targetCutCount, ep.packet.cuts.length),
      };
      if (fork) {
        addedEpisodeIds.push(episodeId);
        mutablePlans.push(updated);
      } else {
        mutablePlans[editableIdx] = updated;
      }
      planChanges.push({ before: fork ? null : existing, after: updated });
      return;
    }

    const episodeId = `${projectId}:episode-${ep.partNumber}`;
    addedEpisodeIds.push(episodeId);
    const added: EpisodePlanWithSynopsis = {
      id: `${projectId}:episode-plan-${ep.partNumber}`,
      projectId,
      seasonId: currentPlanning.season.seasonId,
      episodeId,
      episodeNumber: ep.partNumber,
      revision: 1,
      status: "draft",
      title: ep.episodeTitleKo,
      logline: ep.packet.v3LensAngleKo,
      goal: `[${ep.lensIndexTag} · ${ep.lensLabelKo}] ${ep.episodeTitleKo}`,
      openingHook: firstCutDialogue,
      coreConflict: ep.continuityBridgeKo,
      turningPoints: cutTurningPoints,
      cliffhanger: finalCutDialogue,
      hookDesign: {
        lastSceneQuestion: finalCutDialogue,
        nextOpening: nextOpeningDialogue,
      },
      synopsis: ep.packet.scriptText,
      characterRefs: [],
      locationRefs: [],
      targetCutCount: ep.packet.cuts.length,
      targetScrollHeightPx: ep.packet.cuts.length * 1600,
      dialogueDensity: "medium",
      difficulty: 2,
      riskIds: [],
      narrativeRevisionRef: null,
      approvedByAssignmentIds: [],
      createdAt: now,
    };
    mutablePlans.push(added);
    planChanges.push({ before: null, after: added });
  });

  const nextEpisodeOrder = Array.from(
    new Set([...currentPlanning.season.episodeOrder, ...addedEpisodeIds]),
  );
  const mergedPlotArc = Array.from(
    new Set([
      ...currentPlanning.season.plotArc,
      ...arcPack.episodes.map((ep) => ep.episodeTitleKo),
    ]),
  ).slice(0, 12);

  const nextPlanning = writeStudioProjectPlanning(
    storage,
    {
      schemaVersion: 1,
      projectId,
      season: {
        ...currentPlanning.season,
        revision: currentPlanning.season.revision + 1,
        goal: currentPlanning.season.goal.trim() || arcPack.summaryBadgeKo,
        plotArc: mergedPlotArc,
        episodeOrder: nextEpisodeOrder,
        targetEpisodeCount: Math.max(
          currentPlanning.season.targetEpisodeCount,
          new Set(mutablePlans.map((plan) => plan.episodeNumber)).size,
        ),
      },
      plans: mutablePlans,
    },
    eventTarget,
  );

  const beatsToAppend: readonly StudioStoryBeat[] = arcPack.episodes.flatMap((ep, epIdx) =>
    ep.packet.cuts.map((cut, cutIdx) => ({
      id: `fi-arc-ep${ep.partNumber}-c${cut.cutNumber}`,
      sceneId: `scene:arc-ep${ep.partNumber}`,
      order: epIdx * ep.packet.cuts.length + cutIdx,
      kind: mapBeatKind(cut.beatRoleKo, cutIdx),
      summary: `[${ep.partNumber}화 컷${cut.cutNumber} · ${cut.cameraShotCode}] ${cut.compositionKo}`,
      dialogue: cut.dialogueDraftKo,
      characterIds: [],
      locationId: null,
    })),
  );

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
    nextPlanning,
    undoToken: {
      projectId,
      previousPlan: null,
      arcChanges: {
        plans: planChanges,
        seasonBefore: currentPlanning.season,
        seasonAfter: nextPlanning.season,
      },
      addedBeatIds,
      livingSpecKey: storyLivingSpecStorageKey(projectId),
      previousLivingSpecRaw: null,
      summaryKo: `${arcPack.partCount}부작 연재 아크(${addedBeatIds.length}컷)를 시즌 회차 기획(${nextPlanning.plans.length}화)과 기획 컷 목록에 사본으로 반영했어요.`,
    },
  };
}

export function undoFreshIdeasPlanningApply(
  storage: Storage,
  token: FreshIdeasPlanningUndoToken,
  eventTarget?: Window,
): StudioProjectPlanningState | null {
  let nextPlanning = readStudioProjectPlanning(storage, token.projectId);
  if (token.arcChanges && nextPlanning) {
    const { plans: changes, seasonBefore, seasonAfter } = token.arcChanges;
    const current = nextPlanning;
    const removedIds = new Set<string>();
    let revertedCount = 0;
    const byId = new Map(changes.map((change) => [change.after.episodeId, change]));
    const plans = current.plans.flatMap((plan) => {
      const change = byId.get(plan.episodeId);
      if (!change || JSON.stringify(plan) !== JSON.stringify(change.after)) return [plan];
      revertedCount += 1;
      if (change.before) return [{ ...change.before, revision: plan.revision + 1 }];
      removedIds.add(plan.episodeId);
      return [];
    });
    const season = current.season;
    const mayRestoreSeason = revertedCount === changes.length
      && JSON.stringify(season) === JSON.stringify(seasonAfter);
    const episodeOrder = season.episodeOrder.filter((id) => !removedIds.has(id));
    nextPlanning = writeStudioProjectPlanning(storage, {
      ...current,
      plans,
      season: {
        ...(mayRestoreSeason ? seasonBefore : season),
        episodeOrder,
        revision: season.revision + 1,
      },
    }, eventTarget);
  } else if (token.previousPlan) {
    // 시드를 반영한 뒤 현재 화와 다음 여러 화를 함께 저장했다면 이전 내용으로 덮지 않는다.
    const before = token.previousPlan;
    const current = nextPlanning?.plans.find(plan => plan.episodeId === before.episodeId);
    if (!nextPlanning || !current || JSON.stringify(current) !== JSON.stringify(token.appliedPlan)) return null;
    nextPlanning = saveStudioEpisodePlan(storage, token.projectId, { ...before, revision: current.revision }, eventTarget, nextPlanning);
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

function normalizeEditorScriptCuts(rawScript: string): string {
  const lines = rawScript.replace(/\r\n?/gu, "\n").split("\n");
  const hasDividers = lines.some((line) => /^\s*===.+===\s*$/u.test(line));
  const hasCutMarkers = lines.some((line) => /^\s*\[(?:컷|cut)\s*\d+/iu.test(line));
  if (!hasDividers || !hasCutMarkers) return rawScript;

  let currentEpisodeTag = "";
  let globalCutNumber = 0;
  const normalized: string[] = [];

  for (const line of lines) {
    const dividerMatch = line.trim().match(/^===\s*(.+?)\s*===$/u);
    if (dividerMatch) {
      currentEpisodeTag = (dividerMatch[1] ?? "").split("(")[0]?.trim() ?? "";
      continue;
    }
    const cutMatch = line.match(/^(\s*)\[(?:컷|cut)\s*\d+\s*(?:[-–—:|]\s*(.+?))?\](\s*.*)$/iu);
    if (cutMatch) {
      globalCutNumber += 1;
      const note = [currentEpisodeTag, cutMatch[2]?.trim()].filter(Boolean).join(" · ");
      normalized.push(
        `${cutMatch[1] ?? ""}[컷 ${globalCutNumber}${note ? ` - ${note}` : ""}]${cutMatch[3] ?? ""}`,
      );
      continue;
    }
    normalized.push(line);
  }
  return normalized.join("\n").trim();
}

export function handoffFreshIdeasScriptToEditor(
  sessionStorage: Storage,
  projectId: string,
  scriptText: string,
  options?: {
    readonly packetId?: string;
    readonly sourceLabelKo?: string;
    readonly cutCountOption?: 3 | 4;
  },
): string {
  const trimmedScript = normalizeEditorScriptCuts(scriptText).slice(0, 6_000);
  const handoff = createStudioAiProjectHandoff({
    projectId,
    tool: "composition",
    prompt: trimmedScript,
    source: "story",
  });
  writeStudioAiProjectHandoff(sessionStorage, handoff);

  if (trimmedScript.trim().length > 0) {
    const parsed = parseWebtoonScript(trimmedScript);
    const cutCount = Math.max(1, parsed.cuts.length);
    const dialogueCount = parsed.cuts.reduce((sum, cut) => sum + cut.dialogues.length, 0);
    stagePendingStudioScriptSeed(
      {
        targetWorkId: projectId,
        packetId: options?.packetId ?? `planning-handoff-${projectId}`,
        sourceLabelKo: options?.sourceLabelKo ?? "기획실 5-Lens 콘티 핸드오프",
        scriptText: trimmedScript,
        cutCount,
        dialogueCount,
        ...(options?.cutCountOption
          ? { cutCountOption: options.cutCountOption }
          : cutCount === 3 || cutCount === 4
            ? { cutCountOption: cutCount }
            : {}),
      },
    );
  }

  return freshIdeasEditorHandoffHref(projectId);
}
