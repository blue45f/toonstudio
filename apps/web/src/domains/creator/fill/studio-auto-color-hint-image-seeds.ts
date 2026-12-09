import {
  STUDIO_AUTO_COLOR_HINT_MAX_HINTS, STUDIO_AUTO_COLOR_HINT_MAX_PIXELS,
  type StudioAutoColorHintImageDataLike, type StudioAutoColorHintPlan,
  type StudioAutoColorHintRgba, type StudioAutoColorHintSeed,
} from "../studio-auto-color-hints";
import { studioFillLayerToTargetMatrix } from "../studio-fill-reference";
import { studioAutoColorPairCopy } from "./studio-auto-color-layer-pair-copy";
import type { StudioAutoColorWorkflowImage } from "./studio-auto-color-workflow-contract";

function validateRaster(image: StudioAutoColorHintImageDataLike): void {
  if (!Number.isInteger(image.width) || !Number.isInteger(image.height) || image.width < 1 || image.height < 1
    || image.width * image.height > STUDIO_AUTO_COLOR_HINT_MAX_PIXELS
    || image.data.length !== image.width * image.height * 4) throw new Error(studioAutoColorPairCopy("size"));
}

/** 표시 배치/회전/반전을 맞춰 선화의 열린 영역당 한 색을 읽는다. 의미 부위는 추론하지 않는다. */
export function extractStudioAutoColorHintImageSeeds(input: {
  readonly source: StudioAutoColorHintImageDataLike;
  readonly sourceLayer: StudioAutoColorWorkflowImage;
  readonly hint: StudioAutoColorHintImageDataLike;
  readonly hintLayer: StudioAutoColorWorkflowImage;
  readonly plan: StudioAutoColorHintPlan;
  readonly role: "character" | "background";
}): StudioAutoColorHintSeed[] {
  const { source, sourceLayer, hint, hintLayer, plan, role } = input;
  validateRaster(source); validateRaster(hint);
  if (plan.labels.length !== source.width * source.height
    || plan.diagnostics.width !== source.width || plan.diagnostics.height !== source.height) {
    throw new Error(studioAutoColorPairCopy("size"));
  }
  for (const layer of [sourceLayer, hintLayer]) {
    if ((layer.skewX ?? 0) !== 0 || (layer.skewY ?? 0) !== 0) throw new Error(studioAutoColorPairCopy("hintSkew"));
    if (![layer.x, layer.y, layer.width, layer.height, layer.rotation ?? 0].every(Number.isFinite)
      || layer.width <= 0 || layer.height <= 0) throw new Error(studioAutoColorPairCopy("geometry"));
  }
  let hasTransparency = false;
  for (let at = 3; at < hint.data.length; at += 4) {
    if ((hint.data[at] ?? 255) < 250) { hasTransparency = true; break; }
  }
  if (!hasTransparency) throw new Error(studioAutoColorPairCopy("transparentHint"));
  const matrix = studioFillLayerToTargetMatrix(
    { ...sourceLayer, name: sourceLayer.name ?? sourceLayer.id }, source,
    { ...hintLayer, name: hintLayer.name ?? hintLayer.id }, hint,
  );
  const choices = new Map<number, StudioAutoColorHintSeed>();
  for (let pixel = 0; pixel < plan.labels.length; pixel += 1) {
    const label = plan.labels[pixel] ?? 0;
    if (label === 0) continue;
    const x = pixel % source.width, y = Math.floor(pixel / source.width);
    const hx = Math.floor(matrix.a * (x + 0.5) + matrix.c * (y + 0.5) + matrix.e);
    const hy = Math.floor(matrix.b * (x + 0.5) + matrix.d * (y + 0.5) + matrix.f);
    if (hx < 0 || hy < 0 || hx >= hint.width || hy >= hint.height) continue;
    const at = (hy * hint.width + hx) * 4;
    if ((hint.data[at + 3] ?? 0) < 250) continue;
    const color: StudioAutoColorHintRgba = [hint.data[at] ?? 0, hint.data[at + 1] ?? 0, hint.data[at + 2] ?? 0, 255];
    const previous = choices.get(label);
    if (previous && previous.color.some((channel, index) => channel !== color[index])) {
      throw new Error(studioAutoColorPairCopy(role === "character" ? "characterConflict" : "backgroundConflict"));
    }
    if (!previous) choices.set(label, { id: role + "-region-" + label, x, y, color });
    if (choices.size > STUDIO_AUTO_COLOR_HINT_MAX_HINTS) throw new Error(studioAutoColorPairCopy("hintBudget"));
  }
  return [...choices.values()];
}

/** 배경 표시가 선화 위/바깥에만 있으면 빈 집합이다. 캐릭터와 같은 영역을 쓰는 모호한 지시는 거절한다. */
export function planStudioAutoColorBackgroundRegions(
  plan: StudioAutoColorHintPlan, seeds: readonly StudioAutoColorHintSeed[],
): ReadonlyMap<number, StudioAutoColorHintRgba> {
  if (plan.status !== "ready") throw new Error(studioAutoColorPairCopy("blockedPlan"));
  if (seeds.length > STUDIO_AUTO_COLOR_HINT_MAX_HINTS) throw new Error(studioAutoColorPairCopy("hintBudget"));
  const { width, height } = plan.diagnostics;
  const character = new Set(plan.operations.map(operation => operation.componentLabel));
  const choices = new Map<number, StudioAutoColorHintRgba>();
  for (const seed of seeds) {
    if (!Number.isInteger(seed.x) || !Number.isInteger(seed.y) || seed.color.length !== 4
      || seed.color.some(channel => !Number.isInteger(channel) || channel < 0 || channel > 255)) {
      throw new Error(studioAutoColorPairCopy("invalidHint"));
    }
    if (seed.x < 0 || seed.y < 0 || seed.x >= width || seed.y >= height || seed.color[3] === 0) continue;
    const label = plan.labels[seed.y * width + seed.x] ?? 0;
    if (label === 0) continue;
    if (character.has(label)) throw new Error(studioAutoColorPairCopy("roleConflict"));
    const previous = choices.get(label);
    if (previous && previous.some((channel, index) => channel !== seed.color[index])) {
      throw new Error(studioAutoColorPairCopy("backgroundConflict"));
    }
    choices.set(label, seed.color);
  }
  return choices;
}
