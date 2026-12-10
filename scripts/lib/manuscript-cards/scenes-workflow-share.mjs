// 작업 흐름 진입 그림 2 — 후보 셋·버전 더미·사용권 도장·표지 벽.
import { at, inset, n, rectD } from "./geometry.mjs";
import { balloon } from "./balloons.mjs";
import { approvalStamp, checkbox, pushpin } from "./objects.mjs";
import { INK, badge, brushArrow } from "./print.mjs";
import { miniPanels, paperSheet, sfx } from "./scenes-workflow.mjs";
import { diagonalPlate, inkTone, focusIn, haloInk, rowCells, columnCells, GUTTER } from "./stage.mjs";

/** 후보 셋 — 생각 꼴 쪽지 셋 중 하나에 도장(고르는 것은 사람). 별색 파랑. */
export function threeCandidatesScene(card) {
  const { area, wide } = card;
  const s = Math.min(area.w, area.h) / 420;
  card.add(diagonalPlate(card, area, { corner: "tr", share: 0.2, cell: 14 }));
  const slots = wide ? rowCells(inset(area, 10, area.h * 0.16), 3, 28) : columnCells(inset(area, area.w * 0.12, 18), 3, 26);
  slots.forEach((slot, index) => {
    const c = at(slot, 0.5, 0.5);
    const rx = slot.w * (wide ? 0.46 : 0.4);
    const ry = slot.h * (wide ? 0.34 : 0.4);
    card.add(balloon({ cx: c[0], cy: c[1], rx, ry, tail: wide ? [c[0] + rx * 0.3, slot.y + slot.h + 30 * s] : [slot.x + slot.w + 26 * s, c[1] + ry * 0.6], shape: "thought", stroke: 3.4, random: card.random }));
    const mini = { x: c[0] - rx * 0.46, y: c[1] - ry * 0.4, w: rx * 0.92, h: ry * 0.8 };
    const sketch = index === 1
      ? `<path d="${rectD(mini)}" class="o" stroke-width="3"/>`
      : `<path d="${rectD(mini)}" class="sk" stroke-width="2.4" stroke-dasharray="6 5"/>`;
    card.add(sketch, `<path d="M${n(mini.x + mini.w * 0.1)} ${n(mini.y + mini.h * 0.75)}Q${n(mini.x + mini.w * 0.45)} ${n(mini.y + mini.h * (0.2 + index * 0.18))} ${n(mini.x + mini.w * 0.9)} ${n(mini.y + mini.h * 0.6)}" class="${index === 1 ? "o" : "sk"}" stroke-width="${index === 1 ? 5 : 3}"/>`);
    if (index === 1) card.add(card.spotLayer(`<path d="${rectD({ x: mini.x, y: mini.y + mini.h * 0.62, w: mini.w, h: mini.h * 0.38 })}" class="s"/>`));
    card.add(badge(slot.x + 18 * s, slot.y + 18 * s, index + 1, 13 * s));
  });
  const chosen = slots[1];
  card.add(approvalStamp(...at(chosen, wide ? 0.74 : 0.82, wide ? 0.78 : 0.7), Math.min(chosen.w, chosen.h) * 0.22, -16, (part) => card.spotLayer(part)));
  sfx(card, "탁", at(chosen, wide ? 0.62 : 0.78, wide ? 0.0 : 0.0), 78 * s, 10);
}

/** 버전 더미 — 시간순 겹친 판 넷 + 되감기 붓 화살표 + 고른 판 핀. 별색 파랑. */
export function versionStackScene(card) {
  const { area, wide } = card;
  const s = Math.min(area.w, area.h) / 420;
  card.add(diagonalPlate(card, area, { corner: "bl", share: 0.2, cell: 14 }));
  const w = area.w * (wide ? 0.42 : 0.62);
  const h = area.h * (wide ? 0.58 : 0.44);
  const step = wide ? [area.w * 0.1, -area.h * 0.08] : [area.w * 0.08, area.h * 0.1];
  const base = wide ? [area.x + area.w * 0.06, area.y + area.h * 0.36] : [area.x + area.w * 0.06, area.y + area.h * 0.06];
  const sheets = [0, 1, 2, 3].map((i) => ({ x: base[0] + step[0] * i, y: base[1] + step[1] * i, w, h }));
  sheets.forEach((sheet, i) => {
    const cells = miniPanels(sheet, 2, 2, 8 * s);
    card.add(paperSheet(sheet, (i - 1.5) * 1.6, () => cells.map((c, k) => `<path d="${rectD(c)}" class="${k === i % 4 ? "k" : "p"}" stroke="${INK}" stroke-width="2.6"/>`).join("")
      + (i === 1 ? card.spotLayer(`<path d="${rectD(cells[2])}" class="s"/>`) : "")));
    card.add(badge(sheet.x + sheet.w - 18 * s, sheet.y + 18 * s, i + 1, 13 * s));
  });
  const chosen = sheets[1];
  card.add(pushpin(chosen.x + chosen.w * 0.2, chosen.y + 14 * s, 16 * s, (part) => card.spotLayer(part)));
  const top = sheets[3];
  const arc = wide
    ? [[top.x + top.w + 16 * s, top.y + top.h * 0.3], [top.x + top.w + 40 * s, top.y + top.h * 0.9], [chosen.x + chosen.w * 0.9, chosen.y + chosen.h + 40 * s], [chosen.x + chosen.w * 0.5, chosen.y + chosen.h + 26 * s]]
    : [[top.x + top.w + 6 * s, top.y + top.h * 0.6], [top.x + top.w + 20 * s, top.y + top.h + 40 * s], [chosen.x + chosen.w * 0.4, top.y + top.h + 50 * s], [chosen.x + 12 * s, top.y + top.h + 30 * s]];
  card.add(haloInk(brushArrow(arc, { width: 16 * s, head: 30 * s }), 7));
  sfx(card, "착", wide ? [area.x + area.w * 0.74, area.y + area.h * 0.06] : [area.x + area.w * 0.62, area.y + area.h * 0.8], 84 * s, 8);
}

/** 사용권 도장 — 원고 + 사용권 확인서 체크 칸 셋 + 확인 도장. 별색 초록. */
export function rightsStampScene(card) {
  const { area, wide } = card;
  const s = Math.min(area.w, area.h) / 420;
  card.add(diagonalPlate(card, area, { corner: "tl", share: 0.2, cell: 14 }));
  const page = wide ? { x: area.x + area.w * 0.04, y: area.y + area.h * 0.08, w: area.w * 0.38, h: area.h * 0.84 } : { x: area.x + area.w * 0.06, y: area.y + area.h * 0.04, w: area.w * 0.5, h: area.h * 0.5 };
  const cells = miniPanels(page, 3, 2, 8 * s);
  card.add(paperSheet(page, -2, () => cells.map((c, k) => `<path d="${rectD(c)}" class="${k === 2 ? "k" : "p"}" stroke="${INK}" stroke-width="2.6"/>`).join("") + card.spotLayer(`<path d="${rectD(cells[1])}" class="s"/>`)));
  const sheet = wide ? { x: area.x + area.w * 0.5, y: area.y + area.h * 0.14, w: area.w * 0.44, h: area.h * 0.76 } : { x: area.x + area.w * 0.3, y: area.y + area.h * 0.44, w: area.w * 0.64, h: area.h * 0.5 };
  const box = Math.min(sheet.w, sheet.h) * 0.12;
  card.add(paperSheet(sheet, 2, (r) => [0, 1, 2].map((i) => {
    const y = r.y + r.h * (0.2 + i * 0.24);
    return `${checkbox(r.x + r.w * 0.1, y, box, true)}<path d="M${n(r.x + r.w * 0.1 + box * 1.5)} ${n(y + box * 0.35)}h${n(r.w * 0.6)}M${n(r.x + r.w * 0.1 + box * 1.5)} ${n(y + box * 0.8)}h${n(r.w * 0.4)}" class="o" stroke-width="3" stroke-opacity=".7"/>`;
  }).join("")));
  card.add(approvalStamp(...at(sheet, 0.78, 0.8), Math.min(sheet.w, sheet.h) * 0.2, -18, (part) => card.spotLayer(part)));
  card.add(haloInk(brushArrow(wide ? [[page.x + page.w + 6, page.y + page.h * 0.5], [sheet.x - 16 * s, sheet.y + sheet.h * 0.5]] : [[page.x + page.w * 0.6, page.y + page.h + 6], [sheet.x + 30 * s, sheet.y - 12 * s]], { width: 11 * s, head: 24 * s }), 6));
  sfx(card, "탁", wide ? [sheet.x + sheet.w * 0.55, sheet.y - 30 * s] : [area.x + area.w * 0.66, area.y + area.h * 0.08], 80 * s, 10);
}

/** 표지 벽 — 표지 칸 격자 + 의견 말풍선 셋. 별색 청록. */
export function galleryWallScene(card) {
  const { area, wide } = card;
  const s = Math.min(area.w, area.h) / 420;
  card.add(diagonalPlate(card, area, { corner: "br", share: 0.2, cell: 14 }));
  card.add(focusIn(card, area, at(area, 0.5, 0.5), { spread: 0.46, count: 30, wMax: 3 }));
  const wall = inset(area, area.w * 0.04, area.h * (wide ? 0.16 : 0.1));
  const cols = wide ? 4 : 3;
  const rows = wide ? 2 : 3;
  const cw = (wall.w - GUTTER * 2 * (cols - 1)) / cols;
  const ch = (wall.h - GUTTER * 2 * (rows - 1)) / rows;
  let k = 0;
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const cover = { x: wall.x + c * (cw + GUTTER * 2), y: wall.y + r * (ch + GUTTER * 2), w: cw, h: ch };
      const mode = k % 3;
      if (mode === 0) card.add(card.spotLayer(`<path d="${rectD(cover)}" class="s"/>`));
      if (mode === 1) card.add(`<path d="${rectD(cover)}" class="k"/>`);
      if (mode === 2) card.add(inkTone(card, rectD(cover), 0.9));
      card.add(`<path d="${rectD(cover)}" class="o" stroke-width="5"/>`);
      card.add(`<path d="${rectD({ x: cover.x + cover.w * 0.14, y: cover.y + cover.h * 0.12, w: cover.w * 0.72, h: cover.h * 0.12 })}" class="p" stroke="${INK}" stroke-width="2"/>`);
      k += 1;
    }
  }
  const spots = wide ? [[0.2, 0.08], [0.6, 0.56], [0.86, 0.12]] : [[0.24, 0.06], [0.74, 0.4], [0.3, 0.74]];
  spots.forEach(([fx, fy], i) => {
    const c = at(area, fx, fy);
    card.add(balloon({ cx: c[0], cy: c[1], rx: 50 * s, ry: 30 * s, tail: [c[0] + (i % 2 ? -24 : 24) * s, c[1] + 54 * s], stroke: 3.6, shape: i === 1 ? "shout" : "speech", random: card.random }));
  });
  sfx(card, "!", wide ? at(area, 0.42, -0.02) : at(area, 0.78, 0.02), 90 * s, 12);
}
