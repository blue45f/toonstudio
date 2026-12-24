import { StudioImageAdjustmentsPanel } from "../studio-page-lazy-ui";
import { applyStudioShadingCommit } from "../shading/studio-shading-layer-commit-plan";
import { uid } from "../workspace/studio-id";
import { studioWorkspaceDocumentIdentity } from "../project/workspace-route";
import { hasCopyableFilters } from "./studio-multi-image-tone";

import type { StudioInspectorAsideModel } from "../useStudioInspectorAsideModel";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

/** 기존 필터 지연 진입은 유지하고, 비동기 색감 편집에는 호스트의 문서 권한을 전달한다. */
export function StudioInspectorImageAdjustments({ model }: { model: StudioInspectorAsideModel }) {
  const bt = useBilingual("StudioInspectorImageAdjustments");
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
    onSetFilterClipboard={(copied) => {
      // 빈 것을 담으면 붙여넣기가 받는 그림의 필터를 모두 지우고도 붙였다고 알린다.
      if (copied && !hasCopyableFilters(copied)) {
        model.announceDrawingShortcut(bt("이 그림에는 복사할 필터가 없어요.", "This image has no filters to copy."));
      } else {
        model.setFilterClipboard(copied);
      }
    }}
    onPatch={(patch) => model.patchEl(selected.id, patch)}
    onCommitShading={(request) => applyStudioShadingCommit(model, request, uid)}
    shadingLayers={{ elements: model.elements, groups: model.groups, masterEditMode: model.masterEditMode, pageId: model.currentPageId }}
    effectFavoriteState={model.effectFavoriteState}
    onToggleEffectFavorite={model.toggleEffectFavorite}
    onRememberEffectRecent={model.rememberEffectRecent}
  />;
}
