import "./story-production-i18n";
import { z } from "zod";
import type { PlotrDocumentState } from "./story-beat-types";
import { storyImageFingerprint } from "./story-image-generation";
import { translateNow as t } from "@/shared/lib/i18n";
import { requestStoryProductionJson } from "./story-production-request";
import { STORY_PANEL_WEIGHT_LIMITS } from "./story-image-crop";

const rowSchema = z.object({ cutId: z.string().min(1).max(256), heightWeight: z.number().finite().min(STORY_PANEL_WEIGHT_LIMITS.min).max(STORY_PANEL_WEIGHT_LIMITS.max), reason: z.string().trim().min(1).max(500) }).strict();
const responseSchema = z.object({ panels: z.array(rowSchema).min(1).max(200) }).strict();
export interface StoryPanelLayoutCandidate {
  readonly inputFingerprint: string;
  readonly panels: readonly z.infer<typeof rowSchema>[];
}

function layoutContext(document: PlotrDocumentState) {
  return { projectId: document.projectId, format: document.format, panels: document.cuts.map((cut) => ({ id: cut.id, action: cut.actionSummary, dialogue: cut.dialogues,
    tension: cut.tensionScore, heightWeight: cut.panelHeightWeight ?? 1, crop: cut.imageCrop,
    width: cut.generatedImage?.width, height: cut.generatedImage?.height })) };
}
export function storyPanelLayoutFingerprint(document: PlotrDocumentState): string { return storyImageFingerprint(layoutContext(document)); }

export function parseStoryPanelLayout(value: unknown, document: PlotrDocumentState): StoryPanelLayoutCandidate {
  const response = responseSchema.safeParse(value);
  if (!response.success || response.data.panels.length !== document.cuts.length || response.data.panels.some((panel, index) => panel.cutId !== document.cuts[index]?.id)) {
    throw new Error(t("storyProduction.thePanelOrderCountOrProposedHeightsAreInvalid"));
  }
  return { inputFingerprint: storyPanelLayoutFingerprint(document), panels: response.data.panels };
}

export async function requestStoryPanelLayout(document: PlotrDocumentState, instruction: string, signal: AbortSignal): Promise<StoryPanelLayoutCandidate> {
  if (!document.cuts.length || document.cuts.length > 200) throw new Error(t("storyProduction.layoutSuggestionsSupportOneTo200Panels"));
  const result = await requestStoryProductionJson("세로 콘티의 리듬을 제안한다. panels의 순서와 ID를 그대로 유지한다. JSON {panels:[{cutId,heightWeight,reason}]}을 반환한다. heightWeight는 원본 종횡비로 계산한 컷 높이의 0.25~4배다. 내용·대사·컷 개수를 바꾸지 않는다.", { ...layoutContext(document), instruction: instruction.trim().slice(0, 3_000) }, signal);
  return parseStoryPanelLayout(result, document);
}

export function applyStoryPanelLayout(document: PlotrDocumentState, candidate: StoryPanelLayoutCandidate): PlotrDocumentState {
  if (storyPanelLayoutFingerprint(document) !== candidate.inputFingerprint) throw new Error(t("storyProduction.thePanelsChangedRequestANewLayoutSuggestionBefore"));
  const validated = parseStoryPanelLayout({ panels: candidate.panels }, document);
  const weights = new Map(validated.panels.map((panel) => [panel.cutId, panel.heightWeight]));
  return { ...document, cuts: document.cuts.map((cut) => ({ ...cut, panelHeightWeight: weights.get(cut.id) ?? 1 })) };
}
