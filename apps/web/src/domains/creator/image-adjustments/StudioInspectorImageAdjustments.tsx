import { StudioImageAdjustmentsPanel } from "../studio-page-lazy-ui";
import { applyStudioShadingCommit } from "../shading/studio-shading-layer-commit-plan";
import { uid } from "../workspace/studio-id";
import { studioWorkspaceDocumentIdentity } from "../project/workspace-route";
import type { StudioInspectorAsideModel } from "../useStudioInspectorAsideModel";

/** 기존 필터 지연 진입은 유지하고, 비동기 색감 편집에는 호스트의 문서 권한을 전달한다. */
export function StudioInspectorImageAdjustments({ model }: { model: StudioInspectorAsideModel }) {
  const selected = model.selected;
  if (selected?.type !== "image") return null;
  return <StudioImageAdjustmentsPanel
    selected={selected}
    readableImageSrc={model.selectedReadableImageSource}
    destructiveEditDisabledReason={model.selectedWorkAssetDestructiveEditReason}
    colorMatchAuthority={{
      scopeKey: JSON.stringify([
        model.studioRoute ? studioWorkspaceDocumentIdentity(model.studioRoute) : null,
        model.currentPageId, model.masterEditMode,
      ]),
      capture: model.captureStudioMutationTicket,
      canApply: model.canApplyStudioMutation,
    }}
    onSelectDust={(next) => { model.clearPolyLassoDraft(); model.commitPixelSelectionState(next, "magic-wand"); }}
    filterClipboard={model.filterClipboard}
    onSetFilterClipboard={model.setFilterClipboard}
    onPatch={(patch) => model.patchEl(selected.id, patch)}
    onCommitShading={(request) => applyStudioShadingCommit(model, request, uid)}
    shadingLayers={{ elements: model.elements, groups: model.groups, masterEditMode: model.masterEditMode, pageId: model.currentPageId }}
    effectFavoriteState={model.effectFavoriteState}
    onToggleEffectFavorite={model.toggleEffectFavorite}
    onRememberEffectRecent={model.rememberEffectRecent}
  />;
}
