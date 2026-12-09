import { applyColorToAlpha } from "../studio-color-to-alpha";
import { createStudioAutoColorBlankPaintTarget, planStudioAutoColorHintsAdvancedFillJobs } from "../studio-auto-color-hints-advanced-fill";
import type { StudioAutoColorHintImageDataLike, StudioAutoColorHintPlan, StudioAutoColorHintRgba } from "../studio-auto-color-hints";
import type { StudioAutoColorLayerPairPixels } from "./studio-auto-color-layer-pair";
import { studioAutoColorPairCopy } from "./studio-auto-color-layer-pair-copy";

/** 정본 labels로만 칠한다. 배경 RGBA는 유효 배경 영역이 있을 때 한 장만 할당한다. */
export function buildStudioAutoColorBackgroundPixels(
  plan: StudioAutoColorHintPlan, source: StudioAutoColorHintImageDataLike,
  backgroundColors: ReadonlyMap<number, StudioAutoColorHintRgba>,
): StudioAutoColorLayerPairPixels {
  if (plan.status !== "ready" || backgroundColors.size === 0) throw new Error(studioAutoColorPairCopy("blockedPlan"));
  const jobs = plan.operations.length ? planStudioAutoColorHintsAdvancedFillJobs(plan) : { ok: true as const, jobs: [] };
  if (!jobs.ok) throw new Error(jobs.reason);
  const characterColors = new Map(jobs.jobs.map(job => [job.componentLabel, job.fill]));
  const { width, height } = source, count = width * height;
  const line = { width, height, data: new Uint8ClampedArray(source.data) };
  applyColorToAlpha(line, { keyColor: "#ffffff", strength: 100 });
  const base = createStudioAutoColorBlankPaintTarget(width, height);
  const background = createStudioAutoColorBlankPaintTarget(width, height);
  let paintedPixelCount = 0;
  for (let pixel = 0; pixel < count; pixel += 1) {
    const at = pixel * 4, label = plan.labels[pixel] ?? 0;
    const sourceAlpha = (source.data[at + 3] ?? 0) / 255, inkAlpha = (line.data[at + 3] ?? 0) / 255;
    base.data[at] = base.data[at + 1] = base.data[at + 2] = 255;
    base.data[at + 3] = inkAlpha === 1 ? 255 : 255 * Math.max(0, (sourceAlpha - inkAlpha) / (1 - inkAlpha));
    const backgroundColor = backgroundColors.get(label), characterColor = characterColors.get(label);
    if (backgroundColor) {
      background.data.set(backgroundColor, at); base.data[at + 3] = 0; paintedPixelCount += 1;
    } else if (characterColor) {
      base.data.set(characterColor, at); paintedPixelCount += 1;
    }
  }
  // 1=미채색, 2=캐릭터, 3=배경. 선 경계 안에서만 가장 가까운 영역의 소유권을 잇는다.
  const visited = new Uint8Array(count), queue = new Uint32Array(count);
  let tail = 0;
  const visit = (from: number, to: number) => {
    if (plan.labels[to] !== 0 || visited[to]) return;
    const label = plan.labels[from] ?? 0;
    const role = visited[from] || (backgroundColors.has(label) ? 3 : characterColors.has(label) ? 2 : 1);
    visited[to] = role;
    if (role === 3) {
      background.data.set(background.data.subarray(from * 4, from * 4 + 4), to * 4);
      base.data[to * 4 + 3] = 0;
    } else if (role === 2) {
      base.data.set(base.data.subarray(from * 4, from * 4 + 4), to * 4);
    }
    queue[tail++] = to;
  };
  const neighbors = (pixel: number) => {
    const x = pixel % width;
    if (x > 0) visit(pixel, pixel - 1);
    if (x + 1 < width) visit(pixel, pixel + 1);
    if (pixel >= width) visit(pixel, pixel - width);
    if (pixel + width < count) visit(pixel, pixel + width);
  };
  for (let pixel = 0; pixel < count; pixel += 1) if (plan.labels[pixel] !== 0) neighbors(pixel);
  for (let head = 0; head < tail; head += 1) {
    const pixel = queue[head];
    if (pixel !== undefined) neighbors(pixel);
  }
  return { base, line, background, jobCount: jobs.jobs.length + backgroundColors.size, paintedPixelCount };
}
