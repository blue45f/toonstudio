import { useCallback, useLayoutEffect, useRef } from "react";

import { reopenStudioVrmCut } from "./studio-reopen-vrm-cut";
import type { StudioInspectorAsideProps } from "../StudioInspectorAsideTypes";
import type { StudioCuttoonEditorViewSession } from "./StudioCuttoonEditorViewSession";

export function useStudioInspectorCallbacks(s: StudioCuttoonEditorViewSession) {
  const inspectorCallbacksRef = useRef(s);
  useLayoutEffect(() => { inspectorCallbacksRef.current = s; });

  const handleQuickMaskTintColorChange = useCallback((c: string) => {
    const cur = inspectorCallbacksRef.current;
    cur.setQuickMaskTintColor(c);
    cur.refreshQuickMaskTint(c, cur.quickMaskTintOpacity);
  }, []);

  const handleQuickMaskTintOpacityChange = useCallback((v: number) => {
    const cur = inspectorCallbacksRef.current;
    cur.setQuickMaskTintOpacity(v);
    cur.refreshQuickMaskTint(cur.quickMaskTintColor, v);
  }, []);

  const handleTogglePixelMagneticLasso = useCallback(() => {
    inspectorCallbacksRef.current.setPixelMagneticLasso((v: boolean) => !v);
  }, []);

  const handleAutoColorPlanImageSize = useCallback((size: { width: number; height: number } | null) => {
    inspectorCallbacksRef.current.autoColorPlanImageSizeRef.current = size;
  }, []);

  const handleResetPixelSelectionState = useCallback((
    selection: Parameters<StudioInspectorAsideProps["resetPixelSelectionState"]>[0],
  ) => {
    const cur = inspectorCallbacksRef.current;
    cur.resetPixelSelectionHistoryState(cur.selected?.type === "image" ? cur.selected.id : null, selection);
  }, []);

  const handleUndoPixelSelectionState = useCallback(() => {
    inspectorCallbacksRef.current.applyPixelSelectionHistoryCommand("undo");
  }, []);

  const handleRedoPixelSelectionState = useCallback(() => {
    inspectorCallbacksRef.current.applyPixelSelectionHistoryCommand("redo");
  }, []);

  const handleEditVrmElement = useCallback((
    element: Parameters<StudioInspectorAsideProps["onEditVrmElement"]>[0],
  ) => {
    reopenStudioVrmCut(element, inspectorCallbacksRef.current);
  }, []);

  const handleApplyPathBooleanCombine = useCallback((
    op: Parameters<StudioCuttoonEditorViewSession["applyPathBooleanCombine"]>[0],
  ) => {
    void inspectorCallbacksRef.current.applyPathBooleanCombine(op);
  }, []);

  const handleApplyPathBooleanCombineSync = useCallback((
    op: Parameters<StudioCuttoonEditorViewSession["applyPathBooleanCombineSync"]>[0],
  ) => {
    void inspectorCallbacksRef.current.applyPathBooleanCombineSync(op);
  }, []);

  const handleApplyPaperVectorRefinement = useCallback((
    operation: Parameters<StudioCuttoonEditorViewSession["applyPaperVectorRefinement"]>[0],
  ) => {
    void inspectorCallbacksRef.current.applyPaperVectorRefinement(operation);
  }, []);

  const openReferenceCanvas = useCallback(() => {
    const setter = inspectorCallbacksRef.current.setReferencePanelOpen;
    setter(true);
    globalThis.requestAnimationFrame?.(() => {
      document.querySelector<HTMLElement>("[data-studio-reference-canvas]")
        ?.focus({ preventScroll: true });
    });
  }, []);

  return {
    handleQuickMaskTintColorChange,
    handleQuickMaskTintOpacityChange,
    handleTogglePixelMagneticLasso,
    handleAutoColorPlanImageSize,
    handleResetPixelSelectionState,
    handleUndoPixelSelectionState,
    handleRedoPixelSelectionState,
    handleEditVrmElement,
    handleApplyPathBooleanCombine,
    handleApplyPathBooleanCombineSync,
    handleApplyPaperVectorRefinement,
    openReferenceCanvas,
  };
}
