/**
 * 문지르기·닷지/번·혼색 획을 긋는 동안 문서의 제자리에 보여 준다.
 *
 * 그림 하나를 Worker에 펼쳐 두고(`retouch-live-surface`), 바뀐 네모만 문서에 끼운다(`studio-host-image-stroke-display`). 펜을 떼면
 * 보이던 그림이 그대로 저장할 그림이 된다.
 *
 * 보여 줄 수 없는 그림(필터가 걸렸거나 움직이는 그림, 아주 큰 그림)이나 브라우저에서는 획을 뗀 뒤 처음부터 그린다.
 */
import { getStudioWetMixModelPreference, subscribeStudioWetMixModelPreference } from "../brush/studio-wet-mix-model";
import { studioAdjustmentStackToFilterFields } from "../filter/adjustment-stack";
import { hasActiveImageFilters } from "../render/studio-konva-filter-fields";
import {
  loadStudioRetouchSourceImage,
  studioRetouchSourceDimensions,
  type StudioRetouchSourceImage,
} from "../workspace/retouch-browser";
import { openRetouchLiveSurface, type RetouchLivePlatform, type RetouchLiveSurface } from "../workspace/retouch-live-surface";
import { acquireRetouchLiveWorker } from "../workspace/retouch-live-worker-client";
import { retouchTipOfBrush } from "../workspace/retouch-tip-brush";
import { RETOUCH_TIP_TOOLS, retouchTips } from "../workspace/retouch-tip-choice";
import { placeRetouchTip } from "../workspace/retouch-tip-place";
import { holdRetouchTool, type HeldRetouchTool, type RetouchStrokeSettings } from "../workspace/retouch-stroke-tools";
import {
  createStudioImageStrokeDisplay,
  type StudioImageStrokeDisplay,
  type StudioImageStrokeDrawing,
} from "./studio-host-image-stroke-display";

import type { ImageEl } from "../studio-element-model";
import type Konva from "konva";

/** 뗀 획. 보이던 그림을 그대로 저장한다. */
export type StudioRetouchDrawing = StudioImageStrokeDrawing<HeldRetouchTool>;

type Display = StudioImageStrokeDisplay<RetouchStrokeSettings, HeldRetouchTool, RetouchLiveSurface>;

export interface StudioRetouchLive extends Pick<Display, "begin" | "update" | "finish" | "cancel" | "close"> {
  /** 첫 획이 바로 보이도록 그림을 미리 펼쳐 두고 고른 브러시 모양을 불러온다. 혼색 붓이면(mixing) 고른 섞는 방식도 준비한다. */
  readonly prepare: (target: ImageEl, mixing?: boolean) => void;
}

const BROWSER_PLATFORM: RetouchLivePlatform = {
  createWorker: acquireRetouchLiveWorker,
  createCanvas(width, height) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    return canvas;
  },
  createBitmap: (source) => createImageBitmap(source),
};

function canShow(target: ImageEl): boolean {
  return !target.isAnimatedGif
    && !hasActiveImageFilters({ ...target, ...studioAdjustmentStackToFilterFields(target.smartFilters) });
}

/** 기억해 둔 모양을 불러와 붓끝을 한 번 만들어 둔다. 종이 결을 처음 펴는 데 수십 ms 걸리므로 획을 시작할 때 하면 늦다. */
async function warmShapes(target: ImageEl): Promise<void> {
  await retouchTips.load();
  for (const tool of RETOUCH_TIP_TOOLS) {
    const { shaped, kept } = retouchTips.get(tool), shape = shaped && kept ? retouchTipOfBrush(kept.brush) : null;
    if (shape && kept) placeRetouchTip(shape, kept.brush, target, target.width, target.height);
  }
}

export function createStudioRetouchLive({ nodeOf, onShown, loadImage = loadStudioRetouchSourceImage, platform = BROWSER_PLATFORM }: {
  /** 지금 화면에 있는 요소의 노드. */
  readonly nodeOf: (elementId: string) => Konva.Node | null | undefined;
  /** 긋고 있는 획이 화면에 처음 보였다. */
  readonly onShown: () => void;
  readonly loadImage?: (src: string) => Promise<StudioRetouchSourceImage>;
  readonly platform?: RetouchLivePlatform;
}): StudioRetouchLive {
  const display: Display = createStudioImageStrokeDisplay({
    nodeOf, onShown, canShow,
    async load({ src }) {
      // 고른 브러시 모양을 모르고 그리면 둥근 붓이 보인다. 그동안 그은 점은 표시가 들고 있다가 이어서 그린다.
      const [image] = await Promise.all([loadImage(src), retouchTips.load()]);
      return { image, ...studioRetouchSourceDimensions(image) };
    },
    openSurface: (image) => openRetouchLiveSurface({ ...image, platform }),
    hold(settings: RetouchStrokeSettings, target, margin) {
      const tool = holdRetouchTool(settings);
      return { tool, input: { weigh: tool.weigh, tool: (width: number, height: number) => tool.live(target, width, height), margin } };
    },
  });
  let stopWarming: (() => void) | null = null;
  const warmMixing = (mixing: boolean): void => {
    stopWarming?.();
    stopWarming = null;
    if (!mixing) return;
    const warm = () => display.surface()?.warm(getStudioWetMixModelPreference());
    stopWarming = subscribeStudioWetMixModelPreference(warm);
    warm();
  };
  return {
    prepare(target, mixing = false) {
      display.prepare(target);
      warmMixing(mixing);
      void warmShapes(target);
    },
    begin: display.begin,
    update: display.update,
    finish: display.finish,
    cancel: display.cancel,
    close() {
      warmMixing(false);
      display.close();
    },
  };
}
