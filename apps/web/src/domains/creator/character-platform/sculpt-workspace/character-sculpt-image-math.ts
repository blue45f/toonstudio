/**
 * Character Shaper — pure raster math for the semantic PSD passes.
 *
 * Everything here operates on **straight-alpha RGBA8** (`Uint8ClampedArray`, row-major, top-left
 * origin) — the exact shape `captureStudioVrmRgba` returns and `ag-psd` accepts. No DOM, no WebGL,
 * no randomness: the semantic export is assembled from these functions so the layer separation can
 * be proved on tiny synthetic buffers instead of a GPU.
 *
 * Conventions shared by every function:
 *  - inputs are never mutated; every returned raster has its own output buffer;
 *  - loops are single-pass over the pixels (plus one luma/coverage field for the Sobel);
 *  - `Uint8ClampedArray` assignment does the rounding and the 0–255 clamping, so the bodies stay
 *    free of `Math.min`/`Math.max` ladders.
 */

/** Ink used by the line pass — the warm-ink foreground, not `#000`. */
export const CHARACTER_INK_HEX = "#1b1714";

/** Default Sobel gradient threshold (0–255). Below this a gradient is texture noise, not a line. */
export const CHARACTER_EDGE_THRESHOLD = 40;

/** Default luma below which a flat-pass pixel counts as an MToon outline / ink pixel. */
export const CHARACTER_NEAR_BLACK_THRESHOLD = 48;

export interface CharacterSobelOptions {
  /** Gradient magnitude below which no ink is written. Defaults to `CHARACTER_EDGE_THRESHOLD`. */
  readonly threshold?: number;
  /** `#rrggbb` written into the RGB channels. Defaults to `CHARACTER_INK_HEX`. */
  readonly inkColor?: string;
}

const HEX_COLOR = /^#[0-9a-f]{6}$/iu;

function assertRgba(rgba: Uint8ClampedArray, label: string): void {
  if (!(rgba instanceof Uint8ClampedArray) || rgba.length === 0 || rgba.length % 4 !== 0) {
    throw new TypeError(`${label} RGBA 버퍼가 올바르지 않아요.`);
  }
}

function parseInk(hex: string | undefined): readonly [number, number, number] {
  const value = typeof hex === "string" && HEX_COLOR.test(hex.trim()) ? hex.trim() : CHARACTER_INK_HEX;
  const int = Number.parseInt(value.slice(1), 16);
  return [(int >> 16) & 255, (int >> 8) & 255, int & 255];
}

/**
 * Rec.709-ish luma in 0–255, matching the integer weights the VRM texture analysis already uses
 * (`(54R + 183G + 19B) / 256`) so line extraction and texture recolor agree on "how dark is this".
 */
export function lumaOf(r: number, g: number, b: number): number {
  return Math.round((54 * r + 183 * g + 19 * b) / 256);
}

/**
 * Per-pixel `max(0, a − b)` on the colour channels.
 *
 * The alpha channel is **not** subtracted: `beauty` and `flat` share one silhouette, so a channel
 * subtraction would cancel to zero and produce an empty layer. Instead the result carries the
 * shared coverage (`min` of both alphas) scaled by the largest channel difference — a pixel that
 * did not change between the two passes stays fully transparent instead of painting black, and a
 * pixel that changed a lot has stronger coverage. This is a difference visualization, not an
 * inverse of Multiply/Screen compositing; use `deriveCharacterShadingLayers` for PSD shading.
 */
export function subtractClamped(a: Uint8ClampedArray, b: Uint8ClampedArray): Uint8ClampedArray {
  assertRgba(a, "차분 원본");
  assertRgba(b, "차분 대상");
  if (a.length !== b.length) throw new TypeError("차분할 두 패스의 크기가 달라요.");

  const out = new Uint8ClampedArray(a.length);
  for (let i = 0; i < a.length; i += 4) {
    const dr = a[i] - b[i];
    const dg = a[i + 1] - b[i + 1];
    const db = a[i + 2] - b[i + 2];
    const r = dr > 0 ? dr : 0;
    const g = dg > 0 ? dg : 0;
    const bl = db > 0 ? db : 0;
    const coverage = a[i + 3] < b[i + 3] ? a[i + 3] : b[i + 3];
    let strongest = r;
    if (g > strongest) strongest = g;
    if (bl > strongest) strongest = bl;
    out[i] = r;
    out[i + 1] = g;
    out[i + 2] = bl;
    out[i + 3] = (strongest * coverage) / 255;
  }
  return out;
}

export interface CharacterShadingLayers {
  readonly shadow: Uint8ClampedArray;
  readonly highlight: Uint8ClampedArray;
}

/**
 * Derive Multiply then Screen factors inside the PSD's opaque isolated colour group.
 * For each normalized channel F/B, darkening uses M=B/F and brightening uses S=(B-F)/(1-F).
 * Unchanged/opposite-direction channels are neutral (Multiply white, Screen black), allowing
 * one pixel to darken red while brightening blue. Strict comparisons avoid division by zero
 * at black/white. RGBA8 factor quantization introduces at most one byte of reconstruction error.
 *
 * Changed factors are opaque and unchanged pixels transparent. The parent group applies Beauty
 * alpha once after colour compositing; repeating silhouette alpha here would thicken edges and
 * dilute the factors. The split also handles differing flat/Beauty coverage. This contract uses
 * captured byte/sRGB colour space, not application-specific linear-light blending preferences.
 */
export function deriveCharacterShadingLayers(
  flat: Uint8ClampedArray,
  beauty: Uint8ClampedArray,
): CharacterShadingLayers {
  assertRgba(flat, "밑색");
  assertRgba(beauty, "미리보기");
  if (flat.length !== beauty.length) throw new TypeError("음영을 분리할 두 패스의 크기가 달라요.");

  const shadow = new Uint8ClampedArray(flat.length);
  const highlight = new Uint8ClampedArray(flat.length);
  for (let i = 0; i < flat.length; i += 4) {
    if (beauty[i + 3] === 0) continue;
    let darkened = false;
    let brightened = false;
    for (let channel = 0; channel < 3; channel += 1) {
      const source = flat[i + channel];
      const target = beauty[i + channel];
      shadow[i + channel] = target < source ? 255 * target / source : 255;
      highlight[i + channel] = target > source ? 255 * (target - source) / (255 - source) : 0;
      darkened ||= target < source;
      brightened ||= target > source;
    }
    shadow[i + 3] = darkened ? 255 : 0;
    highlight[i + 3] = brightened ? 255 : 0;
  }
  return { shadow, highlight };
}

/**
 * Alpha-and-luminance Sobel over a straight-alpha pass, written out as ink.
 *
 * Two gradient fields are combined with `max`: the silhouette (alpha) edge, which gives the outer
 * contour even on a flat-lit character, and the alpha-weighted luma edge, which gives the interior
 * lines (collar, hair partings, eye rims). Transparent pixels contribute luma 0, so the two fields
 * agree at the silhouette instead of fighting.
 *
 * Ink is written only where the centre pixel itself is visible: a fully transparent centre carries
 * no surface, so the gradient there would ring the silhouette with a halo instead of drawing a
 * line on it.
 */
export function sobelEdgeAlpha(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  options: CharacterSobelOptions = {},
): Uint8ClampedArray {
  assertRgba(rgba, "에지 추출");
  if (
    !Number.isSafeInteger(width) || width < 1 ||
    !Number.isSafeInteger(height) || height < 1 ||
    rgba.length !== width * height * 4
  ) {
    throw new TypeError("에지 추출 버퍼 크기가 가로·세로와 맞지 않아요.");
  }

  const rawThreshold = options.threshold;
  const threshold = Number.isFinite(rawThreshold) && (rawThreshold as number) > 0
    ? (rawThreshold as number)
    : CHARACTER_EDGE_THRESHOLD;
  const [inkR, inkG, inkB] = parseInk(options.inkColor);

  const pixels = width * height;
  const luma = new Uint8ClampedArray(pixels);
  const cover = new Uint8ClampedArray(pixels);
  for (let p = 0; p < pixels; p += 1) {
    const i = p * 4;
    const alpha = rgba[i + 3];
    cover[p] = alpha;
    luma[p] = (lumaOf(rgba[i], rgba[i + 1], rgba[i + 2]) * alpha) / 255;
  }

  const out = new Uint8ClampedArray(rgba.length);
  const lastX = width - 1;
  const lastY = height - 1;
  for (let y = 0; y < height; y += 1) {
    const yUp = (y > 0 ? y - 1 : 0) * width;
    const yMid = y * width;
    const yDown = (y < lastY ? y + 1 : lastY) * width;
    for (let x = 0; x < width; x += 1) {
      const xLeft = x > 0 ? x - 1 : 0;
      const xRight = x < lastX ? x + 1 : lastX;
      let magnitude = 0;
      for (let field = 0; field < 2; field += 1) {
        const source = field === 0 ? luma : cover;
        const tl = source[yUp + xLeft];
        const tm = source[yUp + x];
        const tr = source[yUp + xRight];
        const ml = source[yMid + xLeft];
        const mr = source[yMid + xRight];
        const bl = source[yDown + xLeft];
        const bm = source[yDown + x];
        const br = source[yDown + xRight];
        const gx = tr + 2 * mr + br - (tl + 2 * ml + bl);
        const gy = bl + 2 * bm + br - (tl + 2 * tm + tr);
        const value = Math.sqrt(gx * gx + gy * gy);
        if (value > magnitude) magnitude = value;
      }
      const i = (yMid + x) * 4;
      out[i] = inkR;
      out[i + 1] = inkG;
      out[i + 2] = inkB;
      out[i + 3] = cover[yMid + x] === 0 || magnitude <= threshold
        ? 0
        : ((magnitude - threshold) * 255) / threshold;
    }
  }
  return out;
}

/** Line ink split into the outer contour and the lines inside the silhouette. */
export interface CharacterLineSplit {
  readonly outer: Uint8ClampedArray;
  readonly inner: Uint8ClampedArray;
}

function assertRaster(rgba: Uint8ClampedArray, width: number, height: number, label: string): void {
  assertRgba(rgba, label);
  if (
    !Number.isSafeInteger(width) || width < 1 ||
    !Number.isSafeInteger(height) || height < 1 ||
    rgba.length !== width * height * 4
  ) {
    throw new TypeError(`${label} 버퍼 크기가 가로·세로와 맞지 않아요.`);
  }
}

/**
 * `sobelEdgeAlpha`'s ink, sent to one of two layers per pixel: the outer contour when the
 * silhouette (alpha) gradient is at least as strong as the colour (luma) gradient, the inner lines
 * otherwise. Each pixel's alpha lands in exactly one layer with the value `sobelEdgeAlpha` gives
 * it, and both colour planes are the ink colour everywhere as that function writes them, so the two
 * layers merged by alpha are byte-for-byte its output. This is the line source for a model without
 * toon outlines.
 */
export function sobelEdgeSplit(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  options: CharacterSobelOptions = {},
): CharacterLineSplit {
  assertRaster(rgba, width, height, "선 나누기");
  const rawThreshold = options.threshold;
  const threshold = Number.isFinite(rawThreshold) && (rawThreshold as number) > 0
    ? (rawThreshold as number)
    : CHARACTER_EDGE_THRESHOLD;
  const [inkR, inkG, inkB] = parseInk(options.inkColor);

  const pixels = width * height;
  const luma = new Uint8ClampedArray(pixels);
  const cover = new Uint8ClampedArray(pixels);
  for (let p = 0; p < pixels; p += 1) {
    const i = p * 4;
    const alpha = rgba[i + 3];
    cover[p] = alpha;
    luma[p] = (lumaOf(rgba[i], rgba[i + 1], rgba[i + 2]) * alpha) / 255;
  }

  const outer = new Uint8ClampedArray(rgba.length);
  const inner = new Uint8ClampedArray(rgba.length);
  for (let i = 0; i < rgba.length; i += 4) {
    outer[i] = inner[i] = inkR;
    outer[i + 1] = inner[i + 1] = inkG;
    outer[i + 2] = inner[i + 2] = inkB;
  }
  const lastX = width - 1;
  const lastY = height - 1;
  const gradient =(source: Uint8ClampedArray, yUp: number, yMid: number, yDown: number, xLeft: number, x: number, xRight: number) => {
    const gx = source[yUp + xRight] + 2 * source[yMid + xRight] + source[yDown + xRight]
      - (source[yUp + xLeft] + 2 * source[yMid + xLeft] + source[yDown + xLeft]);
    const gy = source[yDown + xLeft] + 2 * source[yDown + x] + source[yDown + xRight]
      - (source[yUp + xLeft] + 2 * source[yUp + x] + source[yUp + xRight]);
    return Math.sqrt(gx * gx + gy * gy);
  };
  for (let y = 0; y < height; y += 1) {
    const yUp = (y > 0 ? y - 1 : 0) * width;
    const yMid = y * width;
    const yDown = (y < lastY ? y + 1 : lastY) * width;
    for (let x = 0; x < width; x += 1) {
      if (cover[yMid + x] === 0) continue;
      const xLeft = x > 0 ? x - 1 : 0;
      const xRight = x < lastX ? x + 1 : lastX;
      const colour = gradient(luma, yUp, yMid, yDown, xLeft, x, xRight);
      const silhouette = gradient(cover, yUp, yMid, yDown, xLeft, x, xRight);
      const magnitude = silhouette > colour ? silhouette : colour;
      if (magnitude <= threshold) continue;
      const target = silhouette >= colour ? outer : inner;
      target[(yMid + x) * 4 + 3] = ((magnitude - threshold) * 255) / threshold;
    }
  }
  return { outer, inner };
}

/**
 * Split a render of the toon outline draws alone into the outer contour and the inner lines.
 *
 * An inverted-hull outline is drawn around a mesh and pushed out of it, so on the outer contour it
 * lies outside the clean silhouette (`base`: the same frame with every outline draw hidden). A
 * pixel the clean frame leaves empty, or a part-covered edge pixel touching such an empty pixel,
 * is outer contour. Ink over a fully covered pixel is where a front part's hull passes over the
 * part behind it — an arm across the body, a fringe over the forehead — and is an inner line. Each
 * pixel keeps its own colour and alpha and lands in exactly one layer.
 */
export function splitCharacterOutlineInk(
  ink: Uint8ClampedArray,
  base: Uint8ClampedArray,
  width: number,
  height: number,
): CharacterLineSplit {
  assertRaster(ink, width, height, "외곽선 나누기");
  assertRaster(base, width, height, "외곽선 나누기 기준");
  const outer = new Uint8ClampedArray(ink.length);
  const inner = new Uint8ClampedArray(ink.length);
  const coverAt = (x: number, y: number) => base[(y * width + x) * 4 + 3];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4;
      if (ink[i + 3] === 0) continue;
      const cover = base[i + 3];
      let outside = cover === 0;
      if (!outside && cover < 255) {
        for (let dy = -1; dy <= 1 && !outside; dy += 1) {
          const ny = y + dy;
          if (ny < 0 || ny >= height) continue;
          for (let dx = -1; dx <= 1; dx += 1) {
            const nx = x + dx;
            if (nx < 0 || nx >= width || (dx === 0 && dy === 0)) continue;
            if (coverAt(nx, ny) === 0) {
              outside = true;
              break;
            }
          }
        }
      }
      const target = outside ? outer : inner;
      target[i] = ink[i];
      target[i + 1] = ink[i + 1];
      target[i + 2] = ink[i + 2];
      target[i + 3] = ink[i + 3];
    }
  }
  return { outer, inner };
}

/**
 * Gate a pass by a mask's coverage: colour is kept, alpha becomes `alpha × mask / 255`.
 *
 * `maskAlpha` accepts either a full RGBA mask pass (the shape `alphaOnly` returns and the shape a
 * `mask-*` pass carries) or a one-byte-per-pixel coverage plane.
 */
export function maskMultiply(
  rgba: Uint8ClampedArray,
  maskAlpha: Uint8ClampedArray,
): Uint8ClampedArray {
  assertRgba(rgba, "마스크 적용");
  const pixels = rgba.length / 4;
  let stride: number;
  let offset: number;
  if (maskAlpha.length === rgba.length) {
    stride = 4;
    offset = 3;
  } else if (maskAlpha.length === pixels) {
    stride = 1;
    offset = 0;
  } else {
    throw new TypeError("마스크 크기가 원본 패스와 맞지 않아요.");
  }

  const out = new Uint8ClampedArray(rgba.length);
  for (let p = 0; p < pixels; p += 1) {
    const i = p * 4;
    out[i] = rgba[i];
    out[i + 1] = rgba[i + 1];
    out[i + 2] = rgba[i + 2];
    out[i + 3] = (rgba[i + 3] * maskAlpha[p * stride + offset]) / 255;
  }
  return out;
}

/**
 * Discard colour, keep coverage: a white matte with the source alpha. This is the shape every
 * `mask-*` pass carries, so a mask opened on its own reads as a plain silhouette.
 */
export function alphaOnly(rgba: Uint8ClampedArray): Uint8ClampedArray {
  assertRgba(rgba, "알파 추출");
  const out = new Uint8ClampedArray(rgba.length);
  for (let i = 0; i < rgba.length; i += 4) {
    out[i] = 255;
    out[i + 1] = 255;
    out[i + 2] = 255;
    out[i + 3] = rgba[i + 3];
  }
  return out;
}

/**
 * Keep only the pixels darker than `threshold` (their own colour, their own coverage). On the flat
 * pass those are the MToon outline draws, which no luminance gradient can recover once shading is
 * neutralised — the line pass unions them back in.
 */
export function nearBlackAlpha(
  rgba: Uint8ClampedArray,
  threshold: number = CHARACTER_NEAR_BLACK_THRESHOLD,
): Uint8ClampedArray {
  assertRgba(rgba, "암부 추출");
  const limit = Number.isFinite(threshold) ? threshold : CHARACTER_NEAR_BLACK_THRESHOLD;
  const out = new Uint8ClampedArray(rgba.length);
  for (let i = 0; i < rgba.length; i += 4) {
    const alpha = rgba[i + 3];
    if (alpha === 0) continue;
    if (lumaOf(rgba[i], rgba[i + 1], rgba[i + 2]) > limit) continue;
    out[i] = rgba[i];
    out[i + 1] = rgba[i + 1];
    out[i + 2] = rgba[i + 2];
    out[i + 3] = alpha;
  }
  return out;
}

/**
 * Merge two coverage passes: `base`'s colour with the per-pixel maximum coverage. Used to fold the
 * near-black outline pixels into the Sobel line pass without repainting them a second ink colour.
 */
export function unionAlpha(
  base: Uint8ClampedArray,
  addition: Uint8ClampedArray,
): Uint8ClampedArray {
  assertRgba(base, "합집합 원본");
  assertRgba(addition, "합집합 대상");
  if (base.length !== addition.length) throw new TypeError("합칠 두 패스의 크기가 달라요.");

  const out = new Uint8ClampedArray(base.length);
  for (let i = 0; i < base.length; i += 4) {
    out[i] = base[i];
    out[i + 1] = base[i + 1];
    out[i + 2] = base[i + 2];
    out[i + 3] = base[i + 3] > addition[i + 3] ? base[i + 3] : addition[i + 3];
  }
  return out;
}

/** `true` when nothing is visible — the caller records an honest skip instead of a blank layer. */
export function isEmptyPass(rgba: Uint8ClampedArray): boolean {
  if (!(rgba instanceof Uint8ClampedArray) || rgba.length === 0) return true;
  for (let i = 3; i < rgba.length; i += 4) {
    if (rgba[i] > 0) return false;
  }
  return true;
}

/**
 * MSAA resolves the shaded surface and toon outline in linear light before the raster capture
 * applies tone mapping and sRGB encoding. A byte-space PSD cannot reproduce this by placing
 * the isolated, independently resolved ink RGB over the independently resolved body RGB.
 * Recover the equivalent straight-alpha ink colour at fractional-coverage pixels only.
 * The captured ink alpha and support remain exact; the clean body and solid ink are untouched.
 */
export function compensateCharacterOutlineByteComposition(
  ink: Uint8ClampedArray,
  coverage: Uint8ClampedArray,
  shaded: Uint8ClampedArray,
  outlined: Uint8ClampedArray,
): Uint8ClampedArray {
  for (const pixels of [ink, coverage, shaded, outlined]) assertRgba(pixels, "외곽선 합성");
  if ([coverage, shaded, outlined].some(pixels => pixels.length !== ink.length)) {
    throw new TypeError("외곽선 합성 패스 크기가 달라요.");
  }
  const output = ink.slice();
  for (let i = 0; i < output.length; i += 4) {
    const alpha = ink[i + 3] / 255;
    if (alpha === 0 || alpha === 1) continue;
    const body = coverage[i + 3] / 255 * (1 - alpha);
    const resolved = outlined[i + 3] / 255;
    for (let c = 0; c < 3; c++) {
      output[i + c] = (outlined[i + c] * resolved - shaded[i + c] * body) / alpha;
    }
  }
  return output;
}
