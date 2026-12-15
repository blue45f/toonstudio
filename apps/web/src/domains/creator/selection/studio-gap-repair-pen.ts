import { createPixelEditCanvas, loadPixelEditImage } from "../canvas/studio-canvas-image-io";
import { encodeStudioPixelEditCanvasPng } from "../workspace/pixel-edit-async";
import type { StudioOpenCvConnectedComponentsArtifact } from "../workspace/opencv-image-provider";
import { createStudioOpenCvImageWorkerClient } from "../workspace/opencv-image-worker-client";
import { buildSelectionMaskPlan, rasterizeSelectionMask, type PixelSelection } from "../studio-selection-tools";

const MAX_GAP_AREA = 64;
type Components = Pick<StudioOpenCvConnectedComponentsArtifact, "width" | "height" | "labels" | "components">;

// 완전 투명 또는 백색 종이만 빈 픽셀로 처리한다. 어두운 선은 색 공급원에서도 제외한다.
export function gapCandidates(pixels: Uint8ClampedArray, alphaLocked = false): Uint8Array {
  const gaps = new Uint8Array(pixels.length / 4);
  for (let p = 0; p < gaps.length; p++) {
    const i = p * 4;
    const paper = pixels[i] === 255 && pixels[i + 1] === 255 && pixels[i + 2] === 255;
    if (pixels[i + 3] ? paper : !alphaLocked) gaps[p] = 255;
  }
  return gaps;
}

/** 각 성분의 경계색을 동시에 넣어 가장 가까운 색을 찾는다. 라벨이 다른 픽셀로는 전파하지 않는다. */
export function repairGapPixels(pixels: Uint8ClampedArray, brush: Uint8ClampedArray, result: Components, alphaLocked = false) {
  const { width, height, labels } = result;
  const offsets = [-1, 1, -width, width];
  let changed = 0;
  for (const { label, bounds, area } of result.components) {
    const { x, y, width: w, height: h } = bounds;
    if (area > MAX_GAP_AREA || !x || !y || x + w >= width || y + h >= height) continue;
    const donors = new Map<number, number>();
    const queue: number[] = [];
    const touched: number[] = [];
    for (let row = y; row < y + h; row++) {
      for (let col = x; col < x + w; col++) {
        const p = row * width + col;
        if (labels[p] !== label) continue;
        if (brush[p]) touched.push(p);
        for (const offset of offsets) {
          const neighbor = p + offset;
          const i = neighbor * 4;
          if (labels[neighbor] !== 0 || !pixels[i + 3] || Math.max(pixels[i]!, pixels[i + 1]!, pixels[i + 2]!) <= 48) continue;
          donors.set(p, i);
          queue.push(p);
          break;
        }
      }
    }
    if (!touched.length || !queue.length) continue;
    for (let head = 0; head < queue.length; head++) {
      const p = queue[head]!;
      for (const offset of offsets) {
        const next = p + offset;
        if (labels[next] !== label || donors.has(next)) continue;
        donors.set(next, donors.get(p)!);
        queue.push(next);
      }
    }
    for (const p of touched) {
      const source = donors.get(p);
      if (source === undefined) continue;
      const i = p * 4;
      const coverage = brush[p]! / 255;
      const originalAlpha = pixels[i + 3]! * (1 - coverage);
      const sourceAlpha = pixels[(alphaLocked ? i : source) + 3]! * coverage;
      const alpha = originalAlpha + sourceAlpha;
      for (let channel = 0; channel < 3; channel++) {
        pixels[i + channel] = (pixels[i + channel]! * originalAlpha + pixels[source + channel]! * sourceAlpha) / alpha;
      }
      pixels[i + 3] = alpha;
      changed++;
    }
  }
  return changed;
}

export async function applyGapRepairStroke(
  target: { src: string; flipped?: boolean; flippedY?: boolean; alphaLocked?: boolean }, selection: PixelSelection, signal: AbortSignal,
): Promise<string | null> {
  const image = await loadPixelEditImage(target.src, signal);
  signal.throwIfAborted();
  const width = image.naturalWidth || image.width;
  const height = image.naturalHeight || image.height;
  const plan = buildSelectionMaskPlan(selection, width, height, { flipX: target.flipped, flipY: target.flippedY });
  if (!plan) return null;
  // 각 제스처의 원본 해상도 주변만 라벨링한다. 잘린 큰 성분은 경계 접촉으로 제외된다.
  let left = width, top = height, right = 0, bottom = 0;
  for (const step of plan.steps) {
    const radius = (step.strokeWidth ?? 0) / 2;
    for (const [px, py] of step.points) {
      left = Math.min(left, px - radius);
      top = Math.min(top, py - radius);
      right = Math.max(right, px + radius);
      bottom = Math.max(bottom, py + radius);
    }
  }
  const x = Math.max(0, Math.floor(left) - MAX_GAP_AREA - 1);
  const y = Math.max(0, Math.floor(top) - MAX_GAP_AREA - 1);
  const w = Math.min(width, Math.ceil(right) + MAX_GAP_AREA + 1) - x;
  const h = Math.min(height, Math.ceil(bottom) + MAX_GAP_AREA + 1) - y;
  if (w <= 0 || h <= 0) return null;
  const mask = rasterizeSelectionMask({
    ...plan, width: w, height: h,
    steps: plan.steps.map(step => ({ ...step, points: step.points.map(([px, py]) => [px - x, py - y]) })),
  }, createPixelEditCanvas) as HTMLCanvasElement | null;
  const destination = createPixelEditCanvas(width, height);
  if (!mask || !destination) throw new Error("빈틈 보정 캔버스를 만들 수 없어요.");
  const worker = createStudioOpenCvImageWorkerClient({ requestEpoch: 0 });
  try {
    const ctx = mask.getContext("2d");
    if (!ctx) throw new Error("펜 마스크를 읽을 수 없어요.");
    const rgba = ctx.getImageData(0, 0, w, h).data;
    const brush = new Uint8ClampedArray(w * h);
    for (let p = 0; p < brush.length; p++) brush[p] = rgba[p * 4 + 3]!;
    destination.ctx.drawImage(image, 0, 0);
    const pixels = destination.ctx.getImageData(x, y, w, h);
    const result = await worker.execute({ operation: "connected-components", connectivity: 4, requestEpoch: 0,
      image: { channels: 1, width: w, height: h, data: gapCandidates(pixels.data, target.alphaLocked) } }, signal);
    signal.throwIfAborted();
    if (!result.ok) throw new Error(result.detail);
    if (result.artifact.operation !== "connected-components") throw new Error("빈틈의 경계를 찾을 수 없어요.");
    if (!repairGapPixels(pixels.data, brush, result.artifact, target.alphaLocked)) return null;
    destination.ctx.putImageData(pixels, x, y);
    return await encodeStudioPixelEditCanvasPng(destination.canvas, { signal });
  } finally {
    worker.dispose();
    mask.width = mask.height = destination.canvas.width = destination.canvas.height = 1;
  }
}
