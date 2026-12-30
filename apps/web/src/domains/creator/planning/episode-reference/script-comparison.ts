import { MAX_STORY_CHAPTERS } from "../story-adaptation";
import type { ScriptComparison, ScriptPanelMatch } from "./episode-reference";
import { readScriptReference } from "./read-script-reference";

interface Line {
  readonly script: number;
  occurrences: number;
  image?: number | "multiple";
}

export interface ComparisonSession {
  read: (episode: number, panel: number, text: string) => void;
  report: (episode: number) => ScriptComparison;
}

/** 띄어쓰기와 양끝의 따옴표·문장부호만 무시한다. 숫자·기호만 있거나 한두 글자인 말은 단서로 쓰지 않는다. */
function lineKey(text: string) {
  const letters = Array.from(text.normalize("NFKC").toLowerCase().replace(/\s/gu, "").replace(/^[“”‘’"'「」『』]+/u, ""));
  while (/[“”‘’"'「」『』.?!…]/u.test(letters.at(-1) ?? "")) letters.pop();
  const key = letters.join("");
  if (!/\p{L}/u.test(key) || (key.match(/[\p{L}\p{N}]/gu)?.length ?? 0) < 3) return "";
  return key;
}

function collectMatches(lines: Iterable<Line>, excluded: number) {
  let repeated = 0, unmatched = 0;
  const pairs = new Map<string, ScriptPanelMatch>();
  for (const { script, image, occurrences } of lines) {
    if (occurrences > 1 || image === "multiple") { repeated += occurrences; continue; }
    if (image === undefined) { unmatched++; continue; }
    const key = `${script}/${image}`;
    pairs.set(key, { script, image, lines: (pairs.get(key)?.lines ?? 0) + 1 });
  }
  const matches = [...pairs.values()].sort((a, b) => a.script - b.script || a.image - b.image);
  return { matches, repeated, unmatched, excluded };
}

type Result = { readonly error: "script" | "count" | "numbering" | "size" } | { readonly session: ComparisonSession };

/** 이미지 처리 중에만 유지하는 대조표다. 대본에 없는 인식 문장은 보관하지 않는다. */
export function prepareScriptComparison(text: string, count: number, recognize: boolean): Result {
  if (!Number.isSafeInteger(count) || count < 1 || count > MAX_STORY_CHAPTERS) return { error: "count" };
  const entries = Array.from({ length: count }, () => ({ lines: new Map<string, Line>(), excluded: 0 }));
  const result = readScriptReference(text, "", true, recognize ? (i, panel, line) => {
    const entry = entries[i];
    if (!entry) return;
    const key = lineKey(line);
    if (!key) { entry.excluded++; return; }
    const prior = entry.lines.get(key);
    if (prior) prior.occurrences++;
    else entry.lines.set(key, { script: panel, occurrences: 1 });
  } : undefined);
  if ("error" in result) return { error: result.error === "size" ? "size" : "script" };
  if (result.episodes.length !== count) return { error: "count" };
  if (result.episodes.some(e => e.script?.marked && (e.script.numberingIssue || e.panels[0]?.number !== 1))) {
    return { error: "numbering" };
  }
  // 컷 없는 대본에서는 대사 순번으로만 연결한다. 추정 컷 수를 실제 컷 번호로 쓰지 않는다.
  const sources = result.episodes.map(episode => episode.script?.marked
    ? { unit: "panel" as const, count: episode.count }
    : { unit: "line" as const, count: episode.script?.dialogue ?? 0 });
  return { session: {
    read(i, panel, text) {
      if (!recognize || !Number.isSafeInteger(panel) || panel < 1) return;
      const line = entries[i]?.lines.get(lineKey(text));
      if (!line) return;
      line.image = line.image === undefined || line.image === panel ? panel : "multiple";
    },
    report(i) {
      const entry = entries[i], source = sources[i];
      if (!entry || !source) throw new RangeError("Unknown comparison episode");
      return { ...source, dialogue: recognize ? collectMatches(entry.lines.values(), entry.excluded) : undefined };
    },
  } };
}
