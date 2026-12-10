/**
 * 404 "빠진 컷" 그림의 고정 기하(600×470 원고 좌표). 모듈을 처음 읽을 때 한 번만 계산한다.
 */
import type { HalftoneRect } from "@/shared/components/manuscript/core/halftone-field";
import { halftoneField } from "@/shared/components/manuscript/core/halftone-field";
import { centerlinePath, taperPath } from "@/shared/components/manuscript/core/print-geometry";

export const MISSING_VIEWBOX = [600, 470] as const;

/** 컷 셋: 왼쪽 컷 · 빠진 자리 · 오른쪽 컷. */
export const PANEL_LEFT = { x: 34, y: 64, w: 182, h: 308 } as const;
export const PANEL_GAP = { x: 234, y: 64, w: 156, h: 308 } as const;
export const PANEL_RIGHT = { x: 408, y: 64, w: 158, h: 308 } as const;

/** 떨어진 조각: 쉼 자리(가운데·기울기)와 크기. 빠진 자리에서 왼쪽 아래로 떨어져 있다. */
export const PIECE = { cx: 300, cy: 392, w: 146, h: 188, rotate: -15 } as const;

/**
 * 주홍 구역 규칙: 판 면은 주 단추에서 먼 쪽 2/3 안에만 둔다. 데스크톱은 단추가 그림 오른쪽(판 면 x ≤ 400),
 * 폰은 단추가 그림 위(판 면 y ≥ 157). 그래서 판은 왼쪽 컷 아래쪽·떨어진 조각·아래 효과음에만 있고 오른쪽 컷은 먹 망점이다.
 */
export const PLATE_ZONE = { maxX: 400, minY: 157 } as const;

function rectPath({ x, y, w, h }: HalftoneRect): string {
  return `M${x} ${y}H${x + w}V${y + h}H${x}Z`;
}

/** 큰 면을 띠 여럿으로 나눠 망점 번짐을 찍는다(띠마다 400점 이하). */
function fieldStrips(rect: HalftoneRect, strips: number, cell: number, angle: number, coverage: (u: number, v: number) => number): string {
  const step = rect.h / strips;
  // 띠마다 같은 격자 원점(면 가운데)을 써서 띠 경계에서 망점 줄이 끊기지 않게 한다.
  const origin = [rect.x + rect.w / 2, rect.y + rect.h / 2] as const;
  return Array.from({ length: strips }, (_, i) => {
    const strip = { x: rect.x, y: rect.y + i * step, w: rect.w, h: step };
    return halftoneField({ rect: strip, cell, angle, origin, coverage: (u, v) => coverage(u, (i + v) / strips) });
  }).join("");
}

/** 왼쪽 컷 아래쪽: 아래에서 올라오며 옅어지는 판 망점(15°). */
const LEFT_PLATE_RECT = { x: PANEL_LEFT.x, y: 176, w: PANEL_LEFT.w, h: PANEL_LEFT.y + PANEL_LEFT.h - 176 } as const;
export const LEFT_PLATE_DOTS = fieldStrips(LEFT_PLATE_RECT, 3, 6.5, 15, (u, v) => 6 + v * 84 - u * 10);

/** 왼쪽 컷 위쪽: 옅은 먹 망점(45°) 하늘. */
export const LEFT_INK_DOTS = halftoneField({
  rect: { x: PANEL_LEFT.x, y: PANEL_LEFT.y, w: PANEL_LEFT.w, h: 96 }, cell: 7, angle: 45, coverage: (u, v) => 15 - v * 12 + u * 4,
});

/** 오른쪽 컷: 아래에서 올라오는 먹 망점(45°) — 판이 아닌 먹(주 단추 쪽 1/3). */
export const RIGHT_INK_DOTS = fieldStrips(
  { x: PANEL_RIGHT.x, y: PANEL_RIGHT.y + PANEL_RIGHT.h * 0.5, w: PANEL_RIGHT.w, h: PANEL_RIGHT.h * 0.5 },
  3, 6, 45, (u, v) => 3 + v * 26 + u * 4,
);

export const PANEL_PATHS = {
  left: rectPath(PANEL_LEFT),
  gap: rectPath(PANEL_GAP),
  right: rectPath(PANEL_RIGHT),
} as const;

export { rectPath };

/** 왼쪽 컷의 붓 획(그어진 길) — 먹. */
export const LEFT_BRUSH = taperPath([[58, 318], [92, 262], [138, 226], [196, 210]], { width: 17, start: 0.3, end: 0.35, tip: 0.1 });
export const LEFT_BRUSH_CENTER = centerlinePath([[58, 318], [92, 262], [138, 226], [196, 210]]);

/** 빠진 자리에 남은 청색 연필 자국(무엇이 있었는지의 흔적). */
export const GAP_SKETCH = [
  centerlinePath([[252, 300], [282, 250], [326, 224], [372, 214]]),
  centerlinePath([[262, 118], [312, 112], [366, 120]]),
];

/** 빈 자리 모서리의 찢긴 흔적. */
export const GAP_TICKS = "M234 92l-9 -4M234 344l-10 5M390 96l9 -5M390 350l10 4";

/** 떨어진 조각 안(조각 좌표, 가운데 기준). */
const pw = PIECE.w / 2;
const ph = PIECE.h / 2;
export const PIECE_PATH = `M${-pw} ${-ph}H${pw}V${ph}H${-pw}Z`;
export const PIECE_PLATE_RECT = { x: -pw, y: ph - 62, w: PIECE.w, h: 62 } as const;
export const PIECE_PLATE_DOTS = halftoneField({ rect: PIECE_PLATE_RECT, cell: 6.5, angle: 15, coverage: (u, v) => 12 + v * 70 + u * 8 });
export const PIECE_BRUSH = taperPath([[-52, 58], [-18, 6], [22, -20], [60, -30]], { width: 15, start: 0.3, end: 0.35, tip: 0.1 });

/** 떨어지는 길을 말하는 먹 속도선(빠진 자리 → 조각). */
export const FALL_LINES = [
  "M384 286L368 330",
  "M392 318L378 356",
  "M386 360L378 380",
];
