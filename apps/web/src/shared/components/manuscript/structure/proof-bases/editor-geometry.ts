import { halftoneField } from "@/shared/components/manuscript/core/halftone-field";
import { ellipsePath, num, polygonPath, ringPoints, taperPath } from "@/shared/components/manuscript/core/print-geometry";
import type { PrintPoint } from "@/shared/components/manuscript/core/print-types";

/*
 * 편집기 교정지 바탕의 좌표 — 작업실 화면 한 장(도구 줄·원고 세 컷·레이어·쪽지·문)의 자리와 path.
 * 그림 부품(editor.tsx)과 소비처(핀 자리)가 함께 쓴다.
 */

/** 편집기 교정지 바탕의 다섯 자리: 붓 획 컷 · 3D 칸 · 검토 표시 · 가상 공간 문 · 제안 쪽지. */
export type EditorProofSpot = "brush" | "model" | "review" | "space" | "assist";

/** 바탕 그림 좌표. 교정지(ProofSheet)의 viewBox 로 그대로 넘긴다. */
export const EDITOR_PROOF_VIEWBOX = [560, 480] as const;

export const FRAME = { x: 10, y: 10, w: 540, h: 460 } as const;
const BAR = 40;
const RAIL = 46;
export const SIDE = 132;
export const RAIL_X = FRAME.x + RAIL;
export const SIDE_X = FRAME.x + FRAME.w - SIDE;
export const TOP_Y = FRAME.y + BAR;
export const BOTTOM_Y = FRAME.y + FRAME.h;
export const CANVAS = { x: RAIL_X, y: TOP_Y, w: SIDE_X - RAIL_X, h: BOTTOM_Y - TOP_Y } as const;
export const PAGE = { x: CANVAS.x + CANVAS.w * 0.14, y: CANVAS.y + 18, w: CANVAS.w * 0.72, h: CANVAS.h - 36 } as const;
const INNER = { x: PAGE.x + 12, y: PAGE.y + 12, w: PAGE.w - 24, h: PAGE.h - 24 } as const;
const GUTTER = 10;
export const P1 = { x: INNER.x, y: INNER.y, w: INNER.w, h: INNER.h * 0.44 } as const;
export const P2 = { x: INNER.x, y: P1.y + P1.h + GUTTER, w: INNER.w / 2 - GUTTER / 2, h: INNER.h - P1.h - GUTTER } as const;
export const P3 = { x: P2.x + P2.w + GUTTER, y: P2.y, w: P2.w, h: P2.h } as const;
const CUBE = { x: P2.x + P2.w * 0.3, y: P2.y + P2.h * 0.46, s: P2.w * 0.36 } as const;
const BALLOON = { cx: P3.x + P3.w * 0.5, cy: P3.y + P3.h * 0.34 } as const;
export const DOOR = { x: FRAME.x + 13, y: BOTTOM_Y - 58 } as const;
export const NOTES: readonly (readonly [number, number, number])[] = [
  [SIDE_X + 14, BOTTOM_Y - 122, -6],
  [SIDE_X + 26, BOTTOM_Y - 102, 3],
  [SIDE_X + 18, BOTTOM_Y - 80, -2],
];
export const NOTE_W = SIDE - 42;

/** 핀이 앉을 자리(그림 좌표). 소비처가 ProofPin 의 x·y 로 쓴다. */
export const EDITOR_PROOF_SPOTS: Readonly<Record<EditorProofSpot, PrintPoint>> = {
  brush: [P1.x + P1.w * 0.62, P1.y + P1.h * 0.4],
  model: [CUBE.x + CUBE.s * 0.92, CUBE.y + CUBE.s * 0.12],
  review: [BALLOON.cx + P3.w * 0.26, P3.y + P3.h * 0.72],
  space: [DOOR.x + 32, DOOR.y + 6],
  assist: [SIDE_X + SIDE - 20, BOTTOM_Y - 128],
};

export const BRUSH = taperPath(
  [[P1.x + 14, P1.y + P1.h - 18], [P1.x + P1.w * 0.36, P1.y + P1.h * 0.5], [P1.x + P1.w * 0.64, P1.y + P1.h * 0.56], [P1.x + P1.w - 24, P1.y + 22]],
  { width: 13, start: 0.1, end: 0.3, tip: 0.1 },
);
export const BRUSH_DOTS = halftoneField({
  rect: P1, cell: 7, angle: 15,
  coverage: (u, v) => Math.max(0, 1 - Math.hypot(u - 1, v) * 1.2) * 78,
});
const VANISH: PrintPoint = [P2.x + P2.w * 0.5, P2.y + P2.h * 0.16];
export const PERSPECTIVE = Array.from({ length: 7 }, (_, i) => `M${num(VANISH[0])} ${num(VANISH[1])}L${num(P2.x + (P2.w * i) / 6)} ${num(P2.y + P2.h)}`).join("");
export const CUBE_FRONT = polygonPath([[CUBE.x, CUBE.y + CUBE.s * 0.3], [CUBE.x + CUBE.s * 0.62, CUBE.y + CUBE.s * 0.5], [CUBE.x + CUBE.s * 0.62, CUBE.y + CUBE.s * 1.05], [CUBE.x, CUBE.y + CUBE.s * 0.85]]);
export const CUBE_SIDE = polygonPath([[CUBE.x + CUBE.s * 0.62, CUBE.y + CUBE.s * 0.5], [CUBE.x + CUBE.s, CUBE.y + CUBE.s * 0.3], [CUBE.x + CUBE.s, CUBE.y + CUBE.s * 0.85], [CUBE.x + CUBE.s * 0.62, CUBE.y + CUBE.s * 1.05]]);
export const CUBE_TOP = polygonPath([[CUBE.x, CUBE.y + CUBE.s * 0.3], [CUBE.x + CUBE.s * 0.38, CUBE.y + CUBE.s * 0.1], [CUBE.x + CUBE.s, CUBE.y + CUBE.s * 0.3], [CUBE.x + CUBE.s * 0.62, CUBE.y + CUBE.s * 0.5]]);
const BALLOON_RX = P3.w * 0.34;
const BALLOON_RY = P3.h * 0.2;
export const BALLOON_PATH = `${ellipsePath(BALLOON.cx, BALLOON.cy, BALLOON_RX, BALLOON_RY)}`;
export const BALLOON_TAIL = `M${num(BALLOON.cx - BALLOON_RX * 0.42)} ${num(BALLOON.cy + BALLOON_RY * 0.86)}L${num(BALLOON.cx - P3.w * 0.12)} ${num(BALLOON.cy + P3.h * 0.34)}L${num(BALLOON.cx - BALLOON_RX * 0.05)} ${num(BALLOON.cy + BALLOON_RY * 0.98)}`;
export const REVIEW_RING = taperPath(ringPoints(BALLOON.cx + P3.w * 0.06, P3.y + P3.h * 0.74, P3.w * 0.24, P3.h * 0.13, -160, 210, 14), { width: 5, start: 0.1, end: 0.15, tip: 0.3 });
export const DOOR_PATH = `M${DOOR.x} ${DOOR.y + 36}V${DOOR.y + 10}A10 10 0 0 1 ${DOOR.x + 20} ${DOOR.y + 10}V${DOOR.y + 36}Z`;
export const TOOLS = Array.from({ length: 6 }, (_, i) => TOP_Y + 16 + i * 32);
export const LAYERS = Array.from({ length: 4 }, (_, i) => TOP_Y + 36 + i * 36);
