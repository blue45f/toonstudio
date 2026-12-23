/**
 * 고른 요소에 크기·회전 손잡이를 붙인다.
 *
 * 그림 요소의 노드는 그림을 다 읽은 뒤에 생긴다. 고른 순간에 노드가 아직 없으면 기억해 두었다가 생기는 대로 붙인다.
 */
import type Konva from "konva";

export interface StudioSelectionTransformer {
  /** 손잡이가 있어야 할 요소. 없으면 null. */
  readonly show: (elementId: string | null) => void;
  /** 요소의 노드가 화면에 생겼다. */
  readonly nodeMounted: (elementId: string, node: Konva.Node) => void;
}

export function createStudioSelectionTransformer({ transformer, nodeOf }: {
  readonly transformer: () => Konva.Transformer | null;
  readonly nodeOf: (elementId: string) => Konva.Node | null | undefined;
}): StudioSelectionTransformer {
  let wanted: string | null = null;
  const attach = (node: Konva.Node | null | undefined): void => {
    const handles = transformer();
    if (!handles) return;
    handles.nodes(node ? [node] : []);
    handles.getLayer()?.batchDraw();
  };
  return {
    show(elementId) {
      wanted = elementId;
      attach(elementId === null ? null : nodeOf(elementId));
    },
    nodeMounted(elementId, node) {
      if (elementId === wanted) attach(node);
    },
  };
}
