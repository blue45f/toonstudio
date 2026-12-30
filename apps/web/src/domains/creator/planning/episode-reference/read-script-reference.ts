import type { EpisodeSource } from "../../storyworld/reverse-analysis/reverse-analysis-types";
import { extractEpisodeLines, parseEpisodeSourcesFromText } from "../../storyworld/reverse-analysis/reverse-episode-parser";
import { detectCliffhangerKind } from "../../storyworld/reverse-analysis/reverse-style-dna-extractor";
import { buildStudioStoryAdaptationPlan, incompleteStoryPlan, MAX_STORY_CHAPTERS, MAX_STORY_SCRIPT_CHARS } from "../story-adaptation";
import { readSubplotCues } from "../story-subplots";
import type { ReferenceEpisode } from "./episode-reference";
import type { ReferenceMotif } from "./reference-motifs";
import { openPayoffs } from "./reference-payoff";
import { panelMarker, sceneMarker } from "./script-markers";

// 따옴표 주변 지문에서 추정한 화자는 복원 대본에 옮기지 않는다.
function explicitSpeaker(raw: string, name?: string) {
  if (!name || panelMarker.test(name) || sceneMarker.test(name) || /^(?:ep|episode)\.?\s*\d/iu.test(name)) return;
  const label = /^(?:\[([^\]]+)\]|([^:：]+)[:：])/u.exec(raw.trim());
  const prefix = (label?.[1] ?? label?.[2])?.trim();
  return prefix === name && /^[가-힣A-Za-z][가-힣A-Za-z0-9 ]{0,14}$/u.test(name) ? name : undefined;
}

function scriptMetrics(
  episode: EpisodeSource, onDialogue?: (panel: number, text: string, speaker?: string) => void,
  onContent?: (panel: number | undefined, text: string) => void,
): ReferenceEpisode {
  const panels: { number: number; dialogue: number; characters: number; cues: string[]; written: boolean }[] = [];
  const indexByLine: number[] = [];
  let numberingIssue = false;
  let scenes = 0;
  const content = episode.rawText.split(/\r?\n/u).map(raw => {
    const line = raw.trim();
    const marker = panelMarker.exec(line);
    if (marker) {
      const number = Number(marker[1] ?? marker[2]);
      const last = panels.at(-1);
      if (!number || (last && last.number + 1 !== number)) numberingIssue = true;
      panels.push({ number, dialogue: 0, characters: 0, cues: [], written: false });
    }
    indexByLine.push(panels.length - 1);
    if (sceneMarker.test(line)) scenes++;
    return marker ? marker[3] ?? "" : line;
  });
  const { lines } = extractEpisodeLines({ ...episode, rawText: content.join("\n") });
  const speakers = new Set<string>();
  const unnumberedCues = new Set<string>();
  let dialogue = 0;
  for (const line of lines) {
    if (line.kind === "blank" || line.kind === "header") continue;
    const panel = panels[indexByLine[line.lineIndex] ?? -1];
    onContent?.(panel?.number, line.text);
    if (panel && line.text.trim()) panel.written = true;
    for (const cue of readSubplotCues(line.text)) {
      if (!panel) unnumberedCues.add(cue);
      else if (!panel.cues.includes(cue)) panel.cues.push(cue);
    }
    if (line.kind !== "dialogue") continue;
    dialogue++;
    if (line.speakerName) speakers.add(line.speakerName);
    onDialogue?.(panel?.number ?? dialogue, line.text, explicitSpeaker(content[line.lineIndex] ?? "", line.speakerName));
    if (panel) {
      panel.dialogue++;
      panel.characters += Array.from(line.text.replace(/\s/gu, "")).length;
    } else if (panels.length) numberingIssue = true;
  }
  const marked = panels.length > 0;
  const plan = marked ? undefined : buildStudioStoryAdaptationPlan(episode.rawText);
  const omitted = plan ? incompleteStoryPlan(plan) : false;
  const ending = lines.some(line => line.kind !== "blank" && line.kind !== "header")
    ? detectCliffhangerKind(lines) : undefined;
  return {
    title: episode.title,
    panels,
    count: omitted ? 0 : plan?.beats.length ?? panels.length,
    check: !marked || numberingIssue,
    script: { episodeNumber: episode.episodeNumber, marked, scenes, dialogue, speakers: speakers.size, ending, omitted,
      numberingIssue, unnumberedCues: [...unnumberedCues] },
  };
}

export type ScriptReferenceResult =
  | { readonly error: "empty" | "size" | "episodes" | "empty-episode" }
  | { readonly episodes: readonly ReferenceEpisode[]; readonly payoffs: readonly ReferenceMotif[] };

export function readScriptReference(
  text: string, title: string, split: boolean, onDialogue?: (index: number, position: number, text: string, speaker?: string) => void,
  onContent?: (index: number, panel: number | undefined, text: string) => void,
): ScriptReferenceResult {
  if (!text.trim()) return { error: "empty" };
  if (text.length > MAX_STORY_SCRIPT_CHARS) return { error: "size" };
  const rawText = text.replace(/\r\n?/gu, "\n");
  const sources = split ? parseEpisodeSourcesFromText(rawText, title) : [{ episodeNumber: 1, title, rawText }];
  if (!sources.length || sources.length > MAX_STORY_CHAPTERS) return { error: "episodes" };
  if (sources.some(source => !source.rawText.trim())) return { error: "empty-episode" };
  // 너무 긴 한 줄과 과도한 빈 줄도 큰 원고와 같이 처리한다. 일부만 읽고 전체 분량으로 제안하지 않는다.
  for (const source of sources) {
    const lines = source.rawText.split("\n");
    if (lines.length > 8000 || lines.some(line => line.length > 4096)) return { error: "size" };
  }
  const episodes = sources.map((source, i) => scriptMetrics(source,
    onDialogue && ((panel, line, speaker) => onDialogue(i, panel, line, speaker)),
    onContent && ((panel, line) => onContent(i, panel, line))));
  // 회수 후보는 실제 컷 표식을 가진 원문 파싱에서만 찾는다. 기존 대사·분량 분석은 그대로 유지한다.
  const lines = sources.flatMap(source => extractEpisodeLines(source).lines);
  const firstLine = rawText.trimStart().split("\n")[0]?.trim() ?? "";
  const numbered = split && /^(?:#{1,3}\s*)?(?:(?:제\s*)?\d{1,4}\s*(?:화|장)|(?:EP|Episode)\.?\s*\d{1,4})(?:\s*[:\-–—.]?\s*.*)?$/iu.test(firstLine);
  return { episodes, payoffs: openPayoffs(episodes, lines, numbered) };
}
