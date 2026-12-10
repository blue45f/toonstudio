// 작업 흐름 진입 그림 1 — 세계 지도·붓 견본·커서 둘·교정 부호·회차 자르기·소재 서랍.
// 사람 없이 도구·원고·물건만. 판 면은 대각선으로 들어오고, 효과음은 판 채움 + 먹 테두리.
import { at, ellipse, inset, n, poly, rectD, smoothPoints, taper } from "./geometry.mjs";
import { balloon } from "./balloons.mjs";
import { approvalStamp, cursorArrow, phoneFrame, pushpin } from "./objects.mjs";
import { INK, PAPER, badge, brushArrow, frame, halftone, lettering } from "./print.mjs";
import { gPen, inkBrush } from "./scenes-draw.mjs";
import { diagonalPlate, entryGrid, focusIn, haloInk, verticalTone } from "./stage.mjs";

export function sfx(card, text, [x, y], size, deg = -8) {
  card.add(lettering(text, { x, y, size, deg, width: 11, outline: Math.max(4, 6 * (size / 120)), wrap: (part) => card.spotLayer(part) }));
}

/** 살짝 기운 종이 한 장(먹 테두리). 안쪽 그림은 body(rect) 가 돌려준다. */
export function paperSheet(rect, deg, body = () => "", stroke = 4) {
  const c = at(rect, 0.5, 0.5);
  return `<g transform="rotate(${deg} ${n(c[0])} ${n(c[1])})"><path d="${rectD(rect)}" class="p" stroke="${INK}" stroke-width="${stroke}"/>${body(rect)}</g>`;
}

/** 작은 원고 칸 격자 — 원고 한 장의 표지. */
export function miniPanels(rect, rows = 3, cols = 2, gap = 6) {
  const inner = inset(rect, rect.w * 0.08, rect.h * 0.07);
  const w = (inner.w - gap * (cols - 1)) / cols;
  const h = (inner.h - gap * (rows - 1)) / rows;
  const cells = [];
  for (let r = 0; r < rows; r += 1) for (let c = 0; c < cols; c += 1) cells.push({ x: inner.x + c * (w + gap), y: inner.y + r * (h + gap), w, h });
  return cells;
}

const closed = (points, samples = 5) => {
  const ring = smoothPoints([...points, points[0], points[1], points[2]], samples).slice(samples, -samples);
  return `M${ring.map(([x, y]) => `${n(x)} ${n(y)}`).join("L")}Z`;
};

/** 세계 지도 — 접힌 지도 칸 + 장소 핀 셋 + 점선 길. 별색 청록. */
export function worldMapScene(card) {
  const { A, B, C } = entryGrid(card, card.wide ? 0.66 : 0.6);
  const s = Math.min(A.w, A.h) / 356;
  card.add(diagonalPlate(card, A, { corner: "tl", share: 0.3 }));
  const map = inset(A, A.w * 0.12, A.h * 0.12);
  const folds = 4;
  const fw = map.w / folds;
  const panels = Array.from({ length: folds }, (_, i) => ({ x: map.x + i * fw, y: map.y + (i % 2 ? 6 : -6) * s, w: fw, h: map.h }));
  const land = closed([at(map, 0.12, 0.3), at(map, 0.34, 0.16), at(map, 0.55, 0.28), at(map, 0.7, 0.2), at(map, 0.9, 0.42), at(map, 0.78, 0.72), at(map, 0.52, 0.84), at(map, 0.3, 0.7), at(map, 0.14, 0.62)]);
  const parts = panels.map((p, i) => `<path d="${rectD(p)}" class="p" stroke="${INK}" stroke-width="4"/>${i % 2 ? `<path d="${rectD(p)}" fill="url(#${card.id}hk)" opacity=".16"/>` : ""}`);
  card.add(parts.join(""));
  const mapClip = card.clip(rectD(map));
  card.add(`<g clip-path="url(#${mapClip})">${card.spotLayer(`<path d="${land}" class="s"/>`)}<path d="${land}" class="o" stroke-width="${n(4 * s)}"/></g>`);
  const pins = [at(map, 0.26, 0.42), at(map, 0.58, 0.5), at(map, 0.8, 0.36)];
  card.add(`<path d="M${pins.map((p) => p.map(n).join(" ")).join("L")}" class="o" stroke-width="${n(5 * s)}" stroke-dasharray="${n(2 * s)} ${n(12 * s)}"/>`);
  pins.forEach(([x, y]) => card.add(pushpin(x, y - 18 * s, 14 * s, (part) => card.spotLayer(part))));
  // B: 나침반.
  const cc = at(B, 0.5, 0.52);
  const r = Math.min(B.w, B.h) * 0.32;
  card.add(verticalTone(card, B, { from: "bottom" }));
  const star = poly(Array.from({ length: 16 }, (_, i) => {
    const a = (i / 16) * Math.PI * 2 - Math.PI / 2;
    const k = i % 4 === 0 ? 1 : i % 2 === 0 ? 0.46 : 0.2;
    return [cc[0] + Math.cos(a) * r * k, cc[1] + Math.sin(a) * r * k];
  }));
  card.add(`<path d="${ellipse(cc[0], cc[1], r * 1.08, r * 1.08)}" class="p" stroke="${INK}" stroke-width="4"/>${haloInk(star, 4)}`);
  // C: 핀 하나 클로즈업 + "착".
  card.add(card.spotLayer(`<path d="${rectD(C)}" class="s"/>`));
  card.add(focusIn(card, C, at(C, 0.36, 0.6), { spread: 0.22, count: 44 }));
  card.add(pushpin(...at(C, 0.36, 0.5), Math.min(C.w, C.h) * 0.2, (part) => part));
  card.add(frame(A), frame(B, 5), frame(C, 5));
  sfx(card, "착", at(C, 0.56, 0.16), Math.min(C.w * 0.38, C.h * 0.62), 8);
}

/** 붓 견본 — 실제 굵기 비율의 먹 획 세 줄 + 펜촉 둘. 별색 주홍. */
export function brushSwatchScene(card) {
  const { A, B, C } = entryGrid(card, card.wide ? 0.64 : 0.58);
  const s = Math.min(A.w, A.h) / 356;
  card.add(diagonalPlate(card, A, { corner: "br", share: 0.26 }));
  const widths = [4, 11, 26];
  widths.forEach((w, i) => {
    const y = A.y + A.h * (0.24 + i * 0.24);
    const pts = [[A.x + A.w * 0.08, y + 14 * s], [A.x + A.w * 0.3, y - 6 * s], [A.x + A.w * 0.52, y + 4 * s], [A.x + A.w * 0.7, y - 10 * s]];
    card.add(haloInk(taper(pts, { width: w * 1.6 * s, start: 0.18, end: 0.3, tip: 0.2 }), 7 * s));
  });
  card.add(focusIn(card, A, at(A, 0.86, 0.3), { spread: 0.16, count: 40, wMax: 4 }));
  card.add(gPen(card, at(A, 0.74, 0.42), card.wide ? -34 : -56, s * 0.8, card.wide ? 300 : 230));
  sfx(card, "쓱", at(A, 0.06, 0.02), 96 * s, -10);
  // B: 굵기 견본 점 셋(먹) — 가는·보통·굵은.
  card.add(verticalTone(card, B, { from: "top", strength: 0.7 }));
  widths.forEach((w, i) => card.add(`<path d="${ellipse(...at(B, 0.22 + i * 0.28, 0.55), w * 1.3 * s, w * 1.3 * s)}" class="k" stroke="${PAPER}" stroke-width="4" paint-order="stroke"/>`));
  // C: 붓.
  card.add(card.spotLayer(`<path d="${rectD(C)}" class="s"/>`));
  card.add(halftone(card, { rect: C, cell: 10, cls: "dk", radius: (u) => Math.max(0, 0.6 - u) * 6 }));
  card.add(frame(A), frame(B, 5), frame(C, 5));
  card.add(inkBrush(at(C, 0.24, 0.8), card.wide ? -40 : -60, s * 0.62));
}

/** 커서 둘 — 원고 한 장 위 화살표 커서 둘 + 넘김 화살표 + 교정 핀. 별색 청록. */
export function twoCursorsScene(card) {
  const { A, B, C } = entryGrid(card, card.wide ? 0.66 : 0.6);
  const s = Math.min(A.w, A.h) / 356;
  card.add(diagonalPlate(card, A, { corner: "tr", share: 0.32 }));
  const page = inset(A, A.w * (card.wide ? 0.2 : 0.14), A.h * 0.1);
  const cells = miniPanels(page, 3, 2, 8 * s);
  card.add(paperSheet(page, -3, () => cells.map((c, i) => `<path d="${rectD(c)}" class="${i === 3 ? "k" : "p"}" stroke="${INK}" stroke-width="3"/>`).join("")
    + card.spotLayer(`<path d="${rectD(cells[0])}" class="s"/>`)));
  const one = at(page, 0.32, 0.34);
  const two = at(page, 0.76, 0.66);
  card.add(haloInk(brushArrow([[one[0] + 30 * s, one[1] + 50 * s], [at(page, 0.6, 0.36)[0], at(page, 0.6, 0.36)[1]], [two[0] - 30 * s, two[1] - 26 * s]], { width: 12 * s, head: 24 * s }), 6));
  card.add(cursorArrow(one[0], one[1], s * 1.1, "k"), cursorArrow(two[0], two[1], s * 1.1, "p", 12));
  card.add(pushpin(...at(page, 0.82, 0.18), 13 * s, (part) => card.spotLayer(part)));
  // B: 핀 + 빈 말풍선.
  card.add(verticalTone(card, B, { from: "bottom" }));
  card.add(balloon({ cx: at(B, 0.52, 0.42)[0], cy: at(B, 0.52, 0.42)[1], rx: B.w * 0.26, ry: B.h * 0.24, tail: at(B, 0.3, 0.86), stroke: 3.5 }));
  card.add(pushpin(...at(B, 0.28, 0.82), 11 * s, (part) => card.spotLayer(part)));
  // C: 커서 둘이 만나는 칸 + "착".
  card.add(card.spotLayer(`<path d="${rectD(C)}" class="s"/>`));
  card.add(focusIn(card, C, at(C, 0.5, 0.56), { spread: 0.2, count: 40 }));
  card.add(cursorArrow(...at(C, 0.32, 0.46), s * 0.9, "k", -20), cursorArrow(...at(C, 0.62, 0.52), s * 0.9, "p", 30));
  card.add(frame(A), frame(B, 5), frame(C, 5));
  sfx(card, "착", at(C, 0.5, 0.06), Math.min(C.w * 0.36, C.h * 0.5), 10);
}

/** 교정 부호 — 동그라미·삭제·삽입 + 수정본 칸 + 승인 도장. 별색 주홍. */
export function proofMarksScene(card) {
  const { A, B, C } = entryGrid(card, card.wide ? 0.64 : 0.58);
  const s = Math.min(A.w, A.h) / 356;
  card.add(diagonalPlate(card, A, { corner: "bl", share: 0.3 }));
  const page = inset(A, A.w * 0.1, A.h * 0.1);
  const cells = miniPanels(page, 2, card.wide ? 3 : 2, 10 * s);
  card.add(paperSheet(page, 1.5, () => cells.map((c) => `<path d="${rectD(c)}" class="p" stroke="${INK}" stroke-width="3"/>`).join("")
    + `<path d="${rectD(cells[1])}" fill="url(#${card.id}hk)" opacity=".45"/>`));
  const mark = at(cells[0], 0.5, 0.5);
  card.add(`<path d="${ellipse(mark[0], mark[1], cells[0].w * 0.42, cells[0].h * 0.36)}" class="o" stroke-width="${n(5 * s)}"/>`);
  const del = cells[2];
  card.add(haloInk(taper([at(del, 0.1, 0.5), at(del, 0.7, 0.48), at(del, 0.86, 0.3), at(del, 0.94, 0.5), at(del, 0.8, 0.62)], { width: 7 * s, start: 0.3, end: 0.4, tip: 0.2 }), 5));
  const caret = cells[cells.length - 1];
  card.add(haloInk(taper([at(caret, 0.3, 0.7), at(caret, 0.5, 0.3), at(caret, 0.7, 0.7)], { width: 8 * s, start: 0.3, end: 0.3, tip: 0.2, smooth: false }), 5));
  card.add(approvalStamp(...at(A, 0.82, 0.74), Math.min(A.w, A.h) * 0.16, -14, (part) => card.spotLayer(part)));
  sfx(card, "탁", at(A, 0.62, 0.02), 92 * s, 9);
  // B: 고치기 전(밑그림), C: 고친 뒤(판 면 + 먹 획).
  card.add(`<path d="${taper([at(B, 0.12, 0.7), at(B, 0.4, 0.4), at(B, 0.7, 0.62), at(B, 0.9, 0.3)], { width: 3, start: 0.5, end: 0.5 })}" class="sk"/>`);
  card.add(`<path d="${taper([at(B, 0.14, 0.62), at(B, 0.42, 0.36), at(B, 0.72, 0.58), at(B, 0.88, 0.26)], { width: 3, start: 0.5, end: 0.5 })}" class="sk"/>`);
  card.add(card.spotLayer(`<path d="${rectD(C)}" class="s"/>`));
  card.add(haloInk(taper([at(C, 0.12, 0.7), at(C, 0.4, 0.4), at(C, 0.7, 0.62), at(C, 0.9, 0.3)], { width: 14 * s, start: 0.12, end: 0.2, tip: 0.2 }), 6));
  card.add(frame(A), frame(B, 5), frame(C, 5));
  card.add(haloInk(brushArrow([[B.x + B.w - 30, B.y + B.h * 0.5], [C.x + 24, C.y + C.h * 0.5]], { width: 10, head: 22 }), 6));
}

/** 회차 자르기 — 긴 세로 원고가 재단선 따라 회차 칸으로 잘려 폰 틀에. 별색 호박. */
export function releaseSlicesScene(card) {
  const { area, wide } = card;
  const s = Math.min(area.w, area.h) / 420;
  card.add(diagonalPlate(card, area, { corner: "tr", share: 0.2, cell: 14 }));
  const strip = wide ? { x: area.x + area.w * 0.06, y: area.y + area.h * 0.04, w: area.w * 0.2, h: area.h * 0.92 } : { x: area.x + area.w * 0.08, y: area.y + area.h * 0.03, w: area.w * 0.3, h: area.h * 0.94 };
  const cuts = [0.33, 0.66];
  const pieces = [0, ...cuts, 1].slice(0, -1).map((t, i) => ({ x: strip.x, y: strip.y + strip.h * t + (i ? 4 : 0), w: strip.w, h: strip.h * ((i < 2 ? cuts[i] : 1) - t) - 4 }));
  pieces.forEach((p, i) => {
    const cells = miniPanels(p, 2, 1, 6 * s);
    card.add(`<path d="${rectD(p)}" class="p" stroke="${INK}" stroke-width="4"/>`);
    card.add(cells.map((c, k) => `<path d="${rectD(c)}" class="${(i + k) % 3 === 1 ? "k" : "p"}" stroke="${INK}" stroke-width="2.4"/>`).join(""));
    card.add(card.spotLayer(`<path d="${rectD(cells[(i + 1) % 2])}" class="s"/>`));
    card.add(badge(p.x + p.w + 18 * s, p.y + 20 * s, i + 1, 13 * s));
  });
  const cutLines = cuts.map((t) => `M${n(strip.x - 26 * s)} ${n(strip.y + strip.h * t + 2)}h${n(strip.w + 52 * s)}`).join("");
  card.add(`<path d="${cutLines}" class="o" stroke-width="2.4" stroke-dasharray="10 6"/>`);
  const phoneW = wide ? area.w * 0.28 : area.w * 0.44;
  const phone = { x: area.x + area.w * (wide ? 0.62 : 0.5), y: area.y + area.h * (wide ? 0.08 : 0.3), w: phoneW, h: phoneW * 1.86 };
  const shell = phoneFrame(phone, s);
  card.add(shell.svg);
  const cells = miniPanels(shell.screen, 3, 1, 6 * s);
  card.add(cells.map((c, k) => `<path d="${rectD(c)}" class="${k === 1 ? "k" : "p"}" stroke="${INK}" stroke-width="2.4"/>`).join(""));
  card.add(card.spotLayer(`<path d="${rectD(cells[0])}" class="s"/>`));
  const from = [strip.x + strip.w + 40 * s, strip.y + strip.h * 0.5];
  card.add(haloInk(brushArrow([from, [phone.x - 60 * s, phone.y + phone.h * 0.46], [phone.x - 16 * s, phone.y + phone.h * 0.4]], { width: 14 * s, head: 28 * s }), 6));
  sfx(card, "착", [phone.x + phone.w * 0.6, phone.y - 20 * s], 86 * s, 10);
}

/** 소재 서랍 — 서랍의 말풍선 견본·톤 카드·배경 칸이 원고로 화살표. 별색 초록. */
export function assetDrawerScene(card) {
  const { area, wide } = card;
  const s = Math.min(area.w, area.h) / 420;
  card.add(diagonalPlate(card, area, { corner: "bl", share: 0.2, cell: 14 }));
  const cab = wide ? { x: area.x + area.w * 0.04, y: area.y + area.h * 0.18, w: area.w * 0.5, h: area.h * 0.74 } : { x: area.x + area.w * 0.06, y: area.y + area.h * 0.46, w: area.w * 0.88, h: area.h * 0.48 };
  const drawer = { x: cab.x + cab.w * 0.06, y: cab.y + cab.h * 0.08, w: cab.w * 0.88, h: cab.h * 0.36 };
  const tray = poly([[drawer.x, drawer.y + drawer.h], [drawer.x + drawer.w, drawer.y + drawer.h], [drawer.x + drawer.w + 30 * s, drawer.y + drawer.h - 90 * s], [drawer.x - 30 * s, drawer.y + drawer.h - 90 * s]]);
  card.add(`<path d="${rectD(cab)}" class="p" stroke="${INK}" stroke-width="5"/><path d="${rectD({ x: cab.x + cab.w * 0.06, y: cab.y + cab.h * 0.58, w: cab.w * 0.88, h: cab.h * 0.34 })}" class="o" stroke-width="4"/>`);
  card.add(`<path d="${tray}" class="k"/><path d="${rectD(drawer)}" class="p" stroke="${INK}" stroke-width="5"/><path d="${rectD({ x: drawer.x + drawer.w * 0.4, y: drawer.y + drawer.h * 0.4, w: drawer.w * 0.2, h: 10 * s })}" class="k"/>`);
  const itemY = drawer.y + drawer.h - 96 * s;
  const items = [drawer.x + drawer.w * 0.18, drawer.x + drawer.w * 0.5, drawer.x + drawer.w * 0.82];
  card.add(balloon({ cx: items[0], cy: itemY, rx: 34 * s, ry: 22 * s, tail: [items[0] - 10 * s, itemY + 34 * s], stroke: 3 }));
  const tone = { x: items[1] - 30 * s, y: itemY - 30 * s, w: 60 * s, h: 50 * s };
  card.add(`<path d="${rectD(tone)}" class="p" stroke="${INK}" stroke-width="3"/>${halftone(card, { rect: tone, cell: 7, cls: "dk", radius: (u) => 1 + u * 2.6 })}`);
  const bg = { x: items[2] - 32 * s, y: itemY - 30 * s, w: 64 * s, h: 50 * s };
  card.add(card.spotLayer(`<path d="${rectD(bg)}" class="s"/>`), `<path d="${rectD(bg)}M${n(bg.x)} ${n(bg.y + bg.h)}L${n(bg.x + bg.w * 0.5)} ${n(bg.y + bg.h * 0.4)}L${n(bg.x + bg.w)} ${n(bg.y + bg.h)}" class="o" stroke-width="3"/>`);
  const page = wide ? { x: area.x + area.w * 0.66, y: area.y + area.h * 0.06, w: area.w * 0.3, h: area.h * 0.62 } : { x: area.x + area.w * 0.5, y: area.y + area.h * 0.03, w: area.w * 0.44, h: area.h * 0.36 };
  const cells = miniPanels(page, 3, 2, 6 * s);
  card.add(paperSheet(page, 2.5, () => cells.map((c) => `<path d="${rectD(c)}" class="p" stroke="${INK}" stroke-width="2.6"/>`).join("") + card.spotLayer(`<path d="${rectD(cells[3])}" class="s"/>`)));
  const arrow = wide
    ? [[items[2] + 10 * s, itemY - 50 * s], [(items[2] + page.x) / 2, Math.min(itemY, page.y + page.h * 0.6) - 70 * s], [page.x - 20 * s, page.y + page.h * 0.6 - 10 * s]]
    : [[items[0], itemY - 40 * s], [area.x + area.w * 0.2, page.y + page.h * 0.5], [page.x - 18 * s, page.y + page.h * 0.42]];
  card.add(haloInk(brushArrow(arrow, { width: 12 * s, head: 24 * s }), 6));
  sfx(card, "착", wide ? [page.x + page.w * 0.5, page.y + page.h + 22 * s] : [area.x + area.w * 0.06, area.y + area.h * 0.06], 84 * s, 8);
}
