import { MAX_STORY_CHAPTERS, MAX_STORY_SCRIPT_CHARS } from "../story-adaptation";
import type { SpeakerLookup } from "./script-comparison";

type AttributedScript = { readonly text: string; readonly count: number } | { readonly error: "size" | "unmatched" };

export type RecoveredScript =
  | { readonly error: "empty" | "size" | "panels" }
  | { readonly text: string; readonly bubbles: number; readonly blankPanels: number; readonly attributed?: AttributedScript };

// 인식 결과를 회차 분석값에 섞지 않는다. 사용자가 복원을 선택했을 때에만 한 번의 분석 동안 모은다.
export function createScriptRecovery() {
  const byEpisode = new Map<number, Map<number, string[]>>();
  let size = 0, bubbles = 0;
  let issue: "size" | "panels" | undefined;

  function read(episode: number, panel: number, text: string) {
    if (issue) return;
    if (!Number.isSafeInteger(episode) || episode < 0 || episode >= MAX_STORY_CHAPTERS
      || !Number.isSafeInteger(panel) || panel < 1) {
      issue = "panels";
      return;
    }
    // 말풍선 안의 줄바꿈과 회차·컷 번호처럼 보이는 글자도 한 대사로 둔다.
    const line = text.replace(/\s+/gu, " ").trim();
    if (!line) return;
    size += line.length + 3; // 따옴표 두 개와 앞 줄바꿈
    if (line.length + 2 > 4096 || size > MAX_STORY_SCRIPT_CHARS) {
      issue = "size";
      byEpisode.clear();
      return;
    }
    const panels = byEpisode.get(episode) ?? new Map<number, string[]>();
    const lines = panels.get(panel) ?? [];
    lines.push(`“${line}”`);
    panels.set(panel, lines);
    byEpisode.set(episode, panels);
    bubbles++;
  }

  function finish(counts: readonly number[], ko = true, speakerFor?: SpeakerLookup, numbers?: readonly number[]): RecoveredScript {
    if (issue) return { error: issue };
    if (!bubbles) return { error: "empty" };
    if (!counts.length || counts.length > MAX_STORY_CHAPTERS) return { error: "panels" };
    if (numbers && (numbers.length !== counts.length || numbers.some((n, i) =>
      !Number.isSafeInteger(n) || n < 1 || n > 9999 || n <= (numbers[i - 1] ?? 0)))) return { error: "panels" };
    const lines: string[] = [];
    const names = new Map<number, string>();
    let total = size, blankPanels = 0, used = 0;
    for (const [i, count] of counts.entries()) {
      if (!Number.isSafeInteger(count) || count < 1) return { error: "panels" };
      if (count > 8000) return { error: "size" };
      const episode = numbers?.[i] ?? i + 1;
      const heading = ko ? `${episode}화` : `Ep. ${episode}`;
      total += heading.length + (i ? 1 : 0);
      lines.push(heading);
      const start = lines.length;
      const panels = byEpisode.get(i);
      for (let panel = 1; panel <= count; panel++) {
        const marker = ko ? `${panel}컷` : `Panel ${panel}`;
        total += marker.length + 1;
        if (total > MAX_STORY_SCRIPT_CHARS) return { error: "size" };
        lines.push(marker);
        const dialogue = panels?.get(panel);
        if (dialogue) {
          if (speakerFor) {
            for (const [offset, quote] of dialogue.entries()) {
              const name = speakerFor(i, panel, quote.slice(1, -1));
              if (name) names.set(lines.length + offset, name);
            }
          }
          lines.push(...dialogue);
          used += dialogue.length;
        } else blankPanels++;
        if (lines.length - start > 8000) return { error: "size" };
      }
    }
    if (used !== bubbles) return { error: "panels" };
    const plain = { text: lines.join("\n"), bubbles, blankPanels };
    if (!speakerFor) return plain;
    if (!names.size) return { ...plain, attributed: { error: "unmatched" } };
    // 이름을 추가하면 한도를 넘을 때도 원래 복원본은 전부 남긴다.
    for (const [index, name] of names) {
      const row = `${name}: ${lines[index]}`;
      total += name.length + 2;
      if (row.length > 4096 || total > MAX_STORY_SCRIPT_CHARS) return { ...plain, attributed: { error: "size" } };
      lines[index] = row;
    }
    return { ...plain, attributed: { count: names.size, text: lines.join("\n") } };
  }

  return { read, finish };
}
