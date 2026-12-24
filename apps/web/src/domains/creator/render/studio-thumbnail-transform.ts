/** 썸네일 SVG의 좌표와 변환 글. */

export const round2 = (n: number): number => Math.round(n * 100) / 100;

/** Konva Group(x,y,rotation) 의미와 동일 — 로컬 좌표계를 (x,y)로 옮기고 원점 기준 회전. */
export function svgLocalTransform(x: number, y: number, rotationDeg: number): string {
  const t = `translate(${round2(x)} ${round2(y)})`;
  return rotationDeg ? `${t} rotate(${round2(rotationDeg)})` : t;
}

/** (cx,cy) 기준 회전. 0/비유한이면 null(속성 생략). */
export function svgRotateAround(rotationDeg: number, cx: number, cy: number): string | null {
  if (!rotationDeg || !Number.isFinite(rotationDeg)) return null;
  return `rotate(${round2(rotationDeg)} ${round2(cx)} ${round2(cy)})`;
}

/** (x,y)에서 가로·세로 비율만큼 늘이거나 줄인다. 비율이 1이면 null. */
export function svgScaleFrom(x: number, y: number, scaleX: number, scaleY: number): string | null {
  if (scaleX === 1 && scaleY === 1) return null;
  return `translate(${round2(x)} ${round2(y)}) scale(${round2(scaleX)} ${round2(scaleY)}) translate(${round2(-x)} ${round2(-y)})`;
}

/** 박스 중심(cx,cy) 기준 좌우/상하 반전. 반전 없으면 null. */
export function svgFlipTransform(flipX: boolean, flipY: boolean, cx: number, cy: number): string | null {
  if (!flipX && !flipY) return null;
  const scale = `scale(${flipX ? -1 : 1} ${flipY ? -1 : 1})`;
  return `translate(${round2(cx)} ${round2(cy)}) ${scale} translate(${round2(-cx)} ${round2(-cy)})`;
}

/** null 을 걸러 transform 문자열을 합친다(모두 null 이면 null). */
export function joinTransforms(...parts: Array<string | null>): string | null {
  const list = parts.filter((p): p is string => Boolean(p));
  return list.length > 0 ? list.join(" ") : null;
}

/** 변환 글을 2D 캔버스에 차례대로 건다. SVG로 그릴 때와 같은 자리에 놓인다. */
export function applySvgTransform(context: Pick<CanvasRenderingContext2D, "translate" | "rotate" | "scale">, transform: string | null): void {
  for (const [, name, written = ""] of (transform ?? "").matchAll(/(translate|rotate|scale)\(([^)]*)\)/gu)) {
    const [first = 0, second, third] = written.trim().split(/[\s,]+/u).map(Number);
    if (name === "translate") context.translate(first, second ?? 0);
    else if (name === "scale") context.scale(first, second ?? first);
    else {
      const [x, y] = [second ?? 0, third ?? 0];
      context.translate(x, y);
      context.rotate((first * Math.PI) / 180);
      context.translate(-x, -y);
    }
  }
}
