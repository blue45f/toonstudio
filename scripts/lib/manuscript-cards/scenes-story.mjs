// 이야기 계열 장면 — 줄글이 화살표를 따라 세 컷 콘티가 되는 그림(story), 여섯 칸 콘티(storyboard).
import { at, ellipse, n, poly, taper } from "./geometry.mjs";
import { ellipsisDots } from "./balloons.mjs";
import { BALLOON_MAX_CHARS } from "./labels.mjs";
import { chair } from "./objects.mjs";
import { INK, PAPER, badge, balloon, brushArrow, focusLines, frame, halftone, lettering, rectD } from "./print.mjs";

const GUTTER = 14;

/** 손글씨 줄 — 위아래로 흔들리는 가는 먹 획(글자 대신 "줄글이 있다"만 보인다). */
function scribble(card, x, y, w, amp) {
  const points = [];
  const steps = Math.max(6, Math.round(w / 18));
  for (let i = 0; i <= steps; i += 1) points.push([x + (w * i) / steps, y + (i % 2 === 0 ? -amp : amp) * (0.6 + card.random() * 0.5)]);
  return taper(points, { width: 5.5, start: 0.25, end: 0.35, tip: 0.2 });
}

/** 형광펜 — 살짝 기운 거친 별색 띠. */
function marker(card, x, y, w, h) {
  const j = () => (card.random() - 0.5) * 6;
  return poly([[x + j(), y + j()], [x + w + j(), y - 3 + j()], [x + w + 4 + j(), y + h + j()], [x - 2 + j(), y + h + 3 + j()]]);
}

/** 빗줄기 — 짧게 기운 먹 획. */
function rain(card, rect, count) {
  const strokes = [];
  for (let i = 0; i < count; i += 1) {
    const x = rect.x + card.random() * rect.w;
    const y = rect.y + card.random() * rect.h * 0.78;
    const len = 18 + card.random() * 22;
    strokes.push(taper([[x, y], [x - len * 0.35, y + len]], { width: 3.2, start: 0.4, end: 0.3, smooth: false }));
  }
  return strokes.join("");
}

/** 우체통 — 둥근 머리 몸통 + 기둥 + 투입구 + 반쯤 들어간 편지. */
function mailbox(card, rect) {
  const w = Math.min(rect.w * 0.46, 84);
  const h = w * 1.25;
  const cx = rect.x + rect.w * 0.52;
  const top = rect.y + rect.h * 0.62 - h;
  const body = `M${n(cx - w / 2)} ${n(top + h)}V${n(top + w / 2)}A${n(w / 2)} ${n(w / 2)} 0 0 1 ${n(cx + w / 2)} ${n(top + w / 2)}V${n(top + h)}Z`;
  const post = rectD({ x: cx - w * 0.12, y: top + h, w: w * 0.24, h: rect.y + rect.h * 0.86 - (top + h) });
  const slot = rectD({ x: cx - w * 0.32, y: top + w * 0.62, w: w * 0.64, h: w * 0.09 });
  const letter = { x: cx - w * 0.26, y: top + w * 0.36, w: w * 0.52, h: w * 0.32 };
  return `<path d="${body}${post}" class="k"/><path d="${slot}" class="p"/>`
    + `<g transform="rotate(-8 ${n(letter.x + letter.w / 2)} ${n(letter.y + letter.h / 2)})"><path d="${rectD(letter)}" class="p" stroke="${INK}" stroke-width="3"/>`
    + `<path d="M${n(letter.x)} ${n(letter.y)}L${n(letter.x + letter.w / 2)} ${n(letter.y + letter.h * 0.55)}L${n(letter.x + letter.w)} ${n(letter.y)}" class="o" stroke-width="2.5"/></g>`
    + card.spotLayer(`<path d="${rectD({ x: letter.x + letter.w * 0.66, y: letter.y + letter.h * 0.18, w: letter.w * 0.2, h: letter.h * 0.32 })}" class="s" transform="rotate(-8 ${n(letter.x + letter.w / 2)} ${n(letter.y + letter.h / 2)})"/>`);
}

/** 이야기 — 줄글 몇 줄에 형광펜, 화살표를 따라 세 컷 콘티. 별색 청록. */
export function storyScene(card) {
  const { area, wide } = card;
  const lines = ["비 오는 저녁,", "우체통 앞.", "누가 부른다.", "“여기야!”"];
  const size = wide ? 40 : 36;
  const lead = wide ? 64 : 54;
  const textX = area.x + (wide ? 10 : 12);
  const textY = area.y + (wide ? 70 : 58);
  const marks = [[0, 0, 5.3], [1, 0, 3.05], [3, 0.45, 4.1]];
  card.add(card.spotLayer(`<path d="${marks.map(([row, from, chars]) => marker(card, textX + from * size - 6, textY + row * lead - size * 0.78, chars * size, size * 0.86)).join("")}" class="s"/>`));
  const rules = lines.map((_, row) => `M${textX - 6} ${textY + row * lead + 14}h${wide ? 300 : 470}`).join("");
  card.add(`<path d="${rules}" class="g"/>`);
  // 줄글은 굽지 않는다: 앞 두 줄은 이름표 자리, 뒤 두 줄은 먹 손글씨 줄(읽히지 않는 글 자리).
  card.slot("line1", [textX, textY - size * 0.32], { ko: "비 오는 저녁,", en: "Rainy evening,", anchor: "start", tone: "head" });
  card.slot("line2", [textX, textY + lead - size * 0.32], { ko: "우체통 앞.", en: "At the mailbox", anchor: "start", tone: "head" });
  card.add(`<path d="${lines.slice(2).map((text, index) => scribble(card, textX, textY + (index + 2) * lead - size * 0.3, [...text].length * size * 0.86, size * 0.2)).join("")}" class="k"/>`);
  card.add(card.spotLayer(`<path d="${rectD({ x: textX + size * 4.25, y: textY + 3 * lead - size * 0.82, w: 5, h: size * 0.98 })}" class="s"/>`));
  // 세 컷.
  const panels = [];
  if (wide) {
    const x = area.x + 382;
    const w = area.x + area.w - x;
    const h = (area.h - GUTTER * 2) / 3;
    for (let i = 0; i < 3; i += 1) panels.push({ x, y: area.y + i * (h + GUTTER), w, h });
  } else {
    const y = area.y + 316;
    const h = area.y + area.h - y;
    const w = (area.w - GUTTER * 2) / 3;
    for (let i = 0; i < 3; i += 1) panels.push({ x: area.x + i * (w + GUTTER), y, w, h });
  }
  const [p1, p2, p3] = panels;
  // 1컷: 청록 저녁 하늘 + 빗줄기.
  const sky = { x: p1.x, y: p1.y, w: p1.w, h: p1.h * 0.62 };
  card.add(card.spotLayer(`<path d="${rectD(sky)}" class="s"/>${halftone(card, { rect: { x: p1.x, y: p1.y + p1.h * 0.55, w: p1.w, h: p1.h * 0.45 }, cell: 10, radius: (u, v) => Math.max(0, 1 - v * 1.3) * 7.4 })}`));
  const c1 = card.clip(rectD(p1));
  card.add(`<g clip-path="url(#${c1})"><path d="${rain(card, p1, wide ? 26 : 30)}" class="k"/><path d="M${n(p1.x)} ${n(p1.y + p1.h * 0.84)}h${n(p1.w)}" class="o" stroke-width="4"/>`
    + `<path d="${ellipse(...at(p1, 0.3, 0.92), p1.w * 0.16, 5)}${ellipse(...at(p1, 0.72, 0.94), p1.w * 0.12, 4)}" class="o" stroke-width="3"/></g>`);
  // 2컷: 빗금 벽 + 우체통 + 청록 바닥.
  const c2 = card.clip(rectD(p2));
  card.add(`<g clip-path="url(#${c2})"><path d="${rectD({ x: p2.x, y: p2.y, w: p2.w, h: p2.h * 0.6 })}" fill="url(#${card.id}hk)" opacity=".35"/></g>`);
  card.add(card.spotLayer(`<path d="${rectD({ x: p2.x, y: p2.y + p2.h * 0.6, w: p2.w, h: p2.h * 0.4 })}" class="s"/>`));
  card.add(mailbox(card, p2));
  // 3컷: 청록 망점 + 집중선 + '여기야!'.
  card.add(card.spotLayer(halftone(card, { rect: p3, cell: 11, radius: (u, v) => Math.min(1, Math.hypot(u - 0.5, (v - 0.5) * (p3.h / p3.w)) * 1.9) * 8.2 })));
  const c3 = card.clip(rectD(p3));
  const bc = at(p3, 0.5, 0.52);
  card.add(`<g clip-path="url(#${c3})"><path d="${focusLines(card, { cx: bc[0], cy: bc[1], rx: p3.w * 0.42, ry: p3.h * 0.36, count: 54, wMin: 1, wMax: 4 })}" class="k"/></g>`);
  for (const panel of panels) card.add(frame(panel, 5));
  const rx = Math.min(p3.w * 0.42, 128);
  card.add(card.spotLayer(`<path d="${rectD({ x: bc[0] - rx * 0.9, y: bc[1] - rx * 0.22, w: rx * 1.95, h: rx * 0.62 })}" class="s" transform="rotate(-4 ${n(bc[0])} ${n(bc[1])})"/>`));
  const ry = wide ? Math.min(p3.h * 0.3, rx * 0.5) : rx * 0.62;
  card.add(balloon({ cx: bc[0], cy: bc[1], rx, ry, tail: wide ? at(p3, 0.2, 0.95) : [bc[0] - rx * 0.4, bc[1] + ry + 46], stroke: 4 }));
  card.slot("say", bc, { ko: "여기야!", en: "Over here!", maxChars: BALLOON_MAX_CHARS, tone: "head" });
  card.add(panels.map((panel, index) => badge(panel.x + 20, panel.y + 20, index + 1, 13)).join(""));
  // 줄글 → 콘티 화살표.
  const arrow = wide
    ? brushArrow([[area.x + 40, area.y + 344], [area.x + 140, area.y + 404], [area.x + 262, area.y + 392], [area.x + 336, area.y + 330]], { width: 18, head: 34 })
    : brushArrow([[area.x + 380, area.y + 150], [area.x + 420, area.y + 210], [area.x + 400, area.y + 262]], { width: 16, head: 30 });
  card.add(`<path d="${arrow}" class="k" stroke="${PAPER}" stroke-width="6" paint-order="stroke"/>`);
}

/** 콘티 — 여섯 칸에 번호와 동선 화살표. 별색 주홍, 먹 비중을 높인다. */
export function storyboardScene(card) {
  const { area, wide } = card;
  const cols = wide ? 3 : 2;
  const rows = wide ? 2 : 3;
  const w = (area.w - GUTTER * (cols - 1)) / cols;
  const h = (area.h - GUTTER * (rows - 1)) / rows;
  const cells = [];
  for (let r = 0; r < rows; r += 1) for (let c = 0; c < cols; c += 1) cells.push({ x: area.x + c * (w + GUTTER), y: area.y + r * (h + GUTTER), w, h });
  const clipOf = (rect) => card.clip(rectD(rect));
  const [k1, k2, k3, k4, k5, k6] = cells;
  const spotArrow = (d) => `<path d="${d}" class="k" stroke="${PAPER}" stroke-width="8" stroke-linejoin="round"/>${card.spotLayer(`<path d="${d}" class="s"/>`)}`;
  // 1: 노을 하늘(주홍 면), 종이색 해, 빗금 땅 + 옆으로 훑는 화살표.
  const horizon = k1.y + k1.h * 0.62;
  card.add(card.spotLayer(`<path d="${rectD({ x: k1.x, y: k1.y, w: k1.w, h: horizon - k1.y })}" class="s"/>`));
  card.add(`<path d="${ellipse(...at(k1, 0.66, 0.5), Math.min(w, h) * 0.15, Math.min(w, h) * 0.15)}" class="p"/>`);
  card.add(`<g clip-path="url(#${clipOf(k1)})"><path d="${rectD({ x: k1.x, y: horizon, w: k1.w, h: k1.y + k1.h - horizon })}" fill="url(#${card.id}hk)"/><path d="M${n(k1.x)} ${n(horizon)}h${n(k1.w)}" class="o" stroke-width="4"/></g>`);
  card.add(spotArrow(brushArrow([at(k1, 0.16, 0.82), at(k1, 0.5, 0.8), at(k1, 0.72, 0.81)], { width: 11, head: 22 })));
  // 2: 빈 의자 하나(사람 대신 자리) + 의자로 이어지는 먹 점선 길 + 화살표.
  const seat = at(k2, 0.34, 0.86);
  const cu = Math.min(w, h) / 160;
  card.add(`<path d="M${n(k2.x)} ${n(seat[1])}h${n(k2.w)}" class="o" stroke-width="3"/>`);
  card.add(`<path d="M${n(seat[0] + 34 * cu)} ${n(seat[1] - 4)}Q${n(k2.x + k2.w * 0.62)} ${n(k2.y + k2.h * 0.56)} ${n(k2.x + k2.w * 0.8)} ${n(k2.y + k2.h * 0.5)}" class="o" stroke-width="5" stroke-dasharray="2 11"/>`);
  card.add(spotArrow(brushArrow([at(k2, 0.74, 0.5), at(k2, 0.88, 0.42)], { width: 9, head: 20 })));
  card.add(card.spotLayer(`<path d="${ellipse(seat[0], seat[1] + 2, 44 * cu, 8 * cu)}" class="s"/>`));
  card.add(chair(seat[0], seat[1], cu));
  // 3: 먹칠 클로즈업 + 종이색 집중선 + 모서리에서 들어오는 확대 화살표.
  const c3 = at(k3, 0.5, 0.52);
  card.add(`<path d="${rectD(k3)}" class="k"/><g clip-path="url(#${clipOf(k3)})"><path d="${focusLines(card, { cx: c3[0], cy: c3[1], rx: w * 0.24, ry: h * 0.26, count: 46, wMin: 1, wMax: 5 })}" class="p"/></g>`);
  card.add(card.spotLayer(`<path d="${ellipse(c3[0], c3[1], Math.min(w, h) * 0.13, Math.min(w, h) * 0.13)}" class="s"/>`));
  const zoom = [[0.12, 0.16], [0.88, 0.16], [0.12, 0.88], [0.88, 0.88]].map(([fx, fy]) => {
    const from = at(k3, fx, fy);
    const to = [from[0] + (c3[0] - from[0]) * 0.36, from[1] + (c3[1] - from[1]) * 0.36];
    return brushArrow([from, to], { width: 7, head: 15 });
  }).join("");
  card.add(spotArrow(zoom));
  // 4: 주홍 망점 바탕 + 말풍선 '어?'.
  card.add(card.spotLayer(halftone(card, { rect: k4, cell: 11, radius: (uu, v) => Math.max(0, 1.1 - v * 1.2) * 7.4 })));
  card.add(balloon({ cx: k4.x + w * 0.54, cy: k4.y + h * 0.5, rx: Math.min(w * 0.3, 70), ry: Math.min(h * 0.24, 46), tail: at(k4, 0.3, 0.9), stroke: 4 }));
  card.slot("huh", [k4.x + w * 0.54, k4.y + h * 0.5], { ko: "어?", en: "Huh?", maxChars: BALLOON_MAX_CHARS, tone: "head" });
  // 5: 주홍 면 + 먹 속도선 + '탁'.
  card.add(card.spotLayer(`<path d="${rectD(k5)}" class="s"/>`));
  const speed = [];
  for (let i = 0; i < 9; i += 1) {
    const y = k5.y + k5.h * (0.14 + i * 0.09) + card.random() * 5;
    speed.push(taper([[k5.x + k5.w * (0.04 + card.random() * 0.3), y], [k5.x + k5.w * 0.96, y]], { width: 3 + card.random() * 5, start: 0.65, end: 0.05, smooth: false }));
  }
  card.add(`<g clip-path="url(#${clipOf(k5)})"><path d="${speed.join("")}" class="k"/></g>`);
  card.add(lettering("탁", { x: k5.x + k5.w * 0.3, y: k5.y + k5.h * 0.2, size: Math.min(w, h) * 0.52, deg: -6, width: 12, outline: 5, fill: "p" }));
  // 6: 어두운 빗금 위 작은 말풍선.
  card.add(`<g clip-path="url(#${clipOf(k6)})"><path d="${rectD(k6)}" fill="url(#${card.id}hk)"/></g>`);
  card.add(balloon({ cx: k6.x + w * 0.5, cy: k6.y + h * 0.5, rx: Math.min(w * 0.22, 54), ry: Math.min(h * 0.17, 32), tail: at(k6, 0.68, 0.85), stroke: 4 }));
  card.add(ellipsisDots(k6.x + w * 0.5, k6.y + h * 0.5, 4.5, 14));
  for (const cell of cells) card.add(frame(cell, 5));
  card.add(cells.map((cell, index) => badge(cell.x + 22, cell.y + 22, index + 1, 15)).join(""));
  // 읽는 차례 — 칸 사이 작은 먹 삼각.
  const chevrons = [];
  cells.forEach((cell, index) => {
    const next = cells[index + 1];
    if (!next || next.y !== cell.y) return;
    const c = [cell.x + cell.w + GUTTER / 2, cell.y + cell.h * 0.5];
    chevrons.push(poly([[c[0] - 9, c[1] - 15], [c[0] + 11, c[1]], [c[0] - 9, c[1] + 15]]));
  });
  card.add(`<path d="${chevrons.join("")}" class="k" stroke="${PAPER}" stroke-width="4" paint-order="stroke"/>`);
}
