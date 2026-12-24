import type Konva from "konva";

type Offset = { readonly x: number; readonly y: number };

/** 요소의 노드. 색을 나눈 글자나 말풍선은 도형 여러 개를 묶음에 담으므로 도형의 바깥에 있다. */
function elementNodeOf(shape: Konva.Shape): Konva.Node {
  let node: Konva.Node | null = shape;
  while (node && node.attrs.studioElementId === undefined) node = node.getParent();
  return node ?? shape;
}

/**
 * 보기를 뒤집거나 돌려도 그림자가 문서에서 정한 쪽에 지게 한다.
 *
 * 캔버스는 그림자의 자리를 변환과 상관없이 장의 가로세로로 재고, Konva는 거기에 배율만 곱한다. 그래서 보기를 뒤집으면 그림은 뒤집혀도 그림자는 화면에서 보던
 * 쪽에 남는다. 보기는 노드를 다시 만들지 않고 바뀌므로, 그릴 때마다 보기가 돈 만큼 돌린 자리를 알려 준다. 요소를 돌린 것은 보기가 돈 것이 아니다.
 */
export function turnStudioShadowWithView(node: Konva.Shape | null): void {
  if (!node || Object.hasOwn(node, "getShadowOffset")) return;

  const own = (): Offset => ({ x: Number(node.attrs.shadowOffsetX ?? 0), y: Number(node.attrs.shadowOffsetY ?? 0) });
  const turned = (): Offset => {
    // 비트맵으로 떠 두는 동안에는 보기가 걸리지 않는다. 떠 둔 그림이 보기를 따라 돌므로 그 노드까지만 본다.
    let top: Konva.Node | undefined;
    for (let above: Konva.Node | null = node; above; above = above.getParent()) if (above._isUnderCache) top = above;
    const view = elementNodeOf(node).getParent();
    if (!view || (top && top !== view && !view.getAncestors().includes(top))) return own();
    const [a = 1, b = 0, c = 0, d = 1] = view.getAbsoluteTransform(top).getMatrix();
    const scale = node.getAbsoluteScale();
    if ((b === 0 && c === 0 && a > 0 && d > 0) || !scale.x || !scale.y) return own();
    // 보기를 돌리지 않았을 때의 자리를 보기로 옮긴다. Konva가 곱할 배율은 미리 나눈다.
    const { scaleX, scaleY } = node.getAbsoluteTransform(view).decompose();
    const [x, y] = [own().x * scaleX, own().y * scaleY];
    return { x: (a * x + c * y) / scale.x, y: (b * x + d * y) / scale.y };
  };

  // 고르는 네모를 잴 때는 Konva가 그림자까지 담은 네모를 보기로 옮기므로 돌리지 않는다. 그릴 자리는 옮긴 뒤에 그림자를 더한다.
  let isForDrawing = false;
  const { getClientRect } = node;
  Object.assign(node, {
    getShadowOffset: turned,
    getShadowOffsetX: () => (isForDrawing ? turned() : own()).x,
    getShadowOffsetY: () => (isForDrawing ? turned() : own()).y,
    getClientRect: (config?: Parameters<Konva.Shape["getClientRect"]>[0]) => {
      isForDrawing = config?._forDrawing === true;
      try {
        return getClientRect.call(node, config);
      } finally {
        isForDrawing = false;
      }
    },
  });
}
