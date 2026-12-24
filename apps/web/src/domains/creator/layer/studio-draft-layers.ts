/** 무엇을 밑그림으로 볼지. 스포이드 제외, 한 번에 숨기기, 내보낼 때 빼기가 같은 기준을 쓴다. */
import { groupOfItem, type LayerGroup } from "./layers";

import type { StudioLayerRole } from "./studio-layer-role-color";

/** 레이어 템플릿이 만드는 폴더 이름. 인쇄에서 빠진다고 적혀 있으므로 안에 든 것은 역할을 정하지 않아도 밑그림이다. */
export const STUDIO_PRINT_EXCLUDED_FOLDER_NAME = "밑그림 (인쇄 제외)";

export interface StudioDraftCandidate {
  readonly layerRole?: StudioLayerRole;
  readonly groupId?: string;
  /** 따라 그리려고 깐 포즈 틀. 화면에서도 밑그림이라고 부른다. */
  readonly emeresSourceId?: string;
}

const isDraftRole = (role: StudioLayerRole | undefined): boolean => role === "rough" || role === "storyboard";

/** 작가가 정한 역할이 먼저다. 밑그림 폴더 안에서도 «선화»로 정한 것은 밑그림이 아니다. */
export function isStudioDraftElement(element: StudioDraftCandidate, groups: readonly LayerGroup[]): boolean {
  if (element.layerRole) return isDraftRole(element.layerRole);
  return Boolean(element.emeresSourceId)
    || groupOfItem({ id: "", groupId: element.groupId }, groups)?.name === STUDIO_PRINT_EXCLUDED_FOLDER_NAME;
}

/** 밑그림만 들어 있는 레이어에 이어 그은 획의 역할. 획마다 다시 정하지 않아도 함께 숨기고 뺄 수 있다. */
export function inheritedDraftRole(
  groupId: string, elements: readonly StudioDraftCandidate[],
): Pick<StudioDraftCandidate, "layerRole"> {
  const members = elements.filter((element) => element.groupId === groupId);
  const role = members.at(-1)?.layerRole;
  return members.every(({ layerRole }) => isDraftRole(layerRole)) && role ? { layerRole: role } : {};
}
