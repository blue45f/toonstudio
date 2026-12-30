import { MAX_STORY_CHAPTERS } from "../story-adaptation";
import type { ScriptComparison, ScriptPanelMatch, SplitDialogueCandidate } from "./episode-reference";
import { readScriptReference } from "./read-script-reference";

interface Line {
  readonly script: number;
  readonly speaker?: string;
  occurrences: number;
  readings: number;
  image?: number | "multiple";
  split?: SplitDialogueCandidate | "multiple";
}

export type SpeakerLookup = (episode: number, panel: number, text: string) => string | undefined;

export interface ComparisonSession {
  readonly speakerFor?: SpeakerLookup;
  read: (episode: number, panel: number, text: string) => void;
  readGroup: (episode: number, panel: number, bubbles: readonly string[]) => void;
  report: (episode: number) => ScriptComparison;
}

/** 띄어쓰기와 양끝의 따옴표·문장부호만 무시한다. 한 줄은 세 글자, 분리된 부분은 두 글자 이상이어야 한다. */
function lineKey(text: string, minimum = 3) {
  const letters = Array.from(text.normalize("NFKC").toLowerCase().replace(/\s/gu, "").replace(/^[“”‘’"'「」『』]+/u, ""));
  while (/[“”‘’"'「」『』.?!…]/u.test(letters.at(-1) ?? "")) letters.pop();
  const key = letters.join("");
  if (!/\p{L}/u.test(key) || (key.match(/[\p{L}\p{N}]/gu)?.length ?? 0) < minimum) return "";
  return key;
}

function collectMatches(lines: Iterable<Line>, excluded: number) {
  let repeated = 0, unmatched = 0;
  const pairs = new Map<string, ScriptPanelMatch>();
  const splits: SplitDialogueCandidate[] = [];
  for (const { script, image, occurrences, split } of lines) {
    if (occurrences > 1 || image === "multiple") { repeated += occurrences; continue; }
    if (image === undefined) {
      unmatched++;
      if (split && split !== "multiple") splits.push(split);
      continue;
    }
    const key = `${script}/${image}`;
    pairs.set(key, { script, image, lines: (pairs.get(key)?.lines ?? 0) + 1 });
  }
  const matches = [...pairs.values()].sort((a, b) => a.script - b.script || a.image - b.image);
  return { matches, repeated, unmatched, excluded, ...(splits.length ? { splits } : {}) };
}

type Result = { readonly error: "script" | "count" | "numbering" | "size" | "order" } | { readonly session: ComparisonSession };

/** 이미지 처리 중에만 유지하는 대조표다. 대본에 없는 인식 문장은 보관하지 않는다. */
export function prepareScriptComparison(text: string, expected: number | readonly number[], recognize: boolean, recover = false): Result {
  const count = typeof expected === "number" ? expected : expected.length;
  if (!Number.isSafeInteger(count) || count < 1 || count > MAX_STORY_CHAPTERS) return { error: "count" };
  const entries = Array.from({ length: count }, () => ({ lines: new Map<string, Line>(), short: new Set<string>(), excluded: 0 }));
  const result = readScriptReference(text, "", true, recognize ? (i, panel, line, speaker) => {
    const entry = entries[i];
    if (!entry) return;
    const key = lineKey(line);
    if (!key) {
      const short = lineKey(line, 2);
      if (short) entry.short.add(short);
      entry.excluded++;
      return;
    }
    const prior = entry.lines.get(key);
    if (prior) prior.occurrences++;
    else entry.lines.set(key, { script: panel, occurrences: 1, readings: 0, speaker: recover ? speaker : undefined });
  } : undefined);
  if ("error" in result) return { error: result.error === "size" ? "size" : "script" };
  if (result.episodes.length !== count) return { error: "count" };
  if (typeof expected !== "number" && result.episodes.some((item, i) => item.script?.episodeNumber !== expected[i])) {
    return { error: "order" };
  }
  if (result.episodes.some(e => e.script?.marked && (e.script.numberingIssue || e.panels[0]?.number !== 1))) {
    return { error: "numbering" };
  }
  // 컷 없는 대본에서는 대사 순번으로만 연결한다. 추정 컷 수를 실제 컷 번호로 쓰지 않는다.
  const sources = result.episodes.map(episode => episode.script?.marked
    ? { unit: "panel" as const, count: episode.count }
    : { unit: "line" as const, count: episode.script?.dialogue ?? 0 });
  return { session: {
    // 모든 페이지를 읽은 뒤에만 호출한다. 같은 컷에 말풍선이 반복돼도 이름은 붙이지 않는다.
    speakerFor: recognize && recover ? (i, panel, text) => {
      const line = entries[i]?.lines.get(lineKey(text));
      return line?.occurrences === 1 && line.readings === 1 && line.image === panel && !line.split ? line.speaker : undefined;
    } : undefined,
    read(i, panel, text) {
      if (!recognize || !Number.isSafeInteger(panel) || panel < 1) return;
      const line = entries[i]?.lines.get(lineKey(text));
      if (!line) return;
      line.readings++;
      line.image = line.image === undefined || line.image === panel ? panel : "multiple";
    },
    readGroup(i, panel, bubbles) {
      if (!recognize || !Number.isSafeInteger(panel) || panel < 1 || bubbles.length < 2 || bubbles.length > 3) return;
      const entry = entries[i];
      if (!entry) return;
      // 각각도 대본에 나오는 말이거나 짧은 감탄사·숫자·반복이면 한 줄로 잇지 않는다.
      const parts = bubbles.map(text => lineKey(text, 2));
      if (parts.some(part => !part || entry.lines.has(part) || entry.short.has(part)) || new Set(parts).size !== parts.length) return;
      const line = entry.lines.get(lineKey(bubbles.join(" "), 6));
      if (!line || line.occurrences !== 1) return;
      line.split = line.split ? "multiple" : { script: line.script, image: panel, bubbles: bubbles.length };
    },
    report(i) {
      const entry = entries[i], source = sources[i];
      if (!entry || !source) throw new RangeError("Unknown comparison episode");
      return { ...source, dialogue: recognize ? collectMatches(entry.lines.values(), entry.excluded) : undefined };
    },
  } };
}
