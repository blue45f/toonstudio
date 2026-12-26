import type { SeasonPlan } from "@toonstudio/contracts/production";
import type { StudioProjectDiagnosticSourceStorage } from "../project/project-diagnostic-source-store";
import { buildStudioStoryAdaptationPlan } from "./story-adaptation";
import type { StoryContinuationSource, StoryDraft } from "./story-continuation";
import { deriveNextEpisodeOpeningDraft, type EpisodePlanWithSynopsis } from "./studio-episode-synopsis";
import {
  readStudioProjectPlanning, writeStudioProjectPlanning, type StudioPlanningEventTarget, type StudioProjectPlanningState,
} from "./studio-planning-store";
import { matchNamedStudioScene, readStudioStorySceneSources } from "./studio-story-scene-source";

/** 기획 제목에 작가가 붙인 회차 번호를 목록과 대본에 한 번만 보여 준다. */
export function episodeDisplayTitle(
  { episodeNumber, title }: { readonly episodeNumber: number; readonly title: string }, ko = true, separator = " · ",
) {
  const text = title.trim();
  const prefix = ko ? `${episodeNumber}화` : `Episode ${episodeNumber}`;
  const match = /^(?:(?:제\s*)?(\d+)\s*화|Episode\s+(\d+))(?=$|[\s.·:：—–-])/iu.exec(text);
  if (match && Number(match[1] ?? match[2]) === episodeNumber) return text;
  return text ? `${prefix}${separator}${text}` : prefix;
}

export function episodeContinuationSource(
  season: SeasonPlan, plans: readonly EpisodePlanWithSynopsis[], plan: EpisodePlanWithSynopsis,
): StoryContinuationSource {
  const opening = deriveNextEpisodeOpeningDraft(plan);
  return {
    title: plan.title || `${plan.episodeNumber}화`,
    body: [plan.openingHook, plan.synopsis, ...plan.turningPoints, plan.cliffhanger].filter(Boolean).join("\n"),
    number: plans.reduce((next, entry) => entry.seasonId === season.seasonId ? Math.max(next, entry.episodeNumber + 1) : next, 1),
    nextOpening: opening?.openingHookDraft ?? "",
    logline: plan.goal?.trim() || plan.logline || season.goal,
    synopsis: plan.synopsis ?? "",
  };
}

/** 기획에 미리 적어 둔 도입과 사건, 마무리가 본문에 있으면 한 번만 옮긴다. */
export function scriptFromEpisodePlan(plan: EpisodePlanWithSynopsis, ko: boolean): StoryDraft | null {
  const body = plan.synopsis?.trim() || plan.goal?.trim() || plan.logline.trim();
  const parts = readStudioStorySceneSources(body).scenes.filter(scene => scene.text);
  const end = plan.cliffhanger.trim();
  const start = plan.openingHook.trim();
  const missing = plan.turningPoints.map(line => line.trim()).filter(line => line && !body.includes(line) && line !== start && line !== end);
  const paragraph = (text: string) => ({ heading: null, text });
  if (parts.length === 1 && !parts[0]?.heading && !missing.length) {
    const lines = parts[0]!.text.split(/\n+|(?<=[.!?。！？])\s+/u).filter(Boolean);
    if (lines.length >= 3) parts.splice(0, 1, ...[lines[0]!, lines.slice(1, -1).join("\n"), lines.at(-1)!].map(paragraph));
  }
  if (start && !body.includes(start)) parts.unshift(paragraph(start));
  if (end && !body.includes(end) && end !== start) parts.push(paragraph(end));
  if (missing.length) {
    const events = paragraph(missing.join("\n"));
    const only = parts.length === 1 ? parts[0] : null;
    if (end && only?.text.endsWith(end)) {
      // 한 장면에 도입과 마무리를 함께 적었을 때도 문장 중간을 자르지 않는다.
      const before = only.text.slice(0, -end.length);
      if (before.endsWith("\n") || /[.!?。！？]\s*$/u.test(before)) only.text = [before.trimEnd(), events.text, end].join("\n");
      else parts.unshift(events);
    } else parts.splice(1, 0, events);
  }
  if (!parts.length) return null;
  const labels = ko ? ["도입", "전환", "마무리"] : ["Opening", "Turning point", "Closing"];
  const script = parts.map(({ text, heading }, i) => {
    const place = (heading && matchNamedStudioScene(heading)?.location) || labels[i === 0 ? 0 : i === parts.length - 1 ? 2 : 1];
    return `${ko ? "장면" : "Scene"} ${i + 1} — ${place}\n${text}`;
  }).join("\n\n");
  if (script.length > 120_000) return null;
  return { title: episodeDisplayTitle(plan, ko).slice(0, 240), body: script, episodeId: plan.episodeId };
}

export function readPlannedScript(projectId: string, number: number, ko: boolean) {
  try {
    const planning = readStudioProjectPlanning(window.localStorage, projectId);
    const plan = planning?.plans.find(item => item.projectId === projectId && item.seasonId === planning.season.seasonId
      && item.episodeNumber === number && item.status !== "archived" && item.status !== "superseded");
    return plan ? scriptFromEpisodePlan(plan, ko) : null;
  } catch { return null; }
}

export function episodeSynopsisDraft(draft: StoryDraft): StoryDraft {
  const { scenes } = readStudioStorySceneSources(draft.body);
  return { title: draft.title, body: scenes.map(scene => scene.text).join("\n\n") };
}

/** 거쳐 간 회차가 바뀌었는지 확인한 뒤, 편집한 줄거리와 새 회차, 시즌 순서를 한 번에 쓴다. */
export function appendStudioEpisodeDraft(
  storage: StudioProjectDiagnosticSourceStorage, expected: StudioProjectPlanningState, source: EpisodePlanWithSynopsis,
  draft: StoryDraft, target?: StudioPlanningEventTarget,
) {
  const { projectId, season, plans } = expected;
  const original = plans.find(entry => entry.episodeId === source.episodeId);
  if (season.status !== "draft" || !original || source.projectId !== projectId || source.seasonId !== season.seasonId
    || source.revision !== original.revision || !draft.title.trim() || !draft.body.trim()
    || draft.title.length > 240 || draft.body.length > 120_000) return null;
  const changed = JSON.stringify(original) !== JSON.stringify(source);
  if (changed && original.status !== "draft") return null;
  const { number } = episodeContinuationSource(season, plans, source);
  if (!Number.isSafeInteger(number) || number < 1) return null;
  const suffix = crypto.randomUUID();
  const episodeId = `${projectId}:episode-${suffix}`;
  const lines = draft.body.split(/\r?\n/u).map(line => line.trim()).filter(Boolean);
  const paragraphs = readStudioStorySceneSources(draft.body).scenes.map(scene => scene.text.split("\n")[0]?.trim() ?? "").filter(Boolean);
  const events = paragraphs.length >= 3 ? paragraphs : lines;
  const goal = events[1] ?? lines[0] ?? "";
  const analysis = buildStudioStoryAdaptationPlan(draft.body);
  const episode: EpisodePlanWithSynopsis = {
    id: `${projectId}:episode-plan-${suffix}`, projectId, seasonId: season.seasonId, episodeId, episodeNumber: number,
    revision: 1, status: "draft", title: draft.title.trim(), goal, logline: goal, synopsis: draft.body,
    openingHook: lines[0] ?? "", cliffhanger: lines.at(-1) ?? "", turningPoints: events.slice(1, -1), coreConflict: "",
    characterRefs: source.characterRefs, locationRefs: source.locationRefs, dialogueDensity: source.dialogueDensity,
    targetCutCount: analysis.estimatedPanels, targetScrollHeightPx: analysis.estimatedCanvasHeightPx,
    difficulty: 1, riskIds: [], narrativeRevisionRef: null, approvedByAssignmentIds: [], createdAt: new Date().toISOString(),
  };
  const episodeOrder = [...season.episodeOrder, episodeId];
  const updated = plans.map(plan => changed && plan === original ? { ...source, revision: original.revision + 1 } : plan);
  if (JSON.stringify(readStudioProjectPlanning(storage, projectId)) !== JSON.stringify(expected)) return null;
  const planning = writeStudioProjectPlanning(storage, {
    ...expected, plans: [...updated, episode], season: {
      ...season, episodeOrder, targetEpisodeCount: Math.max(season.targetEpisodeCount, episodeOrder.length),
      revision: season.revision + 1, approvedByAssignmentIds: [],
    },
  }, target);
  return { planning, episodeId };
}
