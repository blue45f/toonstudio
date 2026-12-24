/**
 * 1-Click Layer Comps Batch Export Runner
 * Temporarily applies each saved Layer Comp state, captures the rendered Stage canvas,
 * triggers browser download using deterministic comp filenames, and always restores the
 * active document's layer/group visibility without polluting the undo stack.
 */
import { findStudioStageDocument, readStudioStageDocumentOnly } from "../canvas/studio-stage-document-only";
import { readStudioStageInDocumentView, type StudioStageDocumentGeometry } from "../canvas/studio-stage-document-view";
import { snapshotStudioMountedRasterImagePresentations, waitForStudioRasterImagePresentations } from "../render/studio-raster-image-presentation";
import { holdStudioScreenPictures } from "../render/studio-screen-picture-pool";
import { applyLayerComp, type StudioLayerComp } from "./studio-layer-comps";

import type { Stage } from "konva/lib/Stage";
import type { El } from "../studio-element-model";
import type { LayerGroup } from "./layers";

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

/** 이만큼(ms) 기다려도 그림이 다 그려지지 않으면 그 보기는 내보내지 않는다. */
const PICTURE_WAIT = 15_000;

/** 방금 켠 레이어의 그림까지 모두 그려지기를 기다린다. 끝내 그려지지 않으면 거짓이다. */
async function waitForPictures(stage: Stage): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => { controller.abort(); }, PICTURE_WAIT);
  try {
    await waitForStudioRasterImagePresentations(snapshotStudioMountedRasterImagePresentations(), () => { stage.batchDraw(); }, controller.signal);
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/** 무대에 그린 문서를 원래 크기로 떠낸다. 보기를 돌리거나 확대해 두었어도 같고, 격자나 선택 장식은 빠진다. 그림이 빠질 것 같으면 null이다. */
export async function captureStudioLayerCompImage(stage: Stage, geometry: StudioStageDocumentGeometry): Promise<string | null> {
  if (!await waitForPictures(stage)) return null;
  const read = () => readStudioStageInDocumentView(stage, { ...geometry, capturePixelRatio: 1 }, () => stage.toDataURL({ pixelRatio: 1 / geometry.effectiveScale }));
  const document = findStudioStageDocument(stage);
  return document ? readStudioStageDocumentOnly(stage, document, { paper: true }, read) : read();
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
  // 켜진 레이어의 큰 그림은 화면용으로 줄인 그림을 기다리느라 늦게 보인다. 내보내는 동안에는 원본으로 바로 보인다.
  const releaseScreenPictures = holdStudioScreenPictures();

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
    releaseScreenPictures();
  }
}
