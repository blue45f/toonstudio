// 그리기 계열 장면 — 펜이 컷 안에 굵은 획을 긋는 한 컷(draw), 붓이 원고를 채우는 페이지(create).
import { at, capsule, ellipse, n, poly, smoothPoints, taper } from "./geometry.mjs";
import { BALLOON_MAX_CHARS } from "./labels.mjs";
import { INK, PAPER, balloon, focusLines, frame, halftone, lettering, rectD, solid } from "./print.mjs";

const GUTTER = 14;

/** 위 큰 컷 + 아래 작은 컷 둘. */
function pageGrid(card, mainShare) {
  const { area, wide } = card;
  const mainH = Math.round(area.h * mainShare);
  const A = { x: area.x, y: area.y, w: area.w, h: mainH };
  const lowY = area.y + mainH + GUTTER;
  const lowH = area.y + area.h - lowY;
  const bw = Math.round((area.w - GUTTER) * (wide ? 0.47 : 0.48));
  return {
    A,
    B: { x: area.x, y: lowY, w: bw, h: lowH },
    C: { x: area.x + bw + GUTTER, y: lowY, w: area.w - bw - GUTTER, h: lowH },
  };
}

/** G펜 — 펜촉(종이색·먹 테두리) + 촉꽂이 띠 + 대(먹). tip 에서 angle 방향으로 뻗는다. */
export function gPen(card, tip, angle, scale, reach = 330) {
  const along = (d, side = 0) => {
    const a = (angle * Math.PI) / 180;
    return [tip[0] + Math.cos(a) * d - Math.sin(a) * side, tip[1] + Math.sin(a) * d + Math.cos(a) * side];
  };
  const s = scale;
  const nib = poly([tip, along(30 * s, -9 * s), along(74 * s, -17 * s), along(78 * s, 17 * s), along(30 * s, 9 * s)]);
  const band = poly([along(72 * s, -19 * s), along(98 * s, -20 * s), along(98 * s, 20 * s), along(72 * s, 19 * s)]);
  const holder = capsule(along(96 * s), along(reach * s), 34 * s, 40 * s);
  const shade = poly([tip, along(74 * s, -17 * s), along(78 * s, 0), along(30 * s, 0)]);
  const slit = `M${n(tip[0])} ${n(tip[1])}L${n(along(44 * s)[0])} ${n(along(44 * s)[1])}`;
  const hole = ellipse(...along(48 * s), 4 * s, 4 * s);
  return `<path d="${holder}" class="k"/>`
    + `<path d="${capsule(along(130 * s, -8 * s), along((reach - 30) * s, -10 * s), 5 * s, 6 * s)}" class="p" opacity=".35"/>`
    + `<path d="${band}" class="p" stroke="${INK}" stroke-width="${n(4 * s)}" stroke-linejoin="round"/>`
    + `<path d="${nib}" class="p" stroke="${INK}" stroke-width="${n(4.5 * s)}" stroke-linejoin="round"/>`
    + `<path d="${shade}" fill="url(#${card.id}tk)"/>`
    + `<path d="${slit}${hole}" class="o" stroke-width="${n(3 * s)}"/>`;
}

/** 번쩍임 — 뾰족한 별꼴. */
export function burst([cx, cy], r, points, turn = 0) {
  const ring = [];
  for (let i = 0; i < points * 2; i += 1) {
    const a = ((i / (points * 2)) + turn / points) * Math.PI * 2;
    const k = i % 2 === 0 ? 1 : 0.42;
    ring.push([cx + Math.cos(a) * r * k, cy + Math.sin(a) * r * k]);
  }
  return poly(ring);
}

/** 그리기 — 펜이 굵은 획을 긋고, 말풍선이 컷 밖에서 튀어 들어온다. 별색 주홍. */
export function drawScene(card) {
  const { A, B, C } = pageGrid(card, card.wide ? 0.71 : 0.6);
  const s = Math.min(A.w, A.h) / 356;
  const split = (v) => 0.46 + 0.14 * v;
  const aClip = card.clip(rectD(A));
  // 별색: 컷의 오른쪽 절반을 납작하게 깔고, 경계에서 망점으로 번진다.
  const flat = poly([at(A, split(0), 0), at(A, 1, 0), at(A, 1, 1), at(A, split(1), 1)]);
  card.add(card.spotLayer(`<path d="${flat}" class="s"/>`
    + halftone(card, { rect: A, cell: 12, radius: (u, v) => Math.max(0, Math.min(1, (u - (split(v) - 0.27)) / 0.27)) * 9 })));
  // 먹: 펜 끝을 향한 집중선.
  const tip = at(A, card.wide ? 0.69 : 0.7, card.wide ? 0.33 : 0.3);
  card.add(`<g clip-path="url(#${aClip})"><path d="${focusLines(card, { cx: tip[0], cy: tip[1], rx: A.w * 0.2, ry: A.h * 0.3, count: 76, wMin: 1.5, wMax: 7 })}" class="k"/></g>`);
  // 굵은 먹 획 — 종이색 테두리로 집중선과 떨어진다.
  const stroke = taper([
    at(A, 0.05, 0.9), at(A, 0.17, 0.78), at(A, 0.31, 0.71), at(A, 0.45, 0.64), at(A, 0.57, 0.51), tip,
  ], { width: 46 * s, start: 0.12, end: 0.14, tip: 0.18 });
  card.add(`<path d="${stroke}" class="k" stroke="${PAPER}" stroke-width="${n(12 * s)}" paint-order="stroke" stroke-linejoin="round"/>`);
  // 효과음 '쓱' — 종이 쪽 왼쪽 위.
  card.add(lettering("쓱", { x: A.x + A.w * 0.07, y: A.y + A.h * 0.1, size: 124 * s, deg: -9, width: 10.5, outline: 6 * s, wrap: (part) => card.spotLayer(part) }));
  // 작은 컷 B: 먹칠 + 종이색 속도선.
  const speed = [];
  for (let i = 0; i < 11; i += 1) {
    const y = B.y + B.h * (0.12 + i * 0.075) + card.random() * 6;
    const x0 = B.x + B.w * (0.05 + card.random() * 0.3);
    speed.push(taper([[x0, y], [B.x + B.w * 0.98, y + 2]], { width: 3 + card.random() * 6, start: 0.6, end: 0.05, smooth: false }));
  }
  const bClip = card.clip(rectD(B));
  card.add(`<path d="${rectD(B)}" class="k"/><g clip-path="url(#${bClip})"><path d="${speed.join("")}" class="p"/></g>`);
  const flash = at(B, 0.78, 0.5);
  const fr = Math.min(B.w, B.h) * 0.3;
  card.add(`<path d="${burst(flash, fr, 9)}" class="p"/>`);
  card.add(card.spotLayer(`<path d="${burst(flash, fr * 0.62, 9, 0.2)}" class="s"/>`));
  // 작은 컷 C: 주홍 면 + 먹 망점 + '!'.
  card.add(card.spotLayer(`<path d="${rectD(C)}" class="s"/>`));
  card.add(halftone(card, { rect: C, cell: 11, cls: "dk", radius: (u) => Math.max(0, u - 0.45) * 7 }));
  const bang = Math.min(C.w, C.h) * 0.62;
  card.add(lettering("!", { x: C.x + C.w * 0.3 - bang * 0.5, y: C.y + (C.h - bang) / 2, size: bang, deg: 8, width: 15, outline: 6, fill: "p" }));
  card.add(frame(A), frame(B), frame(C));
  // 컷을 뚫고 나온 펜과, 컷 밖 화자의 말풍선.
  card.add(gPen(card, tip, card.wide ? -38 : -52, s * 0.9, card.wide ? 330 : 250));
  const bc = at(A, card.wide ? 0.83 : 0.74, card.wide ? 0.74 : 0.76);
  card.add(balloon({ cx: bc[0], cy: bc[1], rx: 92 * s, ry: 58 * s, tail: [A.x + A.w + 26, bc[1] + 52 * s], stroke: 4.5 }));
  card.slot("say", bc, { ko: "좋아!", en: "Nice!", maxChars: BALLOON_MAX_CHARS, tone: "head" });
}

/** 붓 — 손잡이(종이색·먹 테두리) + 먹을 머금은 붓털. tip 에서 angle 방향. */
export function inkBrush(tip, angle, s) {
  const along = (d, side = 0) => {
    const a = (angle * Math.PI) / 180;
    return [tip[0] + Math.cos(a) * d - Math.sin(a) * side, tip[1] + Math.sin(a) * d + Math.cos(a) * side];
  };
  const hair = `M${n(tip[0])} ${n(tip[1])}Q${n(along(30 * s, -16 * s)[0])} ${n(along(30 * s, -16 * s)[1])} ${n(along(70 * s, -15 * s)[0])} ${n(along(70 * s, -15 * s)[1])}L${n(along(70 * s, 15 * s)[0])} ${n(along(70 * s, 15 * s)[1])}Q${n(along(30 * s, 16 * s)[0])} ${n(along(30 * s, 16 * s)[1])} ${n(tip[0])} ${n(tip[1])}Z`;
  const ferrule = poly([along(68 * s, -17 * s), along(96 * s, -15 * s), along(96 * s, 15 * s), along(68 * s, 17 * s)]);
  const handle = capsule(along(94 * s), along(300 * s), 26 * s, 22 * s);
  const rings = `M${n(along(120 * s, -12 * s)[0])} ${n(along(120 * s, -12 * s)[1])}L${n(along(120 * s, 12 * s)[0])} ${n(along(120 * s, 12 * s)[1])}M${n(along(128 * s, -12 * s)[0])} ${n(along(128 * s, -12 * s)[1])}L${n(along(128 * s, 12 * s)[0])} ${n(along(128 * s, 12 * s)[1])}`;
  return `<path d="${handle}" class="p" stroke="${INK}" stroke-width="${n(4 * s)}"/><path d="${rings}" class="o" stroke-width="${n(3 * s)}"/>`
    + `<path d="${ferrule}" class="k"/><path d="${hair}" class="k"/>`;
}

/** 먹 튐 — 둥근 덩어리에서 가는 줄기가 뻗고 둘레에 방울이 튄다. */
export function inkSplash(card, [cx, cy], r) {
  const ring = [];
  for (let i = 0; i < 16; i += 1) {
    const a = (i / 16) * Math.PI * 2;
    const k = 0.84 + card.random() * 0.26;
    ring.push([cx + Math.cos(a) * r * k, cy + Math.sin(a) * r * k * 0.9]);
  }
  const outline = smoothPoints([...ring, ring[0], ring[1], ring[2]], 5).slice(5, -5);
  const parts = [`M${outline.map(([x, y]) => `${n(x)} ${n(y)}`).join("L")}Z`];
  for (let i = 0; i < 7; i += 1) {
    const a = (i / 7) * Math.PI * 2 + card.random() * 0.5;
    const len = r * (0.9 + card.random() * 0.8);
    const from = [cx + Math.cos(a) * r * 0.7, cy + Math.sin(a) * r * 0.63];
    const to = [cx + Math.cos(a) * (r + len), cy + Math.sin(a) * (r + len) * 0.9];
    parts.push(taper([from, to], { width: r * (0.18 + card.random() * 0.12), start: 0, end: 0.9, tip: 0.1, smooth: false }));
    parts.push(ellipse(to[0] + Math.cos(a) * r * 0.22, to[1] + Math.sin(a) * r * 0.2, r * 0.09, r * 0.09));
  }
  for (let i = 0; i < 6; i += 1) {
    const a = card.random() * Math.PI * 2;
    const d = r * (1.5 + card.random() * 0.9);
    const rr = r * (0.04 + card.random() * 0.07);
    parts.push(ellipse(cx + Math.cos(a) * d, cy + Math.sin(a) * d * 0.9, rr, rr));
  }
  return parts.join("");
}

/** 만들기 — 붓이 원고 한 장을 채워 가는 페이지. 별색 주홍. */
export function createScene(card) {
  const { A, B, C } = pageGrid(card, card.wide ? 0.56 : 0.5);
  const s = Math.min(A.w, A.h) / 280;
  // 위 컷: 주홍 망점이 위에서 짙게 내려오고, 먹 튐에 '탁!'.
  card.add(card.spotLayer(halftone(card, { rect: A, cell: 13, angle: 30, radius: (u, v) => Math.max(0, 1.08 - v * 1.05) * 10 })));
  const splash = at(A, card.wide ? 0.34 : 0.38, 0.56);
  card.add(solid(inkSplash(card, splash, Math.min(A.w, A.h) * 0.17), 'class="k"'));
  const bang = card.wide ? 128 * s : A.w * 0.3;
  card.add(lettering("탁", { x: A.x + A.w * (card.wide ? 0.6 : 0.5), y: A.y + A.h * 0.16, size: bang, deg: 7, width: 11.5, outline: 6 * s, fill: "p" }));
  card.add(lettering("!", { x: A.x + A.w * (card.wide ? 0.83 : 0.8), y: A.y + A.h * 0.2, size: bang * 0.92, deg: 12, width: 13, outline: 6 * s, fill: "p" }));
  // 아래 왼쪽 컷: 빗금 바탕 위로 붓이 지나간 자리.
  const bClip = card.clip(rectD(B));
  const trail = taper([at(B, 0.06, 0.78), at(B, 0.3, 0.62), at(B, 0.55, 0.58), at(B, 0.7, 0.46)], { width: 30 * s, start: 0.1, end: 0.08, tip: 0.3 });
  card.add(`<g clip-path="url(#${bClip})"><path d="${rectD(B)}" fill="url(#${card.id}hk)" opacity=".5"/></g>`);
  card.add(`<path d="${trail}" class="k" stroke="${PAPER}" stroke-width="${n(10 * s)}" paint-order="stroke"/>`);
  // 아래 오른쪽 컷: 주홍 면에 '다 됐다!' 말풍선.
  card.add(card.spotLayer(`<path d="${rectD(C)}" class="s"/>`));
  const cClip = card.clip(rectD(C));
  const cc = at(C, 0.5, 0.5);
  card.add(`<g clip-path="url(#${cClip})"><path d="${focusLines(card, { cx: cc[0], cy: cc[1], rx: C.w * 0.36, ry: C.h * 0.34, count: 48, wMin: 1.2, wMax: 4.5 })}" class="k"/></g>`);
  card.add(frame(A), frame(B), frame(C));
  const say = [cc[0], cc[1] - C.h * 0.04];
  card.add(balloon({ cx: say[0], cy: say[1], rx: Math.min(C.w * 0.4, 118 * s), ry: Math.min(C.h * 0.27, 52 * s), tail: at(C, 0.2, 0.92), stroke: 4 }));
  card.slot("say", say, { ko: "다 됐다!", en: "Done!", maxChars: BALLOON_MAX_CHARS, tone: "head" });
  card.add(inkBrush(at(B, 0.7, 0.46), card.wide ? -52 : -58, s * 0.95));
}
