import { buildStudioAutoColorBackgroundPixels } from "./studio-auto-color-background-pixels";
import { planStudioAutoColorBackgroundRegions } from "./studio-auto-color-hint-image-seeds";
import { applyColorToAlpha } from "../studio-color-to-alpha";
import { studioAutoColorPairCopy } from "./studio-auto-color-layer-pair-copy";
import { STUDIO_AUTO_COLOR_HINT_MAX_PIXELS, type StudioAutoColorHintImageDataLike, type StudioAutoColorHintPlan, type StudioAutoColorHintSeed } from "../studio-auto-color-hints";
import { applyStudioAutoColorHintsToPaintTarget, createStudioAutoColorBlankPaintTarget } from "../studio-auto-color-hints-advanced-fill";

/** 두 PNG를 모두 준비한 뒤에만 전달하는 원자적 출력 계약. */
export interface StudioAutoColorLayerPairOutput {
  readonly baseDataUrl: string;
  readonly lineDataUrl: string;
  readonly backgroundDataUrl?: string;
  readonly width: number;
  readonly height: number;
}

export interface StudioAutoColorLayerPairPixels {
  readonly base: StudioAutoColorHintImageDataLike;
  readonly line: StudioAutoColorHintImageDataLike;
  readonly background?: StudioAutoColorHintImageDataLike;
  readonly jobCount: number;
  readonly paintedPixelCount: number;
}

/** 승인된 동일 계획에서 밑색과 투명 선화를 만든다. 원본 버퍼는 수정하지 않는다. */
export function buildStudioAutoColorHintLayerPair(
  plan: StudioAutoColorHintPlan, source: StudioAutoColorHintImageDataLike,
  backgroundSeeds: readonly StudioAutoColorHintSeed[] = [],
): StudioAutoColorLayerPairPixels {
  const { width, height } = source;
  const count = width * height;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1
    || count > STUDIO_AUTO_COLOR_HINT_MAX_PIXELS || source.data.length !== count * 4
    || plan.labels.length !== count || plan.diagnostics.width !== width || plan.diagnostics.height !== height) {
    throw new Error(studioAutoColorPairCopy("size"));
  }
  const backgroundColors = planStudioAutoColorBackgroundRegions(plan, backgroundSeeds);
  if (backgroundColors.size) return buildStudioAutoColorBackgroundPixels(plan, source, backgroundColors);
  // 배경 표시가 없으면 기존 두 출력 알고리즘과 바이트 결과를 그대로 사용한다.
  const paint = applyStudioAutoColorHintsToPaintTarget({
    plan, paintTarget: createStudioAutoColorBlankPaintTarget(width, height), referenceImage: source,
  });
  if (!paint.ok) throw new Error(paint.reason);
  if (paint.status === "noop") throw new Error(studioAutoColorPairCopy("noRegions"));

  const line = { width, height, data: new Uint8ClampedArray(source.data) };
  applyColorToAlpha(line, { keyColor: "#ffffff", strength: 100 });
  const base = createStudioAutoColorBlankPaintTarget(width, height);
  const colored = new Set(plan.operations.map(operation => operation.componentLabel));
  for (let i = 0; i < count; i += 1) {
    const at = i * 4;
    const sourceByte = source.data[at + 3];
    const inkByte = line.data[at + 3];
    const label = plan.labels[i];
    if (sourceByte === undefined || inkByte === undefined || label === undefined) {
      throw new Error("선화와 채색 계획의 픽셀을 읽지 못했어요. 다시 계획해 주세요.");
    }
    const sourceAlpha = sourceByte / 255;
    const inkAlpha = inkByte / 255;
    // 미채색 영역은 원본의 흰 바탕·알파를 보존하며 두 알파를 중복 적용하지 않는다.
    base.data[at] = base.data[at + 1] = base.data[at + 2] = 255;
    base.data[at + 3] = inkAlpha === 1 ? 255 : 255 * Math.max(0, (sourceAlpha - inkAlpha) / (1 - inkAlpha));
    if (colored.has(label)) base.data.set(paint.imageData.data.subarray(at, at + 4), at);
  }

  // 선 아래까지 밑색을 잇되 다른 열린 영역으로 번지지 않는다. 같은 거리면 스캔 순서를 따른다.
  const visited = new Uint8Array(count);
  const queue = new Uint32Array(count);
  let tail = 0;
  const visit = (from: number, to: number) => {
    if (plan.labels[to] !== 0 || visited[to]) return;
    const fromLabel = plan.labels[from];
    if (fromLabel === undefined) throw new Error("채색 계획의 이웃 영역을 읽지 못했어요.");
    const hasColor = colored.has(fromLabel) || visited[from] === 2;
    visited[to] = hasColor ? 2 : 1;
    if (hasColor) base.data.set(base.data.subarray(from * 4, from * 4 + 4), to * 4);
    queue[tail++] = to;
  };
  const neighbors = (i: number) => {
    const x = i % width;
    if (x > 0) visit(i, i - 1);
    if (x + 1 < width) visit(i, i + 1);
    if (i >= width) visit(i, i - width);
    if (i + width < count) visit(i, i + width);
  };
  for (let i = 0; i < count; i += 1) if (plan.labels[i] !== 0) neighbors(i);
  for (let head = 0; head < tail; head += 1) {
    const next = queue[head];
    if (next === undefined) throw new Error("채색 계획의 경계 영역을 읽지 못했어요.");
    neighbors(next);
  }
  return { base, line, jobCount: paint.jobCount, paintedPixelCount: paint.paintedPixelCount };
}
