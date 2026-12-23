import { isValidStudioFrameClip } from "@toonstudio/studio-project-model/frame-clip";

import { clipSkiaDocumentItem } from "./document-clip";
import { SKIA_DOCUMENT_MAX_BACKING_DIMENSION, SKIA_DOCUMENT_MAX_BACKING_PIXELS } from "./document-contract";
import { addedSkiaDocumentItems, everySkiaDocumentItem } from "./document-folder";
import {
  createSkiaDocumentFontCache,
  SkiaDocumentFontAdmissionError,
  type SkiaDocumentFontDataLoader,
} from "./document-fonts";
import {
  createSkiaDocumentImageCache,
  resolveSkiaDocumentBlendMode,
  SkiaDocumentImageAdmissionError,
  type SkiaDocumentImageBitmapLoader,
} from "./document-images";
import { drawSkiaDocumentPanel } from "./document-panel";
import { renderSceneNodesToCanvas } from "./render";

import type { SkiaDocumentFolder, SkiaDocumentInk, SkiaDocumentItem, SkiaDocumentFrame, SkiaDocumentReceipt, SkiaDocumentRenderer } from "./document-contract";
import type { Canvas, CanvasKit, GrDirectContext, Image, Paint, SkPicture, Surface, WebGLContextHandle } from "canvaskit-wasm";

export const SKIA_DOCUMENT_PICTURE_BATCH_SIZE = 128;

const SKIA_DOCUMENT_BLEND_MODES = new Set([
  "source-over",
  "multiply",
  "screen",
  "overlay",
  "soft-light",
  "hard-light",
  "darken",
  "lighten",
  "color-dodge",
  "color-burn",
  "difference",
  "exclusion",
  "hue",
  "saturation",
  "color",
  "luminosity",
]);

export const SKIA_DOCUMENT_RENDERER_ID = "skia-canvaskit-document-webgl2" as const;
export type {
  SkiaDocumentFontSource,
  SkiaDocumentFrame,
  SkiaDocumentInk,
  SkiaDocumentItem,
  SkiaDocumentReceipt,
  SkiaDocumentRenderer,
  SkiaDocumentStats,
  SkiaDocumentText,
} from "./document-contract";
export interface SkiaDocumentRendererOptions {
  readonly loadCanvasKit?: () => Promise<CanvasKit>;
  readonly loadFontData?: SkiaDocumentFontDataLoader;
  readonly loadImageBitmap?: SkiaDocumentImageBitmapLoader;
  readonly maxPictureBytes?: number;
  readonly onContextLost?: () => void;
  readonly initialContextIdle?: {
    readonly isPenDown: () => boolean;
    readonly scheduleIdle: (callback: () => void) => () => void;
  };
}

function waitForInitialContextIdle(
  idle: NonNullable<SkiaDocumentRendererOptions["initialContextIdle"]>,
  signal: AbortSignal,
): Promise<void> {
  return new Promise((resolve) => {
    function finish() {
      cancelIdle();
      signal.removeEventListener("abort", finish);
      resolve();
    }
    function check() {
      if (signal.aborted || !idle.isPenDown()) finish();
      else cancelIdle = idle.scheduleIdle(check);
    }
    let cancelIdle = idle.scheduleIdle(check);
    signal.addEventListener("abort", finish, { once: true });
  });
}
async function loadCanvasKit(): Promise<CanvasKit> {
  const { loadCanvasKitDocumentRuntime } = await import("./document-loader");
  return loadCanvasKitDocumentRuntime();
}

/**
 * 이보다 얇은 도장(문서 px)은 경로 대신 타원으로 바로 칠합니다.
 *
 * GPU 경로 셰이더는 화소보다 작은 도형을 실제 넓이보다 훨씬 진하게 칠합니다(반지름 0.2px 에서 6배, 0.05px 에서 40배).
 * 그래서 필압이 빠지며 끝나는 획이 가늘어지지 않고 끝에 점이 남습니다. 타원 명령은 같은 크기에서 1.6배를 넘지 않습니다.
 * 더 굵은 도장은 경로가 더 정확합니다. 굵기 2~20px 획을 화면 배율 0.45·1·2 로 재어 고른 값으로,
 * 1배에서 두께 오차가 15~31% 줄고 2배에서는 늘어도 0.004px 입니다.
 */
const THIN_DAB_RADIUS = 0.35;

function drawThinDab(canvas: Canvas, paint: Paint, x: number, y: number, radius: number, nib: SkiaDocumentInk["nib"]): void {
  if (!nib) {
    canvas.drawOval([x - radius, y - radius, x + radius, y + radius], paint);
    return;
  }
  const minor = radius * nib.aspect;
  canvas.save();
  canvas.translate(x, y);
  canvas.rotate((nib.angleRad * 180) / Math.PI, 0, 0);
  canvas.drawOval([-radius, -minor, radius, minor], paint);
  canvas.restore();
}

function drawInk(ck: CanvasKit, canvas: Canvas, ink: SkiaDocumentInk): void {
  const paint = new ck.Paint();
  const builder = new ck.PathBuilder();
  const footprint = new ck.PathBuilder();
  try {
    paint.setAntiAlias(true);
    paint.setColorComponents(ink.color.r, ink.color.g, ink.color.b, ink.color.a * ink.opacity);
    paint.setBlendMode(ink.erase ? ck.BlendMode.DstOut : ck.BlendMode.SrcOver);
    footprint.addOval([-1, -(ink.nib?.aspect ?? 1), 1, ink.nib?.aspect ?? 1]);
    const unit = footprint.detach();
    try {
      const angle = ink.nib?.angleRad ?? 0;
      const c = Math.cos(angle); const s = Math.sin(angle);
      for (let i = 0; i < ink.dabs.length; i += 3) {
        const x = ink.dabs[i]!; const y = ink.dabs[i + 1]!; const radius = ink.dabs[i + 2]!;
        if (radius === 0) continue;
        if (!ink.union && radius < THIN_DAB_RADIUS) {
          drawThinDab(canvas, paint, x, y, radius, ink.nib);
          continue;
        }
        builder.addPath(unit, [radius * c, -radius * s, x, radius * s, radius * c, y, 0, 0, 1]);
        if (!ink.union) {
          const path = builder.detach();
          try { canvas.drawPath(path, paint); } finally { path.delete(); }
        }
      }
      if (ink.union && !builder.isEmpty()) {
        const path = builder.detach();
        try { canvas.drawPath(path, paint); } finally { path.delete(); }
      }
    } finally { unit.delete(); }
  } finally { footprint.delete(); builder.delete(); paint.delete(); }
}

/** 항목을 빈 장에 차례로 합친 뒤 한 장으로 얹는다. */
function drawFolder(ck: CanvasKit, canvas: Canvas, folder: SkiaDocumentFolder, pictureOf: (item: SkiaDocumentItem) => SkPicture): void {
  const paint = new ck.Paint();
  try {
    paint.setAlphaf(folder.opacity);
    paint.setBlendMode(resolveSkiaDocumentBlendMode(ck, folder.blendMode));
    canvas.saveLayer(paint);
    try { for (const item of folder.items) canvas.drawPicture(pictureOf(item)); } finally { canvas.restore(); }
  } finally { paint.delete(); }
}

function validateFrame(frame: SkiaDocumentFrame): void {
  const all = everySkiaDocumentItem(frame.items);
  const dimensions = [frame.width, frame.height, frame.documentWidth, frame.documentHeight, frame.dpr];
  if (dimensions.some((value) => !Number.isFinite(value) || value <= 0)
    || frame.width * frame.dpr > SKIA_DOCUMENT_MAX_BACKING_DIMENSION || frame.height * frame.dpr > SKIA_DOCUMENT_MAX_BACKING_DIMENSION
    || Math.ceil(frame.width * frame.dpr) * Math.ceil(frame.height * frame.dpr) > SKIA_DOCUMENT_MAX_BACKING_PIXELS
    || all.length > 50_000 || Object.values(frame.camera).some((value) => !Number.isFinite(value))
    || frame.camera.scaleX === 0 || frame.camera.scaleY === 0) throw new Error("Invalid or over-budget GPU document frame");
  const ids = new Set<string>();
  for (const item of all) {
    if (!item.id || ids.has(item.id) || !item.revision
      || [item.nodes, item.ink, item.text, item.image, item.panel, item.folder].filter(Boolean).length !== 1) throw new Error("Invalid GPU document item");
    ids.add(item.id);
    if (item.folder && (!(item.folder.opacity >= 0 && item.folder.opacity <= 1) || !SKIA_DOCUMENT_BLEND_MODES.has(item.folder.blendMode))) {
      throw new Error("Invalid GPU document folder");
    }
    if (item.clip && !isValidStudioFrameClip(item.clip)) throw new Error("Invalid GPU panel clip");
    if (item.panel) {
      const panel = item.panel;
      if ([panel.x, panel.y, panel.width, panel.height, panel.strokeWidth, panel.radius].some((value) => !Number.isFinite(value))
        || panel.width <= 0 || panel.height <= 0 || panel.strokeWidth < 0 || panel.radius < 0
        || [panel.fill, panel.stroke].some((color) => Object.values(color).some((value) => !Number.isFinite(value) || value < 0 || value > 1))
        || (panel.points && (panel.points.length < 6 || panel.points.length % 2 || panel.points.length > 8192 || !panel.points.every(Number.isFinite)))
        || (panel.shadow && Object.values(panel.shadow).some((value) => !Number.isFinite(value)))) {
        throw new Error("Invalid GPU panel geometry");
      }
    }
    if (item.text && (
      !item.text.text
      || item.text.text.length > 200_000
      || !item.text.font.key
      || !item.text.font.family
      || item.text.font.key.length > 512
      || item.text.font.family.length > 256
      || [
        item.text.x,
        item.text.y,
        item.text.width,
        item.text.fontSize,
        item.text.rotation,
        item.text.opacity,
        item.text.letterSpacing,
        item.text.lineHeight,
      ].some((value) => !Number.isFinite(value))
      || item.text.width <= 0
      || item.text.fontSize <= 0
      || item.text.opacity < 0
      || item.text.opacity > 1
      || item.text.lineHeight <= 0
      || ![400, 700].includes(item.text.weight)
      || !["left", "center", "right"].includes(item.text.align)
      || Object.values(item.text.color).some(
        (value) => !Number.isFinite(value) || value < 0 || value > 1,
      )
    )) {
      throw new Error("Invalid GPU text contract");
    }
    if (item.image && (
      !item.image.src
      || [
        item.image.x,
        item.image.y,
        item.image.width,
        item.image.height,
        item.image.rotation,
        item.image.opacity,
        item.image.skewX,
        item.image.skewY,
        item.image.cornerRadius,
      ].some((value) => !Number.isFinite(value))
      || item.image.width <= 0
      || item.image.height <= 0
      || item.image.opacity < 0
      || item.image.opacity > 1
      || item.image.cornerRadius < 0
      || (item.image.rasterBounds && (
        [
          item.image.rasterBounds.x,
          item.image.rasterBounds.y,
          item.image.rasterBounds.width,
          item.image.rasterBounds.height,
        ].some((value) => !Number.isFinite(value))
        || item.image.rasterBounds.width <= 0
        || item.image.rasterBounds.height <= 0
      ))
      || !SKIA_DOCUMENT_BLEND_MODES.has(item.image.blendMode)
      || (item.image.shadow && (
        [
          item.image.shadow.blur,
          item.image.shadow.offsetX,
          item.image.shadow.offsetY,
          item.image.shadow.opacity,
        ].some((value) => !Number.isFinite(value))
        || item.image.shadow.blur < 0
        || item.image.shadow.opacity < 0
        || item.image.shadow.opacity > 1
        || Object.values(item.image.shadow.color).some(
          (value) => !Number.isFinite(value) || value < 0 || value > 1,
        )
      ))
    )) {
      throw new Error("Invalid GPU image contract");
    }
    if (item.ink && (item.ink.dabs.length % 3 || item.ink.dabs.length > 300_000
      || !Number.isFinite(item.ink.opacity) || item.ink.opacity < 0 || item.ink.opacity > 1
      || Object.values(item.ink.color).some((value) => !Number.isFinite(value) || value < 0 || value > 1)
      || (item.ink.nib && (!(item.ink.nib.aspect > 0) || !Number.isFinite(item.ink.nib.aspect) || !Number.isFinite(item.ink.nib.angleRad))))) {
      throw new Error("Invalid GPU ink contract");
    }
  }
}

/** One direct GPU surface, immutable picture cache and a bounded latest-frame queue. */
export function createSkiaDocumentRenderer(canvas: HTMLCanvasElement,
  options: SkiaDocumentRendererOptions = {}): SkiaDocumentRenderer {
  const budget = options.maxPictureBytes ?? 128 * 1024 * 1024;
  if (!Number.isSafeInteger(budget) || budget <= 0) throw new Error("Invalid picture memory budget");
  const cache = new Map<string, { revision: object; picture: SkPicture; bytes: number }>();
  const imageCache = createSkiaDocumentImageCache(options.loadImageBitmap);
  let fontCache: ReturnType<typeof createSkiaDocumentFontCache> | null = null;
  let ck: CanvasKit | null = null; let gl: WebGLContextHandle | null = null;
  let context: GrDirectContext | null = null; let surface: Surface | null = null;
  let surfaceWidth = 0; let surfaceHeight = 0;
  let documentShape = "";
  type PictureBatch = { items: readonly SkiaDocumentItem[]; picture: SkPicture; bytes: number };
  let frameBatches: PictureBatch[] = [];
  let previousItems: readonly SkiaDocumentItem[] = [];
  let itemPictureBytes = 0;
  let compositePictureBytes = 0;
  let presentedItems: readonly SkiaDocumentItem[] = [];
  let presentedLayout: string | null = null;
  let presentedRevision: object | null = null;
  type SnapshotKey = { readonly id: string; readonly token: number | string };
  const itemTokens = new WeakMap<object, number>(); let nextToken = 0;
  const keysFor = (items: readonly SkiaDocumentItem[]): SnapshotKey[] => everySkiaDocumentItem(items).map((item) => {
    // 폴더는 되돌릴 때마다 새로 묶이므로, 안의 항목과 설정이 같으면 같은 폴더로 본다.
    if (item.folder) return { id: item.id, token: `${item.folder.blendMode}:${item.folder.opacity}:${item.folder.items.length}` };
    let token = itemTokens.get(item.revision);
    if (token === undefined) { token = ++nextToken; itemTokens.set(item.revision, token); }
    return { id: item.id, token };
  });
  const snapshotMatches = (keys: readonly SnapshotKey[], items: readonly SkiaDocumentItem[]) => {
    const wanted = keysFor(items);
    return keys.length === wanted.length && keys.every((key, index) => key.id === wanted[index]!.id && key.token === wanted[index]!.token);
  };
  // Snapshot descriptors must not retain previous raw point arrays or compiled dab buffers.
  const snapshots: Array<{ layout: string; keys: readonly SnapshotKey[]; image: Image; bytes: number }> = [];
  const startsWithItems = (items: readonly SkiaDocumentItem[], prefix: readonly SkiaDocumentItem[]) =>
    items.length >= prefix.length && prefix.every((item, index) =>
      item.id === items[index]?.id && item.revision === items[index]?.revision);
  const sameItems = (a: readonly SkiaDocumentItem[], b: readonly SkiaDocumentItem[]) =>
    a.length === b.length && startsWithItems(a, b);
  const clearSnapshots = () => { for (const snapshot of snapshots) safeDelete(snapshot.image); snapshots.length = 0; };
  let disposed = false; let failure: string | null = null; let running = false;
  type Pending = { frame: SkiaDocumentFrame; resolve: (receipt: SkiaDocumentReceipt) => void };
  let pending: Pending | null = null;
  let activePreparation: AbortController | null = null;
  const safeDelete = (value: { delete(): void } | null) => { try { value?.delete(); } catch { /* lost context */ } };
  const clearPictures = () => {
    for (const batch of frameBatches) safeDelete(batch.picture);
    frameBatches = [];
    for (const entry of cache.values()) safeDelete(entry.picture);
    cache.clear(); previousItems = []; itemPictureBytes = 0; compositePictureBytes = 0;
  };
  // Failure is terminal: release resources even while recovery UI stays mounted.
  // Subsequent dispose and device-loss callbacks are intentionally idempotent.
  const releaseGpuResources = () => {
    clearSnapshots(); clearPictures(); fontCache?.dispose(); fontCache = null;
    imageCache.dispose(); presentedItems = []; presentedLayout = null; presentedRevision = null;
    safeDelete(surface); surface = null; surfaceWidth = 0; surfaceHeight = 0;
    try { context?.releaseResourcesAndAbandonContext(); } catch { /* lost context */ }
    safeDelete(context); context = null;
    if (ck && gl !== null && gl > 0) { try { ck.deleteContext(gl); } catch { /* lost context */ } }
    gl = null;
  };
  const lost = (event: Event) => {
    event.preventDefault();
    if (disposed || failure) return;
    failure = "CanvasKit GPU context lost; explicit renderer recovery is required";
    activePreparation?.abort();
    canvas.style.visibility = "hidden";
    try { options.onContextLost?.(); } catch { /* Observer errors never defeat device-loss fencing. */ }
    // Let any active native draw stack unwind before releasing its handles.
    queueMicrotask(releaseGpuResources);
  };
  canvas.addEventListener("webglcontextlost", lost);

  function configure(frame: SkiaDocumentFrame): void {
    if (!ck) throw new Error("CanvasKit is not ready");
    const width = Math.ceil(frame.width * frame.dpr); const height = Math.ceil(frame.height * frame.dpr);
    if (surface && canvas.width === width && canvas.height === height && surfaceWidth === width && surfaceHeight === height) return;
    clearSnapshots();
    safeDelete(surface); surface = null;
    canvas.width = width; canvas.height = height;
    if (gl === null) {
      gl = ck.GetWebGLContext(canvas, { majorVersion: 2, alpha: 1, antialias: 0, depth: 0, stencil: 8, premultipliedAlpha: 1, preserveDrawingBuffer: 1 });
      if (!(gl > 0)) throw new Error("WebGL2 is required; software fallback is disabled");
      context = ck.MakeWebGLContext(gl);
      if (!context) throw new Error("CanvasKit GPU context creation failed");
      context.setResourceCacheLimitBytes(64 * 1024 * 1024);
    }
    surface = ck.MakeOnScreenGLSurface(context!, width, height, ck.ColorSpace.SRGB);
    if (!surface) throw new Error("CanvasKit GPU surface creation failed");
    surfaceWidth = width; surfaceHeight = height;
  }
  function compile(frame: SkiaDocumentFrame): { items: number; batches: number } {
    const shape = `${frame.documentWidth}:${frame.documentHeight}`;
    if (documentShape !== shape) { clearPictures(); documentShape = shape; }
    const prefixMatches = startsWithItems(frame.items, previousItems);
    if (prefixMatches && frame.items.length === previousItems.length) return { items: 0, batches: 0 };
    // 기존 획이 그대로인 경우 완료된 배치는 보존하고 새 획과 끝의 미완성 배치만 준비한다.
    const itemStart = prefixMatches ? previousItems.length : 0;
    const batchStart = Math.floor(itemStart / SKIA_DOCUMENT_PICTURE_BATCH_SIZE);
    const next = new Map<string, { revision: object; picture: SkPicture; bytes: number }>();
    const allocated: SkPicture[] = [];
    let compiled = 0;
    let itemBytes = prefixMatches ? itemPictureBytes : 0;
    const bounds = [0, 0, frame.documentWidth, frame.documentHeight];
    const pictureOf = (item: SkiaDocumentItem) => {
      const entry = next.get(item.id) ?? cache.get(item.id);
      if (!entry) throw new Error("GPU document picture is missing");
      return entry.picture;
    };
    const compileItem = (item: SkiaDocumentItem) => {
      // 폴더가 그대로여도 안의 항목을 함께 적어 둔다. 적지 않으면 아래에서 쓰지 않는 그림으로 지운다.
      item.folder?.items.forEach(compileItem);
      let entry = cache.get(item.id);
      if (!entry || entry.revision !== item.revision) {
        const recorder = new ck!.PictureRecorder();
        try {
          const target = recorder.beginRecording(bounds, true);
          const renderItem = () => {
            if (item.ink) {
              for (let i = 0; i < item.ink.dabs.length; i++) {
                if (!Number.isFinite(item.ink.dabs[i]) || (i % 3 === 2 && item.ink.dabs[i]! < 0)) {
                  throw new Error("Invalid GPU dab geometry");
                }
              }
              drawInk(ck!, target, item.ink);
            } else if (item.text) {
              if (!fontCache) throw new Error("GPU text font cache is not ready");
              fontCache.draw(target, item.text);
            } else if (item.image) {
              imageCache.draw(ck!, target, item.image);
            } else if (item.panel) {
              drawSkiaDocumentPanel(ck!, target, item.panel);
            } else if (item.folder) {
              drawFolder(ck!, target, item.folder, pictureOf);
            } else {
              renderSceneNodesToCanvas(ck!, target, item.nodes!, {});
            }
          };
          if (item.clip) {
            target.save();
            try {
              clipSkiaDocumentItem(ck!, target, item.clip);
              renderItem();
            } finally {
              target.restore();
            }
          } else {
            renderItem();
          }
          const picture = recorder.finishRecordingAsPicture(); allocated.push(picture);
          entry = { revision: item.revision, picture, bytes: picture.approximateBytesUsed() }; compiled++;
        } finally { recorder.delete(); }
      }
      itemBytes += entry.bytes;
      if (itemBytes > budget) throw new Error("GPU document picture budget exceeded; original document preserved");
      next.set(item.id, entry);
    };
    try {
      for (let index = itemStart; index < frame.items.length; index++) compileItem(frame.items[index]!);
      // Append changes only its bounded composite batch, not one document-wide picture.
      const batches: PictureBatch[] = frameBatches.slice(0, batchStart);
      let batchBytes = prefixMatches
        ? compositePictureBytes - (frameBatches[batchStart]?.bytes ?? 0)
        : 0;
      let compiledBatches = 0;
      for (let offset = batchStart * SKIA_DOCUMENT_PICTURE_BATCH_SIZE; offset < frame.items.length; offset += SKIA_DOCUMENT_PICTURE_BATCH_SIZE) {
        const items = frame.items.slice(offset, offset + SKIA_DOCUMENT_PICTURE_BATCH_SIZE);
        const previous = frameBatches[batches.length];
        let batch = previous;
        if (!batch || !sameItems(items, batch.items)) {
          const recorder = new ck!.PictureRecorder();
          try {
            const target = recorder.beginRecording(bounds, true);
            for (const item of items) target.drawPicture(pictureOf(item));
            const picture = recorder.finishRecordingAsPicture(); allocated.push(picture);
            batch = { items, picture, bytes: picture.approximateBytesUsed() }; compiledBatches++;
          } finally { recorder.delete(); }
        }
        batchBytes += batch.bytes;
        if (itemBytes + batchBytes > budget) throw new Error("GPU document composite budget exceeded");
        batches.push(batch);
      }
      for (let index = batchStart; index < frameBatches.length; index++) {
        if (batches[index] !== frameBatches[index]) safeDelete(frameBatches[index]!.picture);
      }
      frameBatches = batches;
      if (!prefixMatches) {
        for (const [id, old] of cache) if (next.get(id) !== old) safeDelete(old.picture);
        cache.clear();
      }
      for (const [id, value] of next) cache.set(id, value);
      itemPictureBytes = itemBytes;
      compositePictureBytes = batchBytes;
      previousItems = [...frame.items]; return { items: compiled, batches: compiledBatches };
    } catch (cause) {
      for (const picture of allocated) safeDelete(picture);
      throw cause;
    }
  }
  function draw(frame: SkiaDocumentFrame, preconfiguredBackingInvalid = false): SkiaDocumentReceipt {
    const started = performance.now(); validateFrame(frame);
    const layout = JSON.stringify([frame.width, frame.height, frame.dpr, frame.documentWidth, frame.documentHeight, frame.camera]);
    const backingValid = !preconfiguredBackingInvalid
      && surface !== null && canvas.width === surfaceWidth && canvas.height === surfaceHeight;
    const unchanged = backingValid && presentedLayout === layout && sameItems(presentedItems, frame.items);
    const added = !unchanged && backingValid && presentedLayout === layout ? addedSkiaDocumentItems(frame.items, presentedItems) : null;
    const canRestoreSnapshot = backingValid && surfaceWidth === Math.ceil(frame.width * frame.dpr)
      && surfaceHeight === Math.ceil(frame.height * frame.dpr);
    const restoreIndex = canRestoreSnapshot ? snapshots.findIndex((snapshot) => snapshot.layout === layout && snapshotMatches(snapshot.keys, frame.items)) : -1;
    const restore = restoreIndex < 0 ? undefined : snapshots.splice(restoreIndex, 1)[0];
    try {
    const snapshotBytes = canvas.width * canvas.height * 4;
    if (!unchanged && backingValid && surface && presentedLayout && snapshotBytes <= 16 * 1024 * 1024) {
      const image = surface.makeImageSnapshot();
      snapshots.push({ layout: presentedLayout, keys: keysFor(presentedItems), image, bytes: snapshotBytes });
      while (snapshots.length > 3 || snapshots.reduce((sum, item) => sum + item.bytes, 0) > 32 * 1024 * 1024) {
        const expired = snapshots.shift()!; safeDelete(expired.image);
      }
    }
    configure(frame);
    const compiled = unchanged ? { items: 0, batches: 0 } : compile(frame);
    let paintedItems = 0;
    let presentation: "cached" | "append" | "restored" | "full" = "cached";
    const target = surface!.getCanvas();
    if (!unchanged) {
      if (restore) {
        target.clear(ck!.TRANSPARENT); target.drawImage(restore.image, 0, 0);
        presentation = "restored";
      } else {
        if (!added) target.clear(ck!.TRANSPARENT);
        presentation = added ? "append" : "full";
        target.save();
        try {
          target.scale(frame.dpr, frame.dpr); target.translate(frame.camera.offsetX, frame.camera.offsetY);
          target.rotate(frame.camera.rotation, 0, 0); target.scale(frame.camera.scaleX, frame.camera.scaleY);
          target.clipRect([0, 0, frame.documentWidth, frame.documentHeight], ck!.ClipOp.Intersect, false);
          if (added) for (const item of added) target.drawPicture(cache.get(item.id)!.picture);
          else for (const batch of frameBatches) target.drawPicture(batch.picture);
          paintedItems = everySkiaDocumentItem(added ?? frame.items).filter((item) => !item.folder).length;
        } finally { target.restore(); }
      }
      surface!.flush();
      if (failure) throw new Error(failure);
      presentedItems = [...frame.items]; presentedLayout = layout;
    }
    presentedRevision = frame.revision;
    const gpuBytes = context!.getResourceCacheUsageBytes();
    return { status: "presented", revision: frame.revision, stats: {
      compiledItems: compiled.items, compiledBatches: compiled.batches, cachedBatches: frameBatches.length,
      cachedItems: cache.size, paintedItems, presentation,
      pictureBytes: itemPictureBytes + compositePictureBytes,
      retainedSnapshotBytes: snapshots.reduce((sum, item) => sum + item.bytes, 0),
      gpuCacheBytes: Number.isFinite(gpuBytes) ? gpuBytes : null,
      imageTextureBytes: imageCache.bytes, cachedImages: imageCache.size,
      fontBytes: fontCache?.bytes ?? 0, cachedFonts: fontCache?.size ?? 0,
      frameMs: performance.now() - started, interactiveReadbacks: 0,
    } };
    } finally { if (restore) safeDelete(restore.image); }
  }
  async function drain(): Promise<void> {
    if (running) return;
    running = true;
    try {
      if (!ck) ck = await (options.loadCanvasKit ?? loadCanvasKit)();
      while (pending) {
        const work = pending; pending = null;
        if (disposed) { work.resolve({ status: "disposed", revision: work.frame.revision }); continue; }
        const preparation = new AbortController();
        activePreparation = preparation;
        try {
          if (failure) throw new Error(failure);
          validateFrame(work.frame);
          const items = everySkiaDocumentItem(work.frame.items);
          const hasText = items.some((item) => item.text);
          if (hasText) {
            if (!options.loadFontData) {
              throw new SkiaDocumentFontAdmissionError(
                "GPU text font loader is unavailable; compatibility renderer retained",
              );
            }
            fontCache ??= createSkiaDocumentFontCache(ck!, options.loadFontData);
            await fontCache.prepare(items, preparation.signal);
          }
          // WASM과 글꼴 준비 사이에 새 획이 시작될 수 있어 실제 첫 WebGL 생성 직전에 확인한다.
          const idle = options.initialContextIdle;
          if (gl === null && !preparation.signal.aborted && idle?.isPenDown()) {
            await waitForInitialContextIdle(idle, preparation.signal);
          }
          if (failure) throw new Error(failure);
          preparation.signal.throwIfAborted();
          let preconfiguredBackingInvalid = false;
          if (items.some((item) => item.image)) {
            const width = Math.ceil(work.frame.width * work.frame.dpr);
            const height = Math.ceil(work.frame.height * work.frame.dpr);
            preconfiguredBackingInvalid = surface !== null
              && (canvas.width !== width || canvas.height !== height || surfaceWidth !== width || surfaceHeight !== height);
            configure(work.frame);
            await imageCache.prepare(items, surface!, preparation.signal);
          }
          if (disposed) { work.resolve({ status: "disposed", revision: work.frame.revision }); continue; }
          if (preparation.signal.aborted || pending) {
            work.resolve({ status: "superseded", revision: work.frame.revision });
            continue;
          }
          const result = draw(work.frame, preconfiguredBackingInvalid);
          fontCache?.retain(items);
          imageCache.retain(items);
          work.resolve(result);
        } catch (cause) {
          if (disposed) {
            work.resolve({ status: "disposed", revision: work.frame.revision });
            continue;
          }
          if (preparation.signal.aborted && pending && !failure) {
            work.resolve({ status: "superseded", revision: work.frame.revision });
            continue;
          }
          if (cause instanceof SkiaDocumentImageAdmissionError
            || cause instanceof SkiaDocumentFontAdmissionError) {
            fontCache?.retain(presentedItems);
            imageCache.retain(presentedItems);
            work.resolve({
              status: "unsupported",
              revision: work.frame.revision,
              reason: cause.message,
            });
            continue;
          }
          failure = cause instanceof Error ? cause.message : String(cause);
          canvas.style.visibility = "hidden";
          releaseGpuResources();
          work.resolve({ status: "unavailable", revision: work.frame.revision, reason: failure });
        } finally {
          if (activePreparation === preparation) activePreparation = null;
        }
      }
    } catch (cause) {
      failure = cause instanceof Error ? cause.message : String(cause);
      if (pending) { const work = pending; pending = null; work.resolve({ status: "unavailable", revision: work.frame.revision, reason: failure }); }
    } finally { running = false; }
  }
  return {
    present(frame) {
      if (disposed) return Promise.resolve({ status: "disposed", revision: frame.revision });
      if (failure) return Promise.resolve({ status: "unavailable", revision: frame.revision, reason: failure });
      activePreparation?.abort();
      if (pending) pending.resolve({ status: "superseded", revision: pending.frame.revision });
      return new Promise((resolve) => {
        pending = { frame, resolve };
        void drain();
      });
    },
    snapshotPng(revision) {
      if (disposed || failure || !ck || !surface || presentedRevision !== revision) return null;
      try {
        surface.flush();
        const image = surface.makeImageSnapshot();
        try {
          const encoded = image.encodeToBytes(ck.ImageFormat.PNG, 100);
          return encoded ? Uint8Array.from(encoded) : null;
        } finally {
          safeDelete(image);
        }
      } catch {
        return null;
      }
    },
    dispose() {
      if (disposed) return; disposed = true;
      activePreparation?.abort();
      if (pending) { const work = pending; pending = null; work.resolve({ status: "disposed", revision: work.frame.revision }); }
      canvas.removeEventListener("webglcontextlost", lost);
      releaseGpuResources();
    },
  };
}
