// 장면 공용 무대 — 칸 나누기, 대각선 판 면 + 망점 번짐, 집중선, 칸 사이 차례 표시.
// 진입 그림은 "흑백 + 주홍 한 점"이 아니라 판 면이 15~30%를 덮고 구도가 기울어야 한다.
import { at, n, poly, rectD } from "./geometry.mjs";
import { PAPER } from "./palette.mjs";
import { focusLines, halftone } from "./print.mjs";

export const GUTTER = 14;

/** 큰 컷 A + 작은 컷 B·C. 가로형은 A 아래에 B·C, 세로형도 같은 쌓기(비율만 다름). */
export function entryGrid(card, share = 0.62) {
  const { area, wide } = card;
  const mainH = Math.round(area.h * share);
  const A = { x: area.x, y: area.y, w: area.w, h: mainH };
  const lowY = area.y + mainH + GUTTER;
  const lowH = area.y + area.h - lowY;
  const bw = Math.round((area.w - GUTTER) * (wide ? 0.56 : 0.5));
  return {
    A,
    B: { x: area.x, y: lowY, w: bw, h: lowH },
    C: { x: area.x + bw + GUTTER, y: lowY, w: area.w - bw - GUTTER, h: lowH },
  };
}

/** 가로로 n 칸(높이 같음). */
export function rowCells(rect, count, gutter = GUTTER) {
  const w = (rect.w - gutter * (count - 1)) / count;
  return Array.from({ length: count }, (_, i) => ({ x: rect.x + i * (w + gutter), y: rect.y, w, h: rect.h }));
}

/** 세로로 n 칸. */
export function columnCells(rect, count, gutter = GUTTER) {
  const h = (rect.h - gutter * (count - 1)) / count;
  return Array.from({ length: count }, (_, i) => ({ x: rect.x, y: rect.y + i * (h + gutter), w: rect.w, h }));
}

/**
 * 대각선 판 — 한 모서리에서 납작한 판 면이 쐐기로 들어오고, 경계에서 망점으로 번진다.
 * corner: "tr"·"tl"·"br"·"bl". share 는 납작한 면이 덮는 폭(0~1).
 */
export function diagonalPlate(card, rect, { corner = "tr", share = 0.22, cell = 13, fade = 0.26 } = {}) {
  const right = corner.endsWith("r");
  const top = corner.startsWith("t");
  const edge = (v) => (right ? 1 - share - 0.16 * (top ? v : 1 - v) : share + 0.16 * (top ? v : 1 - v));
  const pts = right
    ? [at(rect, edge(0), 0), at(rect, 1, 0), at(rect, 1, 1), at(rect, edge(1), 1)]
    : [at(rect, 0, 0), at(rect, edge(0), 0), at(rect, edge(1), 1), at(rect, 0, 1)];
  const flat = `<path d="${poly(pts)}" class="s"/>`;
  const tone = halftone(card, {
    rect,
    cell,
    angle: 15,
    radius: (u, v) => {
      const d = right ? u - (edge(v) - fade) : (edge(v) + fade) - u;
      return Math.max(0, Math.min(1, d / fade)) * cell * 0.62;
    },
  });
  return card.spotLayer(flat + tone);
}

/** 위에서 아래로(또는 반대로) 옅어지는 판 망점. */
export function verticalTone(card, rect, { cell = 12, from = "top", strength = 1 } = {}) {
  return card.spotLayer(halftone(card, {
    rect,
    cell,
    angle: 15,
    radius: (u, v) => Math.max(0, (from === "top" ? 1.05 - v * 1.1 : v * 1.1 - 0.05)) * cell * 0.62 * strength,
  }));
}

/** 컷 안 집중선(먹). */
export function focusIn(card, rect, center, { count = 56, spread = 0.3, wMax = 5, cls = "k" } = {}) {
  const clipId = card.clip(rectD(rect));
  const lines = focusLines(card, { cx: center[0], cy: center[1], rx: rect.w * spread, ry: rect.h * spread, count, wMin: 1, wMax });
  return `<g clip-path="url(#${clipId})"><path d="${lines}" class="${cls}"/></g>`;
}

/** 칸 사이 먹 삼각(읽는 차례). */
export function readingChevron(center, horizontal = true) {
  const [x, y] = center;
  const tri = horizontal ? poly([[x - 9, y - 14], [x + 10, y], [x - 9, y + 14]]) : poly([[x - 14, y - 9], [x, y + 10], [x + 14, y - 9]]);
  return `<path d="${tri}" class="k" stroke="${PAPER}" stroke-width="4" paint-order="stroke"/>`;
}

/** 종이색 테두리를 두른 먹 path(집중선·망점 위에서도 떨어져 보인다). */
export function haloInk(d, width = 8) {
  return `<path d="${d}" class="k" stroke="${PAPER}" stroke-width="${n(width)}" paint-order="stroke" stroke-linejoin="round"/>`;
}

/** 먹 망점 면(패턴 칠) — 점마다 path 를 쓰지 않아 가볍다. */
export function inkTone(card, d, opacity = 0.6) {
  return `<path d="${d}" fill="url(#${card.id}tk)" opacity="${opacity}"/>`;
}
