import { useMemo, useSyncExternalStore } from "react";

import { canColorStudioLayer, getStudioColoredLayers, isStudioLayerColored, STUDIO_LAYER_VIEW_COLOR, subscribeStudioColoredLayers } from "../layer/studio-layer-view-color";

import type { El } from "../studio-element-model";

/** 캔버스에서만 한 색으로 보일 요소와 그 색. */
export interface StudioLayerColorView {
  readonly color: string;
  readonly has: (element: El) => boolean;
  /** 색을 입힌 레이어가 달라지면 바뀌는 글. 잘라 두거나 보정해 둔 그림을 다시 만들 때를 정한다. */
  readonly revision: string;
}

/** 파랗게 보기로 한 레이어. 없거나 원고를 그림으로 만드는 동안(`capturing`)이면 null이다. */
export function useStudioLayerColorView(capturing: boolean): StudioLayerColorView | null {
  const colored = useSyncExternalStore(subscribeStudioColoredLayers, getStudioColoredLayers, getStudioColoredLayers);
  return useMemo(() => (capturing || colored.size === 0 ? null : {
    color: STUDIO_LAYER_VIEW_COLOR,
    has: (element) => isStudioLayerColored(colored, element) && canColorStudioLayer(element),
    revision: [...colored].join(","),
  }), [capturing, colored]);
}
