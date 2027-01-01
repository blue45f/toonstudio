import { planStudioFreeLayerEditCommit } from "../ai/studio-free-image-layer-edit-plan";
import { inspectStudioFreeLayerEditTarget } from "../ai/studio-free-image-layer-edit-target";
import type { StudioImageDataLike } from "../filter/filters";
import type { PageState } from "../project/page-state";
import type { ImageEl } from "../studio-element-model";
import { isPageReviewLocked } from "../studio-page-review";
import {
  applyCornerPinTransform, createIdentityCornerPinQuad, validateCornerPinQuad,
  type CornerPinPoint, type CornerPinQuad,
} from "./studio-corner-pin-transform";
import {
  applyRasterMeshTransform, type RasterMeshLattice, subdivideRasterMeshTriangles,
} from "./studio-raster-mesh-transform";

export type WarpShape =
  | { mode: "mesh"; lattice: RasterMeshLattice }
  | { mode: "corner-pin"; quad: CornerPinQuad };

type Bounds = Pick<ImageEl, "x" | "y" | "width" | "height">;
type Size = Pick<Bounds, "width" | "height">;

export function editableWarpImages(page: PageState): ImageEl[] {
  if (isPageReviewLocked(page.review)) return [];
  return page.elements.filter((el): el is ImageEl => {
    if (el.type !== "image" || el.alphaLocked || el.proceduralSvg || el.opacity === 0) return false;
    // 회전·반전은 별도의 로컬 좌표계를 쓴다. 화면과 반대로 움직이는 편집은 허용하지 않는다.
    if (el.rotation || el.flipped || el.flippedY || el.normalLightingAttachment || el.autoColorLayerPair) return false;
    return !inspectStudioFreeLayerEditTarget(el, {
      mode: "expand", groups: page.groups ?? [], keepBackup: false,
      masterEditMode: false, reviewLocked: false, collaborationLocked: false,
    });
  });
}

export function warpBounds(images: readonly Bounds[]): Bounds {
  const x = Math.min(...images.map((el) => el.x));
  const y = Math.min(...images.map((el) => el.y));
  return {
    x, y,
    width: Math.max(...images.map((el) => el.x + el.width)) - x,
    height: Math.max(...images.map((el) => el.y + el.height)) - y,
  };
}

function mapQuad(quad: CornerPinQuad, map: (point: CornerPinPoint) => CornerPinPoint): CornerPinQuad {
  return {
    topLeft: map(quad.topLeft), topRight: map(quad.topRight),
    bottomLeft: map(quad.bottomLeft), bottomRight: map(quad.bottomRight),
  };
}

export function warpShapeState(shape: WarpShape, size: Size): "unchanged" | "invalid" | "ready" {
  if (shape.mode === "corner-pin") {
    if (!validateCornerPinQuad(shape.quad).valid) return "invalid";
    const identity = createIdentityCornerPinQuad(size.width, size.height);
    const moved = (a: CornerPinPoint, b: CornerPinPoint) => a.x !== b.x || a.y !== b.y;
    return moved(shape.quad.topLeft, identity.topLeft) || moved(shape.quad.topRight, identity.topRight)
      || moved(shape.quad.bottomLeft, identity.bottomLeft) || moved(shape.quad.bottomRight, identity.bottomRight)
      ? "ready" : "unchanged";
  }
  const { lattice } = shape;
  if (!lattice.nodes.some((node) => node.restX !== node.x || node.restY !== node.y)) return "unchanged";
  // 접히거나 뒤집힌 셀에서 먼저 그린 삼각형이 다른 픽셀을 지우는 것을 막는다.
  const folded = subdivideRasterMeshTriangles(lattice).some(({ a, b, c }) =>
    (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x) <= 1e-7);
  return folded ? "invalid" : "ready";
}

export type WarpGeometry = {
  bounds: Bounds;
  grid: Size;
  shape: WarpShape;
};

export class WarpSizeError extends Error {}

/** 원고의 공통 격자를 각 레이어 원본의 픽셀 중심에 맞춘다. 밖으로 밀린 픽셀은 투명 여백을 더해 보존한다. */
export function warpImagePixels(
  source: StudioImageDataLike, layer: Bounds, { bounds, grid, shape }: WarpGeometry, maxPixels: number,
) {
  const { width, height } = source;
  if (width < 2 || height < 2) throw new WarpSizeError();
  const sx = (width - 1) / layer.width;
  const sy = (height - 1) / layer.height;
  const local = ({ x, y }: CornerPinPoint) => ({
    x: (bounds.x - layer.x + x * bounds.width / (grid.width - 1)) * sx,
    y: (bounds.y - layer.y + y * bounds.height / (grid.height - 1)) * sy,
  });
  const points = shape.mode === "mesh" ? shape.lattice.nodes.map(local) : Object.values(shape.quad).map(local);
  const box = warpBounds(points.map((p) => ({ ...p, width: 0, height: 0 })));
  const extra = (extent: number) => Math.max(0, Math.ceil(extent - 1e-6));
  const padding = {
    left: extra(-box.x), top: extra(-box.y),
    right: extra(box.x + box.width - (width - 1)), bottom: extra(box.y + box.height - (height - 1)),
  };
  const outputWidth = width + padding.left + padding.right;
  const outputHeight = height + padding.top + padding.bottom;
  if (!Number.isSafeInteger(outputWidth * outputHeight) || outputWidth * outputHeight > maxPixels) {
    throw new WarpSizeError();
  }
  const destination = (point: CornerPinPoint) => {
    const p = local(point);
    return { x: p.x + padding.left, y: p.y + padding.top };
  };
  const options = { outputWidth, outputHeight };
  const image = shape.mode === "mesh"
    ? applyRasterMeshTransform(source, {
        ...shape.lattice, width, height,
        nodes: shape.lattice.nodes.map((node) => {
          const rest = local({ x: node.restX, y: node.restY });
          return { ...node, restX: rest.x, restY: rest.y, ...destination(node) };
        }),
      }, options)
    : applyCornerPinTransform(source, mapQuad(shape.quad, destination), {
        ...options, sourceQuad: mapQuad(createIdentityCornerPinQuad(grid.width, grid.height), local),
      });
  return { image, padding };
}

export interface WarpedLayer {
  original: ImageEl;
  nextSrc: string;
  natural: Size;
  padding: ReturnType<typeof warpImagePixels>["padding"];
}

/** 계산 중 원고가 바뀌었으면 새 편집을 보존한다. 모든 결과를 준비한 후 호스트가 이력 한 건으로 저장한다. */
export function planLayerWarp(
  pages: readonly PageState[], pageId: string, edits: readonly WarpedLayer[], backupName: string,
): PageState[] | null {
  const page = pages.find((item) => item.id === pageId);
  if (!page || !edits.length) return null;
  const available = new Set(editableWarpImages(page));
  let elements = page.elements;
  for (const { original, nextSrc, natural, padding } of edits) {
    if (!available.delete(original) || !nextSrc.startsWith("data:image/png;base64,") || nextSrc === original.src) return null;
    const expanded = padding.left + padding.top + padding.right + padding.bottom > 0;
    const plan = planStudioFreeLayerEditCommit({
      elements, groups: page.groups ?? [], targetId: original.id, expectedSrc: original.src,
      nextSrc, keepBackup: false, backupName, ...(expanded ? { expand: { natural, padding } } : {}),
    });
    if (!plan.ok) return null;
    elements = plan.elements;
  }
  return pages.map((item) => item === page ? { ...page, elements } : item);
}
