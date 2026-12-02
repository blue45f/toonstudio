import type { El, FrameEl } from "../studio-element-model";
import { isEffectivelyHidden, type LayerGroup } from "../studio-layers";

function isOpaquePanelPaperBackdrop(
  el: El,
  groups: LayerGroup[],
  localHiddenElementIds?: ReadonlySet<string>,
): el is FrameEl {
  if (el.type !== "frame") return false;
  if (isEffectivelyHidden(el, groups)) return false;
  if (localHiddenElementIds?.has(el.id)) return false;
  if ((el.opacity ?? 1) < 0.999) return false;
  return !el.blendMode || el.blendMode === "source-over";
}

/**
 * 지우개(`destination-out`)가 콘텐츠 레이어에서 패널 바탕 색까지 지워 페이지 흰 배경이
 * 비치지 않도록, 배경 레이어에 보존할 가시 불투명 패널 용지 목록을 수집한다.
 */
export function collectStudioPanelPaperBackdrops(
  elements: readonly El[],
  groups: readonly LayerGroup[],
  localHiddenElementIds?: ReadonlySet<string>,
): readonly FrameEl[] {
  const groupList = [...groups];
  const frames: FrameEl[] = [];
  for (const el of elements) {
    if (isOpaquePanelPaperBackdrop(el, groupList, localHiddenElementIds)) {
      frames.push(el);
    }
  }
  return frames;
}

/**
 * 활성 지우개 도구 사용 중이거나 가시 지우개 획이 있는 페이지에서는 패널 바탕 용지를
 * 배경 레이어에도 유지해 `destination-out` 소거 시 크림/색지 패널이 자연스럽게 드러나게 한다.
 */
export function shouldPreserveStudioPanelPaperUnderEraser(
  elements: readonly El[],
  groups: readonly LayerGroup[],
  activeEraserTool = false,
  localHiddenElementIds?: ReadonlySet<string>,
): boolean {
  if (activeEraserTool) return true;
  const groupList = [...groups];
  return elements.some(
    (el) =>
      el.type === "draw" &&
      el.mode === "eraser" &&
      !isEffectivelyHidden(el, groupList) &&
      !localHiddenElementIds?.has(el.id),
  );
}
