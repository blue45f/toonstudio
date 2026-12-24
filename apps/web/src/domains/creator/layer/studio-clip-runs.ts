import type { StudioLiveAdjustmentRenderTree } from "../live/live-adjustment";
import type { El } from "../studio-element-model";

/** 묶음의 기준이 되거나 묶음에 드는 것. 요소 하나이거나, 합성 폴더를 합친 한 장이다. */
export type StudioClipRunNode = Extract<StudioLiveAdjustmentRenderTree, { kind: "content" | "folder" }>;

/** 기준 하나와 그 위에 잇달아 클리핑된 것들(그리는 순서). 한 장으로 합쳐 페이지에 얹는다. */
export interface StudioClipRun {
  readonly kind: "clip-run";
  readonly id: string;
  readonly base: StudioClipRunNode;
  readonly clipped: readonly StudioClipRunNode[];
}

/** 아래에 그린 것을 지우는 획. 제 그림이 없어 묶음에 섞을 수 없다. */
const isErasing = (node: StudioClipRunNode): boolean =>
  node.kind === "content" && node.element.type === "draw" && node.element.mode === "eraser";

/**
 * 같은 단계에 놓인 렌더 노드에서 기준이 같은 것을 찾아 기준과 함께 하나로 묶는다. 묶이지 않는 노드는 그대로 둔다.
 *
 * 지우개 획이나 보정 레이어가 끼면 거기서 끊는다. 뒤에 남은 것은 하나씩 기준의 모양으로 잘라 따로 얹는다.
 * 반투명한 마스크를 한 번만 거는 것과 각각 거는 것은 알파와 색이 다르므로 기존 원고의 합성 순서를 지킨다.
 *
 * @param isDrawn 이 레이어에 그리는 요소인지. 숨겼거나 다른 캔버스가 그리는 요소는 묶음에서 뺀다.
 */
export function foldStudioClipRuns(
  nodes: readonly StudioLiveAdjustmentRenderTree[],
  isDrawn: (element: El) => boolean,
): readonly (StudioLiveAdjustmentRenderTree | StudioClipRun)[] {
  const output: (StudioLiveAdjustmentRenderTree | StudioClipRun)[] = [];
  /** 바로 앞에 놓인 것과 거기에 클리핑된 것들. 묶음에 넣을 수 없는 것이 나오면 비운다. */
  let open: { readonly base: StudioClipRunNode; readonly clipped: StudioClipRunNode[] } | null = null;
  for (const node of nodes) {
    if (node.kind !== "content" && node.kind !== "folder") {
      output.push(node);
      open = null;
      continue;
    }
    if (node.kind === "content" && !isDrawn(node.element)) continue;
    if (open && node.clipBase === open.base && !isErasing(node)) {
      if (open.clipped.length === 0) output[output.length - 1] = { kind: "clip-run", id: `${open.base.id}:clip-run`, ...open };
      open.clipped.push(node);
      continue;
    }
    output.push(node);
    open = isErasing(node) ? null : { base: node, clipped: [] };
  }
  return output;
}
