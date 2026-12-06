import type { ViewportSafeRect } from "./studio-bubble-viewport-tail-snap";
import {
  buildKonvaGutterTransitionElement,
  recommendCutGutterTransition,
} from "./studio-cut-gutter-transition-seed";
import {
  buildKonvaLightingAtmosphereElement,
  enforceCutAtmosphereContrastOnElements,
  recommendCutLightingAtmosphere,
} from "./studio-cut-lighting-atmosphere-seed";
import {
  buildSlantQuadPoints,
  enforceSlantSafeChildInsets,
  recommendCutPanelSlantAndGutter,
  resolveSeedCutGutterPx,
} from "./studio-cut-panel-slant-gutter-seed";
import type { DialogueElementLike } from "./studio-dialogue-batch";
import { buildKonvaKineticLinesElement } from "./studio-kinetic-lines-seed";
import type {
  ParsedScriptCut,
  ScriptPanelSeedBinding,
  SeedPanelsFromScriptOptions,
} from "./studio-script-to-panels-seed";
import { buildKonvaCurvedSfxElement } from "./studio-sfx-shot-curve-seed";

export function applyScriptCutSfx(
  cut: ParsedScriptCut,
  frameElementId: string,
  frame: ViewportSafeRect,
  options: SeedPanelsFromScriptOptions,
  elements: DialogueElementLike[],
  dialogueBindings: ScriptPanelSeedBinding["dialogueBindings"][number][],
  totalCuts = 1,
): void {
  const effectIds = new Set(
    dialogueBindings.filter((item) => item.kind === "sfx").map((item) => item.elementId),
  );
  const occupiedBoxes = elements.flatMap((element) =>
    element.frameId === frameElementId &&
    !effectIds.has(element.id) &&
    element.x != null &&
    element.y != null &&
    element.width != null &&
    element.height != null
      ? [{ x: element.x, y: element.y, width: element.width, height: element.height }]
      : [],
  );
  const addEffect = (elementId: string, rawSfxText?: string, order?: number) => {
    const effect = buildKonvaCurvedSfxElement({
      elementId,
      frameElementId,
      frame,
      occupiedBoxes,
      rawSfxText,
      order,
      cutNumber: cut.cutNumber,
      presetId: options.sfxPresetByCut?.[cut.cutNumber],
      overrideShape: options.sfxShapeByCut?.[cut.cutNumber],
      recommendationInput: {
        directionNote: cut.directionNote,
        actionDirectionKo: cut.actionLines.join(" "),
        dialogueText: rawSfxText,
      },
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
      ...binding,
      seededTextPath: effect.textPath,
      seededX: effect.x ?? binding.seededX,
      seededY: effect.y ?? binding.seededY,
    };
  });
  if (effectIds.size === 0 && options.sfxPresetByCut?.[cut.cutNumber]) {
    elements.push(addEffect(`${frameElementId}-sfx-${cut.cutNumber}`));
  }

  const primaryDialogue = cut.dialogues.find((d) => d.kind !== "sfx");
  const baseGutterPx = Math.max(80, Math.round(options.gutterPx ?? 220));
  const resolvedGutter = resolveSeedCutGutterPx(cut, totalCuts, options, baseGutterPx);

  const explicitSlantPreset = options.slantPresetByCut?.[cut.cutNumber];
  const shouldApplySlant =
    explicitSlantPreset !== undefined || options.autoPanelSlantGutter === true;

  if (shouldApplySlant) {
    const slantRec = recommendCutPanelSlantAndGutter({
      cutNumber: cut.cutNumber,
      totalCuts,
      directionNote: cut.directionNote,
      actionDirectionKo: cut.actionLines.join(" "),
      dialogueKind: primaryDialogue?.kind,
      dialogueText: cut.dialogues.map((d) => d.text).join(" "),
    });
    const resolvedSlant = explicitSlantPreset ?? slantRec.presetId;
    const quadPoints = buildSlantQuadPoints(frame.width, frame.height, resolvedSlant);
    const frameIdx = elements.findIndex((el) => el.id === frameElementId);
    if (frameIdx >= 0) {
      const prevFrame = elements[frameIdx]!;
      elements[frameIdx] = {
        ...prevFrame,
        slantPresetId: resolvedSlant,
        gutterAfterPx: resolvedGutter,
        ...(quadPoints ? { points: quadPoints } : {}),
      };
    }
    if (quadPoints) {
      const insetResult = enforceSlantSafeChildInsets({
        frame,
        frameElementId,
        points: quadPoints,
        elements,
        canvasWidth: options.canvasWidth ?? 720,
      });
      if (insetResult.adjustedCount > 0) {
        elements.splice(0, elements.length, ...insetResult.elements);
        const byId = new Map(elements.map((el) => [el.id, el]));
        dialogueBindings.forEach((binding, bIdx) => {
          const updated = byId.get(binding.elementId);
          if (!updated) return;
          dialogueBindings[bIdx] = {
            ...binding,
            seededX: updated.x ?? binding.seededX,
            seededY: updated.y ?? binding.seededY,
            ...(updated.tailDirection ? { seededTailDirection: updated.tailDirection } : {}),
            ...(typeof updated.tailXRatio === "number" ? { seededTailXRatio: updated.tailXRatio } : {}),
            ...(typeof updated.tailHeight === "number" ? { seededTailHeight: updated.tailHeight } : {}),
          };
        });
      }
    }
  }

  const explicitKineticPreset = options.kineticPresetByCut?.[cut.cutNumber];
  const shouldApplyKinetic =
    explicitKineticPreset !== undefined
      ? explicitKineticPreset !== "none"
      : options.autoKineticLines === true;

  if (shouldApplyKinetic) {
    const primaryBubble = elements.find(
      (el) => el.frameId === frameElementId && el.type === "bubble",
    );
    const kineticEl = buildKonvaKineticLinesElement({
      elementId: `${frameElementId}-kinetic-${cut.cutNumber}`,
      frameElementId,
      frame,
      occupiedBoxes,
      focalPoint: primaryBubble?.tailAnchorPoint,
      presetOverride: explicitKineticPreset,
      recommendationInput: {
        directionNote: cut.directionNote,
        actionDirectionKo: cut.actionLines.join(" "),
        dialogueKind: primaryDialogue?.kind,
        dialogueText: cut.dialogues.map((d) => d.text).join(" "),
      },
    });
    if (kineticEl) {
      const frameIdx = elements.findIndex((el) => el.id === frameElementId);
      if (frameIdx >= 0) {
        elements.splice(frameIdx + 1, 0, kineticEl);
      } else {
        elements.push(kineticEl);
      }
    }
  }

  const explicitLightingPreset = options.lightingPresetByCut?.[cut.cutNumber];
  const shouldApplyLighting =
    explicitLightingPreset !== undefined
      ? explicitLightingPreset !== "none"
      : options.autoLightingAtmosphere === true;

  if (shouldApplyLighting) {
    const recommendedLighting = recommendCutLightingAtmosphere({
      directionNote: cut.directionNote,
      actionDirectionKo: cut.actionLines.join(" "),
      dialogueKind: primaryDialogue?.kind,
      dialogueText: cut.dialogues.map((d) => d.text).join(" "),
    });
    const resolvedLightingPreset = explicitLightingPreset ?? recommendedLighting.presetId;
    const builtLighting = buildKonvaLightingAtmosphereElement({
      elementId: `${frameElementId}-atmo-${cut.cutNumber}`,
      frameElementId,
      frame,
      presetId: resolvedLightingPreset,
    });
    if (builtLighting.atmosphereElement) {
      const frameIdx = elements.findIndex((el) => el.id === frameElementId);
      if (frameIdx >= 0) {
        elements.splice(frameIdx + 1, 0, builtLighting.atmosphereElement);
      } else {
        elements.push(builtLighting.atmosphereElement);
      }
      const contrasted = enforceCutAtmosphereContrastOnElements({
        frame,
        presetId: resolvedLightingPreset,
        elements,
        frameElementId,
      });
      elements.splice(0, elements.length, ...contrasted.elements);
    }
  }

  const explicitTransition = options.gutterTransitionByCut?.[cut.cutNumber];
  const shouldApplyTransition =
    explicitTransition !== undefined
      ? explicitTransition !== "none"
      : options.autoGutterTransition === true;

  if (shouldApplyTransition) {
    const recommendedTransition = recommendCutGutterTransition({
      cutNumber: cut.cutNumber,
      totalCuts,
      directionNote: cut.directionNote,
      actionDirectionKo: cut.actionLines.join(" "),
      dialogueKind: primaryDialogue?.kind,
      dialogueText: cut.dialogues.map((d) => d.text).join(" "),
    });
    const resolvedTransition = explicitTransition ?? recommendedTransition.presetId;
    const bridgeEl = buildKonvaGutterTransitionElement({
      elementId: `${frameElementId}-gutter-bridge-${cut.cutNumber}`,
      sourceFrameId: frameElementId,
      cutNumber: cut.cutNumber,
      isFinalCut: totalCuts >= 2 && cut.cutNumber === totalCuts,
      frame,
      gutterAfterPx: resolvedGutter,
      canvasWidth: options.canvasWidth ?? 720,
      presetId: resolvedTransition,
    });
    if (bridgeEl) {
      elements.push(bridgeEl);
    }
  }
}
