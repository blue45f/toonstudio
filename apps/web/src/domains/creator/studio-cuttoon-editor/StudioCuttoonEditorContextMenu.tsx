/* Extracted render tree from StudioCuttoonEditor.
 * Session props are an `any` bag matching the original editor closure. */
"use no memo";
// React Compiler 옵트아웃: 가변 호스트 백(h) 을 렌더마다 재대입해 공유하는 추출 패턴이라,
// 컴파일러가 h 참조 동일성만 보고 JSX/계산을 캐시하면 첫 렌더에서 UI 가 영구 동결된다
// (탭 전환 등 커밋된 상태 변경이 화면에 반영되지 않음).
import { isStudioVrmCharacterDocumentId } from "@toonstudio/contracts/studio-vrm-scene-fields";
import { StudioCanvasContextMenu } from "../canvas/StudioCanvasContextMenu";
import { preloadStudioBackground3D } from "../workspace/background-3d-loader";
import { parseStudio3dTool } from "../workspace/background-3d-metadata";
import { reopenStudioVrmCut } from "./studio-reopen-vrm-cut";
import { isEffectivelyLocked } from "../layer/layers";
import { BUBBLE_TEXT_MEASURER } from "../lettering/studio-bubble-text-runtime";
import { studioLayersAtPoint } from "../selection/studio-layers-at-point";
import type { StudioCanvasMenuState } from "../canvas/studio-canvas-menu-state";
import type { StudioLayerHere } from "../canvas/StudioLayersHere";
import type { StudioCharacterCutRefreshScope } from "../character-platform/sculpt-workspace/studio-character-linked-cut-refresh";
import type { StudioCuttoonEditorViewSession } from "./StudioCuttoonEditorViewSession";

/** 누른 자리에 겹쳐 보이는 레이어. 이름은 레이어 목록에 적힌 것과 같다. */
function layersUnderMenu({ visible, at }: StudioCanvasMenuState, s: StudioCuttoonEditorViewSession): readonly StudioLayerHere[] {
  if (!visible || !at) return [];
  const stage = s.stageRef.current;
  if (!stage) return [];
  /** 그림에서 누른 자리 한 점만 떠서 본다. 뜰 수 없는 그림은 있는 것으로 본다. */
  const isTransparent = ({ id }: { readonly id: string }): boolean => {
    try {
      const dot = s.nodeRefsRef.current[id]?.toCanvas({ x: at.x, y: at.y, width: 1, height: 1, pixelRatio: 1 }).getContext("2d")?.getImageData(0, 0, 1, 1);
      return dot?.data[3] === 0;
    } catch {
      return false;
    }
  };
  const items = new Map(s.layerNavigatorItems.map((item) => [item.id, item]));
  const elements = new Map(s.elements.map((element) => [element.id, element]));
  return studioLayersAtPoint({
    elements: s.elements, groups: s.groups, point: stage.getAbsoluteTransform().copy().invert().point(at), scale: s.effScale,
    activeGroupId: s.activeGroupId, hiddenIds: s.localHiddenElementIds, isTransparent, measurer: BUBBLE_TEXT_MEASURER, theme: s.webtoonTheme,
  }).map(({ elementId, groupId, locked }) => ({
    elementId, locked,
    name: s.groups.find(({ id }) => id === groupId)?.name ?? items.get(elementId)?.label ?? elementId,
    kind: groupId === undefined ? elements.get(elementId)!.type : "group",
    selected: s.selectedId === elementId || s.marqueeIds.includes(elementId),
  }));
}

export function StudioCuttoonEditorContextMenu(s: StudioCuttoonEditorViewSession & {
  readonly onRefreshLinkedCuts?: (documentId: string, scope?: StudioCharacterCutRefreshScope) => void;
}) {
  const {
    activatePrimaryCanvasTool,
    addBubble,
    addPage,
    addText,
    completeSelectedGroupId,
    contextMenu,
    contextMenuBg3dEditSource,
    contextMenuEl,
    duplicateSelected,
    groups,
    marqueeIdsRef,
    patchEl,
    removeSelected,
    reorder,
    saveElementAsEmeresLibraryItem,
    selectedIdRef,
    setBg3dInitialDataUrl,
    setBg3dInitialElementId,
    setBg3dInitialScene,
    setBg3dOpen,
    setContextMenu,
    setQuickShapeActive,
    toggleSelectedElementsLocked,
  } = s;
  const characterId = contextMenuEl?.type === "image" ? contextMenuEl.vrmScene?.characterDocumentId : undefined;
  return (
      <StudioCanvasContextMenu
        open={contextMenu.visible}
        x={contextMenu.x}
        y={contextMenu.y}
        hasElement={contextMenu.elId !== null}
        locked={
          contextMenuEl
            ? isEffectivelyLocked(contextMenuEl, groups)
            : false
        }
        layersHere={layersUnderMenu(contextMenu, s)}
        onPickLayer={(elementId) => {
          s.setTool("select");
          s.studioCanvasViewportHandlers.selectElementFromCanvas(elementId);
        }}
        onEditVrm={
          contextMenuEl?.type === "image" &&
          (contextMenuEl.vrmScene || parseStudio3dTool(contextMenuEl.src) === "vrm-poser")
            ? () => reopenStudioVrmCut(contextMenuEl, s)
            : undefined
        }
        onRefreshLinkedCuts={isStudioVrmCharacterDocumentId(characterId) && s.onRefreshLinkedCuts
          && !s.masterEditMode && !s.pageEditLocked && !s.collaborationDocumentLocked
          ? scope => s.onRefreshLinkedCuts?.(characterId, scope) : undefined}
        onEditBackground3d={
          contextMenuEl?.type === "image" && contextMenuBg3dEditSource
            ? () => {
                setBg3dInitialScene(contextMenuBg3dEditSource.scene);
                setBg3dInitialDataUrl(contextMenuBg3dEditSource.legacyDataUrl);
                setBg3dInitialElementId(contextMenuEl.id);
                setBg3dOpen(true);
              }
            : undefined
        }
        onPreloadBackground3d={preloadStudioBackground3D}
        onSaveAsEmeres={() => {
          if (contextMenu.elId) void saveElementAsEmeresLibraryItem(contextMenu.elId);
        }}
        onDuplicate={duplicateSelected}
        onReorder={reorder}
        onToggleLock={() => {
          if (contextMenuEl) {
            const contextTargetSelected =
              selectedIdRef.current === contextMenuEl.id ||
              marqueeIdsRef.current.includes(contextMenuEl.id);
            if (contextTargetSelected && completeSelectedGroupId()) {
              toggleSelectedElementsLocked();
            } else {
              patchEl(contextMenuEl.id, {
                locked: !isEffectivelyLocked(contextMenuEl, groups),
              });
            }
          }
        }}
        onDelete={removeSelected}
        onSelectPen={() => {
          activatePrimaryCanvasTool("draw", "pen");
        }}
        onAddSpeechBubble={() => addBubble("speech")}
        onAddText={() => addText()}
        onAddPage={addPage}
        onEnableQuickShape={() => {
          activatePrimaryCanvasTool("draw", "pen");
          setQuickShapeActive(true);
        }}
        onOpenQuickAccess={() => s.studioOptionsBarsHandlers.openQuickAccess?.({ x: contextMenu.x, y: contextMenu.y })}
        onUndo={typeof s.undo === "function" ? () => s.undo() : undefined}
        onRedo={typeof s.redo === "function" ? () => s.redo() : undefined}
        onFlipHorizontal={() => s.studioOptionsBarsHandlers.toggleCanvasFlip()}
        onZoomReset={s.zoomLocked || s.viewTransformSuppressed ? undefined : () => s.studioToolBeltContentHandlers.setActualPixelView()}
        onClose={() => setContextMenu((prev) => ({ ...prev, visible: false }))}
      />
  );
}
