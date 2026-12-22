import type { StudioLiveAdjustmentRenderTree } from "../live/live-adjustment";
import type { El } from "../studio-element-model";

type ContentNode = Extract<StudioLiveAdjustmentRenderTree, { kind: "content" }>;

/** 기준 요소 하나와 그 위에 잇달아 클리핑된 요소들(그리는 순서). 한 장으로 합쳐 페이지에 얹는다. */
export interface StudioClipRun {
  readonly kind: "clip-run";
  readonly id: string;
  readonly base: ContentNode;
  readonly clipped: readonly ContentNode[];
}

/** 아래에 그린 것을 지우는 획. 제 그림이 없어 묶음에 섞을 수 없다. */
const isErasing = (element: El): boolean => element.type === "draw" && element.mode === "eraser";

/**
 * 같은 단계에 놓인 렌더 노드에서 기준이 같은 클리핑 요소를 찾아 기준과 함께 하나로 묶는다. 묶이지 않는 노드는 그대로 둔다.
 *
 * 지우개 획이나 보정 레이어가 끼면 거기서 끊는다. 뒤에 남은 클리핑 요소는 하나씩 기준의 모양으로 잘라 따로 얹는다.
 *
 * @param clipBaseAt 요소의 위치를 받아 자를 기준을 돌려준다(`createStudioClipBaseResolver`).
 * @param isDrawn 이 레이어에 그리는 요소인지. 숨겼거나 다른 캔버스가 그리는 요소는 묶음에서 뺀다.
 */
export function foldStudioClipRuns(
  nodes: readonly StudioLiveAdjustmentRenderTree[],
  clipBaseAt: (index: number) => { readonly index: number } | null,
  isDrawn: (element: El) => boolean,
): readonly (StudioLiveAdjustmentRenderTree | StudioClipRun)[] {
  const output: (StudioLiveAdjustmentRenderTree | StudioClipRun)[] = [];
  /** 바로 앞에 놓인 요소와 거기에 클리핑된 요소들. 묶음에 넣을 수 없는 것이 나오면 비운다. */
  let open: { readonly base: ContentNode; readonly clipped: ContentNode[] } | null = null;
  for (const node of nodes) {
    if (node.kind !== "content") {
      output.push(node);
      open = null;
      continue;
    }
    if (!isDrawn(node.element)) continue;
    if (open && !node.clipBase && !isErasing(node.element) && clipBaseAt(node.index)?.index === open.base.index) {
      if (open.clipped.length === 0) output[output.length - 1] = { kind: "clip-run", id: `${open.base.id}:clip-run`, ...open };
      open.clipped.push(node);
      continue;
    }
    output.push(node);
    open = isErasing(node.element) ? null : { base: node, clipped: [] };
  }
  return output;
}
