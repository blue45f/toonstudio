import type { StoryRhythm } from "../story-rhythm";
import { MAX_STORY_PANELS } from "../story-panel-count";
import type { ReferenceEpisode, ReferencePanel } from "./episode-reference";

type Cue = Pick<StoryRhythm, "kind" | "scene"> & {
  readonly first: number;
  readonly last: number;
  readonly pixels?: number;
  readonly baseline?: number;
};

export interface RhythmChoice extends Cue {
  readonly mark: StoryRhythm;
  readonly source: number;
}

function placement(start: number, end: number, count: number): StoryRhythm["scene"] {
  // 대본이 5컷부터 시작해도 구간은 원고에서의 순서로 정한다.
  const center = (start + end + 1) / (2 * count);
  return center < 1 / 3 ? 1 : center < 2 / 3 ? 2 : 3;
}

/** 서로 다른 해상도를 섞지 않고 같은 파일의 다른 세로 여백이나 높이와 비교한다. */
function contrast(panels: readonly ReferencePanel[], key: "gap" | "height") {
  const values = panels.flatMap((panel, index) => {
    const value = panel[key];
    return value && Number.isFinite(value) && value > 0 ? [{ index, value }] : [];
  }).sort((a, b) => b.value - a.value);
  const peak = values.shift();
  if (!peak || !values.length || peak.value === values[0]?.value) return;
  const high = values[Math.floor((values.length - 1) / 2)]?.value;
  const low = values[Math.floor(values.length / 2)]?.value;
  if (!high || !low) return;
  const baseline = (high + low) / 2;
  if (peak.value < baseline * 1.5) return;
  return { index: peak.index, pixels: peak.value, baseline };
}

export function readReferenceRhythm(episode: ReferenceEpisode): Cue[] {
  const { panels, pages, script, count } = episode;
  if (episode.check || panels.length !== count || count < 3 || panels.some(panel => panel.uncertain)) return [];
  const cues: Cue[] = [];
  if (pages) for (const key of ["gap", "height"] as const) {
    let offset = 0, ratio = 0;
    let best: Cue | undefined;
    for (const page of pages) {
      const peak = contrast(panels.slice(offset, offset + page.count), key);
      const i = offset + (peak?.index ?? 0);
      const panel = panels[i];
      if (peak && panel && peak.pixels / peak.baseline > ratio) {
        ratio = peak.pixels / peak.baseline;
        best = { kind: key === "gap" ? "pause" : "vertical", scene: placement(i, i, count),
          first: panel.number, last: panel.number, pixels: peak.pixels, baseline: peak.baseline };
      }
      offset += page.count;
    }
    if (best) cues.push(best);
  }
  for (const kind of ["exchange", "silent"] as const) {
    // 이미지의 인식 누락과 대본의 빈 컷 표시는 무대사의 근거로 삼지 않는다.
    if (kind === "silent" && !script?.marked) continue;
    let run = 0, longest = 0, end = 0;
    for (const [index, panel] of panels.entries()) {
      const match = kind === "exchange" ? (panel.dialogue ?? 0) > 0 : panel.written && panel.dialogue === 0;
      run = match ? run + 1 : 0;
      if (run > longest) { longest = run; end = index; }
    }
    if (longest < (kind === "exchange" ? 2 : 3)) continue;
    const start = end - longest + 1;
    const first = panels[start], last = panels[end];
    if (first && last) cues.push({ kind, scene: placement(start, end, count), first: first.number, last: last.number });
  }
  return cues;
}

/** 컷 수를 바꿔도 원고와 새 회차는 같은 순서로 대응한다. 0은 불러온 기획이다. */
export function rhythmChoices(profiles: readonly (readonly Cue[])[], targets: readonly number[]): RhythmChoice[][] {
  const repetitions = new Map<StoryRhythm["kind"], number>();
  return targets.map((target, index) => {
    if (!profiles.length || !Number.isSafeInteger(target) || target < 3 || target > MAX_STORY_PANELS) return [];
    const source = index % profiles.length;
    return (profiles[source] ?? []).map(cue => {
      const variation = repetitions.get(cue.kind) ?? 0;
      repetitions.set(cue.kind, variation + 1);
      return { ...cue, source, mark: { kind: cue.kind, scene: cue.scene, variation } };
    });
  });
}
