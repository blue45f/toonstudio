import { clueSubplots } from "./story-clue-subplots";
import type { StoryDirection } from "./story-continuation";
import { relationshipSubplots } from "./story-relationship-subplots";
import { reversalSubplots } from "./story-reversal-subplots";

export type SceneTurn = readonly [title: string, action: string, dialogue: string, closing: string];
export type StoryThread = readonly [SceneTurn, SceneTurn, SceneTurn, SceneTurn, SceneTurn];

interface Subplot {
  readonly cues: readonly string[];
  readonly ko: StoryThread;
  readonly en: StoryThread;
}

const catalog: Record<StoryDirection, readonly Subplot[]> = {
  clue: clueSubplots, relationship: relationshipSubplots, reversal: reversalSubplots,
};

const particle = /(?:으로부터|에서부터|에서도|으로는|으로|에서|에는|까지|부터|처럼|만큼|하고|이랑|랑|에|엔|이|가|을|를|으로도|로|은|는|도|만|의|와|과)$/u;

const knownCues = new Set(Object.values(catalog).flatMap(stories => stories.flatMap(story => story.cues)));

export function isStoryParticle(ending: string) {
  return Boolean(ending) && ending.replace(particle, "") === "";
}

/** 원문 대신 연출 목록에 있는 단어만 돌려준다. 화자의 이름과 위치 추정치는 호출 쪽에서 제외한다. */
export function readSubplotCues(text: string): readonly string[] {
  const cues = new Set<string>();
  for (const word of text.toLowerCase().match(/[가-힣]+|[a-z]+/gu) ?? []) {
    const cue = knownCues.has(word) ? word : word.replace(particle, "");
    if (knownCues.has(cue)) cues.add(cue);
  }
  return [...cues];
}

/** 5단계 중 앞뒤 사건을 남기고, 직접 쓴 사건과 저장한 기획을 제외한 자리에만 놓는다. */
export function placeStoryThread(story: StoryThread, count: number, reserved: ReadonlySet<number>, payoffAt?: number) {
  const slots = new Map<number, SceneTurn>();
  // 회수 위치를 지정했을 때는 다른 화로 옮기지 않는다. 한 화만 남으면 그 자리에서 바로 답을 보여 준다.
  if (payoffAt !== undefined && (!Number.isSafeInteger(payoffAt) || payoffAt < 0 || payoffAt >= count || reserved.has(payoffAt))) return slots;
  const length = payoffAt === undefined ? count : payoffAt + 1;
  const open = Array.from({ length }, (_, i) => i).filter(i => !reserved.has(i));
  if (!open.length) return slots;
  if (payoffAt !== undefined && open.length === 1) return slots.set(payoffAt, story[4]);
  const beats = [[0], [0, 4], [0, 2, 4], [0, 2, 3, 4]][open.length - 1] ?? [0, 1, 2, 3, 4];
  beats.forEach((index, i) => {
    const target = open[open.length <= 5 ? i : Math.round(i * (open.length - 1) / 4)];
    const turn = story[index];
    if (target !== undefined && turn) slots.set(target, turn);
  });
  return slots;
}

/** 앞 화에서 실제로 언급된 소재를 찾는다. ‘우산동’처럼 다른 단어의 일부는 단서로 쓰지 않는다. */
export function matchSubplot(direction: StoryDirection, ko: boolean, clues: readonly string[]): StoryThread | undefined {
  const choices = catalog[direction];
  for (const text of clues) {
    const words = text.toLowerCase().match(/[가-힣]+|[a-z]+/gu) ?? [];
    for (const word of words.reverse()) {
      const noun = word.replace(particle, "");
      const match = choices.find(item => item.cues.includes(word) || item.cues.includes(noun));
      if (match) return ko ? match.ko : match.en;
    }
  }
  return undefined;
}

export function availableSubplots(direction: StoryDirection, ko: boolean) {
  return catalog[direction].map(story => ko ? story.ko : story.en);
}

/** 두세 화만 비면 발단과 해결을 남긴다. 여섯 화는 네 화와 두 화로 나눠 새 사건이 도중에 끊기지 않게 한다. */
function fitSubplot(story: StoryThread, room: number): readonly SceneTurn[] {
  if (room === 1) return [story[0]];
  if (room === 2) return [story[0], story[3]];
  if (room === 3) return [story[0], story[1], story[3]];
  if (room === 4 || room === 6) return story.slice(0, 4);
  return story;
}

interface IntervalOptions {
  readonly opening: string;
  readonly prior: readonly string[];
  readonly reserved: ReadonlySet<number>;
}

/** 작가가 지정한 사건과 주요 장면 사이에만 짧은 이야기를 넣는다. 이미 본 장면은 다시 꺼내지 않는다. */
export function fillIntervals(
  slots: readonly (SceneTurn | undefined)[], { opening, prior, reserved }: IntervalOptions,
  singles: readonly SceneTurn[], stories: readonly StoryThread[],
): SceneTurn[] {
  const assigned = slots.filter(turn => turn !== undefined);
  if (assigned.length === slots.length) return assigned;
  const used = new Set([...prior, opening, ...assigned.map(turn => turn[3])]);
  const available = (turn: SceneTurn) => !used.has(turn[1]) && !used.has(turn[3]);
  const previous = singles.findIndex(turn => turn[3] === opening);
  const independent = [...singles.slice(previous + 1), ...singles.slice(0, previous + 1)].filter(available);
  const blocks: StoryThread[] = [];
  const spare: SceneTurn[] = [];
  for (const story of stories) {
    if (story.every(available)) blocks.push(story);
    else spare.push(...story.filter(available));
  }
  const short = slots.length - assigned.length <= independent.length;
  const result: SceneTurn[] = [];
  while (result.length < slots.length) {
    const index = result.length;
    const preset = slots[index];
    if (preset) {
      result.push(preset);
      continue;
    }
    let room = 1;
    // 지정한 사건에는 다른 이야기에서 떼어 온 소품이나 결말을 붙이지 않는다.
    if (reserved.has(index)) {
      const turn = independent.shift() ?? singles[index % singles.length];
      if (!turn) return [];
      result.push(turn);
      continue;
    }
    if (!short) {
      while (index + room < slots.length && !slots[index + room] && !reserved.has(index + room)) room++;
    }
    const story = room > 1 || !independent.length ? blocks.shift() : undefined;
    if (story) {
      const next = fitSubplot(story, room);
      result.push(...next);
      spare.push(...story.filter(turn => !next.includes(turn)));
    } else {
      const turn = independent.shift() ?? spare.shift();
      if (!turn) return [];
      result.push(turn);
    }
  }
  return result;
}
