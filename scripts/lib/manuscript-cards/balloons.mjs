// 말풍선 꼴 = 말의 종류. 말(타원+꼬리) · 외침(가시) · 생각(구름+점 꼬리) · 나레이션(사각) · 속삭임(점선).
// 테두리를 먼저 굵게 그리고 종이로 덮어 꼬리와 몸통을 한 덩어리로 잇는다. 글은 굽지 않는다(이름표 자리).
import { ellipse, n, poly, rectD } from "./geometry.mjs";
import { INK } from "./palette.mjs";

function tailBase(cx, cy, rx, ry, tail, spread = 0.2) {
  const angle = Math.atan2((tail[1] - cy) / ry, (tail[0] - cx) / rx);
  return [
    [cx + Math.cos(angle - spread) * rx * 0.92, cy + Math.sin(angle - spread) * ry * 0.92],
    [cx + Math.cos(angle + spread) * rx * 0.92, cy + Math.sin(angle + spread) * ry * 0.92],
  ];
}

/**
 * 말풍선 하나. 자리 표시(<g data-balloon>)로 감싸 인라인 모듈이 "말풍선이 뜸" 움직임을 붙일 수 있게 한다.
 * @param {{ cx: number, cy: number, rx: number, ry: number, tail?: number[], shape?: string, stroke?: number, random?: () => number }} spec
 */
export function balloon({ cx, cy, rx, ry, tail, shape = "speech", stroke = 5, random = () => 0.5 }) {
  const ink = `class="k" stroke="${INK}" stroke-width="${n(stroke * 2)}"`;
  const wrap = (body) => `<g data-balloon="${shape}">${body}</g>`;
  if (shape === "caption") {
    const d = rectD({ x: cx - rx, y: cy - ry, w: rx * 2, h: ry * 2 });
    return wrap(`<path d="${d}" ${ink} stroke-linejoin="miter"/><path d="${d}" class="p"/>`);
  }
  if (shape === "shout") {
    const points = [];
    const count = 18;
    for (let i = 0; i < count * 2; i += 1) {
      const a = (i / (count * 2)) * Math.PI * 2;
      const k = i % 2 === 0 ? 1.18 + random() * 0.16 : 0.86 + random() * 0.05;
      points.push([cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k]);
    }
    const d = poly(points);
    return wrap(`<path d="${d}" ${ink} stroke-linejoin="miter"/><path d="${d}" class="p"/>`);
  }
  if (shape === "thought") {
    const bumps = [];
    const count = 11;
    for (let i = 0; i < count; i += 1) {
      const a = (i / count) * Math.PI * 2 + 0.2;
      const r = Math.min(rx, ry) * (0.34 + random() * 0.1);
      bumps.push(ellipse(cx + Math.cos(a) * rx * 0.82, cy + Math.sin(a) * ry * 0.78, r, r * 0.9));
    }
    const [tx, ty] = tail ?? [cx + rx, cy + ry * 1.4];
    const dots = [0.35, 0.62, 0.86].map((t, i) => {
      const r = (1 - i * 0.28) * Math.min(rx, ry) * 0.13;
      return ellipse(cx + (tx - cx) * (0.55 + t * 0.45), cy + (ty - cy) * (0.55 + t * 0.45), r, r);
    }).join("");
    const d = `${ellipse(cx, cy, rx * 0.86, ry * 0.82)}${bumps.join("")}${dots}`;
    return wrap(`<path d="${d}" ${ink}/><path d="${d}" class="p"/>`);
  }
  const [tx, ty] = tail ?? [cx - rx * 0.4, cy + ry * 1.6];
  const [b1, b2] = tailBase(cx, cy, rx, ry, [tx, ty]);
  const d = `${ellipse(cx, cy, rx, ry)}${poly([b1, [tx, ty], b2])}`;
  if (shape === "whisper") {
    const dash = `fill="none" stroke="${INK}" stroke-width="${n(stroke * 0.8)}" stroke-dasharray="7 6"`;
    return wrap(`<path d="${d}" class="p"/><path d="${ellipse(cx, cy, rx, ry)}" ${dash}/><path d="M${n(b1[0])} ${n(b1[1])}L${n(tx)} ${n(ty)}L${n(b2[0])} ${n(b2[1])}" ${dash}/>`);
  }
  return wrap(`<path d="${d}" ${ink} stroke-linejoin="round"/><path d="${d}" class="p"/>`);
}

/** 말줄임 — 말풍선 안 먹 점 셋(글자 대신 그린다). */
export function ellipsisDots(cx, cy, r, gap) {
  return `<path d="${ellipse(cx - gap, cy, r, r)}${ellipse(cx, cy, r, r)}${ellipse(cx + gap, cy, r, r)}" class="k"/>`;
}
