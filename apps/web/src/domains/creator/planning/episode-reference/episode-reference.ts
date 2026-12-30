import type { CliffhangerKind } from "../../storyworld/reverse-analysis/reverse-analysis-types";
import { MAX_STORY_CHAPTERS } from "../story-adaptation";
import { distributeExtraPanels, MAX_STORY_PANELS } from "../story-panel-count";
import type { StoryRhythm } from "../story-rhythm";
import type { StoryMotif } from "../story-prop-thread";

/** 이 화면을 떠나면 버린다. 원문, OCR 문장, 이미지 주소는 분석 결과에도 남기지 않는다. */
export interface ReferencePanel {
  readonly number: number;
  /** 빈 컷 표시와 지문이 있는 컷을 구분한다. 이미지의 글자 인식 결과로 채우지 않는다. */
  readonly written?: boolean;
  readonly cues?: readonly string[];
  readonly dialogue?: number;
  readonly characters?: number;
  readonly height?: number;
  readonly gap?: number;
  readonly uncertain?: boolean;
}

export interface ReferencePage {
  readonly name: string;
  readonly count: number;
  readonly uncertain: number;
  readonly unresolved: number;
  readonly ocr?: "failed" | "dimensions" | {
    readonly bubbles: number;
    readonly unplaced: number;
    readonly skippedVertical: number;
    readonly skippedEmpty: number;
    readonly freeText: number;
    readonly weak: number;
  };
}

export interface ScriptPanelMatch {
  readonly script: number;
  readonly image: number;
  readonly lines: number;
}

export interface SplitDialogueCandidate {
  readonly script: number;
  readonly image: number;
  readonly bubbles: number;
}

/** 비교 결과에 대사, OCR 원문 또는 대조용 문자열을 넣지 않는다. */
export interface ScriptComparison {
  readonly unit: "panel" | "line";
  readonly count: number;
  readonly dialogue?: {
    readonly matches: readonly ScriptPanelMatch[];
    /** 확정한 대사 수에 더하지 않고, 검토할 대사 안에서 따로 표시한다. */
    readonly splits?: readonly SplitDialogueCandidate[];
    readonly repeated: number;
    readonly unmatched: number;
    readonly excluded: number;
  };
}

export interface ReferenceEpisode {
  readonly title: string;
  readonly panels: readonly ReferencePanel[];
  readonly count: number;
  readonly check: boolean;
  readonly missingPages?: boolean;
  readonly script?: {
    readonly episodeNumber?: number;
    readonly unnumberedCues: readonly string[];
    readonly marked: boolean;
    readonly scenes: number;
    readonly dialogue: number;
    readonly speakers: number;
    readonly ending?: CliffhangerKind;
    readonly omitted: boolean;
    readonly numberingIssue: boolean;
  };
  readonly pages?: readonly ReferencePage[];
  readonly comparison?: ScriptComparison;
}

export type ReferenceMethod = "cycle" | "median" | "budget";

export interface ReferenceSelection {
  readonly rhythm?: readonly (StoryRhythm | undefined)[];
  readonly targets?: readonly number[];
  readonly repeat?: readonly number[];
  readonly motif?: StoryMotif;
}

export function panelPeak(panels: readonly ReferencePanel[], field: "characters" | "gap" | "height") {
  let peak: ReferencePanel | undefined;
  for (const panel of panels) {
    if ((panel[field] ?? 0) > (peak?.[field] ?? 0)) peak = panel;
  }
  return peak;
}

/** 남은 분량을 비례 배분한다. 상한에 걸린 화의 초과분은 나머지 화에 다시 나눈다. */
function fitBudget(weights: readonly number[], budget: number) {
  if (!Number.isSafeInteger(budget) || budget < weights.length || budget > weights.length * MAX_STORY_PANELS) return null;
  const assigned = weights.map(() => 0);
  let remaining = budget;
  let available = weights.map((_, i) => i);
  while (available.length) {
    const extra = distributeExtraPanels(available.map(i => weights[i] ?? 1), remaining - available.length);
    const overflow = available.filter((_, i) => (extra[i] ?? 0) >= MAX_STORY_PANELS);
    if (!overflow.length) {
      available.forEach((index, i) => { assigned[index] = 1 + (extra[i] ?? 0); });
      break;
    }
    const full = new Set(overflow);
    for (const index of full) {
      assigned[index] = MAX_STORY_PANELS;
      remaining -= MAX_STORY_PANELS;
    }
    available = available.filter(i => !full.has(i));
  }
  return assigned;
}

/** 가져온 화는 위치를 유지하되 분량 배분에서는 뺀다. 0은 기획을 유지하는 자리다. */
export function referenceTargets(
  values: readonly number[], count: number, reserved: ReadonlySet<number>, method: ReferenceMethod, budget?: number,
): readonly number[] | null {
  if (!values.length || values.length > MAX_STORY_CHAPTERS || !Number.isSafeInteger(count) || count < 1 || count > MAX_STORY_CHAPTERS
    || values.some(n => !Number.isSafeInteger(n) || n < 1 || n > MAX_STORY_PANELS)) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const typical = Math.round(((sorted[mid] ?? 0) + (sorted[Math.floor((sorted.length - 1) / 2)] ?? 0)) / 2);
  const pattern = Array.from({ length: count }, (_, i) =>
    reserved.has(i) ? 0 : method === "median" ? typical : values[i % values.length] ?? 0);
  const weights = pattern.filter(n => n > 0);
  if (!weights.length) return null;
  if (method !== "budget") return pattern;
  const allocation = fitBudget(weights, budget ?? 0);
  if (!allocation) return null;
  let index = 0;
  return pattern.map(value => value ? allocation[index++] ?? 0 : 0);
}
