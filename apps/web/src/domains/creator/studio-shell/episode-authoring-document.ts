import { useReducer } from "react";
import { z } from "zod";

import {
  generateTooningEpisodePlan, updatePlanCut,
  TOONING_BACKGROUNDS, TOONING_BUBBLE_STYLES, TOONING_CAMERAS, TOONING_CHARACTERS,
  TOONING_EXPRESSIONS, TOONING_GENRES, TOONING_POSES, TOONING_SFX_PRESETS, TOONING_TONES,
  type TooningEpisodePlan, type TooningStoryPlanInput,
} from "./quick-episode-allinone-engine";

const catalogId = <T extends string>(catalog: readonly { readonly id: T }[]) =>
  z.custom<T>((value) => typeof value === "string" && catalog.some((item) => item.id === value));
export const EPISODE_BACKUP_MAX_BYTES = 1_000_000;
const text = z.string();
const cutSchema = z.object({
  cutNumber: z.number().int().min(1).max(8),
  characterId: catalogId(TOONING_CHARACTERS),
  speakerPosition: z.enum(["left", "center", "right"]),
  poseId: catalogId(TOONING_POSES), expressionId: catalogId(TOONING_EXPRESSIONS),
  cameraId: catalogId(TOONING_CAMERAS), backgroundId: catalogId(TOONING_BACKGROUNDS),
  dialogueKo: text, dialogueEn: text,
  bubbleStyle: catalogId(TOONING_BUBBLE_STYLES), sfxId: catalogId(TOONING_SFX_PRESETS),
  customEdited: z.boolean(),
});
const planSchema = z.object({
  episodeTitleKo: text, episodeTitleEn: text, keywordKo: text, keywordEn: text,
  genreId: catalogId(TOONING_GENRES), toneId: catalogId(TOONING_TONES),
  cutCount: z.union([z.literal(4), z.literal(6), z.literal(8)]),
  speakers: z.array(z.object({
    slotIndex: z.number().int().min(0).max(2), characterId: catalogId(TOONING_CHARACTERS),
  })).min(2).max(3),
  cuts: z.array(cutSchema).min(4).max(8),
}).refine((plan) => plan.cuts.length === plan.cutCount
  && plan.cuts.every((cut, index) => cut.cutNumber === index + 1)
  && plan.speakers.every((speaker, index) => speaker.slotIndex === index));
const documentSchema = z.object({ schema: z.literal("toonstudio.episode-authoring/1"), plan: planSchema });

/** 자동 제안만 새로 만들고 사용자가 고친 컷은 정확히 보존한다. */
export function regenerateEpisodePlan(
  previous: TooningEpisodePlan,
  input: TooningStoryPlanInput,
): TooningEpisodePlan {
  const next = generateTooningEpisodePlan(input);
  return {
    ...next,
    cuts: next.cuts.map((fresh) => {
      const edited = previous.cuts.find((cut) => cut.cutNumber === fresh.cutNumber && cut.customEdited);
      return edited ? { ...edited, beatStage: fresh.beatStage, beatLabelKo: fresh.beatLabelKo, beatLabelEn: fresh.beatLabelEn } : fresh;
    }),
  };
}

export function serializeEpisodeDocument(plan: TooningEpisodePlan): string {
  const source = JSON.stringify({ schema: "toonstudio.episode-authoring/1", plan }, null, 2);
  if (new TextEncoder().encode(source).byteLength > EPISODE_BACKUP_MAX_BYTES) throw new Error("계획 파일은 1MB 이하여야 해요.");
  return source;
}

export function parseEpisodeDocument(source: string): TooningEpisodePlan {
  if (new TextEncoder().encode(source).byteLength > EPISODE_BACKUP_MAX_BYTES) throw new Error("계획 파일은 1MB 이하여야 해요.");
  const parsed = documentSchema.safeParse(JSON.parse(source));
  if (!parsed.success) throw new Error("지원하는 에피소드 계획 파일이 아니거나 컷 정보가 손상되었어요.");
  const saved = parsed.data.plan;
  let plan = generateTooningEpisodePlan(saved);
  // 외부 파일의 좌표·파생 레이아웃을 신뢰하지 않고 현재 배치 엔진으로 다시 계산한다.
  for (const cut of saved.cuts) plan = updatePlanCut(plan, cut.cutNumber, cut);
  return { ...plan, episodeTitleKo: saved.episodeTitleKo, episodeTitleEn: saved.episodeTitleEn };
}

export interface EpisodeHistory {
  readonly present: TooningEpisodePlan;
  readonly past: readonly TooningEpisodePlan[];
  readonly future: readonly TooningEpisodePlan[];
}
type PlanUpdate = TooningEpisodePlan | ((previous: TooningEpisodePlan) => TooningEpisodePlan);
type HistoryAction = { readonly type: "edit"; readonly update: PlanUpdate } | { readonly type: "undo" | "redo" };

export function reduceEpisodeHistory(state: EpisodeHistory, action: HistoryAction): EpisodeHistory {
  if (action.type === "undo") {
    const previous = state.past.at(-1);
    return previous ? { present: previous, past: state.past.slice(0, -1), future: [state.present, ...state.future] } : state;
  }
  if (action.type === "redo") {
    const next = state.future[0];
    return next ? { present: next, past: [...state.past, state.present], future: state.future.slice(1) } : state;
  }
  if (action.type !== "edit") return state;
  const next = typeof action.update === "function" ? action.update(state.present) : action.update;
  if (next === state.present) return state;
  return { present: next, past: [...state.past.slice(-49), state.present], future: [] };
}

export function useEpisodeHistory(initial: () => TooningEpisodePlan) {
  const [history, dispatch] = useReducer(reduceEpisodeHistory, undefined, () => ({ present: initial(), past: [], future: [] }));
  return {
    plan: history.present,
    setPlan: (update: PlanUpdate) => dispatch({ type: "edit", update }),
    canUndo: history.past.length > 0, canRedo: history.future.length > 0,
    undo: () => dispatch({ type: "undo" }), redo: () => dispatch({ type: "redo" }),
  };
}

export function downloadEpisodeText(content: string, filename: string, mime = "application/json"): void {
  const url = URL.createObjectURL(new Blob([content], { type: `${mime};charset=utf-8` }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  try { anchor.click(); } finally { anchor.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
}
