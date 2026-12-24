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
import { elementLabel } from "../workspace/element-label";
import { applyLayerComp, type StudioLayerComp } from "./studio-layer-comps";

import type { Stage } from "konva/lib/Stage";
import type { El } from "../studio-element-model";
import type { LayerGroup } from "./layers";

export interface LayerCompBatchExportJob {
  readonly compId: string;
  readonly fileName: string;
  readonly compName: string;
}

/** 한 번 내보내는 동안 빠진 채로 떠낸 그림의 요소. 값은 여전히 오지 않는 것으로 보고 다음 보기에서 기다리지 않을지다. */
export type LayerCompMissingPictures = Map<string, boolean>;

export interface LayerCompsBatchExportResult {
  readonly exportedCount: number;
  readonly fileNames: readonly string[];
  /** 불러오지 못해 빠진 그림의 이름. */
  readonly missing: readonly string[];
}

export interface ExecuteLayerCompsBatchExportInput {
  readonly jobs: readonly LayerCompBatchExportJob[];
  readonly comps: readonly StudioLayerComp[];
  readonly elements: readonly El[];
  readonly groups: readonly LayerGroup[];
  readonly applySnapshotWithoutHistory: (nextElements: El[], nextGroups: LayerGroup[]) => void;
  /** 켜 둔 보기를 떠낸다. 떠내지 못하면 null이다. 빠진 그림은 받은 기록에 더한다. */
  readonly captureStageDataUrl: (missing: LayerCompMissingPictures) => Promise<string | null> | string | null;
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

/** 그림을 기다리는 시간(ms). 이만큼 지나도 오지 않는 그림은 빠진 채로 떠낸다. */
const PICTURE_WAIT = 15_000;

/** 방금 켠 레이어의 그림까지 모두 그려지기를 기다린다. 끝내 그려지지 않은 그림은 `missing`에 적는다. */
async function waitForPictures(stage: Stage, missing: LayerCompMissingPictures): Promise<void> {
  const controller = new AbortController();
  let left = 0;
  // 저마다 따로 기다린다. 하나가 오지 않아도 나머지가 왔는지 알 수 있다.
  const arrivals = snapshotStudioMountedRasterImagePresentations().map((identity) => {
    left += 1;
    const arrived = waitForStudioRasterImagePresentations([identity], () => undefined, controller.signal)
      .then(() => { left -= 1; return true; }, () => false);
    return { elementId: identity.elementId, arrived };
  });
  stage.batchDraw();
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    // 앞의 보기에서 오지 않은 그림은 다시 기다리지 않는다.
    Promise.all(arrivals.filter(({ elementId }) => missing.get(elementId) !== true).map(({ arrived }) => arrived)),
    new Promise((resolve) => { timer = setTimeout(resolve, PICTURE_WAIT); }),
  ]);
  clearTimeout(timer);
  // 그림은 왔는데 화면을 그릴 틈이 없었을 수 있다. 한 번 그려 보고 정한다.
  if (left > 0) stage.draw();
  controller.abort();
  for (const { elementId, arrived } of arrivals) {
    if (!await arrived) missing.set(elementId, true);
    else if (missing.has(elementId)) missing.set(elementId, false);
  }
}

/**
 * 무대에 그린 문서를 원래 크기로 떠낸다. 보기를 돌리거나 확대해 두었어도 같고, 격자나 선택 장식은 빠진다.
 *
 * 끝내 오지 않은 그림은 화면에서처럼 빠진 채로 떠내고 `missing`에 적는다. 하나가 깨졌다고 아무것도 내보내지 못하면 안 된다.
 */
export async function captureStudioLayerCompImage(
  stage: Stage, geometry: StudioStageDocumentGeometry, missing: LayerCompMissingPictures,
): Promise<string | null> {
  await waitForPictures(stage, missing);
  const read = () => readStudioStageInDocumentView(stage, { ...geometry, capturePixelRatio: 1 }, () => stage.toDataURL({ pixelRatio: 1 / geometry.effectiveScale }));
  const document = findStudioStageDocument(stage);
  try {
    return document ? readStudioStageDocumentOnly(stage, document, { paper: true }, read) : read();
  } catch {
    // 보정을 계산하지 못했거나 캔버스를 만들지 못했다. 이 보기만 빼고 나머지는 내보낸다.
    return null;
  }
}

/** 내보낸 뒤에 알릴 글. `asked`는 내보내려던 보기의 수다. */
export function describeLayerCompsBatchExport(asked: number, { exportedCount, missing }: LayerCompsBatchExportResult): string {
  const skipped = asked - exportedCount;
  const names = [...new Set(missing)];
  return [
    `레이어 보기 ${exportedCount}개를 내보냈어요.`,
    ...(skipped > 0 ? [`${skipped}개는 그림을 다 그리지 못해 내보내지 않았어요.`] : []),
    ...(missing.length > 0 ? [`그림 ${missing.length}개는 불러오지 못해 빠졌어요(${names.slice(0, 3).join(", ")}${names.length > 3 ? " 등" : ""}).`] : []),
  ].join(" ");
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
): Promise<LayerCompsBatchExportResult> {
  const originalElements = [...input.elements];
  const originalGroups = [...input.groups];
  const compById = new Map(input.comps.map((comp) => [comp.id, comp]));
  const triggerDownload = input.triggerDownload ?? defaultTriggerDownload;
  const waitForPaint = input.waitForPaint ?? defaultWaitForPaint;
  const fileNames: string[] = [];
  const missing: LayerCompMissingPictures = new Map();
  // 켜진 레이어의 큰 그림은 화면용으로 줄인 그림을 기다리느라 늦게 보인다. 내보내는 동안에는 원본으로 바로 보인다.
  const releaseScreenPictures = holdStudioScreenPictures();

  try {
    for (const job of input.jobs) {
      const comp = compById.get(job.compId);
      if (!comp) continue;
      const snapshot = applyCompToPageSnapshot(originalElements, originalGroups, comp);
      input.applySnapshotWithoutHistory(snapshot.elements, snapshot.groups);
      await waitForPaint();
      const dataUrl = await input.captureStageDataUrl(missing);
      if (dataUrl) {
        triggerDownload(job.fileName, dataUrl);
        fileNames.push(job.fileName);
      }
    }
    const elementById = new Map(originalElements.map((element) => [element.id, element]));
    const nameOf = (id: string): string => {
      const element = elementById.get(id);
      return element ? elementLabel(element) : "마스터 페이지의 그림";
    };
    return { exportedCount: fileNames.length, fileNames, missing: [...missing.keys()].map(nameOf) };
  } finally {
    input.applySnapshotWithoutHistory(originalElements, originalGroups);
    await waitForPaint();
    releaseScreenPictures();
  }
}
