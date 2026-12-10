/**
 * 말풍선 다섯 꼴의 윤곽 path(0~100 칸, 늘려 쓰는 상자). 꼬리 끝은 같은 칸 좌표로 받는다 —
 * 상자 밖(예: [24, 128])이면 말하는 쪽을 가리킨다.
 */
import { num } from "./print-geometry";
import type { PrintPoint } from "./print-types";

export type BalloonKind = "say" | "shout" | "think" | "narration" | "whisper";

export interface BalloonShape {
  readonly outline: string;
  /** 생각 풍선 꼬리의 작은 구름 둘. */
  readonly bubbles: readonly { readonly cx: number; readonly cy: number; readonly r: number }[];
}

const CX = 50;
const CY = 50;
const RX = 48;
const RY = 46;

function onEllipse(degrees: number, rx = RX, ry = RY): PrintPoint {
  const a = (degrees * Math.PI) / 180;
  return [CX + Math.cos(a) * rx, CY + Math.sin(a) * ry];
}

function tailAngle(tip: PrintPoint): number {
  return (Math.atan2((tip[1] - CY) / RY, (tip[0] - CX) / RX) * 180) / Math.PI;
}

function sayOutline(tip: PrintPoint | undefined): string {
  if (!tip) {
    const [x0, y0] = onEllipse(180);
    return `M${num(x0)} ${num(y0)}A${RX} ${RY} 0 1 1 ${num(x0 + 2 * RX)} ${num(y0)}A${RX} ${RY} 0 1 1 ${num(x0)} ${num(y0)}Z`;
  }
  const angle = tailAngle(tip);
  const [ax, ay] = onEllipse(angle + 11);
  const [bx, by] = onEllipse(angle - 11);
  return `M${num(ax)} ${num(ay)}A${RX} ${RY} 0 1 1 ${num(bx)} ${num(by)}L${num(tip[0])} ${num(tip[1])}Z`;
}

function shoutOutline(tip: PrintPoint | undefined): string {
  const spikes = 22;
  const nearest = tip ? Math.round((((tailAngle(tip) % 360) + 360) % 360) / (360 / spikes)) % spikes : -1;
  const points: PrintPoint[] = [];
  for (let i = 0; i < spikes; i += 1) {
    const angle = (i * 360) / spikes;
    if (i === nearest && tip) { points.push(tip); continue; }
    const out = i % 2 === 0 ? 1.04 : 0.8;
    const wobble = i % 3 === 0 ? 0.04 : 0;
    points.push(onEllipse(angle, RX * (out + wobble), RY * (out - wobble)));
  }
  return `M${points.map(([x, y]) => `${num(x)} ${num(y)}`).join("L")}Z`;
}

function thinkOutline(): string {
  const bumps = 11;
  const points = Array.from({ length: bumps }, (_, i) => onEllipse((i * 360) / bumps - 90, RX * 0.9, RY * 0.88));
  const first = points[0]!;
  const arcs = points.map((_, i) => {
    const a = points[i]!;
    const b = points[(i + 1) % bumps]!;
    const r = Math.hypot(b[0] - a[0], b[1] - a[1]) * 0.6;
    return `A${num(r)} ${num(r)} 0 0 1 ${num(b[0])} ${num(b[1])}`;
  });
  return `M${num(first[0])} ${num(first[1])}${arcs.join("")}Z`;
}

/** 꼴 + 꼬리 → 윤곽. 나레이션 상자는 꼬리가 없다. */
export function balloonShape(kind: BalloonKind, tip?: PrintPoint): BalloonShape {
  if (kind === "narration") return { outline: "M0 0H100V100H0Z", bubbles: [] };
  if (kind === "shout") return { outline: shoutOutline(tip), bubbles: [] };
  if (kind === "think") {
    if (!tip) return { outline: thinkOutline(), bubbles: [] };
    const edge = onEllipse(tailAngle(tip), RX * 0.95, RY * 0.95);
    const along = (t: number): PrintPoint => [edge[0] + (tip[0] - edge[0]) * t, edge[1] + (tip[1] - edge[1]) * t];
    const [x1, y1] = along(0.45);
    const [x2, y2] = along(0.95);
    return { outline: thinkOutline(), bubbles: [{ cx: x1, cy: y1, r: 7 }, { cx: x2, cy: y2, r: 4 }] };
  }
  return { outline: sayOutline(tip), bubbles: [] };
}
