import { createConsistencyAsset } from "./story-beat-consistency-and-batch";
import { extractConsistencyAssetsFromScript } from "./story-beat-genre-templates";
import { analyzeScriptToCutsWithDepth } from "./story-hand-drawn-conti-analysis";
import type { PlotrDocumentState, StoryScriptAnalysisDepth } from "./story-beat-types";

export interface CompiledSpatialBranchDraft {
  compiledScript: string;
  extractedAssets: readonly {
    name: string;
    category: Parameters<typeof createConsistencyAsset>[1]["category"];
    visualNote: string;
    imageDataUrl?: string;
  }[];
  cutDrafts: readonly { imageDataUrl?: string }[];
  summaryKo: string;
}

export function compileSpatialBranchIntoStoryDocument(
  prev: PlotrDocumentState,
  compiled: CompiledSpatialBranchDraft,
  analysisDepth: StoryScriptAnalysisDepth,
): PlotrDocumentState {
  let mergedAssets = extractConsistencyAssetsFromScript(compiled.compiledScript, prev.assets);
  for (const draftAsset of compiled.extractedAssets) {
    const existing = mergedAssets.find(
      (a) => a.name.trim() === draftAsset.name.trim() && a.category === draftAsset.category,
    );
    if (!existing) {
      mergedAssets = createConsistencyAsset(mergedAssets, {
        category: draftAsset.category,
        name: draftAsset.name,
        visualNote: draftAsset.visualNote,
        costumeOrMaterial: draftAsset.visualNote,
        referenceImageDataUrl: draftAsset.imageDataUrl,
      });
    }
  }
  const analyzed = analyzeScriptToCutsWithDepth({
    doc: { ...prev, rawScript: compiled.compiledScript, assets: mergedAssets },
    depth: analysisDepth,
  });
  const withNodeImages = analyzed.cuts.map((cut, idx) => {
    const nodeImg = compiled.cutDrafts[idx]?.imageDataUrl;
    return nodeImg && !cut.contiSketchDataUrl ? { ...cut, contiSketchDataUrl: nodeImg } : cut;
  });
  return {
    ...prev,
    rawScript: compiled.compiledScript,
    assets: analyzed.assets,
    cuts: withNodeImages,
  };
}
