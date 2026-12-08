/**
 * 1-Click Layer Comps Batch Export Runner
 * Temporarily applies each saved Layer Comp state, captures the rendered Stage canvas,
 * triggers browser download using deterministic comp filenames, and always restores the
 * active document's layer/group visibility without polluting the undo stack.
 */
import type { El } from "../studio-element-model";
import type { LayerGroup } from "../studio-layers";
import { applyLayerComp, type StudioLayerComp } from "./studio-layer-comps";

export interface LayerCompBatchExportJob {
  readonly compId: string;
  readonly fileName: string;
  readonly compName: string;
}

export interface ExecuteLayerCompsBatchExportInput {
  readonly jobs: readonly LayerCompBatchExportJob[];
  readonly comps: readonly StudioLayerComp[];
  readonly elements: readonly El[];
  readonly groups: readonly LayerGroup[];
  readonly applySnapshotWithoutHistory: (nextElements: El[], nextGroups: LayerGroup[]) => void;
  readonly captureStageDataUrl: () => Promise<string | null> | string | null;
  readonly triggerDownload?: (fileName: string, dataUrl: string) => void;
  readonly waitForPaint?: () => Promise<void>;
}

function defaultTriggerDownload(fileName: string, dataUrl: string): void {
  if (typeof document === "undefined") return;
  const link = document.createElement("a");
  link.href = dataUrl;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

function defaultWaitForPaint(): Promise<void> {
  if (typeof requestAnimationFrame === "function") {
    return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  }
  return Promise.resolve();
}

function applyCompToPageSnapshot(
  elements: readonly El[],
  groups: readonly LayerGroup[],
  comp: StudioLayerComp,
): { elements: El[]; groups: LayerGroup[] } {
  const mappedItems = applyLayerComp(
    elements.map((el) => ({
      id: el.id,
      visible: !el.hidden,
      opacity: el.opacity ?? 1,
      blendMode: el.blendMode,
      groupId: el.groupId,
    })),
    comp,
  );
  const byId = new Map(mappedItems.map((item) => [item.id, item]));
  const nextElements = elements.map((el) => {
    const restored = byId.get(el.id);
    if (!restored) return el;
    const { blendMode: _removedBlend, ...restEl } = el;
    return restored.blendMode
      ? {
          ...restEl,
          hidden: !restored.visible,
          opacity: restored.opacity ?? 1,
          blendMode: restored.blendMode,
        }
      : {
          ...restEl,
          hidden: !restored.visible,
          opacity: restored.opacity ?? 1,
        };
  });
  const nextGroups = groups.map((group) => {
    const savedGroup = comp.groupStates?.[group.id];
    return savedGroup ? { ...group, hidden: !savedGroup.visible } : group;
  });
  return { elements: nextElements, groups: nextGroups };
}

export async function executeLayerCompsBatchExport(
  input: ExecuteLayerCompsBatchExportInput,
): Promise<{ exportedCount: number; fileNames: readonly string[] }> {
  const originalElements = [...input.elements];
  const originalGroups = [...input.groups];
  const compById = new Map(input.comps.map((comp) => [comp.id, comp]));
  const triggerDownload = input.triggerDownload ?? defaultTriggerDownload;
  const waitForPaint = input.waitForPaint ?? defaultWaitForPaint;
  const fileNames: string[] = [];

  try {
    for (const job of input.jobs) {
      const comp = compById.get(job.compId);
      if (!comp) continue;
      const snapshot = applyCompToPageSnapshot(originalElements, originalGroups, comp);
      input.applySnapshotWithoutHistory(snapshot.elements, snapshot.groups);
      await waitForPaint();
      const dataUrl = await input.captureStageDataUrl();
      if (dataUrl) {
        triggerDownload(job.fileName, dataUrl);
        fileNames.push(job.fileName);
      }
    }
    return { exportedCount: fileNames.length, fileNames };
  } finally {
    input.applySnapshotWithoutHistory(originalElements, originalGroups);
    await waitForPaint();
  }
}
