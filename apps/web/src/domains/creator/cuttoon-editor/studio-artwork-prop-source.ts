import { studioFrameClip, traceStudioFrameClip } from "@toonstudio/studio-project-model/frame-clip";

import { createPixelEditCanvas, loadPixelEditImage } from "../canvas/studio-canvas-image-io";
import { isEffectivelyHidden, isEffectivelyLocked } from "../layer/layers";
import { studioWorkAssetDestructiveEditReason } from "../project/work-asset-edit-guard";
import { fitsStudioRasterCapture, studioRasterCaptureBudget } from "../render/studio-raster-capture-budget";
import { isStudioPanelLinkBroken } from "../render/studio-raster-edit-clip-panels";
import { encodeStudioPixelEditResultPng } from "../studio-legacy-editor-runtime-helpers";
import { buildSelectionMaskPlan, isSelectionUsable, rasterizeSelectionMask } from "../studio-selection-tools";
import { createStudioPanelResolver } from "../workspace/element-geometry";
import { studioLinked3dPassDestructiveEditReason } from "../workspace/linked-3d-raster-edit-policy";

import type { El } from "../studio-element-model";
import type { StudioArtworkSelection } from "./studio-artwork-selection";

export type StudioArtworkProblem = "locked" | "changed" | "rights" | "unsupported" | "empty" | "budget" | "render";
type Result = { ok: true; dataUrl: string } | { ok: false; reason: StudioArtworkProblem };

class ArtworkError extends Error {
  readonly reason: StudioArtworkProblem;
  constructor(reason: StudioArtworkProblem) {
    super(reason);
    this.reason = reason;
  }
}

const MAX_PNG_BYTES = 16 * 1024 * 1024;
const MAX_SOURCE_CHARS = 4 * Math.ceil(MAX_PNG_BYTES / 3) + 40;

function checkCanvas(width: number, height: number) {
  // 원본과 마스크, 잘라낸 PNG 인코더까지 동시에 점유할 수 있는 양으로 제한한다.
  const budget = studioRasterCaptureBudget();
  if (!fitsStudioRasterCapture(width, height, budget)
    || width * height > Math.min(4096 * 4096, Math.floor(budget.maxPixels / 4))) {
    throw new ArtworkError("budget");
  }
}

function checkImage(element: Extract<El, { type: "image" }>) {
  if (studioWorkAssetDestructiveEditReason(element) || studioLinked3dPassDestructiveEditReason(element)
    || element.stockImageCredit || element.communityAssetCredit || element.bundleSourceCredit
    || element.builtinRasterAssetId || element.bg3dLtBundleReference || element.bg3dLtBundleId
    || element.bg3dLtLicensedModelHashes?.length || element.bg3dScene || element.vrmScene || element.aiProvenance
    || !/^data:image\/(?:png|jpeg|webp);base64,/iu.test(element.src)) throw new ArtworkError("rights");
  if (element.adjustmentLayer || element.isAnimatedGif || element.frames?.length || element.filterMaskSrc
    || element.proceduralSvg) throw new ArtworkError("unsupported");
  if (element.src.length > MAX_SOURCE_CHARS) throw new ArtworkError("budget");
}

// 컷은 화면에서 실제로 연결된 내용만 읽는다. 테두리와 종이는 소품에 포함하지 않는다.
export function selectStudioArtworkSources(selection: StudioArtworkSelection): El[] {
  const { elements, groups, hidden, ids, pixels } = selection;
  if (selection.locked) throw new ArtworkError("locked");
  if (!ids.length || new Set(ids).size !== ids.length) throw new ArtworkError("changed");
  const requested = new Set(ids);
  const selected = elements.filter((el) => requested.has(el.id));
  if (selected.length !== ids.length || new Set(selected.map((el) => el.id)).size !== ids.length) {
    throw new ArtworkError("changed");
  }
  const invisible = (el: El) => hidden.has(el.id) || isEffectivelyHidden(el, groups);
  if (selected.some((el) => invisible(el) || isEffectivelyLocked(el, groups))) throw new ArtworkError("locked");
  const single = selected.length === 1 ? selected[0] : undefined;
  if (pixels && (single?.type !== "image" || selection.pixelOwner() !== single.id || !isSelectionUsable(pixels))) {
    throw new ArtworkError("unsupported");
  }
  const frames = elements.filter((el) => el.type === "frame");
  const panelFor = createStudioPanelResolver(elements);
  if (single?.type === "frame" && single.bundleSourceCredit) throw new ArtworkError("rights");
  const sources = single?.type === "frame"
    ? elements.filter((el) => !el.noClip && !invisible(el) && panelFor(el)?.id === single.id)
    : selected;
  if (!sources.length) throw new ArtworkError("empty");
  let total = 0;
  for (const el of sources) {
    const parent = el.noClip ? null : panelFor(el);
    if (isEffectivelyLocked(el, groups) || (parent && (invisible(parent) || isEffectivelyLocked(parent, groups)))) {
      throw new ArtworkError("locked");
    }
    if ((el.type !== "image" && el.type !== "draw") || el.maskSrc || el.clipBelow
      || isStudioPanelLinkBroken(el, frames)) throw new ArtworkError("unsupported");
    if (el.type === "image") {
      checkImage(el);
      total += el.src.length;
      if (total > MAX_SOURCE_CHARS) throw new ArtworkError("budget");
    }
  }
  return sources;
}

type Surface = NonNullable<ReturnType<typeof createPixelEditCanvas>>;

function surface(width: number, height: number): Surface {
  checkCanvas(width, height);
  const value = createPixelEditCanvas(width, height);
  if (!value) throw new ArtworkError("render");
  return value;
}

function release(canvas: HTMLCanvasElement) {
  canvas.width = 0;
  canvas.height = 0;
}

// 반전·페더 계산이 끝난 뒤 컷 경계를 한 번 더 교차한다. 컷의 경로는 원고 좌표이고 마스크는 반전 전 이미지 좌표다.
function intersectPanel(src: Surface, mask: Surface, selection: StudioArtworkSelection, image: Extract<El, { type: "image" }>) {
  if (image.noClip) return;
  const panel = createStudioPanelResolver(selection.elements)(image);
  if (!panel) return;
  if (![image.x, image.y, image.rotation ?? 0, image.width, image.height].every(Number.isFinite)
    || image.width <= 0 || image.height <= 0) throw new ArtworkError("unsupported");
  const clip = studioFrameClip(panel);
  const { ctx, canvas: { width, height } } = mask;
  ctx.save();
  try {
    ctx.clearRect(0, 0, width, height);
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = "#000";
    ctx.translate(image.flipped ? width : 0, image.flippedY ? height : 0);
    ctx.scale((image.flipped ? -width : width) / image.width, (image.flippedY ? -height : height) / image.height);
    ctx.rotate(-(image.rotation ?? 0) * Math.PI / 180);
    ctx.translate(-image.x, -image.y);
    ctx.beginPath();
    traceStudioFrameClip(ctx, clip);
    ctx.fill();
  } finally {
    ctx.restore();
  }
  // 경계에 걸쳐 반투명해진 바깥 색은 원고 밖으로 보내지 않는다. 선택의 페더는 컷 안에서 보존한다.
  for (let y = 0; y < height; y += 64) {
    const strip = ctx.getImageData(0, y, width, Math.min(64, height - y));
    let changed = false;
    for (let i = 3; i < strip.data.length; i += 4) {
      if (strip.data[i] > 0 && strip.data[i] < 255) {
        strip.data[i] = 0;
        changed = true;
      }
    }
    if (changed) ctx.putImageData(strip, 0, y);
  }
  src.ctx.drawImage(mask.canvas, 0, 0);
}

function maskSelection(src: Surface, selection: StudioArtworkSelection, image: Extract<El, { type: "image" }>) {
  if (!selection.pixels) return;
  const { width, height } = src.canvas;
  const plan = buildSelectionMaskPlan(selection.pixels, width, height, {
    featherScale: width / image.width, flipX: image.flipped, flipY: image.flippedY,
  });
  if (!plan) throw new ArtworkError("unsupported");
  const buffers: Surface[] = [];
  try {
    const mask = rasterizeSelectionMask(plan, (w, h) => {
      const out = surface(w, h);
      buffers.push(out);
      return out;
    });
    const base = buffers[0];
    if (!base || !(mask instanceof HTMLCanvasElement)) throw new ArtworkError("render");
    src.ctx.globalCompositeOperation = "destination-in";
    src.ctx.drawImage(mask, 0, 0);
    intersectPanel(src, base, selection, image);
    src.ctx.globalCompositeOperation = "source-over";
  } finally {
    buffers.forEach(buffer => release(buffer.canvas));
  }
}

// 큰 원고 전체를 복제하지 않도록 알파 채널을 작은 띠로 읽는다. 선택 반전과 페더도 실제 결과를 따른다.
function visibleBounds({ ctx, canvas: { width, height } }: Surface) {
  let left = width, top = height, right = -1, bottom = -1;
  for (let y = 0; y < height; y += 64) {
    const { data } = ctx.getImageData(0, y, width, Math.min(64, height - y));
    for (let i = 3; i < data.length; i += 4) {
      if (!data[i]) continue;
      const pixel = (i - 3) / 4;
      const x = pixel % width;
      const row = y + Math.floor(pixel / width);
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, row);
      bottom = Math.max(bottom, row);
    }
  }
  if (right < left || bottom < top) throw new ArtworkError("empty");
  return { left, top, w: right - left + 1, h: bottom - top + 1 };
}

function sameIds(actual: readonly string[] | undefined, expected: readonly string[]) {
  const wanted = new Set(expected);
  return actual && actual.length === wanted.size && new Set(actual).size === wanted.size
    && actual.every((id) => wanted.has(id));
}

async function composite(selection: StudioArtworkSelection, sources: readonly El[], signal: AbortSignal, check: () => void) {
  const [runtime, vectors] = await Promise.all([
    import("../render/studio-raster-edit-preparation"),
    import("../drawing/vector-fill-reference"),
  ]);
  check();
  const sourceIds = sources.map((el) => el.id);
  const read = () => {
    const { input } = selection.rasterContext("소품", runtime, "page-filter", { sourceIds });
    // 선택이 사라지면 기존 필터 API가 페이지 모드로 돌아간다. 전체 원고가 넘어가지 않도록 중단한다.
    if (input.pageId !== selection.pageId || input.includeBackground !== false || !sameIds(input.sourceIds, sourceIds)) {
      throw new ArtworkError("changed");
    }
    if (input.documentMutationBlockedReason) throw new ArtworkError("locked");
    const requested = new Set(sourceIds);
    const currentSources = input.elements.filter((el) => requested.has(el.id));
    if (currentSources.length !== sources.length || currentSources.some((el, index) => el !== sources[index])) {
      throw new ArtworkError("changed");
    }
    checkCanvas(input.width, input.height);
    return { ...input, sourceDisposition: "preserve-visible" as const, sourceDispositionIds: [] };
  };
  const result = await runtime.prepareAndRenderStudioEditableRasterCopy(
    read(), vectors.prepareStudioVectorReferenceExport, vectors.renderPreparedStudioVectorReference,
    { rasterExecutionBackend: "offscreen-worker", signal },
  );
  check();
  if (!result.ok) throw new ArtworkError("unsupported");
  if (!sameIds(result.plan.sourceIds, sourceIds) || !runtime.isStudioEditableRasterCopyPlanCurrent(result.plan, read())) {
    throw new ArtworkError("changed");
  }
  if (!result.rendered.dataUrl.startsWith("data:image/png;base64,")) throw new ArtworkError("render");
  if (result.rendered.dataUrl.length > MAX_SOURCE_CHARS) throw new ArtworkError("budget");
  const img = await loadPixelEditImage(result.rendered.dataUrl, signal);
  check();
  return img;
}

async function encode(src: Surface, image: Extract<El, { type: "image" }> | undefined, signal: AbortSignal) {
  const { left, top, w, h } = visibleBounds(src);
  const angle = (image?.rotation ?? 0) * Math.PI / 180;
  const cos = Math.abs(Math.cos(angle)), sin = Math.abs(Math.sin(angle));
  const width = Math.ceil(w * cos + h * sin - 1e-8);
  const height = Math.ceil(h * cos + w * sin - 1e-8);
  const out = surface(width, height);
  try {
    out.ctx.translate(width / 2, height / 2);
    out.ctx.rotate(angle);
    out.ctx.scale(image?.flipped ? -1 : 1, image?.flippedY ? -1 : 1);
    out.ctx.drawImage(src.canvas, left, top, w, h, -w / 2, -h / 2, w, h);
    const png = await encodeStudioPixelEditResultPng(out.canvas, signal);
    if (!png.startsWith("data:image/png;base64,")) throw new ArtworkError("render");
    if (png.length > MAX_SOURCE_CHARS) throw new ArtworkError("budget");
    return png;
  } finally {
    release(out.canvas);
  }
}

export async function renderStudioArtworkProp(
  selection: StudioArtworkSelection,
  signal: AbortSignal,
  current: () => boolean,
): Promise<Result> {
  const check = () => {
    if (signal.aborted || !current()) throw new ArtworkError("changed");
  };
  let src: Surface | undefined;
  try {
    check();
    const sources = selectStudioArtworkSources(selection);
    const first = sources[0];
    // 픽셀 선택은 이미지 좌표에서 컷과 교차한다. 레이어 전체 선택에는 기존 화면 합성 경로를 쓴다.
    const image = first?.type === "image" && sources.length === 1 && selection.ids[0] === first.id
      && (selection.pixels || (!first.groupId && !first.skewX && !first.skewY
        && (first.noClip || !createStudioPanelResolver(selection.elements)(first)))) ? first : undefined;
    if (image) {
      checkCanvas(Math.round(image.width), Math.round(image.height));
      if (image.skewX || image.skewY) throw new ArtworkError("unsupported");
      const { createStudioLayerLiftSourceSnapshot } = await import("../layer/studio-layer-lift-source-snapshot");
      check();
      const availability = { elements: selection.elements, groups: selection.groups, selectedIds: selection.ids };
      const snapshot = await createStudioLayerLiftSourceSnapshot({
        availability, signal, readCurrent: () => current() ? availability : { ...availability, selectedIds: [] },
      });
      check();
      if (!snapshot.ok) throw new ArtworkError(snapshot.code.includes("budget") ? "budget" : "unsupported");
      const { width, height, bytes } = snapshot.source;
      src = surface(width, height);
      src.ctx.putImageData(new ImageData(
        new Uint8ClampedArray(bytes.buffer, bytes.byteOffset, bytes.byteLength), width, height,
      ), 0, 0);
      maskSelection(src, selection, image);
    } else {
      const img = await composite(selection, sources, signal, check);
      check();
      src = surface(img.naturalWidth, img.naturalHeight);
      src.ctx.drawImage(img, 0, 0);
    }
    check();
    const dataUrl = await encode(src, image, signal);
    check();
    return { ok: true, dataUrl };
  } catch (error) {
    return { ok: false, reason: signal.aborted ? "changed" : error instanceof ArtworkError ? error.reason : "render" };
  } finally {
    if (src) release(src.canvas);
  }
}
