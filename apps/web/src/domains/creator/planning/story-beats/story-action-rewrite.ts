import "./story-production-i18n";
import { z } from "zod";
import type { PlotrDocumentState } from "./story-beat-types";
import { storyImageFingerprint } from "./story-image-generation";
import { translateNow as t } from "@/shared/lib/i18n";
import { requestStoryProductionJson } from "./story-production-request";

const rowSchema = z.object({ cutId: z.string().min(1).max(256), actionSummary: z.string().trim().min(1).max(5_000) }).strict();
const responseSchema = z.object({ actions: z.array(rowSchema).min(1).max(200), analysis: z.string().trim().min(1).max(5_000) }).strict();
export interface StoryActionRewriteCandidate {
  readonly inputFingerprint: string;
  readonly cutIds: readonly string[];
  readonly actions: readonly z.infer<typeof rowSchema>[];
  readonly analysis: string;
}

function actionContext(document: PlotrDocumentState, cutIds: readonly string[]) {
  if (!cutIds.length || cutIds.length > 200 || new Set(cutIds).size !== cutIds.length) throw new Error(t("storyProduction.selectOneTo200DistinctPanels"));
  const cuts = cutIds.map((id) => {
    const cut = document.cuts.find((entry) => entry.id === id);
    if (!cut) throw new Error(t("storyProduction.aSelectedPanelIsNoLongerAvailable"));
    return { id, sceneTitle: cut.sceneTitle, actionSummary: cut.actionSummary, dialogues: cut.dialogues, locationName: cut.locationName, compositionBrief: cut.compositionBrief };
  });
  return { projectId: document.projectId, cuts };
}
export function storyActionRewriteFingerprint(document: PlotrDocumentState, cutIds: readonly string[]): string { return storyImageFingerprint(actionContext(document, cutIds)); }

export function parseStoryActionRewrite(value: unknown, document: PlotrDocumentState, cutIds: readonly string[]): StoryActionRewriteCandidate {
  const context = actionContext(document, cutIds);
  const response = responseSchema.safeParse(value);
  if (!response.success || response.data.actions.length !== cutIds.length || response.data.actions.some((action, index) => action.cutId !== cutIds[index])) {
    throw new Error(t("storyProduction.theActionRewriteDoesNotMatchTheSelectedPanels"));
  }
  return { ...response.data, cutIds: [...cutIds], inputFingerprint: storyImageFingerprint(context) };
}

export async function requestStoryActionRewrite(document: PlotrDocumentState, cutIds: readonly string[], instruction: string, signal: AbortSignal): Promise<StoryActionRewriteCandidate> {
  if (!instruction.trim()) throw new Error(t("storyProduction.enterInstructionsForRewritingTheAction"));
  const context = actionContext(document, cutIds);
  const result = await requestStoryProductionJson("선택한 컷의 행동 지문만 고친다. 대사·화자·장소·컷 ID와 순서는 바꾸지 않는다. JSON {actions:[{cutId,actionSummary}],analysis}만 반환한다. 모든 선택 컷을 같은 순서로 한 번씩 반환한다. analysis에는 실제 변경 근거를 적는다.", { ...context, instruction: instruction.trim().slice(0, 3_000) }, signal);
  return parseStoryActionRewrite(result, document, cutIds);
}

export function applyStoryActionRewrite(document: PlotrDocumentState, candidate: StoryActionRewriteCandidate): PlotrDocumentState {
  if (storyActionRewriteFingerprint(document, candidate.cutIds) !== candidate.inputFingerprint) throw new Error(t("storyProduction.theSelectedPanelsChangedTheActionRewriteWasNot"));
  const validated = parseStoryActionRewrite({ actions: candidate.actions, analysis: candidate.analysis }, document, candidate.cutIds);
  const actions = new Map(validated.actions.map((action) => [action.cutId, action.actionSummary]));
  return { ...document, cuts: document.cuts.map((cut) => actions.has(cut.id) ? { ...cut, actionSummary: actions.get(cut.id) ?? cut.actionSummary } : cut) };
}
