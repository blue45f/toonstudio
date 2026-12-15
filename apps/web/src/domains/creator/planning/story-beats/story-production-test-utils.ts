import { createPlotrDocumentFromTemplate } from "./story-beat-device-store";
import type { PlotrCutCard, PlotrDocumentState, StoryCutImage } from "./story-beat-types";

export const storyProductionPng = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j+XcAAAAASUVORK5CYII=";
export const storyProductionImage: StoryCutImage = { dataUrl: storyProductionPng, width: 1, height: 1, model: "fixture", prompt: "original", inputFingerprint: "a".repeat(64), createdAtIso: "2026-12-10T00:00:00Z" };
export function storyProductionDocument(): PlotrDocumentState {
  const document = createPlotrDocumentFromTemplate("production-contract", "rofan");
  return { ...document, assets: [], cuts: document.cuts.slice(0, 2).map((cut, index) => ({ ...cut, id: `panel-${index + 1}`, orderIndex: index, referencedAssetIds: [], generatedImage: storyProductionImage, bubblesApplied: false, sfxText: "" })) };
}
export function requireStoryProductionCut(document: PlotrDocumentState, index = 0): PlotrCutCard {
  const cut = document.cuts[index]; if (!cut) throw new Error("Missing fixture panel"); return cut;
}
