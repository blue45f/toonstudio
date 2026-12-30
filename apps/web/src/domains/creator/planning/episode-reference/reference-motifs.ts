import type { StoryDirection } from "../story-continuation";
import { matchSubplot } from "../story-subplots";
import type { StoryMotif } from "../story-prop-thread";
import type { ReferenceEpisode } from "./episode-reference";

interface Occurrence {
  readonly source: number;
  readonly panels: readonly number[];
}

export interface ReferenceMotif {
  readonly word: string;
  readonly evidence: readonly Occurrence[];
  readonly personal?: boolean;
}

/** ‘한 컷에 여러 번’보다 ‘여러 화에 걸쳐’ 등장한 소재를 먼저 보여 준다. */
export function referenceMotifs(episodes: readonly ReferenceEpisode[]): readonly ReferenceMotif[] {
  const occurrences = new Map<string, Occurrence[]>();
  for (const [source, episode] of episodes.entries()) {
    const seen = new Map<string, Set<number>>();
    for (const word of episode.script?.unnumberedCues ?? []) seen.set(word, new Set());
    for (const panel of episode.panels) {
      if (panel.uncertain) continue;
      for (const word of panel.cues ?? []) {
        const numbers = seen.get(word) ?? new Set<number>();
        numbers.add(panel.number);
        seen.set(word, numbers);
      }
    }
    for (const [word, numbers] of seen) {
      const current = occurrences.get(word) ?? [];
      current.push({ source, panels: [...numbers] });
      occurrences.set(word, current);
    }
  }
  return [...occurrences].map(([word, evidence]) => ({ word, evidence }))
    .sort((a, b) => b.evidence.length - a.evidence.length || (b.evidence.at(-1)?.source ?? 0) - (a.evidence.at(-1)?.source ?? 0));
}

export function asStoryMotif(item: ReferenceMotif): StoryMotif {
  return item.personal ? { prop: item.word } : item.word;
}

export function motifsForDirection(motifs: readonly ReferenceMotif[], direction: StoryDirection) {
  return motifs.filter(motif => motif.personal || matchSubplot(direction, true, [motif.word]));
}
