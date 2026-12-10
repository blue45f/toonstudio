// 장르 컷(480×360) — 인물 없이 소품·배경으로 장르를 읽힌다. 장르마다 판 하나, 망점·집중선·효과음.
import { at, capsule, ellipse, n, poly, rectD, rotate, taper } from "./geometry.mjs";
import { INK, PAPER, focusLines, frame, halftone } from "./print.mjs";
import { burst } from "./scenes-draw.mjs";
import { sfx } from "./scenes-workflow.mjs";
import { diagonalPlate, focusIn, haloInk, verticalTone } from "./stage.mjs";

const finish = (card) => card.add(frame(card.area, 5));

/** 로맨스 — 봉랍 찍힌 편지와 흩날리는 꽃잎. */
function romanceScene(card) {
  const P = card.area;
  card.add(card.spotLayer(halftone(card, { rect: P, cell: 11, angle: 15, radius: (u, v) => Math.max(0, 1 - Math.hypot(u - 0.62, v - 0.46) * 1.6) * 6.4 })));
  const env = { x: P.x + P.w * 0.24, y: P.y + P.h * 0.3, w: P.w * 0.5, h: P.h * 0.46 };
  const c = at(env, 0.5, 0.5);
  card.add(`<g transform="rotate(-7 ${n(c[0])} ${n(c[1])})"><path d="${rectD(env)}" class="p" stroke="${INK}" stroke-width="4"/><path d="M${n(env.x)} ${n(env.y)}L${n(c[0])} ${n(env.y + env.h * 0.56)}L${n(env.x + env.w)} ${n(env.y)}" class="o" stroke-width="4"/>`
    + `${card.spotLayer(`<path d="${ellipse(c[0], env.y + env.h * 0.56, 22, 22)}" class="s"/>`)}<path d="${ellipse(c[0], env.y + env.h * 0.56, 22, 22)}${ellipse(c[0], env.y + env.h * 0.56, 13, 13)}" class="o" stroke-width="3"/></g>`);
  const petals = [];
  for (let i = 0; i < 9; i += 1) {
    const p = [P.x + P.w * (0.08 + card.random() * 0.84), P.y + P.h * (0.06 + card.random() * 0.3 + (i % 3) * 0.2)];
    const tip = rotate([p[0] + 12, p[1]], card.random() * 360, p);
    petals.push(taper([p, tip], { width: 9, start: 0.5, end: 0.5, smooth: false }));
  }
  card.add(`<path d="${petals.join("")}" class="k" stroke="${PAPER}" stroke-width="2" paint-order="stroke"/>`);
  finish(card);
  sfx(card, "착", [P.x + P.w * 0.66, P.y + P.h * 0.56], 64, 8);
}

/** 액션 — 깨진 유리 파편이 튀는 충격점과 집중선. */
function actionScene(card) {
  const P = card.area;
  const hit = at(P, 0.6, 0.46);
  card.add(diagonalPlate(card, P, { corner: "tr", share: 0.3, cell: 12 }));
  card.add(focusIn(card, P, hit, { spread: 0.16, count: 70, wMax: 7 }));
  card.add(`<path d="${burst(hit, 62, 11)}" class="p" stroke="${INK}" stroke-width="4"/>`);
  card.add(card.spotLayer(`<path d="${burst(hit, 34, 9, 0.3)}" class="s"/>`));
  const shards = [];
  for (let i = 0; i < 7; i += 1) {
    const a = (i / 7) * Math.PI * 2 + card.random() * 0.4;
    const d = 84 + card.random() * 40;
    const c = [hit[0] + Math.cos(a) * d, hit[1] + Math.sin(a) * d * 0.8];
    shards.push(poly([c, rotate([c[0] + 16, c[1] + 4], a * 57, c), rotate([c[0] + 4, c[1] + 18], a * 57, c)]));
  }
  card.add(haloInk(shards.join(""), 4));
  finish(card);
  sfx(card, "탁", [P.x + P.w * 0.06, P.y + P.h * 0.06], 86, -10);
}

/** 판타지 — 밤하늘 판 + 초승달 + 탑 실루엣 + 별. */
function fantasyScene(card) {
  const P = card.area;
  const sky = { x: P.x, y: P.y, w: P.w, h: P.h * 0.62 };
  card.add(card.spotLayer(`<path d="${rectD(sky)}" class="s"/>`), verticalTone(card, { x: P.x, y: P.y + P.h * 0.56, w: P.w, h: P.h * 0.3 }, { from: "top" }));
  card.add(`<path d="${ellipse(P.x + P.w * 0.76, P.y + P.h * 0.24, 34, 34)}" class="p"/>`, card.spotLayer(`<path d="${ellipse(P.x + P.w * 0.76 + 14, P.y + P.h * 0.24 - 8, 30, 30)}" class="s"/>`));
  const base = P.y + P.h;
  const towers = [[0.18, 0.3, 0.1], [0.3, 0.46, 0.08], [0.42, 0.22, 0.12]];
  const ink = towers.map(([fx, fy, fw]) => {
    const x = P.x + P.w * fx;
    const top = P.y + P.h * fy;
    const w = P.w * fw;
    return `${rectD({ x, y: top, w, h: base - top })}${poly([[x - 6, top], [x + w / 2, top - w * 1.1], [x + w + 6, top]])}`;
  }).join("");
  card.add(`<path d="${ink}${rectD({ x: P.x, y: P.y + P.h * 0.78, w: P.w, h: P.h * 0.22 })}" class="k"/>`);
  card.add(`<path d="${rectD({ x: P.x + P.w * 0.47, y: P.y + P.h * 0.36, w: 10, h: 16 })}" class="p"/>`);
  const stars = [[0.12, 0.12, 9], [0.56, 0.1, 7], [0.64, 0.36, 6], [0.9, 0.48, 8]].map(([fx, fy, r]) => burst(at(P, fx, fy), r, 4)).join("");
  card.add(`<path d="${stars}" class="p" stroke="${INK}" stroke-width="1.6"/>`);
  finish(card);
  sfx(card, "쓱", [P.x + P.w * 0.62, P.y + P.h * 0.5], 66, -8);
}

/** 일상 — 창가 볕(판) 아래 책상 위 머그와 펼친 공책. */
function dailyScene(card) {
  const P = card.area;
  const beam = poly([at(P, 0.5, 0), at(P, 0.9, 0), at(P, 0.62, 1), at(P, 0.1, 1)]);
  card.add(card.spotLayer(`<path d="${beam}" class="s" opacity="1"/>`));
  card.add(card.spotLayer(halftone(card, { rect: P, cell: 9, angle: 15, radius: (u, v) => Math.max(0, 0.7 - Math.abs(u - 0.5 - (0.5 - v) * 0.4) * 2.4) * 4 })));
  const desk = P.y + P.h * 0.72;
  card.add(`<path d="M${n(P.x)} ${n(desk)}h${n(P.w)}" class="o" stroke-width="5"/>`, `<path d="${rectD({ x: P.x, y: desk, w: P.w, h: P.y + P.h - desk })}" fill="url(#${card.id}hk)" opacity=".4"/>`);
  const book = poly([[P.x + P.w * 0.1, desk - 6], [P.x + P.w * 0.46, desk - 14], [P.x + P.w * 0.52, desk], [P.x + P.w * 0.14, desk + 8]]);
  card.add(`<path d="${book}" class="p" stroke="${INK}" stroke-width="3.4"/><path d="M${n(P.x + P.w * 0.3)} ${n(desk - 10)}L${n(P.x + P.w * 0.33)} ${n(desk + 4)}" class="o" stroke-width="2.4"/>`);
  const mug = { x: P.x + P.w * 0.6, y: desk - 74, w: 64, h: 72 };
  card.add(`<path d="${capsule([mug.x + mug.w, mug.y + 22], [mug.x + mug.w + 18, mug.y + 40], 10)}" class="k"/><path d="${rectD(mug)}" class="p" stroke="${INK}" stroke-width="4"/>`);
  card.add(card.spotLayer(`<path d="${rectD({ x: mug.x + 8, y: mug.y + 26, w: mug.w - 16, h: 18 })}" class="s"/>`));
  card.add(`<path d="${taper([[mug.x + 20, mug.y - 10], [mug.x + 12, mug.y - 30], [mug.x + 24, mug.y - 52]], { width: 4, start: 0.5, end: 0.6 })}${taper([[mug.x + 40, mug.y - 8], [mug.x + 32, mug.y - 32], [mug.x + 44, mug.y - 56]], { width: 4, start: 0.5, end: 0.6 })}" class="k"/>`);
  finish(card);
  sfx(card, "툭", [P.x + P.w * 0.74, P.y + P.h * 0.18], 62, 8);
}

/** 스릴러 — 소실점 복도 끝 빛이 새는 문 + 매달린 전구. */
function thrillerScene(card) {
  const P = card.area;
  const vp = at(P, 0.6, 0.48);
  card.add(`<path d="${rectD(P)}" class="k"/>`);
  const door = { x: vp[0] - 22, y: vp[1] - 40, w: 44, h: 76 };
  card.add(card.spotLayer(`<path d="${poly([[door.x + door.w * 0.5, door.y], [door.x + door.w, door.y], [P.x + P.w, P.y + P.h], [P.x + P.w * 0.3, P.y + P.h]])}" class="s"/>`));
  card.add(`<path d="${rectD(door)}" class="p"/><path d="${poly([[door.x, door.y], [door.x + door.w * 0.5, door.y + 4], [door.x + door.w * 0.5, door.y + door.h - 4], [door.x, door.y + door.h]])}" class="k" stroke="${PAPER}" stroke-width="2"/>`);
  const rays = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([fx, fy]) => `M${n(vp[0])} ${n(vp[1])}L${n(P.x + P.w * fx)} ${n(P.y + P.h * fy)}`).join("");
  card.add(`<path d="${rays}" fill="none" stroke="${PAPER}" stroke-width="2.4" stroke-opacity=".7"/>`);
  const bulb = [P.x + P.w * 0.3, P.y + P.h * 0.36];
  card.add(`<path d="M${n(bulb[0])} ${n(P.y)}V${n(bulb[1] - 14)}" fill="none" stroke="${PAPER}" stroke-width="2"/><path d="${ellipse(bulb[0], bulb[1], 12, 15)}" class="p"/>`);
  card.add(`<path d="${focusLines(card, { cx: bulb[0], cy: bulb[1], rx: 26, ry: 26, reach: 80, count: 18, wMin: 1, wMax: 2 })}" class="p" opacity=".8"/>`);
  finish(card);
  sfx(card, "텅", [P.x + P.w * 0.06, P.y + P.h * 0.58], 70, -8);
}

/** 코미디 — 바나나 껍질과 미끄러진 자국, 어지러운 별. */
function comedyScene(card) {
  const P = card.area;
  card.add(diagonalPlate(card, P, { corner: "bl", share: 0.36, cell: 10 }));
  const floor = P.y + P.h * 0.78;
  card.add(`<path d="M${n(P.x)} ${n(floor)}h${n(P.w)}" class="o" stroke-width="4"/>`);
  const peel = at(P, 0.42, 0.78);
  const flaps = [-60, -20, 25, 60].map((deg) => {
    const tip = rotate([peel[0], peel[1] - 78], deg, peel);
    return taper([peel, [(peel[0] + tip[0]) / 2, (peel[1] + tip[1]) / 2 - 10], tip], { width: 34, start: 0.6, end: 0.1, tip: 0.3 });
  }).join("");
  card.add(card.spotLayer(`<path d="${flaps}" class="s"/>`), `<path d="${flaps}" class="o" stroke-width="3"/>`);
  card.add(haloInk(taper([[P.x + P.w * 0.08, floor - 4], [P.x + P.w * 0.36, floor - 8]], { width: 8, start: 0.1, end: 0.6, smooth: false }), 4));
  const dizzy = [[0.7, 0.22, 20], [0.86, 0.32, 15], [0.6, 0.38, 13]].map(([fx, fy, r]) => burst(at(P, fx, fy), r, 5)).join("");
  card.add(`<path d="${dizzy}" class="p" stroke="${INK}" stroke-width="2.4"/>`);
  card.add(`<path d="${ellipse(P.x + P.w * 0.72, P.y + P.h * 0.3, 80, 24)}" class="o" stroke-width="2.4" stroke-dasharray="4 6"/>`);
  finish(card);
  sfx(card, "!", [P.x + P.w * 0.08, P.y + P.h * 0.08], 90, -12);
}

export const GENRES = [
  { id: "romance", plate: "vermilion", scene: romanceScene, alt: { ko: "봉랍 찍힌 편지와 흩날리는 꽃잎", en: "A sealed letter with drifting petals" } },
  { id: "action", plate: "amber", scene: actionScene, alt: { ko: "유리 파편이 튀는 충격점과 집중선", en: "Glass shards bursting from an impact" } },
  { id: "fantasy", plate: "blue", scene: fantasyScene, alt: { ko: "초승달 아래 탑 실루엣과 별", en: "Towers under a crescent moon and stars" } },
  { id: "daily", plate: "green", scene: dailyScene, alt: { ko: "창가 볕이 드는 책상 위 머그와 공책", en: "A mug and notebook on a sunlit desk" } },
  { id: "thriller", plate: "teal", scene: thrillerScene, alt: { ko: "빛이 새는 복도 끝 문과 매달린 전구", en: "A lit door at the end of a dark hallway" } },
  { id: "comedy", plate: "amber", scene: comedyScene, alt: { ko: "바나나 껍질과 미끄러진 자국, 어지러운 별", en: "A banana peel, a skid mark and dizzy stars" } },
];
