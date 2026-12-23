/** 래스터 준비가 페이지의 일부만 SVG로 넘길 때, 그 요소를 자를 컷을 고르고 끊긴 연결을 가려낸다. */
import { explicitStudioFrameClipTarget, isStudioFrameClipHidden } from "@toonstudio/studio-project-model/frame-clip";

import { isEffectivelyHidden, type LayerGroup } from "../layer/layers";
import { createStudioPanelResolver } from "../workspace/element-geometry";

import type { SvgExportPageInput } from "../export/studio-svg-export-types";
import type { El, FrameEl } from "../studio-element-model";

export type StudioRasterClipPanels = NonNullable<SvgExportPageInput["clipPanels"]>;

/** 원본을 실제로 자르는 컷의 모양. 컷은 원본에 들지 않아도, 배경과 테두리가 투명해도 속을 자른다. */
export function studioRasterClipPanels(sources: readonly El[], page: readonly El[]): StudioRasterClipPanels {
  const resolvePanel = createStudioPanelResolver(page);
  const used = new Set<El | null>(sources.map((element) => (element.noClip ? null : resolvePanel(element))));
  return page
    .filter((element): element is FrameEl => element.type === "frame" && used.has(element))
    .map(({ id, x, y, width, height, points }) => ({ id, type: "frame", x, y, width, height, points }));
}

/** 화면에 보이지 않는 요소: 자기나 그룹이 숨겨져 있거나, 연결된 컷이 숨겨져 있다. */
export function isStudioElementHiddenOnCanvas(element: El, groups: LayerGroup[], panels: StudioRasterClipPanels): boolean {
  return isEffectivelyHidden(element, groups) || isStudioFrameClipHidden(element, panels);
}

/** 보이는 요소가 가리키는 컷이 없거나 둘 이상이면 어디를 잘라야 할지 모른다. SVG 내보내기는 이때 예외를 던진다. */
export function isStudioPanelLinkBroken(element: El, panels: StudioRasterClipPanels): boolean {
  return element.type !== "frame" && !element.noClip && explicitStudioFrameClipTarget(element.frameClipId, panels) === null;
}
