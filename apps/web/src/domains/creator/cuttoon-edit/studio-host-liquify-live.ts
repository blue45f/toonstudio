/**
 * 리퀴파이 획을 긋는 동안 문서의 제자리에 보여 주고, 저장된 그림이 나타날 때까지 남긴다.
 *
 * 저장하는 그림은 같은 설정으로 더 촘촘하게 다시 계산한다(`studio-host-liquify-session-helpers`). 여기서 보이는 것은 그 앞의 모습이다.
 * 필터가 걸린 그림은 필터를 지난, 화면에 보이는 그림을 변형해 보여 준다.
 */
import { studioAdjustmentStackToFilterFields } from "../filter/adjustment-stack";
import { planStudioLiquifyLivePreview } from "../filter/liquify-live-preview";
import { openLiquifyLiveSurface, type LiquifyLiveStrokeInput, type LiquifyLiveSurface, type LiquifyPicture } from "../liquify/studio-liquify-live-surface";
import { studioLiquifyStrokeDynamicsOptions } from "../liquify/studio-liquify-stroke-dynamics-store";
import { loadStudioLiquifyBrowserRuntime } from "../project/page-editor-runtime-loaders";
import { hasActiveImageFilters } from "../render/studio-konva-filter-fields";
import { waitForStudioRasterImagePresentations } from "../render/studio-raster-image-presentation";
import { createStudioPixelEditCanvas } from "../studio-legacy-editor-runtime-helpers";
import { loadStudioRetouchSourceImage, studioRetouchSourceDimensions, type StudioRetouchSourceImage } from "../workspace/retouch-browser";
import {
  createStudioImageStrokeDisplay,
  type StudioImageStrokeDisplay,
  type StudioImageStrokeDrawing,
} from "./studio-host-image-stroke-display";

import type { LiquifyCanvasFactory } from "../filter/liquify-browser";
import type { StudioLiquifyMode } from "../filter/liquify-contract";
import type { LiquifyPressure } from "../liquify/studio-liquify-pressure";
import type { ImageEl } from "../studio-element-model";
import type Konva from "konva";

export interface LiquifyStrokeSettings {
  readonly mode: StudioLiquifyMode;
  /** 화면에 보이는 그림에서 잰 붓의 반지름(px). */
  readonly radius: number;
  /** 0..100(%). */
  readonly strength: number;
  readonly pressure: LiquifyPressure;
}

type Display = StudioImageStrokeDisplay<LiquifyStrokeSettings, null, LiquifyLiveSurface>;
export type StudioLiquifyLive = Omit<Display, "surface">;
export type StudioLiquifyDrawing = StudioImageStrokeDrawing<null>;

export interface LiquifyLivePlatform {
  readonly createCanvas: (width: number, height: number) => HTMLCanvasElement;
  readonly createWork: LiquifyCanvasFactory;
  readonly executionMode: "worker" | "direct";
}

const BROWSER_PLATFORM: LiquifyLivePlatform = {
  createCanvas(width, height) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    return canvas;
  },
  createWork: createStudioPixelEditCanvas,
  executionMode: "worker",
};
/** 필터를 지난 그림이 화면에 나타나기를 기다리는 시간. */
const FILTERED_PICTURE_LIMIT_MS = 2_000;

function isFiltered(target: ImageEl): boolean {
  return hasActiveImageFilters({ ...target, ...studioAdjustmentStackToFilterFields(target.smartFilters) });
}

/** 이 획의 설정으로 그림의 일부를 변형한다. 획이 아주 넓으면 그림 전체를 줄여서 계산한다. */
function holdWarp(settings: LiquifyStrokeSettings, target: ImageEl, { createWork, executionMode }: LiquifyLivePlatform): LiquifyLiveStrokeInput["warp"] {
  const { mode, radius, strength, pressure } = settings;
  const dynamics = {
    flipX: target.flipped ?? false, flipY: target.flippedY ?? false, mode, stabilizer: 0.12, spacingRatio: 0.45, executionMode,
    ...studioLiquifyStrokeDynamicsOptions("preview"), ...pressure.options,
  };
  return async ({ image, width, height }, points, signal) => {
    const plan = planStudioLiquifyLivePreview({
      points: pressure.points(points), sourceWidth: width, sourceHeight: height, elementWidth: target.width, radiusCanvasPx: radius,
    });
    if (!plan) return null;
    const { bakeLiquifyStrokeRoiPreview, bakeLiquifyStrokeToCanvas } = await loadStudioLiquifyBrowserRuntime();
    const source = image as HTMLCanvasElement;
    const options = { ...dynamics, signal };
    if (plan.mode === "roi-full-res") {
      const part = await bakeLiquifyStrokeRoiPreview(
        source, plan.width, plan.height, plan.points, plan.radiusDevice, strength / 100, createWork, options,
      );
      return part && { image: part.canvas as HTMLCanvasElement, rect: part.region };
    }
    const whole = await bakeLiquifyStrokeToCanvas(
      source, plan.width, plan.height, plan.points, plan.radiusDevice, strength / 100, createWork, options,
    );
    return whole && { image: whole as HTMLCanvasElement, rect: { x: 0, y: 0, width, height } };
  };
}

export function createStudioLiquifyLive({ nodeOf, onShown, loadImage = loadStudioRetouchSourceImage, platform = BROWSER_PLATFORM }: {
  /** 지금 화면에 있는 요소의 노드. */
  readonly nodeOf: (elementId: string) => Konva.Node | null | undefined;
  /** 긋고 있는 획이 화면에 처음 보였다. */
  readonly onShown: () => void;
  readonly loadImage?: (src: string) => Promise<StudioRetouchSourceImage>;
  readonly platform?: LiquifyLivePlatform;
}): StudioLiquifyLive {
  /** 문서의 그림과 필터가 모두 화면에 닿은 뒤, 노드가 그리고 있는 그림을 복사한다. */
  const filteredPicture = async (target: ImageEl, node: Konva.Image | null, size: { readonly width: number; readonly height: number }): Promise<LiquifyPicture> => {
    await waitForStudioRasterImagePresentations(
      [{ elementId: target.id, src: target.src }], () => { node?.getLayer()?.batchDraw(); }, AbortSignal.timeout(FILTERED_PICTURE_LIMIT_MS),
    );
    const shown = node?.image();
    if (!node || !shown || node.isCached()) throw new Error("필터를 지난 그림을 읽지 못했어요.");
    const image = platform.createCanvas(size.width, size.height);
    image.getContext("2d")?.drawImage(shown, 0, 0, size.width, size.height);
    return { image, ...size };
  };
  return createStudioImageStrokeDisplay({
    nodeOf, onShown,
    canShow: (target) => !target.isAnimatedGif,
    async load(target, node) {
      const image = await loadImage(target.src);
      const size = studioRetouchSourceDimensions(image);
      return isFiltered(target) ? filteredPicture(target, node, size) : { image, ...size };
    },
    openSurface: ({ load, onPatch, onFailure }) => openLiquifyLiveSurface({ load, onPatch, onFailure, createCanvas: platform.createCanvas }),
    hold: (settings: LiquifyStrokeSettings, target, margin) => ({ tool: null, input: { warp: holdWarp(settings, target, platform), margin } }),
  });
}
