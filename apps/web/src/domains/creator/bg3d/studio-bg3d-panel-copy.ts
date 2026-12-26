import { studioPageCanvasSize } from "../canvas/studio-page-canvas-size";
import { normalizeStudioBg3dCaptureAspectRatio } from "../contracts/studio-bg3d-output-settings";
import { isEffectivelyHidden, isEffectivelyLocked } from "../layer/layers";
import { isStudioAdjustmentLayer, readStudioPageLayout } from "../page/studio-page-layout";
import type { PageState } from "../project/page-state";
import type { StudioBackground3DInsertResult } from "../scene-3d/studio-3d-insert-contract";
import type { StudioStageCopySource } from "../workspace/shared-3d-insert-contract";
import { studioBg3dSixPassCopyUnavailableReason } from "../studio-cuttoon-editor/runtime/bg3d-six-pass/studio-bg3d-six-pass-copy-guard";
import type { El, FrameEl } from "../studio-element-model";
import { isPageReviewLocked } from "../studio-page-review";
import { elBounds, panelContainingBounds } from "../workspace/element-geometry";
import {
  migrateStudioShared3dStageCollectionDocument,
  resolveStudioShared3dStageCollectionForBundle,
  studioShared3dStageEntryAsDocument,
  studioShared3dStageReusableHiddenCharacterElementIds,
} from "../workspace/shared-3d-stage-collection";
import { studioBg3dCutArea, studioBg3dCutsOverlap, type StudioBg3dCutArea } from "./studio-bg3d-cut-overlap";
import { planStudioBg3dCutPlacement } from "./studio-bg3d-cut-placement";
import { readStudioBg3dLtBundle } from "./studio-bg3d-lt-layer-plan";
import { planStudioBg3dNextFrame, studioBg3dPaintedBox } from "./studio-bg3d-next-frame";
import { editStudioBg3dShotAspect } from "./studio-bg3d-shot-aspect-authoring";
import { studioBg3dTargetCut } from "./studio-bg3d-target-cut";

type PageFrame = Extract<El, { type: "frame" }>;
type Scene = StudioBackground3DInsertResult["bg3dScene"];

/** 원본의 위치·연결·보이는 상태를 그대로 둘 수 있는 개인 원고만 대상이다. */
function readSource({ page, bundleId }: StudioStageCopySource) {
  const { elements, groups = [] } = page;
  if (!bundleId?.trim() || !page.id || isPageReviewLocked(page.review)
    || page.bg3dLtBundles?.bundles.some(bundle => bundle.bundleId === bundleId)) return null;
  const byId = new Map(groups.map(group => [group.id, group]));
  if (byId.size !== groups.length || new Set(elements.map(el => el.id)).size !== elements.length) return null;
  const bundle = readStudioBg3dLtBundle<El, Scene>(elements, byId, bundleId);
  if (!bundle.ok || studioBg3dSixPassCopyUnavailableReason(bundle.bundleElements)) return null;
  const anchors = bundle.bundleElements.filter(layer => layer.bg3dScene);
  const anchor = anchors[0];
  if (!anchor || anchors.length !== 1 || anchor.bg3dScene?.output.sixPassLt || anchor.bg3dScene?.pinnedVersionedCut) return null;
  if (bundle.bundleElements.some(layer => isEffectivelyLocked(layer, groups)
    || layer.bg3dLtRenderMode !== anchor.bg3dLtRenderMode || layer.frameClipId !== anchor.frameClipId
    || Boolean(layer.noClip) !== Boolean(anchor.noClip))) return null;
  if (anchor.bg3dLtRenderMode === "combined" && (anchor.bg3dLtRole !== "main-line" || bundle.bundleElements.length !== 1)) return null;
  const collection = page.shared3dStage === undefined ? undefined : migrateStudioShared3dStageCollectionDocument(page.shared3dStage);
  if (page.shared3dStage !== undefined && !collection) return null;
  const stage = studioShared3dStageEntryAsDocument(collection, bundleId);
  if (stage?.dccSource) return null;
  if (stage) {
    const resolved = resolveStudioShared3dStageCollectionForBundle(collection, elements, bundleId);
    if ((resolved.phase !== "ready" && resolved.phase !== "live-update") || resolved.backgroundElementId !== anchor.id) return null;
  }
  const actors = stage?.characters.map(actor => actor.elementId) ?? [];
  if (actors.length) {
    // 묶음이 직접 숨겼고 아직 같은 모델인 배우만 공유한다. 작가가 다시 보이게 한 배우는 건드리지 않는다.
    const hidden = studioShared3dStageReusableHiddenCharacterElementIds(collection, elements);
    if (actors.some(id => !hidden.has(id))) return null;
  }
  return { actors, mode: anchor.bg3dLtRenderMode, anchor };
}

/** 기존 그림·말풍선·다른 컷을 덮지 않도록 숨은 요소와 사선 컷의 실제 표시 범위도 확인한다. */
function emptyCuts(page: PageState, selectedId?: string) {
  const { elements, groups = [] } = page;
  const frames = elements.filter((element): element is PageFrame => element.type === "frame");
  const { width, height } = studioPageCanvasSize(page);
  const areas = new Map<string, StudioBg3dCutArea>();
  const free = new Map<string, StudioBg3dCutArea>();
  const visible: PageFrame[] = [];
  for (const frame of frames) {
    const area = studioBg3dCutArea(frame);
    if (!area || !frame.id) return [];
    areas.set(frame.id, area);
    if (isEffectivelyHidden(frame, groups)) continue;
    visible.push(frame);
    // AI와 템플릿이 컷 자체에 넣은 배경도 기존 그림이다. 다른 컷과의 겹침·자동 자르기에는 계속 참여한다.
    if (frame.bg || (selectedId && frame.id !== selectedId) || isEffectivelyLocked(frame, groups)) continue;
    if (area.left >= 0 && area.top >= 0 && area.right <= width && area.bottom <= height) free.set(frame.id, area);
  }
  if (!free.size) return [];
  // 긴 원고는 같은 높이에 걸친 컷끼리만 비교한다. 숨겼거나 잠긴 컷도 자리는 비워 둔다.
  const ordered = [...areas].sort((a, b) => a[1].top - b[1].top);
  for (const [index, [id, area]] of ordered.entries()) {
    for (let j = index + 1; j < ordered.length; j++) {
      const pair = ordered[j];
      if (!pair || pair[1].top >= area.bottom) break;
      const [otherId, other] = pair;
      if ((!free.has(id) && !free.has(otherId)) || !studioBg3dCutsOverlap(area, other)) continue;
      free.delete(id);
      free.delete(otherId);
    }
  }
  if (!free.size) return [];
  const { paintedBox } = readStudioPageLayout(elements, groups);
  for (const el of elements) {
    if (el.frameClipId !== undefined) free.delete(el.frameClipId);
    if (free.size === 0) return [];
    if (el.type === "frame" || isStudioAdjustmentLayer(el)) continue;
    // 앞에서 다른 컷과 겹치는 자리를 모두 뺐다. 따라서 잘린 그림은 자기 컷만 차지한다.
    // 그림을 돌려 한 점도 보이지 않을 때도 그 컷에 소속된 원본은 보존한다.
    if (!el.noClip) {
      if (el.frameClipId !== undefined && areas.has(el.frameClipId)) continue;
      const owner = el.frameClipId === undefined ? panelContainingBounds(elBounds(el), visible) : null;
      if (owner) { free.delete(owner.id); continue; }
    }
    const box = paintedBox(el);
    if (!box) continue;
    const painted = studioBg3dPaintedBox(el, box);
    if (![painted.left, painted.top, painted.right, painted.bottom].every(Number.isFinite)) return [];
    for (const [id, area] of free) if (studioBg3dCutsOverlap(area, painted)) free.delete(id);
  }
  return frames.sort((a, b) => a.y - b.y || a.x - b.x).flatMap((frame, index) => {
    const bounds = free.get(frame.id);
    if (!bounds || planStudioBg3dCutPlacement(frame, elements, groups)?.at === undefined) return [];
    return [{ frame, number: index + 1, width: Math.round(bounds.right - bounds.left), height: Math.round(bounds.bottom - bounds.top) }];
  });
}

export function listStudioBg3dCutTargets(source: StudioStageCopySource) {
  const info = readSource(source);
  return info ? { ...info, targets: emptyCuts(source.page) } : null;
}

/** 적용 직전에 새 원고로 다시 판단한다. 선택이 만료되면 현재 컷에 덮어쓰지 않는다. */
export function planStudioBg3dCutCopy(page: PageState, sourceId: string | undefined, result: StudioBackground3DInsertResult) {
  const { cutCopy, ...capture } = result;
  const { elements, groups = [] } = page;
  const source = elements.find(element => element.id === sourceId);
  if (!cutCopy?.source || cutCopy.source.page !== page || !sourceId || source?.type !== "image"
    || source.bg3dLtBundleId !== cutCopy.source.bundleId || result.cutWorkSignal || result.cutWorkResources
    || result.bg3dScene.output.sixPassLt || result.bg3dScene.pinnedVersionedCut || result.frozenVrmSixPassCapture
    || result.materialization?.kind === "detached-editable-composite" || result.sharedStageMutation?.kind === "unlink"
    || result.sharedStageMutation?.kind === "relink" || result.magicFilterMask) return null;
  const info = readSource(cutCopy.source);
  const captured = result.linkedCharacterCapture?.elementIds ?? [];
  if (!info || info.actors.length !== captured.length || info.actors.some(id => !captured.includes(id))) return null;
  const { frameId } = cutCopy;
  if (frameId !== null && (typeof frameId !== "string" || !frameId.trim())) return null;
  const size = studioPageCanvasSize(page);
  const next = frameId === null ? planStudioBg3dNextFrame({
    elements, groups, anchor: info.anchor, canvasW: size.width, canvasH: size.height, width: result.width, height: result.height,
  }) : null;
  const cut: FrameEl | undefined = frameId === null ? next?.cut : emptyCuts(page, frameId)[0]?.frame;
  const bounds = studioBg3dTargetCut(cut);
  if (!cut || !bounds) return null;
  const plannedElements = next?.elements ?? elements;
  const plannedGroups = next?.groups ?? groups;
  const insertion = planStudioBg3dCutPlacement(cut, plannedElements, plannedGroups);
  if (insertion?.at === undefined) return null;
  // 화면 맞춤으로 찍어도 다른 기기에서 재촬영할 때는 이 컷을 채운 비율을 쓴다.
  // 원본과 직접 고른 비율은 유지하고, 문서 범위 밖의 구도를 임의로 잘라 저장하지 않는다.
  const ratio = capture.width / capture.height;
  const bg3dScene = capture.bg3dScene.output.exportAspectRatio === undefined && normalizeStudioBg3dCaptureAspectRatio(ratio) === ratio
    ? editStudioBg3dShotAspect(capture.bg3dScene, "current", [], ratio) : capture.bg3dScene;
  if (!bg3dScene) return null;
  const render: StudioBackground3DInsertResult = {
    ...capture, bg3dScene, sharedStageMutation: { kind: captured.length ? "connect" : "background-only" },
  };
  return {
    insertion: { ...insertion, bindToCut: true }, cut, bounds, elements: plannedElements, groups: plannedGroups,
    canvasH: next?.canvasH ?? page.canvasH, render,
  };
}
