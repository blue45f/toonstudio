import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

import { collectStudioBg3dEffectivelyVisibleEntityIds, readStudioBg3dHiddenTagSet } from "./studio-bg3d-hierarchy";
import type { StudioBg3dLiveSceneSnapshot } from "./studio-bg3d-scene-removal";

type SelectionNode = {
  readonly id: string;
  readonly parentId?: string | null;
  readonly locked?: boolean;
  readonly visible?: boolean;
};

type SelectionIssue = "locked" | "hidden" | "stale";

/** 목록 전체가 같은 부모를 참조하더라도 부모의 조작 가능 여부는 한 번만 판정한다. */
export function createStageSelectionCheck(nodes: readonly SelectionNode[], visible?: ReadonlySet<string>) {
  const byId = new Map(nodes.map(node => [node.id, node]));
  const issues = new Map<string, SelectionIssue | null>();
  return (id: string): SelectionIssue | null => {
    if (byId.size !== nodes.length || !id.trim()) return "stale";
    const path = new Set<string>();
    let cursor: string | null | undefined = id;
    let issue: SelectionIssue | null = null;
    while (cursor) {
      if (issues.has(cursor)) { issue = issues.get(cursor) ?? null; break; }
      const node: SelectionNode | undefined = byId.get(cursor);
      if (!node || path.has(cursor)) { issue = "stale"; break; }
      path.add(cursor);
      if (node.visible === false || visible?.has(cursor) === false) { issue = "hidden"; break; }
      if (node.locked) { issue = "locked"; break; }
      cursor = node.parentId;
    }
    for (const key of path) issues.set(key, issue);
    return issue;
  };
}

/** 선택 도중 숨겨지거나 잠긴 대상이 한 개라도 있으면 일부에만 명령을 적용하지 않는다. */
export function stageSelectionIssue(
  nodes: readonly SelectionNode[],
  ids: ReadonlySet<string> | undefined,
  visible?: ReadonlySet<string>,
): SelectionIssue | null {
  if (!ids?.size) return null;
  const check = createStageSelectionCheck(nodes, visible);
  for (const id of ids) {
    const issue = check(id);
    if (issue) return issue;
  }
  return null;
}

/** 렌더 직후 태그·부모가 바뀌어도 편집 시점의 정본을 다시 확인한다. */
export function stageLiveSelectionIssue(live: StudioBg3dLiveSceneSnapshot, ids: ReadonlySet<string>) {
  const nodes = [...live.primitives, ...live.customModels];
  return stageSelectionIssue(nodes, ids, collectStudioBg3dEffectivelyVisibleEntityIds(nodes, readStudioBg3dHiddenTagSet(live.document)));
}

export function stageSelectionNotice(issue: SelectionIssue | "transform") {
  if (issue === "transform") return translateBilingualPair("StudioStageObjectPicker",
    "물체를 조정할 수 없어요. 이동 범위와 상위 물체의 크기를 확인하세요.",
    "Cannot adjust this selection. Check the movement limits and parent scale.");
  if (issue === "locked") return translateBilingualPair("StudioStageObjectPicker",
    "잠긴 물체가 있어요. 잠금을 풀거나 다른 물체를 선택하세요.",
    "Unlock the object or change the selection.");
  if (issue === "hidden") return translateBilingualPair("StudioStageObjectPicker",
    "숨긴 물체가 있어요. 화면에 보이는 물체를 다시 선택하세요.",
    "The selection includes a hidden object. Select visible objects again.");
  return translateBilingualPair("StudioStageObjectPicker",
    "장면이 바뀌었어요. 물체를 다시 선택하세요.", "The scene changed. Select the objects again.");
}
