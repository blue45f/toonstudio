import type Konva from "konva";

/** 자르는 모양으로 쓰는 기준의 사본을 담은 그룹의 이름. */
export const STUDIO_CLIP_BASE_COPY = "studio-clip-base-copy";

const PLACE = ["x", "y", "scaleX", "scaleY", "rotation", "skewX", "skewY", "offsetX", "offsetY"] as const;

const childrenOf = (node: Konva.Node | null): readonly Konva.Node[] => (node && "getChildren" in node ? (node as Konva.Container).getChildren() : []);

/** 노드에서 요소의 이름을 지닌 맨 바깥 노드들. 획은 끄는 노드와 그 안의 노드가 같은 이름을 지닌다. 다른 사본에 든 것은 뺀다. */
function elementNodes(node: Konva.Node): readonly Konva.Node[] {
  if (node.hasName(STUDIO_CLIP_BASE_COPY)) return [];
  return typeof node.getAttr("studioElementId") === "string" ? [node] : childrenOf(node).flatMap(elementNodes);
}

/** 사본의 요소마다 화면에 있는 원래 노드를 찾는다. 기준은 사본보다 먼저 그려지므로 가까운 앞쪽부터 본다. 이 레이어에 없는 것은 뺀다. */
function pairWithOriginals(copies: Konva.Group, layer: Konva.Layer): readonly (readonly [copy: Konva.Node, original: Konva.Node])[] {
  const nameOf = (node: Konva.Node): unknown => node.getAttr("studioElementId");
  const missing = new Map(childrenOf(copies).flatMap(elementNodes).map((copy) => [nameOf(copy), copy]));
  const pairs: (readonly [Konva.Node, Konva.Node])[] = [];
  for (let node: Konva.Node | null = copies; node && node !== layer; node = node.getParent()) {
    for (const before of childrenOf(node.getParent()).slice(0, node.index).reverse()) {
      if (missing.size === 0) return pairs;
      for (const original of elementNodes(before)) {
        const copy = missing.get(nameOf(original));
        if (copy && missing.delete(nameOf(original))) pairs.push([copy, original]);
      }
    }
  }
  return pairs;
}

/**
 * 기준을 끌거나 변형하는 동안, 그것으로 자르는 데 쓰는 사본도 함께 옮긴다. 돌려준 함수로 멈춘다.
 *
 * 손으로 옮기는 동안에는 화면에 있는 노드만 움직인다. 사본이 제자리에 남으면, 기준과 함께 끄는 클리핑된 그림이 옛 자리의 모양으로 잘려 사라진다.
 * 그림은 다 읽은 뒤에야 노드가 생기므로 짝은 그릴 때마다 찾는다. 기준은 바로 앞에 있어 몇 개만 보면 된다.
 */
export function followStudioClipBase(copies: Konva.Group): () => void {
  const layer = copies.getLayer();
  if (!layer) return () => undefined;
  const follow = () => {
    for (const [copy, original] of pairWithOriginals(copies, layer)) {
      // 기본값이라도 처음 적으면 Konva가 한 번 더 그리려 한다.
      if (PLACE.every((name) => copy.getAttr(name) === original.getAttr(name))) continue;
      copy.setAttrs(Object.fromEntries(PLACE.map((name) => [name, original.getAttr(name) as unknown])));
    }
  };
  layer.on("beforeDraw.studioClipBase", follow);
  return () => { layer.off("beforeDraw.studioClipBase", follow); };
}
