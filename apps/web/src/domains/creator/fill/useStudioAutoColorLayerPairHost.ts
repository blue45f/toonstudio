import { useLayoutEffect, useMemo, useRef } from "react";
import { uid } from "../studio-id";
import { isEffectivelyHidden, isEffectivelyLocked } from "../studio-layers";
import { studioWorkspaceDocumentIdentity } from "../studio-workspace-route";
import { buildStudioAutoColorLayerPairCommit, studioAutoColorLayerPairUnsupportedReason } from "./studio-auto-color-layer-pair-commit";
import type { StudioAutoColorLayerPairOutput } from "./studio-auto-color-layer-pair";
import type { StudioInspectorAsideModel } from "../useStudioInspectorAsideModel";

export type StudioAutoColorLayerPairHostModel = Pick<StudioInspectorAsideModel,
  "studioRoute" | "masterEditMode" | "currentPageId" | "selected" | "elements" | "groups"
  | "selectedImageHasActiveFilters" | "inspectorInteractionPolicy" | "commit" | "setSelectedId">;

function unavailable(model: StudioAutoColorLayerPairHostModel): string | null {
  const selected = model.selected;
  if (!selected || selected.type !== "image") return "분리할 이미지 레이어를 선택해 주세요.";
  const policy = model.inspectorInteractionPolicy;
  if (policy.page.disabled || policy.selection.disabled) return policy.page.reason || policy.selection.reason || "현재 작업면을 편집할 수 없어요.";
  const source = model.elements.find(element => element.id === selected.id);
  if (!source || source.type !== "image" || source.src !== selected.src) return "선택한 원본이 바뀌었어요. 다시 계획해 주세요.";
  if (isEffectivelyHidden(source, model.groups) || isEffectivelyLocked(source, model.groups)) return "숨김과 잠금을 해제한 원본에서 분리해 주세요.";
  if (model.elements[model.elements.indexOf(source) + 1]?.clipBelow) return "원본에 클리핑된 위 레이어를 먼저 해제해 주세요.";
  return studioAutoColorLayerPairUnsupportedReason(source, model.selectedImageHasActiveFilters);
}

/** 최신 문서/선택 검사 후 기존 commit 한 번. 오래된 비동기 콜백은 무효다. */
export function useStudioAutoColorLayerPairHost(model: StudioAutoColorLayerPairHostModel) {
  const selectedId = model.selected?.id;
  const selectedSrc = model.selected?.type === "image" ? model.selected.src : undefined;
  const documentIdentity = model.studioRoute && studioWorkspaceDocumentIdentity(model.studioRoute);
  // 큰 data URL은 원본/문서 identity 변경 때만 직렬화한다. 참조 팔레트도 같은 키를 쓴다.
  const targetKey = useMemo(() => JSON.stringify([documentIdentity, model.masterEditMode, model.currentPageId, selectedId, selectedSrc]),
    [documentIdentity, model.masterEditMode, model.currentPageId, selectedId, selectedSrc]);
  const current = useRef<{ model: StudioAutoColorLayerPairHostModel; targetKey: string } | null>(null);
  useLayoutEffect(() => {
    current.current = { model, targetKey };
    return () => { current.current = null; };
  }, [model, targetKey]);
  const onApplyLayerPair = (output: StudioAutoColorLayerPairOutput): boolean => {
    const live = current.current;
    if (!live || live.targetKey !== targetKey || unavailable(live.model)) return false;
    const source = live.model.elements.find(element => element.id === selectedId);
    if (!source || source.type !== "image" || source.src !== selectedSrc) return false;
    const plan = buildStudioAutoColorLayerPairCommit({ elements: live.model.elements, source, output, makeId: uid });
    if (!plan || !live.model.commit(plan.elements, undefined, live.model.currentPageId)) return false;
    live.model.setSelectedId(plan.selectedId);
    return true;
  };
  return { targetKey, layerPairUnavailableReason: unavailable(model), onApplyLayerPair };
}
