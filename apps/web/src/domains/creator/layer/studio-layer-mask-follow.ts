import { studioLayerMaskElementId } from "./studio-layer-mask-element";

import type Konva from "konva";

const PLACE = ["x", "y", "scaleX", "scaleY", "rotation", "skewX", "skewY", "offsetX", "offsetY"] as const;

/**
 * 요소를 끌거나 변형하는 동안 그 마스크도 함께 옮긴다. 돌려준 함수로 멈춘다.
 *
 * 마스크는 문서의 자리에 그려지는데, 손으로 옮기는 동안에는 요소의 노드만 움직인다. 따라가지 않으면 그림이 제자리에 남은 마스크 밖으로 밀려나 사라져 보인다.
 */
export function followStudioLayerMask(group: Konva.Group, elementId: string): () => void {
  const layer = group.getLayer();
  if (!layer) return () => undefined;
  const find = (id: string) => group.findOne((node: Konva.Node) => node.getAttr("studioElementId") === id);
  const follow = () => {
    const [content, mask] = [find(elementId), find(studioLayerMaskElementId(elementId))];
    if (content && mask) mask.setAttrs(Object.fromEntries(PLACE.map((name) => [name, content.getAttr(name) as unknown])));
  };
  layer.on("beforeDraw.studioLayerMask", follow);
  return () => { layer.off("beforeDraw.studioLayerMask", follow); };
}
