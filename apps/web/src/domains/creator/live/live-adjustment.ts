import { StudioLiveAdjustmentMetadataSchema } from "../contracts/studio-live-adjustment-contract";
import { createEmptyStudioAdjustmentStack } from "../filter/adjustment-stack";
import { studioElementClipBases } from "../layer/studio-clip-base";

import type { El, ImageEl } from "../studio-element-model";

export const STUDIO_ADJUSTMENT_PLACEHOLDER_SRC = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR42mNgAAIAAAUAAen63NgAAAAASUVORK5CYII=";
export type StudioLiveAdjustmentElement = ImageEl & El & { adjustmentLayer: { version: 1; scope: "composite-below" | "clip-previous" } };
export function isStudioLiveAdjustment(element: El): element is StudioLiveAdjustmentElement {
  return element.type === "image" && element.adjustmentLayer !== undefined;
}

export function createStudioLiveAdjustment(id: string, width: number, height: number): StudioLiveAdjustmentElement {
  if (!id || !Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
    throw new Error("보정 레이어의 문서 크기가 올바르지 않아요.");
  }
  return { id, type: "image", name: "보정 레이어", src: STUDIO_ADJUSTMENT_PLACEHOLDER_SRC,
    x: 0, y: 0, width, height, rotation: 0, opacity: 1,
    adjustmentLayer: { version: 1, scope: "composite-below" }, smartFilters: createEmptyStudioAdjustmentStack() };
}

export type StudioLiveAdjustmentRenderTree =
  | { kind: "underlay"; id: string }
  | { kind: "content"; id: string; element: El; index: number; clipBase?: StudioLiveAdjustmentRenderTree }
  | { kind: "group"; id: string; children: StudioLiveAdjustmentRenderTree[] }
  | { kind: "adjustment"; id: string; index: number; element: StudioLiveAdjustmentElement; composite: string; isolatedSource: boolean; children: StudioLiveAdjustmentRenderTree[] }
  | { kind: "adjustment-el"; id: string; index: number; element: Extract<El, { type: "adjustment" }>; composite: string; isolatedSource: boolean; children: StudioLiveAdjustmentRenderTree[] };

/** 요소가 아래 그림에 겹쳐지는 합성 모드. 지우개는 아래를 지운다. */
export function studioElementComposite(element: El): string {
  return element.type === "draw" && element.mode === "eraser" ? "destination-out" : element.blendMode ?? "source-over";
}

/**
 * 문서에서 획을 감싼 그룹에 걸 합성 모드. 지우개 획은 아래를 지운다.
 *
 * 아래 그림에 가두거나 기준 그림으로 쓸 때는 걸지 않는다. 그때는 획을 빈 장에 따로 그린 뒤 그 한 장에 바깥 합성을 쓰는데,
 * 빈 장에서 지우거나 겹친 만큼만 남기면 획이 통째로 사라진다.
 */
export function studioDrawGroupComposite(element: El, outerComposite: string | undefined): "destination-out" | undefined {
  return element.type === "draw" && element.mode === "eraser" && outerComposite === undefined ? "destination-out" : undefined;
}

function treeComposite(node: StudioLiveAdjustmentRenderTree | undefined): string {
  if (!node || node.kind === "group" || node.kind === "underlay") return "source-over";
  if (node.kind === "adjustment" || node.kind === "adjustment-el") return node.composite;
  return studioElementComposite(node.element);
}

function foldScope(nodes: StudioLiveAdjustmentRenderTree[], clipBases: readonly (number | null)[]): StudioLiveAdjustmentRenderTree[] {
  const output: StudioLiveAdjustmentRenderTree[] = [];
  // 보정 레이어에는 자기 알파가 없다. 그 위에 클리핑한 요소는 접어 넣은 합성 결과로 자른다.
  const folded = new Map<number | null, StudioLiveAdjustmentRenderTree>();
  const fold = (node: Extract<StudioLiveAdjustmentRenderTree, { kind: "adjustment" | "adjustment-el" }>) => {
    folded.set(node.index, node);
    output.push(node);
  };
  for (const node of nodes) {
    if (node.kind === "content" && node.element.type === "adjustment") {
      // 문서 조정 레이어(AdjustmentEl) — 라이브 조정과 같은 접기 규칙을 쓴다:
      // 클립이면 바로 아래 일반 요소 1개만, 아니면 아래쪽 전체를 자식으로 삼는다.
      const isolatedSource = node.element.clipToBelow === true;
      const children = isolatedSource
        ? output[output.length - 1]?.kind === "underlay" ? [] : output.splice(-1)
        : output.splice(0);
      // 조정 레이어 자신의 블렌드·불투명도는 픽셀 패스가 적용한다. 그룹에는 따로 그린 기준의 합성 모드를 건다.
      fold({ kind: "adjustment-el", id: node.id, index: node.index, element: node.element,
        composite: isolatedSource ? treeComposite(children[0]) : "source-over", isolatedSource, children });
      continue;
    }
    if (node.kind !== "content") {
      output.push(node);
      continue;
    }
    if (!isStudioLiveAdjustment(node.element)) {
      const clipBase = folded.get(clipBases[node.index] ?? null);
      output.push(clipBase ? { ...node, clipBase } : node);
      continue;
    }
    const metadata = StudioLiveAdjustmentMetadataSchema.parse(node.element.adjustmentLayer);
    const isolatedSource = (node.element.clipBelow ?? (metadata.scope === "clip-previous"));
    const children = isolatedSource
      ? output[output.length - 1]?.kind === "underlay" ? [] : output.splice(-1)
      : output.splice(0);
    // An empty adjustment has no pixels, but retains a real mount and capture failure fence.
    fold({ kind: "adjustment", id: node.id, index: node.index, element: node.element,
      composite: isolatedSource ? treeComposite(children[0]) : "source-over", isolatedSource, children });
  }
  return output;
}

/** Group runs stay in painter order; root adjustments include preceding groups as composite inputs. */
export function buildStudioLiveAdjustmentRenderTree(
  elements: readonly El[], visible: (element: El) => boolean, underlayId?: string,
): StudioLiveAdjustmentRenderTree[] {
  const roots: StudioLiveAdjustmentRenderTree[] = underlayId ? [{ kind: "underlay", id: underlayId }] : [];
  let group: Extract<StudioLiveAdjustmentRenderTree, { kind: "group" }> | undefined;
  elements.forEach((element, index) => {
    if (!visible(element)) return;
    const node: StudioLiveAdjustmentRenderTree = { kind: "content", id: element.id, element, index };
    if (!element.groupId) { group = undefined; roots.push(node); return; }
    if (!group || group.id !== element.groupId) { group = { kind: "group", id: element.groupId, children: [] }; roots.push(group); }
    group.children.push(node);
  });
  const clipBases = studioElementClipBases(elements);
  for (const root of roots) if (root.kind === "group") root.children = foldScope(root.children, clipBases);
  return foldScope(roots, clipBases);
}


const liveAdjustmentRevisions = new WeakMap<object, number>();
let nextLiveAdjustmentRevision = 0;
export function studioLiveAdjustmentObjectRevision(value: object): number {
  let revision = liveAdjustmentRevisions.get(value);
  if (revision === undefined) {
    revision = ++nextLiveAdjustmentRevision;
    liveAdjustmentRevisions.set(value, revision);
  }
  return revision;
}

/** Immutable element identities bound cache keys to element count, never image/stroke payload size. */
export function studioLiveAdjustmentRenderRevision(node: StudioLiveAdjustmentRenderTree): string {
  if (node.kind === "underlay") return `underlay:${node.id}`;
  if (node.kind === "content") return `content:${studioLiveAdjustmentObjectRevision(node.element)}:${node.clipBase ? studioLiveAdjustmentRenderRevision(node.clipBase) : ""}`;
  const own = node.kind === "adjustment" || node.kind === "adjustment-el" ? studioLiveAdjustmentObjectRevision(node.element) : node.id;
  return `${node.kind}:${own}[${node.children.map(studioLiveAdjustmentRenderRevision).join(",")}]`;
}
