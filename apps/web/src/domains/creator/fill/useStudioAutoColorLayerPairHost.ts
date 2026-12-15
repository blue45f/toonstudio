import { createStudioAutoColorWorkflowHost } from "./studio-auto-color-workflow-host";
import { studioAutoColorWorkflowSourceOptions } from "./studio-auto-color-workflow-snapshot";
import type { StudioAutoColorWorkflowPort } from "./studio-auto-color-workflow-contract";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { uid } from "../workspace/studio-id";
import { studioAutoColorPairCopy } from "./studio-auto-color-layer-pair-copy";
import { isEffectivelyHidden, isEffectivelyLocked } from "../layer/layers";
import { studioWorkspaceDocumentIdentity } from "../project/workspace-route";
import { buildStudioAutoColorLayerPairCommit, studioAutoColorLayerPairUnsupportedReason } from "./studio-auto-color-layer-pair-commit";
import type { StudioAutoColorLayerPairOutput } from "./studio-auto-color-layer-pair";
import type { StudioInspectorAsideModel } from "../useStudioInspectorAsideModel";

export type StudioAutoColorLayerPairHostModel = Pick<StudioInspectorAsideModel,
  "studioRoute" | "masterEditMode" | "currentPageId" | "selected" | "elements" | "groups"
  | "selectedImageHasActiveFilters" | "inspectorInteractionPolicy" | "commit" | "setSelectedId"
  | "captureStudioMutationTicket" | "canApplyStudioMutation"> & { readonly tool?: StudioInspectorAsideModel["tool"] };

function unavailable(model: StudioAutoColorLayerPairHostModel): string | null {
  const selected = model.selected;
  if (!selected || selected.type !== "image") return studioAutoColorPairCopy("selectSource");
  const policy = model.inspectorInteractionPolicy;
  if (policy.page.disabled || policy.selection.disabled) return policy.page.reason || policy.selection.reason || studioAutoColorPairCopy("permission");
  const source = model.elements.find(element => element.id === selected.id);
  if (!source || source.type !== "image" || source.src !== selected.src) return studioAutoColorPairCopy("sourceChanged");
  if (isEffectivelyHidden(source, model.groups) || isEffectivelyLocked(source, model.groups)) return studioAutoColorPairCopy("locked");
  if (model.elements[model.elements.indexOf(source) + 1]?.clipBelow) return studioAutoColorPairCopy("clipped");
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
  const scopeKey = useMemo(() => JSON.stringify([documentIdentity, model.masterEditMode, model.currentPageId]),
    [documentIdentity, model.masterEditMode, model.currentPageId]);
  const toolKey = String(model.tool ?? "select");
  const current = useRef<{ model: StudioAutoColorLayerPairHostModel; targetKey: string; scopeKey: string; toolKey: string } | null>(null);
  const [workflowMethods] = useState(() => createStudioAutoColorWorkflowHost(() => current.current, uid));
  useLayoutEffect(() => () => workflowMethods.cancel(), [workflowMethods]);
  useLayoutEffect(() => {
    current.current = { model, targetKey, scopeKey, toolKey };
    return () => { current.current = null; };
  }, [model, targetKey, scopeKey, toolKey]);
  const onApplyLayerPair = (output: StudioAutoColorLayerPairOutput): boolean => {
    const live = current.current;
    if (!live || live.targetKey !== targetKey || unavailable(live.model)) return false;
    const source = live.model.elements.find(element => element.id === selectedId);
    if (!source || source.type !== "image" || source.src !== selectedSrc) return false;
    workflowMethods.cancel();
    const plan = buildStudioAutoColorLayerPairCommit({ elements: live.model.elements, source, output, makeId: uid });
    if (!plan || !live.model.commit(plan.elements, undefined, live.model.currentPageId)) return false;
    live.model.setSelectedId(plan.selectedId);
    return true;
  };
  const sourceOptions = useMemo(() => studioAutoColorWorkflowSourceOptions(model),
    [model]);
  const workflow: StudioAutoColorWorkflowPort = { ...workflowMethods, scopeKey, toolKey, selectedLayerId: selectedId, sourceOptions };
  return { targetKey, layerPairUnavailableReason: unavailable(model), onApplyLayerPair, workflow };
}
