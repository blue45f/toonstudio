import { acquireStudioImageLayerSource } from "../export/studio-image-layer-source";
import { loadStudioAutoColorHintImageFromSrc } from "../studio-auto-color-hints-image-source";
import {
  STUDIO_AUTO_COLOR_HINT_MAX_PIXELS, type StudioAutoColorHintImageDataLike, type StudioAutoColorHintSeed,
} from "../studio-auto-color-hints";
import { studioAutoColorPairCopy } from "./studio-auto-color-layer-pair-copy";
import type {
  StudioAutoColorWorkflowImage, StudioAutoColorWorkflowBasis, StudioAutoColorWorkflowPrepared, StudioAutoColorWorkflowRunner,
} from "./studio-auto-color-workflow-contract";
import { extractStudioAutoColorHintImageSeeds, planStudioAutoColorBackgroundRegions } from "./studio-auto-color-hint-image-seeds";

export interface StudioAutoColorWorkflowPrepareDependencies {
  readonly readImage?: (image: StudioAutoColorWorkflowImage, signal?: AbortSignal, sourceWorkId?: string | null) => Promise<StudioAutoColorHintImageDataLike>;
  readonly assertCurrent?: () => void;
}
export function throwIfStudioAutoColorWorkflowAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException("자동 채색 계산을 취소했어요.", "AbortError");
}
async function readImage(image: StudioAutoColorWorkflowImage, signal?: AbortSignal, sourceWorkId?: string | null) {
  throwIfStudioAutoColorWorkflowAborted(signal);
  const lease = /^(?:studio-opfs-cas:|bg3d-lt-artifact:)/iu.test(image.src)
    ? await (await import("../render/studio-raster-source-lease")).acquireStudioRasterSourceLease(image.src, {
      consumer: "auto-color-input", signal, maxPixels: STUDIO_AUTO_COLOR_HINT_MAX_PIXELS,
    })
    : await acquireStudioImageLayerSource(image, sourceWorkId, signal);
  try {
    throwIfStudioAutoColorWorkflowAborted(signal);
    return await loadStudioAutoColorHintImageFromSrc(lease.src, { maxPixels: STUDIO_AUTO_COLOR_HINT_MAX_PIXELS, signal });
  } finally { lease.release(); }
}

/** 힌트 이미지는 한 장씩 seeds로 축약한다. 서로 다른 입력을 조용히 합치지 않는다. */
export async function prepareStudioAutoColorWorkflow(
  basis: StudioAutoColorWorkflowBasis, signal?: AbortSignal, onRun?: StudioAutoColorWorkflowRunner,
  dependencies: StudioAutoColorWorkflowPrepareDependencies = {},
): Promise<StudioAutoColorWorkflowPrepared> {
  const check = () => { throwIfStudioAutoColorWorkflowAborted(signal); dependencies.assertCurrent?.(); };
  const read = dependencies.readImage ?? readImage;
  const run: StudioAutoColorWorkflowRunner = onRun ?? (async (request, abortSignal) =>
    (await import("../studio-auto-color-hints-worker-client")).runStudioAutoColorHintsWorker(request, { signal: abortSignal }));
  const checkedRun: StudioAutoColorWorkflowRunner = async (request, abortSignal) => {
    check();
    const plan = await run(request, abortSignal);
    check();
    return plan;
  };
  check();
  const sourceImage = await read(basis.source, signal, basis.sourceWorkId);
  check();
  let characterSeeds: readonly StudioAutoColorHintSeed[];
  if (basis.recipe.character.kind === "image") {
    if (!basis.characterImage) throw new Error(studioAutoColorPairCopy("sourceChanged"));
    const topology = await checkedRun({ image: sourceImage, seeds: [] }, signal);
    const hint = await read(basis.characterImage, signal, basis.sourceWorkId);
    check();
    characterSeeds = extractStudioAutoColorHintImageSeeds({
      source: sourceImage, sourceLayer: basis.source, hint, hintLayer: basis.characterImage, plan: topology, role: "character",
    });
  } else {
    characterSeeds = basis.recipe.character.seeds;
  }
  const plan = await checkedRun({ image: sourceImage, seeds: characterSeeds }, signal);
  if (!basis.recipe.splitBackground) return { sourceImage, plan, backgroundSeeds: [], backgroundStatus: "disabled" };
  if (!basis.backgroundImage) return { sourceImage, plan, backgroundSeeds: [], backgroundStatus: "missing" };
  const hint = await read(basis.backgroundImage, signal, basis.sourceWorkId);
  check();
  const backgroundSeeds = extractStudioAutoColorHintImageSeeds({
    source: sourceImage, sourceLayer: basis.source, hint, hintLayer: basis.backgroundImage, plan, role: "background",
  });
  const regions = planStudioAutoColorBackgroundRegions(plan, backgroundSeeds);
  check();
  return { sourceImage, plan, backgroundSeeds, backgroundStatus: regions.size ? "separated" : "empty" };
}
