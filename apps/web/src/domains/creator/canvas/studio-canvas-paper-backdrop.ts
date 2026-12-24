/** CSS paper is a presentation fallback, never part of the authored/exported pixels. */
const OPAQUE_HEX = /^#(?:[\da-f]{3}|[\da-f]{6}|[\da-f]{8})$/iu;

function isOpaquePaperColor(color: string): boolean {
  return OPAQUE_HEX.test(color) && (color.length !== 9 || color.slice(-2).toLowerCase() === "ff");
}

/**
 * Preserve an opaque page when its 2D backing store is temporarily reset or the
 * Android compositor has not yet presented a new frame. Do not double-compose
 * transparent paper, and leave the Konva background as the export authority.
 * The post-processing host already covers the full (unclipped) rotated page.
 */
export function studioCanvasPaperBackdrop(
  background: string,
  gradient: readonly string[] | null | undefined,
  view: { rotation: number; scaleY: number },
): string | undefined {
  if (gradient == null) return isOpaquePaperColor(background) ? background : undefined;
  if (!gradient.length || !gradient.every(isOpaquePaperColor)) return undefined;
  if (gradient.length === 1) return gradient[0];
  // Konva draws the paper gradient down the document Y axis; the view may rotate or mirror it.
  const angle = ((180 + view.rotation + (view.scaleY < 0 ? 180 : 0)) % 360 + 360) % 360;
  return `linear-gradient(${angle}deg, ${gradient.join(", ")})`;
}
