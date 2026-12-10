// 별색 인쇄 원고의 재료 — 종이 시트, 먹, 별색 하나, 망점, 집중선, 재단선, 이름표 자리.
// 모든 그림은 이 모듈의 부품만으로 그린다(외부 참조·<image>·스크립트 없음).
// 판 색은 면(채움·망점 점·효과음 채움)에만 쓰고, 선·테두리·글자는 먹이다.
import { ellipse, n, poly, rectD, rotate, seeded, taper } from "./geometry.mjs";
import { kindLayout } from "./kinds.mjs";
import { makeSlot } from "./labels.mjs";
import { INK, MISREGISTER, PAPER, PAPER_BACK, SKETCH } from "./palette.mjs";

export { INK, MISREGISTER, PAPER, PAPER_BACK, SKETCH, SPOTS, oklchHex } from "./palette.mjs";
export { rectD } from "./geometry.mjs";
export { lettering } from "./glyphs.mjs";
export { balloon } from "./balloons.mjs";

const DIGIT_FONT = "'Apple SD Gothic Neo','Noto Sans KR','Helvetica Neue',Arial,sans-serif";

/** 예전 이름 — 진입 그림 판형. */
export function cardLayout(orient) {
  return kindLayout("entry", orient);
}

/** 한 장의 그림을 조립한다. 장면은 시트 좌표(0,0 = 시트 왼쪽 위)로 그린다. */
export function createCard({ id, kind = "entry", orient, spot, seed = 1 }) {
  const layout = kindLayout(kind, orient);
  const defs = [];
  const body = [];
  const slots = [];
  let clipCount = 0;
  const random = seeded(seed);
  const card = {
    ...layout,
    id,
    spot,
    random,
    slots,
    add(...parts) { body.push(...parts.filter(Boolean)); },
    def(part) { defs.push(part); },
    clip(d) {
      clipCount += 1;
      const clipId = `${id}c${clipCount}`;
      defs.push(`<clipPath id="${clipId}"><path d="${d}"/></clipPath>`);
      return clipId;
    },
    /** 별색 판(핀 어긋남 포함). 인라인 모듈은 이 묶음에 "판 맞춤" 움직임을 붙인다. */
    spotLayer(content) { return `<g transform="${MISREGISTER}">${content}</g>`; },
    /** 이름표 자리 — 시트 좌표. 글은 SVG 에 굽지 않는다. */
    slot(slotId, point, text) { slots.push(makeSlot(layout.origin, slotId, point, text)); },
    render() { return renderCard(card, defs, body); },
  };
  return card;
}

function styleSheet(spot) {
  return [
    `.p{fill:${PAPER}}.k{fill:${INK}}.s{fill:${spot.hex}}`,
    `.o{fill:none;stroke:${INK};stroke-linejoin:round;stroke-linecap:round}`,
    `.sk{fill:none;stroke:${SKETCH};stroke-linejoin:round;stroke-linecap:round}`,
    `.f{fill:none;stroke:${INK};stroke-width:6;stroke-linejoin:miter}`,
    `.g{fill:none;stroke:${INK};stroke-opacity:.2;stroke-width:1.2}`,
    `.dk{fill:none;stroke:${INK};stroke-linecap:round}.ds{fill:none;stroke:${spot.hex};stroke-linecap:round}`,
    `.t{font-family:${DIGIT_FONT};font-weight:800;fill:${PAPER}}`,
    `.e{fill:none;stroke:${INK};stroke-opacity:.55;stroke-width:1.6}`,
  ].join("");
}

function renderCard(card, defs, body) {
  const { W, H, sheet, id, tilt, backTilt, origin } = card;
  const { cx, cy, sx, sy } = origin;
  const grain = grainPattern(`${id}gr`, card.random);
  const tones = [
    `<pattern id="${id}tk" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><circle cx="4.5" cy="4.5" r="1.7" class="k"/></pattern>`,
    `<pattern id="${id}hk" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(-38)"><path d="M0 0v7" stroke="${INK}" stroke-width="2"/></pattern>`,
  ];
  const shift = Math.round(12 * card.unit);
  const backRect = `x="${n(sx + shift)}" y="${n(sy + shift * 0.7)}" width="${sheet.w}" height="${sheet.h}"`;
  const back = `<g${backTilt ? ` transform="rotate(${backTilt} ${n(cx + 10)} ${n(cy + 4)})"` : ""}><rect ${backRect} fill="${PAPER_BACK}"/><rect ${backRect} class="e"/></g>`;
  const place = tilt ? `rotate(${tilt} ${n(cx)} ${n(cy)}) translate(${n(sx)} ${n(sy)})` : `translate(${n(sx)} ${n(sy)})`;
  const front = `<g transform="${place}">`
    + `<rect width="${sheet.w}" height="${sheet.h}" class="p"/>`
    + sheetGuides(card)
    + body.join("")
    + `<rect width="${sheet.w}" height="${sheet.h}" fill="url(#${id}gr)"/>`
    + `<rect width="${sheet.w}" height="${sheet.h}" class="e"/></g>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">`
    + `<style>${styleSheet(card.spot)}</style><defs>${grain}${tones.join("")}${defs.join("")}</defs>${back}${front}</svg>\n`;
}

/** 종이 결 — 아주 옅은 먹 티끌. */
function grainPattern(patternId, random) {
  const specks = [];
  for (let i = 0; i < 22; i += 1) specks.push(`M${n(random() * 67)} ${n(random() * 59)}h${n(random() * 1.6)}`);
  return `<pattern id="${patternId}" width="67" height="59" patternUnits="userSpaceOnUse"><path d="${specks.join("")}" stroke="${INK}" stroke-opacity=".11" stroke-width="1.3" stroke-linecap="round"/></pattern>`;
}

/** 맞춤 표적의 판 사본 — 선이 아니라 채운 고리·십자(판 색은 면에만). */
function targetPlate(x, y) {
  const ring = `${ellipse(x, y, 7.6, 7.6)}${ellipse(x, y, 6.4, 6.4)}`;
  const cross = `${rectD({ x: x - 12, y: y - 0.6, w: 24, h: 1.2 })}${rectD({ x: x - 0.6, y: y - 12, w: 1.2, h: 24 })}`;
  return `<path d="${ring}" class="s" fill-rule="evenodd"/><path d="${cross}" class="s"/>`;
}

/** 재단선(돔보)·내곽 안내선·눈금·맞춤 표적. 인쇄되지 않는 안내라 옅게 그린다. */
function sheetGuides(card) {
  const { area, sheet, guides, unit } = card;
  const bleed = Math.round(14 * unit);
  const reach = Math.round(24 * unit);
  const parts = [];
  const corner = [];
  for (const [x, y, sxDir, syDir] of [[area.x, area.y, -1, -1], [area.x + area.w, area.y, 1, -1], [area.x, area.y + area.h, -1, 1], [area.x + area.w, area.y + area.h, 1, 1]]) {
    const ox = x + sxDir * bleed;
    const oy = y + syDir * bleed;
    corner.push(`M${ox} ${y}h${sxDir * reach}M${x} ${oy}v${syDir * reach}`);
  }
  parts.push(`<path d="${corner.join("")}" fill="none" stroke="${INK}" stroke-opacity=".42" stroke-width="1.2"/>`);
  if (guides !== "full") return parts.join("");
  parts.push(`<rect x="${area.x - bleed}" y="${area.y - bleed}" width="${area.w + bleed * 2}" height="${area.h + bleed * 2}" class="g"/>`);
  const ticks = [];
  for (let x = area.x; x <= area.x + area.w; x += 10) ticks.push(`M${x} ${area.y - bleed - 8}v${(x - area.x) % 50 === 0 ? -8 : -4}`);
  for (let y = area.y; y <= area.y + area.h; y += 10) ticks.push(`M${area.x - bleed - 8} ${y}h${(y - area.y) % 50 === 0 ? -8 : -4}`);
  parts.push(`<path d="${ticks.join("")}" class="g"/>`);
  const targets = [[sheet.w / 2, 18], [sheet.w / 2, sheet.h - 18]];
  const marks = targets.map(([x, y]) => `${ellipse(x, y, 7, 7)}M${x - 12} ${y}h24M${x} ${y - 12}v24`).join("");
  parts.push(`<path d="${marks}" fill="none" stroke="${INK}" stroke-opacity=".6" stroke-width="1.2"/>`);
  parts.push(card.spotLayer(targets.map(([x, y]) => targetPlate(x, y)).join("")));
  return parts.join("");
}

/**
 * 망점 그라데이션 — 점 크기가 자리에 따라 변한다(같은 크기끼리 한 path, 점 = 길이 0 둥근 끝 선).
 * radius(u, v) 는 영역 안 비율 좌표(0~1)를 받아 반지름을 돌려준다. 큰 점은 서로 붙어 납작한 면이 된다.
 * 별색 점(cls "ds")은 선처럼 적히지만 화면에 찍히는 것은 점 면뿐이다(시험이 "h0 점만"인지 확인한다).
 */
export function halftone(card, { rect, clipD, cell = 12, angle = 45, radius, cls = "ds" }) {
  const levels = new Map();
  const cx = rect.x + rect.w / 2;
  const cy = rect.y + rect.h / 2;
  const reach = Math.hypot(rect.w, rect.h) / 2 + cell;
  const steps = Math.ceil(reach / cell);
  for (let i = -steps; i <= steps; i += 1) {
    for (let j = -steps; j <= steps; j += 1) {
      const [x, y] = rotate([cx + i * cell, cy + j * cell], angle, [cx, cy]);
      if (x < rect.x - cell || x > rect.x + rect.w + cell || y < rect.y - cell || y > rect.y + rect.h + cell) continue;
      const r = Math.round(radius((x - rect.x) / rect.w, (y - rect.y) / rect.h) * 2) / 2;
      if (r < 0.75) continue;
      const key = Math.min(r, cell * 0.74);
      if (!levels.has(key)) levels.set(key, []);
      levels.get(key).push(`M${n(x)} ${n(y)}h0`);
    }
  }
  const clipId = card.clip(clipD ?? rectD(rect));
  const paths = [...levels.entries()].sort((a, b) => a[0] - b[0])
    .map(([r, segments]) => `<path class="${cls}" stroke-width="${n(r * 2)}" d="${segments.join("")}"/>`).join("");
  return `<g clip-path="url(#${clipId})">${paths}</g>`;
}

/** 여러 부품을 겹친 실루엣 — 부품마다 path를 따로 써서 감기 방향이 달라도 구멍이 나지 않게 한다. */
export function solid(d, attrs) {
  return d.split(/(?=M)/).filter(Boolean).map((part) => `<path d="${part}" ${attrs}/>`).join("");
}

/** 컷 테두리. */
export function frame(rect, width = 6) {
  return `<rect x="${n(rect.x)}" y="${n(rect.y)}" width="${n(rect.w)}" height="${n(rect.h)}" class="f"${width === 6 ? "" : ` stroke-width="${width}"`}/>`;
}

/** 집중선 — 가운데 빈 타원에서 바깥으로 퍼지는 쐐기. */
export function focusLines(card, { cx, cy, rx, ry, reach = 900, count = 64, wMin = 2, wMax = 9, jitter = 0.35, from = 0, to = 360 }) {
  const wedges = [];
  for (let i = 0; i < count; i += 1) {
    const angle = from + ((to - from) * (i + card.random() * 0.8)) / count;
    const a = (angle * Math.PI) / 180;
    const start = 1 + card.random() * jitter;
    const tip = [cx + Math.cos(a) * rx * start, cy + Math.sin(a) * ry * start];
    const half = (wMin + card.random() * (wMax - wMin)) / 2;
    const base = [cx + Math.cos(a) * reach, cy + Math.sin(a) * reach];
    const nx = -Math.sin(a) * half * (reach / 300);
    const ny = Math.cos(a) * half * (reach / 300);
    wedges.push(poly([tip, [base[0] + nx, base[1] + ny], [base[0] - nx, base[1] - ny]]));
  }
  return wedges.join("");
}

/** 번호 표지 — 먹 동그라미에 종이색 숫자(숫자만, 한글 없음). */
export function badge(x, y, number, r = 15) {
  const size = Math.round(r * 1.2);
  return `<path d="${ellipse(x, y, r, r)}" class="k" stroke="${PAPER}" stroke-width="3"/>`
    + `<text x="${n(x)}" y="${n(y + r * 0.42)}" font-size="${size}" text-anchor="middle" class="t">${number}</text>`;
}

/** 붓 화살표 — 가늘게 시작해 굵어지는 몸통 + 머리. */
export function brushArrow(points, { width = 16, head = 34 } = {}) {
  const last = points[points.length - 1];
  const prev = points[points.length - 2];
  const a = Math.atan2(last[1] - prev[1], last[0] - prev[0]);
  const tip = [last[0] + Math.cos(a) * head * 0.9, last[1] + Math.sin(a) * head * 0.9];
  const wing = (sign) => [last[0] + Math.cos(a + sign * Math.PI / 2) * head * 0.62, last[1] + Math.sin(a + sign * Math.PI / 2) * head * 0.62];
  return `${taper(points, { width, start: 0.5, end: 0, tip: 0.15 })}${poly([wing(1), tip, wing(-1)])}`;
}
