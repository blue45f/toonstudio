import type {
  SkiaDocumentItem,
  SkiaDocumentRenderer,
} from "@toonstudio/studio-engine-skia";

import { resolveStudioPaperGrainVisibleV1 } from "../brush/studio-paper-grain-visibility";
import { studioPageCanvasWidth } from "../canvas/studio-page-canvas-size";
import type { El } from "../studio-element-model";
import { isEffectivelyHidden } from "../layer/layers";
import { composeMasterRenderElements } from "../workspace/master-page";
import type { PageState } from "../project/page-state";
import { parseSupportedCssColorToIR } from "./studio-document-scene-lower";
import { createStudioSkiaDocumentProjector } from "./studio-skia-document-plan";
import {
  prepareStudioSkiaSpecialistDocumentProjection,
  type StudioSkiaSpecialistDocumentProjection,
} from "./studio-skia-specialist-document-projection";

const EXPORT_BACKGROUND_ID = "__toonspectrum_skia_export_background__";

export type StudioSkiaDocumentExportResult =
  | {
      readonly status: "captured";
      readonly canvas: HTMLCanvasElement;
      readonly ownedDocumentIds: readonly string[];
    }
  | {
      readonly status: "unsupported" | "unavailable";
      readonly reason: string;
    };

export interface StudioSkiaDocumentExportInput {
  readonly page: PageState;
  /** 독립 이미지 편집은 native 픽셀 폭을 쓰고, 일반 원고는 페이지에 저장된 대지 너비를 쓴다. */
  readonly documentWidth?: number;
  readonly masterElements?: readonly El[];
  /** 단독 레이어 출력은 실제 프레임 기하를 그리지 않고 클립 문맥으로 제공한다. */
  readonly frameClipElements?: readonly El[];
  /** Document-space pixels; preserves the full document and frame clipping outside the viewport. */
  readonly captureRect?: Readonly<{ x: number; y: number; width: number; height: number }>;
  readonly exportScale: number;
  readonly transparent: boolean;
  readonly frameTheme?: "classic" | "soft" | "vivid";
  readonly signal?: AbortSignal;
}

interface StudioSkiaDocumentExportDependencies {
  readonly createRenderer?: (
    canvas: HTMLCanvasElement,
  ) => Promise<SkiaDocumentRenderer>;
  readonly prepareSpecialistProjection?: typeof prepareStudioSkiaSpecialistDocumentProjection;
  readonly createCanvas?: () => HTMLCanvasElement;
  readonly decodePng?: (
    bytes: Uint8Array,
    width: number,
    height: number,
  ) => Promise<HTMLCanvasElement>;
}

function aborted(signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true;
}

/** 숨긴 것까지 담은 그리는 차례. */
function exportOrder(
  page: PageState,
  masterElements: readonly El[],
): readonly El[] {
  if (page.hideMaster || masterElements.length === 0) return page.elements;
  return [
    ...composeMasterRenderElements({ elements: [...masterElements] }),
    ...page.elements,
  ];
}

function backgroundItem(
  page: PageState,
  occupiedIds: ReadonlySet<string>,
  documentWidth: number,
): SkiaDocumentItem | StudioSkiaDocumentExportResult {
  const fill = parseSupportedCssColorToIR(page.bg);
  if (!fill) {
    return { status: "unsupported", reason: "unsupported-page-background" };
  }
  let id = EXPORT_BACKGROUND_ID;
  while (occupiedIds.has(id)) id = `_${id}`;
  return {
    id,
    revision: Object.freeze({ pageId: page.id, fill, documentWidth }),
    panel: {
      x: 0,
      y: 0,
      width: documentWidth,
      height: page.canvasH,
      fill,
      stroke: { r: 0, g: 0, b: 0, a: 0 },
      strokeWidth: 0,
      radius: 0,
      dashed: false,
    },
  };
}

/** 화면 밖에서 문서를 그리는 렌더러. */
export async function createStudioSkiaDocumentExportRenderer(canvas: HTMLCanvasElement): Promise<SkiaDocumentRenderer> {
  const [engine, fontSource] = await Promise.all([
    import("@toonstudio/studio-engine-skia"),
    import("./studio-skia-document-font-source"),
  ]);
  return engine.createSkiaDocumentRenderer(canvas, {
    loadFontData: fontSource.loadStudioSkiaDocumentFontData,
  });
}

function createCanvas(): HTMLCanvasElement {
  if (typeof document === "undefined") {
    throw new Error("document-export-surface-unavailable");
  }
  return document.createElement("canvas");
}

async function decodePng(
  bytes: Uint8Array,
  width: number,
  height: number,
): Promise<HTMLCanvasElement> {
  if (typeof createImageBitmap !== "function") {
    throw new Error("document-export-png-decoder-unavailable");
  }
  const encoded = new Uint8Array(bytes.byteLength);
  encoded.set(bytes);
  const bitmap = await createImageBitmap(
    new Blob([encoded.buffer], { type: "image/png" }),
    { premultiplyAlpha: "premultiply" },
  );
  try {
    if (bitmap.width !== width || bitmap.height !== height) {
      throw new Error("document-export-snapshot-size-mismatch");
    }
    const output = createCanvas();
    output.width = width;
    output.height = height;
    const context = output.getContext("2d");
    if (!context) throw new Error("document-export-copy-surface-unavailable");
    context.drawImage(bitmap, 0, 0);
    return output;
  } finally {
    bitmap.close();
  }
}

/**
 * Produces a detached, exact-revision Skia raster for export without reading the visible viewport.
 * Unsupported document states return a reason so the existing canonical compatibility export can
 * remain authoritative; no approximate substitution is emitted.
 */
export async function captureStudioSkiaDocumentForExport(
  input: StudioSkiaDocumentExportInput,
  dependencies: StudioSkiaDocumentExportDependencies = {},
): Promise<StudioSkiaDocumentExportResult> {
  const { page, transparent, signal } = input;
  if (aborted(signal)) return { status: "unavailable", reason: "document-export-aborted" };
  if (!Number.isFinite(input.exportScale) || input.exportScale <= 0) {
    return { status: "unsupported", reason: "invalid-export-scale" };
  }
  if (!Number.isFinite(page.canvasH) || page.canvasH <= 0) {
    return { status: "unsupported", reason: "invalid-document-height" };
  }
  if (page.bgGrad?.length && !transparent) {
    return { status: "unsupported", reason: "gradient-page-background" };
  }
  if (resolveStudioPaperGrainVisibleV1(page)) {
    return { status: "unsupported", reason: "paper-grain-background" };
  }
  if (page.animTimeline) {
    return { status: "unsupported", reason: "timeline-projection-required" };
  }
  if (page.colorProof) {
    return { status: "unsupported", reason: "color-proof-projection-required" };
  }

  const documentWidth = input.documentWidth ?? studioPageCanvasWidth(input.page);
  if (!Number.isSafeInteger(documentWidth) || documentWidth < 1 || documentWidth > 8192) {
    return { status: "unsupported", reason: "document-export-backing-budget" };
  }
  const rect = input.captureRect ?? { x: 0, y: 0, width: documentWidth, height: page.canvasH };
  if (input.captureRect && (!Object.values(rect).every(Number.isSafeInteger)
    || rect.x < 0 || rect.y < 0 || rect.width <= 0 || rect.height <= 0
    || rect.x + rect.width > documentWidth || rect.y + rect.height > page.canvasH)) {
    return { status: "unsupported", reason: "invalid-capture-rect" };
  }
  // 고른 크기에 맞춘 배율은 소수라서 720 × (1760 / 720)이 1760.0000000000002가 된다. 내보내기 창에 적은 크기와 같게 반올림한다.
  const width = Math.max(1, Math.round(rect.width * input.exportScale));
  const height = Math.max(1, Math.round(rect.height * input.exportScale));
  if (width > 8192 || height > 8192 || width * height > 16 * 1024 * 1024) {
    return { status: "unsupported", reason: "document-export-backing-budget" };
  }

  const groups = page.groups ?? [];
  const order = exportOrder(page, input.masterElements ?? []);
  const elements = order.filter((element) => !isEffectivelyHidden(element, groups));
  const projector = createStudioSkiaDocumentProjector();
  let projection: StudioSkiaSpecialistDocumentProjection | null = null;
  let renderer: SkiaDocumentRenderer | null = null;
  try {
    projection = await (dependencies.prepareSpecialistProjection
      ?? prepareStudioSkiaSpecialistDocumentProjection)(elements, { signal });
    if (aborted(signal)) return { status: "unavailable", reason: "document-export-aborted" };
    const plan = projector.project(
      elements,
      input.frameTheme ?? "classic",
      projection.sources,
      input.frameClipElements,
      { groups, order },
    );
    if (!plan.supported) {
      return { status: "unsupported", reason: plan.reason ?? "unsupported-document" };
    }

    const items = [...plan.items];
    // 지우개는 원고의 획만 걷어내고, 그림과 폴더의 혼합 모드는 종이에 닿지 않는다. 분리된 종이 레이어를 그리는 뷰포트와 같은 순서로 합성한다.
    const hasEraser = elements.some(element => element.type === "draw" && element.mode === "eraser");
    const compositePaperLast = hasEraser
      || (!transparent && plan.items.some(({ folder, image }) => ((folder ?? image)?.blendMode ?? "source-over") !== "source-over"));
    if (!transparent) {
      const background = backgroundItem(page, new Set(plan.ownedDocumentIds), documentWidth);
      if ("status" in background) return background;
      if (!compositePaperLast) items.unshift(background);
    }
    const revision = Object.freeze({
      pageId: page.id,
      page,
      scale: input.exportScale,
      captureRect: rect,
      transparent,
    });
    const surface = (dependencies.createCanvas ?? createCanvas)();
    renderer = await (dependencies.createRenderer ?? createStudioSkiaDocumentExportRenderer)(surface);
    const receipt = await renderer.present({
      revision,
      items,
      width: rect.width,
      height: rect.height,
      documentWidth,
      documentHeight: page.canvasH,
      dpr: input.exportScale,
      camera: { scaleX: 1, scaleY: 1, rotation: 0, offsetX: -rect.x, offsetY: -rect.y },
    });
    if (receipt.status !== "presented") {
      return {
        status: receipt.status === "unsupported" ? "unsupported" : "unavailable",
        reason: "reason" in receipt ? receipt.reason : `document-export-${receipt.status}`,
      };
    }
    if (receipt.revision !== revision) {
      return { status: "unavailable", reason: "document-export-receipt-mismatch" };
    }
    const bytes = renderer.snapshotPng(revision);
    if (!bytes) {
      return { status: "unavailable", reason: "document-export-snapshot-unavailable" };
    }
    const canvas = await (dependencies.decodePng ?? decodePng)(bytes, width, height);
    if (compositePaperLast) {
      const context = canvas.getContext("2d");
      if (!context) return { status: "unavailable", reason: "document-export-paper-composite-unavailable" };
      context.save();
      try {
        context.globalCompositeOperation = "destination-over";
        const scale = input.exportScale;
        if (rect.x || rect.y) context.translate(-rect.x * scale, -rect.y * scale);
        for (let index = elements.length - 1; index >= 0; index -= 1) {
          const el = elements[index];
          // 컷의 색지는 지운 자리에 비치려고 까는 것이라, 뷰포트에도 지우개가 있을 때만 있다.
          if (!hasEraser || !el || el.type !== "frame" || isEffectivelyHidden(el, groups) || (el.opacity ?? 1) < 0.999) continue;
          context.fillStyle = el.bgColor ?? "#ffffff";
          if (el.points && el.points.length >= 6) {
            context.beginPath();
            context.moveTo((el.x + (el.points[0] ?? 0)) * scale, (el.y + (el.points[1] ?? 0)) * scale);
            for (let p = 2; p + 1 < el.points.length; p += 2) {
              context.lineTo((el.x + (el.points[p] ?? 0)) * scale, (el.y + (el.points[p + 1] ?? 0)) * scale);
            }
            context.closePath();
            context.fill();
          } else {
            context.fillRect(el.x * scale, el.y * scale, el.width * scale, el.height * scale);
          }
        }
        if (!transparent) {
          context.fillStyle = page.bg;
          context.fillRect(0, 0, documentWidth * scale, page.canvasH * scale);
        }
      } finally {
        context.restore();
      }
    }
    canvas.dataset.studioRasterExportBackend = "skia-document";
    return {
      status: "captured",
      canvas,
      ownedDocumentIds: plan.ownedDocumentIds,
    };
  } catch (cause) {
    if (aborted(signal)) return { status: "unavailable", reason: "document-export-aborted" };
    return {
      status: "unavailable",
      reason: cause instanceof Error ? cause.message : "document-export-failed",
    };
  } finally {
    renderer?.dispose();
    projection?.release({ invalidateLiveFrames: true });
    projector.clear();
  }
}
