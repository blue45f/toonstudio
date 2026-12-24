/** 레이어 보기 내보내기 동안 캔버스만 쓰는 투영. 원고·실행 취소·자동 저장에는 넣지 않는다. */
import { useSyncExternalStore } from "react";

import { applyStudioElementLayerComp } from "./studio-layer-comps-document";

import type { PageState } from "../project/page-state";
import type { StudioLayerComp } from "./studio-layer-comps";

export interface StudioLayerCompCaptureView {
  readonly original: PageState;
  readonly page: PageState;
  readonly comp: StudioLayerComp;
}

let current: StudioLayerCompCaptureView | null = null;
let rendered: StudioLayerCompCaptureView | null = null;
const listeners = new Set<() => void>();
const publish = () => { for (const listener of listeners) listener(); };
export const getStudioLayerCompCaptureView = () => current;
export const getRenderedStudioLayerCompCaptureView = () => rendered;
export const subscribeStudioLayerCompCaptureView = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

export function showStudioLayerCompCaptureView(original: PageState, comp: StudioLayerComp): StudioLayerCompCaptureView {
  if (current?.original === original && current.comp === comp) return current;
  current = {
    original, comp,
    page: {
      ...original,
      elements: applyStudioElementLayerComp(original.elements, comp),
      ...(original.groups ? { groups: original.groups.map(group => {
        const saved = comp.groupStates && Object.hasOwn(comp.groupStates, group.id) ? comp.groupStates[group.id] : undefined;
        return saved ? { ...group, hidden: !saved.visible } : group;
      }) } : {}),
    },
  };
  rendered = null;
  publish();
  return current;
}

export function clearStudioLayerCompCaptureView(view: StudioLayerCompCaptureView): void {
  if (current !== view) return;
  current = rendered = null;
  publish();
}

export function markStudioLayerCompCaptureViewRendered(view: StudioLayerCompCaptureView): () => void {
  if (current === view) rendered = view;
  return () => { if (rendered === view) rendered = null; };
}

export function useStudioLayerCompCaptureView(original: PageState): StudioLayerCompCaptureView | null {
  const view = useSyncExternalStore(subscribeStudioLayerCompCaptureView, getStudioLayerCompCaptureView, () => null);
  return view?.original === original ? view : null;
}
