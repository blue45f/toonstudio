import type { StudioAutoColorHintSeed } from "../studio-auto-color-hints";
import type { StudioAutoColorWorkflowPort, StudioAutoColorWorkflowRecipe } from "./studio-auto-color-workflow-contract";
import { studioAutoColorWorkflowCopy } from "./studio-auto-color-workflow-ui-copy";

export interface StudioAutoColorWorkflowSelection {
  readonly sourceLayerId: string;
  readonly characterKind: "strokes" | "image";
  readonly characterLayerId: string;
  readonly backgroundLayerId: string;
  readonly splitBackground: boolean;
}

export function createStudioAutoColorWorkflowSelection(port?: StudioAutoColorWorkflowPort): StudioAutoColorWorkflowSelection {
  return { sourceLayerId: port?.selectedLayerId ?? "", characterKind: "strokes",
    characterLayerId: "", backgroundLayerId: "", splitBackground: false };
}

export function studioAutoColorWorkflowSelectionKey(selection: StudioAutoColorWorkflowSelection): string {
  return JSON.stringify([selection.sourceLayerId, selection.characterKind,
    selection.characterKind === "image" ? selection.characterLayerId : null,
    selection.splitBackground, selection.splitBackground ? selection.backgroundLayerId : null]);
}

export function studioAutoColorWorkflowSelectionReason(
  selection: StudioAutoColorWorkflowSelection,
  port?: StudioAutoColorWorkflowPort,
): string | null {
  if (!port || !selection.sourceLayerId || (selection.characterKind === "image" && !selection.characterLayerId)) {
    return studioAutoColorWorkflowCopy("unavailable");
  }
  const ids = [selection.sourceLayerId];
  if (selection.characterKind === "image") ids.push(selection.characterLayerId);
  if (selection.splitBackground && selection.backgroundLayerId) ids.push(selection.backgroundLayerId);
  if (new Set(ids).size !== ids.length) return studioAutoColorWorkflowCopy("duplicate");
  for (const id of ids) {
    const source = port.sourceOptions.find(option => option.id === id);
    if (!source) return studioAutoColorWorkflowCopy("unavailable");
    if (source.unavailableReason) return source.unavailableReason;
  }
  return null;
}

export function studioAutoColorWorkflowRecipe(
  selection: StudioAutoColorWorkflowSelection,
  seeds: readonly StudioAutoColorHintSeed[],
  revision: number,
): StudioAutoColorWorkflowRecipe {
  return { sourceLayerId: selection.sourceLayerId,
    character: selection.characterKind === "strokes"
      ? { kind: "strokes", seeds, revision } : { kind: "image", layerId: selection.characterLayerId },
    ...(selection.splitBackground && selection.backgroundLayerId ? { backgroundLayerId: selection.backgroundLayerId } : {}),
    splitBackground: selection.splitBackground };
}
