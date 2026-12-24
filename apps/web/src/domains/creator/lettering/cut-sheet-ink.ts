/** 페이지만 한 그림에서 색이 있는 자리를 잰다. 채우기와 번짐은 한 컷에만 칠해도 이렇게 저장되어, 그림의 칸만 보면 어느 컷의 색인지 알 수 없다. */
import { loadFloodFillSourceImage } from "../workspace/flood-fill";

import type { CutSheetInk } from "./cut-row-moves";

/** 웹툰은 세로로 길다. 너비는 작게 줄이고 높이는 넉넉히 남겨 위아래 끝을 가늠한다. */
const SAMPLE_WIDTH = 128;
const SAMPLE_HEIGHT = 2048;
/** 이보다 옅은 색은 번진 가장자리로 보고 세지 않는다. */
const MIN_ALPHA = 4;
/** 바탕 그림의 부드러운 가장자리는 이만큼까지 빈 곳으로 보지 않는다. */
const FILLED_SHARE = 0.99;

export function cutSheetInkOf({ data, width, height }: Pick<ImageData, "data" | "width" | "height">): CutSheetInk {
  let left = width, top = height, right = 0, bottom = 0, painted = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if ((data[(y * width + x) * 4 + 3] ?? 0) <= MIN_ALPHA) continue;
      painted += 1;
      left = Math.min(left, x);
      right = Math.max(right, x + 1);
      top = Math.min(top, y);
      bottom = y + 1;
    }
  }
  if (painted === 0) return { left: 0, top: 0, right: 0, bottom: 0, filled: false };
  return { left: left / width, top: top / height, right: right / width, bottom: bottom / height, filled: painted >= width * height * FILLED_SHARE };
}

interface CutSheetPixels {
  readonly image: CanvasImageSource;
  readonly width: number;
  readonly height: number;
  /** 레이어 마스크. 화면처럼 알파로 자른다. */
  readonly mask: CanvasImageSource | null;
}

export function sampleCutSheetInk({ image, width, height, mask }: CutSheetPixels, canvas: HTMLCanvasElement): CutSheetInk | null {
  canvas.width = Math.max(1, Math.min(SAMPLE_WIDTH, width));
  canvas.height = Math.max(1, Math.min(SAMPLE_HEIGHT, height));
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return null;
  context.imageSmoothingQuality = "high";
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  if (mask) {
    context.globalCompositeOperation = "destination-in";
    context.drawImage(mask, 0, 0, canvas.width, canvas.height);
  }
  return cutSheetInkOf(context.getImageData(0, 0, canvas.width, canvas.height));
}

/** 읽지 못한 그림은 null이다. */
export async function measureCutSheetInk(src: string, maskSrc?: string): Promise<CutSheetInk | null> {
  try {
    const image = await loadFloodFillSourceImage(src), mask = maskSrc === undefined ? null : await loadFloodFillSourceImage(maskSrc);
    return sampleCutSheetInk({ image, width: image.naturalWidth, height: image.naturalHeight, mask }, document.createElement("canvas"));
  } catch {
    return null;
  }
}
