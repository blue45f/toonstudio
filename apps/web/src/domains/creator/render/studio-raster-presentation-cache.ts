import type { StudioNodeLike } from "../canvas/studio-stage-handle-types";

const rasterPresentationCacheOwners = new WeakMap<StudioNodeLike, () => boolean>();

/** Cache owners retain their own density, bounds and compositing policy. */
export function registerStudioRasterPresentationCache(
  node: StudioNodeLike | null,
  refresh: () => boolean,
): () => void {
  if (!node) return () => undefined;
  rasterPresentationCacheOwners.set(node, refresh);
  return () => {
    if (rasterPresentationCacheOwners.get(node) === refresh) {
      rasterPresentationCacheOwners.delete(node);
    }
  };
}

/**
 * Run only when an exact image presentation changes, before its layer draw. Cached parents skip
 * drawing their children, so rebuild from the nearest owner outwards to include the new pixels.
 * An unknown or failed cache cannot substantiate an exact capture receipt.
 */
export function refreshStudioRasterPresentationCaches(node: StudioNodeLike): boolean {
  for (let parent = node.getParent(); parent; parent = parent.getParent()) {
    const refresh = rasterPresentationCacheOwners.get(parent);
    if (refresh) {
      try {
        if (!refresh()) return false;
      } catch {
        return false;
      }
    } else if (parent.isCached()) {
      return false;
    }
  }
  return true;
}

type StudioRasterCapturePrepare = (pixelRatio: number) => () => void;
const rasterCapturePreparations = new WeakMap<object, Map<StudioNodeLike, StudioRasterCapturePrepare>>();

/** The disposer removes the exact owner, so editor unmount does not retain a Stage or a document. */
export function registerStudioRasterCapturePreparation(node: StudioNodeLike, prepare: StudioRasterCapturePrepare): () => void {
  const stage = node.getStage();
  if (!stage) return () => undefined;
  let entries = rasterCapturePreparations.get(stage);
  if (!entries) { entries = new Map(); rasterCapturePreparations.set(stage, entries); }
  entries.set(node, prepare);
  return () => {
    if (entries.get(node) === prepare) entries.delete(node);
    if (entries.size === 0) rasterCapturePreparations.delete(stage);
  };
}

function rasterCacheDepth(node: StudioNodeLike): number {
  let depth = 0;
  for (let parent = node.getParent(); parent; parent = parent.getParent()) depth++;
  return depth;
}

/** 뜬 그림의 쓰임. 파일이나 픽셀 작업에 쓰면 `output`, 화면에 놓고 보기만 하면 `preview`다. */
export type StudioRasterCapturePurpose = "output" | "preview";
const activeCaptures: Record<StudioRasterCapturePurpose, number> = { output: 0, preview: 0 };

/** 출력용으로 그리는 중인지. 이때는 화면용으로 줄여 둔 그림을 쓰지 않는다. */
export function isStudioRasterCapturing(): boolean {
  return activeCaptures.output > 0;
}
/** 화면에 놓을 그림을 뜨는 중인지. 이때는 화면용으로 줄여 둔 그림이 넉넉할 때만 그것을 쓴다. */
export function isStudioRasterPreviewing(): boolean {
  return activeCaptures.preview > 0;
}

const isInside = (node: StudioNodeLike, container: StudioNodeLike): boolean => {
  for (let at: StudioNodeLike | null = node; at; at = at.getParent()) if (at === container) return true;
  return false;
};

/**
 * Rebuild children before parents; restore in the same order to avoid retaining scaled child pixels.
 * `container`만 떼어 뜰 때는 그 안의 것만 다시 만든다.
 */
export function prepareStudioRasterCapture(
  stage: object, pixelRatio: number, container?: StudioNodeLike, purpose: StudioRasterCapturePurpose = "output",
): () => void {
  let isActive = true;
  const finish = () => {
    if (isActive) activeCaptures[purpose] -= 1;
    isActive = false;
  };
  const entries = rasterCapturePreparations.get(stage);
  if (entries?.size && (!Number.isFinite(pixelRatio) || pixelRatio <= 0)) throw new Error("출력 배율이 올바르지 않아요.");
  activeCaptures[purpose] += 1;
  if (!entries?.size) return finish;
  const restores: Array<() => void> = [];
  const restore = () => {
    // 화면용 캐시를 다시 만들기 전에 끝낸다. 그래야 캐시가 줄인 그림으로 돌아온다.
    finish();
    let failure: unknown;
    for (const reset of restores) {
      try { reset(); } catch (error) { failure ??= error; }
    }
    if (failure) throw failure;
  };
  try {
    const ordered = [...entries].filter(([node]) => node.isVisible() && (!container || isInside(node, container)))
      .sort(([left], [right]) => rasterCacheDepth(right) - rasterCacheDepth(left));
    for (const [, prepare] of ordered) restores.push(prepare(pixelRatio));
  } catch (error) {
    try { restore(); } catch { /* Keep the original capture failure; never read partial pixels. */ }
    throw error;
  }
  return restore;
}
