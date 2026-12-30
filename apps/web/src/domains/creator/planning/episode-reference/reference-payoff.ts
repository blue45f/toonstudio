import type { ParsedEpisodeLine } from "../../storyworld/reverse-analysis/reverse-analysis-types";
import { extractForeshadows } from "../../storyworld/reverse-analysis/reverse-foreshadows";
import { isPayoffTopic } from "../story-payoff";
import type { ReferenceEpisode } from "./episode-reference";
import type { ReferenceMotif } from "./reference-motifs";

// 원고 순서와 컷 위치를 확인할 수 있는 경우에만 제안한다. 작가가 적은 문장과 제목은 전달하지 않는다.
export function openPayoffs(
  episodes: readonly ReferenceEpisode[], lines: readonly ParsedEpisodeLine[], showEpisodeNumbers: boolean,
): readonly ReferenceMotif[] {
  const index = new Map<number, number>();
  let previous = 0;
  for (const [i, { script }] of episodes.entries()) {
    const number = script?.episodeNumber;
    if (!script || script.omitted || script.numberingIssue || !number || !Number.isSafeInteger(number) || number <= previous) return [];
    index.set(number, i);
    previous = number;
  }
  const result: ReferenceMotif[] = [];
  for (const { keyword, status, evidence } of extractForeshadows(lines)) {
    if (status !== "open" || !isPayoffTopic(keyword)) continue;
    const positions = new Map<number, Set<number>>();
    for (const hit of evidence) {
      const source = index.get(hit.episodeNumber);
      if (source === undefined || hit.phase !== "setup") continue;
      const panels = positions.get(source) ?? new Set<number>();
      if (hit.cutNumber !== undefined) panels.add(hit.cutNumber);
      positions.set(source, panels);
    }
    if (positions.size) result.push({
      word: keyword, payoff: keyword,
      evidence: Array.from(positions, ([source, panels]) => ({
        source, panels: [...panels],
        ...(showEpisodeNumbers ? { episodeNumber: episodes[source]?.script?.episodeNumber } : {}),
      })),
    });
  }
  return result;
}
