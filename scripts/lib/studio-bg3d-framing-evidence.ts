import { Buffer } from "node:buffer";

import type { StudioFramingFrame } from "./studio-bg3d-framing-frame-observer";
import type { Locator, Page } from "playwright";

export interface StudioHybridDccRenderedFramingEvidence {
  readonly method: "same-frame-webgl2-color-depth";
  readonly width: number;
  readonly height: number;
  readonly subjectPixelCount: number;
  readonly subjectPixelRatio: number;
  readonly bounds: {
    readonly left: number;
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
  };
  readonly minimumEdgeMarginRatio: number;
  readonly fullyInsideViewport: boolean;
}

export async function readNeutralBg3dSubjectFraming(
  page: Page, dialog: Locator, canvas: Locator, identity: Locator, assetId: string,
): Promise<StudioHybridDccRenderedFramingEvidence> {
  const arm = (expected: string) => page.evaluate(value => window.__studioVerifierFramingObserver!.arm(value), expected);
  const snapshot = async (): Promise<StudioFramingFrame> => {
    await page.waitForFunction(() => window.__studioVerifierFramingObserver?.ready() === true, undefined, { timeout: 8_000 });
    // Let normal painting settle; observer rejects superseded/incorrect canvas receipts.
    await canvas.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    const encoded = await canvas.evaluate(element => window.__studioVerifierFramingObserver!.take(element as HTMLCanvasElement));
    const { width, height } = encoded;
    const topDown = (base64: string) => {
      const input = Buffer.from(base64, "base64"), stride = width * 4;
      if (input.length !== stride * height) throw new Error("Incomplete rendered framebuffer");
      const output = Buffer.allocUnsafe(input.length);
      for (let y = 0; y < height; y++) input.copy(output, y * stride, (height - 1 - y) * stride, (height - y) * stride);
      return output;
    };
    return { width, height, data: topDown(encoded.rgba), depth: topDown(encoded.depth) };
  };
  const hiddenLabel = `${assetId} 보이기`, visibleLabel = `${assetId} 숨기기`;
  const hide = dialog.getByRole("button", { name: visibleLabel, exact: true });
  const show = dialog.getByRole("button", { name: hiddenLabel, exact: true });
  try {
    // The initial observer was armed before selecting the actual WebGL2 backend, not after
    // hiding the asset; this preserves first-entry evidence rather than silently healing it.
    const before = await snapshot();
    await identity.hover();
    await arm(hiddenLabel);
    await hide.click();
    let background: StudioFramingFrame;
    try {
      await show.waitFor({ state: "visible" });
      background = await snapshot();
    } finally {
      await arm(visibleLabel);
      await show.click();
    }
    await hide.waitFor({ state: "visible" });
    return measureStudioHybridDccFraming(before, background, await snapshot());
  } finally {
    await page.evaluate(() => window.__studioVerifierFramingObserver?.stop());
  }
}

/** 실제 색상 화면과 같은 프레임의 깊이가 함께 바뀌고 복원되는 무채색 면만 잰다. */
export function measureStudioHybridDccFraming(
  before: StudioFramingFrame, background: StudioFramingFrame, restored: StudioFramingFrame,
): StudioHybridDccRenderedFramingEvidence {
  const { width, height, data } = before;
  const totalPixels = width * height;
  if ([before, background, restored].some(frame => frame.width !== width || frame.height !== height || frame.data.length !== totalPixels * 4 || frame.depth.length !== totalPixels * 4)) {
    throw new Error("3D 화면 크기가 바뀌었거나 픽셀이 누락됐습니다. 화면 크기를 고정하고 구도 검사를 다시 실행하세요.");
  }
  // 8비트 채널에서 밝은 윗면과 바닥 차이는 약 11이다. 재표시 오차는 그보다 작게 제한한다.
  const minChange = 8, maxDrift = 3;
  const candidateMask = new Uint8Array(totalPixels);
  for (let i = 0; i < totalPixels; i++) {
    const p = i * 4;
    const red = data[p]!, green = data[p + 1]!, blue = data[p + 2]!;
    if (data[p + 3]! < 250 || restored.data[p + 3]! < 250 || Math.max(red, green, blue) - Math.min(red, green, blue) > 20) continue;
    let change = 0, drift = 0;
    for (let k = p; k < p + 3; k++) {
      change = Math.max(change, Math.abs(data[k]! - background.data[k]!));
      drift = Math.max(drift, Math.abs(data[k]! - restored.data[k]!));
    }
    // Exact framebuffer depth distinguishes geometry from shadows on unchanged floor pixels.
    // Allow only one least-significant bit of GPU packing drift; no color-only fallback.
    const depthAt = (frame: StudioFramingFrame) => frame.depth[p]! * 65536 + frame.depth[p + 1]! * 256 + frame.depth[p + 2]!;
    const depthChange = Math.abs(depthAt(before) - depthAt(background));
    const depthDrift = Math.abs(depthAt(before) - depthAt(restored));
    if (change >= minChange && drift <= maxDrift && depthChange > 1 && depthDrift <= 1) candidateMask[i] = 1;
  }
  // 가장 큰 연결 영역만 남겨 떨어진 포커스 테두리나 버튼이 구도를 늘리지 않도록 한다.
  const componentQueue = new Int32Array(totalPixels);
  let subjectPixelCount = 0;
  let left = width, top = height, right = -1, bottom = -1;
  for (let seed = 0; seed < totalPixels; seed++) {
    if (!candidateMask[seed]) continue;
    let head = 0, componentCount = 0;
    let x0 = width, y0 = height, x1 = -1, y1 = -1;
    const enqueue = (pixel: number) => {
      if (!candidateMask[pixel]) return;
      candidateMask[pixel] = 0;
      componentQueue[componentCount++] = pixel;
    };
    enqueue(seed);
    while (head < componentCount) {
      const current = componentQueue[head++]!;
      const x = current % width, y = Math.floor(current / width);
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
      if (x > 0) enqueue(current - 1);
      if (x + 1 < width) enqueue(current + 1);
      if (y > 0) enqueue(current - width);
      if (y + 1 < height) enqueue(current + width);
    }
    if (componentCount <= subjectPixelCount) continue;
    subjectPixelCount = componentCount;
    left = x0;
    top = y0;
    right = x1;
    bottom = y1;
  }
  const minimumEdgeMarginRatio = subjectPixelCount === 0 ? 0
    : Math.min(left / width, (width - 1 - right) / width, top / height, (height - 1 - bottom) / height);
  return {
    method: "same-frame-webgl2-color-depth", width, height, subjectPixelCount,
    subjectPixelRatio: totalPixels > 0 ? subjectPixelCount / totalPixels : 0,
    bounds: { left, top, right, bottom },
    minimumEdgeMarginRatio,
    fullyInsideViewport: minimumEdgeMarginRatio >= 0.02,
  };
}

