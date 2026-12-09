import type { PlotrCutCard } from "./plotr-types";
import { retimeStoryCuts } from "./plotr-script-cut-engine";

export function reconcileStoryCuts(previous: readonly PlotrCutCard[], parsed: readonly PlotrCutCard[]): readonly PlotrCutCard[] {
  const originals = new Map(previous.map((cut) => [cut.id, cut]));
  return retimeStoryCuts(parsed.map((cut) => {
    const old = originals.get(cut.id);
    if (!old) return cut;
    const sameSource = old.scriptSource !== undefined && old.scriptSource === cut.scriptSource;
    return {
      ...cut,
      ...(sameSource ? { dialogues: old.dialogues, cameraShot: old.cameraShot, cameraSide: old.cameraSide, compositionBrief: old.compositionBrief,
        durationSec: old.durationSec, framingPreset: old.framingPreset, lightingMood: old.lightingMood, blocking3d: old.blocking3d,
        effectLine: old.effectLine, sfxText: old.sfxText, cameraMoveCue: old.cameraMoveCue } : {}),
      bubblesApplied: old.bubblesApplied, generatedImage: old.generatedImage,
      sourceImages: old.sourceImages, referenceCutIds: old.referenceCutIds,
      referencedAssetIds: [...new Set([...old.referencedAssetIds, ...cut.referencedAssetIds])],
      renderReady: Boolean(old.generatedImage),
    };
  }), false);
}
