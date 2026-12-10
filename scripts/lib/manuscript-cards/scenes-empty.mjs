// 빈 원고 — 원인마다 다른 빈 화면 그림(480×360). 판은 호출 구역을 따라 다섯 벌로 굽는다.
// 찾기 = 흰 컷 위 돋보기 + "텅" · 서재 = 재단선만 있는 빈 칸 셋 · 알림 = 글이 빈 말풍선
// 일반 = 밑그림 점선 첫 칸 + 펜대·G펜촉·먹 방울 · 연결 = 칸새 화살표가 끊김 + "툭" · 다 끝냄 = 먹으로 찬 칸 셋 + "착" 도장
import { at, ellipse, n, poly, rectD, taper } from "./geometry.mjs";
import { balloon, ellipsisDots } from "./balloons.mjs";
import { approvalStamp, magnifier, phoneFrame } from "./objects.mjs";
import { INK, PAPER, brushArrow, frame, halftone, lettering } from "./print.mjs";
import { miniPanels } from "./scenes-workflow.mjs";
import { haloInk, rowCells } from "./stage.mjs";

export const EMPTY_CAUSES = [
  { id: "search", alt: { ko: "흰 컷 위 돋보기와 효과음 텅", en: "A magnifier over a blank panel" } },
  { id: "library", alt: { ko: "재단선만 있는 빈 칸 셋", en: "Three empty slots marked only by crop marks" } },
  { id: "notifications", alt: { ko: "글이 비어 있는 말풍선", en: "An empty speech balloon" } },
  { id: "generic", alt: { ko: "밑그림 점선 첫 칸과 펜촉, 먹 방울", en: "A dotted first panel with a nib and an ink drop" } },
  { id: "connection", alt: { ko: "칸 사이 화살표가 끊긴 장면", en: "An arrow broken between two panels" } },
  { id: "done", alt: { ko: "먹으로 찬 칸 셋과 확인 도장", en: "Three inked panels with a check stamp" } },
];

const spotSfx = (card, text, x, y, size, deg) => card.add(lettering(text, { x, y, size, deg, width: 17, outline: 6, wrap: (part) => card.spotLayer(part) }));

export function emptyScene(card, cause) {
  const P = card.area;
  const clipP = rectD(P);
  if (cause === "search") {
    card.add(card.spotLayer(halftone(card, { rect: P, clipD: clipP, cell: 9, angle: 15, radius: (u, v) => Math.max(0, v - 0.3) * 6.2 })));
    card.add(frame(P, 5));
    card.add(balloon({ cx: 112, cy: 92, rx: 62, ry: 36, tail: [158, 130], stroke: 3.4 }), ellipsisDots(112, 92, 5, 20));
    card.add(magnifier(222, 150, 50, 45));
    spotSfx(card, "텅", 296, 6, 74, 9);
    return;
  }
  if (cause === "library") {
    card.add(card.spotLayer(halftone(card, { rect: P, clipD: clipP, cell: 9, angle: 15, radius: (u, v) => Math.max(0, 0.95 - (u * 0.5 + v * 0.8)) * 6 })));
    const slots = rowCells({ x: P.x + 26, y: P.y + 34, w: P.w - 52, h: P.h - 64 }, 3, 26);
    slots.forEach((slot, i) => {
      const marks = [[slot.x, slot.y, 1, 1], [slot.x + slot.w, slot.y, -1, 1], [slot.x, slot.y + slot.h, 1, -1], [slot.x + slot.w, slot.y + slot.h, -1, -1]]
        .map(([x, y, dx, dy]) => `M${n(x - dx * 6)} ${n(y)}h${n(-dx * 12)}M${n(x)} ${n(y - dy * 6)}v${n(-dy * 12)}`).join("");
      card.add(`<path d="${rectD(slot)}" class="p"/><path d="${rectD(slot)}" class="sk" stroke-width="1.8" stroke-dasharray="5 4"/><path d="${marks}" class="o" stroke-width="2.2"/>`);
      if (i === 1) card.add(card.spotLayer(`<path d="M${n(slot.x + slot.w * 0.62)} ${n(slot.y - 8)}V${n(slot.y + 52)}l10 -10l10 10V${n(slot.y - 8)}Z" class="s"/>`), `<path d="M${n(slot.x + slot.w * 0.62)} ${n(slot.y - 8)}V${n(slot.y + 52)}l10 -10l10 10V${n(slot.y - 8)}" class="o" stroke-width="2.6"/>`);
    });
    card.add(frame(P, 5));
    return;
  }
  if (cause === "notifications") {
    card.add(card.spotLayer(halftone(card, { rect: P, clipD: clipP, cell: 9, angle: 15, radius: (u, v) => Math.max(0, Math.hypot(u - 0.5, v - 0.45) * 1.5 - 0.18) * 6.6 })));
    card.add(frame(P, 5));
    card.add(balloon({ cx: 200, cy: 128, rx: 118, ry: 68, tail: [140, 238], stroke: 4.4 }));
    card.add(`<path d="M132 112h132M132 138h96" class="sk" stroke-width="3" stroke-dasharray="2 9"/>`);
    return;
  }
  if (cause === "generic") {
    card.add(card.spotLayer(halftone(card, { rect: P, clipD: clipP, cell: 9, angle: 15, radius: (u, v) => Math.max(0, 0.9 - Math.hypot(u, v - 1) * 1.15) * 7 })));
    const sketch = [[54, 54, 150, 92], [214, 54, 130, 92], [54, 158, 290, 80]];
    sketch.forEach(([x, y, w, h], i) => card.add(`<path d="${rectD({ x, y, w, h })}" class="sk" stroke-width="2"${i === 0 ? "" : ' stroke-dasharray="6 5"'}/>`));
    card.add(`<path d="M60 130c22-20 52-26 92-14" class="sk" stroke-width="1.6"/>`);
    card.add(frame(P, 5));
    const holder = taper([[300, 30], [342, -8]], { width: 30, start: 0.02, end: 0.02, tip: 0.92, smooth: false });
    const nib = [[176, 158], [222, 96], [236, 76], [262, 58], [286, 78], [272, 104], [250, 118], [184, 164]];
    card.add(`<path d="${holder}" class="k"/><path d="${taper([[266, 62], [302, 28]], { width: 34, start: 0.02, end: 0.02, tip: 0.95, smooth: false })}" class="p" stroke="${INK}" stroke-width="3"/>`);
    card.add(`<path d="${poly(nib)}" class="p" stroke="${INK}" stroke-width="3.2" stroke-linejoin="round"/><path d="M180 160L238 98" class="o" stroke-width="2.2"/><path d="${ellipse(242, 93, 5, 5)}" class="k"/>`);
    card.add(`<path d="${taper([[176, 160], [168, 172], [166, 184]], { width: 10, start: 0.3, end: 0.45 })}${ellipse(164, 196, 7, 8)}" class="k"/>`);
    return;
  }
  if (cause === "connection") {
    const [left, right] = rowCells(P, 2, 40);
    card.add(card.spotLayer(`<path d="${rectD(left)}" class="s"/>`));
    card.add(halftone(card, { rect: right, cell: 9, cls: "dk", radius: (u) => Math.max(0, 0.7 - u) * 4 }));
    card.add(frame(left, 5), frame(right, 5));
    const y = P.y + P.h * 0.52;
    card.add(haloInk(taper([[left.x + left.w * 0.4, y + 6], [left.x + left.w + 12, y - 2]], { width: 14, start: 0.4, end: 0.1, smooth: false }), 6));
    card.add(haloInk(poly([[left.x + left.w + 12, y - 10], [left.x + left.w + 20, y - 1], [left.x + left.w + 13, y + 7]]), 4));
    card.add(haloInk(brushArrow([[right.x - 6, y + 14], [right.x + right.w * 0.5, y + 10]], { width: 14, head: 26 }), 6));
    card.add(`<path d="M${n(left.x + left.w + 22)} ${n(y - 30)}l8 14l-10 10l9 14" class="o" stroke-width="3"/>`);
    spotSfx(card, "툭", left.x + left.w - 40, P.y - 18, 72, -8);
    return;
  }
  // done — 칸 셋이 먹으로 차고 확인 도장.
  const cells = rowCells({ x: P.x + 14, y: P.y + 30, w: P.w - 28, h: P.h - 60 }, 3, 14);
  cells.forEach((cell, i) => {
    card.add(`<path d="${rectD(cell)}" class="${i === 1 ? "p" : "k"}"/>`);
    if (i === 1) card.add(card.spotLayer(`<path d="${rectD(cell)}" class="s"/>`), halftone(card, { rect: cell, cell: 8, cls: "dk", radius: (u, v) => 1 + v * 2 }));
    else card.add(`<path d="${taper([at(cell, 0.15, 0.7), at(cell, 0.5, 0.4), at(cell, 0.85, 0.55)], { width: 8, start: 0.3, end: 0.3 })}" class="p"/>`);
    card.add(frame(cell, 4));
  });
  card.add(frame(P, 5));
  card.add(approvalStamp(318, 226, 44, -14, (part) => card.spotLayer(part)));
  spotSfx(card, "착", 268, 4, 70, 8);
}

/** 빈 업로드 — 원고 몇 장이 독자 폰 틀로 미끄러져 들어감 + 지시선 자리 셋. 별색 호박. */
export function uploadEmptyScene(card) {
  const P = card.area;
  card.add(card.spotLayer(halftone(card, { rect: P, cell: 9, angle: 15, radius: (u, v) => Math.max(0, u * 0.9 - v * 0.3 - 0.1) * 6.6 })));
  card.add(frame(P, 5));
  const phone = { x: 236, y: 48, w: 104, h: 196 };
  const shell = phoneFrame(phone, 0.9);
  const pages = [[64, 86, -8], [92, 104, -4], [122, 120, 0]];
  pages.forEach(([x, y, deg], i) => {
    const r = { x, y, w: 84, h: 112 };
    const c = at(r, 0.5, 0.5);
    const cells = miniPanels(r, 3, 1, 4);
    card.add(`<g transform="rotate(${deg} ${n(c[0])} ${n(c[1])})"><path d="${rectD(r)}" class="p" stroke="${INK}" stroke-width="3"/>${cells.map((cell, k) => `<path d="${rectD(cell)}" class="${k === i % 3 ? "k" : "p"}" stroke="${INK}" stroke-width="1.8"/>`).join("")}${i === 2 ? card.spotLayer(`<path d="${rectD(cells[0])}" class="s"/>`) : ""}</g>`);
  });
  card.add(shell.svg);
  const screenCells = miniPanels(shell.screen, 3, 1, 4);
  card.add(screenCells.map((cell, k) => `<path d="${rectD(cell)}" class="${k === 1 ? "k" : "p"}" stroke="${INK}" stroke-width="1.8"/>`).join(""), card.spotLayer(`<path d="${rectD(screenCells[0])}" class="s"/>`));
  card.add(haloInk(brushArrow([[196, 150], [222, 140]], { width: 9, head: 16 }), 5));
  // 지시선 — 먹 가는 선 + 끝 점. 글은 이름표 자리.
  const leaders = [
    { from: [340, 86], to: [356, 60], id: "width", ko: "최대 1600px", en: "Up to 1600px" },
    { from: [336, 170], to: [358, 182], id: "format", ko: "WebP 형식", en: "WebP" },
    { from: [106, 210], to: [84, 238], id: "cover", ko: "3:4 표지", en: "3:4 cover" },
  ];
  card.add(`<path d="${leaders.map(({ from, to }) => `M${from[0]} ${from[1]}L${to[0]} ${to[1]}`).join("")}" class="o" stroke-width="1.4"/><path d="${leaders.map(({ from }) => ellipse(from[0], from[1], 3, 3)).join("")}" class="k" stroke="${PAPER}" stroke-width="1.5"/>`);
  leaders.forEach(({ to, id, ko, en }) => card.slot(id, to, { ko, en, anchor: to[0] > 200 ? "start" : "end", base: to[1] < 100 ? "bottom" : "top" }));
}
