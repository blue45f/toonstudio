/**
 * CSP 4.0 Multi-Layer / Group Puppet Warp & Rigid MLS Bridge
 *
 * - Supports warping multiple selected image layers or all unlocked visible images in a LayerGroup
 *   using one shared union cage (`SelectionFrame`).
 * - Bridges normalized `PuppetPin` coordinates (`0..1` + optional `locked` / `rotationDeg`) into
 *   `puppet-warp-mls-engine.ts` SIGGRAPH 2006 Rigid MLS mesh deformation.
 */
import {
  buildDeformableGridMesh,
  computeMlsRigidDeformation,
  type PuppetWarpPin as MlsPin,
  type PuppetWarpPresetId,
} from "./puppet-warp-mls-engine";
import { elBounds } from "../workspace/element-geometry";
import type { El, ImageEl } from "../studio-element-model";
import { isEffectivelyHidden, isEffectivelyLocked, type LayerGroup } from "../layer/layers";
import { unionBounds } from "../selection/selection";
import type { SelectionFrame } from "../studio-selection-tools";
import {
  triangleAffineTransform,
  type PuppetPin,
} from "../workspace/puppet-warp";

export type MlsPuppetWarpCtx2DLike = {
  save(): void;
  restore(): void;
  translate?(x: number, y: number): void;
  scale?(x: number, y: number): void;
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  closePath(): void;
  clip(fillRule?: "nonzero" | "evenodd"): void;
  transform(a: number, b: number, c: number, d: number, e: number, f: number): void;
  drawImage:
    & ((image: CanvasImageSource, dx: number, dy: number) => void)
    & ((image: CanvasImageSource, dx: number, dy: number, dw: number, dh: number) => void);
};

export type MlsPuppetCanvasPair<TCanvas extends { readonly width: number; readonly height: number } = { readonly width: number; readonly height: number }> = {
  readonly canvas: TCanvas;
  readonly ctx: MlsPuppetWarpCtx2DLike;
};

export type MlsPuppetCanvasLike = {
  readonly width: number;
  readonly height: number;
  getContext(id: "2d"): MlsPuppetWarpCtx2DLike | null;
};

export type MlsPuppetWarpCanvasFactory<
  R extends MlsPuppetCanvasPair | MlsPuppetCanvasLike = MlsPuppetCanvasPair | MlsPuppetCanvasLike,
> = (width: number, height: number) => R | null;

export type MlsPuppetOutputCanvas<R> = R extends { readonly canvas: infer C } ? C : R;

function resolveMlsCanvasSurface<R extends MlsPuppetCanvasPair | MlsPuppetCanvasLike>(
  created: R | null,
): { canvas: MlsPuppetOutputCanvas<R>; ctx: MlsPuppetWarpCtx2DLike } | null {
  if (!created) return null;
  if ("canvas" in created && "ctx" in created) {
    return {
      canvas: created.canvas as MlsPuppetOutputCanvas<R>,
      ctx: created.ctx,
    };
  }
  const ctx = created.getContext("2d");
  if (!ctx) return null;
  return {
    canvas: created as MlsPuppetOutputCanvas<R>,
    ctx,
  };
}

const MLS_GRID_COLS = 12;
const MLS_GRID_ROWS = 12;

export interface PuppetWarpTargetResolution {
  readonly targets: readonly ImageEl[];
  readonly unionFrame: SelectionFrame;
  readonly isMultiLayer: boolean;
}

export interface PuppetWarpSubRect {
  readonly u0: number;
  readonly v0: number;
  readonly u1: number;
  readonly v1: number;
}

/**
 * Resolves single image, multi-selected images, or group member images for unified Puppet Warp.
 */
export function resolvePuppetWarpTargetElements(input: {
  readonly selected: El | null;
  readonly marqueeIds?: readonly string[];
  readonly elements?: readonly El[];
  readonly groups?: readonly LayerGroup[];
  readonly includeGroupSiblings?: boolean;
}): PuppetWarpTargetResolution | null {
  const { selected, marqueeIds = [], elements = [], groups = [], includeGroupSiblings = true } = input;
  const mutableGroups = [...groups];
  const selectable = (el: El): el is ImageEl =>
    el.type === "image" && !isEffectivelyHidden(el, mutableGroups) && !isEffectivelyLocked(el, mutableGroups);

  let targets: ImageEl[] = [];
  if (marqueeIds.length > 1 && elements.length > 0) {
    const idSet = new Set(marqueeIds);
    targets = elements.filter((el): el is ImageEl => idSet.has(el.id) && selectable(el));
  }
  if (targets.length === 0 && selected && selectable(selected)) {
    if (includeGroupSiblings && selected.groupId && elements.length > 0) {
      const groupSiblings = elements.filter(
        (el): el is ImageEl => el.groupId === selected.groupId && selectable(el),
      );
      targets = groupSiblings.length > 0 ? groupSiblings : [selected];
    } else {
      targets = [selected];
    }
  }
  if (targets.length === 0) return null;

  if (targets.length === 1) {
    const only = targets[0]!;
    return {
      targets,
      isMultiLayer: false,
      unionFrame: {
        x: only.x,
        y: only.y,
        width: only.width,
        height: only.height,
        rotation: only.rotation,
      },
    };
  }

  const box = unionBounds(targets.map((el) => elBounds(el)));
  return {
    targets,
    isMultiLayer: true,
    unionFrame: {
      x: box.x,
      y: box.y,
      width: Math.max(1, box.w),
      height: Math.max(1, box.h),
      rotation: 0,
    },
  };
}

export function computePuppetSubRect(el: ImageEl, unionFrame: SelectionFrame): PuppetWarpSubRect {
  const b = elBounds(el);
  const w = Math.max(1, unionFrame.width);
  const h = Math.max(1, unionFrame.height);
  return {
    u0: (b.x - unionFrame.x) / w,
    v0: (b.y - unionFrame.y) / h,
    u1: (b.x + b.w - unionFrame.x) / w,
    v1: (b.y + b.h - unionFrame.y) / h,
  };
}

function toMlsPins(
  pins: readonly PuppetPin[],
  stageWidth: number,
  stageHeight: number,
  subRect?: PuppetWarpSubRect,
): MlsPin[] {
  const mapNorm = (u: number, v: number) => {
    if (!subRect) return { x: u * stageWidth, y: v * stageHeight };
    const spanU = Math.max(1e-6, subRect.u1 - subRect.u0);
    const spanV = Math.max(1e-6, subRect.v1 - subRect.v0);
    return {
      x: ((u - subRect.u0) / spanU) * stageWidth,
      y: ((v - subRect.v0) / spanV) * stageHeight,
    };
  };
  return pins.map((pin) => {
    const rest = mapNorm(pin.restX, pin.restY);
    const target = pin.locked ? rest : mapNorm(pin.x, pin.y);
    return {
      id: pin.id,
      restX: rest.x,
      restY: rest.y,
      targetX: target.x,
      targetY: target.y,
      rotationDeg: pin.locked ? 0 : (pin.rotationDeg ?? 0),
      locked: Boolean(pin.locked),
      label: pin.id,
    };
  });
}

function resolveGridSubdivisions(width: number, height: number): { cols: number; rows: number } {
  if (width >= height) {
    return { cols: MLS_GRID_COLS, rows: Math.max(8, Math.round((MLS_GRID_COLS * height) / Math.max(1, width))) };
  }
  return { cols: Math.max(8, Math.round((MLS_GRID_ROWS * width) / Math.max(1, height))), rows: MLS_GRID_ROWS };
}

/**
 * Renders one image layer warped by Rigid MLS using normalized pins (supporting lock + rotation + shared multi-layer cage).
 */
export function bakeMlsRigidPuppetWarpToCanvas<R extends MlsPuppetCanvasPair | MlsPuppetCanvasLike>(
  image: CanvasImageSource,
  width: number,
  height: number,
  pins: readonly PuppetPin[],
  createCanvas: MlsPuppetWarpCanvasFactory<R>,
  options: { flipX?: boolean; flipY?: boolean; subRect?: PuppetWarpSubRect } = {},
): MlsPuppetOutputCanvas<R> | null {
  if (!(width > 0) || !(height > 0)) return null;
  const surface = resolveMlsCanvasSurface(createCanvas(width, height));
  if (!surface) return null;
  const { canvas: out, ctx } = surface;

  let drawSource: CanvasImageSource = image;
  const { flipX = false, flipY = false } = options;
  if (flipX || flipY) {
    const flipped = resolveMlsCanvasSurface(createCanvas(width, height));
    if (!flipped) return null;
    const { canvas: flippedCanvas, ctx: fctx } = flipped;
    fctx.save();
    fctx.translate?.(flipX ? width : 0, flipY ? height : 0);
    fctx.scale?.(flipX ? -1 : 1, flipY ? -1 : 1);
    fctx.drawImage(image, 0, 0, width, height);
    fctx.restore();
    drawSource = flippedCanvas as unknown as CanvasImageSource;
  }

  const { cols, rows } = resolveGridSubdivisions(width, height);
  const restMesh = buildDeformableGridMesh(width, height, cols, rows);
  const mlsPins = toMlsPins(pins, width, height, options.subRect);
  const deformedVertices = computeMlsRigidDeformation(restMesh, mlsPins, 2.0);

  for (const tri of restMesh.triangles) {
    const r0 = restMesh.vertices[tri.i0]!;
    const r1 = restMesh.vertices[tri.i1]!;
    const r2 = restMesh.vertices[tri.i2]!;
    const d0 = deformedVertices[tri.i0]!;
    const d1 = deformedVertices[tri.i1]!;
    const d2 = deformedVertices[tri.i2]!;
    const mat = triangleAffineTransform(
      [{ x: r0.x, y: r0.y }, { x: r1.x, y: r1.y }, { x: r2.x, y: r2.y }],
      [{ x: d0.x, y: d0.y }, { x: d1.x, y: d1.y }, { x: d2.x, y: d2.y }],
    );
    if (!mat) continue;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(d0.x, d0.y);
    ctx.lineTo(d1.x, d1.y);
    ctx.lineTo(d2.x, d2.y);
    ctx.closePath();
    ctx.clip();
    ctx.transform(mat.a, mat.b, mat.c, mat.d, mat.e, mat.f);
    ctx.drawImage(drawSource, 0, 0, width, height);
    ctx.restore();
  }
  return out;
}

const PRESET_NORMALIZED_RIGS: Record<PuppetWarpPresetId, readonly Omit<PuppetPin, "id">[]> = {
  "head-nod": [
    { restX: 0.5, restY: 0.22, x: 0.52, y: 0.27, rotationDeg: 10, locked: false },
    { restX: 0.35, restY: 0.44, x: 0.35, y: 0.44, rotationDeg: 0, locked: true },
    { restX: 0.65, restY: 0.44, x: 0.65, y: 0.44, rotationDeg: 0, locked: true },
  ],
  "raise-right-arm": [
    { restX: 0.5, restY: 0.28, x: 0.5, y: 0.28, rotationDeg: 0, locked: true },
    { restX: 0.34, restY: 0.42, x: 0.34, y: 0.42, rotationDeg: 0, locked: true },
    { restX: 0.68, restY: 0.42, x: 0.68, y: 0.4, rotationDeg: -8, locked: false },
    { restX: 0.78, restY: 0.66, x: 0.85, y: 0.34, rotationDeg: -24, locked: false },
  ],
  "dynamic-waist-bend": [
    { restX: 0.48, restY: 0.25, x: 0.62, y: 0.28, rotationDeg: 14, locked: false },
    { restX: 0.5, restY: 0.58, x: 0.47, y: 0.58, rotationDeg: 0, locked: true },
    { restX: 0.5, restY: 0.88, x: 0.5, y: 0.88, rotationDeg: 0, locked: true },
  ],
  "wind-blown-hair": [
    { restX: 0.5, restY: 0.24, x: 0.5, y: 0.24, rotationDeg: 0, locked: true },
    { restX: 0.34, restY: 0.34, x: 0.24, y: 0.29, rotationDeg: -12, locked: false },
    { restX: 0.66, restY: 0.36, x: 0.56, y: 0.31, rotationDeg: -10, locked: false },
  ],
};

export function createPresetPuppetPins(
  presetId: PuppetWarpPresetId,
  createId: (index: number) => string = (index) => `preset-${presetId}-${index}`,
): PuppetPin[] {
  return PRESET_NORMALIZED_RIGS[presetId].map((pin, idx) => ({
    id: createId(idx),
    ...pin,
  }));
}
