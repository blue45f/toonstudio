/**
 * 다국어 회차 완성본 이미지 합성 렌더러.
 *
 * - 페이지 배경(`bg`/`bgGrad`) → 보이는 `FrameEl` 배경·테두리 SVG → 보이는 `ImageEl` 래스터 →
 *   프레임 배경을 투명화한 비이미지(말풍선·텍스트·프레임 테두리) SVG 오버레이 순으로 합성한다.
 * - `canvas.toBlob`으로 PNG 또는 WebP 바이트를 생성하고, 매직 바이트 시그니처를 검증한다.
 */
import { isStudioFrameClipHidden, studioFrameClip, type StudioFrameGeometry } from "@toonstudio/studio-project-model/frame-clip";

import { containingPanel } from "../export/studio-svg-export-elements";
import { isEffectivelyHidden } from "../layer/layers";
import type { PageState } from "../project/page-state";
import type { ImageEl } from "../studio-element-model";
import type {
  SvgExportEl,
  SvgExportPageInput,
  SvgExportResult,
  SvgExportTheme,
  SvgFrameElLike,
} from "../export/studio-svg-export-types";

export type CompositeImageFormat = "png" | "webp";

const DEFAULT_CANVAS_WIDTH = 720;
const DEFAULT_CANVAS_HEIGHT = 1280;
const MAX_COMPOSITE_SIDE = 16_384;
const MAX_COMPOSITE_PIXELS = 64 * 1024 * 1024;
const PNG_MAGIC_BYTES = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;

export interface LocalizedCompositeImageAsset {
  readonly locale: string;
  readonly pageId: string;
  readonly pageIndex: number;
  readonly format: CompositeImageFormat;
  readonly mimeType: "image/png" | "image/webp";
  readonly width: number;
  readonly height: number;
  readonly bytes: Uint8Array;
}

export interface CompositePageRasterizeRequest {
  readonly locale: string;
  readonly page: PageState;
  readonly pageIndex: number;
  readonly format: CompositeImageFormat;
  readonly mimeType: "image/png" | "image/webp";
  readonly scale: number;
  readonly quality: number;
  readonly webtoonTheme: SvgExportTheme;
  readonly signal?: AbortSignal;
}

export interface CompositePageRasterizeOutput {
  readonly bytes: Uint8Array;
  readonly width: number;
  readonly height: number;
  readonly mimeType: "image/png" | "image/webp";
}

export interface RenderLocalizedEpisodeCompositeImagesInput {
  readonly pagesByLocale: Readonly<Record<string, readonly PageState[]>>;
  readonly locales?: readonly string[];
  readonly format?: CompositeImageFormat;
  readonly scale?: number;
  readonly quality?: number;
  readonly webtoonTheme?: SvgExportTheme;
  readonly signal?: AbortSignal;
  readonly onProgress?: (progress: {
    readonly locale: string;
    readonly pageIndex: number;
    readonly done: number;
    readonly total: number;
  }) => void;
}

export interface RenderLocalizedEpisodeCompositeImagesDeps {
  readonly rasterizePage?: (request: CompositePageRasterizeRequest) => Promise<CompositePageRasterizeOutput>;
  readonly exportSvg?: (input: SvgExportPageInput) => Promise<SvgExportResult> | SvgExportResult;
}

export interface RenderLocalizedEpisodeCompositeImagesResult {
  readonly imagesByLocale: Readonly<Record<string, readonly LocalizedCompositeImageAsset[]>>;
  readonly totalRendered: number;
  readonly format: CompositeImageFormat;
}

/** PNG(89 50 4E 47 0D 0A 1A 0A) 또는 WebP(RIFF....WEBP) 매직 바이트 시그니처를 검사한다. */
export function hasValidCompositeImageMagicBytes(
  bytes: Uint8Array,
  format: CompositeImageFormat,
): boolean {
  if (format === "png") {
    return bytes.length >= PNG_MAGIC_BYTES.length && PNG_MAGIC_BYTES.every((byte, idx) => bytes[idx] === byte);
  }
  return (
    bytes.length >= 12
    && bytes[0] === 0x52
    && bytes[1] === 0x49
    && bytes[2] === 0x46
    && bytes[3] === 0x46
    && bytes[8] === 0x57
    && bytes[9] === 0x45
    && bytes[10] === 0x42
    && bytes[11] === 0x50
  );
}

function loadImageForComposite(src: string, signal?: AbortSignal): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    if (typeof Image === "undefined") {
      reject(new Error("이 환경에서는 이미지를 불러올 수 없어요."));
      return;
    }
    const image = new Image();
    if (!src.startsWith("data:") && !src.startsWith("blob:")) image.crossOrigin = "anonymous";
    const onAbort = () => {
      cleanup();
      reject(signal?.reason ?? new DOMException("Aborted", "AbortError"));
    };
    const cleanup = () => {
      image.onload = null;
      image.onerror = null;
      signal?.removeEventListener("abort", onAbort);
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    image.onload = () => {
      cleanup();
      resolve(image);
    };
    image.onerror = () => {
      cleanup();
      reject(new Error("합성할 이미지 레이어를 불러오지 못했어요."));
    };
    image.src = src;
  });
}

function paintPageBackground(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  page: PageState,
  width: number,
  height: number,
): void {
  if (page.bgGrad && page.bgGrad.length >= 2) {
    const gradient = ctx.createLinearGradient(0, 0, 0, height);
    const lastIndex = page.bgGrad.length - 1;
    page.bgGrad.forEach((color, idx) => {
      gradient.addColorStop(lastIndex > 0 ? idx / lastIndex : 0, color);
    });
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);
    return;
  }
  ctx.fillStyle = page.bg || "#ffffff";
  ctx.fillRect(0, 0, width, height);
}

function applyPanelClipPath(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  panel: StudioFrameGeometry,
): void {
  const clip = studioFrameClip(panel);
  ctx.beginPath();
  if (clip.points && clip.points.length >= 6) {
    ctx.moveTo(clip.points[0]!, clip.points[1]!);
    for (let index = 2; index < clip.points.length; index += 2) {
      ctx.lineTo(clip.points[index]!, clip.points[index + 1]!);
    }
    ctx.closePath();
  } else {
    ctx.rect(clip.x, clip.y, clip.width, clip.height);
  }
  ctx.clip();
}

function paintImageElement(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  el: ImageEl,
  image: HTMLImageElement,
  panel: StudioFrameGeometry | null = null,
): void {
  ctx.save();
  // 문서 좌표계 패널 클립은 요소 translate/rotate/flip 이전에 적용해 SVG clipPathUnits="userSpaceOnUse"와 일치시킨다.
  if (panel) applyPanelClipPath(ctx, panel);
  ctx.globalAlpha = typeof el.opacity === "number" && Number.isFinite(el.opacity) ? el.opacity : 1;
  ctx.translate(el.x, el.y);
  if (el.rotation) ctx.rotate((el.rotation * Math.PI) / 180);
  const flipX = el.flipped === true ? -1 : 1;
  const flipY = el.flippedY === true ? -1 : 1;
  if (flipX !== 1 || flipY !== 1) {
    ctx.translate(flipX === -1 ? el.width : 0, flipY === -1 ? el.height : 0);
    ctx.scale(flipX, flipY);
  }
  ctx.drawImage(image, 0, 0, el.width, el.height);
  ctx.restore();
}

async function encodeCanvasToVerifiedBytes(
  canvas: HTMLCanvasElement,
  format: CompositeImageFormat,
  mimeType: "image/png" | "image/webp",
  quality: number,
): Promise<Uint8Array> {
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (result) => (result ? resolve(result) : reject(new Error(`${mimeType} 인코딩에 실패했어요.`))),
      mimeType,
      quality,
    );
  });
  const bytes = new Uint8Array(await blob.arrayBuffer());
  if (blob.type !== mimeType || !hasValidCompositeImageMagicBytes(bytes, format)) {
    throw new Error(`${mimeType} 형식과 실제 인코딩 바이트 시그니처가 일치하지 않아요.`);
  }
  return bytes;
}

async function drawSvgOverlay(params: {
  readonly ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  readonly exportSvg: NonNullable<RenderLocalizedEpisodeCompositeImagesDeps["exportSvg"]>;
  readonly width: number;
  readonly height: number;
  readonly elements: readonly SvgExportEl[];
  readonly clipPanels: readonly SvgFrameElLike[];
  readonly groups: NonNullable<SvgExportPageInput["groups"]>;
  readonly theme: SvgExportTheme;
  readonly signal?: AbortSignal;
}): Promise<void> {
  params.signal?.throwIfAborted();
  const svgResult = await params.exportSvg({
    width: params.width,
    height: params.height,
    transparentBg: true,
    elements: params.elements,
    clipPanels: params.clipPanels,
    groups: params.groups,
    theme: params.theme,
  });
  params.signal?.throwIfAborted();
  const svgBlob = new Blob([svgResult.svg], { type: "image/svg+xml;charset=utf-8" });
  const svgUrl = URL.createObjectURL(svgBlob);
  try {
    const svgImage = await loadImageForComposite(svgUrl, params.signal);
    params.ctx.drawImage(svgImage, 0, 0, params.width, params.height);
  } finally {
    URL.revokeObjectURL(svgUrl);
  }
}

async function defaultRasterizeCompositePage(
  request: CompositePageRasterizeRequest,
  exportSvgOverride?: RenderLocalizedEpisodeCompositeImagesDeps["exportSvg"],
): Promise<CompositePageRasterizeOutput> {
  request.signal?.throwIfAborted();
  if (typeof document === "undefined" || typeof URL === "undefined" || typeof URL.createObjectURL !== "function") {
    throw new Error("이 환경에서는 다국어 완성본 이미지를 합성할 수 없어요.");
  }

  const baseWidth =
    typeof request.page.canvasW === "number" && Number.isFinite(request.page.canvasW) && request.page.canvasW > 0
      ? Math.round(request.page.canvasW)
      : DEFAULT_CANVAS_WIDTH;
  const baseHeight =
    Number.isFinite(request.page.canvasH) && request.page.canvasH > 0
      ? Math.round(request.page.canvasH)
      : DEFAULT_CANVAS_HEIGHT;
  const pixelWidth = Math.round(baseWidth * request.scale);
  const pixelHeight = Math.round(baseHeight * request.scale);
  if (
    pixelWidth < 1
    || pixelHeight < 1
    || pixelWidth > MAX_COMPOSITE_SIDE
    || pixelHeight > MAX_COMPOSITE_SIDE
    || pixelWidth * pixelHeight > MAX_COMPOSITE_PIXELS
  ) {
    throw new Error("합성 이미지 해상도가 내보내기 안전 상한을 넘었어요.");
  }

  const canvas = document.createElement("canvas");
  canvas.width = pixelWidth;
  canvas.height = pixelHeight;
  try {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("합성용 2D 캔버스 컨텍스트를 만들지 못했어요.");
    ctx.save();
    ctx.scale(request.scale, request.scale);

    const groups = [...(request.page.groups ?? [])];
    const clipPanels = request.page.elements.filter(
      (el): el is Extract<typeof el, { type: "frame" }> => el.type === "frame",
    );
    const visibleFrames = clipPanels.filter((el) => !isEffectivelyHidden(el, groups));
    const visibleImages = request.page.elements.filter(
      (el): el is ImageEl =>
        el.type === "image" && el.adjustmentLayer === undefined && !isEffectivelyHidden(el, groups)
        && !isStudioFrameClipHidden(el, clipPanels),
    );
    const nonImageElements = request.page.elements.filter(
      (el): el is Exclude<typeof el, ImageEl | Extract<typeof el, { type: "adjustment" }>> =>
        el.type !== "image" && el.type !== "adjustment" && !isEffectivelyHidden(el, groups),
    );

    let resolvedExportSvg = exportSvgOverride;
    const ensureExportSvg = async () => {
      if (!resolvedExportSvg) {
        resolvedExportSvg = (await import("../export/studio-svg-export")).exportPageToSvg;
      }
      return resolvedExportSvg;
    };

    // 1. 페이지 배경 칠하기
    paintPageBackground(ctx, request.page, baseWidth, baseHeight);

    // 2. 보이는 프레임 배경·테두리 레이어를 이미지 아래에 먼저 합성
    if (visibleFrames.length > 0) {
      await drawSvgOverlay({
        ctx,
        exportSvg: await ensureExportSvg(),
        width: baseWidth,
        height: baseHeight,
        elements: visibleFrames as unknown as readonly SvgExportEl[],
        clipPanels: clipPanels as unknown as readonly SvgFrameElLike[],
        groups,
        theme: request.webtoonTheme,
        signal: request.signal,
      });
    }

    // 3. 보이는 ImageEl 래스터를 패널 클립 조건(containingPanel, noClip)에 맞춰 그리기
    const clipElements = clipPanels as unknown as readonly SvgExportEl[];
    for (const imgEl of visibleImages) {
      request.signal?.throwIfAborted();
      if (!imgEl.src.trim()) continue;
      const panel = imgEl.noClip
        ? null
        : containingPanel(imgEl as unknown as SvgExportEl, clipElements);
      const loaded = await loadImageForComposite(imgEl.src, request.signal);
      paintImageElement(ctx, imgEl, loaded, panel);
    }

    // 4. 비이미지(말풍선·텍스트·프레임 테두리 등) 레이어를 이미지 위에 합성
    if (nonImageElements.length > 0) {
      const overlayElements = nonImageElements.map((el) => {
        if (el.type !== "frame") return el;
        const { bg: _ignoredBg, ...frameRest } = el;
        return { ...frameRest, bgColor: "transparent" };
      });
      await drawSvgOverlay({
        ctx,
        exportSvg: await ensureExportSvg(),
        width: baseWidth,
        height: baseHeight,
        elements: overlayElements as unknown as readonly SvgExportEl[],
        clipPanels: clipPanels as unknown as readonly SvgFrameElLike[],
        groups,
        theme: request.webtoonTheme,
        signal: request.signal,
      });
    }

    ctx.restore();
    request.signal?.throwIfAborted();
    const bytes = await encodeCanvasToVerifiedBytes(canvas, request.format, request.mimeType, request.quality);
    return { bytes, width: pixelWidth, height: pixelHeight, mimeType: request.mimeType };
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

/** 언어별 페이지 스냅샷(`pagesByLocale`)을 배포 가능한 PNG/WebP 바이트 배열로 일괄 합성한다. */
export async function renderLocalizedEpisodeCompositeImages(
  input: RenderLocalizedEpisodeCompositeImagesInput,
  deps: RenderLocalizedEpisodeCompositeImagesDeps = {},
): Promise<RenderLocalizedEpisodeCompositeImagesResult> {
  const format: CompositeImageFormat = input.format ?? "png";
  const mimeType: "image/png" | "image/webp" = format === "webp" ? "image/webp" : "image/png";
  const scale = typeof input.scale === "number" && Number.isFinite(input.scale)
    ? Math.max(1, Math.min(4, input.scale))
    : 1;
  const quality = typeof input.quality === "number" && Number.isFinite(input.quality)
    ? Math.max(0.1, Math.min(1, input.quality))
    : 0.94;
  const webtoonTheme: SvgExportTheme = input.webtoonTheme ?? "classic";
  const locales = [...(input.locales ?? Object.keys(input.pagesByLocale))].filter(
    (locale) => (input.pagesByLocale[locale]?.length ?? 0) > 0,
  );
  const total = locales.reduce((sum, locale) => sum + (input.pagesByLocale[locale]?.length ?? 0), 0);

  const imagesByLocale: Record<string, LocalizedCompositeImageAsset[]> = {};
  let done = 0;

  for (const locale of locales) {
    const pages = input.pagesByLocale[locale] ?? [];
    const renderedList: LocalizedCompositeImageAsset[] = [];
    for (let pageIndex = 0; pageIndex < pages.length; pageIndex += 1) {
      input.signal?.throwIfAborted();
      const page = pages[pageIndex]!;
      const request: CompositePageRasterizeRequest = {
        locale,
        page,
        pageIndex,
        format,
        mimeType,
        scale,
        quality,
        webtoonTheme,
        signal: input.signal,
      };
      const out = deps.rasterizePage
        ? await deps.rasterizePage(request)
        : await defaultRasterizeCompositePage(request, deps.exportSvg);
      if (out.mimeType !== mimeType || !hasValidCompositeImageMagicBytes(out.bytes, format)) {
        throw new Error(`${mimeType} 형식과 실제 렌더 바이트 시그니처가 일치하지 않아요.`);
      }
      renderedList.push({
        locale,
        pageId: page.id,
        pageIndex,
        format,
        mimeType: out.mimeType,
        width: out.width,
        height: out.height,
        bytes: out.bytes,
      });
      done += 1;
      input.onProgress?.({ locale, pageIndex, done, total });
    }
    imagesByLocale[locale] = renderedList;
  }

  return { imagesByLocale, totalRendered: done, format };
}
