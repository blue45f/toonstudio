import {
  CREATIVE_INPUT_LIMITS, assertCreativeImageSize, creativeCanvasPng, decodeCreativeImage, readCreativeReference,
} from "./creative-input";
import { assertPanoramaLayout, createPanoramaProjection, type PanoramaPlane, type PanoramaView } from "./creative-panorama-projection";
import type { CreativeArtifact, CreativeReference } from "./creative-provider-schema";

export interface NamedPanoramaPlane extends PanoramaPlane {
  readonly name: string;
  readonly id: string;
}

function rasterCanvas(width: number, height: number) {
  assertCreativeImageSize(width, height);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("이 브라우저에서 파노라마 캔버스를 열 수 없어요.");
  return { canvas, context };
}

function release(canvas: HTMLCanvasElement) {
  canvas.width = 0;
  canvas.height = 0;
}

/** 원본 전체를 data URL과 픽셀 배열로 이중 보관하지 않도록 한 면씩 검증하고 해제한다. */
export async function loadPanoramaPlanes(
  items: readonly (File | CreativeReference)[],
  signal: AbortSignal,
): Promise<NamedPanoramaPlane[]> {
  signal.throwIfAborted();
  if (items.length !== 1 && items.length !== 6) throw new Error("2:1 사진 한 장 또는 정사각형 사진 여섯 장을 골라 주세요.");
  const planes: NamedPanoramaPlane[] = [];
  for (const item of items) {
    signal.throwIfAborted();
    if (!("dataUrl" in item) && item.size > CREATIVE_INPUT_LIMITS.imageBytes) throw new Error("사진 한 장은 8MiB 이내여야 해요.");
    const source = "dataUrl" in item ? item : await readCreativeReference(item, "first-frame", signal);
    const image = await decodeCreativeImage(source, signal);
    try {
      signal.throwIfAborted();
      const width = image.naturalWidth, height = image.naturalHeight;
      // 첫 면에서 이미 총량을 초과하는 입력은 추가 디코딩 전에 거절한다.
      const first = planes[0] ?? { width, height };
      assertPanoramaLayout(items.map((_, index) => index === planes.length ? { width, height } : first));
      const { canvas, context } = rasterCanvas(width, height);
      try {
        context.drawImage(image, 0, 0);
        const { data } = context.getImageData(0, 0, width, height);
        planes.push({ width, height, data, name: source.name, id: source.id });
      } finally { release(canvas); }
    } finally { image.removeAttribute("src"); }
  }
  return planes;
}

export async function exportPanoramaPng(
  planes: readonly PanoramaPlane[],
  width: number,
  height: number,
  view: PanoramaView | null,
  signal: AbortSignal,
  progress: (percent: number) => void,
): Promise<CreativeArtifact> {
  signal.throwIfAborted();
  const projectRows = createPanoramaProjection(planes, width, height, view);
  const { canvas, context } = rasterCanvas(width, height);
  try {
    // 조각별로 투영하면 큰 이미지도 중간에 취소하고 입력에 응답할 수 있다.
    const rows = Math.max(1, Math.floor(32_768 / width));
    let lastYield = performance.now();
    for (let row = 0; row < height; row += rows) {
      signal.throwIfAborted();
      const count = Math.min(rows, height - row);
      const band = context.createImageData(width, count);
      projectRows(band.data, row);
      context.putImageData(band, 0, row);
      if (performance.now() - lastYield >= 12) {
        progress(Math.floor((row + count) / height * 95));
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
        lastYield = performance.now();
      }
    }
    signal.throwIfAborted();
    progress(95);
    const blob = await creativeCanvasPng(canvas, signal);
    signal.throwIfAborted();
    const stem = view ? "panorama-view" : "panorama";
    return { kind: "image", name: `${stem}-${width}x${height}.png`, blob };
  } finally { release(canvas); }
}
