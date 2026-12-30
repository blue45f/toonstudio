import { MAX_STORY_CHAPTERS, MAX_STORY_SCRIPT_CHARS } from "../story-adaptation";

export type RecoveredScript =
  | { readonly error: "empty" | "size" | "panels" }
  | { readonly text: string; readonly bubbles: number; readonly blankPanels: number };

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

  function finish(counts: readonly number[], ko = true): RecoveredScript {
    if (issue) return { error: issue };
    if (!bubbles) return { error: "empty" };
    if (!counts.length || counts.length > MAX_STORY_CHAPTERS) return { error: "panels" };
    const lines: string[] = [];
    let total = size, blankPanels = 0, used = 0;
    for (const [i, count] of counts.entries()) {
      if (!Number.isSafeInteger(count) || count < 1) return { error: "panels" };
      if (count > 8000) return { error: "size" };
      const heading = ko ? `${i + 1}화` : `Ep. ${i + 1}`;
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
          lines.push(...dialogue);
          used += dialogue.length;
        } else blankPanels++;
        if (lines.length - start > 8000) return { error: "size" };
      }
    }
    if (used !== bubbles) return { error: "panels" };
    return { text: lines.join("\n"), bubbles, blankPanels };
  }

  return { read, finish };
}
