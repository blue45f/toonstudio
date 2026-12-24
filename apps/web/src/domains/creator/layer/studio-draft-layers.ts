/** 무엇을 밑그림으로 볼지. 스포이드 제외, 한 번에 숨기기, 내보낼 때 빼기가 같은 기준을 쓴다. */
import { groupOfItem, type LayerGroup } from "./layers";

import type { StudioLayerRole } from "./studio-layer-role-color";

/** 레이어 템플릿이 만드는 폴더 이름(한국어, 그 밖의 언어). 인쇄에서 빠진다고 적혀 있으므로 안에 든 것은 역할을 정하지 않아도 밑그림이다. */
export const STUDIO_PRINT_EXCLUDED_FOLDER_NAMES = ["밑그림 (인쇄 제외)", "Rough (not printed)"] as const;

/** 레이어 템플릿이 아직 아무것도 그리지 않은 자리에 놓는 투명한 그림. */
export const STUDIO_EMPTY_LAYER_SRC =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVQI12NgAAIAAAUAAeImBZsAAAAASUVORK5CYII=";

export interface StudioDraftCandidate {
  readonly type?: string;
  readonly layerRole?: StudioLayerRole;
  readonly groupId?: string;
  /** 따라 그리려고 깐 포즈 틀. 화면에서도 밑그림이라고 부른다. */
  readonly emeresSourceId?: string;
}

const isDraftRole = (role: StudioLayerRole | undefined): boolean => role === "rough" || role === "storyboard";

/**
 * 작가가 정한 역할이 먼저다. 밑그림 폴더 안에서도 «선화»로 정한 것은 밑그림이 아니다.
 * 컷은 밑그림으로 보지 않는다. 컷을 숨기면 안에 그린 그림이 테두리 밖으로 나오거나 함께 사라진다.
 */
export function isStudioDraftElement(element: StudioDraftCandidate, groups: readonly LayerGroup[]): boolean {
  if (element.type === "frame") return false;
  if (element.layerRole) return isDraftRole(element.layerRole);
  const folder = groupOfItem({ id: "", groupId: element.groupId }, groups);
  return Boolean(element.emeresSourceId) || STUDIO_PRINT_EXCLUDED_FOLDER_NAMES.some((name) => name === folder?.name);
}

/** 폴더 이름이나 포즈 틀이라서 밑그림이던 것에 역할을 적은 사본. 다른 폴더로 옮겨도 밑그림으로 남는다. */
export const withDraftRole = <Item extends StudioDraftCandidate>(element: Item, groups: readonly LayerGroup[]): Item =>
  (!element.layerRole && isStudioDraftElement(element, groups) ? { ...element, layerRole: "rough" } : element);

/** 밑그림끼리 합친 것의 역할. 맨 위의 것을 따르고, 하나라도 밑그림이 아니면 정하지 않는다. */
export function mergedDraftRole(
  ids: readonly string[], elements: readonly (StudioDraftCandidate & { readonly id: string })[], groups: readonly LayerGroup[],
): Pick<StudioDraftCandidate, "layerRole"> {
  const sources = elements.filter(({ id }) => ids.includes(id));
  if (sources.length === 0 || !sources.every((element) => isStudioDraftElement(element, groups))) return {};
  return { layerRole: sources.at(-1)?.layerRole ?? "rough" };
}

/** 밑그림만 들어 있는 레이어에 이어 그은 획의 역할. 획마다 다시 정하지 않아도 함께 숨기고 뺄 수 있다. */
export function inheritedDraftRole(
  groupId: string, elements: readonly StudioDraftCandidate[],
): Pick<StudioDraftCandidate, "layerRole"> {
  const members = elements.filter((element) => element.groupId === groupId);
  const role = members.at(-1)?.layerRole;
  return members.every(({ layerRole }) => isDraftRole(layerRole)) && role ? { layerRole: role } : {};
}
