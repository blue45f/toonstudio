/**
 * `.clip` 색조 보정이 걸리는 레이어와, 보정을 Studio의 어디에 둘지 정한다.
 *
 * CSP의 보정은 자신보다 아래에 그려진 모든 것에 걸린다. 통과 폴더는 바탕 위에 바로 그리므로 범위를 막지 않고, 따로 합치는 폴더(컷 틀 폴더도) 안의 보정은
 * 그 폴더의 내용에만 걸린다. 클리핑된 보정은 기준과 함께 합치는 묶음에만 걸린다(설계 문서 3.15절).
 *
 * Studio의 보정은 그룹 안에 두면 같은 그룹에서 자신의 바로 아래로 이어진 요소에만, 그룹 밖에 두면 페이지의 아래 전부에 걸린다. 폴더마다 다른 그룹이
 * 되므로 보정이 걸릴 레이어가 여러 폴더에 있으면 그룹 안의 보정은 닿지 못한다. 그때는 그룹 밖에 두고, 걸릴 곳만 남긴 마스크를 단다.
 */
import type { ClipLayer } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import type { El } from "../studio-element-model";
import { clipEnclosingFolders } from "./clip-folder-groups";

/** 레이어를 따로 합치는 가장 안쪽 폴더. 없으면 레이어는 페이지에 바로 그려진다. */
export function clipIsolatedFolder(layers: readonly ClipLayer[], layer: ClipLayer): ClipLayer | undefined {
  return clipEnclosingFolders(layers, layer).find(({ passThrough }) => !passThrough);
}

/**
 * `adjustment`가 제대로 걸리려면 자신보다 아래에 있는 `below`에 닿아야 하는지. 클리핑된 보정은 기준만 본다. 같은 기준에 클리핑된 다른 레이어는 기준과
 * 보정 사이에 있으므로, 기준에 닿으면 그것들에도 닿는다.
 */
export function mustReachClipLayer(layers: readonly ClipLayer[], adjustment: ClipLayer, below: ClipLayer): boolean {
  const path = [below, ...clipEnclosingFolders(layers, below)];
  const { clipBase } = adjustment;
  if (clipBase !== null) return path.some(({ index }) => index === clipBase);
  const folder = clipIsolatedFolder(layers, adjustment);
  return folder === undefined || path.includes(folder);
}

/** `groupId` 그룹의 맨 위에 둔 보정이 `isReached`인 요소 모두에 닿는지. `elements`는 지금까지 놓은 요소이고 뒤쪽이 먼저다. */
export function reachesFromClipGroup(groupId: string | undefined, elements: readonly El[], isReached: (element: El) => boolean): boolean {
  if (groupId === undefined) return true;
  const start = elements.findLastIndex((element) => element.groupId !== groupId) + 1;
  return !elements.slice(0, start).some(isReached);
}
