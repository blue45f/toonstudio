/** 선택 테두리 그리기의 브라우저 실행부. 훅이 사용 시점에 import()로 불러온다. */
import { runStudioSelectionBorderDrawWorker } from "./studio-selection-border-draw-client";
import { parseStudioSelectionBorderHexColor, type StudioSelectionBorderDrawColor } from "./studio-selection-border-draw";

import { loadPixelEditImage } from "../canvas/studio-canvas-image-io";
import {
  createStudioPixelEditCanvas,
  encodeStudioPixelEditResultPng,
  yieldStudioPixelEditMainThread,
} from "../studio-legacy-editor-runtime-helpers";

import type { StudioSelectionBorderDrawIo } from "./studio-selection-border-draw-apply";

/** `#rrggbb` 가 아니면 1×1 캔버스에 칠해 읽는다(이름 색·rgb()·hsl()). */
function resolveColor(color: string): StudioSelectionBorderDrawColor | null {
  const parsed = parseStudioSelectionBorderHexColor(color);
  if (parsed) return parsed;
  const surface = createStudioPixelEditCanvas(1, 1);
  if (!surface) return null;
  try {
    surface.ctx.clearRect(0, 0, 1, 1);
    surface.ctx.fillStyle = color;
    surface.ctx.fillRect(0, 0, 1, 1);
    const [r = 0, g = 0, b = 0, a = 0] = surface.ctx.getImageData(0, 0, 1, 1).data;
    return a > 0 ? { r, g, b, a: a / 255 } : null;
  } finally {
    surface.canvas.width = 0;
    surface.canvas.height = 0;
  }
}

export const STUDIO_SELECTION_BORDER_DRAW_BROWSER_IO: StudioSelectionBorderDrawIo<HTMLImageElement> = {
  loadImage: (src, signal) => loadPixelEditImage(src, signal),
  coverage: (request, signal) => runStudioSelectionBorderDrawWorker(request, { signal }),
  async compose(image, overlay, signal) {
    const width = image.naturalWidth;
    const height = image.naturalHeight;
    const base = createStudioPixelEditCanvas(width, height);
    const top = createStudioPixelEditCanvas(width, height);
    let encoded = false;
    try {
      if (!base || !top) throw new Error("선택 테두리를 그릴 캔버스를 만들지 못했어요.");
      base.ctx.drawImage(image, 0, 0);
      top.ctx.putImageData(new ImageData(overlay, width, height), 0, 0);
      base.ctx.drawImage(top.canvas, 0, 0);
      await yieldStudioPixelEditMainThread();
      if (signal.aborted) throw new DOMException("선택 테두리 그리기를 취소했어요.", "AbortError");
      const src = await encodeStudioPixelEditResultPng(base.canvas, signal);
      encoded = true;
      return src;
    } finally {
      // 인코딩에 성공한 캔버스는 래스터 편집 표면 캐시가 이어서 그린다. 비우면 그림이 화면에서 사라진다.
      for (const surface of encoded ? [top] : [base, top]) {
        if (!surface) continue;
        surface.canvas.width = 0;
        surface.canvas.height = 0;
      }
    }
  },
  resolveColor,
};
