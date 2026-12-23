import { vi } from "vitest";

import { createEmptyAnimationTimelineDoc } from "../../timeline/anim-tracks";
import { createLayerGroup } from "../layers";
import type { StudioLayerOperationsContext } from "../studio-layer-operations";

/** «선화», «선화 2» 두 레이어가 있는 빈 페이지. 문서를 바꾸는 함수는 모두 지켜볼 수 있다. */
export function layerOperationsContext(overrides: Partial<StudioLayerOperationsContext> = {}) {
  const groups = [createLayerGroup("ink", "선화"), createLayerGroup("ink-2", "선화 2")];
  const ctx = {
    markStudioDocumentChanged: vi.fn(() => true), elements: [], groups,
    elementById: new Map(), selected: null, selectedId: null,
    activePage: { id: "page", elements: [], groups, bg: "#ffffff", bgGrad: null, canvasH: 100 },
    animTimeline: createEmptyAnimationTimelineDoc(),
    masterEditMode: false, pageEditLocked: false, activeSurfaceReviewLocked: false,
    layerMergeBusy: false, extendedBlendMode: "marker", extendedBlendOpacity: 1,
    coalesceKeyRef: { current: null }, activeGroupIdRef: { current: null }, marqueeIdsRef: { current: [] },
    currentCanvasSelectionIds: () => [], beginLiveResourceEditAsync: vi.fn(async () => true), endLiveResourceEdit: vi.fn(),
    commit: vi.fn<StudioLayerOperationsContext["commit"]>(() => true), updateActivePage: vi.fn<StudioLayerOperationsContext["updateActivePage"]>(), patchLayerItems: vi.fn(),
    moveLayer: vi.fn(), applyGroupSelectionState: vi.fn(), setError: vi.fn(), setLayerMergeBusy: vi.fn(),
    setSelectedId: vi.fn(), setMarqueeIds: vi.fn(), setActiveGroupId: vi.fn(), announceDrawingShortcut: vi.fn(),
  } satisfies StudioLayerOperationsContext;
  return Object.assign(ctx, overrides);
}
