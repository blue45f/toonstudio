import { resolveStudioBrushRenderFamily } from "../brush/brush";
import { resolveStudioBrushRuntimeContract } from "../brush/studio-brush-runtime-contract";
import { studioCompositePathOf } from "./studio-clip-base";
import { withStudioCompositePath } from "./studio-composite-folders";

import type { LayerGroup } from "./layers";
import { isStudioCompositePath, type StudioCompositeFolder } from "@toonstudio/contracts/studio-composite-folder";

/**
 * 지우개가 고른 레이어만 지우게 한다.
 *
 * 레이어는 원래 요소를 하나씩 페이지에 얹는 통과 폴더라서, 지우개가 아래 레이어의 그림까지 지운다. 레이어를 한
 * 장으로 합쳐 얹으면(합성 폴더) 그 안의 그림만 지운다. 첫 지우개 획에서 레이어를 그렇게 바꾼다.
 */
const NORMAL = "source-over";

/** The erase planner reads only these fields, so recovery need not cast raw objects to full elements. */
type StudioEraseLayerElement = {
  readonly type: string;
  readonly groupId?: unknown;
  readonly mode?: unknown;
  readonly brush?: unknown;
  readonly clipBelow?: unknown;
  readonly clipToBelow?: unknown;
  readonly adjustmentLayer?: unknown;
  readonly blendMode?: unknown;
};

function isEraseLayerElement(value: unknown): value is StudioEraseLayerElement {
  return typeof value === "object" && value !== null && "type" in value && typeof value.type === "string";
}

function isRecoveryLayerGroup(value: unknown): value is LayerGroup {
  return typeof value === "object" && value !== null
    && "id" in value && typeof value.id === "string"
    && "name" in value && typeof value.name === "string"
    && (!("collapsed" in value) || value.collapsed === undefined || typeof value.collapsed === "boolean")
    && (!("hidden" in value) || value.hidden === undefined || typeof value.hidden === "boolean")
    && (!("locked" in value) || value.locked === undefined || typeof value.locked === "boolean")
    && (!("compositePath" in value) || value.compositePath === undefined || isStudioCompositePath(value.compositePath));
}


/** 아래 그림을 지우는 획. 투명색으로 칠한 획과, 이름이 지우개인 브러시도 든다. */
export function isStudioEraseStroke(element: StudioEraseLayerElement): boolean {
  return element.type === "draw"
    && (element.mode === "eraser" || resolveStudioBrushRuntimeContract(element.brush)?.operation === "erase");
}

/** 바로 아래의 것으로 잘리는 요소인지. */
export function isStudioClippedElement(element: StudioEraseLayerElement): boolean {
  return element.type === "adjustment" ? element.clipToBelow === true : element.clipBelow === true;
}

/** 요소가 아래 그림과 섞이는 방식. 한 가지로 말할 수 없으면 null이다. */
export function studioBackdropBlend(element: StudioEraseLayerElement): string | null {
  if (element.type === "adjustment" || (element.type === "image" && element.adjustmentLayer)) return null;
  const blendMode = element.blendMode;
  if (blendMode !== undefined && blendMode !== NORMAL && blendMode !== "normal") return typeof blendMode === "string" ? blendMode : null;
  if (element.type !== "draw") return NORMAL;
  // 형광펜은 획마다 아래 그림에 곱해지고, 유화는 한 획 안에서 곱하기와 밝히기를 함께 쓴다.
  const family = resolveStudioBrushRenderFamily(element.brush);
  if (family === "highlighter") return "multiply";
  return family === "oil" && resolveStudioBrushRuntimeContract(element.brush)?.engine !== "dynamic-dabs" ? null : NORMAL;
}

/** 이 레이어의 그림에 레이어 밖의 것이 클리핑되어 있는지. 레이어를 한 장으로 합치면 자르는 모양이 달라진다. */
function clipsSomethingOutside(layerId: string, elements: readonly StudioEraseLayerElement[]): boolean {
  let base: StudioEraseLayerElement | null = null;
  for (const element of elements) {
    if (!isStudioClippedElement(element)) base = element;
    else if (element.groupId !== layerId && base?.groupId === layerId) return true;
  }
  return false;
}

/** 레이어의 그림 사이에 다른 레이어의 그림이 끼어 있는지. 끼어 있으면 토막마다 따로 합쳐져, 맨 위 토막만 지워진다. */
export function isStudioLayerScattered(layerId: string, elements: readonly StudioEraseLayerElement[]): boolean {
  const mine = elements.flatMap(({ groupId }, index) => (groupId === layerId ? [index] : []));
  return mine.length > 0 && mine.at(-1)! - mine[0]! >= mine.length;
}

/**
 * 레이어를 한 장으로 합쳐 얹을 폴더. 합쳐도 지금 보이는 모습이 그대로이고 레이어를 모두 지울 수 있을 때만 돌려준다.
 *
 * 같은 방식으로 섞이는 것끼리는 먼저 섞어 두었다가 한 번에 얹어도 결과가 같다. `waiting`은 함께 확정하는, 칠한 획이다.
 */
function eraseFolder(layer: LayerGroup, elements: readonly StudioEraseLayerElement[], waiting: readonly StudioEraseLayerElement[] = []): StudioCompositeFolder | null {
  if (isStudioLayerScattered(layer.id, elements) || clipsSomethingOutside(layer.id, elements)) return null;
  const blends = new Set<string>();
  for (const element of [...elements, ...waiting]) {
    if (element.groupId !== layer.id) continue;
    // 이미 지우개를 쓴 레이어는 작가가 아래까지 지워진 모습으로 보고 있다. 바꾸면 지운 그림이 되살아난다.
    if (isStudioEraseStroke(element) || isStudioClippedElement(element)) return null;
    const blend = studioBackdropBlend(element);
    if (blend === null) return null;
    blends.add(blend);
  }
  if (blends.size > 1) return null;
  const [blend = NORMAL] = blends;
  // id를 레이어에서 정하면, 함께 그리는 사람이 같은 레이어를 동시에 지워도 같은 폴더가 된다. 폴더 id가 받는 글자만 쓴다.
  return { id: `erase:${layer.id.replace(/[^\w.:-]/gu, "-").slice(0, 58)}`, ...(blend === NORMAL ? {} : { blendMode: blend }) };
}

const withFolder = (groups: readonly LayerGroup[], layerId: string, folder: StudioCompositeFolder): LayerGroup[] =>
  groups.map((group) => (group.id === layerId ? withStudioCompositePath(group, [folder]) : group));

/** 확정하는 획에 레이어의 첫 지우개가 있으면, 함께 바꿀 그룹 목록. 바꿀 것이 없으면 undefined다. */
export function studioErasedLayerPatch(
  groups: readonly LayerGroup[] | undefined, elements: readonly StudioEraseLayerElement[], strokes: readonly StudioEraseLayerElement[],
): { groups: LayerGroup[] } | undefined {
  const waiting = strokes.filter((stroke) => !isStudioEraseStroke(stroke));
  let next: LayerGroup[] | undefined;
  for (const layerId of new Set(strokes.filter(isStudioEraseStroke).map(({ groupId }) => groupId))) {
    const layer = (next ?? groups)?.find(({ id }) => id === layerId);
    if (!layer || studioCompositePathOf(layer)) continue;
    const folder = eraseFolder(layer, elements, waiting);
    if (folder) next = withFolder(next ?? groups!, layer.id, folder);
  }
  return next && { groups: next };
}

/** Project a validated recovery snapshot using exactly the same first-erase layer patch as commit. */
export function studioPendingErasedLayerPatch(
  groups: unknown, elements: readonly unknown[], strokes: readonly unknown[],
): { groups: LayerGroup[] } | undefined {
  if (!strokes.some((stroke) => isEraseLayerElement(stroke) && isStudioEraseStroke(stroke))) return undefined;
  if (!Array.isArray(groups) || !groups.every(isRecoveryLayerGroup)
    || !elements.every(isEraseLayerElement) || !strokes.every(isEraseLayerElement)) return undefined;
  return studioErasedLayerPatch(groups, elements, strokes);
}

/** 지우는 동안 획을 그려 넣을 폴더와, 그 폴더가 있는 그룹 목록. 페이지 전체를 지우는 경우에는 null이다. */
export interface StudioEraseScope {
  readonly folderId: string;
  readonly groups: readonly LayerGroup[];
}

export function studioEraseScope(
  groups: readonly LayerGroup[], elements: readonly StudioEraseLayerElement[], target: LayerGroup | null,
): StudioEraseScope | null {
  if (!target) return null;
  const existing = studioCompositePathOf(target)?.at(-1);
  if (existing) return { folderId: existing.id, groups };
  const folder = eraseFolder(target, elements);
  return folder && { folderId: folder.id, groups: withFolder(groups, target.id, folder) };
}

/** 지우개를 쓴 레이어라서 만든 폴더인지. */
export function isStudioEraseFolder({ id }: StudioCompositeFolder): boolean {
  return id.startsWith("erase:");
}

/** 지우개가 만든, 따로 고른 설정이 없는 폴더인지. 모습은 그대로라 레이어 목록에 표시할 것이 없다. */
export function isStudioPlainEraseFolder({ id, ...settings }: StudioCompositeFolder): boolean {
  return isStudioEraseFolder({ id }) && Object.values(settings).every((value) => value === undefined);
}
