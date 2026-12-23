/**
 * 레이어와 요소의 불투명도.
 *
 * 레이어의 획을 하나씩 옅게 하면 획이 겹친 곳은 짙게 남고, 지우개 획까지 옅어져 지운 그림이 비친다. 그래서 레이어를 통째로 고르면 한 장으로 합쳐
 * 얹는 폴더에 한 번만 건다.
 */
import { studioPaintModelForDimming } from "../brush/studio-stroke-paint-model";
import { setStudioGroupComposite } from "./studio-composite-folders";
import { studioCompositePathOf } from "./studio-clip-base";
import { isStudioClippedElement, isStudioEraseStroke, isStudioLayerScattered, studioBackdropBlend } from "./studio-layer-erase-scope";

import type { El } from "../studio-element-model";
import type { LayerGroup } from "./layers";
import type { StudioCompositeFolder } from "@toonstudio/contracts/studio-composite-folder";

/** 요소 하나의 불투명도를 바꿀 때 함께 바꿀 칸. */
export function studioElementOpacityPatch(element: El, opacity: number): Partial<El> {
  const paintModel = element.type === "draw" && opacity < 1 ? studioPaintModelForDimming(element) : undefined;
  return paintModel ? { opacity, paintModel } : { opacity };
}

/** 여럿을 함께 옅게 할 때 실제로 바꿀 것. 지우개 획을 옅게 하면 지운 그림이 비치므로 뺀다. 지우개만 골랐으면 그대로 바꾼다. */
export function studioOpacityTargets(selected: readonly El[]): readonly El[] {
  const painted = selected.filter((element) => !isStudioEraseStroke(element));
  return painted.length > 0 ? painted : selected;
}

const isAdjustment = (element: El): boolean => element.type === "adjustment" || (element.type === "image" && Boolean(element.adjustmentLayer));

/** 이 레이어만 담은 폴더. 다른 레이어도 담은 폴더에 걸면 그 레이어까지 옅어진다. */
function ownFolder(layer: LayerGroup, groups: readonly LayerGroup[]): StudioCompositeFolder | null {
  const folder = studioCompositePathOf(layer)?.at(-1);
  const isShared = groups.some((group) => group.id !== layer.id && studioCompositePathOf(group)?.some(({ id }) => id === folder?.id));
  return folder && !isShared ? folder : null;
}

/** id를 레이어에서 정하면, 함께 그리는 사람이 같은 레이어를 동시에 옅게 해도 같은 폴더가 된다. 폴더 id가 받는 글자만 쓴다. */
const opacityFolderId = ({ id }: LayerGroup): string => `layer:${id.replace(/[^\w.:-]/gu, "-").slice(0, 58)}`;

/** 레이어를 한 장으로 합쳐 얹을 때의 혼합 모드. 합치면 100%일 때의 모습부터 달라지는 레이어면 null이다. */
function isolatedBlend(layer: LayerGroup, elements: readonly El[]): Pick<StudioCompositeFolder, "blendMode"> | null {
  if (isStudioLayerScattered(layer.id, elements)) return null;
  const blends = new Set<string>();
  let base: El | null = null;
  for (const element of elements) {
    const isMine = element.groupId === layer.id;
    if (!isStudioClippedElement(element)) base = element;
    // 레이어의 안과 밖이 서로 자르고 있으면, 합친 뒤에는 자르는 모양이 달라진다.
    else if (isMine !== (base?.groupId === layer.id)) return null;
    if (!isMine) continue;
    // 아래 그림 전체에 거는 보정과, 아래까지 지우는 예전 지우개는 합치면 레이어 안에만 걸린다.
    if (isStudioEraseStroke(element) || isAdjustment(element)) return null;
    const blend = studioBackdropBlend(element);
    if (blend === null) return null;
    blends.add(blend);
  }
  // 다른 혼합 모드를 한 장으로 고립시키면 아래 레이어와 섞이는 결과부터 바뀐다.
  if (blends.size > 1) return null;
  const [blend] = blends;
  return blend && blend !== "source-over" ? { blendMode: blend } : {};
}

/**
 * 고른 것이 레이어 하나의 전부이고 레이어 한 장으로 옅게 할 수 있으면 그 레이어. 아니면 고른 요소에 하나씩 걸어야 한다.
 *
 * 컷은 불투명도를 쓰지 않으므로 컷이 든 레이어는 돌려주지 않는다.
 */
export function studioSelectedLayer(selected: readonly El[], elements: readonly El[], groups: readonly LayerGroup[]): LayerGroup | null {
  const layerId = selected[0]?.groupId;
  if (selected.length < 2 || layerId === undefined || selected.some(({ groupId, type }) => groupId !== layerId || type === "frame")) return null;
  if (elements.filter(({ groupId }) => groupId === layerId).length !== selected.length) return null;
  const layer = groups.find(({ id }) => id === layerId);
  return layer && (ownFolder(layer, groups) || isolatedBlend(layer, elements)) ? layer : null;
}

/** 레이어 한 장에 걸린 불투명도. 요소마다 정한 불투명도는 세지 않는다. */
export const studioLayerOpacity = (layer: LayerGroup, groups: readonly LayerGroup[]): number => ownFolder(layer, groups)?.opacity ?? 1;

/** 레이어 한 장의 불투명도를 바꾼 그룹 목록. `studioSelectedLayer`가 돌려준 레이어에만 쓴다. */
export function setStudioLayerOpacity(groups: LayerGroup[], elements: readonly El[], layer: LayerGroup, opacity: number): LayerGroup[] {
  const own = ownFolder(layer, groups);
  const blend = isolatedBlend(layer, elements);
  // 불투명도를 걸려고 만든 폴더는 100%로 되돌리면 걷어 낸다. 남겨 두면 다른 레이어와 한 장으로 합칠 수 없다.
  const isDone = own?.id === opacityFolderId(layer) && opacity >= 1 && blend !== null && own.blendMode === blend.blendMode && !own.clipBelow;
  return setStudioGroupComposite(groups, layer.id, own?.id ?? null, isDone ? null : { ...(own ? {} : blend), opacity }, () => opacityFolderId(layer));
}
