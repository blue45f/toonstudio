import { studioPageCanvasSize } from "../canvas/studio-page-canvas-size";
import { normalizeStudioBg3dCaptureAspectRatio } from "../contracts/studio-bg3d-output-settings";
import type { PageState } from "../project/page-state";
import type { StudioBackground3DInsertResult } from "../scene-3d/studio-3d-insert-contract";
import type { FrameEl } from "../studio-element-model";
import { findStudioShared3dStageEntryByBundleId } from "../contracts/studio-shared-3d-stage-collection-eager-ops";
import { planStudioBg3dCutPlacement } from "./studio-bg3d-cut-placement";
import { planStudioBg3dNextFrame } from "./studio-bg3d-next-frame";
import { editStudioBg3dShotAspect } from "./studio-bg3d-shot-aspect-authoring";
import { studioBg3dTargetCut } from "./studio-bg3d-target-cut";

/** 적용 직전에 새 원고로 다시 판단한다. 선택이 만료되면 현재 컷에 덮어쓰지 않는다. */
export async function planStudioBg3dCutCopy(page: PageState, sourceId: string | undefined, result: StudioBackground3DInsertResult) {
  const { findEmptyStudioBg3dCuts, readStudioBg3dCopySource } = await import("./studio-bg3d-cut-targets");
  const { cutCopy, ...capture } = result;
  const { elements, groups = [] } = page;
  const source = elements.find(element => element.id === sourceId);
  if (!cutCopy?.source || cutCopy.source.page !== page || !sourceId || source?.type !== "image"
    || source.bg3dLtBundleId !== cutCopy.source.bundleId || result.cutWorkSignal || result.cutWorkResources
    || result.bg3dScene.output.sixPassLt || result.bg3dScene.pinnedVersionedCut || result.frozenVrmSixPassCapture
    || result.materialization?.kind === "detached-editable-composite" || result.sharedStageMutation?.kind === "unlink"
    || result.sharedStageMutation?.kind === "relink" || result.magicFilterMask) return null;
  const info = readStudioBg3dCopySource(cutCopy.source);
  const captured = result.linkedCharacterCapture?.elementIds ?? [];
  if (!info || info.actors.length !== captured.length || info.actors.some(id => !captured.includes(id))) return null;
  // 새 컷에는 이전 배치 기록이 없으므로 원본 컷을 알 때 쥔 상태 또는 명시 해제를 확인한다.
  const original = findStudioShared3dStageEntryByBundleId(page.shared3dStage, cutCopy.source.bundleId);
  const placements = result.linkedCharacterCapture?.stagePlacements;
  if (original?.characters.some(actor => actor.heldArtwork
    && placements?.find(item => item.elementId === actor.elementId)?.heldArtwork === undefined)) return null;
  const { frameId } = cutCopy;
  if (frameId !== null && (typeof frameId !== "string" || !frameId.trim())) return null;
  const size = studioPageCanvasSize(page);
  const next = frameId === null ? planStudioBg3dNextFrame({
    elements, groups, anchor: info.anchor, canvasW: size.width, canvasH: size.height, width: result.width, height: result.height,
  }) : null;
  const cut: FrameEl | undefined = frameId === null ? next?.cut : findEmptyStudioBg3dCuts(page, frameId)[0]?.frame;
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
