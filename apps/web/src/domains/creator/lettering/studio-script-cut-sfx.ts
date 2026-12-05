import type { DialogueElementLike } from "./studio-dialogue-batch";
import type { ViewportSafeRect } from "./studio-bubble-viewport-tail-snap";
import type { ParsedScriptCut, ScriptPanelSeedBinding, SeedPanelsFromScriptOptions } from "./studio-script-to-panels-seed";
import { buildKonvaCurvedSfxElement } from "./studio-sfx-shot-curve-seed";

export function applyScriptCutSfx(
  cut: ParsedScriptCut,
  frameElementId: string,
  frame: ViewportSafeRect,
  options: SeedPanelsFromScriptOptions,
  elements: DialogueElementLike[],
  dialogueBindings: ScriptPanelSeedBinding["dialogueBindings"][number][],
): void {
  const effectIds = new Set(dialogueBindings.filter((item) => item.kind === "sfx").map((item) => item.elementId));
  const occupiedBoxes = elements.flatMap((element) => element.frameId === frameElementId && !effectIds.has(element.id)
    && element.x != null && element.y != null && element.width != null && element.height != null
    ? [{ x: element.x, y: element.y, width: element.width, height: element.height }] : []);
  const addEffect = (elementId: string, rawSfxText?: string, order?: number) => {
    const effect = buildKonvaCurvedSfxElement({
      elementId, frameElementId, frame, occupiedBoxes, rawSfxText, order,
      cutNumber: cut.cutNumber,
      presetId: options.sfxPresetByCut?.[cut.cutNumber],
      overrideShape: options.sfxShapeByCut?.[cut.cutNumber],
      recommendationInput: { directionNote: cut.directionNote, actionDirectionKo: cut.actionLines.join(" "), dialogueText: rawSfxText },
    });
    if (effect.x != null && effect.y != null && effect.width != null && effect.height != null) {
      occupiedBoxes.push({ x: effect.x, y: effect.y, width: effect.width, height: effect.height });
    }
    return effect;
  };
  dialogueBindings.forEach((binding, index) => {
    if (binding.kind !== "sfx") return;
    const elementIndex = elements.findIndex((element) => element.id === binding.elementId);
    if (elementIndex < 0) return;
    const effect = addEffect(binding.elementId, binding.seededText, elements[elementIndex]?.order);
    elements[elementIndex] = effect;
    dialogueBindings[index] = {
      ...binding, seededTextPath: effect.textPath, seededX: effect.x ?? binding.seededX, seededY: effect.y ?? binding.seededY,
    };
  });
  if (effectIds.size === 0 && options.sfxPresetByCut?.[cut.cutNumber]) {
    elements.push(addEffect(`${frameElementId}-sfx-${cut.cutNumber}`));
  }
}
