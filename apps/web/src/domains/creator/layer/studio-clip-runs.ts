import { studioRenderTreeComposite, type StudioLiveAdjustmentRenderTree } from "../live/live-adjustment";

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

/** 묶음이 끊긴 뒤에 잇달아 남은, 기준이 같고 보통으로 덮는 것들(그리는 순서). 기준의 모양을 한 번만 그려 함께 자른다. */
export interface StudioClipRunRest {
  readonly kind: "clip-run-rest";
  readonly id: string;
  readonly clipBase: StudioLiveAdjustmentRenderTree;
  readonly clipped: readonly StudioClipRunNode[];
}

/** 모으고 있는 것들. */
interface OpenRest extends Omit<StudioClipRunRest, "kind"> {
  readonly clipped: StudioClipRunNode[];
}
const openRest = (node: StudioClipRunNode, clipBase: StudioLiveAdjustmentRenderTree): OpenRest =>
  ({ id: `${node.id}:clip-run-rest`, clipBase, clipped: [node] });

/** 아래에 그린 것을 지우는 획. 제 그림이 없어 묶음에 섞을 수 없다. */
const isErasing = (node: StudioClipRunNode): boolean =>
  node.kind === "content" && node.element.type === "draw" && node.element.mode === "eraser";

/**
 * 같은 단계에 놓인 렌더 노드에서 기준이 같은 것을 찾아 기준과 함께 하나로 묶는다. 묶이지 않는 노드는 그대로 둔다.
 *
 * 지우개 획이나 보정 레이어가 끼면 거기서 끊는다. 뒤에 남은 것은 기준의 모양으로 잘라 따로 얹는다. 기준이 획 수백 개를 담은 폴더면
 * 그 모양을 그리는 데 오래 걸리므로, 잇달아 남은 것은 모아서 한 번에 자른다.
 *
 * @param isDrawn 이 레이어에 그리는 요소인지. 숨겼거나 다른 캔버스가 그리는 요소는 묶음에서 뺀다.
 */
export function foldStudioClipRuns(
  nodes: readonly StudioLiveAdjustmentRenderTree[],
  isDrawn: (element: El) => boolean,
): readonly (StudioLiveAdjustmentRenderTree | StudioClipRun | StudioClipRunRest)[] {
  const output: (StudioLiveAdjustmentRenderTree | StudioClipRun | StudioClipRunRest)[] = [];
  /** 바로 앞에 놓인, 한 번에 자를 수 있는 것들. */
  let open: OpenRest | null = null;
  for (const node of foldRuns(nodes, isDrawn)) {
    // 바탕과 섞는 것(곱하기, 지우개 획 등)은 다른 것과 먼저 합치면 결과가 달라진다.
    if ((node.kind !== "content" && node.kind !== "folder") || !node.clipBase || studioRenderTreeComposite(node) !== "source-over") {
      output.push(node);
      open = null;
    } else if (open?.clipBase === node.clipBase) {
      if (open.clipped.length === 1) output[output.length - 1] = { kind: "clip-run-rest", ...open };
      open.clipped.push(node);
    } else {
      output.push(node);
      open = openRest(node, node.clipBase);
    }
  }
  return output;
}

function foldRuns(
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
