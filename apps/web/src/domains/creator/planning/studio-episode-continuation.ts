import type { SeasonPlan } from "@toonstudio/contracts/production";
import type { StudioProjectDiagnosticSourceStorage } from "../project/project-diagnostic-source-store";
import { buildStudioStoryAdaptationPlan, incompleteStoryPlan, MAX_STORY_CHAPTERS, resizeAdaptationPlan } from "./story-adaptation";
import { MAX_STORY_PANELS, previewStoryPanelCount } from "./story-panel-count";
import { readStoryScriptLines } from "./story-beats/story-script-parser";
import type { EpisodeSequenceDraft, StoryContinuationSource, StoryDraft } from "./story-continuation";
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

type ScriptScene = { heading: string | null; text: string };
type PlannedEvent = { text: string; scene: ScriptScene | undefined };
const sentenceBreak = /\n+|(?<=[.!?。！？]["”’」』]?)\s+/u;
const OPEN_TO_CLOSE_QUOTE: Readonly<Record<string, string>> = {
  '"': '"', "'": "'", "“": "”", "‘": "’", "「": "」", "『": "』",
};

// 대본 안쪽에 긴 공백이나 말줄임표가 있어도 맨 끝의 문장부호만 살핀다.
function withoutClosingMarks(text: string) {
  let end = text.length;
  while (end > 0 && /[.!?。！？…"”’」』\s]/u.test(text.charAt(end - 1))) end--;
  return text.slice(0, end);
}

function unwrapLeadingQuotes(text: string, at: number, closingChars: string): number {
  let start = at;
  while (start > 0) {
    const close = OPEN_TO_CLOSE_QUOTE[text[start - 1] ?? ""];
    if (!close || !closingChars.includes(close)) break;
    start -= 1;
  }
  return start;
}

function insideWord(text: string, at: number) {
  const letter = /[\p{L}\p{M}\p{N}]/u;
  return letter.test(text.charAt(at - 1)) && letter.test(text.charAt(at));
}

function findTrailingEndingIndex(text: string, end: string): number {
  const trimmed = text.trimEnd();
  if (!end || !trimmed) return -1;
  if (trimmed.endsWith(end)) {
    const at = trimmed.length - end.length;
    if (insideWord(trimmed, at)) return -1;
    return OPEN_TO_CLOSE_QUOTE[end[0] ?? ""] ? at : unwrapLeadingQuotes(trimmed, at, end.slice(-2));
  }
  const coreEnd = withoutClosingMarks(end).replace(/^["'“‘「『]+/u, "");
  if (!coreEnd) return -1;
  const body = withoutClosingMarks(trimmed);
  if (!body.endsWith(coreEnd)) return -1;
  const at = body.length - coreEnd.length;
  if (insideWord(trimmed, at)) return -1;
  return unwrapLeadingQuotes(trimmed, at, trimmed.slice(body.length));
}

/** ‘뒷문이 열린다’ 안의 ‘문이 열린다’를 별도 사건으로 세지 않는다. */
function plannedTextIndex(text: string, phrase: string) {
  if (!phrase) return -1;
  for (let at = text.indexOf(phrase); at >= 0; at = text.indexOf(phrase, at + phrase.length)) {
    if (!insideWord(text, at) && !insideWord(text, at + phrase.length)) return at;
  }
  return -1;
}

function hasPlannedEnding(text: string, end: string) {
  return findTrailingEndingIndex(text, end) >= 0 || plannedTextIndex(text, end) >= 0;
}

// 화자와 대사 사이에는 사건을 끼워 넣지 않는다.
function insertionStart(text: string, at: number): number {
  const line = readStoryScriptLines(text).find(item => at <= item.start + item.text.length);
  if (line?.dialogue) return line.start;
  const parts = text.slice(0, at).split(sentenceBreak);
  return parts.length > 1 ? at - (parts.at(-1)?.length ?? 0) : at;
}

function insertBeforeSentence(scene: ScriptScene, at: number, lines: string[]) {
  const start = insertionStart(scene.text, at);
  const before = scene.text.slice(0, start).trimEnd();
  scene.text = [before, ...lines, scene.text.slice(start)].filter(Boolean).join("\n");
}

/** 앞 장면의 마지막 문장이 결말이면 다음 장면 제목을 기준으로 찾은 사건도 그 앞에 둔다. */
function putBeforeEnding(scenes: ScriptScene[], scene: ScriptScene | undefined, lines: string[], end: string) {
  if (!end || !scene) return false;
  const at = findTrailingEndingIndex(scene.text, end);
  if (at < 0) return false;
  if (!scene.heading && at === 0) {
    scenes.splice(scenes.indexOf(scene), 0, { heading: null, text: lines.join("\n") });
  } else {
    insertBeforeSentence(scene, at, lines);
  }
  return true;
}

function addMissingEvents(scenes: ScriptScene[], events: PlannedEvent[], end: string) {
  let previous: ScriptScene | undefined;
  const pending: string[] = [];
  for (const { text, scene } of events) {
    if (!scene) {
      pending.push(text);
      continue;
    }
    if (pending.length) {
      if (scene.heading && plannedTextIndex(scene.heading, text) >= 0) {
        const before = scenes[scenes.indexOf(scene) - 1];
        if (!before) scenes.unshift({ heading: null, text: pending.join("\n") });
        else if (!putBeforeEnding(scenes, before, pending, end)) before.text += `\n${pending.join("\n")}`;
      } else {
        insertBeforeSentence(scene, plannedTextIndex(scene.text, text), pending);
      }
      pending.length = 0;
    }
    previous = scene;
  }
  if (!pending.length) return;

  // 남은 사건은 마지막으로 찾은 사건에 이어 쓰되, 같은 장면에 마무리가 있으면 그 앞에 둔다.
  if (previous) {
    if (!putBeforeEnding(scenes, previous, pending, end)) previous.text += `\n${pending.join("\n")}`;
    return;
  }
  for (let i = scenes.length - 1; i >= 0; i -= 1) {
    if (putBeforeEnding(scenes, scenes[i], pending, end)) return;
  }
  scenes.splice(1, 0, { heading: null, text: pending.join("\n") });
}

/** 기획에 미리 적어 둔 도입과 사건, 마무리가 본문에 있으면 한 번만 옮긴다. */
export function scriptFromEpisodePlan(plan: EpisodePlanWithSynopsis, ko: boolean, preserveScript = false): StoryDraft | null {
  const body = plan.synopsis?.trim() || plan.goal?.trim() || plan.logline.trim();
  const parts = readStudioStorySceneSources(body).scenes.filter(scene => scene.text);
  const end = plan.cliffhanger.trim();
  const start = plan.openingHook.trim();
  // 도입·마무리나 다른 사건을 덧붙이기 전에 작가가 쓴 장면에서만 사건을 찾는다.
  const events = plan.turningPoints.map(line => line.trim()).filter(line => line && line !== start && line !== end)
    .map(text => ({ text, scene: parts.find(part => plannedTextIndex(part.heading ?? "", text) >= 0 || plannedTextIndex(part.text, text) >= 0) }));
  const paragraph = (text: string) => ({ heading: null, text });
  const hasMissingEvents = events.some(event => !event.scene);
  const needsStart = Boolean(start && plannedTextIndex(body, start) < 0);
  const needsEnd = Boolean(end && end !== start && !hasPlannedEnding(body, end));
  const displayTitle = episodeDisplayTitle(plan, ko);
  const title = displayTitle.length > 240 || preserveScript ? plan.title.trim() || displayTitle : displayTitle;
  // 대본 형식으로 다 쓴 기획은 장면 번호, 줄바꿈, 화자 표기를 그대로 옮긴다.
  if (parts.length && (preserveScript || parts.some(scene => scene.heading)) && !hasMissingEvents && !needsStart && !needsEnd && plan.synopsis?.trim()) {
    return plan.synopsis.length > 120_000 ? null : { title, body: plan.synopsis, episodeId: plan.episodeId };
  }
  if (parts.length === 1 && !parts[0]?.heading && !hasMissingEvents) {
    const lines = readStoryScriptLines(parts[0]!.text)
      .flatMap(line => line.dialogue ? [line.text] : line.text.split(sentenceBreak)).filter(Boolean);
    if (lines.length >= 3) parts.splice(0, 1, ...[lines[0]!, lines.slice(1, -1).join("\n"), lines.at(-1)!].map(paragraph));
  }
  if (needsStart) parts.unshift(paragraph(start));
  if (needsEnd) parts.push(paragraph(end));
  if (hasMissingEvents) addMissingEvents(parts, events, end);
  if (!parts.length) return null;
  const labels = ko ? ["도입", "전환", "마무리"] : ["Opening", "Turning point", "Closing"];
  const script = parts.map(({ text, heading }, i) => {
    const place = (heading && matchNamedStudioScene(heading)?.location) || labels[i === 0 ? 0 : i === parts.length - 1 ? 2 : 1];
    return `${ko ? "장면" : "Scene"} ${i + 1} — ${place}\n${text}`;
  }).join("\n\n");
  if (script.length > 120_000) return null;
  return { title, body: script, episodeId: plan.episodeId };
}

/** 같은 회차 번호의 승인본과 초안은 별도 후보로 둔다. 저장 직전에는 선택한 원본과 비교한다. */
export function readPlannedScripts(projectId: string, number: number, ko: boolean, sequenceLength?: number) {
  try {
    const planning = readStudioProjectPlanning(window.localStorage, projectId);
    if (!planning) return [];
    return planning.plans.flatMap(plan => {
      if (plan.seasonId !== planning.season.seasonId || !Number.isSafeInteger(plan.episodeNumber) || plan.episodeNumber < number || plan.episodeNumber >= number + (sequenceLength ?? 1)
        || plan.status === "archived" || plan.status === "superseded") return [];
      const hasTarget = Number.isSafeInteger(plan.targetCutCount) && plan.targetCutCount > 0 && plan.targetCutCount <= MAX_STORY_PANELS;
      const draft = scriptFromEpisodePlan(plan, ko, sequenceLength !== undefined || (hasTarget && plan.targetCutCount < 3));
      if (!draft) return [];
      const script = { ...draft, episodeNumber: plan.episodeNumber, ...(hasTarget && { targetCutCount: plan.targetCutCount }) };
      return [{ plan, script }];
    });
  } catch {
    // 저장소를 읽지 못해도 직접 초안을 쓸 수 있다. 가져온 기획의 재확인은 실패한다.
    return [];
  }
}

export function episodeSynopsisDraft(draft: StoryDraft): StoryDraft {
  const { scenes } = readStudioStorySceneSources(draft.body);
  return { title: draft.title, body: scenes.map(scene => scene.text).join("\n\n") };
}

function makeEpisodePlan(
  source: EpisodePlanWithSynopsis, number: number, draft: StoryDraft, requestedPanels?: number,
): EpisodePlanWithSynopsis | null {
  if (!draft.title.trim() || !draft.body.trim() || draft.title.length > 240 || draft.body.length > 120_000) return null;
  const { projectId, seasonId } = source;
  const suffix = crypto.randomUUID();
  const scenes = readStudioStorySceneSources(draft.body).scenes.map(scene =>
    readStoryScriptLines(scene.text).map(line => line.text.trim()).filter(Boolean)).filter(lines => lines.length);
  const lines = scenes.flat();
  const events = scenes.length >= 3 ? scenes.flatMap(scene => scene.slice(0, 1)) : lines;
  const goal = events[1] ?? lines[0] ?? "";
  let analysis = buildStudioStoryAdaptationPlan(draft.body);
  if (requestedPanels !== undefined) {
    const preview = previewStoryPanelCount(analysis.beats, requestedPanels, true);
    if (!preview || !lines.length || incompleteStoryPlan(analysis)) return null;
    analysis = resizeAdaptationPlan(analysis, preview);
  }
  return {
    id: `${projectId}:episode-plan-${suffix}`, projectId, seasonId, episodeId: `${projectId}:episode-${suffix}`, episodeNumber: number,
    revision: 1, status: "draft", title: draft.title.trim(), goal, logline: goal, synopsis: draft.body,
    openingHook: lines[0] ?? "", cliffhanger: lines.at(-1) ?? "", turningPoints: events.slice(1, -1), coreConflict: "",
    characterRefs: source.characterRefs, locationRefs: source.locationRefs, dialogueDensity: source.dialogueDensity,
    targetCutCount: analysis.estimatedPanels, targetScrollHeightPx: analysis.estimatedCanvasHeightPx,
    difficulty: 1, riskIds: [], narrativeRevisionRef: null, approvedByAssignmentIds: [], createdAt: new Date().toISOString(),
  };
}

/** 모든 초안을 먼저 검증한다. 수정한 현재 화, 새 회차와 시즌 순서는 한 번에 저장한다. */
export function appendStudioEpisodeDraft(
  storage: StudioProjectDiagnosticSourceStorage, expected: StudioProjectPlanningState, source: EpisodePlanWithSynopsis,
  input: StoryDraft | readonly EpisodeSequenceDraft[], target?: StudioPlanningEventTarget,
) {
  const { projectId, season, plans } = expected;
  const original = plans.find(entry => entry.episodeId === source.episodeId);
  if (season.status !== "draft" || !original || source.projectId !== projectId || source.seasonId !== season.seasonId
    || original.seasonId !== source.seasonId || source.id !== original.id || original.episodeNumber !== source.episodeNumber
    || original.status !== source.status || source.revision !== original.revision) return null;
  if (!Number.isSafeInteger(season.revision) || !Number.isSafeInteger(season.revision + 1)
    || !Number.isSafeInteger(season.targetEpisodeCount) || !Number.isSafeInteger(original.revision)) return null;
  const changed = JSON.stringify(original) !== JSON.stringify(source);
  if (changed && (original.status !== "draft" || !Number.isSafeInteger(original.revision + 1))) return null;
  const { number } = episodeContinuationSource(season, plans, source);
  if (!Number.isSafeInteger(number) || number < 1) return null;
  const added: EpisodePlanWithSynopsis[] = [];
  if ("title" in input) {
    const episode = makeEpisodePlan(source, number, input);
    if (!episode) return null;
    added.push(episode);
  } else {
    if (input.length < 1 || input.length > MAX_STORY_CHAPTERS) return null;
    for (const draft of input) {
      if (draft.episodeId !== undefined || draft.episodeNumber !== number + added.length
        || !Number.isSafeInteger(draft.episodeNumber) || !Number.isSafeInteger(draft.targetCutCount)) return null;
      const episode = makeEpisodePlan(source, draft.episodeNumber, draft, draft.targetCutCount);
      if (!episode) return null;
      added.push(episode);
    }
  }
  const last = added.at(-1);
  if (!last) return null;
  const episodeOrder = [...season.episodeOrder, ...added.map(episode => episode.episodeId)];
  if (new Set(episodeOrder).size !== episodeOrder.length) return null;
  const updated = plans.map(plan => changed && plan === original ? { ...source, revision: original.revision + 1 } : plan);
  if (JSON.stringify(readStudioProjectPlanning(storage, projectId)) !== JSON.stringify(expected)) return null;
  const planning = writeStudioProjectPlanning(storage, {
    ...expected, plans: [...updated, ...added], season: {
      ...season, episodeOrder, targetEpisodeCount: Math.max(season.targetEpisodeCount, episodeOrder.length),
      revision: season.revision + 1, approvedByAssignmentIds: [],
    },
  }, target);
  return { planning, episodeId: last.episodeId };
}
