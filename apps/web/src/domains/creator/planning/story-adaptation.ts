import { QUOTE_ENDS, quoteEndIndex, readStoryScriptLines, readStorySpeaker, splitStorySpeakers, STORY_CUT_MARKER } from "./story-beats/story-script-parser";
import { MAX_STORY_PANELS, type StoryPanelPreview } from "./story-panel-count";
import { INITIAL_SCRIPT_CHAPTER_ID } from "./story-panel-source";
import { hasScriptCue, type ScriptCueId } from "./script-word-cues";
import { readStudioStorySceneSources } from "./studio-story-scene-source";
import { createEmptyStudioWriterRoomDocument, normalizeStudioWriterRoomDocument, type StudioWriterRoomDocument } from "../studio-writer-room";
import { planStudioStoryboard, type StudioStoryBeat, type StudioStoryBeatKind } from "./storyboard-planner";

export type StudioStorySourceKind = "web-novel" | "webtoon-script" | "original";
export type StudioStoryChapterStatus = "draft" | "review" | "locked";

export const MAX_STORY_CHAPTERS = 100;

export interface StudioStoryChapter {
  readonly id: string;
  readonly episodeId?: string;
  /** 제목을 고쳐도 이어서 쓸 번호와 함께 짠 회차, 목표 분량은 유지한다. */
  readonly episodeNumber?: number;
  readonly sequenceId?: string;
  readonly targetCutCount?: number;
  readonly title: string;
  readonly body: string;
  readonly status: StudioStoryChapterStatus;
}

export interface StudioStoryDevelopmentDocument {
  readonly version: 1;
  readonly sourceKind: StudioStorySourceKind;
  readonly title: string;
  readonly logline: string;
  readonly synopsis: string;
  readonly chapters: readonly StudioStoryChapter[];
  readonly lastEditedChapterId?: string;
  readonly updatedAt: string;
}

export interface StudioStoryAdaptationScene {
  readonly id: string;
  readonly order: number;
  readonly heading: string;
  readonly summary: string;
  readonly beatIds: readonly string[];
}

export interface StudioStoryAdaptationPlan {
  readonly sourceCharacters: number;
  readonly scenes: readonly StudioStoryAdaptationScene[];
  readonly beats: readonly StudioStoryBeat[];
  readonly estimatedPanels: number;
  readonly estimatedCanvasHeightPx: number;
  readonly warnings: readonly string[];
}

export const MAX_STORY_SCRIPT_CHARS = 120_000;
const MAX_SCENES = 64;

export function createStudioStoryDevelopmentDocument(now = new Date()): StudioStoryDevelopmentDocument {
  return Object.freeze({
    version: 1,
    sourceKind: "web-novel",
    title: "",
    logline: "",
    synopsis: "",
    chapters: Object.freeze([
      Object.freeze({ id: INITIAL_SCRIPT_CHAPTER_ID, title: "1화", body: "", status: "draft" as const }),
    ]),
    updatedAt: now.toISOString(),
  });
}

function compact(value: string, max = 500): string {
  return value.replace(/\s+/gu, " ").trim().slice(0, max);
}

/** 인용 범위를 먼저 읽어 긴 대사도 말풍선에서 빠지지 않게 나눈다. */
function splitSentence(part: string, speech?: string) {
  const text = part.replace(/\s+/gu, " ").trim();
  if (!text) return [];
  const spoken: { start: number; end: number }[] = [];
  for (let i = 0; i < text.length; i++) {
    const char = text.charAt(i);
    if (char === "\\") { i++; continue; }
    if (!QUOTE_ENDS[char]) continue;
    const end = quoteEndIndex(text, char, i + 1);
    if (end < 0) break;
    if (end > i + 1) spoken.push({ start: i + 1, end });
    i = end;
  }
  if (!spoken.length && speech) {
    const start = text.lastIndexOf(speech.replace(/\s+/gu, " ").trim());
    if (start >= 0) spoken.push({ start, end: text.length });
  }
  if (!spoken.length && /^[-—]/u.test(text)) spoken.push({ start: 1, end: text.length });
  // 한 번에 2,000 글자면 모든 글자가 서로게이트 쌍이어도 말풍선 한도(4,000)를 지킨다.
  const pieces = spoken.length ? text.match(/.{1,2000}/gu) : text.match(/.{1,700}/gu);
  let offset = 0;
  return (pieces ?? []).map(summary => {
    const start = offset;
    offset += summary.length;
    const dialogue = spoken.filter(line => line.start < offset && line.end > start)
      .map(line => text.slice(Math.max(start, line.start), Math.min(offset, line.end)).trim()).filter(Boolean).join("\n");
    return { summary, dialogue };
  });
}

function splitScriptLine(paragraph: string) {
  const content = STORY_CUT_MARKER.exec(paragraph.trim())?.[5] ?? paragraph;
  const speech = readStorySpeaker(content.replace(/\n/gu, " "))?.text;
  if (speech && !speech.startsWith("//")) return splitSentence(paragraph, speech);
  // 여러 문장부호와 닫는 따옴표까지 남기고, 긴 지문의 뒷부분은 다음 컷으로 넘긴다.
  const parts: string[] = [];
  let closing = "", pending = false, start = 0, aside = 0;
  for (let i = 0; i < paragraph.length; i++) {
    const char = paragraph.charAt(i);
    const punctuation = /[.!?。！？]/u.test(char);
    if (pending && !punctuation) {
      parts.push(paragraph.slice(start, i));
      start = i;
      pending = false;
    }
    if (char === "\\") { i++; continue; }
    if (closing) {
      if (char === closing) {
        closing = "";
        pending = /[.!?。！？]/u.test(paragraph.charAt(i - 1));
      }
    } else if (QUOTE_ENDS[char]) closing = QUOTE_ENDS[char]!;
    else if (char === "(" || char === "（") aside++;
    else if (char === ")" || char === "）") aside = Math.max(0, aside - 1);
    else if (char === "\n") { aside = 0; pending = true; }
    else pending = !aside && punctuation;
  }
  parts.push(paragraph.slice(start));
  return parts.flatMap(part => splitSentence(part));
}

export function incompleteStoryPlan(plan: StudioStoryAdaptationPlan) {
  return plan.warnings.some(code => ["source-truncated", "scene-limit-reached", "beat-limit-reached"].includes(code));
}

const REACTION_CUES: readonly ScriptCueId[] = ["startle", "anger", "cry", "grief", "smile"];

function beatKind(text: string, index: number): StudioStoryBeatKind {
  if (index === 0) return "setup";
  if (/(드러나|밝혀|정체|비밀(?!번호)|reveal|truth|secret)/iu.test(text)) return "reveal";
  if (REACTION_CUES.some((id) => hasScriptCue(text, id)) || /(당황|reaction|stare)/iu.test(text)) return "reaction";
  if (hasScriptCue(text, "shift") || /(그날|시간이 흘|later|afterward)/iu.test(text)) return "transition";
  return "action";
}

export function buildStudioStoryAdaptationPlan(sourceText: string): StudioStoryAdaptationPlan {
  const original = sourceText.trim();
  if (!original) {
    return Object.freeze({
      sourceCharacters: 0,
      scenes: Object.freeze([]),
      beats: Object.freeze([]),
      estimatedPanels: 0,
      estimatedCanvasHeightPx: 0,
      warnings: Object.freeze(["source-empty"]),
    });
  }

  const warnings: string[] = [];
  const bounded = original.slice(0, MAX_STORY_SCRIPT_CHARS);
  if (bounded.length < original.length) warnings.push("source-truncated");

  const sourceScenes = readStudioStorySceneSources(bounded).scenes;
  const beats: StudioStoryBeat[] = [];
  const scenes: StudioStoryAdaptationScene[] = [];
  let omitted = false;

  sourceScenes.slice(0, MAX_SCENES).forEach(({ heading, text: paragraph }, sceneIndex) => {
    if (!paragraph && heading) { warnings.push("empty-scene"); return; }
    if (beats.length >= MAX_STORY_PANELS) { omitted = true; return; }
    const sceneId = `adaptation-scene-${sceneIndex + 1}`;
    const sourceParts = readStoryScriptLines(paragraph).flatMap(line => splitStorySpeakers(line.text).flatMap(splitScriptLine));
    const beatIds: string[] = [];

    sourceParts.forEach(({ summary, dialogue }, partIndex) => {
      if (beats.length >= MAX_STORY_PANELS) { omitted = true; return; }
      const id = `adaptation-beat-${beats.length + 1}`;
      beatIds.push(id);
      beats.push(Object.freeze({
        id,
        sceneId,
        order: beats.length,
        kind: dialogue ? "dialogue" : beatKind(summary, partIndex),
        summary,
        dialogue,
        characterIds: Object.freeze([]),
        locationId: null,
      }));
    });

    if (beatIds.length > 0) {
      scenes.push(Object.freeze({
        id: sceneId,
        order: sceneIndex,
        heading: heading ?? `Scene ${sceneIndex + 1}`,
        summary: compact(paragraph, 500),
        beatIds: Object.freeze(beatIds),
      }));
    }
  });

  if (sourceScenes.length > MAX_SCENES) warnings.push("scene-limit-reached");
  if (omitted) warnings.push("beat-limit-reached");
  if (beats.length === 0) warnings.push("no-beats");

  const storyboard = beats.length > 0 ? planStudioStoryboard(beats) : null;
  if (storyboard?.warnings.length) warnings.push(...storyboard.warnings);

  return Object.freeze({
    sourceCharacters: original.length,
    scenes: Object.freeze(scenes),
    beats: Object.freeze(beats),
    estimatedPanels: storyboard?.shots.length ?? 0,
    estimatedCanvasHeightPx: storyboard?.estimatedCanvasHeightPx ?? 0,
    warnings: Object.freeze([...new Set(warnings)]),
  });
}

export function resizeAdaptationPlan(plan: StudioStoryAdaptationPlan, preview: StoryPanelPreview): StudioStoryAdaptationPlan {
  const { beats } = preview;
  const storyboard = planStudioStoryboard(beats);
  const scenes = plan.scenes.map(scene => ({
    ...scene, beatIds: beats.filter(beat => beat.sceneId === scene.id).map(beat => beat.id),
  }));
  const sourceWarnings = plan.warnings.filter(item => !/^(?:long-dialogue|character-missing|episode-mixed):/u.test(item));
  return {
    ...plan, scenes, beats, estimatedPanels: beats.length, estimatedCanvasHeightPx: storyboard.estimatedCanvasHeightPx,
    warnings: [...sourceWarnings, ...storyboard.warnings],
  };
}

export function buildWriterRoomFromStoryAdaptation(input: {
  readonly development: StudioStoryDevelopmentDocument;
  readonly chapterId?: string;
  readonly plan: StudioStoryAdaptationPlan;
}): StudioWriterRoomDocument {
  const { development, plan } = input;
  const chapter = input.chapterId === undefined ? development.chapters[0] : development.chapters.find(item => item.id === input.chapterId);
  if (input.chapterId !== undefined && !chapter) throw new Error("내보낼 회차를 찾을 수 없어요.");
  const empty = createEmptyStudioWriterRoomDocument();
  const storyboard = plan.beats.length > 0 ? planStudioStoryboard(plan.beats) : null;

  const panels = plan.beats.map((beat, index) => {
    const shot = storyboard?.shots[index];
    return {
      id: `adaptation-panel-${index + 1}`,
      order: index,
      sceneId: beat.sceneId,
      shot: shot ? `${shot.shotSize} · ${shot.camera}` : "medium",
      action: beat.summary,
      characterIds: [...beat.characterIds],
    };
  });
  const panelByBeat = new Map(plan.beats.map((beat, index) => [beat.id, panels[index]?.id ?? ""]));

  return normalizeStudioWriterRoomDocument({
    ...empty,
    stages: {
      premise: { text: development.logline, characterIds: [] },
      synopsis: { text: development.synopsis || compact(plan.scenes.map((scene) => scene.summary).join(" "), 4000), characterIds: [] },
      "episode-outline": {
        title: chapter?.title || development.title || "Adaptation",
        summary: development.synopsis || compact(plan.scenes.map((scene) => scene.summary).join(" "), 4000),
        characterIds: [],
      },
      beats: {
        items: plan.beats.map((beat) => ({
          id: beat.id,
          order: beat.order,
          title: compact(beat.summary, 120),
          summary: beat.summary,
          characterIds: [...beat.characterIds],
        })),
      },
      scenes: {
        items: plan.scenes.map((scene) => ({
          id: scene.id,
          order: scene.order,
          beatIds: [...scene.beatIds],
          heading: scene.heading,
          summary: scene.summary,
          location: "",
          time: "",
          characterIds: [],
        })),
      },
      "panel-plan": { items: panels },
      "dialogue-sfx": {
        dialogue: plan.beats
          .flatMap(beat => beat.dialogue.split("\n").filter(line => line.trim()).map(text => ({ beat, text })))
          .map(({ beat, text }, index) => ({
            id: `adaptation-dialogue-${index + 1}`,
            order: index,
            panelId: panelByBeat.get(beat.id) ?? "",
            characterId: null,
            text,
          })),
        sfx: [],
      },
    },
    completion: {
      premise: Boolean(development.logline.trim()),
      synopsis: Boolean(development.synopsis.trim()),
      "episode-outline": Boolean(development.title.trim() || chapter?.title.trim()),
      beats: plan.beats.length > 0,
      scenes: plan.scenes.length > 0,
      "panel-plan": panels.length > 0,
      "dialogue-sfx": false,
    },
  });
}

export function storyDevelopmentStorageKey(projectId: string): string {
  return `toonstudio:story-development:v1:${encodeURIComponent(projectId)}`;
}
