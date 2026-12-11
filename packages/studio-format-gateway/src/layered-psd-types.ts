/** PSD/PSB의 8비트 RGB 레이어 계약과 크기가 제한된 합성기. */
export type LayeredPsdBlendMode =
  | "normal"
  | "multiply"
  | "screen"
  | "overlay"
  | "soft-light"
  | "hard-light"
  | "darken"
  | "lighten"
  | "color-dodge"
  | "color-burn"
  | "pass-through";

export interface LayeredPsdRasterInput {
  readonly kind: "raster";
  readonly id: string;
  readonly name: string;
  readonly visible: boolean;
  readonly opacity: number;
  readonly blendMode?: LayeredPsdBlendMode;
  readonly x?: number;
  readonly y?: number;
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8Array;
}

export interface LayeredPsdGroupInput {
  readonly kind: "folder";
  readonly id: string;
  readonly name: string;
  readonly visible: boolean;
  readonly opacity: number;
  readonly blendMode?: LayeredPsdBlendMode;
  /** 시각적 위→아래 순서 */
  readonly children: readonly LayeredPsdNodeInput[];
}

export type LayeredPsdNodeInput = LayeredPsdRasterInput | LayeredPsdGroupInput;

export interface LayeredPsdEncodeOptions {
  readonly format?: "psd" | "psb";
  readonly canvasWidth: number;
  readonly canvasHeight: number;
  /** 시각적 위→아래 순서 */
  readonly layers: readonly LayeredPsdNodeInput[];
}

export interface DecodedLayeredPsdLayer {
  readonly id: string;
  readonly name: string;
  readonly parentId: string | null;
  readonly depth: number;
  readonly kind: "raster" | "folder";
  readonly visible: boolean;
  readonly opacity: number;
  readonly blendMode: LayeredPsdBlendMode;
  readonly top: number;
  readonly left: number;
  readonly bottom: number;
  readonly right: number;
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8Array;
}

export interface DecodedLayeredPsdDocument {
  readonly format: "psd" | "psb";
  readonly canvasWidth: number;
  readonly canvasHeight: number;
  /** parentId를 포함하는 위→아래 전위 순회 */
  readonly layers: readonly DecodedLayeredPsdLayer[];
  readonly compositeRgba: Uint8Array;
}

export interface LayeredPsdDecodeAllocation {
  readonly rasterBytes: number;
  readonly compositeBytes: number;
  readonly largestRasterBytes: number;
}

export interface LayeredPsdDecodeOptions {
  /** 레이어 메타데이터를 검증한 뒤 큰 픽셀 버퍼를 만들기 전에 호출한다. */
  readonly beforePixelAllocation?: (allocation: LayeredPsdDecodeAllocation) => void;
}

export const LAYERED_PSD_LIMITS = Object.freeze({
  maxDimension: 16_384,
  maxCanvasPixels: 16_777_216,
  maxRasterPixels: 33_554_432,
  maxBytes: 128 * 1024 * 1024,
  maxNodes: 512,
  maxDepth: 32,
  maxNameCodeUnits: 255,
  maxImageResources: 4096,
  maxCompositePixels: 128 * 1024 * 1024,
});

export const BLEND_TO_FOURCC: Readonly<Record<LayeredPsdBlendMode, string>> =
  Object.freeze({
    normal: "norm",
    multiply: "mul ",
    screen: "scrn",
    overlay: "over",
    "soft-light": "sLit",
    "hard-light": "hLit",
    darken: "dark",
    lighten: "lite",
    "color-dodge": "div ",
    "color-burn": "idiv",
    "pass-through": "pass",
  });

export const FOURCC_TO_BLEND: Readonly<Record<string, LayeredPsdBlendMode>> =
  Object.freeze({
    norm: "normal",
    "mul ": "multiply",
    scrn: "screen",
    over: "overlay",
    sLit: "soft-light",
    hLit: "hard-light",
    dark: "darken",
    lite: "lighten",
    "div ": "color-dodge",
    idiv: "color-burn",
    pass: "pass-through",
  });

export function assertLayeredPsdDimensions(
  width: number,
  height: number,
  canvas = true
): number {
  const minimum = canvas ? 1 : 0;
  if (
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width < minimum ||
    height < minimum ||
    width > LAYERED_PSD_LIMITS.maxDimension ||
    height > LAYERED_PSD_LIMITS.maxDimension
  ) {
    throw new Error("PSD 캔버스·레이어 크기는 지원 한도 안의 정수여야 해요.");
  }
  const pixels = width * height;
  if (
    pixels >
    (canvas
      ? LAYERED_PSD_LIMITS.maxCanvasPixels
      : LAYERED_PSD_LIMITS.maxRasterPixels)
  ) {
    throw new Error("PSD 캔버스·레이어 픽셀 수가 지원 한도를 초과했어요.");
  }
  return pixels;
}

interface Rect {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}
interface Surface {
  readonly rect: Rect;
  readonly rgba: Float64Array;
}

function intersection(a: Rect, b: Rect): Rect | null {
  const rect = {
    left: Math.max(a.left, b.left),
    top: Math.max(a.top, b.top),
    right: Math.min(a.right, b.right),
    bottom: Math.min(a.bottom, b.bottom),
  };
  return rect.left < rect.right && rect.top < rect.bottom ? rect : null;
}

function union(a: Rect | null, b: Rect | null): Rect | null {
  if (!a) return b;
  if (!b) return a;
  return {
    left: Math.min(a.left, b.left),
    top: Math.min(a.top, b.top),
    right: Math.max(a.right, b.right),
    bottom: Math.max(a.bottom, b.bottom),
  };
}

/** 입력 전체를 할당 전에 검사한다. 숨은 레이어도 보존하므로 총 픽셀 한도에 포함한다. */
export function validateLayeredPsdTree(
  canvasWidth: number,
  canvasHeight: number,
  layers: readonly LayeredPsdNodeInput[]
): ReadonlyMap<LayeredPsdNodeInput, Rect | null> {
  assertLayeredPsdDimensions(canvasWidth, canvasHeight);
  if (!Array.isArray(layers))
    throw new Error("PSD 레이어 목록이 올바르지 않아요.");
  const canvas = { left: 0, top: 0, right: canvasWidth, bottom: canvasHeight };
  const bounds = new Map<LayeredPsdNodeInput, Rect | null>();
  const ids = new Set<string>();
  const visiting = new Set<LayeredPsdNodeInput>();
  let nodes = 0;
  let rasterPixels = 0;
  let compositePixels = canvasWidth * canvasHeight;
  const visit = (
    node: LayeredPsdNodeInput,
    depth: number,
    parentVisible: boolean
  ): Rect | null => {
    nodes += 1;
    if (
      !node ||
      nodes > LAYERED_PSD_LIMITS.maxNodes ||
      depth > LAYERED_PSD_LIMITS.maxDepth ||
      visiting.has(node)
    ) {
      throw new Error("PSD 레이어 수·중첩 한도를 넘었거나 순환 폴더가 있어요.");
    }
    if (
      typeof node.id !== "string" ||
      !node.id ||
      ids.has(node.id) ||
      typeof node.name !== "string" ||
      node.name.includes("\0") ||
      node.name.length > LAYERED_PSD_LIMITS.maxNameCodeUnits ||
      typeof node.visible !== "boolean" ||
      !Number.isFinite(node.opacity) ||
      node.opacity < 0 ||
      node.opacity > 1
    ) {
      throw new Error(
        "PSD 레이어 ID·이름·표시 상태·불투명도가 올바르지 않아요."
      );
    }
    const mode =
      node.blendMode ?? (node.kind === "folder" ? "pass-through" : "normal");
    if (
      !Object.hasOwn(BLEND_TO_FOURCC, mode) ||
      (node.kind !== "folder" && mode === "pass-through")
    ) {
      throw new Error("지원하지 않는 PSD 레이어 합성 방식이에요.");
    }
    ids.add(node.id);
    visiting.add(node);
    const visible = parentVisible && node.visible && node.opacity > 0;
    let bound: Rect | null = null;
    if (node.kind === "folder") {
      if (!Array.isArray(node.children))
        throw new Error("PSD 폴더의 자식 목록이 올바르지 않아요.");
      for (const child of node.children)
        bound = union(bound, visit(child, depth + 1, visible));
      if (bound && (mode !== "pass-through" || node.opacity !== 1)) {
        compositePixels +=
          (bound.right - bound.left) * (bound.bottom - bound.top) * 2;
      }
    } else if (node.kind === "raster") {
      const pixels = assertLayeredPsdDimensions(node.width, node.height, false);
      rasterPixels += pixels;
      if (rasterPixels > LAYERED_PSD_LIMITS.maxRasterPixels)
        throw new Error("PSD 전체 래스터 픽셀 수가 지원 한도를 초과했어요.");
      if (
        !(node.rgba instanceof Uint8Array) ||
        node.rgba.byteLength !== pixels * 4
      )
        throw new Error(
          "PSD 레이어 크기와 RGBA 바이트 길이가 일치하지 않아요."
        );
      const left = node.x ?? 0;
      const top = node.y ?? 0;
      if (
        !Number.isSafeInteger(left) ||
        !Number.isSafeInteger(top) ||
        left < -0x8000_0000 ||
        top < -0x8000_0000 ||
        left + node.width > 0x7fff_ffff ||
        top + node.height > 0x7fff_ffff
      ) {
        throw new Error("PSD 레이어 좌표가 32비트 정수 범위를 벗어났어요.");
      }
      if (visible)
        bound = intersection(canvas, {
          left,
          top,
          right: left + node.width,
          bottom: top + node.height,
        });
      if (bound)
        compositePixels +=
          (bound.right - bound.left) * (bound.bottom - bound.top);
    } else {
      throw new Error("지원하지 않는 PSD 레이어 종류예요.");
    }
    visiting.delete(node);
    if (compositePixels > LAYERED_PSD_LIMITS.maxCompositePixels)
      throw new Error("PSD 폴더 합성 픽셀 작업량이 지원 한도를 초과했어요.");
    bounds.set(node, bound);
    return bound;
  };
  for (const node of layers) visit(node, 1, true);
  return bounds;
}

function blendChannel(
  backdrop: number,
  source: number,
  mode: LayeredPsdBlendMode
): number {
  switch (mode) {
    case "multiply":
      return backdrop * source;
    case "screen":
      return backdrop + source - backdrop * source;
    case "overlay":
      return backdrop <= 0.5
        ? 2 * backdrop * source
        : 1 - 2 * (1 - backdrop) * (1 - source);
    case "hard-light":
      return source <= 0.5
        ? 2 * backdrop * source
        : 1 - 2 * (1 - backdrop) * (1 - source);
    case "soft-light": {
      const d =
        backdrop <= 0.25
          ? ((16 * backdrop - 12) * backdrop + 4) * backdrop
          : Math.sqrt(backdrop);
      return source <= 0.5
        ? backdrop - (1 - 2 * source) * backdrop * (1 - backdrop)
        : backdrop + (2 * source - 1) * (d - backdrop);
    }
    case "darken":
      return Math.min(backdrop, source);
    case "lighten":
      return Math.max(backdrop, source);
    case "color-dodge":
      return backdrop === 0
        ? 0
        : source === 1
        ? 1
        : Math.min(1, backdrop / (1 - source));
    case "color-burn":
      return backdrop === 1
        ? 1
        : source === 0
        ? 0
        : 1 - Math.min(1, (1 - backdrop) / source);
    default:
      return source;
  }
}

function overPixel(
  destination: Float64Array,
  di: number,
  source: Uint8Array | Float64Array,
  si: number,
  opacity: number,
  mode: LayeredPsdBlendMode
): void {
  const sa = (source[si + 3]! / 255) * opacity;
  if (sa <= 0) return;
  const da = destination[di + 3]! / 255;
  const alpha = sa + da * (1 - sa);
  for (let c = 0; c < 3; c += 1) {
    const s = source[si + c]! / 255;
    const d = destination[di + c]! / 255;
    const premultiplied =
      sa * ((1 - da) * s + da * blendChannel(d, s, mode)) + (1 - sa) * da * d;
    destination[di + c] = (255 * premultiplied) / alpha;
  }
  destination[di + 3] = alpha * 255;
}

function surfaceIndex(surface: Surface, x: number, y: number): number {
  return (
    ((y - surface.rect.top) * (surface.rect.right - surface.rect.left) +
      x -
      surface.rect.left) *
    4
  );
}

/** 폴더 불투명도는 합성 결과에 한 번 적용하며, 빈 캔버스의 투명도를 보존한다. */
export function compositeLayeredDocumentRgba(
  canvasWidth: number,
  canvasHeight: number,
  layersTopToBottom: readonly LayeredPsdNodeInput[]
): Uint8Array {
  const bounds = validateLayeredPsdTree(
    canvasWidth,
    canvasHeight,
    layersTopToBottom
  );
  const out = new Uint8Array(canvasWidth * canvasHeight * 4);
  const render = (
    nodes: readonly LayeredPsdNodeInput[],
    target: Surface
  ): void => {
    for (let n = nodes.length - 1; n >= 0; n -= 1) {
      const node = nodes[n]!;
      const nodeBound = bounds.get(node);
      const clip = nodeBound ? intersection(nodeBound, target.rect) : null;
      if (!clip) continue;
      const mode =
        node.blendMode ?? (node.kind === "folder" ? "pass-through" : "normal");
      if (
        node.kind === "folder" &&
        mode === "pass-through" &&
        node.opacity === 1
      ) {
        render(node.children, target);
        continue;
      }
      if (node.kind === "folder") {
        const group: Surface = {
          rect: clip,
          rgba: new Float64Array(
            (clip.right - clip.left) * (clip.bottom - clip.top) * 4
          ),
        };
        if (mode === "pass-through") {
          const rowLength = (clip.right - clip.left) * 4;
          for (let y = clip.top; y < clip.bottom; y += 1) {
            const di = surfaceIndex(target, clip.left, y);
            group.rgba.set(
              target.rgba.subarray(di, di + rowLength),
              surfaceIndex(group, clip.left, y)
            );
          }
        }
        render(node.children, group);
        for (let y = clip.top; y < clip.bottom; y += 1) {
          for (let x = clip.left; x < clip.right; x += 1) {
            const di = surfaceIndex(target, x, y);
            const si = surfaceIndex(group, x, y);
            if (mode !== "pass-through")
              overPixel(target.rgba, di, group.rgba, si, node.opacity, mode);
            else {
              const da = target.rgba[di + 3]! / 255;
              const ga = group.rgba[si + 3]! / 255;
              const alpha = da * (1 - node.opacity) + ga * node.opacity;
              for (let c = 0; c < 3; c += 1) {
                const premultiplied =
                  target.rgba[di + c]! * da * (1 - node.opacity) +
                  group.rgba[si + c]! * ga * node.opacity;
                target.rgba[di + c] = alpha === 0 ? 0 : premultiplied / alpha;
              }
              target.rgba[di + 3] = alpha * 255;
            }
          }
        }
      } else {
        for (let y = clip.top; y < clip.bottom; y += 1) {
          for (let x = clip.left; x < clip.right; x += 1) {
            const si =
              ((y - (node.y ?? 0)) * node.width + x - (node.x ?? 0)) * 4;
            overPixel(
              target.rgba,
              surfaceIndex(target, x, y),
              node.rgba,
              si,
              node.opacity,
              mode
            );
          }
        }
      }
    }
  };
  // 중첩 폴더마다 캔버스 전체 버퍼를 만들지 않는다. 32단계여도 임시 표면은 타일 크기다.
  for (let top = 0; top < canvasHeight; top += 64) {
    for (let left = 0; left < canvasWidth; left += 64) {
      const rect = {
        left,
        top,
        right: Math.min(canvasWidth, left + 64),
        bottom: Math.min(canvasHeight, top + 64),
      };
      const width = rect.right - rect.left;
      const tile: Surface = {
        rect,
        rgba: new Float64Array(width * (rect.bottom - rect.top) * 4),
      };
      render(layersTopToBottom, tile);
      for (let y = top; y < rect.bottom; y += 1) {
        const start = (y - top) * width * 4;
        const offset = (y * canvasWidth + left) * 4;
        for (let i = 0; i < width * 4; i += 1)
          out[offset + i] = Math.round(tile.rgba[start + i]!);
      }
    }
  }
  return out;
}
