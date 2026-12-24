import { StudioLiveAdjustmentMetadataSchema } from "../contracts/studio-live-adjustment-contract";
import { createEmptyStudioAdjustmentStack } from "../filter/adjustment-stack";
import { studioElementClipTree } from "../layer/studio-clip-base";
import { isStudioCrdtBg3dImageReferenceForElement } from "./studio-crdt-bg3d-image-reference";

import type { LayerGroup } from "../layer/layers";
import type { El, ImageEl } from "../studio-element-model";
import type { StudioClipNode } from "@toonstudio/contracts/studio-clip-run";
import type { StudioCompositeFolder } from "@toonstudio/contracts/studio-composite-folder";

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

/**
 * 화면에 그리는 순서대로 놓인 노드.
 *
 * `clipBase`는 이 노드를 자를 기준이다. 요소, 합성 폴더, 접어 넣은 보정 가운데 하나이고, 자르지 않거나 기준을 숨겼으면 없다.
 */
export type StudioLiveAdjustmentRenderTree =
  | { kind: "underlay"; id: string }
  | { kind: "content"; id: string; element: El; index: number; clipBase?: StudioLiveAdjustmentRenderTree }
  | { kind: "folder"; id: string; folder: StudioCompositeFolder; children: StudioLiveAdjustmentRenderTree[]; clipBase?: StudioLiveAdjustmentRenderTree }
  | { kind: "group"; id: string; children: StudioLiveAdjustmentRenderTree[] }
  | { kind: "adjustment"; id: string; index: number; element: StudioLiveAdjustmentElement; composite: string; isolatedSource: boolean; children: StudioLiveAdjustmentRenderTree[] }
  | { kind: "adjustment-el"; id: string; index: number; element: Extract<El, { type: "adjustment" }>; composite: string; isolatedSource: boolean; children: StudioLiveAdjustmentRenderTree[] };

/** 요소가 아래 그림에 겹쳐지는 합성 모드. 지우개는 아래를 지운다. */
export function studioElementComposite(element: El, completedSheet = false): string {
  if (element.type === "draw" && element.mode === "eraser") return "destination-out";
  if (element.type === "image" && element.blendMode === "destination-out" && !completedSheet) {
    // Native six-pass images intentionally support Canvas Porter-Duff modes. The project/CRDT
    // admission verifies their manifest, and the render edge requires the matching reference
    // and canonical artifact locator, not an arbitrary imported role marker or ordinary URL.
    const native = typeof element.groupId === "string" && element.groupId.length > 0 && (element.bg3dLtRole !== "main-line" || /^studio-opfs-cas:sha256:[a-f0-9]{64}$/u.test(element.src))
      && isStudioCrdtBg3dImageReferenceForElement(element.id, {
        elementType: element.type, src: element.src, blendMode: element.blendMode,
        bg3dLtBundleReference: element.bg3dLtBundleReference, bg3dLtBundleId: element.bg3dLtBundleId,
        bg3dLtRole: element.bg3dLtRole, bg3dLtRenderMode: element.bg3dLtRenderMode,
      });
    if (!native) return "source-over";
  }
  return element.blendMode ?? "source-over";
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

/** 노드를 바탕에 겹치는 합성 모드. */
export function studioRenderTreeComposite(node: StudioLiveAdjustmentRenderTree | undefined, completedSheet = false): string {
  if (!node || node.kind === "group" || node.kind === "underlay") return "source-over";
  if (node.kind === "folder") return node.folder.blendMode ?? "source-over";
  if (node.kind === "adjustment" || node.kind === "adjustment-el") return node.composite;
  return studioElementComposite(node.element, completedSheet);
}

/** 보정 요소가 바로 아래에 놓인 것 하나에만 걸리는지. 보정 요소가 아니면 null이다. */
function isolatedAdjustment(element: El): boolean | null {
  if (element.type === "adjustment") return element.clipToBelow === true;
  if (!isStudioLiveAdjustment(element)) return null;
  return element.clipBelow ?? (StudioLiveAdjustmentMetadataSchema.parse(element.adjustmentLayer).scope === "clip-previous");
}

/** 이어지고 있는 그룹. 보정이 나오면 그때까지 놓인 것을 `children`으로 옮겨 노드 하나로 묶는다. */
interface GroupRun { readonly id: string; readonly start: number; children?: StudioLiveAdjustmentRenderTree[] }

/** 요소가 같은 그룹이면 잇고, 그룹이 바뀌면 새로 시작한다. 그룹 밖이면 끊는다. */
const continueGroupRun = (run: GroupRun | null, groupId: string | undefined, start: number): GroupRun | null =>
  !groupId ? null : run?.id === groupId ? run : { id: groupId, start };

/**
 * 요소를 그리는 순서대로 놓고, 보정과 합성 폴더가 거느리는 것을 그 안에 접어 넣는다.
 *
 * 보정은 같은 단계에서 자기 아래에 놓인 것 전부에 걸리고, 클리핑된 보정은 바로 아래 하나에만 걸린다. 그룹 안의 보정은 그 그룹에만 걸리므로 그때는
 * 그룹을 노드로 묶는다. 보정이 없는 그룹은 묶지 않는다. 그래야 클리핑 묶음이 그룹을 넘어 이어져도 한 장으로 합칠 수 있다. 합성 폴더 안에서는 그룹의
 * 경계를 보지 않는다.
 */
export function buildStudioLiveAdjustmentRenderTree(
  elements: readonly El[], visible: (element: El) => boolean,
  { groups = [], underlayId }: { readonly groups?: readonly LayerGroup[]; readonly underlayId?: string | undefined } = {},
): StudioLiveAdjustmentRenderTree[] {
  /** 보정 레이어에는 자기 알파가 없다. 그 위에 클리핑한 것은 접어 넣은 합성 결과로 자른다. */
  const drawn = new Map<StudioClipNode, StudioLiveAdjustmentRenderTree>();
  const folderCounts = new Map<string, number>();

  const layOut = (nodes: readonly StudioClipNode[], output: StudioLiveAdjustmentRenderTree[]): StudioLiveAdjustmentRenderTree[] => {
    let run: GroupRun | null = null;
    const gather = (group: GroupRun): StudioLiveAdjustmentRenderTree[] => {
      if (group.children) return group.children;
      const children = output.splice(group.start);
      output.push({ kind: "group", id: group.id, children });
      group.children = children;
      return children;
    };
    for (const node of nodes) {
      const base = node.base && drawn.get(node.base);
      const clip = base ? { clipBase: base } : {};
      if (node.kind === "folder") {
        const children = layOut(node.children, []);
        if (children.length === 0) continue;
        const count = folderCounts.get(node.folder.id) ?? 0;
        folderCounts.set(node.folder.id, count + 1);
        const folder: StudioLiveAdjustmentRenderTree = {
          kind: "folder", id: count === 0 ? node.folder.id : `${node.folder.id}:${count}`, folder: node.folder, children, ...clip,
        };
        drawn.set(node, folder);
        output.push(folder);
        run = null;
        continue;
      }
      const { index } = node;
      const element = elements[index];
      if (element === undefined || !visible(element)) continue;
      const previous: GroupRun | null = run;
      run = continueGroupRun(previous, node.parent === null ? element.groupId : undefined, output.length);

      const isolatedSource = isolatedAdjustment(element);
      if (isolatedSource === null) {
        const content: StudioLiveAdjustmentRenderTree = { kind: "content", id: element.id, element, index, ...clip };
        drawn.set(node, content);
        (run?.children ?? output).push(content);
        continue;
      }
      // 그룹 바로 위에 클리핑한 보정은 그룹의 맨 위 요소가 아니라 그룹 전체에 걸린다.
      if (!run && isolatedSource && previous) gather(previous);
      const scope = run ? gather(run) : output;
      const children = !isolatedSource ? scope.splice(0) : scope.at(-1)?.kind === "underlay" ? [] : scope.splice(-1);
      // 조정 레이어 자신의 블렌드·불투명도는 픽셀 패스가 적용한다. 그룹에는 따로 그린 기준의 합성 모드를 건다.
      // An empty adjustment has no pixels, but retains a real mount and capture failure fence.
      const own = { id: element.id, index, composite: isolatedSource ? studioRenderTreeComposite(children[0]) : "source-over", isolatedSource, children };
      const folded: StudioLiveAdjustmentRenderTree | null = element.type === "adjustment" ? { kind: "adjustment-el", element, ...own }
        : isStudioLiveAdjustment(element) ? { kind: "adjustment", element, ...own } : null;
      if (!folded) continue;
      drawn.set(node, folded);
      scope.push(folded);
    }
    return output;
  };
  return layOut(studioElementClipTree(elements, groups).roots, underlayId ? [{ kind: "underlay", id: underlayId }] : []);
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

/**
 * Immutable element identities bound cache keys to element count, never image/stroke payload size.
 *
 * 자르는 기준이 같은 나무에 먼저 나왔으면 이름만 적는다. 기준은 늘 자르는 것보다 아래에 있다.
 */
export function studioLiveAdjustmentRenderRevision(node: StudioLiveAdjustmentRenderTree, seen: Set<StudioLiveAdjustmentRenderTree> = new Set()): string {
  seen.add(node);
  if (node.kind === "underlay") return `underlay:${node.id}`;
  const clipBase = "clipBase" in node ? node.clipBase : undefined;
  const clip = !clipBase ? "" : seen.has(clipBase) ? clipBase.id : studioLiveAdjustmentRenderRevision(clipBase, seen);
  if (node.kind === "content") return `content:${studioLiveAdjustmentObjectRevision(node.element)}:${clip}`;
  const own = node.kind === "group" ? node.id : studioLiveAdjustmentObjectRevision(node.kind === "folder" ? node.folder : node.element);
  return `${node.kind}:${own}:${clip}[${node.children.map((child) => studioLiveAdjustmentRenderRevision(child, seen)).join(",")}]`;
}
