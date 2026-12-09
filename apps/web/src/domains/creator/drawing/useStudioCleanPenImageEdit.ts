import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { StudioInspectorAsideModel } from "../useStudioInspectorAsideModel";
import { studioFreeLayerEditTargetKey } from "../ai/useStudioFreeImageLayerEdit";
import {
  studioCleanPenImageAdmission,
  type StudioCleanPenImageContext,
} from "./studio-clean-pen-image-plan";
import { StudioCleanPenImageSession, type StudioCleanPenImageEditState } from "./studio-clean-pen-image-session";
import type { StudioCleanPenImageStroke } from "./studio-clean-pen-image-strokes";

function contextFor(model: StudioInspectorAsideModel): StudioCleanPenImageContext {
  return {
    key: studioFreeLayerEditTargetKey(model), elements: model.elements, groups: model.groups,
    selectedId: model.selected?.id ?? null, sourceWorkId: model.studioRoute?.workId ?? null,
    blocked: Boolean(model.activeSurfaceReviewLocked || model.collaborationDocumentLocked),
  };
}

export function useStudioCleanPenImageEdit(model: StudioInspectorAsideModel, resultName: string) {
  const modelRef = useRef(model);
  const mountedRef = useRef(true);
  const sessionRef = useRef<StudioCleanPenImageSession | null>(null);
  const nameRef = useRef(resultName);
  const [state, setState] = useState<StudioCleanPenImageEditState | null>(null);

  useLayoutEffect(() => {
    modelRef.current = model;
    sessionRef.current?.revalidate();
  });
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      sessionRef.current?.close();
      sessionRef.current = null;
    };
  }, []);

  const close = useCallback(() => {
    sessionRef.current?.close(); sessionRef.current = null;
    if (mountedRef.current) setState(null);
  }, []);

  const open = useCallback(() => {
    const admission = studioCleanPenImageAdmission(contextFor(modelRef.current));
    if (admission.status !== "ready") return;
    sessionRef.current?.close();
    const sourceName = admission.basis.source.name?.trim();
    nameRef.current = sourceName ? `${sourceName} · ${resultName}` : resultName;
    const session = new StudioCleanPenImageSession(admission.basis, {
      context: () => contextFor(modelRef.current),
      publish: next => {
        if (mountedRef.current && sessionRef.current === session) setState(next);
      },
      commit: elements => modelRef.current.commit(elements),
      applied: id => {
        const current = modelRef.current;
        current.setSelectedId(id);
        current.resetPixelSelectionState(null);
        if (sessionRef.current === session) sessionRef.current = null;
        if (mountedRef.current) setState(null);
      },
    });
    sessionRef.current = session;
    setState(session.state);
    void session.start();
  }, [resultName]);

  const admission = studioCleanPenImageAdmission(contextFor(model));
  return {
    state, open, close, refusal: admission.status === "refused" ? admission.reason : null,
    addStroke: (stroke: StudioCleanPenImageStroke) => { void sessionRef.current?.addStroke(stroke); },
    undoStroke: () => { void sessionRef.current?.undoStroke(); },
    reset: () => { void sessionRef.current?.reset(); },
    retry: () => { void sessionRef.current?.retry(); },
    apply: (reviewedPreview: string | null) => sessionRef.current?.apply(reviewedPreview, nameRef.current) ?? false,
  };
}
