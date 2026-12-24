import { skewDegToKonva, type SkewFields } from "./skew";

export interface PlacedBox { readonly x: number; readonly y: number; readonly width: number; readonly height: number }

/** 왼쪽 위를 축으로 돌리고 기울인 칸을 감싸는 원고 좌표의 칸. */
export function placedBox(node: { readonly x: number; readonly y: number; readonly rotation?: number } & SkewFields, box: PlacedBox): PlacedBox {
  const turn = ((node.rotation ?? 0) * Math.PI) / 180, cos = Math.cos(turn), sin = Math.sin(turn);
  const tanX = skewDegToKonva(node.skewX ?? 0), tanY = skewDegToKonva(node.skewY ?? 0);
  const corners = [box.x, box.x + box.width].flatMap((left) => [box.y, box.y + box.height].map((top) => {
    const x = left + tanX * top, y = tanY * left + top;
    return { x: node.x + x * cos - y * sin, y: node.y + x * sin + y * cos };
  }));
  const xs = corners.map((corner) => corner.x), ys = corners.map((corner) => corner.y);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}
