// 구역 머리 그림(16:5 960×300) — 도움말: 찢긴 칸 + 물음표 효과음 + 검색 말풍선. 0°, 판 맞춤만 움직인다.
import { at, n, poly, rectD } from "./geometry.mjs";
import { balloon } from "./balloons.mjs";
import { magnifier } from "./objects.mjs";
import { INK, frame } from "./print.mjs";
import { sfx } from "./scenes-workflow.mjs";
import { diagonalPlate, focusIn, inkTone } from "./stage.mjs";

/** 찢긴 가장자리 — 오른쪽 변을 들쭉날쭉한 선으로. */
function tornRight(card, rect, from = 0.62) {
  const pts = [[rect.x, rect.y], [rect.x + rect.w * from, rect.y]];
  const steps = 9;
  for (let i = 1; i < steps; i += 1) pts.push([rect.x + rect.w * (from + (i % 2 ? 0.05 : -0.02) + (card.random() - 0.5) * 0.04), rect.y + (rect.h * i) / steps]);
  pts.push([rect.x + rect.w * (from + 0.04), rect.y + rect.h], [rect.x, rect.y + rect.h]);
  return pts;
}

export function helpHeadScene(card) {
  const A = card.area;
  card.add(diagonalPlate(card, A, { corner: "tr", share: 0.2, cell: 12, fade: 0.2 }));
  // 왼쪽: 찢긴 칸 — 남은 쪽(먹 테두리 칸)과 떨어져 나간 조각(기울어 떨어짐).
  const panel = { x: A.x + 24, y: A.y + 20, w: A.w * 0.34, h: A.h - 40 };
  const kept = tornRight(card, panel);
  card.add(`<path d="${poly(kept)}" class="p" stroke="${INK}" stroke-width="5" stroke-linejoin="round"/>`);
  card.add(`<g clip-path="url(#${card.clip(poly(kept))})">${inkTone(card, rectD({ x: panel.x, y: panel.y + panel.h * 0.55, w: panel.w, h: panel.h * 0.45 }), 0.55)}</g>`);
  const piece = { x: panel.x + panel.w * 0.66, y: panel.y + 18, w: panel.w * 0.36, h: panel.h - 20 };
  const c = at(piece, 0.5, 0.5);
  card.add(`<g transform="rotate(9 ${n(c[0])} ${n(c[1])})"><path d="${rectD(piece)}" class="p" stroke="${INK}" stroke-width="4"/>${card.spotLayer(`<path d="${rectD({ x: piece.x + 8, y: piece.y + piece.h * 0.5, w: piece.w - 16, h: piece.h * 0.4 })}" class="s"/>`)}</g>`);
  sfx(card, "?", [panel.x + panel.w * 0.16, panel.y + 8], 120, -8);
  // 오른쪽: 검색 말풍선 — 몸통이 검색 칸, 꼬리가 찢긴 칸을 가리킨다.
  const bc = [A.x + A.w * 0.66, A.y + A.h * 0.46];
  const rx = A.w * 0.2;
  const ry = A.h * 0.28;
  card.add(focusIn(card, { x: A.x + A.w * 0.4, y: A.y, w: A.w * 0.6, h: A.h }, bc, { spread: 0.36, count: 48, wMax: 4 }));
  card.add(balloon({ cx: bc[0], cy: bc[1], rx, ry, tail: [panel.x + panel.w + 60, A.y + A.h * 0.78], stroke: 5 }));
  card.add(`<path d="${rectD({ x: bc[0] - rx * 0.62, y: bc[1] - 16, w: rx * 1.1, h: 32 })}" class="p" stroke="${INK}" stroke-width="3"/>`);
  card.add(`<g transform="translate(${n(bc[0] + rx * 0.62)} ${n(bc[1] - 4)}) scale(.36)">${magnifier(0, 0, 40, 45)}</g>`);
  card.add(`<path d="M${n(bc[0] - rx * 0.54)} ${n(bc[1] - 9)}v18" class="o" stroke-width="3"/>`);
  card.add(frame(A, 5));
}
