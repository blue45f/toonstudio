// 판 그림 — 공고판(압정 쪽지 셋 + 직무 도장 + "!"), 공정판(공정판 → 원고 위 핀 말풍선 → 승인 도장).
import { at, inset, n, rectD } from "./geometry.mjs";
import { balloon } from "./balloons.mjs";
import { approvalStamp, pushpin } from "./objects.mjs";
import { INK, badge, frame, halftone } from "./print.mjs";
import { miniPanels, paperSheet, sfx } from "./scenes-workflow.mjs";
import { columnCells, diagonalPlate, inkTone, focusIn, readingChevron, rowCells, GUTTER } from "./stage.mjs";

/** 쪽지 위 손글씨 줄(먹, 읽히지 않는 글 자리). */
function noteLines(rect, rows) {
  return Array.from({ length: rows }, (_, i) => `M${n(rect.x + rect.w * 0.14)} ${n(rect.y + rect.h * (0.34 + i * 0.16))}h${n(rect.w * (i === rows - 1 ? 0.4 : 0.7))}`).join("");
}

/** 공고판 — 압정 꽂힌 공고 쪽지 셋 + 직무 도장 + "!". 별색 청록. */
export function noticeBoardScene(card) {
  const { area, wide } = card;
  const s = Math.min(area.w, area.h) / 420;
  card.add(diagonalPlate(card, area, { corner: "tr", share: 0.2, cell: 14 }));
  const board = inset(area, area.w * 0.06, area.h * 0.08);
  card.add(inkTone(card, rectD(board), 0.7));
  card.add(`<path d="${rectD(board)}" class="o" stroke-width="${n(10 * s)}"/>`);
  const notes = wide
    ? [[0.08, 0.14, 0.26, 0.52, -4], [0.38, 0.22, 0.26, 0.56, 3], [0.68, 0.1, 0.24, 0.48, -2]]
    : [[0.08, 0.08, 0.5, 0.26, -3], [0.4, 0.38, 0.52, 0.26, 3], [0.1, 0.68, 0.48, 0.24, -2]];
  notes.forEach(([fx, fy, fw, fh, deg], i) => {
    const r = { x: board.x + board.w * fx, y: board.y + board.h * fy, w: board.w * fw, h: board.h * fh };
    card.add(paperSheet(r, deg, (rect) => `<path d="${noteLines(rect, 3)}" class="o" stroke-width="${n(4 * s)}"/>`
      + (i === 1 ? card.spotLayer(`<path d="${rectD({ x: rect.x, y: rect.y, w: rect.w, h: rect.h * 0.18 })}" class="s"/>`) : ""), 4));
    card.add(pushpin(r.x + r.w / 2, r.y + 6 * s, 13 * s, (part) => card.spotLayer(part)));
  });
  const stampAt = wide ? at(board, 0.8, 0.78) : at(board, 0.76, 0.84);
  card.add(approvalStamp(...stampAt, Math.min(board.w, board.h) * 0.13, 14, (part) => card.spotLayer(part)));
  sfx(card, "!", wide ? at(area, 0.9, -0.02) : at(area, 0.8, 0.26), 96 * s, 12);
}

/** 공정판 — 공정판 → 원고 위 핀 말풍선 → 승인 도장(세 칸 = 링크 자리). 별색 청록. */
export function productionBoardScene(card) {
  const { area, wide } = card;
  const s = Math.min(area.w, area.h) / 420;
  const cells = wide ? rowCells(area, 3, GUTTER * 2.4) : columnCells(area, 3, GUTTER * 2.4);
  const [k1, k2, k3] = cells;
  // 1: 공정판 — 세 단 기둥에 카드.
  card.add(diagonalPlate(card, k1, { corner: "tl", share: 0.34, cell: 10 }));
  const lanes = rowCells(inset(k1, k1.w * 0.08, k1.h * 0.12), 3, 8 * s);
  lanes.forEach((lane, i) => {
    card.add(`<path d="M${n(lane.x)} ${n(lane.y)}h${n(lane.w)}" class="o" stroke-width="${n(4 * s)}"/>`);
    for (let j = 0; j < 3 - i; j += 1) {
      const c = { x: lane.x + 2, y: lane.y + 12 * s + j * (lane.h * 0.26), w: lane.w - 4, h: lane.h * 0.2 };
      card.add(`<path d="${rectD(c)}" class="p" stroke="${INK}" stroke-width="2.6"/>`);
      if (i === 2) card.add(card.spotLayer(`<path d="${rectD(c)}" class="s"/>`));
    }
  });
  // 2: 원고 위 교정 핀 + 말풍선.
  card.add(focusIn(card, k2, at(k2, 0.5, 0.5), { spread: 0.3, count: 36, wMax: 3 }));
  const page = inset(k2, k2.w * 0.18, k2.h * 0.12);
  card.add(paperSheet(page, -2, () => miniPanels(page, 3, 2, 6 * s).map((c, k) => `<path d="${rectD(c)}" class="${k === 4 ? "k" : "p"}" stroke="${INK}" stroke-width="2.4"/>`).join("")));
  const pin = at(page, 0.7, 0.4);
  card.add(pushpin(...pin, 13 * s, (part) => card.spotLayer(part)));
  card.add(balloon({ cx: pin[0] - page.w * 0.2, cy: pin[1] - page.h * 0.3, rx: page.w * 0.3, ry: page.h * 0.12, tail: [pin[0] - 6 * s, pin[1] - 12 * s], stroke: 3.2 }));
  // 3: 승인 도장.
  card.add(card.spotLayer(`<path d="${rectD(k3)}" class="s"/>`));
  card.add(halftone(card, { rect: k3, cell: 10, cls: "dk", radius: (u, v) => Math.max(0, v - 0.5) * 5 }));
  card.add(approvalStamp(...at(k3, 0.5, 0.52), Math.min(k3.w, k3.h) * 0.28, -12, (part) => part));
  cells.forEach((cell, i) => card.add(frame(cell, 5), badge(cell.x + 20 * s, cell.y + 20 * s, i + 1, 14 * s)));
  card.add(readingChevron(wide ? [k1.x + k1.w + GUTTER * 1.2, k1.y + k1.h / 2] : [k1.x + k1.w / 2, k1.y + k1.h + GUTTER * 1.2], wide));
  card.add(readingChevron(wide ? [k2.x + k2.w + GUTTER * 1.2, k2.y + k2.h / 2] : [k2.x + k2.w / 2, k2.y + k2.h + GUTTER * 1.2], wide));
  const labels = [{ ko: "공정판", en: "Board" }, { ko: "교정", en: "Review" }, { ko: "승인", en: "Approve" }];
  cells.forEach((cell, i) => card.slot(`step-${i + 1}`, [cell.x + cell.w / 2, cell.y + cell.h - 22 * s], { ...labels[i], tone: "head" }));
}
