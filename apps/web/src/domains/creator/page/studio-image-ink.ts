/**
 * 그림에서 색이 있는 칸을 잰다. 채우기와 번짐은 한 컷에만 칠해도 페이지만 한 그림으로 저장되므로, 그림의 칸만 보면 어느 컷의 색인지 알 수 없다.
 */
import { useEffect, useRef, useState } from "react";

import { loadFloodFillSourceImage } from "../workspace/flood-fill";

import type { ImageEl } from "../studio-element-model";
import type { StudioImageInk } from "./studio-page-layout";

/** 웹툰은 세로로 길다. 너비는 작게 줄이고 높이는 넉넉히 남겨 위아래 끝을 가늠한다. */
const SAMPLE_WIDTH = 128;
const SAMPLE_HEIGHT = 2048;
/** 이보다 옅은 색은 번진 가장자리로 보고 세지 않는다. */
const MIN_ALPHA = 4;

export function studioImageInkOf({ data, width, height }: Pick<ImageData, "data" | "width" | "height">): StudioImageInk {
  let left = width, top = height, right = 0, bottom = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if ((data[(y * width + x) * 4 + 3] ?? 0) <= MIN_ALPHA) continue;
      if (x < left) left = x;
      if (x >= right) right = x + 1;
      if (y < top) top = y;
      bottom = y + 1;
    }
  }
  return right === 0 ? { left: 0, top: 0, right: 0, bottom: 0 }
    : { left: left / width, top: top / height, right: right / width, bottom: bottom / height };
}

async function measureStudioImageInk(src: string): Promise<StudioImageInk | null> {
  const image = await loadFloodFillSourceImage(src);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.min(SAMPLE_WIDTH, image.naturalWidth));
  canvas.height = Math.max(1, Math.min(SAMPLE_HEIGHT, image.naturalHeight));
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return null;
  context.imageSmoothingQuality = "high";
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return studioImageInkOf(context.getImageData(0, 0, canvas.width, canvas.height));
}

/** 그림마다 색이 있는 칸. 재지 못한 그림은 null이고, 아직 재는 중이면 없다. */
export function useStudioImageInk(images: readonly Pick<ImageEl, "src">[]): ReadonlyMap<string, StudioImageInk | null> {
  const [inks, setInks] = useState<ReadonlyMap<string, StudioImageInk | null>>(new Map());
  const started = useRef(new Set<string>());
  useEffect(() => {
    for (const { src } of images) {
      if (started.current.has(src)) continue;
      started.current.add(src);
      void measureStudioImageInk(src).catch(() => null).then((ink) => setInks((current) => new Map(current).set(src, ink)));
    }
  }, [images]);
  return inks;
}
