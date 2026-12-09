import type { ClipboardElementLike } from "../studio-page-meta";

/** 관대한 바운딩 박스 — StudioPage.elBounds 와 동일 규칙(draw/text/sticker/기타). */
function looseElBounds(el: ClipboardElementLike): { x: number; y: number; w: number; h: number } {
  const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  if (el.type === "draw" && Array.isArray(el.points) && el.points.length >= 2) {
    const pts = el.points as unknown[];
    let minX = num(pts[0]);
    let minY = num(pts[1]);
    let maxX = minX;
    let maxY = minY;
    for (let i = 2; i + 1 < pts.length; i += 2) {
      const x = num(pts[i]);
      const y = num(pts[i + 1]);
      if (x < minX) minX = x;
      else if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      else if (y > maxY) maxY = y;
    }
    return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
  }
  if (el.type === "text") return { x: num(el.x), y: num(el.y), w: num(el.width), h: num(el.fontSize) * 1.4 };
  if (el.type === "sticker") return { x: num(el.x), y: num(el.y), w: num(el.fontSize), h: num(el.fontSize) };
  return { x: num(el.x), y: num(el.y), w: num(el.width), h: num(el.height) };
}

/** 요소 묶음의 합집합 바운딩 박스. */
export function unionLooseBounds(els: readonly ClipboardElementLike[]): { x: number; y: number; w: number; h: number } | null {
  if (els.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const el of els) {
    const b = looseElBounds(el);
    if (b.x < minX) minX = b.x;
    if (b.y < minY) minY = b.y;
    if (b.x + b.w > maxX) maxX = b.x + b.w;
    if (b.y + b.h > maxY) maxY = b.y + b.h;
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

