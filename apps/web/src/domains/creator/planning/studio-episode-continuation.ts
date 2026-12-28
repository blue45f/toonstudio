import type { SeasonPlan } from "@toonstudio/contracts/production";
import type { StudioProjectDiagnosticSourceStorage } from "../project/project-diagnostic-source-store";
import { buildStudioStoryAdaptationPlan } from "./story-adaptation";
import { readStoryScriptLines } from "./story-beats/story-script-parser";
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

function hasPlannedEnding(text: string, end: string) {
  if (!end) return false;
  if (findTrailingEndingIndex(text, end) >= 0) return true;
  // 작가가 마무리 뒤에 장면을 더 쓴 경우에도 같은 문장은 한 번만 쓴다.
  for (let at = text.indexOf(end); at >= 0; at = text.indexOf(end, at + end.length)) {
    if (!insideWord(text, at) && !insideWord(text, at + end.length)) return true;
  }
  return false;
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
      if (scene.heading?.includes(text)) {
        const before = scenes[scenes.indexOf(scene) - 1];
        if (!before) scenes.unshift({ heading: null, text: pending.join("\n") });
        else if (!putBeforeEnding(scenes, before, pending, end)) before.text += `\n${pending.join("\n")}`;
      } else {
        insertBeforeSentence(scene, scene.text.indexOf(text), pending);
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
export function scriptFromEpisodePlan(plan: EpisodePlanWithSynopsis, ko: boolean): StoryDraft | null {
  const body = plan.synopsis?.trim() || plan.goal?.trim() || plan.logline.trim();
  const parts = readStudioStorySceneSources(body).scenes.filter(scene => scene.text);
  const end = plan.cliffhanger.trim();
  const start = plan.openingHook.trim();
  // 도입·마무리나 다른 사건을 덧붙이기 전에 작가가 쓴 장면에서만 사건을 찾는다.
  const events = plan.turningPoints.map(line => line.trim()).filter(line => line && line !== start && line !== end)
    .map(text => ({ text, scene: parts.find(part => part.heading?.includes(text) || part.text.includes(text)) }));
  const paragraph = (text: string) => ({ heading: null, text });
  const hasMissingEvents = events.some(event => !event.scene);
  if (parts.length === 1 && !parts[0]?.heading && !hasMissingEvents) {
    const lines = readStoryScriptLines(parts[0]!.text)
      .flatMap(line => line.dialogue ? [line.text] : line.text.split(sentenceBreak)).filter(Boolean);
    if (lines.length >= 3) parts.splice(0, 1, ...[lines[0]!, lines.slice(1, -1).join("\n"), lines.at(-1)!].map(paragraph));
  }
  if (start && !body.includes(start)) parts.unshift(paragraph(start));
  if (end && end !== start && !hasPlannedEnding(body, end)) parts.push(paragraph(end));
  if (hasMissingEvents) addMissingEvents(parts, events, end);
  if (!parts.length) return null;
  const labels = ko ? ["도입", "전환", "마무리"] : ["Opening", "Turning point", "Closing"];
  const script = parts.map(({ text, heading }, i) => {
    const place = (heading && matchNamedStudioScene(heading)?.location) || labels[i === 0 ? 0 : i === parts.length - 1 ? 2 : 1];
    return `${ko ? "장면" : "Scene"} ${i + 1} — ${place}\n${text}`;
  }).join("\n\n");
  if (script.length > 120_000) return null;
  return { title: episodeDisplayTitle(plan, ko).slice(0, 240), body: script, episodeId: plan.episodeId };
}

/** 같은 회차 번호의 승인본과 초안은 별도 후보로 둔다. 저장 직전에는 선택한 원본과 비교한다. */
export function readPlannedScripts(projectId: string, number: number, ko: boolean) {
  try {
    const planning = readStudioProjectPlanning(window.localStorage, projectId);
    if (!planning) return [];
    return planning.plans.flatMap(plan => {
      if (plan.seasonId !== planning.season.seasonId || plan.episodeNumber !== number
        || plan.status === "archived" || plan.status === "superseded") return [];
      const script = scriptFromEpisodePlan(plan, ko);
      return script ? [{ plan, script }] : [];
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
