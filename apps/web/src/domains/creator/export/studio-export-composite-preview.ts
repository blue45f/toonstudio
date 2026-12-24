import { studioClipTree, type StudioClipItemNode, type StudioClipNode } from "@toonstudio/contracts/studio-clip-run";

import { isEffectivelyHidden, type LayerGroup } from "../layer/layers";
import {
  cutStudioSheet,
  fillStudioPaper,
  invertStudioPaper,
  layStudioBlendedSheet,
  mixStudioClipRun,
  studioScreenBlendMode,
  type StudioPagePaper,
} from "../layer/studio-blend-sheet";
import { studioCompositePathOf } from "../layer/studio-clip-base";
import { isStudioEraseFolder } from "../layer/studio-layer-erase-scope";
import {
  drawVignette,
  isDefaultPageGrade,
  normalizePageGrade,
  pageGradeToCssFilter,
  type PageGrade,
} from "../project/page-grade";
import {
  buildThumbNodes,
  flatPointsBounds,
  type ThumbElement,
  type ThumbNode,
} from "../studio-page-thumbs";
import { drawWatermarkOnSlice } from "./studio-export-presets";

import type { WatermarkSettings } from "../publishing/watermark";
import type { ExportFormat } from "./studio-export";

const NORMAL = "source-over";
const INVERT = "invert";

export interface StudioExportPreviewElement extends ThumbElement {
  readonly blendMode?: string;
  readonly clipBelow?: boolean;
}

export interface StudioExportPreviewPageLike {
  readonly id: string;
  readonly elements: readonly StudioExportPreviewElement[];
  readonly bg?: string;
  readonly bgGrad?: string[] | null;
  readonly canvasH?: number;
  readonly grade?: unknown;
  readonly groups?: LayerGroup[];
  readonly hideMaster?: boolean;
}

export interface StudioExportLayerVisibilitySummary {
  readonly visibleElementCount: number;
  readonly hiddenLayerCount: number;
  readonly hiddenGroupMemberCount: number;
  readonly excludedHiddenTotal: number;
  readonly masterHidden: boolean;
  readonly effectiveTransparent: boolean;
}

export function summarizeStudioExportLayerVisibility(
  page: StudioExportPreviewPageLike,
  exportFormat: ExportFormat,
  exportTransparent: boolean,
): StudioExportLayerVisibilitySummary {
  const groups: LayerGroup[] = page.groups ?? [];
  let visibleElementCount = 0;
  let hiddenLayerCount = 0;
  let hiddenGroupMemberCount = 0;

  for (const el of page.elements) {
    if (el.hidden) {
      hiddenLayerCount += 1;
      continue;
    }
    if (isEffectivelyHidden(el, groups)) {
      hiddenGroupMemberCount += 1;
      continue;
    }
    visibleElementCount += 1;
  }

  return {
    visibleElementCount,
    hiddenLayerCount,
    hiddenGroupMemberCount,
    excludedHiddenTotal: hiddenLayerCount + hiddenGroupMemberCount,
    masterHidden: page.hideMaster === true,
    effectiveTransparent: exportTransparent && exportFormat !== "jpg",
  };
}

function applySvgTransformTo2dContext(
  ctx: CanvasRenderingContext2D,
  transform: string | null,
): void {
  if (!transform) return;
  const translateMatch = /translate\(\s*([+-]?\d*\.?\d+)[,\s]+([+-]?\d*\.?\d+)\s*\)/u.exec(transform);
  if (translateMatch) {
    ctx.translate(Number(translateMatch[1]) || 0, Number(translateMatch[2]) || 0);
  }
  const rotateAroundMatch = /rotate\(\s*([+-]?\d*\.?\d+)[,\s]+([+-]?\d*\.?\d+)[,\s]+([+-]?\d*\.?\d+)\s*\)/u.exec(
    transform,
  );
  if (rotateAroundMatch) {
    const deg = Number(rotateAroundMatch[1]) || 0;
    const cx = Number(rotateAroundMatch[2]) || 0;
    const cy = Number(rotateAroundMatch[3]) || 0;
    ctx.translate(cx, cy);
    ctx.rotate((deg * Math.PI) / 180);
    ctx.translate(-cx, -cy);
    return;
  }
  const rotateMatch = /rotate\(\s*([+-]?\d*\.?\d+)\s*\)/u.exec(transform);
  if (rotateMatch) {
    ctx.rotate(((Number(rotateMatch[1]) || 0) * Math.PI) / 180);
  }
}

function drawThumbNodeTo2dContext(
  ctx: CanvasRenderingContext2D,
  node: ThumbNode,
  imageCache: ReadonlyMap<string, HTMLImageElement>,
): void {
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, node.opacity));
  applySvgTransformTo2dContext(ctx, node.transform);

  if (node.kind === "rect") {
    ctx.beginPath();
    if (typeof ctx.roundRect === "function" && node.rx > 0) {
      ctx.roundRect(node.x, node.y, node.w, node.h, node.rx);
    } else {
      ctx.rect(node.x, node.y, node.w, node.h);
    }
    if (node.fill) {
      ctx.save();
      ctx.globalAlpha *= node.fillOpacity;
      ctx.fillStyle = node.fill;
      ctx.fill();
      ctx.restore();
    }
    if (node.stroke && node.strokeWidth > 0) {
      ctx.strokeStyle = node.stroke;
      ctx.lineWidth = node.strokeWidth;
      if (node.dashed) ctx.setLineDash([node.strokeWidth * 2, node.strokeWidth * 2]);
      ctx.stroke();
    }
  } else if (node.kind === "ellipse") {
    ctx.beginPath();
    ctx.ellipse(node.cx, node.cy, node.rx, node.ry, 0, 0, Math.PI * 2);
    if (node.fill) {
      ctx.fillStyle = node.fill;
      ctx.fill();
    }
    if (node.stroke && node.strokeWidth > 0) {
      ctx.strokeStyle = node.stroke;
      ctx.lineWidth = node.strokeWidth;
      ctx.stroke();
    }
  } else if (node.kind === "polygon" || node.kind === "polyline") {
    const pairs = node.points
      .trim()
      .split(/\s+/u)
      .map((pair) => pair.split(",").map(Number));
    if (pairs.length >= 2) {
      ctx.beginPath();
      ctx.moveTo(pairs[0]![0] ?? 0, pairs[0]![1] ?? 0);
      for (let i = 1; i < pairs.length; i += 1) {
        ctx.lineTo(pairs[i]![0] ?? 0, pairs[i]![1] ?? 0);
      }
      if (node.kind === "polygon") ctx.closePath();
      if (node.kind === "polygon" && node.fill) {
        ctx.fillStyle = node.fill;
        ctx.fill();
      }
      if (node.stroke && node.strokeWidth > 0) {
        ctx.strokeStyle = node.stroke;
        ctx.lineWidth = node.strokeWidth;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.stroke();
      }
    }
  } else if (node.kind === "path") {
    if (typeof Path2D === "function" && node.d) {
      const path = new Path2D(node.d);
      if (node.fill) {
        ctx.fillStyle = node.fill;
        ctx.fill(path);
      }
      if (node.stroke && node.strokeWidth > 0) {
        ctx.strokeStyle = node.stroke;
        ctx.lineWidth = node.strokeWidth;
        if (node.dashed) ctx.setLineDash([node.strokeWidth * 2, node.strokeWidth * 2]);
        ctx.stroke(path);
      }
    }
  } else if (node.kind === "image") {
    const img = imageCache.get(node.src);
    if (img && img.complete && img.naturalWidth > 0) {
      if (node.filterCss) ctx.filter = node.filterCss;
      ctx.drawImage(img, node.x, node.y, node.w, node.h);
      ctx.filter = "none";
    }
  } else if (node.kind === "text") {
    ctx.font = `${node.bold ? "700" : "500"} ${node.fontSize}px ${node.font}`;
    ctx.textAlign = node.anchor === "middle" ? "center" : node.anchor === "end" ? "right" : "left";
    ctx.textBaseline = "alphabetic";
    for (let i = 0; i < node.lines.length; i += 1) {
      const line = node.lines[i] ?? "";
      const y = node.y + i * node.lineStep;
      if (node.stroke && node.strokeWidth > 0) {
        ctx.strokeStyle = node.stroke;
        ctx.lineWidth = node.strokeWidth;
        ctx.lineJoin = "round";
        ctx.strokeText(line, node.x, y);
      }
      ctx.fillStyle = node.fill;
      ctx.fillText(line, node.x, y);
    }
  }
  ctx.restore();
}

const isEraser = ({ type, mode }: ThumbElement): boolean => type === "draw" && mode === "eraser";

/** 요소가 칠할 수 있는 네모(그림의 화소). 획은 수백 개일 수 있어 점의 둘레만 잡고, 나머지는 그림 전체로 본다. */
function paintedArea(
  { type, points, strokeWidth = 1 }: ThumbElement, width: number, height: number, scale: { readonly x: number; readonly y: number },
): { readonly x: number; readonly y: number; readonly width: number; readonly height: number } {
  if (type !== "draw" || !points || points.length < 2) return { x: 0, y: 0, width, height };
  const { x, y, w, h } = flatPointsBounds(points);
  const margin = Math.max(1, strokeWidth);
  const [left, top] = [Math.max(0, Math.floor((x - margin) * scale.x)), Math.max(0, Math.floor((y - margin) * scale.y))];
  return {
    x: left,
    y: top,
    width: Math.min(width, Math.ceil((x + w + margin) * scale.x)) - left,
    height: Math.min(height, Math.ceil((y + h + margin) * scale.y)) - top,
  };
}

export interface RenderStudioExportCompositePreviewOptions {
  readonly page: StudioExportPreviewPageLike;
  readonly canvasWidth: number;
  readonly canvasHeight: number;
  readonly exportFormat: ExportFormat;
  readonly exportTransparent: boolean;
  readonly watermark: WatermarkSettings;
  readonly maxPreviewEdge?: number;
  readonly imageCache?: ReadonlyMap<string, HTMLImageElement>;
}

/**
 * 실제 내보내기와 동일한 레이어 가시성·배경·투명도·색보정·워터마크 규칙으로
 * 출력 미리보기 `<canvas>`를 합성한다. 숨김 레이어·숨김 그룹·편집 오버레이는 절대 그리지 않는다.
 */
export function renderStudioExportCompositePreviewToCanvas(
  canvas: HTMLCanvasElement,
  options: RenderStudioExportCompositePreviewOptions,
): StudioExportLayerVisibilitySummary {
  const {
    page,
    canvasWidth,
    canvasHeight,
    exportFormat,
    exportTransparent,
    watermark,
    maxPreviewEdge = 360,
    imageCache = new Map(),
  } = options;
  const summary = summarizeStudioExportLayerVisibility(page, exportFormat, exportTransparent);
  const docW = Math.max(1, Math.round(canvasWidth));
  const docH = Math.max(1, Math.round(page.canvasH || canvasHeight));
  const fitRatio = Math.min(1, maxPreviewEdge / Math.max(docW, docH));
  const outW = Math.max(1, Math.round(docW * fitRatio));
  const outH = Math.max(1, Math.round(docH * fitRatio));
  canvas.width = outW;
  canvas.height = outH;

  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return summary;
  ctx.clearRect(0, 0, outW, outH);

  const grade = normalizePageGrade(
    page.grade && typeof page.grade === "object" ? (page.grade as Partial<PageGrade>) : null,
  );
  const needsGradeBuffer = !isDefaultPageGrade(grade) && typeof document !== "undefined";
  const targetCanvas = needsGradeBuffer ? document.createElement("canvas") : canvas;
  if (needsGradeBuffer) {
    targetCanvas.width = outW;
    targetCanvas.height = outH;
  }
  const targetCtx = (needsGradeBuffer ? targetCanvas.getContext("2d") : ctx) ?? ctx;
  if (needsGradeBuffer) targetCtx.clearRect(0, 0, outW, outH);

  const paper: StudioPagePaper = { width: outW, height: outH, bg: page.bg || "#ffffff", bgGrad: page.bgGrad };
  if (!summary.effectiveTransparent) fillStudioPaper(targetCtx, paper);

  const groups = page.groups ?? [];
  const folders = new Map(groups.map((group) => [group.id, studioCompositePathOf(group)]));
  const visible = page.elements.filter((el) => !isEffectivelyHidden(el, groups));
  const hasEraser = visible.some(isEraser);
  /** 보이는 요소와 그 요소를 담은 폴더에 걸린, 보통이 아닌 모드. */
  const modes = new Set(
    visible
      .flatMap(({ blendMode, groupId = "" }) => [blendMode, ...(folders.get(groupId) ?? []).map((folder) => folder.blendMode)])
      .filter((mode) => mode !== undefined && mode !== NORMAL),
  );
  const scale = { x: outW / docW, y: outH / docH };
  if (!summary.effectiveTransparent && hasEraser) {
    targetCtx.save();
    targetCtx.scale(scale.x, scale.y);
    for (const el of page.elements) {
      if (isEffectivelyHidden(el, groups) || el.type !== "frame" || (el.opacity ?? 1) < 0.999) {
        continue;
      }
      targetCtx.fillStyle = el.bgColor ?? el.fill ?? "#ffffff";
      const frameX = el.x ?? 0;
      const frameY = el.y ?? 0;
      if (Array.isArray(el.points) && el.points.length >= 6) {
        targetCtx.beginPath();
        targetCtx.moveTo(frameX + (el.points[0] ?? 0), frameY + (el.points[1] ?? 0));
        for (let i = 2; i + 1 < el.points.length; i += 2) {
          targetCtx.lineTo(frameX + (el.points[i] ?? 0), frameY + (el.points[i + 1] ?? 0));
        }
        targetCtx.closePath();
        targetCtx.fill();
      } else if (typeof el.width === "number" && typeof el.height === "number") {
        targetCtx.fillRect(frameX, frameY, el.width, el.height);
      }
    }
    targetCtx.restore();
  }
  /** 그림과 크기가 같은 빈 장. 섞을 때 화소를 읽으므로 보여 줄 캔버스처럼 CPU에 둔다. */
  const createSheet = (): CanvasRenderingContext2D | null => {
    if (typeof document === "undefined") return null;
    const sheet = document.createElement("canvas");
    sheet.width = outW;
    sheet.height = outH;
    return sheet.getContext("2d", { willReadFrequently: true });
  };
  // 화면의 종이는 다른 캔버스다. 지우개가 종이를 지우거나 모드가 종이와 섞이지 않도록, 그럴 때는 그림을 따로 그려 종이에 얹는다.
  const contentSheet = hasEraser || modes.size > 0 ? createSheet() : null;
  const contentCtx = contentSheet ?? targetCtx;
  const paperSheet = modes.has(INVERT) ? createSheet() : null;
  const invertedPaper = paperSheet && invertStudioPaper(paperSheet, paper);

  const drawElement = (el: ThumbElement, onto: CanvasRenderingContext2D): void => {
    if (isEraser(el) && contentSheet) {
      const pts = Array.isArray(el.points) ? el.points : [];
      if (pts.length >= 4) {
        onto.save();
        onto.globalCompositeOperation = "destination-out";
        onto.strokeStyle = "#000000";
        onto.lineWidth = Math.max(1, el.strokeWidth ?? 8);
        onto.lineCap = "round";
        onto.lineJoin = "round";
        onto.beginPath();
        onto.moveTo(pts[0] ?? 0, pts[1] ?? 0);
        for (let i = 2; i + 1 < pts.length; i += 2) {
          onto.lineTo(pts[i] ?? 0, pts[i + 1] ?? 0);
        }
        onto.stroke();
        onto.restore();
      }
      return;
    }
    const normalizedEl =
      el.type === "frame" && !el.bgColor && el.fill ? { ...el, bgColor: el.fill } : el;
    const built = buildThumbNodes(
      {
        id: page.id,
        bg: page.bg ?? "#ffffff",
        bgGrad: page.bgGrad ?? null,
        canvasH: docH,
        grade: page.grade,
        elements: [normalizedEl],
        groups,
      },
      { maxNodes: 4, minStroke: 1, maxTextLines: 6, maxLineChars: 48 },
    );
    for (const node of built.nodes) {
      drawThumbNodeTo2dContext(onto, node, imageCache);
    }
  };
  /** `draw`가 페이지 좌표로 그리게 한다. */
  const onPage = (onto: CanvasRenderingContext2D, draw: () => void): void => {
    onto.save();
    onto.scale(scale.x, scale.y);
    draw();
    onto.restore();
  };
  /** 모드가 걸린 요소를 그려 얹는 장. 획이 많을 수 있어, 새로 만들지 않고 요소의 크기에 맞춰 다시 쓴다. 크기를 정하면 그림과 변환이 비워진다. */
  let elementSheet: CanvasRenderingContext2D | null = null;
  const layElement = (el: ThumbElement, onto: CanvasRenderingContext2D, mode: string, underPaper: HTMLCanvasElement | null): void => {
    const sheet = (elementSheet ??= createSheet());
    if (!sheet) {
      drawElement(el, onto);
      return;
    }
    const { x, y, width, height } = paintedArea(el, outW, outH, scale);
    // 종이 밖에만 있는 획이다.
    if (!(width > 0 && height > 0)) return;
    sheet.canvas.width = width;
    sheet.canvas.height = height;
    sheet.translate(-x, -y);
    onPage(sheet, () => drawElement(el, sheet));
    layStudioBlendedSheet(onto, sheet, { mode, invertedPaper: underPaper, x, y });
  };
  const elementOf = ({ index }: StudioClipItemNode): StudioExportPreviewElement => page.elements[index]!;
  const isShown = (node: StudioClipNode): boolean =>
    (node.kind === "item" ? !isEffectivelyHidden(elementOf(node), groups) : node.children.some(isShown));
  const isErasing = (node: StudioClipNode): boolean => node.kind === "item" && isEraser(elementOf(node));
  /** 노드를 얹을 모드. `isSheet`는 폴더나 클리핑 묶음처럼 한 장으로 합쳐 얹는지다. */
  const modeOf = (node: StudioClipNode, isSheet = node.kind === "folder"): string =>
    studioScreenBlendMode((node.kind === "item" ? elementOf(node) : node.folder).blendMode, isSheet, node.kind === "item" ? elementOf(node) : undefined) ?? NORMAL;

  /** 요소나 폴더 하나를 `mode`로 얹는다. 폴더는 빈 장에 먼저 합치므로, 안에서 지운 것은 폴더 밖의 그림에 닿지 않고 종이도 비치지 않는다. */
  const layNode = (node: StudioClipNode, onto: CanvasRenderingContext2D, mode: string, underPaper: HTMLCanvasElement | null): void => {
    if (node.kind === "item") {
      const el = elementOf(node);
      if (mode === NORMAL || isEraser(el)) drawElement(el, onto);
      else layElement(el, onto, mode, underPaper);
      return;
    }
    const { folder, children } = node;
    const sheet = createSheet();
    if (!sheet) {
      drawNodes(children, onto, underPaper);
      return;
    }
    onPage(sheet, () => drawNodes(children, sheet, null, isStudioEraseFolder(folder) && folder.blendMode === INVERT));
    layStudioBlendedSheet(onto, sheet, { mode, opacity: folder.opacity, invertedPaper: underPaper });
  };
  /**
   * 기준에 잇달아 클리핑된 것은 기준과 한 장으로 섞어 기준의 모드로 얹는다. 화면이 묶음을 나누는 규칙(`foldStudioClipRuns`)과 같다.
   *
   * `flips`는 반전 레이어를 지우개로 지워 생긴 폴더의 안이다. 겹친 획이 두 번 뒤집혀 본래 색으로 남도록 모양을 서로 지운다.
   */
  const drawNodes = (nodes: readonly StudioClipNode[], onto: CanvasRenderingContext2D, underPaper: HTMLCanvasElement | null, flips = false): void => {
    const shown = nodes.filter(isShown);
    for (let index = 0; index < shown.length; index += 1) {
      const node = shown[index]!;
      const clipped: StudioClipNode[] = [];
      // 지우개 획은 제 그림이 없어 묶음에 들지도, 기준이 되지도 않는다.
      for (let next = shown[index + 1]; next?.base === node && !isErasing(node) && !isErasing(next); next = shown[index + 1]) {
        clipped.push(next);
        index += 1;
      }
      // 기준과 이어지지 못한 것은 저만의 장에서 자른다. 지우개 획도 화면처럼 제 장만 지우므로, 클리핑하면 아래를 지우지 못한다.
      const cutter = node.base && isShown(node.base) ? node.base : null;
      const isSheet = clipped.length > 0 || cutter !== null;
      const own = modeOf(node, clipped.length > 0 || node.kind === "folder");
      const mode = flips && own === INVERT ? "xor" : own;
      const sheet = isSheet ? createSheet() : null;
      if (!sheet) {
        for (const each of [node, ...clipped]) layNode(each, onto, each === node ? mode : modeOf(each), underPaper);
        continue;
      }
      onPage(sheet, () => {
        layNode(node, sheet, NORMAL, null);
        const shape = cutter && createSheet();
        if (shape) {
          onPage(shape, () => layNode(cutter, shape, NORMAL, null));
          cutStudioSheet(sheet, shape);
        }
        if (clipped.length > 0) mixStudioClipRun(sheet, () => clipped.forEach((each) => layNode(each, sheet, modeOf(each), null)));
      });
      layStudioBlendedSheet(onto, sheet, { mode, invertedPaper: underPaper });
    }
  };
  onPage(contentCtx, () => drawNodes(studioClipTree(page.elements.map(({ clipBelow = false, groupId }) => ({
    clipped: clipBelow, groupId: groupId ?? null, folders: groupId === undefined ? undefined : folders.get(groupId),
  }))).roots, contentCtx, invertedPaper));
  if (contentSheet) targetCtx.drawImage(contentSheet.canvas, 0, 0);

  if (needsGradeBuffer && targetCanvas !== canvas) {
    const cssFilter = pageGradeToCssFilter(grade);
    if (cssFilter) ctx.filter = cssFilter;
    ctx.drawImage(targetCanvas, 0, 0);
    ctx.filter = "none";
    drawVignette(ctx, outW, outH, grade.vignette);
  }
  drawWatermarkOnSlice(canvas, watermark);
  return summary;
}
