import { studioPageCanvasSize } from "../canvas/studio-page-canvas-size";
import type { PageState } from "../project/page-state";
import type { StudioStageCopySource } from "../workspace/shared-3d-insert-contract";
import type { El } from "../studio-element-model";
import { findEmptyStudioBg3dCuts, readStudioBg3dCopySource } from "./studio-bg3d-cut-copy-eligibility";
import { measureStudioBg3dNextFrame } from "./studio-bg3d-next-frame";

/** 빈 컷을 고를 때와 다음 컷을 만들 때 같은 원고 경계와 캔버스 크기를 쓴다. */
export function measureStudioBg3dNextPanel(page: PageState, anchor: El, width: number, height: number) {
  const size = studioPageCanvasSize(page);
  return measureStudioBg3dNextFrame({
    elements: page.elements, groups: page.groups ?? [], anchor,
    canvasW: size.width, canvasH: size.height, width, height,
  });
}

export function listStudioBg3dCutTargets(source: StudioStageCopySource) {
  const info = readStudioBg3dCopySource(source);
  return info ? { ...info, targets: findEmptyStudioBg3dCuts(source.page) } : null;
}
