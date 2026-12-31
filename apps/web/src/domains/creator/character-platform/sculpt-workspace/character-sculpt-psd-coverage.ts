/**
 * Trap the colour under the outer contour. At an anti-aliased silhouette pixel the body covers `f`
 * of the pixel and the toon outline `o`, and the viewport shows their union `B`. Line art of alpha
 * `o` over colour of alpha `f` composites to `o + f − o·f`, which leaves a seam of up to a quarter
 * of the pixel along the whole contour when the outline lies beside the body (`B = f + o`). Raising
 * the colour coverage to `(B − o) / (1 − o)` — `f / (1 − o)` when there is no beauty frame — the way
 * a colourist paints flats under the line, makes the stack composite to exactly `o·line + (B − o)·
 * colour`. The coverage never drops below the clean silhouette `f`, so switching the lines off
 * still shows the whole body. Only the alpha changes, and only at partly covered pixels.
 */
export function trapCharacterPsdCoverageUnderLine(
  flat: Uint8ClampedArray,
  outer: Uint8ClampedArray,
  beauty?: Uint8ClampedArray,
): Uint8ClampedArray {
  // The clean outline reference can travel as a one-byte alpha plane instead of RGBA.
  const alphaPlane = beauty?.length === flat.length / 4;
  if (beauty && !alphaPlane && beauty.length !== flat.length) throw new TypeError("외곽선 기준 알파 크기가 달라요.");
  const trapped = new Uint8ClampedArray(flat);
  for (let i = 3; i < flat.length; i += 4) {
    const body = flat[i];
    const line = outer[i];
    if (body === 0 || body === 255 || line === 0 || line === 255) continue;
    const seen = beauty ? beauty[alphaPlane ? (i - 3) / 4 : i] : Math.min(255, body + line);
    trapped[i] = Math.min(255, Math.max(body, Math.round(255 * (seen - line) / (255 - line))));
  }
  return trapped;
}

/**
 * A share of the pixel this small (in 0..255 alpha units) is the masks' RGBA8 rounding or float
 * residue, not colour every part missed: the occlusion-aware masks of two parts add up to the
 * pixel's coverage, give or take that much.
 */
const ROUNDING_RESIDUE_ALPHA = 2;

/**
 * Split semantic ownership inside an opaque isolated group; apply the silhouette only once.
 * `base` carries the colour and the coverage the masks were rendered at; `appearance` is the
 * group's silhouette, which may exceed it where the colour is trapped under the line art.
 */
export function partitionCharacterPsdCoverage(
  base: Uint8ClampedArray,
  appearance: Uint8ClampedArray,
  masks: readonly Uint8ClampedArray[],
) {
  const parts = masks.map(() => new Uint8ClampedArray(base.length));
  const remainder = new Uint8ClampedArray(base.length);
  const silhouette = new Uint8ClampedArray(base.length);
  let hasRemainder = false;
  for (let i = 0; i < base.length; i += 4) {
    const alpha = appearance[i + 3];
    silhouette[i] = silhouette[i + 1] = silhouette[i + 2] = alpha;
    silhouette[i + 3] = 255;
    if (alpha === 0) continue;
    // Isolated masks contain their own MSAA/translucent coverage — the base's. Divide that common
    // silhouette out, then allocate visible contribution in the documented semantic order.
    const coverage = base[i + 3] || alpha;
    let remaining = 1;
    let lowest = -1;
    for (let mask = 0; mask < masks.length; mask += 1) {
      const part = parts[mask];
      const contribution = Math.min(remaining, masks[mask][i + 3] / coverage);
      part[i] = base[i]; part[i + 1] = base[i + 1]; part[i + 2] = base[i + 2];
      // For a layer below existing coverage, source-over contributes alpha * remaining.
      part[i + 3] = remaining > 0 ? 255 * contribution / remaining : 0;
      if (contribution > 0) lowest = mask;
      remaining -= contribution;
    }
    if (lowest >= 0 && remaining * coverage <= ROUNDING_RESIDUE_ALPHA) {
      // Only rounding is left: the lowest part with a share covers it, so the interior stays opaque.
      parts[lowest][i + 3] = 255;
    } else if (remaining > 0) {
      // Colour no part owns stays in an opaque bottom remainder. The group's silhouette mask
      // restores the exact captured alpha, including edges.
      remainder[i] = base[i]; remainder[i + 1] = base[i + 1]; remainder[i + 2] = base[i + 2];
      remainder[i + 3] = 255;
      hasRemainder = true;
    }
  }
  return { parts, remainder: hasRemainder ? remainder : null, silhouette };
}
